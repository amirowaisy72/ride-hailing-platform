
const mongoose = require("mongoose");
const Ride = require("../models/Ride");
const { publishEvent } = require("../services/socketService");
const { startDispatch } = require("../services/rideDispatchService");
const { isLocationSupported, isPickupSupported } = require("../services/serviceAreaService");
const { getRoute } = require("../integrations/maps/mapService");
const { calculateSuggestedFare, fareBandFor, isFareWithinBand } = require("../services/fareService");
const { isNewClient } = require("../utils/clientVersion");

const createRide = async (req, res) => {
    try {
        const {
            pickup,
            destination,
            stops = [],
            requestedPrice,
            vehicleType,
            tripType = "ONE_WAY",
            passengerCount = 1,
            notes = "",
        } = req.body || {};

        const validPoint = (point) =>
            point &&
            typeof point.latitude === "number" &&
            typeof point.longitude === "number" &&
            Number.isFinite(point.latitude) &&
            Number.isFinite(point.longitude) &&
            Math.abs(point.latitude) <= 90 &&
            Math.abs(point.longitude) <= 180;

        if (
            !validPoint(pickup) ||
            !validPoint(destination) ||
            (tripType === "ROUND_TRIP" &&
                pickup.latitude === destination.latitude &&
                pickup.longitude === destination.longitude) ||
            !Array.isArray(stops) ||
            stops.length > (tripType === "ROUND_TRIP" ? 4 : 5) ||
            stops.some(
                (stop) =>
                    !validPoint(stop) ||
                    (stop.name !== undefined &&
                        (typeof stop.name !== "string" ||
                            stop.name.length > 200))
            )
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid pickup, destination, or trip stops. Round trips require different outbound and pickup locations and support up to 4 additional stops.",
            });
        }

        if (
            typeof requestedPrice !== "number" ||
            !Number.isFinite(requestedPrice) ||
            requestedPrice <= 0 ||
            !["ONE_WAY", "ROUND_TRIP"].includes(tripType) ||
            !["BIKE", "RICKSHAW", "CAR_AC", "CAR_NON_AC"].includes(vehicleType) ||
            !Number.isInteger(passengerCount) ||
            passengerCount < 1 ||
            passengerCount > 6 ||
            typeof notes !== "string" ||
            notes.length > 500
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid ride details",
            });
        }

        const existingRide = await Ride.exists({
            passengerId: req.user._id,
            status: {
                $in: [
                    "REQUESTED", "SEARCHING", "BIDDING",
                    "DRIVER_SELECTED", "DRIVER_EN_ROUTE",
                    "DRIVER_ARRIVED", "TRIP_STARTED", "REASSIGNING",
                ],
            },
        });

        if (existingRide) {
            return res.status(409).json({
                success: false,
                message: "You already have an active ride",
            });
        }

        const [pickupArea, destinationArea] = await Promise.all([
            isPickupSupported(pickup.latitude, pickup.longitude),
            isLocationSupported(destination.latitude, destination.longitude),
        ]);

        if (!pickupArea.supported && pickupArea.focusCities?.length) {
            return res.status(400).json({
                success: false,
                code: "OUTSIDE_LAUNCH_CITY",
                message: `Safar abhi ${pickupArea.focusCities.join(" aur ")} mein chal rahi hai. Pickup wahan ka chunein.`,
            });
        }

        if (!pickupArea.supported || !destinationArea.supported) {
            return res.status(400).json({
                success: false,
                message: "Pickup or destination outside service area",
            });
        }

        const supportedStops = await Promise.all(
            stops.map((stop) =>
                isLocationSupported(stop.latitude, stop.longitude)
            )
        );

        if (supportedStops.some((area) => !area.supported)) {
            return res.status(400).json({
                success: false,
                message: "One or more stops are outside the service area",
            });
        }

        const waypoints = [
            pickup,
            ...stops,
            destination,
            ...(tripType === "ROUND_TRIP" ? [pickup] : []),
        ];

        const legs = await Promise.all(
            waypoints.slice(0, -1).map((point, index) =>
                getRoute(point, waypoints[index + 1])
            )
        );

        if (legs.some((leg) =>
            !Number.isFinite(leg.distanceKm) ||
            !Number.isFinite(leg.durationMinutes) ||
            leg.distanceKm <= 0 ||
            leg.durationMinutes < 0
        )) {
            return res.status(400).json({
                success: false,
                message: "Unable to calculate complete journey",
            });
        }

        const route = {
            distanceKm: Number(
                legs.reduce((sum, leg) => sum + leg.distanceKm, 0).toFixed(2)
            ),
            durationMinutes: Math.ceil(
                legs.reduce((sum, leg) => sum + leg.durationMinutes, 0)
            ),
        };

        const pricing = await calculateSuggestedFare(
            vehicleType,
            route.distanceKm
        );

        // Fare limits (To-Do #4): the passenger's requested fare must
        // sit inside the band around the calculated fare. BACKWARD
        // COMPAT: enforced ONLY for new clients (X-App-Version-Code
        // >= 10, see utils/clientVersion.js). An old client (1.0.7 and
        // earlier) never identifies as new, so its ride is created
        // exactly as today — no rejection, no behaviour change — and
        // the band rides along in the response as advisory info only.
        const fareBand = await fareBandFor(vehicleType, route.distanceKm);
        const fareWithinBand = isFareWithinBand(requestedPrice, fareBand);

        if (!fareWithinBand && isNewClient(req)) {
            return res.status(400).json({
                success: false,
                code: "FARE_OUT_OF_BAND",
                message: `Requested fare must be between PKR ${fareBand.minFare} and PKR ${fareBand.maxFare} for this ride (calculated fare PKR ${fareBand.suggestedFare}).`,
                suggestedFare: fareBand.suggestedFare,
                minFare: fareBand.minFare,
                maxFare: fareBand.maxFare,
            });
        }

        // Suggested fare is calculated by the backend.
        // Passenger's proposed fare remains negotiable.
        const ride = await Ride.create({
            passengerId: req.user._id,
            pickup: {
                type: "Point",
                coordinates: [pickup.longitude, pickup.latitude],
            },
            destination: {
                type: "Point",
                coordinates: tripType === "ROUND_TRIP"
                    ? [pickup.longitude, pickup.latitude]
                    : [destination.longitude, destination.latitude],
            },
            stops: [
                ...stops.map((stop) => ({
                    type: "Point",
                    coordinates: [stop.longitude, stop.latitude],
                    name: (stop.name || "").trim(),
                })),
                ...(tripType === "ROUND_TRIP"
                    ? [{
                        type: "Point",
                        coordinates: [destination.longitude, destination.latitude],
                        name: "Outbound destination",
                    }]
                    : []),
            ],
            requestedPrice,
            vehicleType,
            tripType,
            passengerCount,
            notes,
            distance: route.distanceKm,
            estimatedDuration: route.durationMinutes,
        });

        // Admin ride alert (Update 2, 5 Dec 2026): the ride is now
        // live — alert the admin (dashboard popup + email + WhatsApp
        // when configured) with the drivers around the pickup area.
        // Fire-and-forget: the service records the alert and never
        // throws, so it cannot affect this response.
        const { notifyAdminsOfNewRide } = require("../services/adminRideAlertService");
        void notifyAdminsOfNewRide(ride);

        // Announce the ride to every suitable driver, online or not
        // (services/rideDispatchService.js). Fire-and-forget: it never
        // throws and must not delay this response.
        void startDispatch(ride._id, { tellPassenger: true });

        publishEvent(
            "ride:created",
            `passenger:${req.user._id.toString()}`,
            {
                rideId: ride._id.toString(),
                status: ride.status,
                requestedPrice: ride.requestedPrice,
                tripType: ride.tripType,
                distance: ride.distance,
                estimatedDuration: ride.estimatedDuration,
            }
        );

        return res.status(201).json({
            success: true,
            message: "Ride requested successfully",
            ride,
            suggestedFare: fareBand.suggestedFare,
            fareMin: fareBand.minFare,
            fareMax: fareBand.maxFare,
            fareWithinBand,
        });
    } catch (error) {
        console.error("Create ride error:", error.message);

        // Missing VehiclePricing for the requested vehicle type is an
        // admin-fixable configuration gap (fareService throws
        // "Vehicle pricing unavailable"), not a server fault — surface
        // it as a clear, non-500 error naming the problem instead of
        // the generic failure below. The real cause is logged above.
        if (error.message === "Vehicle pricing unavailable") {
            return res.status(422).json({
                success: false,
                message: "Pricing is not available for this vehicle type yet. Please choose another vehicle type or try again later.",
            });
        }

        return res.status(500).json({
            success: false,
            message: "Failed to create ride",
        });
    }
};

// PATCH /rides/:rideId/fare - raise the offered fare on a ride that is
// still looking for a driver, instead of cancelling and booking again.
// Raising restarts the announcement so drivers hear about the new fare.
const MIN_FARE_RAISE_INTERVAL_MS = 20 * 1000;

const raiseFare = async (req, res) => {
    try {
        const { rideId } = req.params;
        const { requestedPrice } = req.body || {};

        if (
            !mongoose.isValidObjectId(rideId) ||
            !Number.isSafeInteger(requestedPrice) ||
            requestedPrice <= 0
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid ride or fare",
            });
        }

        const ride = await Ride.findOne({
            _id: rideId,
            passengerId: req.user._id,
            status: { $in: ["REQUESTED", "SEARCHING", "BIDDING"] },
            driverId: null,
        });

        if (!ride) {
            return res.status(409).json({
                success: false,
                message: "This ride is no longer looking for a driver",
            });
        }

        if (requestedPrice <= ride.requestedPrice) {
            return res.status(400).json({
                success: false,
                message: `New fare must be more than PKR ${ride.requestedPrice}`,
            });
        }

        const fareBand = await fareBandFor(ride.vehicleType, ride.distance);
        if (requestedPrice > fareBand.maxFare) {
            return res.status(400).json({
                success: false,
                code: "FARE_OUT_OF_BAND",
                message: `The most you can offer for this ride is PKR ${fareBand.maxFare}.`,
                maxFare: fareBand.maxFare,
            });
        }

        const now = new Date();
        const updated = await Ride.findOneAndUpdate(
            {
                _id: ride._id,
                requestedPrice: ride.requestedPrice,
                status: { $in: ["REQUESTED", "SEARCHING", "BIDDING"] },
                driverId: null,
                $or: [
                    { fareRaisedAt: null },
                    {
                        fareRaisedAt: {
                            $lte: new Date(now.getTime() - MIN_FARE_RAISE_INTERVAL_MS),
                        },
                    },
                ],
            },
            {
                $set: {
                    requestedPrice,
                    fareRaisedAt: now,
                    searchStartedAt: now,
                    dispatchCount: 0,
                },
            },
            { returnDocument: "after" }
        );

        if (!updated) {
            return res.status(429).json({
                success: false,
                message: "Please wait a few seconds before raising the fare again.",
            });
        }

        void startDispatch(updated._id);

        return res.json({ success: true, ride: updated });
    } catch (error) {
        console.error("Raise fare error:", error.message);
        return res.status(500).json({
            success: false,
            message: "Failed to raise the fare",
        });
    }
};

const getActiveRide = async (req, res) => {
    try {
        const ride = await Ride.findOne({
            passengerId: req.user._id,
            status: {
                $in: [
                    "REQUESTED", "SEARCHING", "BIDDING",
                    "DRIVER_SELECTED", "DRIVER_EN_ROUTE",
                    "DRIVER_ARRIVED", "TRIP_STARTED", "REASSIGNING",
                ],
            },
        }).sort({ createdAt: -1 });

        return res.json({ success: true, ride });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: "Failed to load active ride",
        });
    }
};

module.exports = { createRide, getActiveRide, raiseFare };
