"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, CheckCircle2, RefreshCw } from "lucide-react";

import AdminShell from "@/components/AdminShell";
import ContactButtons from "@/components/ContactButtons";
import { authenticatedAdminRequest } from "@/lib/adminSession";
import { VEHICLE_NAMES, ago } from "@/lib/contact";

const REFRESH_MS = 20000;
const card = "rounded-2xl border border-[#2a5245] bg-[#16352c]";
const percent = (part, whole) => (whole ? `${Math.round((part / whole) * 100)}%` : "–");

const waitedMinutes = (since) =>
    Math.max(0, Math.floor((Date.now() - new Date(since).getTime()) / 60000));

// The admin's home: who is waiting, whom to call, what is pending.
// Everything else in the dashboard is one menu click away.
export default function TodayPage() {
    const [data, setData] = useState(null);
    const [error, setError] = useState("");
    const [loading, setLoading] = useState(false);

    const load = useCallback(async () => {
        setLoading(true);
        try {
            setData(await authenticatedAdminRequest("/admin/operations/today"));
            setError("");
        } catch (err) {
            setError(err.message);
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        load();
        const timer = setInterval(() => {
            if (!document.hidden) load();
        }, REFRESH_MS);
        return () => clearInterval(timer);
    }, [load]);

    return (
        <AdminShell title="Aaj">
            <div className="space-y-8">
                {error && (
                    <p role="alert" className="rounded-xl bg-[#5b1f1f] p-4 text-sm font-semibold text-white">
                        Data load nahi hua: {error}
                    </p>
                )}
                {!data && !error && <p className="text-[#c3d2cb]">Load ho raha hai…</p>}

                {data && (
                    <>
                        <WaitingRides rides={data.waitingRides} onRefresh={load} loading={loading} />
                        <Cities cities={data.cities} elsewhere={data.elsewhere} />
                        <Numbers today={data.today} week={data.week} ongoing={data.ongoing} />
                        <Todo todo={data.todo} />
                    </>
                )}
            </div>
        </AdminShell>
    );
}

function WaitingRides({ rides, onRefresh, loading }) {
    return (
        <section aria-labelledby="waiting-title">
            <div className="mb-3 flex items-center justify-between gap-4">
                <h2 id="waiting-title" className="text-xl font-extrabold">
                    {rides.length ? `${rides.length} savari intezar mein` : "Savariyan"}
                </h2>
                <button
                    type="button"
                    onClick={onRefresh}
                    disabled={loading}
                    className="flex min-h-10 items-center gap-2 rounded-lg border border-[#3b7260] px-3 text-sm font-semibold text-[#d6ebe1] hover:bg-[#1e4638] disabled:opacity-60"
                >
                    <RefreshCw size={15} className={loading ? "animate-spin" : ""} aria-hidden="true" />
                    Refresh
                </button>
            </div>

            {rides.length === 0 ? (
                <p className={`${card} flex items-center gap-3 p-5 text-[#c3d2cb]`}>
                    <CheckCircle2 size={20} className="shrink-0 text-[#4cc795]" aria-hidden="true" />
                    Abhi koi savari intezar mein nahi. Nayi ride aate hi yahan nazar aayegi.
                </p>
            ) : (
                <ul className="space-y-4">
                    {rides.map((ride) => (
                        <WaitingRide key={ride.id} ride={ride} />
                    ))}
                </ul>
            )}
        </section>
    );
}

function WaitingRide({ ride }) {
    const minutes = waitedMinutes(ride.waitingSince);
    const urgent = ride.offers === 0 && minutes >= 2;
    const summary = `${VEHICLE_NAMES[ride.vehicleType] || ride.vehicleType}, Rs ${ride.requestedPrice}, ${ride.distanceKm} km`;

    return (
        <li className={`${card} ${urgent ? "border-[#f0b429]" : ""} p-5`}>
            <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                    <p className="text-lg font-extrabold">{summary}</p>
                    <p className="mt-1 text-sm text-[#c3d2cb]">
                        {ride.passenger} ·{" "}
                        <a
                            href={`https://www.google.com/maps?q=${ride.pickup.latitude},${ride.pickup.longitude}`}
                            target="_blank"
                            rel="noreferrer"
                            className="underline underline-offset-2"
                        >
                            Pickup map par dekhein
                        </a>
                    </p>
                    <p className={`mt-2 text-sm font-bold ${urgent ? "text-[#f5c97a]" : "text-[#c3d2cb]"}`}>
                        {minutes} minute se intezar ·{" "}
                        {ride.offers ? `${ride.offers} offer aa chuki` : "Abhi koi offer nahi"}
                    </p>
                </div>
                <ContactButtons phone={ride.phone} name={ride.passenger} />
            </div>

            {ride.offers === 0 && (
                <div className="mt-4 border-t border-[#2a5245] pt-4">
                    {ride.drivers.length === 0 ? (
                        <p className="text-sm text-[#c3d2cb]">
                            Is gaari ka koi approved driver 40 km mein nahi.
                        </p>
                    ) : (
                        <>
                            <p className="mb-2 text-sm font-semibold text-[#d6ebe1]">
                                Qareebi driver ko call karein aur Online hone ko kahein:
                            </p>
                            <ul className="divide-y divide-[#2a5245]">
                                {ride.drivers.map((driver) => (
                                    <li key={driver.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                                        <div>
                                            <p className="font-bold">{driver.name}</p>
                                            <p className="text-sm text-[#c3d2cb]">
                                                {driver.km} km ·{" "}
                                                {driver.ready ? (
                                                    <span className="font-semibold text-[#4cc795]">Online</span>
                                                ) : (
                                                    `aakhri location ${ago(driver.lastSeenAt)} pehle`
                                                )}
                                            </p>
                                        </div>
                                        <ContactButtons
                                            phone={driver.phone}
                                            name={driver.name}
                                            message={`Assalam o Alaikum ${driver.name}, Safar par ek savari intezar mein hai: ${summary}. App khol kar Online karein aur offer bhejein.`}
                                        />
                                    </li>
                                ))}
                            </ul>
                        </>
                    )}
                </div>
            )}
        </li>
    );
}

function Cities({ cities, elsewhere }) {
    return (
        <section aria-labelledby="city-title">
            <h2 id="city-title" className="mb-3 text-xl font-extrabold">Drivers abhi tayyar</h2>
            <div className="grid gap-4 sm:grid-cols-2">
                {cities.map((city) => (
                    <div key={city.key} className={`${card} p-5`}>
                        <p className="text-sm font-semibold text-[#c3d2cb]">{city.name}</p>
                        <p className="mt-1 text-3xl font-extrabold">
                            {city.ready}
                            <span className="ml-2 text-base font-semibold text-[#c3d2cb]">
                                / {city.approved} approved
                            </span>
                        </p>
                        {city.approved === 0 ? (
                            <p className="mt-3 text-sm text-[#f5c97a]">
                                Yahan abhi koi approved driver nahi. Pehle driver banayein, phir passengers bulayein.
                            </p>
                        ) : city.ready === 0 && (
                            <Link
                                href={`/dashboard/driver-calls?city=${city.key}`}
                                className="mt-3 inline-flex items-center gap-1.5 text-sm font-bold text-[#f5c97a] underline underline-offset-2"
                            >
                                Drivers ko call karein
                                <ArrowRight size={15} aria-hidden="true" />
                            </Link>
                        )}
                    </div>
                ))}
            </div>
            {elsewhere.approved > 0 && (
                <p className="mt-3 text-sm text-[#9fb8ae]">
                    {elsewhere.approved} approved drivers ki location in dono shehron se bahar hai ya kabhi mili hi nahi.
                </p>
            )}
        </section>
    );
}

function Numbers({ today, week, ongoing }) {
    const items = [
        ["Requests", today.requests, `7 din: ${week.requests}`],
        ["Offer mili", percent(today.withOffer, today.requests), `7 din: ${percent(week.withOffer, week.requests)}`],
        ["Mukammal", today.completed, `7 din: ${week.completed}`],
        ["Abhi chal rahi", ongoing, "driver mil chuka"],
    ];
    return (
        <section aria-labelledby="numbers-title">
            <h2 id="numbers-title" className="mb-3 text-xl font-extrabold">Aaj ki rides</h2>
            <dl className={`${card} grid grid-cols-2 gap-y-5 p-5 lg:grid-cols-4`}>
                {items.map(([label, value, note]) => (
                    <div key={label}>
                        <dt className="text-sm font-semibold text-[#c3d2cb]">{label}</dt>
                        <dd className="mt-1 text-3xl font-extrabold tabular-nums">{value}</dd>
                        <dd className="mt-1 text-xs text-[#9fb8ae]">{note}</dd>
                    </div>
                ))}
            </dl>
        </section>
    );
}

function Todo({ todo }) {
    const items = [
        { count: todo.openSos, text: "SOS alert khula hai", href: "/dashboard/sos-alerts", urgent: true },
        { count: todo.documentsToReview, text: "driver ke documents check karne hain", href: "/dashboard/drivers" },
        { count: todo.openComplaints, text: "complaint ka jawab dena hai", href: "/dashboard/complaints" },
    ].filter((item) => item.count > 0);

    return (
        <section aria-labelledby="todo-title">
            <h2 id="todo-title" className="mb-3 text-xl font-extrabold">Baqi kaam</h2>
            <ul className={`${card} divide-y divide-[#2a5245]`}>
                {[...items, { text: "Drivers ko call karein (adhooray aur offline)", href: "/dashboard/driver-calls" }].map((item) => (
                    <li key={item.href}>
                        <Link
                            href={item.href}
                            className={`flex min-h-14 items-center justify-between gap-4 px-5 py-3 font-semibold hover:bg-[#1e4638] ${item.urgent ? "text-[#f5a3a3]" : ""}`}
                        >
                            <span>{item.count ? `${item.count} ` : ""}{item.text}</span>
                            <ArrowRight size={17} aria-hidden="true" />
                        </Link>
                    </li>
                ))}
            </ul>
        </section>
    );
}
