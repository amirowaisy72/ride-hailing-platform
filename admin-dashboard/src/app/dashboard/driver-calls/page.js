"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import AdminShell from "@/components/AdminShell";
import ContactButtons from "@/components/ContactButtons";
import { authenticatedAdminRequest } from "@/lib/adminSession";
import { ago } from "@/lib/contact";

const PAGE_SIZE = 25;

const GROUPS = [
    { key: "OFFLINE", label: "Approved, offline", help: "Ye aaj hi savari le sakte hain. Sab se pehle inhein call karein." },
    { key: "INCOMPLETE", label: "Adhooray", help: "Register kiya magar documents ya gaari baqi hai. Call par saath mukammal karwayen." },
    { key: "REVIEW", label: "Aap ki taraf se baqi", help: "Inhon ne sab bhej diya. Drivers page par documents check karke approve karein." },
];

const CITIES = [
    { key: "", label: "Sab shehar" },
    { key: "khanpur", label: "Khanpur" },
    { key: "islamabad", label: "Islamabad" },
    { key: "unknown", label: "Pata nahi" },
];

const OUTCOMES = {
    WILL_COME: "Online aayega",
    NO_ANSWER: "Nahi uthaya",
    NEEDS_HELP: "Madad chahiye",
    NOT_INTERESTED: "Dilchaspi nahi",
};

const DOCUMENTS = {
    CNIC_FRONT: "CNIC front",
    CNIC_BACK: "CNIC back",
    DRIVING_LICENSE: "License",
    VEHICLE_REGISTRATION: "Registration",
};

function reasonFor(driver) {
    if (driver.group === "OFFLINE") {
        return driver.noVehicle
            ? "Approved hai, magar app mein gaari chuni hui nahi"
            : `Aakhri dafa ${ago(driver.lastSeenAt)} pehle aaya`;
    }
    if (driver.group === "REVIEW") return "Documents aur gaari mukammal, approval baqi";
    const missing = driver.missingDocuments.map((type) => DOCUMENTS[type] || type);
    if (driver.needsVehicle) missing.push("gaari ki tafseel");
    return `Baqi: ${missing.join(", ")}`;
}

function messageFor(driver) {
    if (driver.group === "OFFLINE") {
        return `Assalam o Alaikum ${driver.name}, Safar par savariyan aa rahi hain. App khol kar Online karein, savari ki khabar foran mil jayegi.`;
    }
    return `Assalam o Alaikum ${driver.name}, aap ka Safar driver account thora sa adhoora hai. Hum 5 minute mein aap ke saath mukammal karwa dete hain. Kis waqt baat karein?`;
}

export default function DriverCallsPage() {
    const [drivers, setDrivers] = useState(null);
    const [error, setError] = useState("");
    const [group, setGroup] = useState("OFFLINE");
    const [city, setCity] = useState("");
    const [onlyPhone, setOnlyPhone] = useState(true);
    const [limit, setLimit] = useState(PAGE_SIZE);
    const [savingId, setSavingId] = useState("");

    const load = useCallback(async () => {
        try {
            const data = await authenticatedAdminRequest("/admin/operations/driver-calls");
            setDrivers(data.drivers);
            setError("");
        } catch (err) {
            setError(err.message);
        }
    }, []);

    useEffect(() => {
        const wanted = new URLSearchParams(window.location.search).get("city");
        if (CITIES.some((item) => item.key === wanted)) setCity(wanted);
        load();
    }, [load]);

    async function record(driver, outcome) {
        setSavingId(driver.id);
        try {
            const data = await authenticatedAdminRequest(
                `/admin/operations/driver-calls/${driver.id}`,
                { method: "POST", body: JSON.stringify({ outcome }) }
            );
            setDrivers((list) =>
                list.map((item) => (item.id === driver.id ? { ...item, lastCall: data.lastCall } : item))
            );
            setError("");
        } catch (err) {
            setError(err.message);
        } finally {
            setSavingId("");
        }
    }

    const inCity = useMemo(
        () =>
            (drivers || []).filter((driver) =>
                !city ? true : city === "unknown" ? !driver.city : driver.city === city
            ),
        [drivers, city]
    );

    // Never called first, then the most recently active: the person most
    // likely to pick up and come online is always at the top.
    const shown = useMemo(
        () =>
            inCity
                .filter((driver) => driver.group === group && (!onlyPhone || driver.phone))
                .sort(
                    (a, b) =>
                        Number(Boolean(a.lastCall)) - Number(Boolean(b.lastCall)) ||
                        new Date(b.lastSeenAt || b.registeredAt) - new Date(a.lastSeenAt || a.registeredAt)
                ),
        [inCity, group, onlyPhone]
    );
    const withoutPhone = inCity.filter((driver) => driver.group === group && !driver.phone).length;

    const pick = (setter) => (value) => {
        setter(value);
        setLimit(PAGE_SIZE);
    };

    return (
        <AdminShell title="Drivers ko call karein">
            {error && (
                <p role="alert" className="mb-5 rounded-xl bg-[#5b1f1f] p-4 text-sm font-semibold text-white">{error}</p>
            )}

            <div role="tablist" aria-label="Drivers ki qisam" className="flex flex-wrap gap-2">
                {GROUPS.map((item) => (
                    <button
                        key={item.key}
                        type="button"
                        role="tab"
                        aria-selected={group === item.key}
                        onClick={() => pick(setGroup)(item.key)}
                        className={`min-h-11 rounded-xl px-4 text-sm font-bold ${
                            group === item.key
                                ? "bg-[#087F5B] text-white"
                                : "border border-[#2a5245] text-[#d6ebe1] hover:bg-[#1e4638]"
                        }`}
                    >
                        {item.label} ({inCity.filter((driver) => driver.group === item.key).length})
                    </button>
                ))}
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-3">
                <label className="flex items-center gap-2 text-sm font-semibold text-[#c3d2cb]">
                    Shehar
                    <select
                        value={city}
                        onChange={(event) => pick(setCity)(event.target.value)}
                        className="min-h-10 rounded-lg border border-[#3b7260] bg-[#16352c] px-3 text-white"
                    >
                        {CITIES.map((item) => (
                            <option key={item.key} value={item.key}>{item.label}</option>
                        ))}
                    </select>
                </label>
                <label className="flex min-h-10 items-center gap-2 text-sm font-semibold text-[#c3d2cb]">
                    <input
                        type="checkbox"
                        checked={onlyPhone}
                        onChange={(event) => pick(setOnlyPhone)(event.target.checked)}
                        className="h-4 w-4 accent-[#0aa06f]"
                    />
                    Sirf jin ka number hai{withoutPhone ? ` (${withoutPhone} ka nahi)` : ""}
                </label>
            </div>

            <p className="mt-5 max-w-[65ch] text-sm text-[#c3d2cb]">
                {GROUPS.find((item) => item.key === group).help}
            </p>

            {drivers === null && !error && <p className="mt-6 text-[#c3d2cb]">Load ho raha hai…</p>}
            {drivers !== null && shown.length === 0 && (
                <p className="mt-6 rounded-2xl border border-[#2a5245] bg-[#16352c] p-5 text-[#c3d2cb]">
                    Is filter mein koi driver nahi.
                </p>
            )}

            <ul className="mt-5 space-y-3">
                {shown.slice(0, limit).map((driver) => (
                    <li key={driver.id} className="rounded-2xl border border-[#2a5245] bg-[#16352c] p-4">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                            <div className="min-w-0">
                                <p className="font-extrabold">{driver.name}</p>
                                <p className="mt-0.5 text-sm text-[#c3d2cb]">{reasonFor(driver)}</p>
                                {!driver.phone && driver.email && (
                                    <p className="mt-0.5 text-sm text-[#9fb8ae]">{driver.email}</p>
                                )}
                            </div>
                            <ContactButtons phone={driver.phone} name={driver.name} message={messageFor(driver)} />
                        </div>
                        {driver.phone && (
                            <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[#2a5245] pt-3 text-sm">
                                <span className="mr-1 text-[#9fb8ae]">
                                    {driver.lastCall
                                        ? `${ago(driver.lastCall.at)} pehle: ${OUTCOMES[driver.lastCall.outcome]}`
                                        : "Call ka nateeja:"}
                                </span>
                                {Object.entries(OUTCOMES).map(([key, label]) => (
                                    <button
                                        key={key}
                                        type="button"
                                        disabled={savingId === driver.id}
                                        aria-pressed={driver.lastCall?.outcome === key}
                                        onClick={() => record(driver, key)}
                                        className={`min-h-9 rounded-lg px-3 text-xs font-bold disabled:opacity-50 ${
                                            driver.lastCall?.outcome === key
                                                ? "bg-[#087F5B] text-white"
                                                : "border border-[#2a5245] text-[#d6ebe1] hover:bg-[#1e4638]"
                                        }`}
                                    >
                                        {label}
                                    </button>
                                ))}
                            </div>
                        )}
                    </li>
                ))}
            </ul>

            {shown.length > limit && (
                <button
                    type="button"
                    onClick={() => setLimit((value) => value + PAGE_SIZE)}
                    className="mt-5 min-h-11 w-full rounded-xl border border-[#3b7260] text-sm font-bold text-[#d6ebe1] hover:bg-[#1e4638]"
                >
                    Aur dikhayein ({shown.length - limit})
                </button>
            )}
        </AdminShell>
    );
}
