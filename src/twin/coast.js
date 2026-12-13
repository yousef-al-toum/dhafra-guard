// Real coastline and town layout for the twin, read from the OpenStreetMap
// extract in data/geo/al-mirfa-osm.geojson ((c) OpenStreetMap contributors, ODbL).
//
// The coastline ways become a signed distance field in local metres:
// positive on land, negative at sea. OSM draws coastlines with land on the
// left of the way direction, so the side of the nearest segment gives the sign.
// Beyond the clipped ends of the extract the line is continued along a hand
// placed regional trend; that part only shapes the low-detail surroundings.

import { toLocal } from './geo.js';

export const OSM_URL = 'data/geo/al-mirfa-osm.geojson';

// Schematic continuation past the clipped ends of the OSM extract (local metres).
const EAST_TAIL = [[90000, 2600], [40000, 1200], [16000, 500], [9000, 350]]; // far to near
const WEST_TAIL = [[-9000, 900], [-16000, 600], [-40000, -200], [-90000, -1500]]; // near to far

const CELL = 250;

const toPts = (coords) => coords.map((c) => {
  const { e, n } = toLocal(c);
  return [e, n];
});

/** Pull the features the twin uses out of the GeoJSON. */
export function parseOsm(geojson) {
  const coastParts = [];
  const roads = [];
  const wetlands = [];
  const piers = [];
  const marinas = [];
  for (const f of geojson?.features ?? []) {
    const p = f.properties ?? {};
    const g = f.geometry;
    if (!g) continue;
    const lines = g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : g.type === 'Polygon' ? [g.coordinates[0]] : [];
    if (p.natural === 'coastline') lines.forEach((l) => coastParts.push(toPts(l)));
    else if (p.highway && p.highway !== 'motorway') lines.forEach((l) => roads.push({ kind: p.highway, pts: toPts(l) }));
    else if (p.natural === 'wetland') lines.forEach((l) => wetlands.push(toPts(l)));
    else if (p.man_made === 'pier') lines.forEach((l) => piers.push(toPts(l)));
    else if (p.leisure === 'marina' && g.type === 'Polygon') lines.forEach((l) => marinas.push(toPts(l)));
  }
  return { coast: chain(coastParts), roads, wetlands, piers, marinas };
}

/** Join parts whose end meets the next part's start (the extract is clipped into pieces). */
function chain(parts) {
  const open = parts.map((p) => p.slice());
  const out = [];
  while (open.length) {
    let line = open.shift();
    let grown = true;
    while (grown) {
      grown = false;
      for (let i = 0; i < open.length; i++) {
        const a = line[line.length - 1];
        const b = open[i][0];
        if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 120) {
          line = line.concat(open[i].slice(1));
          open.splice(i, 1);
          grown = true;
          break;
        }
      }
    }
    out.push(line);
  }
  return out;
}

const isClosed = (l) => l.length > 3 && Math.hypot(l[0][0] - l[l.length - 1][0], l[0][1] - l[l.length - 1][1]) < 1;

/** Signed distance (metres, land positive) to the coastline. */
export function createCoastField(coastLines) {
  // The longest open line is the mainland coast: extend it past the clipped ends.
  const lines = coastLines.map((l) => ({ pts: l, closed: isClosed(l) }));
  const main = lines.filter((l) => !l.closed).sort((a, b) => b.pts.length - a.pts.length)[0];
  if (main) {
    const p = main.pts;
    const eastFirst = p[0][0] > p[p.length - 1][0];
    const head = eastFirst ? EAST_TAIL : WEST_TAIL.slice().reverse().map(([e, n]) => [e, n]);
    const tail = eastFirst ? WEST_TAIL : EAST_TAIL.slice().reverse();
    main.pts = [...head, ...p, ...tail];
    main.tailHead = head.length;
    main.tailEnd = p.length + head.length - 1;
  }

  // Segment table.
  const segs = [];
  for (const l of lines) {
    const p = l.pts;
    const count = p.length - 1;
    for (let i = 0; i < count; i++) {
      const [ax, ay] = p[i];
      const [bx, by] = p[i + 1];
      const dx = bx - ax;
      const dy = by - ay;
      const len = Math.hypot(dx, dy);
      if (len < 1e-6) continue;
      segs.push({ ax, ay, bx, by, dx, dy, l2: len * len, nx: -dy / len, ny: dx / len, line: l, i, prev: null, next: null,
        far: l === main && (i < main.tailHead || i >= main.tailEnd) });
    }
  }
  // Neighbours for vertex pseudo-normals.
  for (let k = 0; k < segs.length; k++) {
    const s = segs[k];
    const t = segs[k + 1];
    if (t && t.line === s.line) {
      s.next = t;
      t.prev = s;
    }
  }
  for (const l of lines) {
    if (!l.closed) continue;
    const own = segs.filter((s) => s.line === l);
    if (own.length > 1) {
      own[own.length - 1].next = own[0];
      own[0].prev = own[own.length - 1];
    }
  }

  // Bucket the detailed segments; the long tails are checked directly.
  const near = segs.filter((s) => !s.far);
  const far = segs.filter((s) => s.far);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const s of near) {
    x0 = Math.min(x0, s.ax, s.bx); y0 = Math.min(y0, s.ay, s.by);
    x1 = Math.max(x1, s.ax, s.bx); y1 = Math.max(y1, s.ay, s.by);
  }
  const nx = Math.max(1, Math.ceil((x1 - x0) / CELL) + 1);
  const ny = Math.max(1, Math.ceil((y1 - y0) / CELL) + 1);
  const cells = new Map();
  for (const s of near) {
    const i0 = Math.floor((Math.min(s.ax, s.bx) - x0) / CELL);
    const i1 = Math.floor((Math.max(s.ax, s.bx) - x0) / CELL);
    const j0 = Math.floor((Math.min(s.ay, s.by) - y0) / CELL);
    const j1 = Math.floor((Math.max(s.ay, s.by) - y0) / CELL);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const key = j * nx + i;
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push(s);
    }
  }
  // A thinned copy for points far from the detailed coast.
  const coarse = near.filter((_, k) => k % 6 === 0);

  let best;
  let bestSeg;
  let bestT;
  function test(s, e, n) {
    const t = Math.max(0, Math.min(1, ((e - s.ax) * s.dx + (n - s.ay) * s.dy) / s.l2));
    const px = s.ax + s.dx * t - e;
    const py = s.ay + s.dy * t - n;
    const d2 = px * px + py * py;
    if (d2 < best) {
      best = d2;
      bestSeg = s;
      bestT = t;
    }
  }

  function signedDistance(e, n) {
    best = Infinity;
    bestSeg = null;
    for (const s of far) test(s, e, n);
    const margin = 1500;
    if (e < x0 - margin || e > x1 + margin || n < y0 - margin || n > y1 + margin) {
      for (const s of coarse) test(s, e, n);
    } else {
      const ci = Math.floor((e - x0) / CELL);
      const cj = Math.floor((n - y0) / CELL);
      const maxR = Math.max(nx, ny);
      for (let r = 0; r <= maxR; r++) {
        if (r > 1 && ((r - 1) * CELL) ** 2 > best) break;
        for (let j = cj - r; j <= cj + r; j++) {
          if (j < 0 || j >= ny) continue;
          const edge = j === cj - r || j === cj + r;
          for (let i = ci - r; i <= ci + r; i += edge ? 1 : 2 * r || 1) {
            if (i < 0 || i >= nx) continue;
            const list = cells.get(j * nx + i);
            if (list) for (const s of list) test(s, e, n);
          }
        }
      }
    }
    if (!bestSeg) return 1e5;
    // Side from the segment normal. At a shared vertex use the corner rule:
    // on a left turn land is left of both segments, on a right turn left of either.
    const s = bestSeg;
    const d = Math.sqrt(best);
    const px = s.ax + s.dx * bestT;
    const py = s.ay + s.dy * bestT;
    const qx = e - px;
    const qy = n - py;
    const leftOf = (g) => qx * g.nx + qy * g.ny >= 0;
    let land = leftOf(s);
    const other = bestT <= 0 ? s.prev : bestT >= 1 ? s.next : null;
    if (other) {
      const a = bestT <= 0 ? other : s; // incoming segment
      const b = bestT <= 0 ? s : other; // outgoing segment
      const turn = a.dx * b.dy - a.dy * b.dx;
      land = turn >= 0 ? leftOf(a) && leftOf(b) : leftOf(a) || leftOf(b);
    }
    return land ? d : -d;
  }

  return { signedDistance, lines: lines.map((l) => l.pts) };
}

/** Distance from a point to a polygon ring, negative inside. */
export function ringDistance(ring, e, n) {
  let inside = false;
  let best = Infinity;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if ((yi > n) !== (yj > n) && e < ((xj - xi) * (n - yi)) / (yj - yi) + xi) inside = !inside;
    const dx = xj - xi;
    const dy = yj - yi;
    const l2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((e - xi) * dx + (n - yi) * dy) / l2));
    best = Math.min(best, Math.hypot(e - xi - dx * t, n - yi - dy * t));
  }
  return inside ? -best : best;
}
