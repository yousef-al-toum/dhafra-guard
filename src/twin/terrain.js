// Terrain tile: Sentinel-2 colour draped over the modelled ground, PBR sand
// detail up close, a wet-sand band that follows the tide, and cut sides.

import * as THREE from 'three';
import { TILE, TILE_W, TILE_D, VEX, satUV } from './geo.js';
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

/** Ground texture uniforms shared by the tile and the surroundings. */
export function groundUniforms() {
  return {
    uTide: { value: 0 },
    uSat: { value: null },
    uEsri: { value: 0 },
    uSatOn: { value: 0 },
    uDetailOn: { value: 0 },
    uBeach: { value: null },
    uBeachN: { value: null },
    uCoast: { value: null },
    uCoastN: { value: null },
    uRipN: { value: null },
  };
}

/**
 * Ground material: Sentinel-2 colour from far away, tiled PBR sand up close,
 * a wet band that follows the tide, and ripple normals. Vertex colours are the
 * fallback outside the imagery or when textures are missing.
 */
export function groundMaterial(uniforms) {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0, envMapIntensity: 0.4 });
  const V = VEX.toFixed(1);
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
attribute vec2 aSat;
attribute float aShore;
varying vec2 vSat;
varying float vShore;
varying vec3 vWPos;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vSat = aSat;
vShore = aShore;
vWPos = (modelMatrix * vec4(position, 1.0)).xyz;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec2 vSat;
varying float vShore;
varying vec3 vWPos;
uniform float uTide;
uniform sampler2D uSat;
uniform float uEsri;
uniform float uSatOn;
uniform float uDetailOn;
uniform sampler2D uBeach;
uniform sampler2D uBeachN;
uniform sampler2D uCoast;
uniform sampler2D uCoastN;
uniform sampler2D uRipN;
float gWet;
float gNear;
float gHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float gNoise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(gHash(i), gHash(i + vec2(1.0, 0.0)), f.x), mix(gHash(i + vec2(0.0, 1.0)), gHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
mat2 gRot(float a) { float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }
float gLum(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
{
  vec2 wp = vWPos.xz;
  float dist = length(vWPos - cameraPosition);
  gNear = (1.0 - smoothstep(600.0, 5200.0, dist)) * uDetailOn;
  // Satellite base colour, faded out at the edge of the mosaic.
  vec2 su = vSat;
  float inside = smoothstep(0.0, 0.06, min(min(su.x, 1.0 - su.x), min(su.y, 1.0 - su.y)));
  vec3 sat = texture2D(uSat, clamp(su, 0.0, 1.0)).rgb;
  // The mosaic is bright and hazy: pull the levels down and add a little colour.
  sat = mix(pow(sat, vec3(1.7)) * 0.74, pow(sat, vec3(1.15)) * 0.92, uEsri);
  sat = mix(vec3(gLum(sat)), sat, 1.05);
  // On land, imagery pixels that show water (thin breakwaters, 10 m pixels) fall back to sand.
  float waterish = smoothstep(0.0, 0.04, sat.b - sat.r) * (1.0 - smoothstep(0.12, 0.3, gLum(sat)));
  float onLand = smoothstep(-2.0, 8.0, vShore);
  vec3 base = mix(diffuseColor.rgb, sat, inside * uSatOn * (1.0 - waterish * onLand));
  // Macro variation so tiling never lines up.
  float macro = gNoise(wp / 420.0) * 0.6 + gNoise(wp / 97.0) * 0.4;
  float land = smoothstep(4.0, 60.0, vShore);
  float inland = smoothstep(160.0, 520.0, vShore);
  vec3 tb = texture2D(uBeach, wp / 30.0).rgb * 0.6 + texture2D(uBeach, gRot(0.7) * wp / 71.0).rgb * 0.4;
  vec3 tc = texture2D(uCoast, wp / 19.0).rgb * 0.55 + texture2D(uCoast, gRot(-1.1) * wp / 53.0).rgb * 0.45;
  vec3 ta = texture2D(uBeach, gRot(2.1) * wp / 13.0).rgb;
  // Texture colour scaled to the imagery brightness, so it reads as real sand up close.
  float sl = gLum(base);
  vec3 sandB = tb / 0.2438 * sl * vec3(1.06, 1.0, 0.9);
  vec3 sandC = tc / 0.1804 * sl;
  vec3 sand = mix(sandB, mix(sandB, sandC, 0.6 + 0.4 * macro), inland);
  sand *= 0.85 + 0.3 * pow(gLum(ta) / 0.2438, 2.0) * 0.5;
  base = mix(base, sand, gNear * 0.65 * land);
  base *= mix(1.0, 0.86 + 0.24 * macro, gNear * 0.7 * land);
  // Wet sand just above the water line and darker sand under it.
  float hm = vWPos.y / ${V};
  float tide = uTide / ${V};
  float above = hm - tide;
  gWet = (1.0 - smoothstep(0.0, 0.32, above)) * step(-0.05, above);
  float under = 1.0 - smoothstep(-0.05, 0.0, above);
  base *= mix(1.0, 0.7, gWet);
  base = mix(base, base * vec3(0.78, 0.86, 0.88), under);
  diffuseColor.rgb = base;
}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = mix(roughnessFactor, 0.32, gWet);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
{
  vec2 wp = vWPos.xz;
  vec2 t1 = texture2D(uBeachN, wp / 30.0).xy * 2.0 - 1.0;
  vec2 t2 = texture2D(uRipN, gRot(0.45) * wp / 22.0).xy * 2.0 - 1.0;
  vec2 t3 = texture2D(uCoastN, wp / 19.0).xy * 2.0 - 1.0;
  float inland = smoothstep(160.0, 520.0, vShore);
  float duneK = smoothstep(1800.0, 3200.0, vShore);
  vec2 p = mix(t1 * 0.9 + t2 * 0.5, t3 * 0.8, inland) + t2 * duneK * 0.9;
  p *= gNear * (1.0 - gWet * 0.6);
  vec3 pw = vec3(p.x, 0.0, p.y);
  normal = normalize(normal + (viewMatrix * vec4(pw, 0.0)).xyz * 1.4);
}`);
  };
  return mat;
}

/** Per-vertex satellite UV and signed shore distance for a ground geometry. */
export function addGroundAttributes(geo, samples) {
  const count = geo.attributes.position.count;
  const sat = new Float32Array(count * 2);
  const shore = new Float32Array(count);
  for (let k = 0; k < count; k++) {
    const { e, n, s } = samples(k);
    const [u, v] = satUV(e, n);
    sat[k * 2] = u;
    sat[k * 2 + 1] = v;
    shore[k] = s;
  }
  geo.setAttribute('aSat', new THREE.BufferAttribute(sat, 2));
  geo.setAttribute('aShore', new THREE.BufferAttribute(shore, 1));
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
  addGroundAttributes(geo, (k) => {
    const i = k % cols;
    const j = Math.floor(k / cols);
    return { e: TILE.west + (i / (cols - 1)) * TILE_W, n: TILE.north - (j / (rows - 1)) * TILE_D, s: meta[j * cols + i].s };
  });
  geo.computeVertexNormals();

  const uniforms = groundUniforms();
  const mat = groundMaterial(uniforms);
  const surface = new THREE.Mesh(geo, mat);
  surface.name = 'terrain-surface';
  surface.receiveShadow = true;
  surface.castShadow = false; // flat ground: shadows from props only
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
  const shore = new Float32Array(cols * rows);
  const c = new THREE.Color();
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const e = xs[i];
      const n = ns[j];
      const sm = sample(e, n);
      shore[j * cols + i] = sm.s;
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
  addGroundAttributes(geo, (k) => ({ e: xs[k % cols], n: ns[Math.floor(k / cols)], s: shore[k] }));
  geo.setIndex(index);
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, material);
  mesh.name = 'surroundings';
  mesh.receiveShadow = true;
  return mesh;
}
