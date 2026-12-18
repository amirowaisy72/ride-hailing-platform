"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
    LayoutDashboard, Users, CarFront, Route, Wallet,
    SlidersHorizontal, ShieldCheck, Menu, X, LogOut,
    ChevronDown, Bell, Flag, ShoppingBag, Search, Phone,
    Map as MapIcon,
} from "lucide-react";

import {
    getAdminSession,
    clearAdminSession,
    authenticatedAdminRequest,
} from "@/lib/adminSession";

// Update 2/3 (5 Dec 2026): global new-ride alert popups on every
// dashboard page, plus the Live Map page in the navigation below.
import AdminRideAlerts from "@/components/AdminRideAlerts";

// The menu follows the admin's day: what is used daily is always open,
// the rest sits in groups that stay closed until needed. The group of
// the current page opens by itself.
const dailyLinks = [
    { label: "Aaj", href: "/dashboard", icon: LayoutDashboard },
    { label: "Drivers ko call karein", href: "/dashboard/driver-calls", icon: Phone },
    { label: "Live Map", href: "/dashboard/live-map", icon: MapIcon },
    { label: "Rides", href: "/dashboard/rides", icon: Route },
    { label: "Drivers", href: "/dashboard/drivers", icon: CarFront },
    { label: "Passengers", href: "/dashboard/passengers", icon: Users },
    { label: "Complaints", href: "/dashboard/complaints", icon: Flag },
];

const groups = [
    {
        label: "Rides ka record",
        icon: Route,
        links: [
            { label: "Aaj ki rides", href: "/dashboard/today-rides" },
            { label: "Ride Alerts", href: "/dashboard/ride-alerts" },
            { label: "SOS Alerts", href: "/dashboard/sos-alerts" },
            { label: "Tafseeli report", href: "/dashboard/overview" },
        ],
    },
    {
        label: "Log aur gaariyan",
        icon: Search,
        links: [
            { label: "Email se user dhoondein", href: "/dashboard/user-lookup" },
            { label: "Gaariyan (Vehicles)", href: "/dashboard/vehicles" },
            { label: "Feedbacks", href: "/dashboard/feedbacks" },
        ],
    },
    {
        label: "Message bhejein",
        icon: Bell,
        links: [
            { label: "Notifications", href: "/dashboard/notifications" },
            { label: "Announcements", href: "/dashboard/announcements" },
        ],
    },
    {
        label: "Doosri services",
        icon: ShoppingBag,
        links: [
            { label: "Parcels", href: "/dashboard/parcels" },
            { label: "Buy & Deliver", href: "/dashboard/buy-deliver" },
            { label: "Rentals", href: "/dashboard/rentals" },
        ],
    },
    {
        label: "Paisa",
        icon: Wallet,
        links: [
            { label: "Wallets", href: "/dashboard/wallets" },
            { label: "Settlements", href: "/dashboard/settlements" },
            { label: "Bank Transfers", href: "/dashboard/bank-transfers" },
        ],
    },
    {
        label: "Settings",
        icon: SlidersHorizontal,
        links: [
            { label: "Shehar aur ilaqe", href: "/dashboard/cities" },
            { label: "Kiraya (Fares)", href: "/dashboard/fares" },
            { label: "Commission", href: "/dashboard/commission" },
            { label: "Payment Gateways", href: "/dashboard/payment-gateways" },
            { label: "App Version", href: "/dashboard/app-version" },
            { label: "Integrations", href: "/dashboard/integrations" },
        ],
    },
];

const isActiveLink = (pathname, href) =>
    pathname === href ||
    (href !== "/dashboard" && pathname.startsWith(`${href}/`));

function NavLink({ link, active, onClick, nested }) {
    const Icon = link.icon;
    return (
        <Link
            href={link.href}
            onClick={onClick}
            aria-current={active ? "page" : undefined}
            className={`flex min-h-11 items-center gap-3 rounded-xl px-4 text-sm font-semibold ${nested ? "pl-12" : ""} ${active
                ? "bg-[#087F5B] text-white"
                : "text-white/75 hover:bg-white/10 hover:text-white"
                }`}
        >
            {Icon && <Icon size={19} aria-hidden="true" />}
            <span className="flex-1">{link.label}</span>
        </Link>
    );
}

function NavGroup({ group, pathname, onNavigate }) {
    const containsPage = group.links.some((link) => isActiveLink(pathname, link.href));
    const [open, setOpen] = useState(containsPage);
    const Icon = group.icon;

    return (
        <div>
            <button
                type="button"
                aria-expanded={open}
                onClick={() => setOpen((value) => !value)}
                className="flex min-h-11 w-full items-center gap-3 rounded-xl px-4 text-left text-sm font-semibold text-white/75 hover:bg-white/10 hover:text-white"
            >
                <Icon size={19} aria-hidden="true" />
                <span className="flex-1">{group.label}</span>
                <ChevronDown
                    size={16}
                    aria-hidden="true"
                    className={`transition-transform ${open ? "rotate-180" : ""}`}
                />
            </button>
            {open && (
                <div className="mt-1 space-y-1">
                    {group.links.map((link) => (
                        <NavLink
                            key={link.href}
                            link={link}
                            nested
                            active={isActiveLink(pathname, link.href)}
                            onClick={onNavigate}
                        />
                    ))}
                </div>
            )}
        </div>
    );
}

export default function AdminShell({ children, title = "Dashboard" }) {
    const router = useRouter();
    const pathname = usePathname();

    const [session, setSession] = useState(null);
    const [checking, setChecking] = useState(true);
    const [menuOpen, setMenuOpen] = useState(false);

    useEffect(() => {
        let cancelled = false;

        async function verify() {
            const stored = getAdminSession();

            if (!stored) {
                router.replace("/");
                return;
            }

            try {
                const result = await authenticatedAdminRequest("/auth/me");

                if (result.user?.role !== "ADMIN") {
                    throw new Error("Administrator access required");
                }

                if (!cancelled) {
                    setSession({ ...stored, user: result.user });
                }
            } catch {
                clearAdminSession();
                router.replace("/");
            } finally {
                if (!cancelled) setChecking(false);
            }
        }

        verify();

        return () => {
            cancelled = true;
        };
    }, [router]);

    async function logout() {
        const stored = getAdminSession();

        try {
            if (stored?.refreshToken) {
                await authenticatedAdminRequest("/auth/logout", {
                    method: "POST",
                    body: JSON.stringify({
                        refreshToken: stored.refreshToken,
                    }),
                });
            }
        } catch {
            // Local session still needs to be cleared.
        } finally {
            clearAdminSession();
            router.replace("/");
        }
    }

    if (checking || !session) {
        return (
            <main className="flex min-h-screen items-center justify-center bg-[#0E241F]">
                <div className="text-center">
                    <ShieldCheck
                        size={38}
                        className="mx-auto animate-pulse text-[#087F5B]"
                    />
                    <p className="mt-4 text-sm font-semibold text-white/70">
                        Verifying administrator session...
                    </p>
                </div>
            </main>
        );
    }

    return (
        <div className="admin-dark min-h-screen bg-[#0E241F] text-white">
            {menuOpen && (
                <button
                    type="button"
                    aria-label="Close navigation"
                    onClick={() => setMenuOpen(false)}
                    className="fixed inset-0 z-40 bg-black/40 lg:hidden"
                />
            )}

            <aside
                className={`fixed inset-y-0 left-0 z-50 flex w-[270px] flex-col bg-[#102B26] text-white transition-transform lg:translate-x-0 ${menuOpen ? "translate-x-0" : "-translate-x-full"
                    }`}
            >
                <div className="flex h-20 items-center justify-between border-b border-white/10 px-6">
                    <Link href="/dashboard" className="flex items-center gap-3">
                        <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#087F5B]">
                            <ShieldCheck size={25} />
                        </div>
                        <div>
                            <p className="text-lg font-extrabold">Safar Admin</p>
                        </div>
                    </Link>

                    <button
                        type="button"
                        aria-label="Close menu"
                        onClick={() => setMenuOpen(false)}
                        className="lg:hidden"
                    >
                        <X size={22} />
                    </button>
                </div>

                <nav aria-label="Main menu" className="flex-1 space-y-1 overflow-y-auto px-3 py-5">
                    {dailyLinks.map((link) => (
                        <NavLink
                            key={link.href}
                            link={link}
                            active={isActiveLink(pathname, link.href)}
                            onClick={() => setMenuOpen(false)}
                        />
                    ))}

                    <div className="!my-4 border-t border-white/10" />

                    {groups.map((group) => (
                        <NavGroup
                            key={group.label}
                            group={group}
                            pathname={pathname}
                            onNavigate={() => setMenuOpen(false)}
                        />
                    ))}
                </nav>

                <div className="border-t border-white/10 p-4">
                    <div className="mb-4 flex items-center gap-3 px-2">
                        <div className="flex h-10 w-10 items-center justify-center rounded-full bg-white/10 font-bold">
                            {(session.user?.firstName || "A").charAt(0).toUpperCase()}
                        </div>
                        <div className="min-w-0">
                            <p className="truncate text-sm font-bold">
                                {[session.user?.firstName, session.user?.lastName]
                                    .filter(Boolean).join(" ") || "Administrator"}
                            </p>
                            <p className="truncate text-xs text-white/45">
                                {session.user?.email}
                            </p>
                        </div>
                    </div>

                    <button
                        type="button"
                        onClick={logout}
                        className="flex w-full items-center gap-3 rounded-xl px-4 py-3 text-sm font-semibold text-white/70 hover:bg-red-500/15 hover:text-red-300"
                    >
                        <LogOut size={19} />
                        Sign Out
                    </button>
                </div>
            </aside>

            <div className="min-h-screen lg:pl-[270px]">
                <header className="sticky top-0 z-30 flex h-[76px] items-center justify-between border-b border-white/10 bg-[#102B26] px-5 lg:px-8">
                    <div className="flex items-center gap-4">
                        <button
                            type="button"
                            aria-label="Open navigation"
                            onClick={() => setMenuOpen(true)}
                            className="rounded-xl border border-white/20 p-2 text-white lg:hidden"
                        >
                            <Menu size={22} />
                        </button>

                        <h1 className="text-xl font-extrabold">{title}</h1>
                    </div>

                    <div className="flex items-center gap-3">
                        <span className="hidden rounded-full bg-white/10 px-4 py-2 text-xs font-bold text-white sm:block">
                            Administrator
                        </span>
                        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-100 font-extrabold text-[#087F5B]">
                            {(session.user?.firstName || "A").charAt(0).toUpperCase()}
                        </div>
                    </div>
                </header>

                <div className="mx-auto max-w-[1500px] p-5 lg:p-8">
                    {children}
                </div>
            </div>

            <AdminRideAlerts />
        </div>
    );
}

