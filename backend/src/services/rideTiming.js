// How long an unanswered ride request stays open. One value shared by
// the expiry job, the driver feed and the re-dispatch job, so a ride is
// never expired while drivers can still see it, or the reverse.
//
// 30 minutes: an offline driver who gets the "passenger waiting" push
// needs time to open the app, go online and send an offer.
const RIDE_EXPIRY_MS = 30 * 60 * 1000;

// The search clock starts at creation and restarts when an assigned
// driver cancels (searchStartedAt). Rides created before the field
// existed fall back to createdAt.
const searchStartedSince = (cutoff) => ({
    $or: [
        { searchStartedAt: { $gte: cutoff } },
        { searchStartedAt: null, createdAt: { $gte: cutoff } },
    ],
});

const searchStartedBefore = (cutoff) => ({
    $or: [
        { searchStartedAt: { $ne: null, $lt: cutoff } },
        { searchStartedAt: null, createdAt: { $lt: cutoff } },
    ],
});

const searchStartOf = (ride) => ride.searchStartedAt || ride.createdAt;

module.exports = {
    RIDE_EXPIRY_MS,
    searchStartedSince,
    searchStartedBefore,
    searchStartOf,
};
