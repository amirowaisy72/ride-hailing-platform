const mongoose = require("mongoose");

// One row per "a passenger is waiting, please come online" push sent to
// a driver who was NOT live (offline, or online with stale GPS). It
// exists only to enforce the per-day cap in rideDispatchService, so the
// rows expire on their own.
const driverDispatchPushSchema = new mongoose.Schema({
    driverId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Driver",
        required: true,
    },
    rideId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Ride",
        required: true,
    },
    // PKT calendar day (YYYY-MM-DD).
    date: { type: String, required: true },
    createdAt: { type: Date, default: Date.now, expires: 3 * 24 * 60 * 60 },
});

driverDispatchPushSchema.index({ driverId: 1, date: 1 });

module.exports = mongoose.model(
    "DriverDispatchPush",
    driverDispatchPushSchema
);
