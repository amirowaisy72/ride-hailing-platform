// Most drivers register and never finish their documents. Remind them 1,
// 3 and 7 days after registering, naming the next thing to do. Drivers
// who registered before this existed are outside the window and are never
// messaged automatically.

const Driver = require("../models/Driver");
const DriverDocument = require("../models/DriverDocument");
const Vehicle = require("../models/Vehicle");
const pushService = require("./pushService");
const { pktMinutesOfDay } = require("./dailyAveragesService");
const { MOTOR_SERVICE_DOCUMENTS } = require("./eligibilityService");

const DAY_MS = 24 * 60 * 60 * 1000;
const REMIND_AFTER_DAYS = [1, 3, 7];
const WINDOW_DAYS = 10;
const CHECK_INTERVAL_MS = 60 * 60 * 1000;
const DAY_START_HOUR = 9;
const DAY_END_HOUR = 21;

const DOCUMENT_NAMES = {
    CNIC_FRONT: "CNIC (samne)",
    CNIC_BACK: "CNIC (peeche)",
    DRIVING_LICENSE: "Driving License",
    VEHICLE_REGISTRATION: "gaari ki registration",
};

// What a driver still has to do. Rejected documents count as missing;
// documents waiting for the admin do not.
function nextSetupStep(documents, hasVehicle) {
    const sent = new Set(
        documents
            .filter((doc) => doc.verificationStatus !== "REJECTED")
            .map((doc) => doc.documentType)
    );
    const missingDocuments = MOTOR_SERVICE_DOCUMENTS.filter(
        (type) => !sent.has(type)
    );

    if (missingDocuments.length) {
        return { step: "DOCUMENTS", missingDocuments };
    }
    if (!hasVehicle) return { step: "VEHICLE", missingDocuments };
    return { step: "REVIEW", missingDocuments };
}

function reminderText(next) {
    if (next.step === "DOCUMENTS") {
        const name = DOCUMENT_NAMES[next.missingDocuments[0]];
        const rest = next.missingDocuments.length - 1;
        return `${name}${rest ? ` aur ${rest} aur document` : ""} ki photo baqi hai. Safar kholein aur 2 minute mein mukammal karein.`;
    }
    if (next.step === "VEHICLE") {
        return "Documents mil gaye. Ab sirf apni gaari ki tafseel dalein aur savari lena shuru karein.";
    }
    return null;
}

async function sendOnboardingReminders(now = new Date()) {
    const hour = Math.floor(pktMinutesOfDay(now) / 60);
    if (hour < DAY_START_HOUR || hour >= DAY_END_HOUR) return 0;

    let sent = 0;
    try {
        const drivers = await Driver.find({
            verificationStatus: "PENDING",
            createdAt: { $gte: new Date(now.getTime() - WINDOW_DAYS * DAY_MS) },
        })
            .select("_id userId createdAt onboardingRemindersSent")
            .lean();

        for (const driver of drivers) {
            const ageDays = (now - new Date(driver.createdAt)) / DAY_MS;
            const due = REMIND_AFTER_DAYS.filter((day) => ageDays >= day).length;
            const already = driver.onboardingRemindersSent || 0;
            if (due <= already) continue;

            const [documents, vehicle] = await Promise.all([
                DriverDocument.find({ driverId: driver._id })
                    .select("documentType verificationStatus")
                    .lean(),
                Vehicle.exists({ driverId: driver._id }),
            ]);
            const body = reminderText(nextSetupStep(documents, Boolean(vehicle)));

            // Claimed first, so a restart cannot repeat a reminder.
            const claimed = await Driver.updateOne(
                {
                    _id: driver._id,
                    onboardingRemindersSent: already || { $in: [0, null] },
                },
                { $set: { onboardingRemindersSent: due } }
            );
            if (claimed.modifiedCount !== 1 || !body) continue;

            await pushService.sendPushToUser(
                driver.userId,
                "Safar driver account mukammal karein",
                body,
                { type: "DRIVER_SETUP" }
            );
            sent += 1;
        }
    } catch (error) {
        console.error("Onboarding reminders failed:", error.message);
    }
    return sent;
}

let timer = null;

function startOnboardingReminders() {
    if (timer) return;
    timer = setInterval(() => void sendOnboardingReminders(), CHECK_INTERVAL_MS);
}

module.exports = {
    REMIND_AFTER_DAYS,
    nextSetupStep,
    reminderText,
    sendOnboardingReminders,
    startOnboardingReminders,
};
