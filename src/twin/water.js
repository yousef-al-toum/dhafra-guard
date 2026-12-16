// Animated sea over the whole world. The water sits on the same grids as the
// land, so each vertex knows the modelled ground under it (depth) and its
// signed distance to the real coastline (for the shore break).
//
// Look: the Sentinel-2 mosaic gives the true colour of the shallows and the
// sand shelves, seen through the surface; two layers of scrolling procedural
// ripples plus a slow swell give the normals; Fresnel reflects the HDRI sky;
// the sun leaves a glint; foam lines run in to the beach and wash at the edge.
// Nothing here is measured bathymetry.

import * as THREE from 'three';
import { VEX } from './geo.js';

const vertexShader = /* glsl */ `
uniform float uLevel;
attribute float aGround;
attribute vec2 aSat;
attribute float aShore;
varying vec3 vWorld;
varying float vGround;
varying float vFogDepth;
varying vec2 vSat;
varying float vShore;
void main() {
  vec3 p = vec3(position.x, uLevel, position.z);
  vGround = aGround;
  vSat = aSat;
  vShore = aShore;
  vec4 wp = modelMatrix * vec4(p, 1.0);
  vWorld = wp.xyz;
  vec4 mv = viewMatrix * wp;
  vFogDepth = -mv.z;
  gl_Position = projectionMatrix * mv;
}`;

const fragmentShader = /* glsl */ `
uniform float uTime;
uniform float uLevel;
uniform vec3 uSun;
uniform vec3 uShallow;
uniform vec3 uMid;
uniform vec3 uDeep;
uniform vec3 uSky;
uniform sampler2D uSat;
uniform float uEsri;
uniform float uSatOn;
uniform sampler2D uEnv;
uniform float uEnvOn;
uniform vec4 uSlick;
uniform float uSlickA;
uniform vec3 uFogColor;
uniform float uFogNear;
uniform float uFogFar;
varying vec3 vWorld;
varying float vGround;
varying float vFogDepth;
varying vec2 vSat;
varying float vShore;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
// Value noise with analytic derivatives: returns (value, d/dx, d/dy).
vec3 noised(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  vec2 du = 6.0 * f * (1.0 - f);
  float a = hash(i);
  float b = hash(i + vec2(1.0, 0.0));
  float c = hash(i + vec2(0.0, 1.0));
  float d = hash(i + vec2(1.0, 1.0));
  float k1 = b - a;
  float k2 = c - a;
  float k4 = a - b - c + d;
  return vec3(a + k1 * u.x + k2 * u.y + k4 * u.x * u.y, du * vec2(k1 + k4 * u.y, k2 + k4 * u.x));
}

// Slope of a few long directional swells (analytic derivatives of sines).
vec2 swell(vec2 p, float t) {
  vec2 g = vec2(0.0);
  vec4 w[4];
  w[0] = vec4(normalize(vec2(0.3, 1.0)), 140.0, 0.55);
  w[1] = vec4(normalize(vec2(-0.6, 1.0)), 83.0, 0.35);
  w[2] = vec4(normalize(vec2(0.9, 0.5)), 47.0, 0.22);
  w[3] = vec4(normalize(vec2(-0.1, -1.0)), 29.0, 0.12);
  for (int i = 0; i < 4; i++) {
    float k = 6.2831 / w[i].z;
    float ph = dot(w[i].xy, p) * k + t * sqrt(9.8 * k) * 1.6;
    g += cos(ph) * w[i].w * k * w[i].xy;
  }
  return g;
}

// Two layers of ripples drifting in different directions.
vec2 ripples(vec2 p, float t, float px) {
  // px: metres per screen pixel; layers finer than a few pixels fade out (no sparkle).
  float ka = 1.0 - smoothstep(1.5, 4.0, px / 9.0 * 4.0);
  float kb = 1.0 - smoothstep(1.5, 4.0, px / 4.3 * 4.0);
  vec3 a = noised(p / 9.0 + vec2(t * 0.11, t * 0.07));
  vec3 b = noised(mat2(0.8, -0.6, 0.6, 0.8) * p / 4.3 - vec2(t * 0.05, t * 0.16));
  vec3 c = noised(p / 23.0 + vec2(-t * 0.04, t * 0.03));
  return a.yz / 9.0 * 0.9 * ka + b.yz / 4.3 * 0.5 * kb + c.yz / 23.0 * 1.2;
}

vec3 envSample(vec3 d) {
  vec2 uv = vec2(atan(d.z, d.x) / 6.28318 + 0.5, asin(clamp(d.y, -1.0, 1.0)) / 3.14159 + 0.5);
  return texture2D(uEnv, uv).rgb;
}

void main() {
  float depthM = (uLevel - vGround) / ${VEX.toFixed(1)};
  if (depthM < -0.02) discard;
  float dist = vFogDepth;
  float near = 1.0 - smoothstep(2500.0, 16000.0, dist);
  float close = 1.0 - smoothstep(300.0, 3500.0, dist);
  float t = uTime;

  float px = length(fwidth(vWorld.xz));
  vec2 g = swell(vWorld.xz, t) * 0.2 * near + ripples(vWorld.xz, t, px) * 1.7 * close;
  // Calmer in very shallow water, and glassy under a floating slick.
  g *= 0.35 + 0.65 * smoothstep(0.0, 0.8, depthM);
  float slick = 0.0;
  if (uSlick.z > 0.0) {
    vec2 sd = vWorld.xz - uSlick.xy;
    float ca = cos(uSlickA), sa = sin(uSlickA);
    sd = vec2(ca * sd.x - sa * sd.y, sa * sd.x + ca * sd.y) / uSlick.zw;
    slick = 1.0 - smoothstep(0.5, 1.0, length(sd));
  }
  g *= 1.0 - 0.85 * slick;
  vec3 n = normalize(vec3(-g.x, 1.0, -g.y));
  vec3 v = normalize(cameraPosition - vWorld);

  // Body colour: imagery where we have it, else a depth tint.
  vec3 tint = mix(uShallow, uMid, smoothstep(0.0, 1.8, depthM));
  tint = mix(tint, uDeep, smoothstep(1.6, 7.0, depthM));
  vec2 su = vSat;
  float inside = smoothstep(0.0, 0.09, min(min(su.x, 1.0 - su.x), min(su.y, 1.0 - su.y))) * uSatOn;
  vec3 sat = texture2D(uSat, clamp(su + g * 0.0015, 0.0, 1.0)).rgb;
  sat = pow(sat, vec3(1.1)) * 1.05;
  // Detailed imagery has darker, busier water: lean more on the modelled tint so the edge of the imagery never shows.
  sat = mix(sat, mix(uShallow, uMid, smoothstep(0.0, 3.0, depthM)), 0.3 + 0.45 * uEsri);
  // Where the tide has covered dry ground the imagery shows sand: tint it as shallow water.
  float wasLand = smoothstep(-10.0, 30.0, vShore);
  vec3 seen = mix(sat, mix(sat * vec3(0.72, 0.9, 0.92), uShallow, 0.35), wasLand);
  vec3 body = mix(tint, seen, inside);
  // Absorption with depth.
  body *= mix(vec3(1.0), vec3(0.7, 0.86, 0.9), smoothstep(0.5, 6.0, depthM) * (1.0 - inside * 0.6));

  // Fresnel reflection of the sky.
  float fres = 0.02 + 0.98 * pow(1.0 - max(dot(n, v), 0.0), 5.0);
  vec3 r = reflect(-v, n);
  r.y = abs(r.y);
  vec3 sky = mix(uSky, envSample(r), uEnvOn);
  vec3 col = mix(body, sky, clamp(fres * 0.9, 0.0, 1.0));
  // Sun glint.
  vec3 hdir = normalize(uSun + v);
  float spec = pow(max(dot(n, hdir), 0.0), 520.0) * 3.2 + pow(max(dot(n, hdir), 0.0), 60.0) * 0.12;
  col += vec3(1.0, 0.95, 0.86) * spec * near * (1.0 - 0.6 * slick);

  // Shore break: wave lines running in to the beach, broken up along the shore.
  float off = max(0.0, -vShore);
  float wave = 0.0;
  if (off < 110.0 && depthM < 1.4) {
    float phase = off / 26.0 + t * 0.3;
    float line = fract(phase);
    float crest = smoothstep(0.0, 0.035, line) * (1.0 - smoothstep(0.035, 0.15, line));
    float broken = smoothstep(0.45, 0.8, noised(vWorld.xz / 17.0 + vec2(floor(phase) * 7.31, t * 0.06)).x);
    wave = crest * broken * (1.0 - smoothstep(30.0, 110.0, off)) * smoothstep(2.0, 10.0, off) * (1.0 - smoothstep(0.6, 1.4, depthM));
  }
  float wash = (1.0 - smoothstep(0.0, 0.14, depthM));
  float lace = smoothstep(0.45, 0.8, noised(vWorld.xz / 6.0 + vec2(t * 0.2, -t * 0.13)).x);
  float foam = max(wave * 0.6, wash * (0.45 + 0.55 * lace) * (0.7 + 0.3 * sin(t * 1.1 + vWorld.x * 0.013 + vWorld.z * 0.011)));
  col = mix(col, vec3(0.97, 0.98, 0.97), clamp(foam, 0.0, 1.0) * close * 0.9);

  float alpha = mix(0.45, 0.94, smoothstep(0.0, 1.6, depthM));
  alpha = max(alpha, foam * close * 0.85);
  alpha = max(alpha, fres * 0.8);

  float fog = smoothstep(uFogNear, uFogFar, dist);
  col = mix(col, uFogColor, fog);
  alpha = mix(alpha, 1.0, fog);
  gl_FragColor = vec4(col, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** Water sharing the land grids: `sources` are land geometries (positions in scene units). */
export function buildWater(sources, fog, sunDir) {
  const uniforms = {
    uTime: { value: 0 },
    uLevel: { value: 0 },
    uSun: { value: (sunDir ?? new THREE.Vector3(-0.45, 0.62, 0.64)).clone().normalize() },
    uShallow: { value: new THREE.Color('#8CCFBC') },
    uMid: { value: new THREE.Color('#4FA8A0') },
    uDeep: { value: new THREE.Color('#277C84') },
    uSky: { value: new THREE.Color('#BFD9E0') },
    uSat: { value: null },
    uEsri: { value: 0 },
    uSatOn: { value: 0 },
    uEnv: { value: null },
    uEnvOn: { value: 0 },
    uSlick: { value: new THREE.Vector4(0, 0, 0, 1) },
    uSlickA: { value: 0 },
    uFogColor: { value: fog.color },
    uFogNear: { value: fog.near },
    uFogFar: { value: fog.far },
  };
  const material = new THREE.ShaderMaterial({ uniforms, vertexShader, fragmentShader, transparent: true, depthWrite: false });
  const group = new THREE.Group();
  group.name = 'water';
  for (const src of sources) {
    const geo = new THREE.BufferGeometry();
    const p = src.attributes.position;
    const ground = new Float32Array(p.count);
    for (let i = 0; i < p.count; i++) ground[i] = p.getY(i);
    geo.setAttribute('position', p.clone());
    geo.setAttribute('aGround', new THREE.BufferAttribute(ground, 1));
    geo.setAttribute('aSat', src.attributes.aSat);
    geo.setAttribute('aShore', src.attributes.aShore);
    geo.setIndex(src.index.clone());
    // Water sits at the tide level; give culling a bounding volume that includes it.
    geo.computeBoundingSphere();
    geo.boundingSphere.radius += 200;
    const mesh = new THREE.Mesh(geo, material);
    mesh.renderOrder = 2;
    mesh.frustumCulled = false;
    group.add(mesh);
  }
  return { group, uniforms, dispose: () => material.dispose() };
}
