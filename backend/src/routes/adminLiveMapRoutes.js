const express = require("express");
const { protect } = require("../middleware/authMiddleware");
const { authorize } = require("../middleware/roleMiddleware");

const { getLiveMapUsers } = require("../controllers/adminLiveMapController");

const router = express.Router();

router.use(protect, authorize("ADMIN"));

router.get("/users", getLiveMapUsers);

module.exports = router;
