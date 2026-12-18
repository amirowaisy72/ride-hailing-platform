const jwt = require("jsonwebtoken");
const User = require("../models/User");

const { DRIVER_LOCATION_SCOPE } = require("../services/tokenService");

// `allowedScope` lets one route also accept a limited token. Access
// tokens carry no scope and work everywhere, as before.
const authenticate = (allowedScope) => async (req, res, next) => {
    try {
        const authorization = req.headers.authorization;

        if (!authorization?.startsWith("Bearer ")) {
            return res.status(401).json({
                success: false,
                message: "Authentication required",
            });
        }

        const token = authorization.split(" ")[1];

        const decoded = jwt.verify(token, process.env.JWT_SECRET, {
            algorithms: ["HS256"],
        });

        if (decoded.scope && decoded.scope !== allowedScope) {
            throw new Error("Token not valid for this route");
        }

        const user = await User.findById(decoded.userId);

        if (!user || !user.emailVerified || user.status !== "ACTIVE") {
            return res.status(401).json({
                success: false,
                message: "Unauthorized account",
            });
        }

        req.user = user;
        next();
    } catch (error) {
        return res.status(401).json({
            success: false,
            message: "Invalid or expired token",
        });
    }
};

const protect = authenticate();
const protectDriverLocation = authenticate(DRIVER_LOCATION_SCOPE);

module.exports = { protect, protectDriverLocation };