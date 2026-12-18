const jwt = require("jsonwebtoken");

const generateAccessToken = (user) => {
    return jwt.sign(
        {
            userId: user._id.toString(),
            role: user.role,
        },
        process.env.JWT_SECRET,
        {
            expiresIn: "15m",
            algorithm: "HS256",
        }
    );
};

// Background GPS keeps posting from native code after the app is closed,
// where nothing can renew a 15-minute access token: 15 minutes later
// every post failed and the driver vanished from matching. This token
// lasts 30 days and is good for ONE thing, posting the driver's own
// location. Every other route rejects it (middleware/authMiddleware.js).
const DRIVER_LOCATION_SCOPE = "driver-location";

const generateDriverLocationToken = (user) =>
    jwt.sign(
        { userId: user._id.toString(), scope: DRIVER_LOCATION_SCOPE },
        process.env.JWT_SECRET,
        { expiresIn: "30d", algorithm: "HS256" }
    );

const crypto = require("crypto");

const generateRefreshToken = () => {
    return crypto.randomBytes(32).toString("hex");
};

const hashRefreshToken = (token) => {
    return crypto.createHash("sha256").update(token).digest("hex");
};

module.exports = {
    DRIVER_LOCATION_SCOPE,
    generateAccessToken,
    generateDriverLocationToken,
    generateRefreshToken,
    hashRefreshToken,
};