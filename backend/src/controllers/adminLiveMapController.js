const Driver = require("../models/Driver");
const Ride = require("../models/Ride");
const User = require("../models/User");
const UserAppVersion = require("../models/UserAppVersion");

// Live Map data (Safar Updates, 5 Dec 2026 — Update 3; passenger
// presence corrected 6 Dec 2026).
//
// Online DRIVERS are exact: Driver.isOnline plus their live
// currentLocation (kept fresh by the socket/REST location paths).
//
// Online PASSENGERS use the SAME definition as the Overview "Online
// Passengers" card (adminOperationsController): a passenger whose
// app reported within the last 15 minutes — the app reports its
// version on launch/login/resume, refreshing UserAppVersion.updatedAt.
// That report now also carries the phone's current GPS fix
// (UserAppVersion.lastLocation / lastLocationAt), so an online
// passenger is plotted at their real location. A passenger whose
// report carried no fresh fix falls back to their active ride's
// pickup point, and a passenger with a ride in flight stays on the
// map even when their last report is older than the window.
const PASSENGER_ONLINE_WINDOW_MS = 15 * 60 * 1000;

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
        const windowStart = new Date(Date.now() - PASSENGER_ONLINE_WINDOW_MS);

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

        // Passenger presence: the Overview definition — app-version
        // reports from the last 15 minutes, role-filtered in JS after
        // populating the user, exactly as adminOperationsController
        // does, so both pages agree on who is online.
        const presenceRows = await UserAppVersion.find({
            updatedAt: { $gte: windowStart },
        })
            .populate("userId", "firstName lastName phone role")
            .select("userId updatedAt lastLocation lastLocationAt")
            .lean();

        const presencePassengers = (presenceRows || []).filter(
            (row) => row.userId && row.userId.role === "PASSENGER"
        );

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
                gpsFresh: Boolean(
                    driver.lastLocationUpdate &&
                        Date.now() -
                            new Date(driver.lastLocationUpdate).getTime() <=
                            2 * 60 * 1000
                ),
            };
        });

        // Merge presence passengers with ride-in-flight passengers,
        // one entry per passenger. Presence supplies the count and —
        // when the report carried a fresh fix — the real location;
        // an active ride attaches its id/status and supplies the
        // pickup point for passengers without a fresh fix.
        const passengerById = new Map();

        for (const row of presencePassengers) {
            const user = row.userId;
            const id = String(user._id);
            const hasFreshFix =
                row.lastLocationAt &&
                new Date(row.lastLocationAt).getTime() >=
                    windowStart.getTime() &&
                validCoords(row.lastLocation?.coordinates);

            passengerById.set(id, {
                id,
                role: "PASSENGER",
                name: displayName(user),
                phone: user.phone || null,
                latitude: hasFreshFix
                    ? row.lastLocation.coordinates[1]
                    : null,
                longitude: hasFreshFix
                    ? row.lastLocation.coordinates[0]
                    : null,
                lastLocationUpdate: hasFreshFix ? row.lastLocationAt : null,
            });
        }

        for (const [passengerId, ride] of rideByPassenger) {
            const existing = passengerById.get(passengerId);

            if (existing) {
                existing.rideId = String(ride._id);
                existing.rideStatus = ride.status;
                if (existing.latitude === null || existing.longitude === null) {
                    const [longitude, latitude] = ride.pickup.coordinates;
                    existing.latitude = latitude;
                    existing.longitude = longitude;
                }
            } else {
                const user = userById.get(passengerId);
                const [longitude, latitude] = ride.pickup.coordinates;
                passengerById.set(passengerId, {
                    id: passengerId,
                    role: "PASSENGER",
                    name: user ? displayName(user) : "Passenger",
                    phone: user?.phone || null,
                    latitude,
                    longitude,
                    rideId: String(ride._id),
                    rideStatus: ride.status,
                });
            }
        }

        // Only passengers with a plottable point can be markers; the
        // online count covers the full merged set (an online
        // passenger on an old build or without GPS permission counts
        // as online — same as Overview — but has no marker).
        const passengerUsers = [...passengerById.values()].filter(
            (passenger) =>
                passenger.latitude !== null && passenger.longitude !== null
        );

        return res.json({
            success: true,
            counts: {
                driversOnline: driverUsers.length,
                driversReady: driverUsers.filter((driver) => driver.gpsFresh)
                    .length,
                passengersOnline: passengerById.size,
                totalOnline: driverUsers.length + passengerById.size,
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
