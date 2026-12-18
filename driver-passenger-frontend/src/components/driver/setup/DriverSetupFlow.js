"use client";

import { useEffect, useRef, useState } from "react";
import {
    ArrowLeft, BadgeCheck, Camera, Car, Check, FileText, Hourglass, IdCard,
    Images, Loader2, RefreshCw, TriangleAlert, Upload,
} from "lucide-react";
import {
    consumeRestoredPhotos, isPickerCancelled, pickGalleryPhotos,
    takeCameraPhoto, useIsNative,
} from "@/lib/nativePhoto";
import { BRAND } from "@/config/brand";
import DriverHelp from "@/components/driver/DriverHelp";
import LanguageToggle from "@/components/i18n/LanguageToggle";
import { useSay } from "@/components/i18n/useSay";
import {
    COLOR_CHOICES, DOC_STATUS_TEXT, EMPTY_VEHICLE_FORM, SETUP_DOCS, SETUP_STEPS,
    VEHICLE_CHOICES, validateVehicleForm,
} from "@/components/driver/setup/setupConfig";

const DOC_ICONS = { IdCard, Car, FileText };
const ready = (status) => status === "UPLOADED" || status === "APPROVED";

const primaryButton =
    "flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl bg-pd-accent px-6 text-lg font-extrabold text-pd-accent-ink shadow-pd outline-none transition-transform active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-pd-accent focus-visible:ring-offset-2 focus-visible:ring-offset-pd-bg disabled:cursor-not-allowed disabled:opacity-50";
const inputClass =
    "min-h-14 w-full rounded-2xl border border-pd-line-strong bg-pd-surface px-4 text-lg text-pd-text outline-none transition-colors placeholder:text-pd-faint focus:border-pd-accent focus:ring-2 focus:ring-pd-accent/30";

// Guided, one-thing-at-a-time setup for a new driver: documents,
// vehicle, review, then waiting for approval. Fully presentational —
// the container supplies data and the existing API actions.
export default function DriverSetupFlow({
    docs = {},
    vehicle = null,
    status = "PENDING",
    rejectionReason = "",
    uploadingDoc = "",
    savingVehicle = false,
    submitting = false,
    refreshing = false,
    error = "",
    notice = "",
    onUploadDoc,
    onSaveVehicle,
    onSubmit,
    onRefresh,
    onBack,
}) {
    const docsDone = SETUP_DOCS.every((doc) => ready(docs[doc.type]));
    const needsFix = status === "REJECTED";
    const waiting = status === "UNDER_REVIEW";
    const autoStep = waiting || needsFix ? 3 : !docsDone ? 0 : !vehicle ? 1 : 2;

    const [picked, setPicked] = useState(null);
    const step = waiting ? 3 : picked !== null && picked < autoStep ? picked : autoStep;
    const doneCount = SETUP_DOCS.filter((doc) => ready(docs[doc.type])).length;
    const nothingYet = doneCount === 0 && !vehicle;

    return (
        <main className="flex min-h-dvh flex-col bg-pd-bg text-pd-text">
            <header className="flex items-center justify-between gap-3 px-5 pt-[max(16px,env(safe-area-inset-top))]">
                <div className="flex items-center gap-2">
                    {onBack ? (
                        <button
                            type="button"
                            onClick={onBack}
                            aria-label="Go back"
                            className="flex h-11 w-11 items-center justify-center rounded-full border border-pd-line bg-pd-surface"
                        >
                            <ArrowLeft className="h-5 w-5" aria-hidden="true" />
                        </button>
                    ) : null}
                    <img src="/safar-icon.png" alt="" className="h-8 w-8 rounded-lg object-cover shadow-pd" />
                    <span className="text-base font-bold tracking-tight">{BRAND.name}</span>
                </div>
                <span className="flex items-center gap-2">
                    <LanguageToggle />
                    <DriverHelp />
                </span>
            </header>

            <Stepper step={step} autoStep={autoStep} onPick={setPicked} waiting={waiting} needsFix={needsFix} />

            <div key={step} className="sf-rise mx-auto flex w-full max-w-md flex-1 flex-col px-5 pb-[max(28px,env(safe-area-inset-bottom))]">
                {step === 0 && (
                    <DocumentsStep
                        docs={docs}
                        doneCount={doneCount}
                        welcome={nothingYet}
                        uploadingDoc={uploadingDoc}
                        error={error}
                        onUploadDoc={onUploadDoc}
                        onContinue={() => setPicked(needsFix ? 1 : null)}
                        canContinue={docsDone}
                        allowReplace={needsFix}
                        rejectionReason={rejectionReason}
                    />
                )}
                {step === 1 && (
                    <VehicleStep
                        vehicle={vehicle}
                        saving={savingVehicle}
                        error={error}
                        onSave={onSaveVehicle}
                        onContinue={() => setPicked(2)}
                    />
                )}
                {step === 2 && (
                    <ReviewStep
                        vehicle={vehicle}
                        submitting={submitting}
                        error={error}
                        notice={notice}
                        rejectionReason={needsFix ? rejectionReason : ""}
                        isRejected={needsFix}
                        onEditDocs={() => setPicked(0)}
                        onEditVehicle={() => setPicked(1)}
                        onBackToStatus={() => setPicked(null)}
                        onSubmit={onSubmit}
                    />
                )}
                {step === 3 && (
                    <ApprovalStep
                        status={status}
                        rejectionReason={rejectionReason}
                        refreshing={refreshing}
                        onRefresh={onRefresh}
                        onFix={() => setPicked(0)}
                        error={error}
                    />
                )}
            </div>
        </main>
    );
}

function Stepper({ step, autoStep, onPick, waiting, needsFix }) {
    const say = useSay();
    return (
        <nav aria-label="Setup progress" className="mx-auto w-full max-w-md px-5 pb-2 pt-6">
            <p className="mb-3 text-sm font-bold text-pd-accent-text">
                {say(`Step ${step + 1} of ${SETUP_STEPS.length}`, `مرحلہ ${step + 1} / ${SETUP_STEPS.length}`)}
            </p>
            <ol className="flex items-start">
                {SETUP_STEPS.map((item, index) => {
                    const done = index < autoStep;
                    const current = index === step;
                    const clickable = !waiting && index !== step && (done || (needsFix && index === 3));

                    return (
                        <li key={item.id} className="flex flex-1 flex-col items-start last:flex-none">
                            <div className="flex w-full items-center">
                                <button
                                    type="button"
                                    disabled={!clickable}
                                    onClick={() => onPick(index)}
                                    aria-current={current ? "step" : undefined}
                                    aria-label={`${say(...item.label)}${done ? ", done" : current ? ", current step" : ""}`}
                                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-2 text-sm font-extrabold outline-none transition-colors focus-visible:ring-2 focus-visible:ring-pd-accent ${
                                        done
                                            ? "border-pd-accent bg-pd-accent text-pd-accent-ink"
                                            : current
                                                ? "border-pd-accent bg-pd-accent-soft text-pd-accent-text"
                                                : "border-pd-line-strong bg-pd-surface text-pd-faint"
                                    }`}
                                >
                                    {done ? <Check className="h-5 w-5" aria-hidden="true" /> : index + 1}
                                </button>
                                {index < SETUP_STEPS.length - 1 && (
                                    <span
                                        aria-hidden="true"
                                        className={`mx-1.5 h-1 flex-1 rounded-full transition-colors ${done ? "bg-pd-accent" : "bg-pd-line"}`}
                                    />
                                )}
                            </div>
                            <span className={`mt-1.5 text-xs font-bold ${current ? "text-pd-text" : "text-pd-muted"}`}>
                                {say(...item.label)}
                            </span>
                        </li>
                    );
                })}
            </ol>
        </nav>
    );
}

function StepHeading({ title, text }) {
    return (
        <div className="pb-5 pt-5">
            <h1 className="text-balance text-3xl font-extrabold leading-tight tracking-tight">{title}</h1>
            {text && <p className="mt-2 text-pretty text-lg leading-relaxed text-pd-muted">{text}</p>}
        </div>
    );
}

function ErrorNote({ message }) {
    if (!message) return null;
    return (
        <p role="alert" className="mb-4 flex items-start gap-2 rounded-2xl border border-pd-danger bg-pd-danger-soft px-4 py-3 text-base font-semibold text-pd-danger">
            <TriangleAlert className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
            {message}
        </p>
    );
}

function DocumentsStep({ docs, doneCount, welcome, uploadingDoc, error, onUploadDoc, onContinue, canContinue, allowReplace, rejectionReason }) {
    const say = useSay();
    // One document is open at a time: the one the driver tapped, or the
    // first that still needs a photo.
    const [opened, setOpened] = useState(null);
    const needsPhoto = (type) => !ready(docs[type]);
    const nextDoc = SETUP_DOCS.find((doc) => needsPhoto(doc.type))?.type || null;
    const openType = opened && (needsPhoto(opened) || allowReplace) ? opened : nextDoc;

    function upload(...args) {
        setOpened(null);
        return onUploadDoc?.(...args);
    }

    return (
        <>
            <StepHeading
                title={
                    allowReplace
                        ? say("Send new photos", "نئی تصویریں بھیجیں")
                        : welcome
                            ? say("Let us set up your account", "آئیں آپ کا اکاؤنٹ بنائیں")
                            : say("Your documents", "آپ کی دستاویزات")
                }
                text={
                    welcome
                        ? say(
                            `${SETUP_DOCS.length} photos, about 3 minutes. You can stop any time, what you sent stays saved.`,
                            `${SETUP_DOCS.length} تصویریں، تقریباً 3 منٹ۔ کسی بھی وقت رک سکتے ہیں، بھیجی ہوئی تصویریں محفوظ رہیں گی۔`
                        )
                        : say(
                            `${doneCount} of ${SETUP_DOCS.length} sent.`,
                            `${SETUP_DOCS.length} میں سے ${doneCount} بھیج دیں۔`
                        )
                }
            />
            <ErrorNote message={error} />
            {allowReplace && rejectionReason && (
                <p className="mb-4 rounded-2xl border border-pd-danger bg-pd-danger-soft px-4 py-3 text-base font-semibold text-pd-danger">
                    {say("Reason:", "وجہ:")} {rejectionReason}
                </p>
            )}
            <ul className="flex flex-col gap-3">
                {SETUP_DOCS.map((doc) => (
                    <DocRow
                        key={doc.type}
                        doc={doc}
                        status={docs[doc.type] || "NONE"}
                        open={openType === doc.type}
                        onOpen={() => setOpened(doc.type)}
                        busy={uploadingDoc === doc.type}
                        locked={Boolean(uploadingDoc) && uploadingDoc !== doc.type}
                        allowReplace={allowReplace && docs[doc.type] !== "APPROVED"}
                        onUpload={upload}
                    />
                ))}
            </ul>
            {canContinue && (
                <div className="mt-auto pt-6">
                    <button type="button" className={primaryButton} onClick={onContinue}>
                        {say("Continue", "آگے بڑھیں")}
                    </button>
                </div>
            )}
        </>
    );
}

function tomorrowDateInputValue() {
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    const year = tomorrow.getFullYear();
    const month = String(tomorrow.getMonth() + 1).padStart(2, "0");
    const day = String(tomorrow.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
}

const expiryKey = (type) => `safar-setup-expiry-${type}`;

function readExpiry(type) {
    try {
        const value = window.localStorage.getItem(expiryKey(type)) || "";
        return value >= tomorrowDateInputValue() ? value : "";
    } catch {
        return "";
    }
}

function DocRow({ doc, status, open, onOpen, busy, locked, allowReplace, onUpload }) {
    const say = useSay();
    const inputRef = useRef(null);
    const dateRef = useRef(null);
    const [expiry, setExpiry] = useState("");
    const [dateMissing, setDateMissing] = useState(false);
    const [picking, setPicking] = useState(false);
    const native = useIsNative();
    const restoreCheckedRef = useRef(false);
    const Icon = DOC_ICONS[doc.icon] || FileText;
    const isReady = ready(status);
    const rejected = status === "REJECTED";
    const canSend = !isReady || allowReplace;
    const disabled = busy || locked || picking;
    const title = say(...doc.title);

    // Kept on the phone: if Android restarts the app while the camera is
    // open, the recovered license photo still needs its date.
    useEffect(() => {
        if (doc.needsExpiry) setExpiry(readExpiry(doc.type));
    }, [doc.needsExpiry, doc.type]);

    function changeExpiry(value) {
        setExpiry(value);
        setDateMissing(false);
        try {
            window.localStorage.setItem(expiryKey(doc.type), value);
        } catch {
            // Only the restart recovery is lost.
        }
    }

    function send(file) {
        if (file) onUpload?.(doc.type, file, doc.needsExpiry ? expiry || readExpiry(doc.type) : "");
    }

    function handleFile(event) {
        const file = event.target.files?.[0];
        event.target.value = "";
        send(file);
    }

    // If the app was killed while the picker/camera was open, the photo
    // comes back through appRestoredResult — upload it instead of
    // making the driver pick it again.
    useEffect(() => {
        if (!native || restoreCheckedRef.current) return;
        restoreCheckedRef.current = true;
        let alive = true;
        (async () => {
            const files = await consumeRestoredPhotos("setup", doc.type).catch(() => null);
            if (alive && files?.length) send(files[0]);
        })();
        return () => {
            alive = false;
        };
    }, [native]);

    // On the installed app the photo comes from the native Camera plugin,
    // which survives the restart that used to lose the file. A failed
    // native pick, and the web, use the hidden file input.
    async function pick(source) {
        if (disabled) return;
        if (doc.needsExpiry && !expiry) {
            setDateMissing(true);
            dateRef.current?.focus();
            return;
        }
        if (!native) {
            inputRef.current?.click();
            return;
        }
        setPicking(true);
        try {
            const pending = { flow: "setup", key: doc.type };
            send(
                source === "camera"
                    ? await takeCameraPhoto({ pending })
                    : (await pickGalleryPhotos({ limit: 1, pending }))[0]
            );
        } catch (err) {
            if (!isPickerCancelled(err)) inputRef.current?.click();
        } finally {
            setPicking(false);
        }
    }

    const header = (
        <>
            <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl ${isReady ? "bg-pd-accent text-pd-accent-ink" : "bg-pd-accent-soft text-pd-accent-text"}`}>
                {isReady ? <Check className="h-6 w-6" aria-hidden="true" /> : <Icon className="h-6 w-6" aria-hidden="true" />}
            </span>
            <span className="min-w-0 flex-1 text-start">
                <span className="block text-lg font-extrabold leading-tight">{title}</span>
                <span className={`block text-sm font-semibold ${rejected ? "text-pd-danger" : isReady ? "text-pd-success" : "text-pd-muted"}`}>
                    {busy ? say("Sending…", "بھیج رہے ہیں…") : say(...(DOC_STATUS_TEXT[status] || DOC_STATUS_TEXT.NONE))}
                </span>
            </span>
        </>
    );

    return (
        <li className={`rounded-3xl border bg-pd-surface ${rejected ? "border-pd-danger" : open ? "border-pd-accent" : "border-pd-line"}`}>
            {open || !canSend ? (
                <div className="flex items-center gap-3 p-4">{header}</div>
            ) : (
                <button
                    type="button"
                    onClick={onOpen}
                    disabled={locked}
                    aria-expanded="false"
                    className="flex w-full items-center gap-3 rounded-3xl p-4 outline-none focus-visible:ring-2 focus-visible:ring-pd-accent"
                >
                    {header}
                </button>
            )}

            {open && canSend && (
                <div className="px-4 pb-4">
                    <p className="text-base leading-relaxed text-pd-muted">{say(...doc.hint)}</p>

                    {doc.needsExpiry && (
                        <div className="mt-3">
                            <label htmlFor={`expiry-${doc.type}`} className="mb-1.5 block text-sm font-bold">
                                {say("Expiry date written on it", "اس پر لکھی میعاد ختم ہونے کی تاریخ")}
                            </label>
                            <input
                                ref={dateRef}
                                id={`expiry-${doc.type}`}
                                type="date"
                                value={expiry}
                                min={tomorrowDateInputValue()}
                                aria-invalid={dateMissing}
                                aria-describedby={dateMissing ? `expiry-error-${doc.type}` : undefined}
                                onChange={(event) => changeExpiry(event.target.value)}
                                className={inputClass}
                            />
                            {dateMissing && (
                                <p id={`expiry-error-${doc.type}`} role="alert" className="mt-1.5 text-sm font-semibold text-pd-danger">
                                    {say("Choose the date first, then take the photo.", "پہلے تاریخ چنیں، پھر تصویر لیں۔")}
                                </p>
                            )}
                        </div>
                    )}

                    <input ref={inputRef} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={handleFile} />
                    <div className="mt-4 flex gap-2">
                        <button
                            type="button"
                            disabled={disabled}
                            onClick={() => void pick("camera")}
                            className="flex min-h-14 flex-[2] items-center justify-center gap-2 rounded-2xl bg-pd-accent px-4 text-base font-extrabold text-pd-accent-ink outline-none transition-transform active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-pd-accent focus-visible:ring-offset-2 focus-visible:ring-offset-pd-surface disabled:opacity-50"
                        >
                            {busy || picking
                                ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
                                : <Camera className="h-5 w-5" aria-hidden="true" />}
                            {busy
                                ? say("Sending…", "بھیج رہے ہیں…")
                                : native ? say("Take photo", "تصویر لیں") : say("Choose photo", "تصویر چنیں")}
                        </button>
                        {native && (
                            <button
                                type="button"
                                disabled={disabled}
                                onClick={() => void pick("gallery")}
                                className="flex min-h-14 flex-1 items-center justify-center gap-2 rounded-2xl border border-pd-line-strong px-3 text-base font-bold text-pd-text outline-none focus-visible:ring-2 focus-visible:ring-pd-accent disabled:opacity-50"
                            >
                                <Images className="h-5 w-5" aria-hidden="true" />
                                {say("Gallery", "گیلری")}
                            </button>
                        )}
                    </div>
                </div>
            )}
        </li>
    );
}

function VehicleStep({ vehicle, saving, error, onSave, onContinue }) {
    const say = useSay();
    const [form, setForm] = useState(() => vehicleToForm(vehicle));
    const [part, setPart] = useState(vehicle ? 1 : 0);
    const [editingVehicle, setEditingVehicle] = useState(false);
    const [formError, setFormError] = useState("");
    const set = (key, value) => setForm((current) => ({ ...current, [key]: value }));

    function editVehicle() {
        setForm(vehicleToForm(vehicle));
        setPart(1);
        setEditingVehicle(true);
        setFormError("");
    }

    function next() {
        if (!form.vehicleType) {
            setFormError(say("Choose what you drive.", "اپنی گاڑی چنیں۔"));
            return;
        }
        setFormError("");
        setPart(1);
    }

    async function save(event) {
        event.preventDefault();
        const message = validateVehicleForm(form);
        if (message) {
            setFormError(message);
            return;
        }
        setFormError("");
        const saved = await onSave?.({
            ...form,
            registrationNumber: form.registrationNumber.trim().toUpperCase(),
        });
        if (saved && vehicle) setEditingVehicle(false);
    }

    if (vehicle && !editingVehicle) {
        return (
            <>
                <StepHeading title={say("Your vehicle is added", "گاڑی شامل ہو گئی")} />
                <VehicleSummary vehicle={vehicle} />
                <div className="mt-auto flex flex-col gap-3 pt-6">
                    <button type="button" className={primaryButton} onClick={onContinue}>{say("Continue", "آگے بڑھیں")}</button>
                    <button type="button" onClick={editVehicle} className="min-h-12 rounded-2xl border border-pd-line-strong bg-pd-surface text-base font-extrabold text-pd-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pd-accent">
                        {say("Change vehicle", "گاڑی بدلیں")}
                    </button>
                </div>
            </>
        );
    }

    if (part === 0) {
        return (
            <>
                <StepHeading title={say("What do you drive?", "آپ کیا چلاتے ہیں؟")} />
                <ErrorNote message={formError || error} />
                <div role="radiogroup" aria-label="Vehicle type" className="grid grid-cols-2 gap-3">
                    {VEHICLE_CHOICES.map((choice) => {
                        const selected = form.vehicleType === choice.id;
                        return (
                            <button
                                key={choice.id}
                                type="button"
                                role="radio"
                                aria-checked={selected}
                                onClick={() => set("vehicleType", choice.id)}
                                className={`flex min-h-[10.5rem] flex-col items-center justify-between rounded-3xl border-2 p-4 text-center outline-none transition-all focus-visible:ring-2 focus-visible:ring-pd-accent ${
                                    selected ? "border-pd-accent bg-pd-accent-soft shadow-pd" : "border-pd-line bg-pd-surface"
                                }`}
                            >
                                <img src={choice.sprite} alt="" className="h-20 w-auto object-contain" />
                                <span>
                                    <span className="block text-lg font-extrabold leading-tight">{say(...choice.label)}</span>
                                    <span className="block text-sm text-pd-muted">{say(...choice.sub)}</span>
                                </span>
                            </button>
                        );
                    })}
                </div>
                <div className="mt-auto flex flex-col gap-3 pt-6">
                    <button type="button" className={primaryButton} onClick={next}>{say("Continue", "آگے بڑھیں")}</button>
                    {vehicle && editingVehicle && (
                        <button type="button" onClick={() => setEditingVehicle(false)} className="min-h-12 text-base font-bold text-pd-muted">
                            {say("Cancel", "رہنے دیں")}
                        </button>
                    )}
                </div>
            </>
        );
    }

    return (
        <form onSubmit={save} className="flex flex-1 flex-col">
            <StepHeading
                title={vehicle && editingVehicle ? say("Change your vehicle", "گاڑی بدلیں") : say("About your vehicle", "گاڑی کی تفصیل")}
                text={say("Only the number plate is required.", "صرف نمبر پلیٹ لازمی ہے۔")}
            />
            <ErrorNote message={formError || error} />
            {vehicle && editingVehicle && (
                <p className="mb-4 rounded-2xl border border-pd-line bg-pd-surface px-4 py-3 text-sm leading-relaxed text-pd-muted">
                    {say("This adds a new vehicle in place of the old one, so use the new number plate.", "یہ پرانی گاڑی کی جگہ نئی گاڑی شامل کرے گا، اس لیے نئی نمبر پلیٹ لکھیں۔")}
                </p>
            )}
            <div className="flex flex-col gap-4">
                <Field id="veh-plate" label={say("Number plate", "نمبر پلیٹ")} value={form.registrationNumber} onChange={(v) => set("registrationNumber", v.toUpperCase())} placeholder="LEA-1234" autoCapitalize="characters" />
                <div className="grid grid-cols-2 gap-3">
                    <Field id="veh-make" label={say("Company", "کمپنی")} value={form.make} onChange={(v) => set("make", v)} placeholder="Honda" />
                    <Field id="veh-model" label={say("Model", "ماڈل")} value={form.model} onChange={(v) => set("model", v)} placeholder="City" />
                </div>
                <Field id="veh-year" label={say("Model year", "ماڈل کا سال")} value={form.modelYear} onChange={(v) => set("modelYear", v.replace(/\D/g, "").slice(0, 4))} placeholder="2020" inputMode="numeric" />
                <fieldset>
                    <legend className="mb-2 text-sm font-bold text-pd-muted">{say("Colour", "رنگ")}</legend>
                    <div className="flex flex-wrap gap-2.5">
                        {COLOR_CHOICES.map((color) => {
                            const selected = form.color === color.name;
                            return (
                                <button
                                    key={color.name}
                                    type="button"
                                    aria-pressed={selected}
                                    aria-label={color.name}
                                    onClick={() => set("color", selected ? "" : color.name)}
                                    className={`flex h-12 w-12 items-center justify-center rounded-full border-2 outline-none focus-visible:ring-2 focus-visible:ring-pd-accent ${selected ? "border-pd-accent" : "border-pd-line-strong"}`}
                                >
                                    <span className="flex h-8 w-8 items-center justify-center rounded-full border border-pd-line" style={{ backgroundColor: color.hex }}>
                                        {selected && <Check className="h-4 w-4 text-pd-text mix-blend-difference" aria-hidden="true" />}
                                    </span>
                                </button>
                            );
                        })}
                    </div>
                </fieldset>
            </div>
            <div className="mt-auto flex flex-col gap-3 pt-6">
                <button type="submit" disabled={saving} className={primaryButton}>
                    {saving ? <><Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" /> {say("Saving…", "محفوظ ہو رہا ہے…")}</> : say("Save vehicle", "گاڑی محفوظ کریں")}
                </button>
                {vehicle && editingVehicle ? (
                    <button type="button" onClick={() => setEditingVehicle(false)} className="min-h-12 text-base font-bold text-pd-muted">
                        {say("Cancel", "رہنے دیں")}
                    </button>
                ) : (
                    <button type="button" onClick={() => setPart(0)} className="min-h-12 text-base font-bold text-pd-muted">
                        {say("Change vehicle type", "گاڑی کی قسم بدلیں")}
                    </button>
                )}
            </div>
        </form>
    );
}

function Field({ id, label, value, onChange, ...rest }) {
    return (
        <div>
            <label htmlFor={id} className="mb-1.5 block text-sm font-bold text-pd-muted">{label}</label>
            <input id={id} value={value} onChange={(event) => onChange(event.target.value)} className={inputClass} {...rest} />
        </div>
    );
}

function vehicleToForm(vehicle) {
    if (!vehicle) return { ...EMPTY_VEHICLE_FORM };

    const color = COLOR_CHOICES.find(
        (choice) => choice.name.toLowerCase() === String(vehicle.color || "").toLowerCase()
    )?.name || vehicle.color || "";

    return {
        ...EMPTY_VEHICLE_FORM,
        vehicleType: vehicle.vehicleType || "",
        registrationNumber: vehicle.registrationNumber || "",
        make: vehicle.make || "",
        model: vehicle.model || "",
        color,
        modelYear: vehicle.modelYear ? String(vehicle.modelYear) : "",
    };
}

function VehicleSummary({ vehicle }) {
    const say = useSay();
    const choice = VEHICLE_CHOICES.find((item) => item.id === vehicle.vehicleType) || VEHICLE_CHOICES[2];
    const detail = [vehicle.make, vehicle.model, vehicle.color].filter(Boolean).join(" · ");

    return (
        <div className="flex items-center gap-4 rounded-3xl border border-pd-line bg-pd-surface p-4 shadow-pd">
            <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-pd-accent-soft">
                <img src={choice.sprite} alt="" className="h-12 w-auto object-contain" />
            </span>
            <div className="min-w-0">
                <p className="text-lg font-extrabold leading-tight">{say(...choice.label)}</p>
                <p className="truncate text-base font-bold tracking-wider text-pd-accent-text">{vehicle.registrationNumber}</p>
                {detail && <p className="truncate text-sm text-pd-muted">{detail}</p>}
            </div>
        </div>
    );
}

function ReviewStep({ vehicle, submitting, error, notice, rejectionReason, isRejected, onEditDocs, onEditVehicle, onBackToStatus, onSubmit }) {
    const say = useSay();
    return (
        <>
            <StepHeading title={say("Is everything right?", "سب ٹھیک ہے؟")} text={say("Check once, then send it to us.", "ایک نظر دیکھ کر ہمیں بھیج دیں۔")} />
            <ErrorNote message={error} />
            {rejectionReason && (
                <p className="mb-4 rounded-2xl border border-pd-danger bg-pd-danger-soft px-4 py-3 text-base font-semibold text-pd-danger">
                    {say("Reason:", "وجہ:")} {rejectionReason}
                </p>
            )}
            {notice && (
                <p role="status" className="mb-4 rounded-2xl border border-pd-info bg-pd-info-soft px-4 py-3 text-base font-semibold text-pd-info">
                    {notice}
                </p>
            )}
            <section aria-label={say("Documents", "دستاویزات")} className="rounded-3xl border border-pd-line bg-pd-surface p-4 shadow-pd">
                <div className="mb-2 flex items-center justify-between">
                    <h2 className="text-base font-extrabold">{say("Documents", "دستاویزات")}</h2>
                    <button type="button" onClick={onEditDocs} className="min-h-11 px-2 text-sm font-bold text-pd-accent-text">{say("Change", "بدلیں")}</button>
                </div>
                <ul className="flex flex-col gap-2">
                    {SETUP_DOCS.map((doc) => (
                        <li key={doc.type} className="flex items-center justify-between gap-3 text-base">
                            <span>{say(...doc.title)}</span>
                            <span className="flex items-center gap-1.5 font-bold text-pd-success">
                                <Check className="h-4 w-4" aria-hidden="true" /> {say("Sent", "بھیج دیا")}
                            </span>
                        </li>
                    ))}
                </ul>
            </section>
            <section aria-label={say("Vehicle", "گاڑی")} className="mt-3">
                <div className="mb-2 flex items-center justify-between">
                    <h2 className="text-base font-extrabold">{say("Vehicle", "گاڑی")}</h2>
                    <button type="button" onClick={onEditVehicle} className="min-h-11 px-2 text-sm font-bold text-pd-accent-text">{say("Change", "بدلیں")}</button>
                </div>
                {vehicle && <VehicleSummary vehicle={vehicle} />}
            </section>
            <div className="mt-auto flex flex-col gap-3 pt-6">
                <button type="button" onClick={onSubmit} disabled={submitting} className={primaryButton}>
                    {submitting ? <><Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" /> {say("Sending…", "بھیج رہے ہیں…")}</> : <><Upload className="h-5 w-5" aria-hidden="true" /> {say("Send for approval", "منظوری کے لیے بھیجیں")}</>}
                </button>
                {isRejected && (
                    <button type="button" onClick={onBackToStatus} className="min-h-12 text-base font-bold text-pd-muted">
                        {say("Back", "واپس")}
                    </button>
                )}
            </div>
        </>
    );
}

function ApprovalStep({ status, rejectionReason, refreshing, onRefresh, onFix, error }) {
    const say = useSay();
    const rejected = status === "REJECTED";

    if (rejected) {
        return (
            <>
                <StepHeading title={say("One thing to fix", "ایک چیز ٹھیک کرنی ہے")} text={say("Something was not accepted. Fix it and send again.", "کچھ قبول نہیں ہوا۔ ٹھیک کر کے دوبارہ بھیجیں۔")} />
                <ErrorNote message={error} />
                <p className="mb-4 rounded-2xl border border-pd-danger bg-pd-danger-soft px-4 py-3 text-base font-semibold text-pd-danger">
                    {rejectionReason || say("Please check your documents and send them again.", "براہ کرم دستاویزات دیکھ کر دوبارہ بھیجیں۔")}
                </p>
                <div className="mt-auto flex flex-col gap-3 pt-6">
                    <button type="button" onClick={onFix} className={primaryButton}>{say("Fix my documents", "دستاویزات ٹھیک کریں")}</button>
                    <RefreshButton refreshing={refreshing} onRefresh={onRefresh} />
                </div>
            </>
        );
    }

    return (
        <>
            <div className="flex flex-col items-center pb-2 pt-8 text-center">
                <span className="sf-pulse flex h-24 w-24 items-center justify-center rounded-full bg-pd-accent-soft text-pd-accent-text">
                    <Hourglass className="h-11 w-11" aria-hidden="true" />
                </span>
                <h1 className="mt-6 text-balance text-3xl font-extrabold leading-tight tracking-tight">{say("We are checking your details", "ہم آپ کی تفصیل دیکھ رہے ہیں")}</h1>
                <p className="mt-2 max-w-sm text-pretty text-lg leading-relaxed text-pd-muted">
                    {say(
                        "We will send you a notification. You can go online as soon as you are approved.",
                        "ہم آپ کو نوٹیفکیشن بھیجیں گے۔ منظوری ملتے ہی آپ آن لائن ہو سکتے ہیں۔"
                    )}
                </p>
            </div>
            <ul className="mt-4 flex flex-col gap-2 rounded-3xl border border-pd-line bg-pd-surface p-4 shadow-pd">
                {[say("Documents sent", "دستاویزات بھیج دیں"), say("Vehicle added", "گاڑی شامل ہو گئی"), say("Safar team is checking", "سفر ٹیم دیکھ رہی ہے")].map((line, index) => (
                    <li key={line} className="flex items-center gap-3 text-base font-semibold">
                        <span className={`flex h-7 w-7 items-center justify-center rounded-full ${index < 2 ? "bg-pd-accent text-pd-accent-ink" : "bg-pd-accent-soft text-pd-accent-text"}`}>
                            {index < 2 ? <Check className="h-4 w-4" aria-hidden="true" /> : <BadgeCheck className="h-4 w-4" aria-hidden="true" />}
                        </span>
                        {line}
                    </li>
                ))}
            </ul>
            <div className="mt-auto pt-6">
                <ErrorNote message={error} />
                <RefreshButton refreshing={refreshing} onRefresh={onRefresh} />
            </div>
        </>
    );
}

function RefreshButton({ refreshing, onRefresh }) {
    const say = useSay();
    return (
        <button
            type="button"
            onClick={onRefresh}
            disabled={refreshing}
            className="flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl border border-pd-line-strong bg-pd-surface text-base font-extrabold outline-none focus-visible:ring-2 focus-visible:ring-pd-accent disabled:opacity-60"
        >
            <RefreshCw className={`h-5 w-5 ${refreshing ? "animate-spin" : ""}`} aria-hidden="true" />
            {say("Check my status", "اپنی حالت دیکھیں")}
        </button>
    );
}
