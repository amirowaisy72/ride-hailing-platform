import { MessageCircle, Phone } from "lucide-react";
import { whatsappLink } from "@/lib/contact";

// Call + WhatsApp, the same pair everywhere a person can be contacted.
export default function ContactButtons({ phone, message, name = "" }) {
    if (!phone) {
        return (
            <span className="rounded-lg border border-[#2a5245] px-3 py-2 text-xs font-semibold text-[#9fb8ae]">
                Number nahi hai
            </span>
        );
    }

    const whatsapp = whatsappLink(phone, message);

    return (
        <span className="flex shrink-0 gap-2">
            <a
                href={`tel:${phone}`}
                aria-label={`${name} ko call karein`}
                className="flex min-h-10 items-center gap-1.5 rounded-lg bg-[#0aa06f] px-3 text-sm font-bold text-white hover:bg-[#087F5B]"
            >
                <Phone size={15} aria-hidden="true" /> Call
            </a>
            {whatsapp && (
                <a
                    href={whatsapp}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={`${name} ko WhatsApp karein`}
                    className="flex min-h-10 items-center gap-1.5 rounded-lg border border-[#3b7260] px-3 text-sm font-bold text-[#d6ebe1] hover:bg-[#1e4638]"
                >
                    <MessageCircle size={15} aria-hidden="true" /> WhatsApp
                </a>
            )}
        </span>
    );
}
