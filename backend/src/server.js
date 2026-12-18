require("dotenv").config();

const express = require("express");
const cors = require("cors");
const helmet = require("helmet");

const connectDB = require("./config/db");
const { connectSocket } = require("./services/socketService");

const authRoutes = require("./routes/authRoutes");
const driverRoutes = require("./routes/driverRoutes");
const driverDocumentRoutes = require("./routes/driverDocumentRoutes");
const adminDriverRoutes = require("./routes/adminDriverRoutes");
const locationRoutes = require("./routes/locationRoutes");
const serviceAreaRoutes = require("./routes/serviceAreaRoutes");
const rideRoutes = require("./routes/rideRoutes");
const vehiclePricingRoutes = require("./routes/vehiclePricingRoutes");
const vehicleRoutes = require("./routes/vehicleRoutes");
const adminVehicleRoutes = require("./routes/adminVehicleRoutes");
const http = require("http");
const { initializeRealtime } = require("./realtime");

const app = express();

app.set("trust proxy", 1);

app.use(helmet());
app.use(cors());
app.use(express.json());

app.use(
    "/api/v1/payments",
    require("./routes/paymentCallbackRoutes")
);

app.use("/api/v1/auth", authRoutes);

app.use(
    "/api/v1/admin/integrations",
    require("./routes/adminIntegrationRoutes")
);
app.use("/api/v1/account", require("./routes/accountRoutes"));
app.use("/api/v1/saved-places", require("./routes/savedPlaceRoutes"));
app.use(
    "/api/v1/admin/commission",
    require("./routes/adminCommissionRoutes")
);
app.use(
    "/api/v1/admin/payment-gateways",
    require("./routes/adminPaymentGatewayRoutes")
);
app.use(
    "/api/v1/admin/settlements",
    require("./routes/adminSettlementRoutes")
);
app.use(
    "/api/v1/admin/wallets",
    require("./routes/adminWalletRoutes")
);
app.use("/api/v1/drivers", driverRoutes);
app.use("/api/v1/drivers/me/documents", driverDocumentRoutes);
app.use("/api/v1/admin/drivers", adminDriverRoutes);
app.use(
    "/api/v1/admin/notifications",
    require("./routes/adminNotificationRoutes")
);
// Admin ride alerts + live map (Safar Updates, 5 Dec 2026).
app.use(
    "/api/v1/admin/ride-alerts",
    require("./routes/adminRideAlertRoutes")
);
app.use(
    "/api/v1/admin/live-map",
    require("./routes/adminLiveMapRoutes")
);
// App update check: GET is public (app launch check), PUT is admin-only.
// Mounted at both prefixes from the same router.
app.use("/api/v1/app-version", require("./routes/appVersionRoutes"));
app.use("/api/v1/admin/app-version", require("./routes/appVersionRoutes"));
// In-app announcements: user routes under /announcements, admin
// routes under /admin/announcements (same router, admin-gated).
app.use("/api/v1/announcements", require("./routes/announcementRoutes"));
app.use("/api/v1/admin/announcements", require("./routes/announcementRoutes"));
app.use("/api/v1/locations", locationRoutes);
app.use("/api/v1/service-areas", serviceAreaRoutes);
app.use("/api/v1/admin/service-areas", serviceAreaRoutes);
app.use("/api/v1/rides", rideRoutes);
app.use("/api/v1/safety", require("./routes/safetyRoutes").safetyUserRouter);
app.use("/api/v1/admin/safety", require("./routes/safetyRoutes").safetyAdminRouter);
app.use("/api/v1/invites", require("./routes/inviteRoutes"));
app.use("/api/v1/parcels", require("./routes/parcelRoutes"));
app.use("/api/v1/purchases", require("./routes/purchaseRoutes"));
app.use(
    "/api/v1/admin/purchases",
    require("./routes/adminPurchaseRoutes")
);
app.use("/api/v1/admin/parcels", require("./routes/adminParcelRoutes"));
app.use("/api/v1/complaints", require("./routes/complaintRoutes"));
app.use(
    "/api/v1/admin/complaints",
    require("./routes/adminComplaintRoutes")
);
app.use("/api/v1/feedback", require("./routes/feedbackRoutes"));
app.use(
    "/api/v1/admin/feedback",
    require("./routes/adminFeedbackRoutes")
);
app.use("/api/v1/vehicle-pricing", vehiclePricingRoutes);
app.use("/api/v1/drivers/me/vehicles", vehicleRoutes);
app.use("/api/v1/admin/vehicles", adminVehicleRoutes);
app.use(
    "/api/v1/rental-partners",
    require("./routes/rentalPartnerRoutes")
);
app.use(
    "/api/v1/admin/rental-partners",
    require("./routes/adminRentalPartnerRoutes")
);
app.use("/api/v1/rentals", require("./routes/rentalRoutes"));
app.use(
    "/api/v1/admin/rentals",
    require("./routes/adminRentalRoutes")
);
app.use(
    "/api/v1/admin/operations",
    require("./routes/adminOperationsRoutes")
);
app.use("/api/v1/order-chats", require("./routes/orderChatRoutes"));

app.get("/api/v1/health", (req, res) => {
    res.status(200).json({
        success: true,
        message: "Ride-Hailing API is running",
    });
});

const PORT = process.env.PORT || 5000;

const httpServer = http.createServer(app);

const io = initializeRealtime(httpServer);

const startServer = async () => {
    await connectDB();
    // Expire abandoned ride requests (no driver selected within 15 min)
    // so stale requests stop piling up for drivers.
    require("./services/rideExpiryService").startRideExpiry();
    // Announce waiting rides again, switch dead "online" drivers off, and
    // remind new drivers to finish their documents.
    require("./services/rideDispatchService").startRideRedispatch();
    require("./services/ghostDriverService").startGhostDriverCheck();
    require("./services/onboardingReminderService").startOnboardingReminders();

    httpServer.listen(PORT, () => {
        console.log(`API + WebSocket running on port ${PORT}`);
        connectSocket(io);
    });
};

startServer();