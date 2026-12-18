// The cities Safar is being launched in. Used by the admin "Today" page
// to count drivers and rides per city. Where rides are ALLOWED to start
// is decided separately, by the focus switch on Service Areas.
const LAUNCH_CITIES = [
    { key: "khanpur", name: "Khanpur", latitude: 28.6469, longitude: 70.6579, radiusKm: 40 },
    { key: "islamabad", name: "Islamabad", latitude: 33.6844, longitude: 73.0479, radiusKm: 35 },
];

function distanceKm(aLat, aLng, bLat, bLng) {
    const r = Math.PI / 180;
    const h =
        Math.sin(((bLat - aLat) * r) / 2) ** 2 +
        Math.cos(aLat * r) *
            Math.cos(bLat * r) *
            Math.sin(((bLng - aLng) * r) / 2) ** 2;
    return 12742 * Math.asin(Math.sqrt(Math.min(1, h)));
}

// GeoJSON coordinates ([lng, lat]) -> city key, or null when elsewhere or
// unknown ([0, 0] is a driver who never sent a location).
function launchCityOf(coordinates) {
    const [longitude, latitude] = coordinates || [];
    if (!Number.isFinite(longitude) || !Number.isFinite(latitude)) return null;
    const city = LAUNCH_CITIES.find(
        (item) =>
            distanceKm(item.latitude, item.longitude, latitude, longitude) <=
            item.radiusKm
    );
    return city ? city.key : null;
}

module.exports = { LAUNCH_CITIES, launchCityOf, distanceKm };
