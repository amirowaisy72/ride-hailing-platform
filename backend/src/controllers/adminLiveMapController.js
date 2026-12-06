const Driver = require("../models/Driver");
const Ride = require("../models/Ride");
const User = require("../models/User");

// Live Map data (Safar Updates, 5 Dec 2026 — Update 3).
//
// Online DRIVERS are exact: Driver.isOnline plus their live
// currentLocation (kept fresh by the socket/REST location paths).
//
// The platform stores no live passenger GPS, so an "online passenger"
// here means a passenger with a ride currently in flight — plotted at
// that ride's pickup point, which is where they are waiting. That is
// the only passenger location the backend truthfully has.
const ACTIVE_RIDE_STATUSES = [
    "REQUESTED",
    "SEARCHING",
    "BIDDING",
    "DRIVER_SELECTED",
    "DRIVER_EN_ROUTE",
    "DRIVER_ARRIVED",
    "TRIP_STARTED",
    "REASSIGNING",
];

function displayName(user) {
    return (
        [user?.firstName, user?.lastName].filter(Boolean).join(" ") ||
        user?.name ||
        "User"
    );
}

function validCoords(coordinates) {
    return (
        Array.isArray(coordinates) &&
        coordinates.length === 2 &&
        coordinates.every((value) => Number.isFinite(value)) &&
        !coordinates.every((value) => value === 0)
    );
}

async function getLiveMapUsers(req, res) {
    try {
        const drivers = await Driver.find({ isOnline: true })
            .select("userId currentLocation isAvailable lastLocationUpdate")
            .lean();

        const locatedDrivers = drivers.filter((driver) =>
            validCoords(driver.currentLocation?.coordinates)
        );

        // Latest active ride per passenger, for the passenger markers.
        const activeRides = await Ride.find({
            status: { $in: ACTIVE_RIDE_STATUSES },
        })
            .select("passengerId pickup status")
            .sort({ createdAt: -1 })
            .lean();

        const rideByPassenger = new Map();
        for (const ride of activeRides) {
            const key = String(ride.passengerId);
            if (!rideByPassenger.has(key) && validCoords(ride.pickup?.coordinates)) {
                rideByPassenger.set(key, ride);
            }
        }

        const userIds = [
            ...locatedDrivers.map((driver) => driver.userId),
            ...rideByPassenger.keys(),
        ];

        const users = userIds.length
            ? await User.find({ _id: { $in: userIds } })
                  .select("firstName lastName name phone role")
                  .lean()
            : [];

        const userById = new Map(users.map((user) => [String(user._id), user]));

        const driverUsers = locatedDrivers.map((driver) => {
            const user = userById.get(String(driver.userId));
            const [longitude, latitude] = driver.currentLocation.coordinates;
            return {
                id: String(driver.userId),
                driverId: String(driver._id),
                role: "DRIVER",
                name: user ? displayName(user) : "Driver",
                phone: user?.phone || null,
                latitude,
                longitude,
                isAvailable: driver.isAvailable === true,
                lastLocationUpdate: driver.lastLocationUpdate || null,
            };
        });

        const passengerUsers = [...rideByPassenger.entries()].map(
            ([passengerId, ride]) => {
                const user = userById.get(passengerId);
                const [longitude, latitude] = ride.pickup.coordinates;
                return {
                    id: passengerId,
                    role: "PASSENGER",
                    name: user ? displayName(user) : "Passenger",
                    phone: user?.phone || null,
                    latitude,
                    longitude,
                    rideId: String(ride._id),
                    rideStatus: ride.status,
                };
            }
        );

        return res.json({
            success: true,
            counts: {
                driversOnline: driverUsers.length,
                passengersOnline: passengerUsers.length,
                totalOnline: driverUsers.length + passengerUsers.length,
            },
            users: [...driverUsers, ...passengerUsers],
        });
    } catch (error) {
        console.error("Live map users error:", error.message);
        return res.status(500).json({
            success: false,
            message: "Unable to load live map users.",
        });
    }
}

module.exports = { getLiveMapUsers };
