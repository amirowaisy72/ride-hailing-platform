const express = require("express");
const {
    protect,
    protectDriverLocation,
} = require("../middleware/authMiddleware");
const { authorize } = require("../middleware/roleMiddleware");
const {
    registerDriver,
    getMyDriverStatus,
    updateOnlineStatus,
    updateDriverLocation,
} = require("../controllers/driverController");

const {
    getAvailableRides,
    getMyActiveRide,
    missRide,
} = require("../controllers/driverRideController");

const { getDriverHistory } = require("../controllers/driverHistoryController");

const { getDriverPublicProfile } = require("../controllers/driverPublicProfileController");

const { getMyWallet } = require("../controllers/driverWalletController");
const {
    createTopUpOrder,
    getTopUpOrderStatus,
    getAvailableTopUpMethods,
} = require("../controllers/driverPaymentController");

const {
    getMyEarnings,
    getMyEarningsByService,
} = require("../controllers/driverEarningsController");

const {
    getMyServices,
    applyForService,
    updateServiceTransportMode,
    updateServiceAvailability,
} = require("../controllers/driverServiceController");

const router = express.Router();

router.post(
    "/register",
    protect,
    authorize("PASSENGER", "DRIVER"),
    registerDriver
);

router.get(
    "/me/status",
    protect,
    authorize("PASSENGER", "DRIVER"),
    getMyDriverStatus
);

router.patch(
    "/me/online-status",
    protect,
    authorize("PASSENGER", "DRIVER"),
    updateOnlineStatus
);

// Phase 2 — multi-service eligibility ("My Services")
router.get(
    "/me/services",
    protect,
    authorize("PASSENGER", "DRIVER"),
    getMyServices
);

router.post(
    "/me/services/:service/apply",
    protect,
    authorize("PASSENGER", "DRIVER"),
    applyForService
);

router.patch(
    "/me/services/:service/transport-mode",
    protect,
    authorize("PASSENGER", "DRIVER"),
    updateServiceTransportMode
);

router.patch(
    "/me/services/:service/availability",
    protect,
    authorize("PASSENGER", "DRIVER"),
    updateServiceAvailability
);

router.patch(
    "/me/location",
    protect,
    // GPS fix (Phase 8 finding): location refresh must also accept a
    // partner eligible for at least one service (e.g. Buy & Deliver-
    // only, global status PENDING) — see middleware/roleMiddleware.js.
    authorize("DRIVER", { allowServiceEligibility: true }),
    updateDriverLocation
);

router.post(
    "/me/location",
    (req, res, next) => {
        res.on("finish", () => {
            console.log("[NATIVE GPS]", "POST", res.statusCode);
        });
        next();
    },
    protectDriverLocation,
    authorize("DRIVER", { allowServiceEligibility: true }),
    (req, res, next) => {
        // 300 m: indoors and in bazaars the phone falls back to a
        // network fix. Good enough to keep a waiting driver visible.
        const accuracy = Number(req.body?.accuracy);
        if (!Number.isFinite(accuracy) || accuracy > 300 || accuracy < 0) {
            return res.status(400).json({
                success: false,
                message: "Accurate GPS fix required"
            });
        }
        if (req.body?.simulated === true) {
            return res.status(400).json({
                success: false,
                message: "Mock GPS location rejected"
            });
        }

        const time = Number(req.body?.time);
        if (!Number.isFinite(time) ||
            Math.abs(Date.now() - time) > 120000) {
            return res.status(400).json({
                success: false,
                message: "Stale GPS location rejected"
            });
        }

        next();
    },
    updateDriverLocation
);


const { getNearbyDrivers } = require("../controllers/driverMatchingController");

router.get(
    "/nearby",
    protect,
    authorize("PASSENGER"),
    getNearbyDrivers
);

router.get(
    "/me/available-rides",
    protect,
    authorize("PASSENGER", "DRIVER"),
    getAvailableRides
);

router.post(
    "/me/missed-rides",
    protect,
    authorize("DRIVER"),
    missRide
);

router.get(
    "/me/active-ride",
    protect,
    authorize("PASSENGER", "DRIVER"),
    getMyActiveRide
);

router.get(
    "/me/history",
    protect,
    authorize("PASSENGER", "DRIVER"),
    getDriverHistory
);

router.get(
    "/profile/:driverId",
    protect,
    authorize("PASSENGER"),
    getDriverPublicProfile
);

router.get(
    "/me/wallet",
    protect,
    authorize("PASSENGER", "DRIVER"),
    getMyWallet
);

router.get(
    "/me/wallet/payment-methods",
    protect,
    authorize("DRIVER"),
    getAvailableTopUpMethods
);

router.post(
    "/me/wallet/top-up",
    protect,
    authorize("DRIVER"),
    createTopUpOrder
);

router.get(
    "/me/wallet/top-up/:orderId",
    protect,
    authorize("DRIVER"),
    getTopUpOrderStatus
);

router.get(
    "/me/earnings",
    protect,
    authorize("PASSENGER", "DRIVER"),
    getMyEarnings
);

router.get(
    "/me/earnings-by-service",
    protect,
    authorize("PASSENGER", "DRIVER"),
    getMyEarningsByService
);

module.exports = router;
