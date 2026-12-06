"use client";

import { useEffect, useState } from "react";
import RideAlertModal from "@/components/RideAlertModal";
import {
    getAdminSession,
    authenticatedAdminRequest,
} from "@/lib/adminSession";
import { connectAdminRealtime } from "@/lib/realtime";

// Global new-ride alert listener (Update 2, 5 Dec 2026). Mounted once
// inside AdminShell, so it is alive on EVERY dashboard page: when the
// backend emits "admin:ride:alert" (a ride just went live), the alert
// popup opens right where the admin is. Dismissing marks the stored
// alert seen — the record itself stays on the Ride Alerts page.
export default function AdminRideAlerts() {
    const [alert, setAlert] = useState(null);

    useEffect(() => {
        const session = getAdminSession();
        if (!session?.accessToken) return undefined;

        const socket = connectAdminRealtime(session.accessToken);
        if (!socket) return undefined;

        function onRideAlert(payload) {
            setAlert(payload);
        }

        socket.on("admin:ride:alert", onRideAlert);

        return () => {
            socket.off("admin:ride:alert", onRideAlert);
        };
    }, []);

    async function dismiss() {
        const current = alert;
        setAlert(null);

        if (current?.id) {
            try {
                await authenticatedAdminRequest(
                    `/admin/ride-alerts/${current.id}/seen`,
                    { method: "POST" }
                );
            } catch {
                // Marking seen is bookkeeping only; the alert record
                // remains stored either way.
            }
        }
    }

    if (!alert) return null;

    return <RideAlertModal alert={alert} onClose={dismiss} />;
}
