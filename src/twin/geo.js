// Local projection for the Al Mirfa twin.
// Equirectangular around a fixed origin: fine for a 6 km x 4 km tile.
// Scene axes: +x = east (metres), +z = south (metres), +y = up (scene units).

export const ORIGIN = { lon: 53.452, lat: 24.097 };
const R = 6371008.8;
const RAD = Math.PI / 180;
const M_PER_DEG_LAT = R * RAD;
const M_PER_DEG_LON = R * RAD * Math.cos(ORIGIN.lat * RAD);

/** Tile extent in local metres (east, north). */
export const TILE = { west: -3000, east: 3000, south: -2200, north: 1800 };
export const TILE_W = TILE.east - TILE.west;
export const TILE_D = TILE.north - TILE.south;

/** Vertical exaggeration applied to modelled heights so relief reads at tile scale. */
export const VEX = 10;

/** [lon, lat] -> { e, n } metres east / north of the origin. */
export function toLocal([lon, lat]) {
  return { e: (lon - ORIGIN.lon) * M_PER_DEG_LON, n: (lat - ORIGIN.lat) * M_PER_DEG_LAT };
}

/** { e, n } metres -> [lon, lat]. */
export function toLonLat(e, n) {
  return [ORIGIN.lon + e / M_PER_DEG_LON, ORIGIN.lat + n / M_PER_DEG_LAT];
}

/** [lon, lat] -> scene x / z (z points south). */
export function toScene(lonLat) {
  const { e, n } = toLocal(lonLat);
  return { x: e, z: -n };
}

export function insideTile(e, n) {
  return e >= TILE.west && e <= TILE.east && n >= TILE.south && n <= TILE.north;
}
