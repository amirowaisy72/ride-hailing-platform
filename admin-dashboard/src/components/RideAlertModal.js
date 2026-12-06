"use client";

import { CarFront, Phone, X } from "lucide-react";

// Shared ride-alert detail view (Update 2, 5 Dec 2026). Rendered by
// the global AdminRideAlerts popup the moment a ride goes live, and
// reopened from the Ride Alerts history page — the alert is stored
// server-side, so closing this modal never loses the driver lists.
function DriverRow({ driver, tone }) {
    return (
        <li className="flex flex-wrap items-center gap-3 py-3">
            <span
                className={`flex h-9 w-9 items-center justify-center rounded-full ${
                    tone === "online"
                        ? "bg-emerald-100 text-emerald-700"
                        : "bg-slate-200 text-slate-500"
                }`}
            >
                <CarFront size={17} />
            </span>
            <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-bold text-slate-900">
                    {driver.name}
                    {driver.isAvailable === false && (
                        <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-700">
                            ON TRIP
                        </span>
                    )}
                </p>
                <p className="text-xs text-slate-500">
                    {driver.phone || "No phone number"}
                    {typeof driver.distanceMeters === "number"
                        ? ` · ${(driver.distanceMeters / 1000).toFixed(1)} km away`
                        : ""}
                </p>
            </div>
            {driver.phone ? (
                <a
                    href={`tel:${driver.phone}`}
                    className="flex items-center gap-2 rounded-xl bg-[#087F5B] px-3.5 py-2 text-xs font-bold text-white transition hover:bg-[#066e4f]"
                >
                    <Phone size={14} />
                    Call
                </a>
            ) : (
                <span className="flex items-center gap-2 rounded-xl bg-slate-100 px-3.5 py-2 text-xs font-bold text-slate-400">
                    <Phone size={14} />
                    No number
                </span>
            )}
        </li>
    );
}

export default function RideAlertModal({ alert, onClose }) {
    if (!alert) return null;

    const online = alert.onlineDrivers || [];
    const offline = alert.offlineDrivers || [];

    return (
        <div
            className="fixed inset-0 z-[80] flex items-end justify-center bg-black/60 p-0 sm:items-center sm:p-6"
            role="dialog"
            aria-modal="true"
            aria-label="New ride alert"
        >
            <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-t-3xl bg-white p-6 shadow-2xl sm:rounded-3xl">
                <div className="flex items-start justify-between gap-4">
                    <div>
                        <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#087F5B]">
                            New ride active
                        </p>
                        <h2 className="mt-1 text-xl font-extrabold text-slate-900">
                            {alert.passengerName}
                            {alert.passengerPhone
                                ? ` · ${alert.passengerPhone}`
                                : ""}
                        </h2>
                        <p className="mt-1 text-sm text-slate-500">
                            {alert.vehicleType || "Ride"}
                            {alert.requestedPrice != null
                                ? ` · PKR ${alert.requestedPrice}`
                                : ""}
                            {alert.createdAt
                                ? ` · ${new Date(
                                      alert.createdAt
                                  ).toLocaleString()}`
                                : ""}
                        </p>
                        <p className="mt-1 text-xs text-slate-400">
                            {online.length + offline.length} drivers within{" "}
                            {((alert.radiusMeters || 15000) / 1000).toFixed(0)}{" "}
                            km of pickup — call a nearby driver and ask them
                            to accept this ride.
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label="Dismiss ride alert"
                        className="rounded-full bg-slate-100 p-2 text-slate-500 transition hover:bg-slate-200"
                    >
                        <X size={18} />
                    </button>
                </div>

                <section className="mt-5">
                    <h3 className="text-sm font-extrabold text-slate-900">
                        Online drivers ({online.length})
                    </h3>
                    {online.length ? (
                        <ul className="divide-y">
                            {online.map((driver) => (
                                <DriverRow
                                    key={driver.driverId}
                                    driver={driver}
                                    tone="online"
                                />
                            ))}
                        </ul>
                    ) : (
                        <p className="py-3 text-sm text-slate-500">
                            No driver is online in this area right now.
                        </p>
                    )}
                </section>

                <section className="mt-4">
                    <h3 className="text-sm font-extrabold text-slate-900">
                        Offline drivers — last location in this area (
                        {offline.length})
                    </h3>
                    {offline.length ? (
                        <ul className="divide-y">
                            {offline.map((driver) => (
                                <DriverRow
                                    key={driver.driverId}
                                    driver={driver}
                                    tone="offline"
                                />
                            ))}
                        </ul>
                    ) : (
                        <p className="py-3 text-sm text-slate-500">
                            No offline driver was last seen in this area.
                        </p>
                    )}
                </section>

                <p className="mt-5 rounded-xl bg-slate-50 p-3 text-xs text-slate-500">
                    This alert is saved. You can reopen it any time from
                    the Ride Alerts page — dismissing this popup does not
                    delete it.
                </p>
            </div>
        </div>
    );
}
