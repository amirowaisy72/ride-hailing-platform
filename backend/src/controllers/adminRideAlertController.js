const mongoose = require("mongoose");
const AdminRideAlert = require("../models/AdminRideAlert");
const {
    serializeAdminRideAlert,
} = require("../services/adminRideAlertService");

// Stored admin ride alerts (Update 2 persistence): the dashboard's
// Ride Alerts page reads these so an alert dismissed as a popup can
// always be reopened with its full driver lists.
async function listAdminRideAlerts(req, res) {
    try {
        const alerts = await AdminRideAlert.find({})
            .sort({ createdAt: -1 })
            .limit(50)
            .lean();

        return res.json({
            success: true,
            alerts: alerts.map(serializeAdminRideAlert),
        });
    } catch (error) {
        console.error("List admin ride alerts:", error.message);
        return res.status(500).json({
            success: false,
            message: "Unable to load ride alerts.",
        });
    }
}

async function getAdminRideAlert(req, res) {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid alert ID.",
            });
        }

        const alert = await AdminRideAlert.findById(req.params.id).lean();

        if (!alert) {
            return res.status(404).json({
                success: false,
                message: "Ride alert not found.",
            });
        }

        return res.json({
            success: true,
            alert: serializeAdminRideAlert(alert),
        });
    } catch (error) {
        console.error("Get admin ride alert:", error.message);
        return res.status(500).json({
            success: false,
            message: "Unable to load ride alert.",
        });
    }
}

// Dismissing the popup marks the alert seen; the record (and its
// driver lists) stays stored and reopenable.
async function markAdminRideAlertSeen(req, res) {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid alert ID.",
            });
        }

        const alert = await AdminRideAlert.findByIdAndUpdate(
            req.params.id,
            { $set: { seenAt: new Date() } },
            { returnDocument: "after" }
        ).lean();

        if (!alert) {
            return res.status(404).json({
                success: false,
                message: "Ride alert not found.",
            });
        }

        return res.json({
            success: true,
            alert: serializeAdminRideAlert(alert),
        });
    } catch (error) {
        console.error("Mark admin ride alert seen:", error.message);
        return res.status(500).json({
            success: false,
            message: "Unable to update ride alert.",
        });
    }
}

module.exports = {
    listAdminRideAlerts,
    getAdminRideAlert,
    markAdminRideAlertSeen,
};
