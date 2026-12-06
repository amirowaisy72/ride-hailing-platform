import { io } from "socket.io-client";

// Admin realtime socket (Safar Updates, 5 Dec 2026). Mirrors the
// passenger/driver app's lib/socket.js: same server (the backend's
// in-process Socket.IO on the API origin), same auth shape — the
// admin access token from the stored admin session.
let socket = null;
let socketToken = null;

export function connectAdminRealtime(accessToken) {
    if (!accessToken) return null;

    // Shared singleton: the ride-alert listener and the live map use
    // the same connection. Only reconnect when the token changed
    // (e.g. after a session refresh).
    if (socket && socketToken === accessToken) {
        return socket;
    }

    if (socket) {
        socket.disconnect();
    }
    socketToken = accessToken;

    socket = io(
        process.env.NEXT_PUBLIC_WEBSOCKET_URL ||
            process.env.NEXT_PUBLIC_API_BASE_URL?.replace(
                /\/api\/v1\/?$/,
                ""
            ) ||
            "http://localhost:5000",
        {
            auth: { token: accessToken },
            transports: ["websocket"],
            reconnection: true,
            reconnectionDelay: 1000,
            reconnectionDelayMax: 5000,
            timeout: 15000,
            autoConnect: true,
        }
    );

    socket.on("connect_error", (error) => {
        console.error("Admin realtime connection error:", error.message);
    });

    return socket;
}

export function getAdminRealtimeSocket() {
    return socket;
}

export function disconnectAdminRealtime() {
    if (socket) {
        socket.disconnect();
        socket = null;
        socketToken = null;
    }
}
