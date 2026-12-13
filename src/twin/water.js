// Animated water over the whole world: depth tint, shoreline foam, shimmer
// and haze. Depth comes from the modelled ground under each water vertex
// (the same grids as the land), so the tint follows the modelled seabed.
// Nothing here is measured bathymetry.

import * as THREE from 'three';
import { VEX } from './geo.js';

const vertexShader = /* glsl */ `
uniform float uLevel;
attribute float aGround;
varying vec3 vWorld;
varying float vGround;
varying float vFogDepth;
void main() {
  vec3 p = vec3(position.x, uLevel, position.z);
  vGround = aGround;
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
uniform vec3 uFogColor;
uniform float uFogNear;
uniform float uFogFar;
varying vec3 vWorld;
varying float vGround;
varying float vFogDepth;

// Directional swell slopes (analytic derivatives of a few sines).
vec2 slope(vec2 p, float t) {
  vec2 g = vec2(0.0);
  vec4 w[5];
  w[0] = vec4(normalize(vec2(0.25, 1.0)), 180.0, 0.70);
  w[1] = vec4(normalize(vec2(-0.5, 1.0)), 110.0, 0.45);
  w[2] = vec4(normalize(vec2(0.9, 0.6)), 64.0, 0.28);
  w[3] = vec4(normalize(vec2(-0.2, -1.0)), 37.0, 0.16);
  w[4] = vec4(normalize(vec2(0.7, -0.4)), 19.0, 0.08);
  for (int i = 0; i < 5; i++) {
    float k = 6.2831 / w[i].z;
    float ph = dot(w[i].xy, p) * k + t * sqrt(9.8 * k) * 2.2;
    g += cos(ph) * w[i].w * k * w[i].xy;
  }
  return g;
}

void main() {
  float depthM = (uLevel - vGround) / ${VEX.toFixed(1)};
  if (depthM < -0.02) discard;
  float dist = vFogDepth;
  // Ripples fade with distance so far water does not shimmer into noise.
  float near = 1.0 - smoothstep(2500.0, 14000.0, dist);
  vec2 g = slope(vWorld.xz, uTime) * near;
  vec3 n = normalize(vec3(-g.x, 1.0, -g.y));
  vec3 v = normalize(cameraPosition - vWorld);

  vec3 col = mix(uShallow, uMid, smoothstep(0.0, 1.6, depthM));
  col = mix(col, uDeep, smoothstep(1.4, 9.0, depthM));

  float fres = pow(1.0 - max(dot(n, v), 0.0), 4.0);
  col = mix(col, uSky, fres * 0.32);
  float spec = pow(max(dot(reflect(-uSun, n), v), 0.0), 220.0);
  col += vec3(1.0, 0.97, 0.9) * spec * 0.6 * near;

  float band = (1.0 - smoothstep(0.0, 0.22, depthM)) * near;
  float pulse = 0.6 + 0.4 * sin(uTime * 1.2 + vWorld.x * 0.02 + vWorld.z * 0.015);
  col = mix(col, vec3(0.98, 0.98, 0.96), band * pulse * 0.55);

  float alpha = mix(0.38, 0.95, smoothstep(0.0, 2.2, depthM));
  alpha = max(alpha, band * 0.6);

  float fog = smoothstep(uFogNear, uFogFar, dist);
  col = mix(col, uFogColor, fog);
  alpha = mix(alpha, 1.0, fog);
  gl_FragColor = vec4(col, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** Water sharing the land grids: `sources` are land geometries (positions in scene units). */
export function buildWater(sources, fog) {
  const uniforms = {
    uTime: { value: 0 },
    uLevel: { value: 0 },
    uSun: { value: new THREE.Vector3(-0.45, 0.62, 0.64).normalize() },
    uShallow: { value: new THREE.Color('#8FDCD2') },
    uMid: { value: new THREE.Color('#3FA7B5') },
    uDeep: { value: new THREE.Color('#0E5A68') },
    uSky: { value: new THREE.Color('#BFD9E0') },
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
    geo.setIndex(src.index.clone());
    // Water sits at the tide level; give culling a bounding volume that includes it.
    geo.computeBoundingSphere();
    geo.boundingSphere.radius += 200;
    const mesh = new THREE.Mesh(geo, material);
    mesh.renderOrder = 2;
    mesh.frustumCulled = false;
    group.add(mesh);
  }
  return { group, uniforms, dispose: () => {} };
}
