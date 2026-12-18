"use client";

import { WifiOff } from "lucide-react";
import { storedLanguage } from "@/components/i18n/LanguageProvider";

export default function ConnectionProblem({ onRetry }) {
    const urdu = storedLanguage() === "ur";
    return (
        <main className="flex min-h-dvh flex-col items-center justify-center bg-pd-bg px-6 text-center text-pd-text">
            <WifiOff className="h-10 w-10 text-pd-muted" aria-hidden="true" />
            <h1 className="mt-5 text-2xl font-extrabold">
                {urdu ? "انٹرنیٹ نہیں چل رہا" : "No internet connection"}
            </h1>
            <p className="mt-2 max-w-xs text-base leading-relaxed text-pd-muted">
                {urdu
                    ? "آپ لاگ اِن ہیں۔ انٹرنیٹ چیک کر کے دوبارہ کوشش کریں۔"
                    : "You are still signed in. Check your internet and try again."}
            </p>
            <button
                type="button"
                onClick={onRetry}
                className="mt-6 min-h-14 w-full max-w-xs rounded-2xl bg-pd-accent text-base font-extrabold text-pd-accent-ink outline-none focus-visible:ring-2 focus-visible:ring-pd-accent focus-visible:ring-offset-2 focus-visible:ring-offset-pd-bg"
            >
                {urdu ? "دوبارہ کوشش کریں" : "Try again"}
            </button>
        </main>
    );
}
