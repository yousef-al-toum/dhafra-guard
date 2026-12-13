// Buildings and vegetation, built in code as low-poly meshes and drawn with
// InstancedMesh. Placement follows the real OpenStreetMap roads, coastline and
// wetland ((c) OpenStreetMap contributors, ODbL). Individual buildings are
// generic: OSM has no building footprints for Al Mirfa, so houses are set
// along the mapped streets, low-rise (one to three storeys) and sand coloured.

import * as THREE from 'three';
import { mergeGeometries } from '../../vendor/three/utils/BufferGeometryUtils.js';
import { TILE, VEX } from './geo.js';
import { rng, fbm } from './noise.js';
import { ringDistance } from './coast.js';

const K = 1.4; // props are drawn a little larger than life so they read at map scale

// ---------- geometry helpers ----------
function colourise(geo, hex) {
  const c = new THREE.Color(hex);
  const n = geo.attributes.position.count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    a[i * 3] = c.r;
    a[i * 3 + 1] = c.g;
    a[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return geo;
}

function box(w, h, d, x, y, z, hex) {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(x, y + h / 2, z);
  return colourise(g.toNonIndexed(), hex);
}

function merged(parts) {
  const g = mergeGeometries(parts.map((p) => {
    const q = p.index ? p.toNonIndexed() : p;
    q.deleteAttribute('uv');
    return q;
  }));
  g.computeVertexNormals();
  return g;
}

/** Windows as dark quads (two triangles each) on all four faces of a w x d block, per floor. */
function quad(w, h, x, y, z, rotY) {
  const g = new THREE.PlaneGeometry(w, h);
  g.rotateY(rotY);
  g.translate(x, y + h / 2, z);
  return colourise(g, '#47505A');
}

function windows(w, d, floors, floorH, y0, perSide) {
  const parts = [];
  for (let f = 0; f < floors; f++) {
    const y = y0 + f * floorH + floorH * 0.38;
    for (let k = 0; k < perSide; k++) {
      const t = (k + 0.5) / perSide - 0.5;
      parts.push(quad(w * 0.12, floorH * 0.36, t * w * 0.8, y, d / 2 + 0.05, 0));
      parts.push(quad(w * 0.12, floorH * 0.36, t * w * 0.8, y, -d / 2 - 0.05, Math.PI));
      parts.push(quad(d * 0.12, floorH * 0.36, w / 2 + 0.05, y, t * d * 0.8, Math.PI / 2));
      parts.push(quad(d * 0.12, floorH * 0.36, -w / 2 - 0.05, y, t * d * 0.8, -Math.PI / 2));
    }
  }
  return parts;
}

/** Flat-roofed block with a parapet, windows and an optional roof stair kiosk. */
function blockGeometry({ w, d, floors, kiosk, wall }) {
  const fh = 3.4;
  const h = floors * fh;
  const parts = [box(w, h, d, 0, 0, 0, '#FFFFFF')];
  // Parapet rim.
  parts.push(box(w + 0.3, 0.9, 0.35, 0, h, d / 2, '#F4F0E8'), box(w + 0.3, 0.9, 0.35, 0, h, -d / 2, '#F4F0E8'));
  parts.push(box(0.35, 0.9, d, w / 2, h, 0, '#F4F0E8'), box(0.35, 0.9, d, -w / 2, h, 0, '#F4F0E8'));
  if (kiosk) parts.push(box(w * 0.28, 2.6, d * 0.3, w * 0.22, h, -d * 0.18, '#F7F3EA'));
  parts.push(...windows(w, d, floors, fh, 0, Math.max(2, Math.round(w / 6))));
  if (wall) {
    // Compound wall around the plot (Gulf villa style).
    const pw = w + 8;
    const pd = d + 8;
    parts.push(box(pw, 2.4, 0.4, 0, 0, pd / 2, '#E9DFCB'), box(pw, 2.4, 0.4, 0, 0, -pd / 2, '#E9DFCB'));
    parts.push(box(0.4, 2.4, pd, pw / 2, 0, 0, '#E9DFCB'), box(0.4, 2.4, pd, -pw / 2, 0, 0, '#E9DFCB'));
  }
  return merged(parts);
}

function mosqueGeometry() {
  const parts = [box(22, 7, 22, 0, 0, 0, '#FFFFFF')];
  parts.push(...windows(22, 22, 1, 7, 0, 3));
  const drum = new THREE.CylinderGeometry(5.2, 5.2, 2, 16);
  drum.translate(0, 8, 0);
  parts.push(colourise(drum.toNonIndexed(), '#F6F2EA'));
  const dome = new THREE.SphereGeometry(5.4, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2);
  dome.translate(0, 9, 0);
  parts.push(colourise(dome.toNonIndexed(), '#F1ECE2'));
  const min = new THREE.CylinderGeometry(1.1, 1.4, 22, 10);
  min.translate(9, 11, 9);
  parts.push(colourise(min.toNonIndexed(), '#FBF8F2'));
  const balcony = new THREE.CylinderGeometry(1.8, 1.8, 0.8, 10);
  balcony.translate(9, 17, 9);
  parts.push(colourise(balcony.toNonIndexed(), '#EDE6D8'));
  const cap = new THREE.ConeGeometry(1.2, 3.2, 10);
  cap.translate(9, 23.6, 9);
  parts.push(colourise(cap.toNonIndexed(), '#C9B48A'));
  return merged(parts);
}

/** Date palm: curved ringed trunk, arching fronds and a skirt of dry fronds. */
function palmGeometry(r) {
  const H = 11;
  const trunk = new THREE.CylinderGeometry(0.32, 0.5, H, 7, 6, true);
  trunk.translate(0, H / 2, 0);
  const tp = trunk.attributes.position;
  const lean = 0.5 + r() * 0.6;
  for (let i = 0; i < tp.count; i++) {
    const y = tp.getY(i);
    tp.setX(i, tp.getX(i) + lean * (y / H) ** 2);
  }
  const tg = trunk.toNonIndexed();
  const tc = new Float32Array(tg.attributes.position.count * 3);
  const cBark = new THREE.Color('#7E6447');
  const cBark2 = new THREE.Color('#5F4A35');
  for (let i = 0; i < tg.attributes.position.count; i++) {
    const y = tg.attributes.position.getY(i);
    const c = cBark.clone().lerp(cBark2, (Math.sin(y * 5.2) * 0.5 + 0.5) * 0.6);
    tc.set([c.r, c.g, c.b], i * 3);
  }
  tg.setAttribute('color', new THREE.BufferAttribute(tc, 3));
  const parts = [tg];
  const top = new THREE.Vector3(lean, H, 0);
  const fronds = 13;
  const green = new THREE.Color('#4D6B2C');
  const tipGreen = new THREE.Color('#86964A');
  const dry = new THREE.Color('#8A7350');
  for (let f = 0; f < fronds + 4; f++) {
    const isDry = f >= fronds;
    const a = (f / (isDry ? 4 : fronds)) * Math.PI * 2 + r() * 0.4;
    const len = isDry ? 3.2 : 4.6 + r() * 1.4;
    const lift = isDry ? -1.1 : 0.65 + r() * 0.5 - (f % 3) * 0.28;
    const segs = 6;
    const pos = [];
    const col = [];
    let prev = null;
    for (let s = 0; s <= segs; s++) {
      const t = s / segs;
      const ang = lift - t * t * 1.9; // arches down toward the tip
      const dx = Math.cos(a) * Math.cos(ang);
      const dz = Math.sin(a) * Math.cos(ang);
      const reach = t * len;
      const p = new THREE.Vector3(top.x + Math.cos(a) * reach * 0.95, top.y + Math.sin(lift) * reach - t * t * len * 0.75, top.z + Math.sin(a) * reach * 0.95);
      const side = new THREE.Vector3(-dz, 0, dx).normalize();
      const wdt = (isDry ? 0.5 : 1.05) * Math.sin(Math.PI * Math.min(1, t * 1.15 + 0.05)) ** 0.7;
      const spine = p.clone().add(new THREE.Vector3(0, 0.18, 0));
      const left = p.clone().addScaledVector(side, wdt).add(new THREE.Vector3(0, -0.25 * wdt, 0));
      const right = p.clone().addScaledVector(side, -wdt).add(new THREE.Vector3(0, -0.25 * wdt, 0));
      const c = isDry ? dry : green.clone().lerp(tipGreen, t);
      if (prev) {
        for (const [a1, b1, a2, b2] of [[prev.l, prev.s, left, spine], [prev.s, prev.r, spine, right]]) {
          pos.push(a1.x, a1.y, a1.z, b1.x, b1.y, b1.z, a2.x, a2.y, a2.z);
          pos.push(b1.x, b1.y, b1.z, b2.x, b2.y, b2.z, a2.x, a2.y, a2.z);
          for (let k = 0; k < 6; k++) col.push(c.r, c.g, c.b);
        }
      }
      prev = { s: spine, l: left, r: right };
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    parts.push(g);
  }
  const g = mergeGeometries(parts.map((p) => {
    if (p.attributes.uv) p.deleteAttribute('uv');
    if (p.attributes.normal) p.deleteAttribute('normal');
    return p;
  }));
  g.computeVertexNormals();
  return g;
}

/** Rounded lumpy canopy made of a few jittered blobs. */
function bushGeometry(r, { blobs, size, height, hex, hex2, detail = 1 }) {
  const parts = [];
  const c1 = new THREE.Color(hex);
  const c2 = new THREE.Color(hex2);
  for (let b = 0; b < blobs; b++) {
    const g = new THREE.IcosahedronGeometry(1, detail);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const k = 0.85 + r() * 0.3;
      p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k);
    }
    const s = size * (0.6 + r() * 0.5);
    const a = r() * Math.PI * 2;
    const off = b === 0 ? 0 : size * 0.7;
    g.scale(s, s * height, s);
    g.translate(Math.cos(a) * off, s * height * 0.9, Math.sin(a) * off);
    const ng = g.index ? g.toNonIndexed() : g;
    const col = new Float32Array(ng.attributes.position.count * 3);
    for (let i = 0; i < ng.attributes.position.count; i++) {
      const y = ng.attributes.position.getY(i);
      const c = c1.clone().lerp(c2, Math.min(1, Math.max(0, y / (size * height * 2))));
      col.set([c.r, c.g, c.b], i * 3);
    }
    ng.setAttribute('color', new THREE.BufferAttribute(col, 3));
    ng.deleteAttribute('uv');
    parts.push(ng);
  }
  const g = mergeGeometries(parts);
  g.computeVertexNormals();
  return g;
}

function umbrellaGeometry() {
  const pole = new THREE.CylinderGeometry(0.06, 0.06, 2.4, 5);
  pole.translate(0, 1.2, 0);
  const canopy = new THREE.ConeGeometry(1.6, 0.6, 8, 1, true);
  canopy.translate(0, 2.5, 0);
  return merged([colourise(pole, '#6B5B4B'), colourise(canopy, '#FFFFFF')]);
}

// ---------- placement ----------
function occupancy() {
  const S = 8;
  const cols = Math.ceil((TILE.east - TILE.west) / S) + 1;
  const cells = new Uint8Array(cols * (Math.ceil((TILE.north - TILE.south) / S) + 1));
  const key = (e, n) => {
    if (e < TILE.west || e > TILE.east || n < TILE.south || n > TILE.north) return -1;
    return Math.floor((TILE.north - n) / S) * cols + Math.floor((e - TILE.west) / S);
  };
  return {
    mark(e, n) { const k = key(e, n); if (k >= 0) cells[k] = 1; },
    free(e, n) { const k = key(e, n); return k >= 0 && !cells[k]; },
  };
}

function walk(pts, step, fn) {
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, ay] = pts[i];
    const [bx, by] = pts[i + 1];
    const len = Math.hypot(bx - ax, by - ay);
    if (len < 1e-3) continue;
    const ux = (bx - ax) / len;
    const uy = (by - ay) / len;
    for (let t = 0; t < len; t += step) fn(ax + ux * t, ay + uy * t, ux, uy);
  }
}

const inTile = (e, n, m = 0) => e > TILE.west + m && e < TILE.east - m && n > TILE.south + m && n < TILE.north - m;

/**
 * Build all props. `field` gives heights, `osm` the parsed OSM layers and
 * `coast` the signed-distance coastline. Returns { group, dispose, counts }.
 */
export function buildProps({ field, osm, coast, quality = 1 }) {
  const group = new THREE.Group();
  group.name = 'props';
  const owned = [];
  const r = rng(20261213);
  const occ = occupancy();
  const shore = (e, n) => coast.signedDistance(e, n);
  const ground = (e, n) => field.at(e, n) * VEX;
  const wetRings = osm.wetlands ?? [];
  const nearWet = (e, n) => wetRings.some((ring) => ringDistance(ring, e, n) < 60);

  // Mark roads so houses stay off them.
  const roads = (osm.roads ?? []).filter((rd) => rd.pts.some(([e, n]) => inTile(e, n, -200)));
  for (const rd of roads) {
    const half = rd.kind === 'tertiary' ? 10 : 6;
    walk(rd.pts, 4, (e, n, ux, uy) => {
      for (let o = -half; o <= half; o += 4) occ.mark(e - uy * o, n + ux * o);
    });
  }

  // Built-up areas: road length per 400 m cell. Lone desert tracks get no houses.
  const DC = 400;
  const density = new Map();
  const dkey = (e, n) => `${Math.floor(e / DC)}:${Math.floor(n / DC)}`;
  for (const rd of osm.roads ?? []) {
    for (let i = 0; i < rd.pts.length - 1; i++) {
      const [ax, ay] = rd.pts[i];
      const [bx, by] = rd.pts[i + 1];
      const k = dkey((ax + bx) / 2, (ay + by) / 2);
      density.set(k, (density.get(k) ?? 0) + Math.hypot(bx - ax, by - ay));
    }
  }
  const builtUp = (e, n) => {
    let sum = 0;
    for (const [de, dn] of [[0, 0], [DC, 0], [-DC, 0], [0, DC], [0, -DC]]) sum += density.get(dkey(e + de, n + dn)) ?? 0;
    return sum / 5;
  };

  // ---------- buildings along the streets ----------
  const kinds = [
    { name: 'villa1', geo: blockGeometry({ w: 15, d: 12, floors: 1, kiosk: false, wall: true }), w: 23, d: 20 },
    { name: 'villa2', geo: blockGeometry({ w: 16, d: 13, floors: 2, kiosk: true, wall: true }), w: 24, d: 21 },
    { name: 'block3', geo: blockGeometry({ w: 26, d: 15, floors: 3, kiosk: true, wall: false }), w: 28, d: 17 },
    { name: 'shop1', geo: blockGeometry({ w: 30, d: 12, floors: 1, kiosk: false, wall: false }), w: 32, d: 14 },
  ];
  const placed = kinds.map(() => []);
  const palmSpots = [];
  for (const rd of roads) {
    const tert = rd.kind === 'tertiary';
    const svc = rd.kind === 'service';
    walk(rd.pts, 30 * K, (e, n, ux, uy) => {
      for (const side of [-1, 1]) {
        if (r() < (svc ? 0.35 : 0.12)) continue;
        const kIdx = tert ? (r() < 0.45 ? 2 : 3) : r() < 0.5 ? 0 : r() < 0.8 ? 1 : 2;
        const kd = kinds[kIdx];
        const off = (tert ? 10 : 6) + (kd.d * K) / 2 + 6;
        const ce = e - uy * off * side;
        const cn = n + ux * off * side;
        if (!inTile(ce, cn, 60)) continue;
        const bu = builtUp(ce, cn);
        if (bu < 650 || r() > Math.min(1, (bu - 500) / 900)) continue;
        if (shore(ce, cn) < 45 || field.at(ce, cn) < 0.4 || nearWet(ce, cn)) continue;
        // Footprint must be free.
        let ok = true;
        const hw = (kd.w * K) / 2;
        const hd = (kd.d * K) / 2;
        for (let a = -0.8; a <= 0.81 && ok; a += 0.4) for (let b = -0.8; b <= 0.81 && ok; b += 0.4) {
          if (!occ.free(ce + ux * a * hw - uy * b * hd, cn + uy * a * hw + ux * b * hd)) ok = false;
        }
        if (!ok) continue;
        for (let a = -1; a <= 1; a += 0.25) for (let b = -1; b <= 1; b += 0.25) occ.mark(ce + ux * a * hw - uy * b * hd, cn + uy * a * hw + ux * b * hd);
        placed[kIdx].push({ e: ce, n: cn, yaw: Math.atan2(-uy, ux), s: K * (0.92 + r() * 0.16) });
        if (kIdx < 2 && r() < 0.55) palmSpots.push({ e: ce + ux * hw * 0.8 * (r() < 0.5 ? -1 : 1) + uy * hd * 0.7 * side, n: cn + uy * hw * 0.8 - ux * hd * 0.7 * side, s: 0.8 + r() * 0.3 });
      }
    });
    // Avenue palms on the main roads.
    if (tert) walk(rd.pts, 26, (e, n, ux, uy) => {
      for (const side of [-1, 1]) palmSpots.push({ e: e - uy * 9 * side, n: n + ux * 9 * side, s: 0.95 + r() * 0.25 });
    });
  }

  // Two mosques near the busiest streets of the town and the west quarter.
  const mosques = [];
  const cands = [[3700, -300], [-1900, 60], [600, 1500]];
  for (const [e0, n0] of cands) {
    for (let tries = 0; tries < 60; tries++) {
      const e = e0 + (r() - 0.5) * 500;
      const n = n0 + (r() - 0.5) * 500;
      if (!inTile(e, n, 80) || shore(e, n) < 80) continue;
      let ok = true;
      for (let a = -16; a <= 16 && ok; a += 8) for (let b = -16; b <= 16 && ok; b += 8) if (!occ.free(e + a * K, n + b * K)) ok = false;
      if (!ok) continue;
      for (let a = -18; a <= 18; a += 6) for (let b = -18; b <= 18; b += 6) occ.mark(e + a * K, n + b * K);
      mosques.push({ e, n, yaw: 0.42, s: K });
      break;
    }
  }

  // Corniche palms: a line just inland of the town waterfront.
  for (const line of coast.lines) {
    walk(line, 24, (e, n, ux, uy) => {
      if (e < 2700 || !inTile(e, n, 40)) return;
      // Land is on the left of the coastline direction.
      const pe = e - uy * 26;
      const pn = n + ux * 26;
      if (shore(pe, pn) > 12 && field.at(pe, pn) > 0.6) palmSpots.push({ e: pe, n: pn, s: 1 + r() * 0.2 });
    });
  }

  // ---------- instancing ----------
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const tones = ['#E3D3B5', '#D8C6A3', '#EADFC9', '#CDB892', '#E0CDA9', '#EFE7D8'].map((h) => new THREE.Color(h));
  const wallMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, metalness: 0, envMapIntensity: 0.6 });
  owned.push(wallMat);
  function instanced(geo, mat, list, colourFn, name) {
    if (!list.length) return null;
    const mesh = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((it, i) => {
      q.setFromAxisAngle(up, it.yaw ?? 0);
      const y = it.y ?? ground(it.e, it.n) - 0.6;
      m4.compose(new THREE.Vector3(it.e, y, -it.n), q, new THREE.Vector3(it.s, it.sy ?? it.s, it.s));
      mesh.setMatrixAt(i, m4);
      if (colourFn) mesh.setColorAt(i, colourFn(it, i));
    });
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.name = name;
    owned.push(geo);
    group.add(mesh);
    return mesh;
  }
  kinds.forEach((kd, i) => instanced(kd.geo, wallMat, placed[i], () => tones[Math.floor(r() * tones.length)], kd.name));
  instanced(mosqueGeometry(), wallMat, mosques, () => new THREE.Color('#FFFFFF'), 'mosques');

  // Palms: a few shape variants, thinned on slow devices.
  const palmMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: THREE.DoubleSide, envMapIntensity: 0.5 });
  owned.push(palmMat);
  const palms = palmSpots.filter((p) => inTile(p.e, p.n, 30) && shore(p.e, p.n) > 8 && occ.free(p.e, p.n) !== false && r() < quality);
  const variants = [0, 1, 2].map(() => palmGeometry(r));
  variants.forEach((g, vi) => instanced(g, palmMat, palms.filter((_, i) => i % 3 === vi).map((p) => ({ ...p, yaw: r() * Math.PI * 2, s: p.s * K * 1.15, y: ground(p.e, p.n) - 0.3 })),
    () => new THREE.Color().setHSL(0.1, 0.05, 0.92 + r() * 0.08), 'palms'));

  // Mangroves (grey mangrove, Avicennia marina) in and around the OSM wetland.
  const mangroveSpots = [];
  for (const ring of wetRings) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [e, n] of ring) { x0 = Math.min(x0, e); y0 = Math.min(y0, n); x1 = Math.max(x1, e); y1 = Math.max(y1, n); }
    for (let tries = 0; tries < 6000 && mangroveSpots.length < 420 * quality; tries++) {
      const e = x0 - 260 + r() * (x1 - x0 + 520);
      const n = y0 - 260 + r() * (y1 - y0 + 520);
      const d = ringDistance(ring, e, n);
      const h = field.at(e, n);
      if (d > 90 || h < -0.7 || h > 1.1) continue;
      if (fbm(e / 70, n / 70, { seed: 55, octaves: 2 }) < -0.12) continue;
      mangroveSpots.push({ e, n, s: (2.6 + r() * 2.2) * K, yaw: r() * 6.28, y: Math.max(field.at(e, n), -0.4) * VEX - 0.5 });
    }
  }
  // A thin fringe along the sheltered harbour shores near the wetland.
  for (const line of coast.lines) {
    walk(line, 14, (e, n, ux, uy) => {
      if (!inTile(e, n, 40) || r() > 0.5 * quality) return;
      if (!wetRings.some((ring) => ringDistance(ring, e, n) < 650)) return;
      const o = (r() - 0.6) * 30;
      const pe = e - uy * o;
      const pn = n + ux * o;
      mangroveSpots.push({ e: pe, n: pn, s: (2.2 + r() * 1.8) * K, yaw: r() * 6.28, y: Math.max(field.at(pe, pn), -0.4) * VEX - 0.5 });
    });
  }
  const mangroveMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, envMapIntensity: 0.45 });
  owned.push(mangroveMat);
  instanced(bushGeometry(r, { blobs: 4, size: 1.6, height: 0.7, hex: '#3C5B3A', hex2: '#6F8B5E' }), mangroveMat, mangroveSpots,
    () => new THREE.Color().setHSL(0.27 + r() * 0.05, 0.25, 0.85 + r() * 0.15), 'mangroves');

  // Desert shrubs scattered on the sabkha and dunes.
  const shrubSpots = [];
  for (let tries = 0; tries < 9000 && shrubSpots.length < 900 * quality; tries++) {
    const e = TILE.west + r() * (TILE.east - TILE.west);
    const n = TILE.south + r() * (TILE.north - TILE.south);
    const s = shore(e, n);
    if (s < 150 || !occ.free(e, n)) continue;
    if (fbm(e / 260, n / 260, { seed: 91, octaves: 2 }) < 0.05) continue;
    shrubSpots.push({ e, n, s: (0.8 + r() * 1.1) * K, yaw: r() * 6.28 });
  }
  const shrubMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, envMapIntensity: 0.4 });
  owned.push(shrubMat);
  instanced(bushGeometry(r, { blobs: 2, size: 1.3, height: 0.55, hex: '#7C7F57', hex2: '#A39F74', detail: 0 }), shrubMat, shrubSpots,
    () => new THREE.Color().setHSL(0.15, 0.15, 0.85 + r() * 0.15), 'shrubs');

  // Beach umbrellas in small groups on the town beach.
  const umbrellaSpots = [];
  const umbrellaTones = ['#FFFFFF', '#F4F0E8', '#2E9AA6', '#E07A5F', '#F2B84B'].map((h) => new THREE.Color(h));
  for (const line of coast.lines) {
    let gap = 0;
    walk(line, 9, (e, n, ux, uy) => {
      if (e < 2900 || !inTile(e, n, 40)) return;
      gap++;
      if (gap % 9 > 4) return;
      const pe = e - uy * 14;
      const pn = n + ux * 14;
      const s = shore(pe, pn);
      if (s < 6 || s > 40 || field.at(pe, pn) < 0.5) return;
      umbrellaSpots.push({ e: pe, n: pn, s: K * 1.2, yaw: r() * 6.28 });
    });
  }
  const umbrellaMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, side: THREE.DoubleSide });
  owned.push(umbrellaMat);
  instanced(umbrellaGeometry(), umbrellaMat, umbrellaSpots.slice(0, 90), (_, i) => umbrellaTones[i % umbrellaTones.length], 'umbrellas');

  // Piers from OSM: a timber deck on posts.
  const deckMat = new THREE.MeshStandardMaterial({ color: '#9C8466', roughness: 0.85 });
  owned.push(deckMat);
  for (const pier of osm.piers ?? []) {
    for (let i = 0; i < pier.length - 1; i++) {
      const [ax, ay] = pier[i];
      const [bx, by] = pier[i + 1];
      const len = Math.hypot(bx - ax, by - ay);
      const g = new THREE.BoxGeometry(len, 1.2, 6);
      owned.push(g);
      const mesh = new THREE.Mesh(g, deckMat);
      mesh.position.set((ax + bx) / 2, 2.6 * VEX * 0.12 + 1.4, -(ay + by) / 2);
      mesh.rotation.y = Math.atan2(by - ay, bx - ax);
      mesh.castShadow = true;
      group.add(mesh);
    }
  }

  const counts = {
    buildings: placed.reduce((a, l) => a + l.length, 0) + mosques.length,
    palms: palms.length,
    mangroves: mangroveSpots.length,
    shrubs: shrubSpots.length,
    umbrellas: Math.min(90, umbrellaSpots.length),
  };
  return { group, counts, dispose: () => owned.forEach((o) => o.dispose?.()) };
}
