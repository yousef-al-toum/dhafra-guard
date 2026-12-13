// Marine Watch overlay: an illustrative floating slick at a candidate sheen
// observation, the analyst's region around it, and a label. The slick shape is
// drawn for the scenario; it is not a mapped spill. An image alone cannot
// confirm oil.

import * as THREE from 'three';

const LEN = 300; // slick length along the drift (scene metres)
const WID = 90;
const DRIFT_DEG = 28; // drift direction, degrees from east toward north

const vertexShader = /* glsl */ `
varying vec2 vLocal;
varying vec3 vWorld;
void main() {
  vLocal = position.xz;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

const fragmentShader = /* glsl */ `
uniform float uTime;
uniform vec4 uBlobs[5]; // x, z centre (local), radius x, radius z
varying vec2 vLocal;
varying vec3 vWorld;
float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { s += a * noise(p); p *= 2.07; a *= 0.5; } return s; }
vec3 film(float ph) {
  // Thin-film interference approximated by phase-shifted cosines.
  return 0.5 + 0.5 * cos(6.28318 * (ph + vec3(0.0, 0.33, 0.67)));
}
void main() {
  vec2 p = vLocal;
  float t = uTime;
  vec2 q = p + vec2(fbm(p / 70.0 + t * 0.02), fbm(p / 70.0 - 3.1 + t * 0.015)) * 38.0;
  float field = 0.0;
  for (int i = 0; i < 5; i++) {
    vec2 d = (q - uBlobs[i].xy) / uBlobs[i].zw;
    field = max(field, 1.0 - dot(d, d));
  }
  float breathe = 0.06 * sin(t * 0.35) + 0.04 * sin(t * 0.23 + 1.7);
  float edge = field + (fbm(q / 26.0 + t * 0.03) - 0.5) * 0.55 + breathe;
  float mask = smoothstep(0.02, 0.32, edge);
  if (mask < 0.003) discard;
  float core = smoothstep(0.25, 0.75, edge);
  float rim = smoothstep(0.02, 0.16, edge) * (1.0 - smoothstep(0.16, 0.42, edge));
  vec3 v = normalize(cameraPosition - vWorld);
  float ph = fbm(q / 18.0 + t * 0.04) * 1.6 + v.y * 0.9 + edge * 1.3;
  vec3 iri = film(ph);
  vec3 col = mix(vec3(0.29, 0.275, 0.21), vec3(0.2, 0.19, 0.15), core);
  col = mix(col, iri * 0.85 + 0.1, rim * 0.75);
  // Streaks along the drift.
  col *= 0.9 + 0.2 * noise(vec2(q.x / 60.0, q.y / 6.0));
  float alpha = mask * mix(0.42, 0.58, core) + rim * 0.12;
  gl_FragColor = vec4(col, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** Build the overlay at local metres { e, n }. */
export function createSheen({ labels, onPick }) {
  const group = new THREE.Group();
  group.name = 'marine-watch';
  group.visible = false;
  const owned = [];
  const uniforms = {
    uTime: { value: 0 },
    uBlobs: {
      value: [
        new THREE.Vector4(-30, 0, 120, 40),
        new THREE.Vector4(80, -8, 55, 22),
        new THREE.Vector4(128, -18, 32, 15),
        new THREE.Vector4(-112, 12, 40, 20),
        new THREE.Vector4(160, -26, 18, 10),
      ],
    },
  };
  const geo = new THREE.PlaneGeometry(LEN * 1.6, WID * 2.6, 1, 1).rotateX(-Math.PI / 2);
  const mat = new THREE.ShaderMaterial({ uniforms, vertexShader, fragmentShader, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  owned.push(geo, mat);
  const slick = new THREE.Mesh(geo, mat);
  slick.renderOrder = 3;
  slick.rotation.y = (DRIFT_DEG * Math.PI) / 180;
  group.add(slick);

  // Analyst's region: a dashed coral ellipse around the whole slick.
  const pts = [];
  for (let i = 0; i <= 96; i++) {
    const a = (i / 96) * Math.PI * 2;
    pts.push(new THREE.Vector3(Math.cos(a) * LEN * 0.78, 0, Math.sin(a) * WID * 1.45));
  }
  const outlineGeo = new THREE.BufferGeometry().setFromPoints(pts);
  const outlineMat = new THREE.LineDashedMaterial({ color: '#FF7A6E', dashSize: 14, gapSize: 10, transparent: true, opacity: 0.95, depthWrite: false, depthTest: false });
  owned.push(outlineGeo, outlineMat);
  const outline = new THREE.Line(outlineGeo, outlineMat);
  outline.computeLineDistances();
  outline.renderOrder = 6;
  outline.rotation.y = slick.rotation.y;
  group.add(outline);

  // Invisible pick target over the region.
  const hitGeo = new THREE.CylinderGeometry(1, 1, 30, 24);
  const hitMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, colorWrite: false });
  owned.push(hitGeo, hitMat);
  const hit = new THREE.Mesh(hitGeo, hitMat);
  hit.scale.set(LEN * 0.78, 1, WID * 1.45);
  hit.rotation.y = slick.rotation.y;
  hit.userData = { kind: 'sheen', id: 'obs_005' };
  group.add(hit);

  const el = document.createElement('button');
  el.type = 'button';
  el.className = 'tw-tag sheen';
  el.textContent = 'Candidate sheen · needs sampling';
  el.setAttribute('aria-label', 'Candidate sheen, needs sampling. Show the Marine Watch drone feed');
  el.addEventListener('click', (ev) => {
    ev.stopPropagation();
    onPick?.({ kind: 'sheen', id: el.dataset.obs || 'obs_005' });
  });
  const anchor = new THREE.Vector3();
  let item = null;

  let level = 0;
  let centre = null;
  function place(e, n, obsId) {
    centre = { e, n };
    el.dataset.obs = obsId;
    hit.userData.id = obsId;
    group.position.set(e, level + 0.6, -n);
    anchor.set(e, level + 70, -n - WID * 1.4);
    if (!item) item = labels.add({ el, anchor, layer: 'marine' });
    group.visible = true;
  }
  function hide() {
    centre = null;
    group.visible = false;
    if (item) {
      labels.clear('marine');
      item = null;
    }
  }
  function setLevel(y) {
    level = y;
    group.position.y = y + 0.6;
    anchor.y = y + 70;
  }
  /** World-space ellipse for the water shader (flattens waves under the slick). */
  function waterMask() {
    if (!centre) return null;
    return { x: centre.e, z: -centre.n, rx: LEN * 0.55, rz: WID * 0.8, angle: slick.rotation.y };
  }
  return {
    group,
    hit,
    uniforms,
    place,
    hide,
    setLevel,
    waterMask,
    update: (t) => (uniforms.uTime.value = t),
    get placed() { return !!centre; },
    dispose: () => owned.forEach((o) => o.dispose()),
  };
}
