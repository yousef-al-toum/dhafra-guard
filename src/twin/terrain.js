// Terrain tile: draped vertex-coloured surface, cut sides (diorama style),
// faint contour lines and a wet-sand band that follows the tide.

import * as THREE from 'three';
import { TILE, TILE_W, TILE_D, VEX } from './geo.js';
import { fbm } from './noise.js';
import { sample } from './land.js';

export const BASE_Y = -15 * VEX;

const C = {
  seabedShallow: new THREE.Color('#D9C7A0'),
  seabedDeep: new THREE.Color('#8E8467'),
  wetSand: new THREE.Color('#D8C39A'),
  beach: new THREE.Color('#EFDFBC'),
  sabkha: new THREE.Color('#E3DBC9'),
  salt: new THREE.Color('#F3EFE5'),
  dune: new THREE.Color('#E7CC97'),
  duneCrest: new THREE.Color('#EED6A6'),
  mud: new THREE.Color('#C9BB98'),
  mudDark: new THREE.Color('#A89A78'),
  prom: new THREE.Color('#DCD7CD'),
  sideTop: new THREE.Color('#D9C9A6'),
  sideMid: new THREE.Color('#BFAE8B'),
  sideLow: new THREE.Color('#8F8166'),
};

const tmp = new THREE.Color();

export function surfaceColour(sm, e, n, out) {
  const { h, s, flats, corniche, dunes, chan } = sm;
  if (h < 0) {
    out.copy(C.seabedShallow).lerp(C.seabedDeep, Math.min(1, -h / 7));
  } else if (s < 130) {
    out.copy(C.wetSand).lerp(C.beach, Math.min(1, h / 1.2));
  } else {
    const crust = Math.max(0, fbm(e / 140, n / 140, { seed: 77, octaves: 3 }));
    out.copy(C.sabkha).lerp(C.salt, Math.min(1, crust * 2.2));
    if (dunes > 0) {
      tmp.copy(C.dune).lerp(C.duneCrest, Math.min(1, Math.max(0, (h - 3) / 4)));
      out.lerp(tmp, dunes);
    }
  }
  if (flats > 0 && h > -0.6) {
    tmp.copy(C.mud).lerp(C.mudDark, Math.max(0, 1 - Math.min(chan, 3) / 3));
    out.lerp(tmp, flats * 0.85);
  }
  if (corniche > 0 && s > 8) out.lerp(C.prom, corniche * 0.8);
  return out;
}

export function buildTerrain(field) {
  const group = new THREE.Group();
  group.name = 'terrain';
  const { cols, rows, h, meta } = field;

  // Surface.
  const geo = new THREE.PlaneGeometry(TILE_W, TILE_D, cols - 1, rows - 1);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const colours = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  for (let k = 0; k < pos.count; k++) {
    // PlaneGeometry rows run from +y (north after rotation: -z) to -y.
    const i = k % cols;
    const j = Math.floor(k / cols);
    const e = TILE.west + (i / (cols - 1)) * TILE_W;
    const n = TILE.north - (j / (rows - 1)) * TILE_D;
    pos.setXYZ(k, e, h[j * cols + i] * VEX, -n);
    surfaceColour(meta[j * cols + i], e, n, c);
    colours[k * 3] = c.r;
    colours[k * 3 + 1] = c.g;
    colours[k * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  geo.computeVertexNormals();

  const uniforms = {
    uTide: { value: 0 },
    uContours: { value: 1 },
  };
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.96, metalness: 0 });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTide = uniforms.uTide;
    shader.uniforms.uContours = uniforms.uContours;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vH;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvH = position.y;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying float vH;
uniform float uTide;
uniform float uContours;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
{
  float hm = vH / ${VEX.toFixed(1)};
  // Wet sand just above the current water line.
  float wet = 1.0 - smoothstep(0.0, 0.35, hm - uTide / ${VEX.toFixed(1)});
  diffuseColor.rgb *= mix(1.0, 0.86, wet * step(uTide / ${VEX.toFixed(1)} - 0.05, hm));
  // Contour every modelled metre on land.
  float f = hm;
  float w = fwidth(f);
  float line = 1.0 - smoothstep(0.0, w * 1.2, abs(fract(f + 0.5) - 0.5));
  float major = 1.0 - smoothstep(0.0, w * 1.6, abs(fract(f / 5.0 + 0.5) - 0.5) * 5.0);
  float onLand = step(0.25, hm);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.32, 0.30, 0.26), uContours * onLand * max(line * 0.10, major * 0.18));
}`);
  };
  const surface = new THREE.Mesh(geo, mat);
  surface.name = 'terrain-surface';
  surface.receiveShadow = true;
  surface.castShadow = true;
  group.add(surface);

  // Cut sides.
  group.add(buildSides(field));

  return { group, surface, uniforms, material: mat };
}

function edgeSamples(field) {
  const { cols, rows, h } = field;
  const edges = [];
  const north = [];
  const south = [];
  const west = [];
  const east = [];
  for (let i = 0; i < cols; i++) {
    const e = TILE.west + (i / (cols - 1)) * TILE_W;
    north.push([e, -TILE.north, h[i]]);
    south.push([e, -TILE.south, h[(rows - 1) * cols + i]]);
  }
  for (let j = 0; j < rows; j++) {
    const n = TILE.north - (j / (rows - 1)) * TILE_D;
    west.push([TILE.west, -n, h[j * cols]]);
    east.push([TILE.east, -n, h[j * cols + cols - 1]]);
  }
  // Order each edge so triangles face outwards.
  edges.push({ pts: north, flip: false, normal: [0, 0, -1] });
  edges.push({ pts: south, flip: true, normal: [0, 0, 1] });
  edges.push({ pts: west, flip: false, normal: [-1, 0, 0] });
  edges.push({ pts: east, flip: true, normal: [1, 0, 0] });
  return edges;
}

export { edgeSamples };

function buildSides(field) {
  const positions = [];
  const colours = [];
  const normals = [];
  const index = [];
  const c = new THREE.Color();
  // Strata: a few horizontal bands so the cut reads as a section.
  const bands = [0, -2, -5, -9, -15];
  for (const edge of edgeSamples(field)) {
    for (const [x, z, hm] of edge.pts) {
      const top = hm * VEX;
      const ys = [top, ...bands.slice(1).map((b) => Math.min(top - 1, b * VEX))];
      ys[ys.length - 1] = BASE_Y;
      for (let b = 0; b < ys.length; b++) {
        positions.push(x, ys[b], z);
        normals.push(...edge.normal);
        const t = b / (ys.length - 1);
        c.copy(C.sideTop).lerp(C.sideMid, Math.min(1, t * 2)).lerp(C.sideLow, Math.max(0, t * 2 - 1));
        if (b % 2 === 1) c.multiplyScalar(0.94);
        colours.push(c.r, c.g, c.b);
      }
    }
  }
  // Index per edge.
  let offset = 0;
  const per = bands.length;
  for (const edge of edgeSamples(field)) {
    const count = edge.pts.length;
    for (let i = 0; i < count - 1; i++) {
      for (let b = 0; b < per - 1; b++) {
        const a = offset + i * per + b;
        const bb = offset + (i + 1) * per + b;
        const c1 = a + 1;
        const d = bb + 1;
        if (edge.flip) index.push(a, c1, bb, bb, c1, d);
        else index.push(a, bb, c1, bb, d, c1);
      }
    }
    offset += count * per;
  }
  // Bottom plate.
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  g.setIndex(index);
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(g, m);
  mesh.name = 'terrain-sides';
  return mesh;
}

/** Instanced low blocks for the town behind the corniche (schematic massing, not footprints). */
export function buildTown(field) {
  const blocks = [];
  let seed = 41;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  for (let e = -2900; e < -1350; e += 95) {
    for (let k = 0; k < 9; k++) {
      const sOff = 230 + k * 90;
      const n = shoreGuess(field, e) - sOff;
      if (rand() < 0.28) continue;
      const w = 34 + rand() * 30;
      const d = 30 + rand() * 30;
      const hgt = (5 + rand() * 9) * 2.2;
      blocks.push({ e: e + (rand() - 0.5) * 20, n, w, d, hgt });
    }
  }
  const geo = new THREE.BoxGeometry(1, 1, 1);
  geo.translate(0, 0.5, 0);
  const mat = new THREE.MeshStandardMaterial({ color: '#F4F0E8', roughness: 0.85 });
  const mesh = new THREE.InstancedMesh(geo, mat, blocks.length);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -0.08);
  blocks.forEach((b, i) => {
    const y = field.at(b.e, b.n) * VEX - 1;
    m.compose(new THREE.Vector3(b.e, y, -b.n), q, new THREE.Vector3(b.w, b.hgt, b.d));
    mesh.setMatrixAt(i, m);
  });
  mesh.name = 'town';
  return mesh;
}

function shoreGuess(field, e) {
  // Walk south from the tile edge until land rises above the datum.
  for (let n = 900; n > -900; n -= 10) if (field.at(e, n) > 0.5) return n;
  return 0;
}

/** Mangrove clusters along the tidal channel banks on the east flats. */
export function buildMangroves(field) {
  const pts = [];
  let seed = 7;
  const rand = () => {
    seed = (seed * 48271) % 2147483647;
    return seed / 2147483647;
  };
  for (let tries = 0; tries < 9000 && pts.length < 520; tries++) {
    const e = 1150 + rand() * 1700;
    const n = -1150 + rand() * 1050;
    const k = Math.min(field.meta.length - 1, idx(field, e, n));
    const sm = field.meta[k];
    if (sm.chan < 1.1 || sm.chan > 4.5) continue;
    if (sm.h < -0.3 || sm.h > 0.9) continue;
    // Clumped: keep more points where a low-frequency mask is high.
    if (fbm(e / 220, n / 220, { seed: 55, octaves: 2 }) < -0.05) continue;
    pts.push({ e, n, r: 9 + rand() * 13, tone: rand() });
  }
  const geo = new THREE.IcosahedronGeometry(1, 1);
  geo.scale(1, 0.62, 1);
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.9, flatShading: true });
  const mesh = new THREE.InstancedMesh(geo, mat, pts.length);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const col = new THREE.Color();
  pts.forEach((p, i) => {
    const y = Math.max(field.at(p.e, p.n), 0.2) * VEX + p.r * 0.35;
    m.compose(new THREE.Vector3(p.e, y, -p.n), q, new THREE.Vector3(p.r, p.r, p.r));
    mesh.setMatrixAt(i, m);
    mesh.setColorAt(i, col.set('#3D6A4C').lerp(new THREE.Color('#5E8A5A'), p.tone));
  });
  mesh.name = 'mangroves';
  return mesh;
}

function idx(field, e, n) {
  const i = Math.round(((e - TILE.west) / TILE_W) * (field.cols - 1));
  const j = Math.round(((TILE.north - n) / TILE_D) * (field.rows - 1));
  return j * field.cols + i;
}

/** Axis for the surroundings: 40 m lines across the tile edge, then steps that grow outwards. */
function axis(min, max, reach) {
  const inner = [];
  for (let v = min; v <= max + 1e-6; v += 40) inner.push(v);
  const lo = [];
  const hi = [];
  let step = 40;
  let a = min;
  let b = max;
  while (a > min - reach) {
    step *= 1.075;
    a -= step;
    b += step;
    lo.unshift(a);
    hi.push(b);
  }
  return [...lo, ...inner, ...hi];
}

export const WORLD_REACH = 85000;

/**
 * Low-detail land and seabed around the tile, out to the haze. It shares the
 * tile's grid lines along the seam and skips the tile itself.
 * Returns the mesh plus the ground height per vertex for the water.
 */
export function buildSurroundings(material) {
  const xs = axis(TILE.west, TILE.east, WORLD_REACH);
  const ns = axis(TILE.south, TILE.north, WORLD_REACH).reverse(); // north first
  const cols = xs.length;
  const rows = ns.length;
  const pos = new Float32Array(cols * rows * 3);
  const col = new Float32Array(cols * rows * 3);
  const c = new THREE.Color();
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const e = xs[i];
      const n = ns[j];
      const sm = sample(e, n);
      const k = (j * cols + i) * 3;
      pos[k] = e;
      pos[k + 1] = sm.h * VEX;
      pos[k + 2] = -n;
      surfaceColour(sm, e, n, c);
      col[k] = c.r;
      col[k + 1] = c.g;
      col[k + 2] = c.b;
    }
  }
  const index = [];
  const inside = (i, j) => xs[i] >= TILE.west - 1e-6 && xs[i] <= TILE.east + 1e-6 && ns[j] <= TILE.north + 1e-6 && ns[j] >= TILE.south - 1e-6;
  for (let j = 0; j < rows - 1; j++) {
    for (let i = 0; i < cols - 1; i++) {
      if (inside(i, j) && inside(i + 1, j + 1)) continue; // covered by the detailed tile
      const a = j * cols + i;
      const b = a + 1;
      const d = a + cols;
      const e = d + 1;
      index.push(a, d, b, b, d, e);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setIndex(index);
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, material);
  mesh.name = 'surroundings';
  mesh.receiveShadow = true;
  return mesh;
}
