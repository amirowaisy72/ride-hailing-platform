"use client";

import { useEffect, useState } from "react";
import { BellRing, Eye, RefreshCw } from "lucide-react";
import AdminShell from "@/components/AdminShell";
import RideAlertModal from "@/components/RideAlertModal";
import { authenticatedAdminRequest } from "@/lib/adminSession";

// Ride Alerts history (Update 2, 5 Dec 2026). Every new-ride alert is
// stored server-side, so this page is where an admin reopens the full
// driver picture for a ride after its popup was dismissed.
export default function RideAlertsPage() {
    const [alerts, setAlerts] = useState([]);
    const [selected, setSelected] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");

    async function load() {
        setLoading(true);
        setError("");
        try {
            const result = await authenticatedAdminRequest(
                "/admin/ride-alerts"
            );
            setAlerts(result.alerts || []);
        } catch (err) {
            setError(err.message || "Unable to load ride alerts.");
        } finally {
            setLoading(false);
        }
    }

    useEffect(() => {
        load();
    }, []);

    async function openAlert(alert) {
        setSelected(alert);
        if (!alert.seenAt) {
            try {
                await authenticatedAdminRequest(
                    `/admin/ride-alerts/${alert.id}/seen`,
                    { method: "POST" }
                );
                setAlerts((current) =>
                    current.map((item) =>
                        item.id === alert.id
                            ? { ...item, seenAt: new Date().toISOString() }
                            : item
                    )
                );
            } catch {
                // Non-fatal: the details still opened.
            }
        }
    }

    return (
        <AdminShell title="Ride Alerts">
            <section className="rounded-2xl bg-white p-6 shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                        <h2 className="flex items-center gap-2 text-lg font-extrabold text-slate-900">
                            <BellRing className="text-[#087F5B]" size={22} />
                            New Ride Alerts
                        </h2>
                        <p className="mt-1 text-sm text-slate-500">
                            Every ride that goes live is stored here with
                            the drivers around its pickup area — online
                            and offline — so a dismissed popup never
                            loses the details.
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={load}
                        className="flex items-center gap-2 rounded-xl border border-slate-200 px-4 py-2 text-sm font-bold text-slate-700 transition hover:bg-slate-50"
                    >
                        <RefreshCw size={15} />
                        Refresh
                    </button>
                </div>

                {error && (
                    <p
                        role="alert"
                        className="mt-4 rounded-xl bg-red-50 p-4 text-sm text-red-700"
                    >
                        {error}
                    </p>
                )}

                {loading ? (
                    <p className="py-10 text-center text-sm text-slate-500">
                        Loading ride alerts...
                    </p>
                ) : alerts.length === 0 ? (
                    <p className="py-10 text-center text-sm text-slate-500">
                        No ride alerts yet. A new alert appears here the
                        moment a ride goes live.
                    </p>
                ) : (
                    <ul className="mt-4 divide-y">
                        {alerts.map((alert) => (
                            <li
                                key={alert.id}
                                className="flex flex-wrap items-center gap-3 py-4"
                            >
                                <div className="min-w-0 flex-1">
                                    <p className="text-sm font-bold text-slate-900">
                                        {alert.passengerName}
                                        {alert.passengerPhone
                                            ? ` · ${alert.passengerPhone}`
                                            : ""}
                                        {!alert.seenAt && (
                                            <span className="ml-2 rounded-full bg-[#087F5B] px-2 py-0.5 text-[10px] font-bold text-white">
                                                NEW
                                            </span>
                                        )}
                                    </p>
                                    <p className="text-xs text-slate-500">
                                        {alert.vehicleType || "Ride"}
                                        {alert.requestedPrice != null
                                            ? ` · PKR ${alert.requestedPrice}`
                                            : ""}{" "}
                                        ·{" "}
                                        {
                                            (alert.onlineDrivers || [])
                                                .length
                                        }{" "}
                                        online ·{" "}
                                        {
                                            (alert.offlineDrivers || [])
                                                .length
                                        }{" "}
                                        offline ·{" "}
                                        {alert.createdAt
                                            ? new Date(
                                                  alert.createdAt
                                              ).toLocaleString()
                                            : ""}
                                    </p>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => openAlert(alert)}
                                    className="flex items-center gap-2 rounded-xl bg-[#087F5B] px-4 py-2 text-xs font-bold text-white transition hover:bg-[#066e4f]"
                                >
                                    <Eye size={14} />
                                    View drivers
                                </button>
                            </li>
                        ))}
                    </ul>
                )}
            </section>

            {selected && (
                <RideAlertModal
                    alert={selected}
                    onClose={() => setSelected(null)}
                />
            )}
        </AdminShell>
    );
}
