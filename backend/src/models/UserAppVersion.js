const mongoose = require("mongoose");

// One row per user: the app version they last opened. The app reports
// this on launch/login (independent of push permission), so the admin
// dashboard can show how many users are on each version. Users on
// builds older than the reporting feature simply have no row and
// count as "unknown" until they update.
//
// Passenger presence (Live Map fix, 6 Dec 2026): this row is also the
// platform's passenger-presence record — the Overview "Online
// Passengers" card already reads a passenger as online when this
// row's updatedAt is within 15 minutes. The same report now also
// carries the phone's current GPS fix when the app has one, stored
// here as lastLocation/lastLocationAt, so the admin Live Map plots
// the SAME online passengers at their real location instead of
// running a second presence system. lastLocationAt is stamped only
// when a fix is written, so a report without GPS never makes an old
// fix look fresh. Builds older than the location reporting, web
// users and denied permissions simply have no fix.
const userAppVersionSchema = new mongoose.Schema({
    userId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        required: true,
        unique: true,
        index: true,
    },
    appVersion: {
        type: String,
        required: true,
        trim: true,
    },
    appVersionCode: {
        type: Number,
        required: true,
    },
    platform: {
        type: String,
        enum: ["android", "ios"],
        default: "android",
    },
    updatedAt: {
        type: Date,
        default: Date.now,
    },
    lastLocation: {
        type: {
            type: String,
            enum: ["Point"],
            default: "Point",
        },
        coordinates: {
            type: [Number],
            default: [0, 0],
        },
    },
    lastLocationAt: {
        type: Date,
        default: null,
    },
});

module.exports = mongoose.model("UserAppVersion", userAppVersionSchema);
