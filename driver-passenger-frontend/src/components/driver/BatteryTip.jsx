"use client";

import { useEffect, useState } from "react";
import { BatteryCharging } from "lucide-react";
import { useSay } from "@/components/i18n/useSay";
import { useIsNative } from "@/lib/nativePhoto";

const SEEN_KEY = "safar-battery-tip-done";

// Infinix, Tecno, Vivo, Oppo and Xiaomi phones stop background apps to
// save battery, which silently ends ride alerts. Shown until the driver
// says it is done.
export default function BatteryTip() {
    const say = useSay();
    const native = useIsNative();
    const [done, setDone] = useState(true);

    useEffect(() => {
        try {
            setDone(window.localStorage.getItem(SEEN_KEY) === "1");
        } catch {
            setDone(false);
        }
    }, []);

    if (!native || done) return null;

    function finish() {
        setDone(true);
        try {
            window.localStorage.setItem(SEEN_KEY, "1");
        } catch {
            // Shown again next time; harmless.
        }
    }

    return (
        <section className="rounded-2xl bg-pd-surface-2 p-4">
            <h2 className="flex items-center gap-2 text-base font-extrabold">
                <BatteryCharging className="h-5 w-5 text-pd-accent-text" aria-hidden="true" />
                {say("Do not miss rides when the screen is off", "سکرین بند ہو تب بھی سواری نہ چھوٹے")}
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-pd-muted">
                {say(
                    "Open phone Settings, then Apps, Safar, Battery. Choose “Unrestricted” or “No restrictions”.",
                    "فون کی Settings کھولیں، پھر Apps، Safar، Battery۔ وہاں ”Unrestricted“ یا ”No restrictions“ چنیں۔"
                )}
            </p>
            <button type="button" onClick={finish} className="mt-3 min-h-11 rounded-xl border border-pd-line-strong bg-pd-surface px-4 text-sm font-bold">
                {say("I have done this", "میں نے کر دیا")}
            </button>
        </section>
    );
}
