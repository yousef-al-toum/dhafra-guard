// Small geographic helpers. Coordinates are [longitude, latitude] (GeoJSON order).

const EARTH_RADIUS_M = 6371008.8;
const toRad = (deg) => (deg * Math.PI) / 180;

/** Great-circle distance in metres between two [lon, lat] points. */
export function distanceM(a, b) {
  const [lon1, lat1] = a;
  const [lon2, lat2] = b;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Rough road/track travel estimate in minutes.
 * Assumes a 1.4 detour factor and 30 km/h average on coastal access tracks.
 * It is an ESTIMATE for ranking crews, not a routed travel time.
 */
export function travelEstimateMin(a, b) {
  const km = (distanceM(a, b) * 1.4) / 1000;
  return Math.max(1, Math.round((km / 30) * 60));
}

export function isValidLonLat(c) {
  return (
    Array.isArray(c) &&
    c.length === 2 &&
    Number.isFinite(c[0]) &&
    Number.isFinite(c[1]) &&
    c[0] >= -180 &&
    c[0] <= 180 &&
    c[1] >= -90 &&
    c[1] <= 90
  );
}
