// Local projection for the Al Mirfa twin.
// Equirectangular around a fixed origin: fine for an 8 km x 7 km tile.
// Scene axes: +x = east (metres), +z = south (metres), +y = up (scene units).

export const ORIGIN = { lon: 53.452, lat: 24.097 };
const R = 6371008.8;
const RAD = Math.PI / 180;
const M_PER_DEG_LAT = R * RAD;
const M_PER_DEG_LON = R * RAD * Math.cos(ORIGIN.lat * RAD);

/** Tile extent in local metres (east, north). It covers the real OSM
 *  coastline from the west beaches to the Al Mirfa town waterfront, out to
 *  the tip of the north breakwater. All but the northern strip is inside the
 *  Sentinel-2 mosaic below. */
export const TILE = { west: -3400, east: 4800, south: -2400, north: 4300 };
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

// Sentinel-2 cloudless mosaic of Al Mirfa (EOX, 2016, CC BY 4.0). The JPEG is
// cropped to this lon / lat box in Web Mercator (EPSG:3857).
export const SAT = { url: 'assets/media/open/satellite-al-mirfa-s2cloudless-2016.jpg', bbox: [53.4, 24.06, 53.5, 24.13] };
const mercY = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * RAD) / 2));
const SAT_Y0 = mercY(SAT.bbox[1]);
const SAT_Y1 = mercY(SAT.bbox[3]);

/** Sharper imagery for the same box: Esri World Imagery tiles drawn into one canvas in Web Mercator,
 * so satUV() needs no change. Resolves to null if the tiles cannot load (the Sentinel-2 mosaic stays). */
export async function detailedSatCanvas(z = 16, maxPx = 4096) {
  const k = 2 ** z * 256;
  const px = (lon) => ((lon + 180) / 360) * k;
  const py = (lat) => ((1 - Math.log(Math.tan(Math.PI / 4 + (lat * RAD) / 2)) / Math.PI) / 2) * k;
  const [w0, s0, e0, n0] = SAT.bbox;
  const x0 = px(w0), x1 = px(e0), y0 = py(n0), y1 = py(s0);
  const scale = Math.min(1, maxPx / (x1 - x0), maxPx / (y1 - y0));
  const c = document.createElement('canvas');
  c.width = Math.round((x1 - x0) * scale);
  c.height = Math.round((y1 - y0) * scale);
  const g = c.getContext('2d');
  const jobs = [];
  let ok = 0;
  for (let tx = Math.floor(x0 / 256); tx <= Math.floor(x1 / 256); tx += 1) {
    for (let ty = Math.floor(y0 / 256); ty <= Math.floor(y1 / 256); ty += 1) {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.src = `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${ty}/${tx}`;
      jobs.push(img.decode().then(() => { g.drawImage(img, (tx * 256 - x0) * scale, (ty * 256 - y0) * scale, 256 * scale + 0.5, 256 * scale + 0.5); ok += 1; }, () => {}));
    }
  }
  await Promise.all(jobs);
  return ok > jobs.length * 0.9 ? c : null;
}

/** Local metres -> texture coordinates in the mosaic (u east, v north; outside 0..1 = no imagery). */
export function satUV(e, n) {
  const [lon, lat] = toLonLat(e, n);
  return [(lon - SAT.bbox[0]) / (SAT.bbox[2] - SAT.bbox[0]), (mercY(lat) - SAT_Y0) / (SAT_Y1 - SAT_Y0)];
}
