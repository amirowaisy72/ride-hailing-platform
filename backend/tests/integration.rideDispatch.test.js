// Ride dispatch, ghost drivers, reminders, GPS token, session retry,
// fare raise, launch focus and the photo-block shim.
//
// Runs in-process against a REAL MongoDB replica set with the push
// service stubbed, so nothing is ever sent to a phone.
//
// Run:  TEST_MONGODB_URI="mongodb://127.0.0.1:27017/?replicaSet=rs0" \
//       node tests/integration.rideDispatch.test.js

const assert = require("node:assert");
const mongoose = require("mongoose");

process.env.JWT_SECRET = "dispatch-test-secret";
const RS_BASE =
    process.env.TEST_MONGODB_URI || "mongodb://127.0.0.1:27017/?replicaSet=rs0";
const [host, query] = RS_BASE.split("?");
const TEST_URI = `${host.replace(/\/?$/, "")}/safar_dispatch_test?${query || "replicaSet=rs0"}`;

const pushService = require("../src/services/pushService");
let pushes = [];
pushService.sendPushToUser = async (userId, title, body, data) => {
    pushes.push({ userId: String(userId), title, body, data });
    return { successCount: 1, failureCount: 0 };
};

const User = require("../src/models/User");
const Driver = require("../src/models/Driver");
const DriverDocument = require("../src/models/DriverDocument");
const DriverDispatchPush = require("../src/models/DriverDispatchPush");
const DriverMissedRide = require("../src/models/DriverMissedRide");
const RefreshToken = require("../src/models/RefreshToken");
const Ride = require("../src/models/Ride");
const RideOffer = require("../src/models/RideOffer");
const ServiceArea = require("../src/models/ServiceArea");
const Vehicle = require("../src/models/Vehicle");
const VehiclePricing = require("../src/models/VehiclePricing");
const dispatch = require("../src/services/rideDispatchService");
const { switchOffGhostDrivers } = require("../src/services/ghostDriverService");
const { sendOnboardingReminders } = require("../src/services/onboardingReminderService");
const { expireStaleRides } = require("../src/services/rideExpiryService");
const { isPickupSupported } = require("../src/services/serviceAreaService");
const tokens = require("../src/services/tokenService");
const { protect, protectDriverLocation } = require("../src/middleware/authMiddleware");
const { refresh, logout } = require("../src/controllers/tokenController");
const { raiseFare } = require("../src/controllers/rideController");
const { getMyDocuments } = require("../src/controllers/driverDocumentController");

const { getMyDriverStatus } = require("../src/controllers/driverController");
const {
    getToday,
    getDriverCalls,
    recordDriverCall,
} = require("../src/controllers/adminTodayController");

const LAT = 28.6469;
const LNG = 70.6579;
const MIN = 60 * 1000;
// 14:00 and 01:00 in Pakistan.
const NOON = new Date("2026-12-19T09:00:00Z");
const NIGHT = new Date("2026-12-19T20:00:00Z");

const results = [];
async function check(name, fn) {
    try {
        await fn();
        results.push(true);
        console.log(`  PASS  ${name}`);
    } catch (error) {
        results.push(false);
        console.log(`  FAIL  ${name}\n        ${error.message}`);
    }
}

function call(handler, req) {
    return new Promise((resolve, reject) => {
        const res = {
            statusCode: 200,
            status(code) { this.statusCode = code; return this; },
            json(body) { resolve({ status: this.statusCode, body }); },
        };
        Promise.resolve(
            handler({ headers: {}, params: {}, body: {}, ...req }, res, () =>
                resolve({ status: "next" })
            )
        ).catch(reject);
    });
}

let n = 0;
const mkUser = (extra = {}) => {
    n += 1;
    return User.create({
        firstName: "T", lastName: `U${n}`, email: `u${n}@dispatch.test`,
        passwordHash: "x", role: "PASSENGER", activeMode: "PASSENGER",
        emailVerified: true, status: "ACTIVE", ...extra,
    });
};

async function mkDriver({ type = "BIKE", km = 1, ...fields } = {}) {
    const user = await mkUser({ role: "DRIVER", activeMode: "DRIVER" });
    const driver = await Driver.create({
        userId: user._id,
        verificationStatus: "APPROVED",
        isOnline: false,
        isAvailable: false,
        currentLocation: { type: "Point", coordinates: [LNG, LAT + km / 111] },
        lastLocationUpdate: new Date(NOON.getTime() - 20 * 24 * 60 * MIN),
        ...fields,
    });
    const vehicle = await Vehicle.create({
        driverId: driver._id, vehicleType: type,
        registrationNumber: `TST-${1000 + n}`, make: "A", model: "B",
        color: "Red", verificationStatus: "APPROVED", isActive: true,
    });
    await Driver.updateOne({ _id: driver._id }, { currentVehicleId: vehicle._id });
    return { user, driver: await Driver.findById(driver._id) };
}

const mkRide = (passengerId, extra = {}) =>
    Ride.create({
        passengerId,
        pickup: { type: "Point", coordinates: [LNG, LAT] },
        destination: { type: "Point", coordinates: [LNG + 0.01, LAT + 0.02] },
        requestedPrice: 150, vehicleType: "BIKE", distance: 3,
        estimatedDuration: 8, searchStartedAt: NOON, ...extra,
    });

const pushedTo = (entity) =>
    pushes.filter((push) => push.userId === String(entity.user?._id || entity._id));

async function reset() {
    pushes = [];
    await Promise.all(
        [User, Driver, DriverDocument, DriverDispatchPush, DriverMissedRide,
            RefreshToken, Ride, RideOffer, ServiceArea, Vehicle, VehiclePricing]
            .map((model) => model.deleteMany({}))
    );
}

(async () => {
    // Every check starts from empty collections (reset), so the database
    // is not dropped here: that would race the index builds.
    await mongoose.connect(TEST_URI);
    await Promise.all(Object.values(mongoose.models).map((model) => model.init()));

    console.log("\n== Dispatch ==");

    await check("offline drivers with a matching vehicle get a push; others do not", async () => {
        await reset();
        const passenger = await mkUser();
        const offline = await mkDriver();
        const live = await mkDriver({ isOnline: true, isAvailable: true, lastLocationUpdate: NOON });
        const ghost = await mkDriver({ isOnline: true, isAvailable: true });
        const car = await mkDriver({ type: "CAR_AC" });
        const far = await mkDriver({ km: 40 });
        const pending = await mkDriver({ verificationStatus: "PENDING" });
        const off = await mkDriver({ services: { RIDE: { enabled: false } } });
        const ride = await mkRide(passenger._id);

        const result = await dispatch.startDispatch(ride._id, { now: NOON, tellPassenger: true });
        assert.deepStrictEqual(result, { live: 1, standby: 2, pushed: 3 });
        for (const d of [offline, live, ghost]) assert.strictEqual(pushedTo(d).length, 1);
        for (const d of [car, far, pending, off]) assert.strictEqual(pushedTo(d).length, 0);
        assert.match(pushedTo(passenger)[0].body, /^3 qareebi drivers/);
    });

    await check("AC car is told about a non-AC request, never the reverse", async () => {
        await reset();
        const passenger = await mkUser();
        const ac = await mkDriver({ type: "CAR_AC" });
        const nonAc = await mkDriver({ type: "CAR_NON_AC" });
        await dispatch.startDispatch((await mkRide(passenger._id, { vehicleType: "CAR_NON_AC" }))._id, { now: NOON });
        assert.strictEqual(pushedTo(ac).length, 1);
        assert.strictEqual(pushedTo(nonAc).length, 1);
        pushes = [];
        await dispatch.startDispatch((await mkRide(passenger._id, { vehicleType: "CAR_AC" }))._id, { now: NOON });
        assert.strictEqual(pushedTo(ac).length, 1);
        assert.strictEqual(pushedTo(nonAc).length, 0);
    });

    await check("a driver on a trip, one who missed it, and the passenger's own driver account are skipped", async () => {
        await reset();
        const passenger = await mkUser();
        const busy = await mkDriver();
        const missed = await mkDriver();
        const self = await mkDriver();
        await mkRide(passenger._id, { driverId: busy.driver._id, status: "TRIP_STARTED" });
        const ride = await mkRide(self.user._id);
        await DriverMissedRide.create({ driverId: missed.driver._id, rideId: ride._id });
        const result = await dispatch.startDispatch(ride._id, { now: NOON, tellPassenger: true });
        assert.strictEqual(result.pushed, 0);
        assert.strictEqual(pushes.length, 0, "passenger must not be told drivers were informed");
    });

    await check("announced again at 3 and 8 minutes, then never", async () => {
        await reset();
        const passenger = await mkUser();
        const driver = await mkDriver();
        const ride = await mkRide(passenger._id);
        await dispatch.startDispatch(ride._id, { now: NOON });
        const at = (m) => dispatch.redispatchWaitingRides(new Date(NOON.getTime() + m * MIN));
        assert.strictEqual(await at(2), 0);
        assert.strictEqual(await at(3), 1);
        assert.strictEqual(await at(4), 0);
        assert.strictEqual(await at(8), 1);
        assert.strictEqual(await at(20), 0);
        assert.strictEqual(pushedTo(driver).length, 3);
    });

    await check("no repeat while the passenger has a live offer, or after cancelling", async () => {
        await reset();
        const passenger = await mkUser();
        const driver = await mkDriver();
        const ride = await mkRide(passenger._id);
        await dispatch.startDispatch(ride._id, { now: NOON });
        const later = new Date(NOON.getTime() + 3 * MIN);
        const offer = await RideOffer.create({
            rideId: ride._id, driverId: driver.driver._id, price: 150,
            status: "PENDING", expiresAt: new Date(later.getTime() + 5 * MIN),
        });
        assert.strictEqual(await dispatch.redispatchWaitingRides(later), 0);
        await RideOffer.deleteOne({ _id: offer._id });
        await Ride.updateOne({ _id: ride._id }, { status: "CANCELLED" });
        assert.strictEqual(await dispatch.redispatchWaitingRides(later), 0);
    });

    await check("two overlapping starts announce only once", async () => {
        await reset();
        const passenger = await mkUser();
        const driver = await mkDriver();
        const ride = await mkRide(passenger._id);
        await Promise.all([1, 2, 3].map(() => dispatch.startDispatch(ride._id, { now: NOON })));
        assert.strictEqual(pushedTo(driver).length, 1);
    });

    await check("offline driver: at most 6 pushes a day", async () => {
        await reset();
        const driver = await mkDriver();
        for (let i = 0; i < 8; i++) {
            const passenger = await mkUser();
            await dispatch.startDispatch((await mkRide(passenger._id))._id, { now: NOON });
        }
        assert.strictEqual(pushedTo(driver).length, dispatch.STANDBY_DAILY_CAP);
    });

    await check("at night only drivers who left themselves online are pushed", async () => {
        await reset();
        const passenger = await mkUser();
        const offline = await mkDriver();
        const online = await mkDriver({ isOnline: true, isAvailable: true });
        await dispatch.startDispatch((await mkRide(passenger._id))._id, { now: NIGHT });
        assert.strictEqual(pushedTo(offline).length, 0);
        assert.strictEqual(pushedTo(online).length, 1);
    });

    console.log("\n== Expiry, ghosts, reminders ==");

    await check("a ride stays open 30 minutes, counted from the latest search", async () => {
        await reset();
        const passenger = await mkUser();
        const ago = (m) => new Date(Date.now() - m * MIN);
        const young = await mkRide(passenger._id, { searchStartedAt: ago(20) });
        const old = await mkRide(passenger._id, { searchStartedAt: ago(31) });
        const legacy = await mkRide(passenger._id, { searchStartedAt: null });
        await Ride.collection.updateOne({ _id: legacy._id }, { $set: { createdAt: ago(40) } });
        const released = await mkRide(passenger._id, { searchStartedAt: ago(1) });
        await Ride.collection.updateOne({ _id: released._id }, { $set: { createdAt: ago(90) } });
        await expireStaleRides();
        const status = async (r) => (await Ride.findById(r._id)).status;
        assert.strictEqual(await status(young), "REQUESTED");
        assert.strictEqual(await status(old), "EXPIRED");
        assert.strictEqual(await status(legacy), "EXPIRED");
        assert.strictEqual(await status(released), "REQUESTED");
    });

    await check("online with no GPS for 2 hours goes offline; fresh or on a trip does not", async () => {
        await reset();
        const passenger = await mkUser();
        const on = { isOnline: true, isAvailable: true };
        const ghost = await mkDriver(on);
        const fresh = await mkDriver({ ...on, lastLocationUpdate: new Date(NOON.getTime() - 60 * MIN) });
        const trip = await mkDriver(on);
        await mkRide(passenger._id, { driverId: trip.driver._id, status: "TRIP_STARTED" });
        assert.strictEqual(await switchOffGhostDrivers(NOON), 1);
        const online = async (d) => (await Driver.findById(d.driver._id)).isOnline;
        assert.strictEqual(await online(ghost), false);
        assert.strictEqual(await online(fresh), true);
        assert.strictEqual(await online(trip), true);
        assert.strictEqual(pushedTo(ghost).length, 1);
    });

    await check("reminders: day 1, 3, 7 once each; never old drivers; never at night", async () => {
        await reset();
        const day = 24 * 60 * MIN;
        const mk = async (ageDays) => {
            const user = await mkUser();
            const driver = await Driver.create({ userId: user._id });
            await Driver.collection.updateOne(
                { _id: driver._id },
                { $set: { createdAt: new Date(NOON.getTime() - ageDays * day) } }
            );
            return { user, driver };
        };
        const fresh = await mk(0.5);
        const oneDay = await mk(1.2);
        const old = await mk(45);
        await DriverDocument.create({
            driverId: oneDay.driver._id, documentType: "CNIC_FRONT",
            imageUrl: "x", cloudinaryPublicId: "x",
        });
        assert.strictEqual(await sendOnboardingReminders(NIGHT), 0);
        assert.strictEqual(await sendOnboardingReminders(NOON), 1);
        assert.strictEqual(await sendOnboardingReminders(NOON), 0);
        assert.match(pushedTo(oneDay)[0].body, /^CNIC \(peeche\) aur 2 aur document/);
        assert.strictEqual(await sendOnboardingReminders(new Date(NOON.getTime() + 2 * day)), 2);
        assert.strictEqual(pushedTo(fresh).length, 1);
        assert.strictEqual(pushedTo(old).length, 0);
    });

    console.log("\n== Tokens ==");

    await check("the GPS token works on the location route only", async () => {
        await reset();
        const user = await mkUser();
        const header = (token) => ({ headers: { authorization: `Bearer ${token}` } });
        const gps = tokens.generateDriverLocationToken(user);
        const access = tokens.generateAccessToken(user);
        assert.strictEqual((await call(protectDriverLocation, header(gps))).status, "next");
        assert.strictEqual((await call(protect, header(gps))).status, 401);
        assert.strictEqual((await call(protect, header(access))).status, "next");
        assert.strictEqual((await call(protectDriverLocation, header(access))).status, "next");
    });

    async function session() {
        const user = await mkUser();
        const token = tokens.generateRefreshToken();
        await RefreshToken.create({
            userId: user._id, tokenHash: tokens.hashRefreshToken(token),
            familyId: `f${n}`, expiresAt: new Date(Date.now() + 24 * 60 * MIN),
        });
        return token;
    }
    const doRefresh = (refreshToken) => call(refresh, { body: { refreshToken } });

    await check("a lost refresh response no longer signs the user out", async () => {
        await reset();
        const first = await session();
        assert.strictEqual((await doRefresh(first)).status, 200);
        const retry = await doRefresh(first);
        assert.strictEqual(retry.status, 200);
        assert.strictEqual((await doRefresh(retry.body.refreshToken)).status, 200);
    });

    await check("an old token reused after the window still kills the session", async () => {
        await reset();
        const first = await session();
        const next = await doRefresh(first);
        await RefreshToken.updateOne(
            { tokenHash: tokens.hashRefreshToken(first) },
            { $set: { rotatedAt: new Date(Date.now() - 5 * MIN) } }
        );
        assert.strictEqual((await doRefresh(first)).status, 401);
        assert.strictEqual((await doRefresh(next.body.refreshToken)).status, 401);
    });

    await check("after logout no earlier token can be used", async () => {
        await reset();
        const first = await session();
        const next = await doRefresh(first);
        await call(logout, { body: { refreshToken: next.body.refreshToken } });
        assert.strictEqual((await doRefresh(first)).status, 401);
        assert.strictEqual((await doRefresh(next.body.refreshToken)).status, 401);
    });

    console.log("\n== Fare raise, launch focus, photo block ==");

    await check("raising the fare: higher only, inside the band, own ride, not too fast", async () => {
        await reset();
        await VehiclePricing.create({ vehicleType: "BIKE", baseFare: 50, perKmRate: 25, minimumFare: 80, isActive: true });
        const passenger = await mkUser();
        const ride = await mkRide(passenger._id, { requestedPrice: 125, dispatchCount: 3 });
        const raise = (requestedPrice, user = passenger) =>
            call(raiseFare, { user, params: { rideId: String(ride._id) }, body: { requestedPrice } });
        assert.strictEqual((await raise(120)).status, 400);
        assert.strictEqual((await raise(500)).body.maxFare, 188);
        assert.strictEqual((await raise(150, await mkUser())).status, 409);
        assert.strictEqual((await raise(150)).body.ride.requestedPrice, 150);
        assert.strictEqual((await raise(160)).status, 429);
    });

    await check("with focus on, rides start only in focus cities; without it nothing changes", async () => {
        await reset();
        const box = (lng, lat, r) => [[[lng - r, lat - r], [lng + r, lat - r], [lng + r, lat + r], [lng - r, lat + r], [lng - r, lat - r]]];
        const area = (name, city, coordinates, focus) =>
            ServiceArea.create({ name, city, active: true, focus, polygon: { type: "Polygon", coordinates } });
        await area("Pakistan", "Pakistan", box(70, 30, 6), false);
        const khanpur = await area("Khanpur", "Khanpur", box(LNG, LAT, 0.2), false);
        assert.strictEqual((await isPickupSupported(31.5, 74.3)).supported, true);
        khanpur.focus = true;
        await khanpur.save();
        const lahore = await isPickupSupported(31.5, 74.3);
        assert.strictEqual(lahore.supported, false);
        assert.deepStrictEqual(lahore.focusCities, ["Khanpur"]);
        assert.strictEqual((await isPickupSupported(LAT, LNG)).supported, true);
    });

    await check("approved driver on 1.0.9 is let past missing photos; nothing stored, others see the truth", async () => {
        await reset();
        const { user, driver } = await mkDriver();
        await DriverDocument.create({
            driverId: driver._id, documentType: "VEHICLE_PHOTO", imageUrl: "x",
            cloudinaryPublicId: "x", verificationStatus: "REJECTED",
        });
        const docs = async (code) =>
            (await call(getMyDocuments, { user, headers: code ? { "x-app-version-code": code } : {} })).body.documents;
        const shown = await docs("11");
        assert.deepStrictEqual(shown.map((d) => [d.documentType, d.verificationStatus]).sort(),
            [["PROFILE_PHOTO", "PENDING"], ["VEHICLE_PHOTO", "PENDING"]]);
        assert.strictEqual((await docs())[0].verificationStatus, "REJECTED");
        assert.strictEqual((await docs("13")).length, 1);
        assert.strictEqual(await DriverDocument.countDocuments(), 1);
        await Driver.updateOne({ _id: driver._id }, { verificationStatus: "PENDING" });
        assert.strictEqual((await docs("11")).length, 1);
    });

    console.log("\n== Vehicle selection, admin Today, driver calls ==");

    await check("approved driver with no selected vehicle gets theirs; others untouched", async () => {
        await reset();
        const { user, driver } = await mkDriver();
        const vehicleId = driver.currentVehicleId;
        await Driver.updateOne({ _id: driver._id }, { currentVehicleId: null });
        const first = await call(getMyDriverStatus, { user });
        assert.strictEqual(String(first.body.driver.currentVehicleId), String(vehicleId));
        assert.strictEqual(String((await Driver.findById(driver._id)).currentVehicleId), String(vehicleId));
        assert.strictEqual(first.body.locationToken, undefined, "no GPS token while offline");
        await Vehicle.updateOne({ _id: vehicleId }, { verificationStatus: "PENDING" });
        await Driver.updateOne({ _id: driver._id }, { currentVehicleId: null });
        assert.strictEqual((await call(getMyDriverStatus, { user })).body.driver.currentVehicleId, null);
        await Driver.updateOne({ _id: driver._id }, { isOnline: true });
        assert.ok((await call(getMyDriverStatus, { user })).body.locationToken);
    });

    await check("Today: waiting ride lists suitable drivers, ready first, with city counts", async () => {
        await reset();
        const passenger = await mkUser({ phone: "03001234567" });
        const near = await mkDriver({ km: 1 });
        const ready = await mkDriver({ km: 5, isOnline: true, isAvailable: true, lastLocationUpdate: new Date() });
        await mkDriver({ type: "CAR_AC" });
        await mkRide(passenger._id, { searchStartedAt: new Date() });
        const { status, body } = await call(getToday, {});
        assert.strictEqual(status, 200);
        assert.strictEqual(body.today.requests, 1);
        assert.deepStrictEqual(body.waitingRides[0].drivers.map((d) => d.id), [String(ready.driver._id), String(near.driver._id)]);
        assert.deepStrictEqual(body.cities.map((c) => [c.key, c.approved, c.ready, c.waiting]), [["khanpur", 3, 1, 1], ["islamabad", 0, 0, 0]]);
    });

    await check("driver calls: grouped by what is missing, and a call is remembered", async () => {
        await reset();
        const offline = await mkDriver();
        await mkDriver({ isOnline: true, isAvailable: true, lastLocationUpdate: new Date() });
        const newUser = await mkUser();
        const incomplete = await Driver.create({ userId: newUser._id });
        const complete = await mkDriver({ verificationStatus: "UNDER_REVIEW" });
        for (const documentType of ["CNIC_FRONT", "CNIC_BACK", "DRIVING_LICENSE", "VEHICLE_REGISTRATION"]) {
            await DriverDocument.create({ driverId: complete.driver._id, documentType, imageUrl: "x", cloudinaryPublicId: "x" });
        }
        const groups = async () => new Map((await call(getDriverCalls, {})).body.drivers.map((d) => [d.id, d]));
        const list = await groups();
        assert.strictEqual(list.size, 3, "an online driver is not on the list");
        assert.strictEqual(list.get(String(offline.driver._id)).group, "OFFLINE");
        assert.strictEqual(list.get(String(complete.driver._id)).group, "REVIEW");
        const row = list.get(String(incomplete._id));
        assert.deepStrictEqual([row.group, row.missingDocuments.length, row.needsVehicle], ["INCOMPLETE", 4, true]);
        const save = (outcome) => call(recordDriverCall, { params: { driverId: String(incomplete._id) }, body: { outcome } });
        assert.strictEqual((await save("NONSENSE")).status, 400);
        assert.strictEqual((await save("NO_ANSWER")).status, 200);
        assert.strictEqual((await groups()).get(String(incomplete._id)).lastCall.outcome, "NO_ANSWER");
    });

    await mongoose.connection.db.dropDatabase();
    await mongoose.disconnect();
    const passed = results.filter(Boolean).length;
    console.log(`\n${passed}/${results.length} checks passed`);
    process.exit(passed === results.length ? 0 : 1);
})().catch((error) => {
    console.error("Suite aborted:", error);
    process.exit(1);
});
