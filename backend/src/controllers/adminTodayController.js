// The admin "Today" page: what is happening now and what to do next.
//   GET  /admin/operations/today       numbers, waiting rides, to-do counts
//   GET  /admin/operations/driver-calls who to phone, and why
//   POST /admin/operations/driver-calls/:driverId  record a call

const mongoose = require("mongoose");
const Complaint = require("../models/Complaint");
const Driver = require("../models/Driver");
const DriverDocument = require("../models/DriverDocument");
const Ride = require("../models/Ride");
const RideOffer = require("../models/RideOffer");
const SosAlert = require("../models/SosAlert");
const UserAppVersion = require("../models/UserAppVersion");
const Vehicle = require("../models/Vehicle");
const { LAUNCH_CITIES, launchCityOf, distanceKm } = require("../config/launchCities");
const { servingVehicleTypes } = require("../services/driverMatchingService");
const { pktDayWindow, pktTodayString } = require("../services/dailyAveragesService");
const { nextSetupStep } = require("../services/onboardingReminderService");
const { FRESH_GPS_MS, RIDE_BUSY } = require("../services/rideDispatchService");
const { searchStartOf } = require("../services/rideTiming");

const DAY_MS = 24 * 60 * 60 * 1000;
const OPEN = ["REQUESTED", "SEARCHING", "BIDDING"];
const NEAREST_DRIVERS = 8;
const CALL_OUTCOMES = ["WILL_COME", "NO_ANSWER", "NOT_INTERESTED", "NEEDS_HELP"];

const nameOf = (user) =>
    [user?.firstName, user?.lastName].filter(Boolean).join(" ") || "No name";

const isFresh = (driver, now) =>
    Boolean(
        driver.isOnline &&
            driver.lastLocationUpdate &&
            now - new Date(driver.lastLocationUpdate) <= FRESH_GPS_MS
    );

async function rideNumbers(from, to) {
    const rides = await Ride.find({ createdAt: { $gte: from, $lt: to } })
        .select("_id status")
        .lean();
    const offered = rides.length
        ? await RideOffer.distinct("rideId", {
              rideId: { $in: rides.map((ride) => ride._id) },
          })
        : [];
    return {
        requests: rides.length,
        withOffer: offered.length,
        completed: rides.filter((ride) => ride.status === "TRIP_COMPLETED").length,
        unserved: rides.filter((ride) => ride.status === "EXPIRED").length,
    };
}

async function getToday(req, res) {
    try {
        const now = new Date();
        const { start } = pktDayWindow(pktTodayString(now));

        const [
            today, week, drivers, vehicles, waiting, ongoing,
            documentsToReview, openComplaints, openSos,
        ] = await Promise.all([
            rideNumbers(start, now),
            rideNumbers(new Date(start.getTime() - 7 * DAY_MS), start),
            Driver.find({ verificationStatus: "APPROVED" })
                .select("userId isOnline isAvailable lastLocationUpdate currentLocation currentVehicleId")
                .populate("userId", "firstName lastName phone")
                .lean(),
            Vehicle.find({ verificationStatus: "APPROVED", isActive: true })
                .select("vehicleType")
                .lean(),
            Ride.find({ status: { $in: OPEN }, driverId: null })
                .sort({ createdAt: 1 })
                .limit(20)
                .populate("passengerId", "firstName lastName phone")
                .lean(),
            Ride.countDocuments({ status: { $in: RIDE_BUSY } }),
            DriverDocument.distinct("driverId", { verificationStatus: "PENDING" }),
            Complaint.countDocuments({ status: { $nin: ["RESOLVED", "REJECTED"] } }),
            SosAlert.countDocuments({ status: { $ne: "RESOLVED" } }),
        ]);

        const typeByVehicle = new Map(
            vehicles.map((vehicle) => [String(vehicle._id), vehicle.vehicleType])
        );
        const pool = drivers.map((driver) => ({
            id: String(driver._id),
            name: nameOf(driver.userId),
            phone: driver.userId?.phone || null,
            vehicleType: typeByVehicle.get(String(driver.currentVehicleId)) || null,
            ready: isFresh(driver, now) && driver.isAvailable,
            city: launchCityOf(driver.currentLocation?.coordinates),
            coordinates: driver.currentLocation?.coordinates || [0, 0],
            lastSeenAt: driver.lastLocationUpdate || null,
        }));

        const offerCounts = new Map(
            (
                await RideOffer.aggregate([
                    {
                        $match: {
                            rideId: { $in: waiting.map((ride) => ride._id) },
                            status: "PENDING",
                            expiresAt: { $gt: now },
                        },
                    },
                    { $group: { _id: "$rideId", count: { $sum: 1 } } },
                ])
            ).map((row) => [String(row._id), row.count])
        );

        const waitingRides = waiting.map((ride) => {
            const [longitude, latitude] = ride.pickup.coordinates;
            const types = servingVehicleTypes(ride.vehicleType);
            return {
                id: String(ride._id),
                passenger: nameOf(ride.passengerId),
                phone: ride.passengerId?.phone || null,
                vehicleType: ride.vehicleType,
                requestedPrice: ride.requestedPrice,
                distanceKm: ride.distance,
                city: launchCityOf(ride.pickup.coordinates),
                pickup: { latitude, longitude },
                waitingSince: searchStartOf(ride),
                offers: offerCounts.get(String(ride._id)) || 0,
                drivers: pool
                    .filter((driver) => types.includes(driver.vehicleType))
                    .filter((driver) => driver.coordinates.some((value) => value !== 0))
                    .map(({ coordinates, ...driver }) => ({
                        ...driver,
                        km: Number(
                            distanceKm(latitude, longitude, coordinates[1], coordinates[0]).toFixed(1)
                        ),
                    }))
                    .filter((driver) => driver.km <= 40)
                    .sort((a, b) => Number(b.ready) - Number(a.ready) || a.km - b.km)
                    .slice(0, NEAREST_DRIVERS),
            };
        });

        const cities = LAUNCH_CITIES.map((city) => {
            const here = pool.filter((driver) => driver.city === city.key);
            return {
                key: city.key,
                name: city.name,
                approved: here.length,
                ready: here.filter((driver) => driver.ready).length,
                waiting: waitingRides.filter((ride) => ride.city === city.key).length,
            };
        });

        return res.json({
            success: true,
            now,
            today,
            week,
            ongoing,
            cities,
            elsewhere: {
                approved: pool.filter((driver) => !driver.city).length,
                ready: pool.filter((driver) => !driver.city && driver.ready).length,
            },
            waitingRides,
            todo: {
                documentsToReview: documentsToReview.length,
                openComplaints,
                openSos,
            },
        });
    } catch (error) {
        console.error("Admin today error:", error.message);
        return res.status(500).json({
            success: false,
            message: "Failed to load today's overview",
        });
    }
}

// Every driver worth a phone call, in three groups:
//   OFFLINE    approved, not reachable right now -> ask to come online
//   REVIEW     everything sent, waiting for the admin, not a call
//   INCOMPLETE documents or vehicle missing      -> help them finish
async function getDriverCalls(req, res) {
    try {
        const now = new Date();
        const [drivers, documents, vehicleOwners, opens] = await Promise.all([
            Driver.find({ verificationStatus: { $ne: "SUSPENDED" } })
                .select("userId verificationStatus isOnline lastLocationUpdate currentLocation currentVehicleId createdAt lastCall")
                .populate("userId", "firstName lastName phone email status")
                .lean(),
            DriverDocument.find({})
                .select("driverId documentType verificationStatus")
                .lean(),
            Vehicle.distinct("driverId"),
            UserAppVersion.find({}).select("userId updatedAt lastLocation").lean(),
        ]);

        const docsByDriver = new Map();
        for (const doc of documents) {
            const key = String(doc.driverId);
            if (!docsByDriver.has(key)) docsByDriver.set(key, []);
            docsByDriver.get(key).push(doc);
        }
        const hasVehicle = new Set(vehicleOwners.map(String));
        const openByUser = new Map(
            opens.map((row) => [String(row.userId), row])
        );

        const rows = drivers
            .filter((driver) => driver.userId && driver.userId.status !== "SUSPENDED")
            .map((driver) => {
                const id = String(driver._id);
                const docs = docsByDriver.get(id) || [];
                const open = openByUser.get(String(driver.userId._id));
                const approved = driver.verificationStatus === "APPROVED";
                const next = nextSetupStep(docs, hasVehicle.has(id));
                const seen = [driver.lastLocationUpdate, open?.updatedAt]
                    .filter(Boolean)
                    .map((value) => new Date(value).getTime());

                let group = "INCOMPLETE";
                if (approved) group = isFresh(driver, now) ? "ONLINE" : "OFFLINE";
                else if (next.step === "REVIEW") group = "REVIEW";

                return {
                    id,
                    name: nameOf(driver.userId),
                    phone: driver.userId.phone || null,
                    email: driver.userId.email || null,
                    group,
                    noVehicle: approved && !driver.currentVehicleId,
                    missingDocuments: approved ? [] : next.missingDocuments,
                    documentsSent: docs.filter((doc) => doc.verificationStatus !== "REJECTED").length,
                    needsVehicle: !approved && !hasVehicle.has(id),
                    city:
                        launchCityOf(driver.currentLocation?.coordinates) ||
                        launchCityOf(open?.lastLocation?.coordinates),
                    registeredAt: driver.createdAt,
                    lastSeenAt: seen.length ? new Date(Math.max(...seen)) : null,
                    lastCall: driver.lastCall?.at ? driver.lastCall : null,
                };
            })
            .filter((row) => row.group !== "ONLINE");

        return res.json({ success: true, drivers: rows });
    } catch (error) {
        console.error("Admin driver calls error:", error.message);
        return res.status(500).json({
            success: false,
            message: "Failed to load drivers to call",
        });
    }
}

async function recordDriverCall(req, res) {
    try {
        const { driverId } = req.params;
        const { outcome } = req.body || {};

        if (!mongoose.isValidObjectId(driverId) || !CALL_OUTCOMES.includes(outcome)) {
            return res.status(400).json({
                success: false,
                message: "Invalid driver or call result",
            });
        }

        const lastCall = { at: new Date(), outcome };
        const result = await Driver.updateOne({ _id: driverId }, { $set: { lastCall } });

        if (!result.matchedCount) {
            return res.status(404).json({ success: false, message: "Driver not found" });
        }
        return res.json({ success: true, lastCall });
    } catch (error) {
        console.error("Record driver call error:", error.message);
        return res.status(500).json({
            success: false,
            message: "Failed to save the call",
        });
    }
}

module.exports = { getToday, getDriverCalls, recordDriverCall };
