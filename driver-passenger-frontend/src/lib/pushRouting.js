// Where a tapped notification should land. A driver who taps "passenger
// waiting" must arrive at the ride, not at whatever screen was open.
const DRIVER_HOME = ["RIDE_REQUEST", "DRIVER_AUTO_OFFLINE", "DRIVER_SETUP"];
const PASSENGER_HOME = [
    "RIDE_OFFER",
    "RIDE_SEARCHING",
    "RIDE_EXPIRED",
    "RIDE_DRIVER_CANCELLED",
    "MISSED_RIDE_RETRY",
];

export function pushTarget(type) {
    if (type === "DRIVER_SETUP") return "/driver/documents?onboarding=1";
    if (DRIVER_HOME.includes(type)) return "/driver";
    if (PASSENGER_HOME.includes(type)) return "/passenger";
    return null;
}
