/**
 * Utility for calculating ETA and Distance between two geographical points.
 * Uses the Haversine formula to calculate the great-circle distance.
 */

/**
 * Calculates the great-circle distance between two points in kilometers.
 */
const calculateDistance = (lat1, lon1, lat2, lon2) => {
    const R = 6371; // Earth's radius in km
    const dLat = (lat1 - lat2) * (Math.PI / 180);
    const dLon = (lon1 - lon2) * (Math.PI / 180);
    const a =
        Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos(lat1 * (Math.PI / 180)) *
            Math.cos(lat2 * (Math.PI / 180)) *
            Math.sin(dLon / 2) *
            Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
};

/**
 * Calculates remaining distance and ETA based on bus speed.
 * @param {number} busLat - Current Latitude of the bus.
 * @param {number} busLng - Current Longitude of the bus.
 * @param {number} nextStopLat - Latitude of the next stop.
 * @param {number} nextStopLng - Longitude of the next stop.
 * @param {number} averageSpeedKmph - Average speed of the bus in km/h (default: 40).
 * @returns {object} - { distanceKm, etaMins }
 */
const calculateETAAndDistance = (busLat, busLng, nextStopLat, nextStopLng, averageSpeedKmph = 40) => {
    const distanceKm = calculateDistance(busLat, busLng, nextStopLat, nextStopLng);
    const etaMins = Math.round((distanceKm / averageSpeedKmph) * 60);
    const distanceLeftKm = parseFloat(distanceKm.toFixed(2));
    const etaMinutes = etaMins;

    return {
        distanceKm: distanceLeftKm,
        etaMins,
        distanceLeftKm,
        etaMinutes,
    };
};

module.exports = {
    calculateDistance,
    calculateETAAndDistance,
};
