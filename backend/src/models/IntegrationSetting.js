
const mongoose = require("mongoose");

const integrationSettingSchema = new mongoose.Schema(
    {
        key: {
            type: String,
            required: true,
            unique: true,
            enum: [
                "google-login",
                "push-notifications",
                "otp-email",
                "maps-routing",
                "cloudinary-uploads",
                "admin-ride-alerts",
            ],
        },
        enabled: {
            type: Boolean,
            default: true,
        },
        // Value for value-style settings (toggle settings leave this
        // empty). Currently only "admin-ride-alerts" uses it: the
        // recipient email for admin ride alerts, managed from the
        // admin dashboard (Integrations page).
        email: {
            type: String,
            trim: true,
            default: "",
        },
        updatedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
        },
    },
    { timestamps: true }
);

module.exports = mongoose.model(
    "IntegrationSetting",
    integrationSettingSchema
);
