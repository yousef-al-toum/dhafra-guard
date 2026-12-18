// Simulated drone camera for the flight console: satellite imagery of the ground under the
// aircraft, drawn top down with heading up and framed by altitude and zoom. The figure tilts
// it in 3D by the gimbal pitch, so it reads like the camera looking ahead of the aircraft.
// Same imagery service as the 3D view (credited on the page).

const TILE = 256;
const URL = (z, x, y) => `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`;
const MAX_Z = 18; // deepest level with real imagery at Al Mirfa; 19 and 20 return a placeholder tile
const MIN_Z = 15;
const M_PER_DEG = 111320;

const tileXY = (lon, lat, z) => {
  const n = 2 ** z;
  const s = Math.sin((lat * Math.PI) / 180);
  return [((lon + 180) / 360) * n, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n];
};
const mPerTilePx = (lat, z) => (156543.03392 * Math.cos((lat * Math.PI) / 180)) / 2 ** z;

/**
 * @param {HTMLCanvasElement} canvas square canvas the ground is painted into
 * @param {[number, number]} home [lon, lat] of the launch point; sim e/n are metres from it
 */
export function createSatCam(canvas, home) {
  const g = canvas.getContext('2d');
  const cache = new Map(); // key -> { img, ok, bad }
  let maxZ = MAX_Z;

  function tile(z, x, y) {
    const key = `${z}/${x}/${y}`;
    let t = cache.get(key);
    if (!t) {
      t = { img: new Image(), ok: false, bad: false };
      t.img.crossOrigin = 'anonymous';
      t.img.decoding = 'async';
      t.img.onload = () => { t.ok = true; };
      t.img.onerror = () => { t.bad = true; if (z === maxZ && maxZ > MIN_Z + 1) maxZ = z - 1; };
      t.img.src = URL(z, x, y);
      cache.set(key, t);
      if (cache.size > 600) cache.delete(cache.keys().next().value);
    }
    return t;
  }

  /**
   * Paint the ground for the aircraft state. Returns the share of the frame covered by loaded
   * imagery (0..1), so the caller can keep its fallback until the tiles arrive.
   */
  function draw({ e = 0, n = 0, alt = 0, yaw = 0, zoom = 1 }) {
    const W = canvas.width, H = canvas.height;
    const lat = home[1] + n / M_PER_DEG;
    const lon = home[0] + e / (M_PER_DEG * Math.cos((home[1] * Math.PI) / 180));
    // Ground width across the frame: about 2.2 x height for the wide lens, narrower when zoomed.
    // Floored so a low hover never stretches 0.55 m imagery past what it can show.
    const groundM = Math.min(2400, Math.max(90 / Math.sqrt(Math.max(1, zoom)), (Math.max(alt, 4) * 2.2) / Math.max(1, zoom)));
    const needMpp = groundM / W;
    let z = Math.ceil(Math.log2((156543.03392 * Math.cos((lat * Math.PI) / 180)) / needMpp));
    z = Math.max(MIN_Z, Math.min(maxZ, z));
    const tpx = mPerTilePx(lat, z);
    const k = (W / groundM) * tpx; // canvas px per tile px
    const [fx, fy] = tileXY(lon, lat, z);
    const px = fx * TILE, py = fy * TILE;

    g.save();
    g.imageSmoothingQuality = 'high';
    g.fillStyle = '#5d6b63';
    g.fillRect(0, 0, W, H);
    // The aircraft sits low in the frame so most of the picture is ground ahead of it.
    g.translate(W / 2, H * 0.72);
    g.rotate((-yaw * Math.PI) / 180);
    g.scale(k, k);
    const reach = (Math.hypot(W, H) / k) * 0.75; // tile px from the aircraft to the far corner
    const x0 = Math.floor((px - reach) / TILE), x1 = Math.floor((px + reach) / TILE);
    const y0 = Math.floor((py - reach) / TILE), y1 = Math.floor((py + reach) / TILE);
    let have = 0, want = 0;
    for (let tx = x0; tx <= x1; tx++) {
      for (let ty = y0; ty <= y1; ty++) {
        want++;
        const t = tile(z, tx, ty);
        if (t.ok) { g.drawImage(t.img, tx * TILE - px, ty * TILE - py, TILE + 0.5, TILE + 0.5); have++; continue; }
        // Until the sharp tile arrives (or if it does not exist), stretch its parent.
        const p = cache.get(`${z - 1}/${tx >> 1}/${ty >> 1}`) ?? (t.bad ? tile(z - 1, tx >> 1, ty >> 1) : null);
        if (p?.ok) {
          g.drawImage(p.img, (tx & 1) * 128, (ty & 1) * 128, 128, 128, tx * TILE - px, ty * TILE - py, TILE + 0.5, TILE + 0.5);
          have += 0.8;
        }
      }
    }
    // Ask for the parent level too, so a zoom change never shows bare ground.
    if (z > MIN_Z) { const [qx, qy] = tileXY(lon, lat, z - 1); tile(z - 1, Math.floor(qx), Math.floor(qy)); }
    g.restore();
    return want ? have / want : 0;
  }

  return { draw };
}
