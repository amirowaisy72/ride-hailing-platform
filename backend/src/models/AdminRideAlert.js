const mongoose = require("mongoose");

// Admin Ride Alert (Safar Updates, 5 Dec 2026 — Update 2). One record
// per ride, created the moment a ride goes live (Ride created). It is
// the PERSISTENT copy of the admin alert: the dashboard popup is only a
// view of this record, so dismissing the popup never loses the ride's
// area driver picture — the admin can reopen it any time from the
// Ride Alerts page in the dashboard.
//
// onlineDrivers / offlineDrivers are snapshots taken at alert time:
// online drivers inside the ride's matching range, and offline drivers
// whose last known location (Driver.currentLocation, which persists
// after they go offline) falls inside the same range.
const driverSnapshotSchema = new mongoose.Schema(
    {
        driverId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Driver",
            required: true,
        },
        userId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
        },
        name: { type: String, default: "Driver" },
        phone: { type: String, default: null },
        distanceMeters: { type: Number, default: null },
        isAvailable: { type: Boolean, default: false },
        // Had a GPS fix in the last two minutes when the alert was made.
        gpsFresh: { type: Boolean, default: false },
    },
    { _id: false }
);

const adminRideAlertSchema = new mongoose.Schema(
    {
        rideId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Ride",
            required: true,
            unique: true,
            index: true,
        },
        passengerId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
            index: true,
        },
        passengerName: { type: String, default: "Passenger" },
        passengerPhone: { type: String, default: null },
        pickup: {
            type: {
                type: String,
                enum: ["Point"],
                default: "Point",
            },
            coordinates: { type: [Number], required: true },
        },
        vehicleType: { type: String, default: null },
        requestedPrice: { type: Number, default: null },
        rideStatus: { type: String, default: "REQUESTED" },
        radiusMeters: { type: Number, required: true },
        onlineDrivers: { type: [driverSnapshotSchema], default: [] },
        offlineDrivers: { type: [driverSnapshotSchema], default: [] },
        // Delivery bookkeeping per channel, so the dashboard (and any
        // later debugging) can show exactly which alerts went out.
        channels: {
            dashboard: { type: Boolean, default: false },
            email: {
                sent: { type: Boolean, default: false },
                at: { type: Date, default: null },
                error: { type: String, default: null },
            },
            whatsapp: {
                configured: { type: Boolean, default: false },
                sent: { type: Boolean, default: false },
                at: { type: Date, default: null },
                error: { type: String, default: null },
            },
        },
        // Set when an admin dismisses/opens the alert in the dashboard.
        // The record itself is never deleted by dismissal.
        seenAt: { type: Date, default: null },
    },
    { timestamps: true }
);

adminRideAlertSchema.index({ createdAt: -1 });

module.exports = mongoose.model("AdminRideAlert", adminRideAlertSchema);
