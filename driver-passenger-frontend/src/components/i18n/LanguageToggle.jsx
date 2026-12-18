"use client";

import { useLanguage } from "@/components/i18n/LanguageProvider";

// One-tap language switch for the screens before sign-in. Until now Urdu
// could only be chosen on the account page, after an English signup.
export default function LanguageToggle({ className = "" }) {
    const { isUrdu, setLang } = useLanguage();

    return (
        <button
            type="button"
            lang={isUrdu ? "en" : "ur"}
            onClick={() => setLang(isUrdu ? "en" : "ur")}
            className={`min-h-11 rounded-full border border-pd-line bg-pd-surface px-4 text-sm font-bold text-pd-text outline-none focus-visible:ring-2 focus-visible:ring-pd-accent ${className}`}
        >
            {isUrdu ? "English" : "اردو"}
        </button>
    );
}
