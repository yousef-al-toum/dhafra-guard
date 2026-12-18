// Offline routing on the OpenStreetMap road network of Al Mirfa (data/geo/al-mirfa-osm.geojson,
// ODbL). Shortest path by distance with Dijkstra, then a straight walk from the nearest road point
// to the site. Geofences are circles around a site, sized from the site's location uncertainty.

import { distanceM } from './geo.js';

const DRIVABLE = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'service', 'track', 'living_street', 'road', 'motorway_link', 'trunk_link', 'primary_link', 'secondary_link', 'tertiary_link']);
const SPEED_KMH = { motorway: 100, trunk: 80, primary: 70, secondary: 60, tertiary: 50, unclassified: 40, residential: 30, service: 20, track: 15, living_street: 15, road: 30 };
const key = ([lon, lat]) => `${lon.toFixed(6)},${lat.toFixed(6)}`;

/** Build a road graph from GeoJSON LineStrings tagged highway=*. */
export function buildGraph(geojson) {
  const nodes = new Map(); // key -> { c, edges: [{ to, m, s }] }
  const node = (c) => {
    const k = key(c);
    if (!nodes.has(k)) nodes.set(k, { k, c, edges: [] });
    return nodes.get(k);
  };
  for (const f of geojson.features ?? []) {
    const hw = f.properties?.highway;
    if (!hw || !DRIVABLE.has(hw) || f.geometry?.type !== 'LineString') continue;
    const oneway = f.properties?.oneway === 'yes';
    const kmh = SPEED_KMH[hw.replace('_link', '')] ?? 30;
    const cs = f.geometry.coordinates;
    for (let i = 1; i < cs.length; i++) {
      const a = node(cs[i - 1]);
      const b = node(cs[i]);
      const m = distanceM(a.c, b.c);
      const s = m / ((kmh * 1000) / 3600);
      a.edges.push({ to: b.k, m, s });
      if (!oneway) b.edges.push({ to: a.k, m, s });
    }
  }
  return { nodes };
}

export function nearestNode(graph, c) {
  let best = null;
  let bd = Infinity;
  for (const n of graph.nodes.values()) {
    if (!n.edges.length) continue;
    const d = distanceM(n.c, c);
    if (d < bd) { bd = d; best = n; }
  }
  return best ? { node: best, distanceM: bd } : null;
}

/** Fastest road route from `from` to `to` ([lon, lat]). Returns { coords, roadM, walkM, seconds } or null. */
export function route(graph, from, to) {
  const start = nearestNode(graph, from);
  const end = nearestNode(graph, to);
  if (!start || !end) return null;
  const dist = new Map([[start.node.k, 0]]);
  const prev = new Map();
  const heap = [[0, start.node.k]];
  const pop = () => {
    let bi = 0;
    for (let i = 1; i < heap.length; i++) if (heap[i][0] < heap[bi][0]) bi = i;
    return heap.splice(bi, 1)[0];
  };
  const done = new Set();
  while (heap.length) {
    const [d, k] = pop();
    if (done.has(k)) continue;
    done.add(k);
    if (k === end.node.k) break;
    for (const e of graph.nodes.get(k).edges) {
      const nd = d + e.s;
      if (nd < (dist.get(e.to) ?? Infinity)) { dist.set(e.to, nd); prev.set(e.to, k); heap.push([nd, e.to]); }
    }
  }
  if (!dist.has(end.node.k)) return null;
  const keys = [end.node.k];
  while (keys[0] !== start.node.k) keys.unshift(prev.get(keys[0]));
  const road = keys.map((k) => graph.nodes.get(k).c);
  let roadM = 0;
  for (let i = 1; i < road.length; i++) roadM += distanceM(road[i - 1], road[i]);
  const walkM = end.distanceM;
  const accessM = start.distanceM;
  // Drive the roads, then walk the last stretch on sand at about 4 km/h.
  const driveSeconds = dist.get(end.node.k);
  const walkSeconds = (walkM + accessM) / WALK_MPS;
  return { coords: [from, ...road, to], roadM, walkM, accessM, driveSeconds, walkSeconds, seconds: driveSeconds + walkSeconds };
}

/** Walking pace on sand, metres per second (about 4 km/h). */
export const WALK_MPS = 4000 / 3600;

/** Whole minutes as shown to crews: never less than 1. */
export const minutesOf = (seconds) => Math.max(1, Math.round(seconds / 60));

/**
 * The one travel time a crew sees, on the task and on the navigation screen: road route plus the
 * walk from the road to the site (and from the start to the road). Returns minutes for each part.
 */
export function tripMinutes(plan) {
  if (!plan) return null;
  const drive = plan.driveSeconds ?? plan.seconds;
  const walk = plan.walkSeconds ?? 0;
  return { totalMin: minutesOf(drive + walk), driveMin: minutesOf(drive), walkMin: walk >= 30 ? minutesOf(walk) : 0, roadM: plan.roadM, walkM: (plan.walkM ?? 0) + (plan.accessM ?? 0) };
}

/** Geofence radius for a site: at least 60 m, wider when the site location is uncertain. */
export const fenceRadius = (uncertaintyM = 0) => Math.max(60, Math.min(400, uncertaintyM + 40));

/** Where a position is relative to a site's geofence. */
export function fenceStatus(pos, site, uncertaintyM, accuracyM = 0) {
  const d = distanceM(pos, site);
  const r = fenceRadius(uncertaintyM);
  return { distanceM: Math.round(d), radiusM: r, inside: d <= r + Math.min(accuracyM, 50) };
}

/** Compass bearing in degrees from a to b. */
export function bearing(a, b) {
  const toR = (x) => (x * Math.PI) / 180;
  const y = Math.sin(toR(b[0] - a[0])) * Math.cos(toR(b[1]));
  const x = Math.cos(toR(a[1])) * Math.sin(toR(b[1])) - Math.sin(toR(a[1])) * Math.cos(toR(b[1])) * Math.cos(toR(b[0] - a[0]));
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}
