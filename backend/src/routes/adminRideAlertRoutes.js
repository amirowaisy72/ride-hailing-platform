const express = require("express");
const { protect } = require("../middleware/authMiddleware");
const { authorize } = require("../middleware/roleMiddleware");

const {
    listAdminRideAlerts,
    getAdminRideAlert,
    markAdminRideAlertSeen,
} = require("../controllers/adminRideAlertController");

const router = express.Router();

router.use(protect, authorize("ADMIN"));

router.get("/", listAdminRideAlerts);
router.get("/:id", getAdminRideAlert);
router.post("/:id/seen", markAdminRideAlertSeen);

module.exports = router;
