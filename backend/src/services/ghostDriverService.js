// Drivers whose app died while "online" stay online in the database
// forever, so the admin sees drivers who are not there. Anyone online
// with no GPS for two hours, and no job in hand, is switched offline and
// told so. They still get "passenger waiting" pushes (rideDispatchService).

const Driver = require("../models/Driver");
const DriverOnlineEvent = require("../models/DriverOnlineEvent");
const ParcelOrder = require("../models/ParcelOrder");
const Ride = require("../models/Ride");
const pushService = require("./pushService");
const { RIDE_BUSY, PARCEL_BUSY } = require("./rideDispatchService");

const GHOST_AFTER_MS = 2 * 60 * 60 * 1000;
const CHECK_INTERVAL_MS = 10 * 60 * 1000;

async function switchOffGhostDrivers(now = new Date()) {
    let switchedOff = 0;
    try {
        const cutoff = new Date(now.getTime() - GHOST_AFTER_MS);
        // A driver who has never sent GPS is judged by when the record
        // last changed (going online updates it).
        const stale = {
            isOnline: true,
            $or: [
                { lastLocationUpdate: { $lt: cutoff } },
                { lastLocationUpdate: null, updatedAt: { $lt: cutoff } },
            ],
        };
        const ghosts = await Driver.find(stale).select("_id userId").lean();

        for (const ghost of ghosts) {
            const [ride, parcel] = await Promise.all([
                Ride.exists({ driverId: ghost._id, status: { $in: RIDE_BUSY } }),
                ParcelOrder.exists({
                    driverId: ghost._id,
                    status: { $in: PARCEL_BUSY },
                }),
            ]);
            if (ride || parcel) continue;

            // Re-checks staleness: the driver may have come back.
            const updated = await Driver.updateOne(
                { _id: ghost._id, ...stale },
                { $set: { isOnline: false, isAvailable: false } }
            );
            if (updated.modifiedCount !== 1) continue;

            switchedOff += 1;
            await DriverOnlineEvent.updateMany(
                { driverId: ghost._id, offlineAt: null },
                { $set: { offlineAt: now } }
            );
            await pushService.sendPushToUser(
                ghost.userId,
                "Aap offline ho gaye hain",
                "2 ghante se aap ki location nahi mili. Savari lene ke liye Safar kholein aur dobara Online karein.",
                { type: "DRIVER_AUTO_OFFLINE" }
            );
        }
    } catch (error) {
        console.error("Ghost driver check failed:", error.message);
    }
    return switchedOff;
}

let timer = null;

function startGhostDriverCheck() {
    if (timer) return;
    timer = setInterval(() => void switchOffGhostDrivers(), CHECK_INTERVAL_MS);
}

module.exports = { GHOST_AFTER_MS, switchOffGhostDrivers, startGhostDriverCheck };
