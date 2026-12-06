"use client";

import { useEffect, useRef, useState } from "react";
import * as maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { CarFront, Phone, Send, UserRound, X } from "lucide-react";
import AdminShell from "@/components/AdminShell";
import {
    getAdminSession,
    authenticatedAdminRequest,
} from "@/lib/adminSession";
import {
    connectAdminRealtime,
    getAdminRealtimeSocket,
} from "@/lib/realtime";

maplibregl.setWorkerUrl("/maplibre-worker.mjs");

// Live Map (Update 3, 5 Dec 2026). Online drivers are plotted at
// their live location; online passengers are the same passengers
// the Overview card counts (app active within the last 15 minutes),
// plotted at the real location their app reported — passengers with
// a ride in flight but no reported location appear at that ride's
// pickup. Every user gets a radar-style radius circle. The snapshot
// refreshes every 15s, and driver positions also stream in live over
// the admin socket between refreshes.
const RADAR_RADIUS_METERS = 2000;
const REFRESH_MS = 15000;
const ROLE_COLORS = { DRIVER: "#087F5B", PASSENGER: "#2563EB" };

function radarPolygon(longitude, latitude, radiusMeters, points = 48) {
    const coords = [];
    const dLat = radiusMeters / 111320;
    const dLng =
        radiusMeters /
        (111320 * Math.cos((latitude * Math.PI) / 180) || 1);

    for (let i = 0; i <= points; i += 1) {
        const angle = (i / points) * Math.PI * 2;
        coords.push([
            longitude + dLng * Math.cos(angle),
            latitude + dLat * Math.sin(angle),
        ]);
    }

    return coords;
}

function usersToGeoJson(users) {
    return {
        type: "FeatureCollection",
        features: users.map((user) => ({
            type: "Feature",
            geometry: {
                type: "Point",
                coordinates: [user.longitude, user.latitude],
            },
            properties: { id: user.id, role: user.role },
        })),
    };
}

function radarToGeoJson(users) {
    return {
        type: "FeatureCollection",
        features: users.map((user) => ({
            type: "Feature",
            geometry: {
                type: "Polygon",
                coordinates: [
                    radarPolygon(
                        user.longitude,
                        user.latitude,
                        RADAR_RADIUS_METERS
                    ),
                ],
            },
            properties: { id: user.id, role: user.role },
        })),
    };
}

export default function LiveMapPage() {
    const [users, setUsers] = useState([]);
    const [counts, setCounts] = useState({
        driversOnline: 0,
        passengersOnline: 0,
        totalOnline: 0,
    });
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [mapTilesBlocked, setMapTilesBlocked] = useState(false);
    const [selected, setSelected] = useState(null);

    const mapContainerRef = useRef(null);
    const mapRef = useRef(null);
    const mapLoadedRef = useRef(false);
    const usersRef = useRef([]);
    const fittedRef = useRef(false);

    // Custom push notification form state (inside the profile modal).
    const [notifyOpen, setNotifyOpen] = useState(false);
    const [notifyTitle, setNotifyTitle] = useState("");
    const [notifyBody, setNotifyBody] = useState("");
    const [notifySending, setNotifySending] = useState(false);
    const [notifyMessage, setNotifyMessage] = useState("");
    const [notifyError, setNotifyError] = useState("");

    async function load() {
        try {
            const result = await authenticatedAdminRequest(
                "/admin/live-map/users"
            );
            setUsers(result.users || []);
            if (result.counts) setCounts(result.counts);
            setError("");
        } catch (err) {
            setError(err.message || "Unable to load live map users.");
        } finally {
            setLoading(false);
        }
    }

    useEffect(() => {
        load();
        const timer = setInterval(load, REFRESH_MS);
        return () => clearInterval(timer);
    }, []);

    // Live driver positions between snapshot refreshes.
    useEffect(() => {
        const session = getAdminSession();
        if (!session?.accessToken) return undefined;

        const socket =
            getAdminRealtimeSocket() ||
            connectAdminRealtime(session.accessToken);
        if (!socket) return undefined;

        function onDriverLocation(payload) {
            if (!payload?.userId) return;
            setUsers((current) =>
                current.map((user) =>
                    user.role === "DRIVER" && user.id === payload.userId
                        ? {
                              ...user,
                              latitude: payload.latitude,
                              longitude: payload.longitude,
                          }
                        : user
                )
            );
        }

        socket.on("admin:driver:location", onDriverLocation);
        return () => {
            socket.off("admin:driver:location", onDriverLocation);
        };
    }, []);

    // Map setup (once).
    useEffect(() => {
        if (!mapContainerRef.current || mapRef.current) return undefined;

        const map = new maplibregl.Map({
            container: mapContainerRef.current,
            // Inline raster basemap: no external style JSON to fetch.
            // CARTO Voyager tiles first, OpenStreetMap as fallback.
            style: {
                version: 8,
                sources: {
                    basemap: {
                        type: "raster",
                        tiles: [
                            "https://basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png",
                        ],
                        tileSize: 256,
                        attribution: "© OpenStreetMap contributors © CARTO",
                    },
                },
                layers: [{ id: "basemap", type: "raster", source: "basemap" }],
            },
            center: [74.3587, 31.5204],
            zoom: 11,
        });

        map.addControl(new maplibregl.NavigationControl(), "top-right");
        mapRef.current = map;

        // Basemap fallback: if CARTO tiles error out, or none arrive
        // within 12s (CDN blocked or very slow on the admin's network),
        // switch the same source to OpenStreetMap tiles. If those also
        // never arrive, tell the admin instead of an endless blank map.
        let basemapTileSeen = false;
        let basemapFellBack = false;
        const fallBackBasemap = () => {
            try {
                const source = map.getSource("basemap");
                if (basemapFellBack || !source || !source.setTiles) return;
                basemapFellBack = true;
                source.setTiles([
                    "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
                ]);
            } catch {
                // Map already torn down; nothing to fall back on.
            }
        };
        map.on("data", (event) => {
            if (event.sourceId === "basemap" && event.tile) {
                basemapTileSeen = true;
            }
        });
        map.on("error", (event) => {
            if (event && event.sourceId === "basemap") fallBackBasemap();
        });
        setTimeout(() => {
            if (!basemapTileSeen) fallBackBasemap();
        }, 12000);
        setTimeout(() => {
            if (!basemapTileSeen) setMapTilesBlocked(true);
        }, 25000);

        map.on("load", () => {
            map.addSource("radar", {
                type: "geojson",
                data: radarToGeoJson(usersRef.current),
            });
            map.addSource("users", {
                type: "geojson",
                data: usersToGeoJson(usersRef.current),
            });

            map.addLayer({
                id: "radar-fill",
                type: "fill",
                source: "radar",
                paint: {
                    "fill-color": [
                        "match",
                        ["get", "role"],
                        "DRIVER",
                        ROLE_COLORS.DRIVER,
                        "PASSENGER",
                        ROLE_COLORS.PASSENGER,
                        "#666666",
                    ],
                    "fill-opacity": 0.13,
                },
            });
            map.addLayer({
                id: "radar-line",
                type: "line",
                source: "radar",
                paint: {
                    "line-color": [
                        "match",
                        ["get", "role"],
                        "DRIVER",
                        ROLE_COLORS.DRIVER,
                        "PASSENGER",
                        ROLE_COLORS.PASSENGER,
                        "#666666",
                    ],
                    "line-width": 1.5,
                    "line-opacity": 0.55,
                },
            });
            map.addLayer({
                id: "user-points",
                type: "circle",
                source: "users",
                paint: {
                    "circle-radius": 9,
                    "circle-color": [
                        "match",
                        ["get", "role"],
                        "DRIVER",
                        ROLE_COLORS.DRIVER,
                        "PASSENGER",
                        ROLE_COLORS.PASSENGER,
                        "#666666",
                    ],
                    "circle-stroke-width": 2.5,
                    "circle-stroke-color": "#ffffff",
                },
            });

            map.on("click", "user-points", (event) => {
                const feature = event.features?.[0];
                const userId = feature?.properties?.id;
                const user = usersRef.current.find(
                    (item) => item.id === userId
                );
                if (user) {
                    setNotifyOpen(false);
                    setNotifyMessage("");
                    setNotifyError("");
                    setSelected(user);
                }
            });

            map.on("mouseenter", "user-points", () => {
                map.getCanvas().style.cursor = "pointer";
            });
            map.on("mouseleave", "user-points", () => {
                map.getCanvas().style.cursor = "";
            });

            mapLoadedRef.current = true;
        });

        return () => {
            map.remove();
            mapRef.current = null;
            mapLoadedRef.current = false;
            fittedRef.current = false;
        };
    }, []);

    // Push fresh snapshots into the map sources.
    useEffect(() => {
        usersRef.current = users;

        const map = mapRef.current;
        if (!map || !mapLoadedRef.current) return;

        map.getSource("users")?.setData(usersToGeoJson(users));
        map.getSource("radar")?.setData(radarToGeoJson(users));

        if (users.length && !fittedRef.current) {
            fittedRef.current = true;
            const bounds = new maplibregl.LngLatBounds(
                [users[0].longitude, users[0].latitude],
                [users[0].longitude, users[0].latitude]
            );
            for (const user of users) {
                bounds.extend([user.longitude, user.latitude]);
            }
            map.fitBounds(bounds, { padding: 70, maxZoom: 14 });
        }

        // Keep an open profile modal in sync with fresh data.
        setSelected((current) => {
            if (!current) return current;
            return users.find((user) => user.id === current.id) || current;
        });
    }, [users]);

    async function sendCustomNotification() {
        if (!selected) return;
        setNotifySending(true);
        setNotifyMessage("");
        setNotifyError("");

        try {
            await authenticatedAdminRequest("/admin/notifications/send", {
                method: "POST",
                body: JSON.stringify({
                    userId: selected.id,
                    title: notifyTitle.trim(),
                    body: notifyBody.trim(),
                }),
            });
            setNotifyMessage("Notification sent to this user.");
            setNotifyTitle("");
            setNotifyBody("");
        } catch (err) {
            setNotifyError(err.message || "Unable to send notification.");
        } finally {
            setNotifySending(false);
        }
    }

    return (
        <AdminShell title="Live Map">
            <div className="grid gap-4 sm:grid-cols-3">
                <section className="rounded-2xl bg-white p-5 shadow-sm">
                    <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-slate-500">
                        <CarFront size={15} className="text-[#087F5B]" />
                        Available drivers
                    </p>
                    <p className="mt-2 text-3xl font-extrabold text-slate-900">
                        {counts.driversOnline}
                    </p>
                </section>
                <section className="rounded-2xl bg-white p-5 shadow-sm">
                    <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-slate-500">
                        <UserRound size={15} className="text-blue-600" />
                        Passengers online
                    </p>
                    <p className="mt-2 text-3xl font-extrabold text-slate-900">
                        {counts.passengersOnline}
                    </p>
                    <p className="mt-1 text-xs text-slate-400">
                        Active in the last 15 minutes, shown at the
                        location their app reported.
                    </p>
                </section>
                <section className="rounded-2xl bg-white p-5 shadow-sm">
                    <p className="text-xs font-bold uppercase tracking-wide text-slate-500">
                        Total on map
                    </p>
                    <p className="mt-2 text-3xl font-extrabold text-slate-900">
                        {counts.totalOnline}
                    </p>
                    <p className="mt-1 text-xs text-slate-400">
                        <span className="mr-2 inline-block h-2.5 w-2.5 rounded-full bg-[#087F5B]" />
                        Driver
                        <span className="mx-2 inline-block h-2.5 w-2.5 rounded-full bg-blue-600" />
                        Passenger
                    </p>
                </section>
            </div>

            {error && (
                <p
                    role="alert"
                    className="mt-4 rounded-xl bg-red-50 p-4 text-sm text-red-700"
                >
                    {error}
                </p>
            )}

            <section className="relative mt-4 overflow-hidden rounded-2xl bg-white shadow-sm">
                <div
                    ref={mapContainerRef}
                    className="h-[560px] w-full"
                    aria-label="Live map of online drivers and passengers"
                />
                {loading && (
                    <p className="absolute inset-x-0 top-3 mx-auto w-fit rounded-full bg-white/90 px-4 py-1.5 text-xs font-bold text-slate-600 shadow">
                        Loading live users...
                    </p>
                )}
                {!loading && users.length === 0 && (
                    <p className="absolute inset-x-0 top-3 mx-auto w-fit rounded-full bg-white/90 px-4 py-1.5 text-xs font-bold text-slate-600 shadow">
                        No drivers available and no rides in flight right now.
                    </p>
                )}
                {mapTilesBlocked && (
                    <p className="absolute inset-x-0 top-3 mx-auto w-fit rounded-full bg-red-50 px-4 py-1.5 text-xs font-bold text-red-700 shadow">
                        Map tiles could not be loaded. Please check the
                        internet connection or try another network.
                    </p>
                )}
            </section>

            {selected && (
                <div
                    className="fixed inset-0 z-[80] flex items-end justify-center bg-black/60 sm:items-center sm:p-6"
                    role="dialog"
                    aria-modal="true"
                    aria-label="User profile"
                >
                    <div className="max-h-[92vh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-white p-6 shadow-2xl sm:rounded-3xl">
                        <div className="flex items-start justify-between gap-4">
                            <div>
                                <p
                                    className={`text-[11px] font-bold uppercase tracking-[0.16em] ${
                                        selected.role === "DRIVER"
                                            ? "text-[#087F5B]"
                                            : "text-blue-600"
                                    }`}
                                >
                                    {selected.role}
                                </p>
                                <h2 className="mt-1 text-xl font-extrabold text-slate-900">
                                    {selected.name}
                                </h2>
                                <p className="mt-1 text-sm text-slate-500">
                                    {selected.phone || "No mobile number"}
                                    {selected.role === "DRIVER"
                                        ? selected.isAvailable
                                            ? " · Available"
                                            : " · On a trip"
                                        : selected.rideStatus
                                          ? ` · Ride ${selected.rideStatus}`
                                          : ""}
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => setSelected(null)}
                                aria-label="Close profile"
                                className="rounded-full bg-slate-100 p-2 text-slate-500 transition hover:bg-slate-200"
                            >
                                <X size={18} />
                            </button>
                        </div>

                        {selected.phone && (
                            <a
                                href={`tel:${selected.phone}`}
                                className="mt-4 flex items-center justify-center gap-2 rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-bold text-slate-700 transition hover:bg-slate-50"
                            >
                                <Phone size={15} />
                                Call {selected.phone}
                            </a>
                        )}

                        {!notifyOpen ? (
                            <button
                                type="button"
                                onClick={() => setNotifyOpen(true)}
                                className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-[#087F5B] px-4 py-2.5 text-sm font-bold text-white transition hover:bg-[#066e4f]"
                            >
                                <Send size={15} />
                                Send custom push notification
                            </button>
                        ) : (
                            <div className="mt-4 space-y-3">
                                <input
                                    type="text"
                                    value={notifyTitle}
                                    onChange={(event) =>
                                        setNotifyTitle(event.target.value)
                                    }
                                    placeholder="Notification title"
                                    maxLength={80}
                                    className="w-full rounded-xl border border-slate-200 px-4 py-2.5 text-sm outline-none focus:border-[#087F5B]"
                                />
                                <textarea
                                    value={notifyBody}
                                    onChange={(event) =>
                                        setNotifyBody(event.target.value)
                                    }
                                    placeholder="Message for this user"
                                    maxLength={240}
                                    rows={3}
                                    className="w-full rounded-xl border border-slate-200 px-4 py-2.5 text-sm outline-none focus:border-[#087F5B]"
                                />
                                {notifyError && (
                                    <p
                                        role="alert"
                                        className="rounded-xl bg-red-50 p-3 text-xs text-red-700"
                                    >
                                        {notifyError}
                                    </p>
                                )}
                                {notifyMessage && (
                                    <p
                                        role="status"
                                        className="rounded-xl bg-emerald-50 p-3 text-xs text-emerald-800"
                                    >
                                        {notifyMessage}
                                    </p>
                                )}
                                <button
                                    type="button"
                                    disabled={
                                        notifySending ||
                                        notifyTitle.trim().length < 2 ||
                                        notifyBody.trim().length < 2
                                    }
                                    onClick={sendCustomNotification}
                                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#087F5B] px-4 py-2.5 text-sm font-bold text-white transition hover:bg-[#066e4f] disabled:cursor-not-allowed disabled:opacity-50"
                                >
                                    <Send size={15} />
                                    {notifySending
                                        ? "Sending..."
                                        : "Send notification"}
                                </button>
                            </div>
                        )}
                    </div>
                </div>
            )}
        </AdminShell>
    );
}
