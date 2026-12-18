// Shared constants for the guided driver setup. The documents and the
// expiry rule mirror what the backend requires: only the driving license
// has an expiry date. Text is [English, Urdu]; see useSay().

export const SETUP_DOCS = [
    {
        type: "CNIC_FRONT", icon: "IdCard", needsExpiry: false,
        title: ["CNIC front", "شناختی کارڈ (سامنے)"],
        hint: ["The side with your photo. All four corners must show.", "تصویر والی طرف۔ چاروں کونے نظر آنے چاہئیں۔"],
    },
    {
        type: "CNIC_BACK", icon: "IdCard", needsExpiry: false,
        title: ["CNIC back", "شناختی کارڈ (پیچھے)"],
        hint: ["The other side of the same card.", "اسی کارڈ کی دوسری طرف۔"],
    },
    {
        type: "DRIVING_LICENSE", icon: "Car", needsExpiry: true,
        title: ["Driving license", "ڈرائیونگ لائسنس"],
        hint: ["The front of your license. The name and number must be readable.", "لائسنس کا سامنے والا حصہ۔ نام اور نمبر صاف پڑھے جائیں۔"],
    },
    {
        type: "VEHICLE_REGISTRATION", icon: "FileText", needsExpiry: false,
        title: ["Vehicle registration", "گاڑی کی رجسٹریشن"],
        hint: ["The registration book or smart card of your vehicle.", "گاڑی کی کاپی یا سمارٹ کارڈ۔"],
    },
    {
        type: "VEHICLE_PHOTO", icon: "Car", needsExpiry: false,
        title: ["Photo of your vehicle", "گاڑی کی تصویر"],
        hint: ["The whole vehicle, with the number plate readable.", "پوری گاڑی، نمبر پلیٹ صاف نظر آئے۔"],
    },
];

export const SETUP_STEPS = [
    { id: "documents", label: ["Documents", "دستاویزات"] },
    { id: "vehicle", label: ["Vehicle", "گاڑی"] },
    { id: "review", label: ["Review", "جائزہ"] },
    { id: "approval", label: ["Approval", "منظوری"] },
];

export const DOC_STATUS_TEXT = {
    NONE: ["Not sent yet", "ابھی نہیں بھیجا"],
    UPLOADED: ["Sent", "بھیج دیا"],
    APPROVED: ["Approved", "منظور"],
    REJECTED: ["Not accepted, send a new photo", "قبول نہیں ہوا، نئی تصویر بھیجیں"],
};

export const VEHICLE_CHOICES = [
    { id: "BIKE", label: ["Motorcycle", "موٹر سائیکل"], sub: ["Bike", "بائیک"], sprite: "/vehicles/bike-top.png" },
    { id: "RICKSHAW", label: ["Rickshaw", "رکشہ"], sub: ["Auto rickshaw", "آٹو رکشہ"], sprite: "/vehicles/rickshaw-top.png" },
    { id: "CAR_NON_AC", label: ["Car", "کار"], sub: ["Without AC", "بغیر اے سی"], sprite: "/vehicles/car-top.png" },
    { id: "CAR_AC", label: ["Car with AC", "اے سی کار"], sub: ["AC works", "اے سی چلتا ہے"], sprite: "/vehicles/car-top.png" },
];

export const COLOR_CHOICES = [
    { name: "White", hex: "#F4F5F2" },
    { name: "Black", hex: "#26282D" },
    { name: "Silver", hex: "#B9BEC4" },
    { name: "Grey", hex: "#8A8F96" },
    { name: "Red", hex: "#C8312E" },
    { name: "Blue", hex: "#2C5FB8" },
    { name: "Green", hex: "#1E7A4C" },
    { name: "Yellow", hex: "#E2B528" },
];

export const EMPTY_VEHICLE_FORM = {
    vehicleType: "",
    registrationNumber: "",
    make: "",
    model: "",
    color: "",
    modelYear: "",
};

// Same rules the existing My Vehicles screen applies before it posts.
export function validateVehicleForm(form) {
    if (!form.vehicleType) return "Choose what you drive.";

    const registrationNumber = form.registrationNumber.trim().toUpperCase();
    if (!/^[A-Z0-9 -]{4,20}$/.test(registrationNumber)) {
        return "Enter a valid vehicle registration number.";
    }

    if (
        form.modelYear &&
        (!Number.isSafeInteger(Number(form.modelYear)) ||
            Number(form.modelYear) < 1950 ||
            Number(form.modelYear) > new Date().getFullYear() + 1)
    ) {
        return "Enter a valid model year.";
    }

    return "";
}
