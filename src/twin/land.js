// Land and seabed model for the Al Mirfa coastal strip.
//
// The land / sea boundary follows the real OpenStreetMap coastline once it is
// loaded (setCoast). Heights are still modelled values in metres relative to a
// nominal mid-tide datum; they are NOT measured elevations or bathymetry.
// Without the coastline (offline, or the file failed) the older hand-shaped
// schematic shoreline is used.
//
// Inputs are local metres: e (east of origin), n (north of origin).

import { fbm, ridged } from './noise.js';
import { ringDistance } from './coast.js';

let coast = null; // { signedDistance(e, n), wetlands: [ring] }

/** Use the real coastline (from coast.js) for the land / sea boundary. */
export function setCoast(c) {
  coast = c;
}
export const hasCoast = () => !!coast;

const SEED = 2026;

// Hand-placed mid-tide shoreline (north offset per east position).
// Points beyond the 6 km tile only shape the low-detail surroundings.
const SHORE = [
  [-70000, 900], [-30000, 300], [-14000, -250], [-7500, 250], [-4800, 120],
  [-3400, 50], [-2600, 85], [-2000, 140], [-1500, 330], [-1000, 520], [-500, 500],
  [0, 330], [500, 120], [1000, -120], [1600, -230], [2200, -260], [2700, -200], [3400, -150],
  [4800, -300], [7500, 150], [12000, -350], [22000, 250], [40000, -200], [70000, 400],
];

// Tidal channel centrelines through the east flats (main and a side branch).
export const CHANNELS = [
  { width: 46, pts: [[1330, 40], [1420, -180], [1480, -380], [1450, -540], [1640, -680], [1800, -700], [1960, -730], [2160, -900], [2320, -1060]] },
  { width: 28, pts: [[1480, -380], [1700, -410], [1860, -440], [2060, -470], [2280, -430], [2480, -480]] },
];

const smooth = (a, b, x) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const mix = (a, b, t) => a + (b - a) * t;

function catmull(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
}

/** North position of the modelled mid-tide shoreline at east offset e. */
export function shoreN(e) {
  let i = 0;
  while (i < SHORE.length - 2 && e > SHORE[i + 1][0]) i++;
  const a = SHORE[Math.max(0, i - 1)];
  const b = SHORE[i];
  const c = SHORE[i + 1];
  const d = SHORE[Math.min(SHORE.length - 1, i + 2)];
  const t = Math.max(0, Math.min(1, (e - b[0]) / (c[0] - b[0])));
  return catmull(a[1], b[1], c[1], d[1], t) + fbm(e / 420, 3.7, { seed: SEED, octaves: 3 }) * 22;
}

function segDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - ax - dx * t, py - ay - dy * t);
}

/** Distance to the nearest channel edge scaled by width: 0 on the centreline, 1 at the bank. */
export function channelFactor(e, n) {
  let best = Infinity;
  for (const ch of CHANNELS) {
    for (let i = 0; i < ch.pts.length - 1; i++) {
      const [ax, ay] = ch.pts[i];
      const [bx, by] = ch.pts[i + 1];
      // Cheap reject before the exact distance.
      if (e < Math.min(ax, bx) - 400 || e > Math.max(ax, bx) + 400 || n < Math.min(ay, by) - 400 || n > Math.max(ay, by) + 400) continue;
      const wobble = 1 + 0.25 * fbm(e / 160, n / 160, { seed: SEED + 9, octaves: 2 });
      const d = segDist(e, n, ax, ay, bx, by) / (ch.width * wobble);
      if (d < best) best = d;
    }
  }
  return best;
}

/**
 * Full sample of the model at a point.
 * h: modelled height (m), s: distance inland from the mid-tide shoreline (m, negative = seaward),
 * flats / corniche / dunes: 0..1 weights for surface colouring, chan: channel factor.
 */
export function sample(e, n) {
  if (coast) return sampleReal(e, n);
  const s = shoreN(e) - n;
  const flats = smooth(650, 1150, e) * (1 - smooth(3200, 4400, e)) * (1 - smooth(1500, 2100, s));
  const corniche = (1 - smooth(-1900, -1550, e)) * smooth(-4200, -3000, e);
  const grain = fbm(e / 90, n / 90, { seed: SEED + 1, octaves: 3 });
  let h;
  let dunes = 0;

  if (s <= 0) {
    // Seabed: gentle Gulf shelf with a low offshore bar.
    const d = -s;
    const near = -(7.2 * (1 - Math.exp(-d / 650))) - d * 0.0006;
    // Offshore the depth follows a smooth regional contour, not the local beach shape.
    const off = Math.max(0, n - 150);
    const far = -(7.6 * (1 - Math.exp(-off / 1500))) - off * 0.00045;
    h = mix(near, Math.min(near, far + 0.0), smooth(300, 1800, d));
    h += 0.55 * Math.exp(-(((d - 230) / 70) ** 2)) * (1 - flats);
    h += fbm(e / 300, n / 300, { seed: SEED + 2, octaves: 3 }) * 0.35 * smooth(0, 200, d);
    // Very shallow sand shelf in front of the east flats.
    const shelf = smooth(200, 1800, e) * (1 - smooth(3200, 4800, e));
    h = mix(h, Math.max(h, -0.9 - d * 0.0015), shelf * 0.8);
  } else {
    // Beach berm, then sabkha flat, then low dunes inland.
    const berm = 1.7 * smooth(0, 130, s);
    const sabkha = 1.6 + (s - 130) * 0.0005 + grain * 0.12;
    let land = s < 130 ? berm + grain * 0.05 : Math.max(berm, sabkha);
    dunes = smooth(850, 1500, s);
    // Elongated ridges, roughly NW to SE like wind-aligned dune lines.
    const u = (e * 0.8 + n * 0.6) / 420;
    const v = (-e * 0.6 + n * 0.8) / 160;
    land += dunes * (ridged(u, v, { seed: SEED + 3 }) * 5.2 + fbm(e / 600, n / 600, { seed: SEED + 4 }) * 1.2);

    // East intertidal flats: a very gentle ramp so the tide covers wide areas.
    const flatsH = s * 0.0016 + grain * 0.08;
    land = mix(land, Math.min(land, flatsH), flats);

    // Corniche: a built promenade with a sea wall.
    const prom = s < 14 ? mix(0, 2.5, smooth(4, 14, s)) : 2.5 + Math.max(0, s - 120) * 0.0005 + grain * 0.03;
    land = mix(land, prom, corniche);
    h = land;
  }

  const chan = channelFactor(e, n);
  if (chan < 2) h = mix(Math.min(h, -1.4 + chan * 0.25), h, smooth(0.45, 1.7, chan));

  return { h, s, flats, corniche, dunes, chan };
}

/**
 * Sample against the real coastline. s is the signed distance to the OSM
 * coastline (land positive). Al Mirfa is low sabkha behind a narrow beach,
 * with very shallow sand shelves offshore; the shapes below follow that.
 */
function sampleReal(e, n) {
  const s = coast.signedDistance(e, n);
  const grain = fbm(e / 90, n / 90, { seed: SEED + 1, octaves: 3 });
  // Mangrove and salt-marsh flats: the OSM wetland around the harbour lagoon.
  let wet = Infinity;
  for (const ring of coast.wetlands ?? []) wet = Math.min(wet, ringDistance(ring, e, n));
  const flats = 1 - smooth(-40, 420, wet);
  // Town waterfront (corniche) along the east of the tile.
  const corniche = smooth(2700, 3300, e) * (1 - smooth(5200, 6000, e));
  let h;
  let dunes = 0;
  if (s <= 0) {
    const d = -s;
    // Beach face, then a long shallow shelf (the Gulf is only a few metres deep here).
    h = -0.8 * smooth(0, 120, d) - 2.6 * (1 - Math.exp(-d / 700)) - 3.6 * (1 - Math.exp(-d / 4200)) - d * 0.00012;
    h += 0.35 * Math.exp(-(((d - 180) / 60) ** 2)); // nearshore bar
    h += fbm(e / 260, n / 260, { seed: SEED + 2, octaves: 3 }) * 0.45 * smooth(40, 400, d);
    h = mix(h, Math.max(h, -0.5 - d * 0.002), flats);
  } else {
    // Beach berm, then sabkha flat, then very low dunes well inland.
    const berm = 1.15 * smooth(0, 120, s) + 0.45 * smooth(120, 220, s);
    const sabkha = 1.75 + Math.min(s, 6000) * 0.00018 + grain * 0.1;
    let land = s < 220 ? berm + grain * 0.04 : mix(berm, sabkha, smooth(220, 380, s));
    dunes = smooth(2400, 4200, s);
    const u = (e * 0.8 + n * 0.6) / 420;
    const v = (-e * 0.6 + n * 0.8) / 160;
    land += dunes * (ridged(u, v, { seed: SEED + 3 }) * 3.4 + fbm(e / 600, n / 600, { seed: SEED + 4 }) * 0.9);
    // Intertidal flats: a very gentle ramp so the tide covers wide areas.
    land = mix(land, Math.min(land, s * 0.004 - 0.2 + grain * 0.06), flats);
    // Corniche: a built promenade with a low sea wall.
    const prom = s < 10 ? mix(0.3, 2.4, smooth(2, 10, s)) : 2.4 + grain * 0.03;
    land = mix(land, Math.max(land, prom), corniche * (1 - smooth(60, 180, s)));
    h = land;
  }
  return { h, s, flats, corniche, dunes, chan: 9 };
}

export const heightAt = (e, n) => sample(e, n).h;

/** Tide stages in modelled metres relative to the same nominal datum. */
export const TIDES = [
  { id: 'low', label: 'Low', level: -0.55 },
  { id: 'mid', label: 'Mid', level: 0.15 },
  { id: 'high', label: 'High', level: 0.95 },
];
