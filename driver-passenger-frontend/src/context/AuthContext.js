"use client";

import {
    createContext,
    useCallback,
    useContext,
    useEffect,
    useState,
} from "react";
import { useRouter } from "next/navigation";

import { apiRequest } from "@/lib/api";
import {
    renewAccessToken,
    invalidateSession,
} from "@/lib/tokenManager";
import { Capacitor } from "@capacitor/core";
import { App } from "@capacitor/app";
import { Geolocation } from "@capacitor/geolocation";
import ConnectionProblem from "@/components/ConnectionProblem";
import { registerPushNotifications } from "@/lib/pushNotifications";
import { chatDeepLink } from "@/lib/chatLinks";
import { pushTarget } from "@/lib/pushRouting";
import {
    saveRefreshToken,
    getRefreshToken,
    removeRefreshToken,
} from "@/lib/sessionStorage";
import {
    connectRealtime,
    disconnectRealtime,
    pauseRealtime,
} from "@/lib/socket";

const AuthContext = createContext(null);

const RESTORE_RETRY_MS = [1500, 4000];

// Best-effort: the phone's current GPS fix for the report below, or
// null. Only reads a position when location permission is ALREADY
// granted — a launch/login must never spring a permission prompt —
// and prefers the system's recent cached fix so the report is not
// held up waiting for GPS. Never throws.
async function currentFixOrNull() {
    try {
        const permissions = await Geolocation.checkPermissions();
        const granted =
            permissions?.location === "granted" ||
            permissions?.coarseLocation === "granted";
        if (!granted) return null;

        const position = await Geolocation.getCurrentPosition({
            enableHighAccuracy: true,
            timeout: 8000,
            maximumAge: 30000,
        });

        const { latitude, longitude } = position?.coords || {};
        if (
            !Number.isFinite(latitude) ||
            !Number.isFinite(longitude) ||
            Math.abs(latitude) > 90 ||
            Math.abs(longitude) > 180 ||
            (latitude === 0 && longitude === 0)
        ) {
            return null;
        }

        return { latitude, longitude };
    } catch {
        return null;
    }
}

// Best-effort: tell the backend which app version this user opened,
// so the admin dashboard can show users-per-version. Never throws
// and never blocks sign-in; runs only on native apps, where
// App.getInfo() returns the Play versionName/build (versionCode).
// The same report also carries the phone's current GPS fix when one
// is available: this report IS the passenger-presence signal (the
// Overview "Online Passengers" card reads its timestamp), so the
// admin Live Map plots the same online passengers at this location.
async function reportAppVersion(accessToken) {
    try {
        if (!Capacitor.isNativePlatform() || !accessToken) return;

        const info = await App.getInfo();
        const code = Number(info.build);

        if (!info.version || !Number.isInteger(code)) return;

        const fix = await currentFixOrNull();

        await apiRequest("/account/app-version", {
            method: "POST",
            token: accessToken,
            body: JSON.stringify({
                appVersion: info.version,
                appVersionCode: code,
                platform: Capacitor.getPlatform(),
                ...(fix || {}),
            }),
        });
    } catch {
        // Reporting is informational only; ignore failures.
    }
}

export function AuthProvider({ children }) {
    const router = useRouter();
    const [user, setUser] = useState(null);
    const [token, setToken] = useState(null);
    const [loading, setLoading] = useState(true);
    const [offline, setOffline] = useState(false);

    useEffect(() => {
        let active = true;
        let listenerHandle;

        const handlePaymentUrl = ({ url }) => {
            if (!url || !active) return;

            try {
                console.log("[PAYMENT DEEP LINK] Received:", url);
                const incoming = new URL(url);
                console.log("[PAYMENT DEEP LINK] Parsed:", {
                    protocol: incoming.protocol,
                    hostname: incoming.hostname,
                    pathname: incoming.pathname,
                });

                if (
                    incoming.protocol !== "com.safar.ridehailing:" ||
                    incoming.hostname !== "driver" ||
                    incoming.pathname !== "/earnings"
                ) return;

                const status = incoming.searchParams.get("paymentStatus");
                const orderId = incoming.searchParams.get("paymentOrderId");

                if (
                    !["success", "failed"].includes(status) ||
                    !/^[a-f0-9]{24}$/i.test(orderId || "")
                ) return;

                router.push(
                    `/driver/earnings?paymentStatus=${encodeURIComponent(status)}&paymentOrderId=${encodeURIComponent(orderId)}`
                );
            } catch {
                // Ignore malformed external URLs.
            }
        };

        App.addListener("appUrlOpen", handlePaymentUrl).then((handle) => {
            if (active) listenerHandle = handle;
            else handle.remove();
        }).catch(() => { });

        App.getLaunchUrl().then((launch) => {
            if (active && launch?.url) {
                handlePaymentUrl({ url: launch.url });
            }
        }).catch(() => { });

        return () => {
            active = false;
            listenerHandle?.remove();
        };
    }, []);

    // Signs the user back in from the stored session. A weak connection
    // is not a sign-out: it used to send people to the login page (most
    // often right after choosing a document photo), so keep the session
    // and offer a retry instead. Only the server can end it, with a 401.
    const restoreSession = useCallback(async (isActive = () => true) => {
        setOffline(false);
        setLoading(true);

        for (let attempt = 0; attempt <= RESTORE_RETRY_MS.length; attempt++) {
            try {
                if (!(await getRefreshToken())) break;

                const accessToken = await renewAccessToken();
                const profile = await apiRequest("/auth/me", {
                    token: accessToken,
                });
                if (!isActive()) return;

                setToken(accessToken);
                setUser(profile.user);
                connectRealtime(accessToken);
                reportAppVersion(accessToken);
                break;
            } catch (error) {
                if (!isActive()) return;
                console.error("Session restoration failed:", error.message);
                const ended =
                    [400, 401].includes(error.status) ||
                    error.message === "Session expired";
                if (ended) break;
                if (attempt === RESTORE_RETRY_MS.length) {
                    setOffline(true);
                    break;
                }
                await new Promise((resolve) =>
                    setTimeout(resolve, RESTORE_RETRY_MS[attempt])
                );
                if (!isActive()) return;
            }
        }

        setLoading(false);
    }, []);

    useEffect(() => {
        let active = true;
        restoreSession(() => active);
        return () => {
            active = false;
        };
    }, [restoreSession]);

    useEffect(() => {
        const handleTokenRenewed = (event) => {
            const newToken = event.detail?.accessToken;

            if (newToken) {
                setToken(newToken);
            }
        };

        window.addEventListener("auth:token-renewed", handleTokenRenewed);

        return () => {
            window.removeEventListener("auth:token-renewed", handleTokenRenewed);
        };
    }, []);

    useEffect(() => {
        if (!Capacitor.isNativePlatform()) return;

        let listener;
        let cancelled = false;

        App.addListener("appStateChange", async ({ isActive }) => {
            if (!isActive) {
                pauseRealtime();
                return;
            }

            try {
                const newToken = await renewAccessToken();

                if (!cancelled) {
                    setToken(newToken);
                    // renewAccessToken also updates and reconnects Socket.IO.
                    reportAppVersion(newToken);
                }
            } catch (error) {
                console.error("App resume authentication failed:", error.message);
            }
        }).then((handle) => {
            if (cancelled) {
                handle.remove();
            } else {
                listener = handle;
            }
        });

        return () => {
            cancelled = true;
            listener?.remove();
        };
    }, []);

    useEffect(() => {
        if (!token || !Capacitor.isNativePlatform()) return;

        registerPushNotifications(async (fcmToken) => {
            try {
                await apiRequest("/account/push-device", {
                    method: "POST",
                    token,
                    body: JSON.stringify({
                        token: fcmToken,
                        platform: Capacitor.getPlatform(),
                    }),
                });

                console.log("FCM device registered with backend");
            } catch (error) {
                console.error("FCM device save failed:", error);
            }
        }, (data) => {
            // T-17: push tap routing. Chat pushes (sent only when the
            // recipient was offline) open the exact conversation;
            // other types keep their existing behaviour (no-op here).
            if (!data || typeof data !== "object") return;
            if (data.type === "ORDER_CHAT" && data.orderId) {
                const onDriverSide =
                    typeof window !== "undefined" &&
                    window.location.pathname.startsWith("/driver");
                const role = onDriverSide ? "DRIVER" : "PASSENGER";
                router.push(
                    chatDeepLink(role, data.orderType, data.orderId, data.conversationId)
                );
            } else if (data.type === "RIDE_CHAT") {
                const onDriverSide =
                    typeof window !== "undefined" &&
                    window.location.pathname.startsWith("/driver");
                router.push(onDriverSide ? "/driver" : "/passenger");
            } else {
                const target = pushTarget(data.type);
                if (target) router.push(target);
            }
        }).catch((error) => {
            console.error("Push registration:", error.message);
        });
    }, [token]);

    const login = async (accessToken, userData, refreshToken) => {
        invalidateSession();
        if (!refreshToken) {
            throw new Error("Refresh token is required");
        }

        await saveRefreshToken(refreshToken);

        setToken(accessToken);
        setUser(userData);
        connectRealtime(accessToken);
        reportAppVersion(accessToken);
    };

    const switchMode = async (mode) => {
        if (!token) throw new Error("Login required");

        const result = await apiRequest("/account/me/mode", {
            method: "PATCH",
            token,
            body: JSON.stringify({ mode }),
        });

        setUser((previous) => ({
            ...previous,
            activeMode: result.activeMode,
        }));

        return result;
    };

    const logout = async () => {
        invalidateSession();
        let refreshToken = null;

        try {
            refreshToken = await getRefreshToken();
            await removeRefreshToken();
        } catch (error) {
            console.error("Token storage cleanup failed:", error.message);
        }
        disconnectRealtime();
        setToken(null);
        setUser(null);

        if (refreshToken) {
            try {
                await apiRequest("/auth/logout", {
                    method: "POST",
                    body: JSON.stringify({ refreshToken }),
                });
            } catch (error) {
                console.error("Server logout failed:", error.message);
            }
        }
    };

    return (
        <AuthContext.Provider
            value={{ user, token, loading, login, logout, switchMode }}
        >
            {offline && !user ? (
                <ConnectionProblem onRetry={() => restoreSession()} />
            ) : (
                children
            )}
        </AuthContext.Provider>
    );
}

export function useAuth() {
    const context = useContext(AuthContext);

    if (!context) {
        throw new Error("useAuth must be used within AuthProvider");
    }

    return context;
}
