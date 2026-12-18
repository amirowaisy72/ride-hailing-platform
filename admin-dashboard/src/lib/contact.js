// Phone links. Numbers are stored as typed at signup (03xx..., +92...,
// 92...), while wa.me needs the international form without a plus.
export function whatsappLink(phone, text = "") {
    const digits = String(phone || "").replace(/\D/g, "");
    let number = digits;
    if (digits.startsWith("0092")) number = digits.slice(2);
    else if (digits.startsWith("0")) number = `92${digits.slice(1)}`;
    else if (digits.length === 10 && digits.startsWith("3")) number = `92${digits}`;
    if (!/^92\d{10}$/.test(number)) return null;
    return `https://wa.me/${number}${text ? `?text=${encodeURIComponent(text)}` : ""}`;
}

export const VEHICLE_NAMES = {
    BIKE: "Bike",
    RICKSHAW: "Rickshaw",
    CAR_AC: "Car AC",
    CAR_NON_AC: "Car non-AC",
};

// "5 min", "3 ghante", "12 din"
export function ago(value) {
    if (!value) return "kabhi nahi";
    const minutes = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 60000));
    if (minutes < 1) return "abhi";
    if (minutes < 60) return `${minutes} min`;
    if (minutes < 1440) return `${Math.floor(minutes / 60)} ghante`;
    return `${Math.floor(minutes / 1440)} din`;
}
