"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Camera, X } from "lucide-react";
import { useLanguage } from "@/components/i18n/LanguageProvider";
import {
    fetchMyDocuments,
    latestDocumentByType,
    RETROACTIVE_PHOTO_TYPES,
} from "@/components/driver/setup/setupData";

const NAMES = {
    VEHICLE_PHOTO: ["vehicle photo", "گاڑی کی تصویر"],
    PROFILE_PHOTO: ["profile photo", "اپنی تصویر"],
};

// Approved drivers without a vehicle or profile photo are reminded, never
// stopped: the old full-screen version kept most of them from going
// online. Hidden for the rest of the visit once closed.
export default function PhotoReminder({ token }) {
    const { isUrdu } = useLanguage();
    const [missing, setMissing] = useState([]);
    const [closed, setClosed] = useState(false);

    useEffect(() => {
        let alive = true;
        fetchMyDocuments(token)
            .then((rows) => {
                const byType = latestDocumentByType(rows);
                const left = RETROACTIVE_PHOTO_TYPES.filter((type) => {
                    const row = byType.get(type);
                    return !row || row.verificationStatus === "REJECTED";
                });
                if (alive) setMissing(left);
            })
            .catch(() => {});
        return () => {
            alive = false;
        };
    }, [token]);

    if (closed || !missing.length) return null;

    const names = missing.map((type) => NAMES[type][isUrdu ? 1 : 0]);

    return (
        <aside className="fixed inset-x-0 top-[calc(max(16px,env(safe-area-inset-top))+64px)] z-[55] mx-auto flex w-[calc(100%-32px)] max-w-md items-center gap-2 rounded-2xl border border-pd-line bg-pd-surface py-2 ps-4 pe-2 text-pd-text shadow-pd-lg">
            <Camera className="h-5 w-5 shrink-0 text-pd-accent-text" aria-hidden="true" />
            <Link href="/driver/documents" className="flex min-h-11 min-w-0 flex-1 items-center text-sm font-bold leading-snug">
                {isUrdu
                    ? `${names.join(" اور ")} ابھی باقی ہے۔ لگانے کے لیے دبائیں`
                    : `Add your ${names.join(" and ")}. Passengers trust drivers with photos.`}
            </Link>
            <button
                type="button"
                onClick={() => setClosed(true)}
                aria-label={isUrdu ? "بند کریں" : "Close reminder"}
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-pd-muted"
            >
                <X className="h-5 w-5" aria-hidden="true" />
            </button>
        </aside>
    );
}
