// ---------------------------------------------------------------------------
// Admin Ride Alert (Safar Updates, 5 Dec 2026 — Update 2).
//
// notifyAdminsOfNewRide(ride): called fire-and-forget from ride
// creation, the moment a ride goes live. The admin is alerted three
// ways at once:
//   1. Dashboard popup — an "admin:ride:alert" socket event to the
//      "admin:alerts" room (every connected admin socket joins it in
//      realtime/rooms/userRooms.js), rendered by the dashboard's
//      global AdminRideAlerts listener on ANY dashboard page.
//   2. Email over the existing SMTP setup
//      (integrations/email/emailService.js) to the ride-alert
//      recipient: the dashboard-managed "admin-ride-alerts"
//      IntegrationSetting email when set, otherwise the ADMIN_EMAIL
//      env var (see getRideAlertEmailSetting below).
//   3. WhatsApp to the admin — only when configured; see
//      services/adminWhatsAppService.js for the env vars still needed.
// The alert (with the ride area's driver picture) is stored in
// AdminRideAlert BEFORE any channel fires, so dismissing the popup
// can never lose it: it stays reopenable from the dashboard's Ride
// Alerts page.
//
// Driver picture: drivers inside the ride pickup's matching range —
// the same widest radius driver matching expands to (15 km). Online
// drivers are listed by their live location; offline drivers by their
// last known location (Driver.currentLocation persists offline).
// Everything here is best-effort: a failure is logged/recorded and
// never reaches ride creation.
// ---------------------------------------------------------------------------

const Driver = require("../models/Driver");
const User = require("../models/User");
const AdminRideAlert = require("../models/AdminRideAlert");
const IntegrationSetting = require("../models/IntegrationSetting");
const { publishEvent } = require("./socketService");
const { sendEmail } = require("../integrations/email/emailService");
const { sendAdminWhatsAppMessage } = require("./adminWhatsAppService");

const ADMIN_ALERT_ROOM = "admin:alerts";
const ALERT_RADIUS_METERS = 15000;
const RIDE_ALERT_EMAIL_SETTING_KEY = "admin-ride-alerts";

// Ride-alert recipient resolution: the email saved from the admin
// dashboard (IntegrationSetting "admin-ride-alerts") wins when set;
// otherwise fall back to the ADMIN_EMAIL env var, so behaviour is
// unchanged until an admin saves an address in the dashboard.
async function getRideAlertEmailSetting() {
    const setting = await IntegrationSetting.findOne({
        key: RIDE_ALERT_EMAIL_SETTING_KEY,
    }).lean();

    const savedEmail = setting?.email?.trim() || "";
    const envEmail = process.env.ADMIN_EMAIL?.trim() || "";

    return {
        savedEmail,
        effectiveEmail: savedEmail || envEmail || null,
        source: savedEmail ? "dashboard" : envEmail ? "env" : null,
    };
}

const GPS_FRESH_MS = 2 * 60 * 1000;

function isGpsFresh(lastLocationUpdate) {
    return Boolean(
        lastLocationUpdate &&
            Date.now() - new Date(lastLocationUpdate).getTime() <= GPS_FRESH_MS
    );
}

function displayName(user) {
    return (
        [user?.firstName, user?.lastName].filter(Boolean).join(" ") ||
        user?.name ||
        "User"
    );
}

async function driversNearPickup(pickup, isOnline) {
    const rows = await Driver.aggregate([
        {
            $geoNear: {
                near: pickup,
                distanceField: "distanceMeters",
                maxDistance: ALERT_RADIUS_METERS,
                query: { isOnline },
                spherical: true,
            },
        },
        { $limit: 100 },
    ]);

    // A driver who has never reported a location sits at [0, 0];
    // that is not "in the area" for either list.
    const located = rows.filter((driver) => {
        const coords = driver.currentLocation?.coordinates;
        return (
            Array.isArray(coords) &&
            coords.length === 2 &&
            !coords.every((value) => value === 0)
        );
    });

    if (!located.length) return [];

    const users = await User.find({
        _id: { $in: located.map((driver) => driver.userId) },
    })
        .select("firstName lastName name phone")
        .lean();

    const userById = new Map(users.map((user) => [String(user._id), user]));

    return located.map((driver) => {
        const user = userById.get(String(driver.userId));
        return {
            driverId: driver._id,
            userId: driver.userId,
            name: user ? displayName(user) : "Driver",
            phone: user?.phone || null,
            distanceMeters: Math.round(driver.distanceMeters),
            isAvailable: driver.isAvailable === true,
            // "Online" only means the switch was left on. Without a
            // recent GPS fix the driver is probably not there.
            gpsFresh: isGpsFresh(driver.lastLocationUpdate),
        };
    });
}

function serializeAdminRideAlert(alert) {
    const [longitude, latitude] = alert.pickup?.coordinates || [];
    const mapDriver = (driver) => ({
        driverId: String(driver.driverId),
        userId: String(driver.userId),
        name: driver.name,
        phone: driver.phone,
        distanceMeters: driver.distanceMeters,
        isAvailable: driver.isAvailable === true,
        gpsFresh: driver.gpsFresh === true,
    });

    return {
        id: String(alert._id),
        rideId: String(alert.rideId),
        passengerId: String(alert.passengerId),
        passengerName: alert.passengerName,
        passengerPhone: alert.passengerPhone,
        pickup: { latitude, longitude },
        vehicleType: alert.vehicleType,
        requestedPrice: alert.requestedPrice,
        rideStatus: alert.rideStatus,
        radiusMeters: alert.radiusMeters,
        onlineDrivers: (alert.onlineDrivers || []).map(mapDriver),
        offlineDrivers: (alert.offlineDrivers || []).map(mapDriver),
        channels: {
            dashboard: alert.channels?.dashboard === true,
            email: {
                sent: alert.channels?.email?.sent === true,
                at: alert.channels?.email?.at || null,
                error: alert.channels?.email?.error || null,
            },
            whatsapp: {
                configured: alert.channels?.whatsapp?.configured === true,
                sent: alert.channels?.whatsapp?.sent === true,
                at: alert.channels?.whatsapp?.at || null,
                error: alert.channels?.whatsapp?.error || null,
            },
        },
        seenAt: alert.seenAt || null,
        createdAt: alert.createdAt,
    };
}

function alertText(alert) {
    const [longitude, latitude] = alert.pickup?.coordinates || [];
    const driverLine = (driver) =>
        `- ${driver.name} — ${driver.phone || "no phone"} (${(
            driver.distanceMeters / 1000
        ).toFixed(1)} km)${driver.gpsFresh ? "" : " - GPS purana, call karein"}`;

    return [
        "New ride is active on Safar.",
        `Passenger: ${alert.passengerName} (${alert.passengerPhone || "no phone"})`,
        `Vehicle: ${alert.vehicleType || "-"} | Fare: PKR ${alert.requestedPrice ?? "-"}`,
        `Pickup: ${latitude}, ${longitude}`,
        `Ride ID: ${alert.rideId}`,
        "",
        `Online drivers in range (${alert.onlineDrivers.length}):`,
        ...(alert.onlineDrivers.length
            ? alert.onlineDrivers.map(driverLine)
            : ["- none"]),
        "",
        "App drivers ko notification bhej rahi hai. Jaldi offer ke liye qareebi driver ko khud call karein.",
        `Offline drivers in area by last location (${alert.offlineDrivers.length}):`,
        ...(alert.offlineDrivers.length
            ? alert.offlineDrivers.map(driverLine)
            : ["- none"]),
    ].join("\n");
}

async function notifyAdminsOfNewRide(ride) {
    try {
        if (!ride || !Array.isArray(ride.pickup?.coordinates)) return null;

        const passenger = await User.findById(ride.passengerId)
            .select("firstName lastName name phone")
            .lean();

        const [onlineDrivers, offlineDrivers] = await Promise.all([
            driversNearPickup(ride.pickup, true),
            driversNearPickup(ride.pickup, false),
        ]);

        let alert;
        try {
            alert = await AdminRideAlert.create({
                rideId: ride._id,
                passengerId: ride.passengerId,
                passengerName: passenger
                    ? displayName(passenger)
                    : "Passenger",
                passengerPhone: passenger?.phone || null,
                pickup: ride.pickup,
                vehicleType: ride.vehicleType || null,
                requestedPrice: ride.requestedPrice ?? null,
                rideStatus: ride.status || "REQUESTED",
                radiusMeters: ALERT_RADIUS_METERS,
                onlineDrivers,
                offlineDrivers,
            });
        } catch (error) {
            // One alert per ride: a duplicate ride id means this ride
            // was already alerted — do not alert twice.
            if (error?.code === 11000) return null;
            throw error;
        }

        const payload = serializeAdminRideAlert(alert);
        alert.channels.dashboard = publishEvent(
            "admin:ride:alert",
            ADMIN_ALERT_ROOM,
            payload
        );

        const text = alertText(alert);

        const { effectiveEmail: adminEmail } =
            await getRideAlertEmailSetting();
        if (adminEmail) {
            try {
                await sendEmail({
                    to: adminEmail,
                    subject: "Safar: New ride active",
                    text,
                });
                alert.channels.email.sent = true;
                alert.channels.email.at = new Date();
            } catch (error) {
                alert.channels.email.error = error.message;
                console.error("Admin ride alert email failed:", error.message);
            }
        }

        try {
            const whatsapp = await sendAdminWhatsAppMessage(text);
            alert.channels.whatsapp.configured = whatsapp.configured;
            alert.channels.whatsapp.sent = whatsapp.sent;
            if (whatsapp.sent) alert.channels.whatsapp.at = new Date();
            if (whatsapp.error) alert.channels.whatsapp.error = whatsapp.error;
        } catch (error) {
            alert.channels.whatsapp.error = error.message;
        }

        await alert.save();
        return alert;
    } catch (error) {
        console.error("Admin ride alert failed:", error.message);
        return null;
    }
}

module.exports = {
    ADMIN_ALERT_ROOM,
    ALERT_RADIUS_METERS,
    RIDE_ALERT_EMAIL_SETTING_KEY,
    getRideAlertEmailSetting,
    notifyAdminsOfNewRide,
    serializeAdminRideAlert,
};
