// Marine Watch drift forecast: where a candidate surface sheen could move in the next hours.
// Rule of thumb used in spill response: surface drift is about 3% of the wind speed, downwind,
// plus the surface current (here a simple tidal cycle along the coast). Spread grows with time.
// This is a forecast for planning the sampling boat, not a measurement.

import { valueAt } from './sensors.js';

const M_PER_DEG_LAT = 110570;
const WIND_FACTOR = 0.03;
const TIDE_AMP = 0.18; // m/s peak tidal current along the coast
const TIDE_AXIS = 75; // degrees: the current flows roughly along the Al Mirfa shore (ENE and back)

/** Wind direction the wind blows FROM, in degrees: a north-westerly (shamal) that veers during the day. */
export const windFrom = (t) => 315 + 20 * Math.sin(((t / 3600e3) % 24) / 24 * 2 * Math.PI);

/** Positions every 15 minutes for `hours`, with spread radius. Returns [{ t, h, coord, spreadM }]. */
export function forecastDrift(start, startMs, hours = 6) {
  const out = [{ t: startMs, h: 0, coord: start, spreadM: 120 }];
  let [lon, lat] = start;
  const step = 15 * 60;
  for (let i = 1; i <= hours * 4; i++) {
    const t = startMs + i * step * 1000;
    const wind = valueAt('WX-01', 'wind', t);
    const to = ((windFrom(t) + 180) * Math.PI) / 180; // downwind direction
    const tide = TIDE_AMP * Math.sin(((t / 3600e3) / 12.42) * 2 * Math.PI);
    const ax = (TIDE_AXIS * Math.PI) / 180;
    const ve = WIND_FACTOR * wind * Math.sin(to) + tide * Math.sin(ax);
    const vn = WIND_FACTOR * wind * Math.cos(to) + tide * Math.cos(ax);
    const mPerDegLon = M_PER_DEG_LAT * Math.cos((lat * Math.PI) / 180);
    lon += (ve * step) / mPerDegLon;
    lat += (vn * step) / M_PER_DEG_LAT;
    out.push({ t, h: i / 4, coord: [lon, lat], spreadM: Math.round(120 + 110 * Math.sqrt(i / 4)) });
  }
  return out;
}

/** Distance in metres from a point to the nearest coastline segment (lines of [lon, lat]). */
export function distanceToCoast(coord, coastLines) {
  const [px, py] = coord;
  const k = Math.cos((py * Math.PI) / 180);
  let best = Infinity;
  for (const line of coastLines) {
    for (let i = 1; i < line.length; i++) {
      const ax = (line[i - 1][0] - px) * k; const ay = line[i - 1][1] - py;
      const bx = (line[i][0] - px) * k; const by = line[i][1] - py;
      const dx = bx - ax; const dy = by - ay;
      const L = dx * dx + dy * dy || 1e-12;
      const u = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L));
      best = Math.min(best, Math.hypot(ax + u * dx, ay + u * dy));
    }
  }
  return best * M_PER_DEG_LAT;
}

/** First forecast step whose spread touches the coast, or null. */
export function firstLanding(track, coastLines) {
  for (const p of track) {
    const d = distanceToCoast(p.coord, coastLines);
    if (d <= p.spreadM) return { ...p, coastM: Math.round(d) };
  }
  return null;
}
