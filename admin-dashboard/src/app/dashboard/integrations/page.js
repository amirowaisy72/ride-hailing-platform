
"use client";

import { useEffect, useState } from "react";
import AdminShell from "@/components/AdminShell";
import { useAdminDialog } from "@/components/AdminDialog";
import { authenticatedAdminRequest } from "@/lib/adminSession";
import {
    Plug, ExternalLink, ShieldCheck, Server,
    Database, Mail, Map, GitBranch, Smartphone,
    Bell, Cloud, KeyRound, Radio, LocateFixed,
} from "lucide-react";

const integrations = [
    {
        name: "Socket.IO / WebSockets",
        purpose: "Real-time rides, driver location and status updates",
        icon: Radio,
        url: "https://socket.io/",
    },
    {
        name: "Background Geolocation",
        purpose: "Driver location tracking in background",
        icon: LocateFixed,
        url: "https://github.com/Cap-go/capacitor-background-geolocation",
    },
    {
        name: "OSRM Routing",
        purpose: "Driving routes, distance and ETA calculation",
        icon: Map,
        url: "https://project-osrm.org/",
    },
    {
        name: "OpenStreetMap Nominatim",
        purpose: "Address search and reverse geocoding",
        icon: Map,
        url: "https://nominatim.org/",
    },
    {
        name: "Firebase Authentication",
        purpose: "Google Sign-In and account authentication",
        icon: ShieldCheck,
        url: "https://console.firebase.google.com/",
    },
    {
        name: "Firebase Cloud Messaging",
        purpose: "Android push notifications",
        icon: Bell,
        url: "https://console.firebase.google.com/",
    },
    {
        name: "Google Cloud Console",
        purpose: "OAuth branding, credentials and APIs",
        icon: KeyRound,
        url: "https://console.cloud.google.com/",
    },
    {
        name: "Google Search Console",
        purpose: "Website ownership and verification",
        icon: ShieldCheck,
        url: "https://search.google.com/search-console",
    },
    {
        name: "Render",
        purpose: "Backend API, WebSocket and hosting",
        icon: Server,
        url: "https://dashboard.render.com/",
    },
    {
        name: "MongoDB",
        purpose: "Users, rides, parcels and application data",
        icon: Database,
        url: "https://cloud.mongodb.com/",
    },
    {
        name: "Gmail SMTP",
        purpose: "Email OTP delivery",
        icon: Mail,
        url: "https://myaccount.google.com/apppasswords",
    },
    {
        name: "Cloudinary",
        purpose: "Images and document uploads",
        icon: Cloud,
        url: "https://console.cloudinary.com/",
    },
    {
        name: "MapLibre / Map Services",
        purpose: "Maps, location and route visualization",
        icon: Map,
        url: "https://maplibre.org/",
    },
    {
        name: "GitHub",
        purpose: "Source code and deployment integration",
        icon: GitBranch,
        url: "https://github.com/",
    },
    {
        name: "Capacitor / Android",
        purpose: "Native APK, permissions and device features",
        icon: Smartphone,
        url: "https://capacitorjs.com/",
    },
];

export default function IntegrationsPage() {
    const { confirmDialog } = useAdminDialog();
    const [statuses, setStatuses] = useState({});
    const [error, setError] = useState("");
    const [loading, setLoading] = useState(true);
    const [settings, setSettings] = useState([]);
    const [savingKey, setSavingKey] = useState(null);
    const [auditLogs, setAuditLogs] = useState([]);
    const [testResults, setTestResults] = useState({});
    const [testingId, setTestingId] = useState(null);
    const [alertEmail, setAlertEmail] = useState("");
    const [alertEmailEffective, setAlertEmailEffective] = useState(null);
    const [alertEmailSource, setAlertEmailSource] = useState(null);
    const [alertEmailSaving, setAlertEmailSaving] = useState(false);
    const [alertEmailMessage, setAlertEmailMessage] = useState(null);

    async function testIntegration(id) {
        setTestingId(id);
        try {
            const data = await authenticatedAdminRequest(
                `/admin/integrations/${id}/test`,
                { method: "POST" }
            );
            setTestResults((prev) => ({ ...prev, [id]: data }));
        } catch (err) {
            setTestResults((prev) => ({
                ...prev,
                [id]: { healthy: false, message: err.message },
            }));
        } finally {
            setTestingId(null);
        }
    }

    async function loadAuditLogs() {
        try {
            const data = await authenticatedAdminRequest(
                "/admin/integrations/audit-logs"
            );
            setAuditLogs(data.logs || []);
        } catch (err) {
            setError(err.message);
        }
    }

    async function loadRideAlertEmail() {
        try {
            const data = await authenticatedAdminRequest(
                "/admin/integrations/settings/admin-ride-alerts"
            );
            const setting = data.setting || {};
            setAlertEmail(setting.email || "");
            setAlertEmailEffective(setting.effectiveEmail || null);
            setAlertEmailSource(setting.source || null);
        } catch (err) {
            setError(err.message);
        }
    }

    async function saveRideAlertEmail() {
        const email = alertEmail.trim();

        if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            setAlertEmailMessage({
                type: "error",
                text: "Enter a valid email address.",
            });
            return;
        }

        setAlertEmailSaving(true);
        setAlertEmailMessage(null);

        try {
            const data = await authenticatedAdminRequest(
                "/admin/integrations/settings/admin-ride-alerts",
                {
                    method: "PUT",
                    body: JSON.stringify({ email }),
                }
            );
            const setting = data.setting || {};
            setAlertEmail(setting.email || "");
            setAlertEmailEffective(setting.effectiveEmail || null);
            setAlertEmailSource(setting.source || null);
            setAlertEmailMessage({
                type: "success",
                text: "Ride alert email saved.",
            });
        } catch (err) {
            setAlertEmailMessage({ type: "error", text: err.message });
        } finally {
            setAlertEmailSaving(false);
        }
    }

    async function loadSettings() {
        try {
            const data = await authenticatedAdminRequest("/admin/integrations/settings");
            setSettings(data.settings || []);
        } catch (err) {
            setError(err.message);
        }
    }

    async function toggleIntegration(key, enabled) {
        if (!(await confirmDialog(
            `Are you sure you want to turn ${enabled ? "ON" : "OFF"} ${key.replaceAll("-", " ")}?`,
            { danger: !enabled }
        ))) return;

        setSavingKey(key);
        setError("");

        try {
            await authenticatedAdminRequest(`/admin/integrations/settings/${key}`, {
                method: "PATCH",
                body: JSON.stringify({ enabled }),
            });
            await loadSettings();
            await loadAuditLogs();
        } catch (err) {
            setError(err.message);
        } finally {
            setSavingKey(null);
        }
    }

    async function refreshIntegrations() {
        setLoading(true);
        setError("");
        await Promise.all([loadSettings(), loadAuditLogs(), loadRideAlertEmail()]);

        try {
            const data = await authenticatedAdminRequest("/admin/integrations");
            const next = {};

            for (const item of data.integrations || []) {
                next[item.id] = item;
            }

            setStatuses(next);
        } catch (err) {
            setError(err.message);
        } finally {
            setLoading(false);
        }
    }

    useEffect(() => {
        loadSettings();
        loadAuditLogs();
        loadRideAlertEmail();

        authenticatedAdminRequest("/admin/integrations")
            .then((data) => {
                const next = {};
                for (const item of data.integrations || []) {
                    next[item.id] = item;
                }
                setStatuses(next);
            })
            .catch((err) => setError(err.message))
            .finally(() => setLoading(false));
    }, []);

    const ids = {
        "Firebase Authentication": "firebase",
        "Firebase Cloud Messaging": "fcm",
        "Google Cloud Console": "google-oauth",
        "Google Search Console": "search-console",
        "Render": "render",
        "MongoDB": "mongodb",
        "OSRM Routing": "osrm",
        "OpenStreetMap Nominatim": "nominatim",
        "Gmail SMTP": "smtp",
        "Cloudinary": "cloudinary",
        "MapLibre / Map Services": "maplibre",
        "GitHub": "github",
        "Capacitor / Android": "capacitor",
        "Socket.IO / WebSockets": "socketio",
        "Background Geolocation": "background-geolocation",
        "Background Geolocation": "background-geolocation",
        "Socket.IO / WebSockets": "socketio",
    };

    return (
        <AdminShell title="Integrations">
            <div className="space-y-6">
                {error && (
                    <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
                        API Error: {error}
                    </div>
                )}
                <section className="rounded-3xl bg-white p-6 shadow-sm">
                    <div className="mb-5 flex justify-end">
                        <button
                            type="button"
                            onClick={refreshIntegrations}
                            disabled={loading}
                            className="rounded-xl bg-[#087F5B] px-5 py-3 text-sm font-bold text-white disabled:opacity-50"
                        >
                            {loading ? "Checking..." : "↻ Refresh Status"}
                        </button>
                    </div>
                    <div className="flex items-center gap-3">
                        <div className="rounded-2xl bg-emerald-50 p-3">
                            <Plug className="text-[#087F5B]" size={25} />
                        </div>
                        <div>
                            <h1 className="text-2xl font-extrabold">
                                Integrations Control Center
                            </h1>
                            <p className="mt-1 text-sm text-slate-500">
                                Manage Safar's external services and infrastructure.
                            </p>
                        </div>
                    </div>

                    <div className="mt-6 rounded-xl bg-slate-50 p-4">
                        <p className="text-sm font-semibold text-slate-700">
                            {integrations.length} integrations listed ·{" "}
                            {Object.values(statuses).filter((item) => item.configured).length} configured
                        </p>
                        <p className="mt-1 text-xs text-slate-500">
                            Configuration monitoring, service controls and audit history.
                        </p>
                    </div>
                </section>

                <section className="rounded-3xl bg-white p-6 shadow-sm">
                    <h2 className="text-xl font-bold">Integration Controls</h2>

                    <div className="mt-5 divide-y">
                        {settings.map((setting) => (
                            <div
                                key={setting.key}
                                className="flex items-center justify-between gap-4 py-4"
                            >
                                <div>
                                    <p className="font-semibold capitalize">
                                        {setting.key.replaceAll("-", " ")}
                                    </p>
                                    <p className="text-xs text-slate-500">
                                        {({
                                            "google-login": "Controls Google Sign-In",
                                            "push-notifications": "Controls Firebase push notifications",
                                            "otp-email": "Controls OTP email delivery",
                                            "maps-routing": "Controls maps and route requests",
                                            "cloudinary-uploads": "Controls Cloudinary uploads",
                                        })[setting.key]}
                                    </p>
                                </div>

                                <button
                                    type="button"
                                    role="switch"
                                    aria-checked={setting.enabled}
                                    disabled={savingKey !== null}
                                    onClick={() =>
                                        toggleIntegration(setting.key, !setting.enabled)
                                    }
                                    className={`rounded-xl px-5 py-2 font-bold text-white disabled:opacity-50 ${setting.enabled ? "bg-[#087F5B]" : "bg-slate-500"
                                        }`}
                                >
                                    {savingKey === setting.key
                                        ? "Saving..."
                                        : setting.enabled ? "ON" : "OFF"}
                                </button>
                            </div>
                        ))}
                    </div>
                </section>

                <section className="rounded-3xl bg-white p-6 shadow-sm">
                    <h2 className="text-xl font-bold">Ride Alert Email</h2>
                    <p className="mt-1 text-sm text-slate-500">
                        When a new ride goes live, the admin alert email
                        is sent to this address. Leave it blank to fall
                        back to the server&apos;s ADMIN_EMAIL setting.
                    </p>

                    <p className="mt-4 text-sm text-slate-700">
                        Currently sending to:{" "}
                        <span className="font-semibold">
                            {alertEmailEffective || "No recipient configured"}
                        </span>
                        {alertEmailSource === "dashboard" && (
                            <span className="text-slate-500">
                                {" "}
                                (saved here)
                            </span>
                        )}
                        {alertEmailSource === "env" && (
                            <span className="text-slate-500">
                                {" "}
                                (from server ADMIN_EMAIL)
                            </span>
                        )}
                    </p>

                    <div className="mt-4 flex flex-wrap items-center gap-3">
                        <input
                            type="email"
                            value={alertEmail}
                            onChange={(event) =>
                                setAlertEmail(event.target.value)
                            }
                            placeholder="admin@example.com"
                            className="w-full max-w-md rounded-xl border border-slate-200 px-4 py-3 text-sm outline-none focus:border-[#087F5B]"
                        />
                        <button
                            type="button"
                            onClick={saveRideAlertEmail}
                            disabled={alertEmailSaving}
                            className="rounded-xl bg-[#087F5B] px-5 py-3 text-sm font-bold text-white disabled:opacity-50"
                        >
                            {alertEmailSaving ? "Saving..." : "Save"}
                        </button>
                    </div>

                    {alertEmailMessage && (
                        <p
                            role="alert"
                            className={`mt-4 rounded-xl p-4 text-sm ${alertEmailMessage.type === "success"
                                ? "bg-emerald-50 text-emerald-700"
                                : "bg-red-50 text-red-700"
                                }`}
                        >
                            {alertEmailMessage.text}
                        </p>
                    )}
                </section>

                <section className="rounded-3xl bg-white p-6 shadow-sm">
                    <h2 className="text-xl font-bold">Integration Audit Logs</h2>

                    <div className="mt-5 overflow-x-auto">
                        <table className="w-full text-left text-sm">
                            <thead>
                                <tr className="border-b text-slate-500">
                                    <th className="p-3">Integration</th>
                                    <th className="p-3">Change</th>
                                    <th className="p-3">Admin</th>
                                    <th className="p-3">Date</th>
                                </tr>
                            </thead>
                            <tbody>
                                {auditLogs.map((log) => (
                                    <tr key={log._id} className="border-b">
                                        <td className="p-3">{log.integration}</td>
                                        <td className="p-3">
                                            {log.previousValue ? "ON" : "OFF"}
                                            {" → "}
                                            {log.newValue ? "ON" : "OFF"}
                                        </td>
                                        <td className="p-3">
                                            {log.performedBy?.email || "Unknown"}
                                        </td>
                                        <td className="p-3">
                                            {new Date(log.createdAt).toLocaleString()}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>

                        {auditLogs.length === 0 && (
                            <p className="py-6 text-center text-slate-500">
                                No integration changes recorded yet.
                            </p>
                        )}
                    </div>
                </section>

                <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                    {integrations.map((item) => {
                        const Icon = item.icon;

                        return (
                            <article
                                key={item.name}
                                className="rounded-2xl border border-slate-100 bg-white p-5 shadow-sm"
                            >
                                <div className="flex items-start justify-between">
                                    <div className="rounded-xl bg-emerald-50 p-3">
                                        {Icon ? <Icon size={22} className="text-[#087F5B]" /> : <Plug size={22} className="text-[#087F5B]" />}
                                    </div>
                                    <span className="rounded-lg bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600">
                                        {loading
                                            ? "Checking..."
                                            : testResults[ids[item.name]]?.healthy === true
                                                ? "Connected"
                                                : testResults[ids[item.name]]?.healthy === false
                                                    ? "Connection failed"
                                                    : !statuses[ids[item.name]]
                                                        ? "Not checked"
                                                        : statuses[ids[item.name]].healthy === false
                                                            ? "Disconnected"
                                                            : statuses[ids[item.name]].healthy === true
                                                                ? "Connected"
                                                                : statuses[ids[item.name]].initialized
                                                                    ? "Initialized"
                                                                    : statuses[ids[item.name]].configured
                                                                        ? "Configured"
                                                                        : "Not checked"}
                                    </span>
                                </div>

                                <h2 className="mt-4 font-bold">
                                    {item.name}
                                </h2>

                                {statuses[ids[item.name]]?.healthNote && (
                                    <p className="mt-2 text-xs text-slate-500">
                                        {statuses[ids[item.name]].healthNote}
                                    </p>
                                )}

                                <p className="mt-2 min-h-12 text-sm text-slate-500">
                                    {item.purpose}
                                </p>

                                {ids[item.name] && (
                                    <button
                                        type="button"
                                        disabled={testingId !== null}
                                        onClick={() => testIntegration(ids[item.name])}
                                        className="mt-4 mr-3 rounded-lg border px-3 py-2 text-sm font-semibold disabled:opacity-50"
                                    >
                                        {testingId === ids[item.name] ? "Testing..." : "Test Connection"}
                                    </button>
                                )}

                                {testResults[ids[item.name]] && (
                                    <p className={`mt-2 text-xs ${testResults[ids[item.name]].healthy === true
                                        ? "text-green-700"
                                        : testResults[ids[item.name]].healthy === false
                                            ? "text-red-600"
                                            : "text-slate-500"
                                        }`}>
                                        <>
                                            {testResults[ids[item.name]].message}
                                            {testResults[ids[item.name]].checkedAt && (
                                                <span className="mt-1 block text-slate-500">
                                                    Checked: {new Date(
                                                        testResults[ids[item.name]].checkedAt
                                                    ).toLocaleString()}
                                                </span>
                                            )}
                                        </>
                                    </p>
                                )}

                                <a
                                    href={item.url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="mt-4 inline-flex items-center gap-2 text-sm font-bold text-[#087F5B]"
                                >
                                    Open Dashboard
                                    <ExternalLink size={15} />
                                </a>
                            </article>
                        );
                    })}
                </section>
            </div>
        </AdminShell>
    );
}
