const ServiceArea = require("../models/ServiceArea");

const isLocationSupported = async (latitude, longitude, extraFilter = {}) => {
  const lat = Number(latitude);
  const lng = Number(longitude);

  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    lat < -90 || lat > 90 ||
    lng < -180 || lng > 180
  ) {
    throw new Error("Invalid coordinates");
  }

  const area = await ServiceArea.findOne({
    active: true,
    ...extraFilter,
    polygon: {
      $geoIntersects: {
        $geometry: {
          type: "Point",
          coordinates: [lng, lat],
        },
      },
    },
  }).select("_id name city");

  return {
    supported: Boolean(area),
    serviceArea: area || null,
  };
};

// Where a ride may start. With no focus area set this is the same
// question as isLocationSupported.
const isPickupSupported = async (latitude, longitude) => {
  const focusCities = await ServiceArea.distinct("city", {
    active: true,
    focus: true,
  });

  if (!focusCities.length) {
    return isLocationSupported(latitude, longitude);
  }

  const result = await isLocationSupported(latitude, longitude, {
    focus: true,
  });
  return { ...result, focusCities };
};

module.exports = { isLocationSupported, isPickupSupported };
