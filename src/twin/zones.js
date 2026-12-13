// Schematic zone footprints and flood checks. Pure functions, no three.js.

import { toLocal } from './geo.js';

// Schematic footprints (half-length along shore, half-width across, rotation in degrees).
// These are drawn for orientation only; they are not surveyed boundaries.
export const ZONE_SHAPES = {
  zn_mirfa_public_beach: { a: 430, b: 150, rot: -2 },
  zn_mirfa_corniche_west: { a: 480, b: 150, rot: 4 },
  zn_mirfa_east_flats: { a: 640, b: 340, rot: -16 },
  zn_mirfa_nearshore: { a: 350, b: 200, rot: 8 },
};
export const DEFAULT_SHAPE = { a: 300, b: 180, rot: 0 };
export const RINGS = 10;
export const SEGS = 80;

/** Point on a zone footprint: r in 0..1, t in 0..2pi. Returns local metres. */
export function footprintPoint(zone, r, t) {
  const sh = ZONE_SHAPES[zone.id] ?? DEFAULT_SHAPE;
  const { e: ce, n: cn } = toLocal(zone.centre);
  const p = 4; // superellipse exponent: a rounded rectangle
  const c = Math.cos(t);
  const s = Math.sin(t);
  const u = sh.a * r * Math.sign(c) * Math.abs(c) ** (2 / p);
  const v = sh.b * r * Math.sign(s) * Math.abs(s) ** (2 / p);
  const a = (sh.rot * Math.PI) / 180;
  return { e: ce + u * Math.cos(a) - v * Math.sin(a), n: cn + u * Math.sin(a) + v * Math.cos(a) };
}

/** Share of a footprint (area weighted) below a water level in modelled metres. */
export function floodShare(zone, field, levelM) {
  let wet = 0;
  let all = 0;
  for (let i = 1; i <= RINGS; i++) {
    const r = i / RINGS;
    for (let j = 0; j < 48; j++) {
      const p = footprintPoint(zone, r, (j / 48) * Math.PI * 2);
      all += r;
      if (field.at(p.e, p.n) < levelM) wet += r;
    }
  }
  return all ? wet / all : 0;
}

export function floodWords(share) {
  if (share < 0.08) return { key: 'dry', text: 'Dry at this tide' };
  if (share < 0.5) return { key: 'edge', text: 'Partly under water' };
  return { key: 'wet', text: 'Largely under water' };
}

