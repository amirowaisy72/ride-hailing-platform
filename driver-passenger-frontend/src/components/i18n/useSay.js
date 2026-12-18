"use client";

import { useCallback } from "react";
import { useLanguage } from "@/components/i18n/LanguageProvider";

// say("English", "اردو") for one-off text that lives next to its markup.
export function useSay() {
    const { isUrdu } = useLanguage();
    return useCallback((en, ur) => (isUrdu ? ur : en), [isUrdu]);
}
