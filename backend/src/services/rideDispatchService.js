// ---------------------------------------------------------------------------
// Ride dispatch: tell every suitable driver about a waiting passenger.
//
// Before this, a new ride was announced once, and only to drivers who
// were online with a GPS fix under two minutes old. With few drivers
// that is usually nobody, so the passenger waited for an offer that no
// driver had been asked to make.
//
// Two groups of approved drivers with a matching vehicle within 15 km:
//   LIVE    - online, available, fresh GPS. Socket event + push.
//   STANDBY - everyone else (offline, or online with stale GPS), placed
//             by their last known location. Push only, asking them to
//             open the app and go online. Once online, the ride is in
//             their normal feed; every existing offer gate still applies.
//
// If nobody has offered, the ride is announced again after 3 and 8
// minutes. Standby pushes are capped per day and paused at night so
// drivers do not mute the app.
// ---------------------------------------------------------------------------

const Driver = require("../models/Driver");
const DriverDispatchPush = require("../models/DriverDispatchPush");
const DriverMissedRide = require("../models/DriverMissedRide");
const ParcelOrder = require("../models/ParcelOrder");
const Ride = require("../models/Ride");
const RideOffer = require("../models/RideOffer");
const Vehicle = require("../models/Vehicle");
const pushService = require("./pushService");
const { publishEvent } = require("./socketService");
const { servingVehicleTypes } = require("./driverMatchingService");
const { pktDateString, pktMinutesOfDay } = require("./dailyAveragesService");
const {
    RIDE_EXPIRY_MS,
    searchStartedSince,
    searchStartOf,
} = require("./rideTiming");

const DISPATCH_RADIUS_METERS = 15000;
const FRESH_GPS_MS = 2 * 60 * 1000;
const OPEN = ["REQUESTED", "SEARCHING", "BIDDING"];
const RIDE_BUSY = [
    "DRIVER_SELECTED",
    "DRIVER_EN_ROUTE",
    "DRIVER_ARRIVED",
    "TRIP_STARTED",
];
const PARCEL_BUSY = [
    "DRIVER_ASSIGNED",
    "DRIVER_EN_ROUTE",
    "ARRIVED_AT_PICKUP",
    "PICKED_UP",
    "OUT_FOR_DELIVERY",
];

// Minutes after the search started for announcements 2 and 3.
const REDISPATCH_AFTER_MINUTES = [3, 8];
const REDISPATCH_CHECK_MS = 60 * 1000;

const STANDBY_DAILY_CAP = 6;
const QUIET_START_HOUR = 23;
const QUIET_END_HOUR = 6;

function isQuietHour(now = new Date()) {
    const hour = Math.floor(pktMinutesOfDay(now) / 60);
    return hour >= QUIET_START_HOUR || hour < QUIET_END_HOUR;
}

async function busyDriverIds() {
    const [rides, parcels] = await Promise.all([
        Ride.distinct("driverId", { status: { $in: RIDE_BUSY } }),
        ParcelOrder.distinct("driverId", { status: { $in: PARCEL_BUSY } }),
    ]);
    return [...rides, ...parcels].filter(Boolean);
}

// Splits the suitable drivers around a ride into { live, standby },
// nearest first.
async function findDispatchDrivers(ride, { now = new Date(), excludeDriverId } = {}) {
    const [vehicleIds, busy, missed, offered] = await Promise.all([
        Vehicle.distinct("_id", {
            vehicleType: { $in: servingVehicleTypes(ride.vehicleType) },
            verificationStatus: "APPROVED",
            isActive: true,
        }),
        busyDriverIds(),
        DriverMissedRide.distinct("driverId", { rideId: ride._id }),
        RideOffer.distinct("driverId", { rideId: ride._id, status: "PENDING" }),
    ]);

    const excluded = [...busy, ...missed, ...offered];
    if (excludeDriverId) excluded.push(excludeDriverId);

    const rows = await Driver.aggregate([
        {
            $geoNear: {
                near: {
                    type: "Point",
                    coordinates: ride.pickup.coordinates,
                },
                key: "currentLocation",
                distanceField: "distanceMeters",
                maxDistance: DISPATCH_RADIUS_METERS,
                spherical: true,
                query: {
                    verificationStatus: "APPROVED",
                    currentVehicleId: { $in: vehicleIds },
                    _id: { $nin: excluded },
                    // One account can be both passenger and driver.
                    userId: { $ne: ride.passengerId },
                    "services.RIDE.enabled": { $ne: false },
                    "services.RIDE.status": { $nin: ["REJECTED", "SUSPENDED"] },
                },
            },
        },
        { $limit: 100 },
        {
            $project: {
                userId: 1,
                isOnline: 1,
                isAvailable: 1,
                lastLocationUpdate: 1,
                distanceMeters: 1,
            },
        },
    ]);

    const freshSince = now.getTime() - FRESH_GPS_MS;
    const live = [];
    const standby = [];

    for (const driver of rows) {
        const fresh =
            driver.isOnline &&
            driver.isAvailable &&
            driver.lastLocationUpdate &&
            new Date(driver.lastLocationUpdate).getTime() >= freshSince;
        (fresh ? live : standby).push(driver);
    }

    return { live, standby };
}

// Drops standby drivers who already had today's share of pushes, and at
// night keeps only those who left themselves online.
async function limitStandby(standby, now) {
    const awake = isQuietHour(now)
        ? standby.filter((driver) => driver.isOnline)
        : standby;
    if (!awake.length) return [];

    const counts = await DriverDispatchPush.aggregate([
        {
            $match: {
                driverId: { $in: awake.map((driver) => driver._id) },
                date: pktDateString(now),
            },
        },
        { $group: { _id: "$driverId", count: { $sum: 1 } } },
    ]);
    const countById = new Map(
        counts.map((row) => [String(row._id), row.count])
    );

    return awake.filter(
        (driver) => (countById.get(String(driver._id)) || 0) < STANDBY_DAILY_CAP
    );
}

const formatKm = (meters) => Math.max(0.1, meters / 1000).toFixed(1);

function ridePayload(ride) {
    const point = ([longitude, latitude]) => ({ latitude, longitude });
    return {
        rideId: String(ride._id),
        pickup: point(ride.pickup.coordinates),
        destination: point(ride.destination.coordinates),
        stops: (ride.stops || []).map((stop) => ({
            ...point(stop.coordinates),
            name: stop.name || "",
        })),
        requestedPrice: ride.requestedPrice,
        vehicleType: ride.vehicleType,
        tripType: ride.tripType,
    };
}

// Announces one ride. Never throws: a notification problem must not
// affect the ride itself. Returns how many drivers were reached.
async function dispatchRide(ride, { now = new Date(), excludeDriverId, tellPassenger = false } = {}) {
    try {
        const found = await findDispatchDrivers(ride, { now, excludeDriverId });
        const live = found.live;
        const standby = await limitStandby(found.standby, now);
        const payload = ridePayload(ride);
        const data = { type: "RIDE_REQUEST", rideId: payload.rideId };

        for (const driver of live) {
            publishEvent("ride:created", `driver:${driver.userId}`, payload);
        }

        const pushes = [
            ...live.map((driver) =>
                pushService.sendPushToUser(
                    driver.userId,
                    "Nayi savari / New ride",
                    `Rs ${ride.requestedPrice} • ${formatKm(driver.distanceMeters)} km door. App khol kar offer bhejein.`,
                    data
                )
            ),
            ...standby.map(async (driver) => {
                const result = await pushService.sendPushToUser(
                    driver.userId,
                    "Savari intezar mein hai!",
                    `Rs ${ride.requestedPrice} • ${formatKm(driver.distanceMeters)} km door. Safar kholein aur Online ho kar offer bhejein.`,
                    data
                );
                if (result?.successCount > 0) {
                    await DriverDispatchPush.create({
                        driverId: driver._id,
                        rideId: ride._id,
                        date: pktDateString(now),
                    });
                }
                return result;
            }),
        ];

        const settled = await Promise.allSettled(pushes);
        const pushed = settled.filter(
            (entry) =>
                entry.status === "fulfilled" && entry.value?.successCount > 0
        ).length;

        // Only said when it is true: at least one driver was reached.
        if (tellPassenger && pushed > 0) {
            await pushService.sendPushToUser(
                ride.passengerId,
                "Drivers ko ittila de di hai",
                `${pushed} qareebi driver${pushed > 1 ? "s" : ""} ko aap ki ride bhej di. App band kar sakte hain, offer aate hi notification aayegi.`,
                { type: "RIDE_SEARCHING", rideId: payload.rideId }
            );
        }

        return { live: live.length, standby: standby.length, pushed };
    } catch (error) {
        console.error("Ride dispatch failed:", error.message);
        return { live: 0, standby: 0, pushed: 0, error: true };
    }
}

// Claims announcement number `round` (0-based) so that two overlapping
// runs can never announce the same round twice.
async function claimRound(rideId, round, now) {
    return Ride.findOneAndUpdate(
        {
            _id: rideId,
            status: { $in: OPEN },
            driverId: null,
            dispatchCount: round === 0 ? { $in: [0, null] } : round,
        },
        { $set: { dispatchCount: round + 1, lastDispatchedAt: now } },
        { returnDocument: "after" }
    );
}

// First announcement of a search: a new ride, a ride released by its
// driver, or a ride whose passenger raised the fare.
async function startDispatch(rideId, options = {}) {
    try {
        const now = options.now || new Date();
        const ride = await claimRound(rideId, 0, now);
        if (!ride) return null;
        return await dispatchRide(ride, { ...options, now });
    } catch (error) {
        console.error("Ride dispatch start failed:", error.message);
        return null;
    }
}

let redispatching = false;

async function redispatchWaitingRides(now = new Date()) {
    if (redispatching) return 0;
    redispatching = true;
    let announced = 0;

    try {
        const waiting = await Ride.find({
            status: { $in: OPEN },
            driverId: null,
            dispatchCount: { $gte: 1, $lte: REDISPATCH_AFTER_MINUTES.length },
            ...searchStartedSince(new Date(now.getTime() - RIDE_EXPIRY_MS)),
        })
            .select("_id createdAt searchStartedAt dispatchCount")
            .lean();

        for (const ride of waiting) {
            const dueAfterMs =
                REDISPATCH_AFTER_MINUTES[ride.dispatchCount - 1] * 60 * 1000;
            const waitedMs =
                now.getTime() - new Date(searchStartOf(ride)).getTime();
            if (waitedMs < dueAfterMs) continue;

            // The passenger already has an offer to answer.
            const hasOffer = await RideOffer.exists({
                rideId: ride._id,
                status: "PENDING",
                expiresAt: { $gt: now },
            });
            if (hasOffer) continue;

            const claimed = await claimRound(ride._id, ride.dispatchCount, now);
            if (!claimed) continue;
            await dispatchRide(claimed, { now });
            announced += 1;
        }
    } catch (error) {
        console.error("Ride re-dispatch failed:", error.message);
    } finally {
        redispatching = false;
    }

    return announced;
}

let timer = null;

function startRideRedispatch() {
    if (timer) return;
    timer = setInterval(() => void redispatchWaitingRides(), REDISPATCH_CHECK_MS);
}

module.exports = {
    DISPATCH_RADIUS_METERS,
    FRESH_GPS_MS,
    STANDBY_DAILY_CAP,
    REDISPATCH_AFTER_MINUTES,
    RIDE_BUSY,
    PARCEL_BUSY,
    isQuietHour,
    findDispatchDrivers,
    dispatchRide,
    startDispatch,
    redispatchWaitingRides,
    startRideRedispatch,
};
