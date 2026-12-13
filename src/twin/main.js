// Dhafra Guard coastal twin: bootstraps the scene, the UI and the live overlays.

import * as THREE from 'three';
import { OrbitControls } from '../../vendor/three/OrbitControls.js';
import { load, getState, subscribe } from '../ui/persist.js';
import { lockupHtml } from '../brand/logo.js';
import { ACTIVE_TASK_STATUSES } from '../domain/lifecycle.js';
import { TILE, VEX } from './geo.js';
import { TIDES } from './land.js';
import { buildHeightField } from './heightfield.js';
import { buildTerrain, buildTown, buildMangroves, buildSurroundings } from './terrain.js';
import { buildSky, HORIZON } from './sky.js';
import { createAmbient } from './ambient.js';
import { buildWater } from './water.js';
import { createLabels } from './labels.js';
import { createOverlays, BAND, humanStatus, caseBand } from './overlays.js';
import { createDrone } from './drone.js';
import { presets, createFlyer } from './camera.js';

const $ = (sel) => document.querySelector(sel);
const params = new URLSearchParams(location.search);
const embedded = params.get('embed') === '1';
if (embedded) document.body.classList.add('is-embed');

const brand = $('#tw-brand');
if (brand) brand.innerHTML = lockupHtml({ size: 28, tone: 'dark', sub: 'Coastal twin' });

const stage = $('#tw-stage');
const canvasHost = $('#tw-canvas');
const card = $('#tw-card');
const about = $('#tw-about');

$('#tw-about-open')?.addEventListener('click', () => about.showModal());
$('#tw-about-close')?.addEventListener('click', () => about.close());

function webglAvailable() {
  if (params.get('webgl') === '0') return false;
  try {
    const c = document.createElement('canvas');
    return !!c.getContext('webgl2');
  } catch {
    return false;
  }
}

function showFallback(reason) {
  document.body.classList.add('no-webgl');
  const fb = $('#tw-fallback');
  fb.hidden = false;
  if (reason) fb.querySelector('[data-reason]').textContent = reason;
}

if (!webglAvailable()) {
  showFallback('This browser or device did not provide WebGL 2.');
} else {
  try {
    start();
  } catch (err) {
    console.warn('Coastal twin could not start', err);
    showFallback('The 3D view could not start on this device.');
  }
}

function start() {
  load();
  const reducedQuery = matchMedia('(prefers-reduced-motion: reduce)');
  let reduced = reducedQuery.matches;

  // ---------- renderer, scene, camera ----------
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false; // the shadow casters are static
  renderer.domElement.setAttribute('aria-label', 'Interactive 3D model of the Al Mirfa coast. Use the view buttons, or drag to orbit and scroll to zoom.');
  renderer.domElement.setAttribute('role', 'img');
  canvasHost.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(32, 1, 10, 200000);
  scene.background = HORIZON;
  scene.fog = new THREE.Fog(HORIZON, 9000, 62000);

  const sunDir = new THREE.Vector3(-0.45, 0.62, 0.64).normalize();
  scene.add(buildSky(sunDir));
  scene.add(new THREE.HemisphereLight('#F2F6F6', '#CDBB94', 1.35));
  const sun = new THREE.DirectionalLight('#FFF1DA', 2.6);
  sun.position.copy(sunDir).multiplyScalar(7000).add(new THREE.Vector3(0, 0, 200));
  sun.target.position.set(0, 0, 200);
  // Soft shadows on the detailed tile only.
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -4300, right: 4300, top: 3600, bottom: -3600, near: 1000, far: 14000 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 2;
  sun.shadow.radius = 3;
  scene.add(sun, sun.target);

  // ---------- model ----------
  const field = buildHeightField();
  const terrain = buildTerrain(field);
  scene.add(terrain.group);
  const surroundings = buildSurroundings(terrain.material);
  scene.add(surroundings);
  const town = buildTown(field);
  const mangroves = buildMangroves(field);
  for (const m of [town, mangroves]) {
    m.castShadow = true;
    m.receiveShadow = true;
  }
  scene.add(town, mangroves);
  const water = buildWater([terrain.surface.geometry, surroundings.geometry], scene.fog);
  scene.add(water.group);
  const ambient = createAmbient();
  scene.add(ambient.group);
  renderer.shadowMap.needsUpdate = true;

  // ---------- overlays ----------
  const labels = createLabels($('#tw-labels'));
  const overlays = createOverlays({ field, labels, onPick: (p) => openCard(p) });
  scene.add(overlays.root);
  const drone = createDrone({ field, labels });
  scene.add(drone.group);

  const layers = { zones: true, cases: true, observations: true, crews: true, drone: true, labels: true };
  const layerOn = (name) => layers.labels && layers[name] !== false;

  // ---------- controls ----------
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.maxPolarAngle = 1.4;
  controls.minDistance = 260;
  controls.maxDistance = 14000;
  controls.zoomSpeed = 0.9;
  controls.rotateSpeed = 0.6;
  const flyer = createFlyer(camera, controls);
  const views = presets();
  flyer.flyTo(views.overview, { instant: true });

  let dirty = true;
  controls.addEventListener('change', () => {
    // Keep the orbit target over the tile.
    controls.target.x = THREE.MathUtils.clamp(controls.target.x, TILE.west, TILE.east);
    controls.target.z = THREE.MathUtils.clamp(controls.target.z, -TILE.north, -TILE.south);
    dirty = true;
  });
  controls.addEventListener('start', () => flyer.cancel());

  // ---------- tide ----------
  const tideInput = $('#tw-tide');
  let tideIndex = 1;
  let levelM = TIDES[tideIndex].level;
  let targetM = levelM;
  function applyLevel(m) {
    const y = m * VEX;
    water.uniforms.uLevel.value = y;
    terrain.uniforms.uTide.value = y;
    overlays.setLevel(y);
    drone.setLevel(y);
    ambient.setLevel(y);
    dirty = true;
  }
  function setTide(i) {
    tideIndex = i;
    targetM = TIDES[i].level;
    if (reduced) {
      levelM = targetM;
      applyLevel(levelM);
    }
    tideInput.value = String(i);
    tideInput.setAttribute('aria-valuetext', `${TIDES[i].label} tide`);
    $('#tw-tide-now').textContent = `${TIDES[i].label} tide`;
    document.querySelectorAll('[data-tide]').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.tide) === i)));
    renderFloodList();
  }
  tideInput.addEventListener('input', () => setTide(Number(tideInput.value)));
  document.querySelectorAll('[data-tide]').forEach((b) => b.addEventListener('click', () => setTide(Number(b.dataset.tide))));

  function renderFloodList() {
    const list = $('#tw-flood');
    const report = overlays.floodReport(TIDES[tideIndex].level);
    list.replaceChildren(
      ...report.map((r) => {
        const li = document.createElement('li');
        li.dataset.flood = r.key;
        const name = document.createElement('span');
        name.textContent = r.zone.name;
        const st = document.createElement('b');
        st.textContent = r.text;
        li.append(name, st);
        return li;
      }),
    );
  }

  // ---------- state ----------
  function rebuild(state) {
    overlays.build(state);
    overlays.setLevel(levelM * VEX);
    const beach = state?.zones?.find((z) => z.id === 'zn_mirfa_public_beach') ?? state?.zones?.[0];
    drone.setZone(beach ?? null);
    renderFloodList();
    if (card.dataset.kind) openCard({ kind: card.dataset.kind, id: card.dataset.id }, { quiet: true });
    dirty = true;
  }
  rebuild(getState());
  applyLevel(levelM);
  const unsubscribe = subscribe((s) => rebuild(s));

  // ---------- views ----------
  document.querySelectorAll('[data-view]').forEach((b) =>
    b.addEventListener('click', () => {
      const v = views[b.dataset.view];
      if (!v) return;
      flyer.flyTo(v, { instant: reduced });
      document.querySelectorAll('[data-view]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      dirty = true;
    }),
  );

  // ---------- layers ----------
  document.querySelectorAll('[data-layer]').forEach((input) =>
    input.addEventListener('change', () => {
      layers[input.dataset.layer] = input.checked;
      applyLayers();
    }),
  );
  function applyLayers() {
    overlays.groups.zones.visible = layers.zones;
    overlays.groups.cases.visible = layers.cases;
    overlays.groups.observations.visible = layers.observations;
    overlays.groups.crews.visible = layers.crews;
    drone.group.visible = layers.drone && drone.total > 0;
    stage.classList.toggle('labels-off', !layers.labels);
    dirty = true;
  }
  applyLayers();

  // ---------- side card ----------
  const linkTarget = embedded ? ' target="_top"' : '';
  function esc(t) {
    return String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  }
  function openCard({ kind, id }, { quiet = false } = {}) {
    const s = getState();
    const zoneName = (zid) => s.zones.find((z) => z.id === zid)?.name ?? 'Unknown zone';
    let html = '';
    if (kind === 'case') {
      const k = s.cases.find((c) => c.id === id);
      if (!k) return closeCard();
      const band = caseBand(k);
      html = `<p class="tw-card-kicker">Case</p><h2 tabindex="-1">${esc(k.ref)}</h2>
        <dl><dt>Zone</dt><dd>${esc(zoneName(k.zoneId))}</dd>
        <dt>Status</dt><dd>${esc(humanStatus(k.status))}</dd>
        <dt>Priority</dt><dd><span class="tw-band band-${esc((band || 'none').toLowerCase())}">${esc(BAND[band]?.label ?? 'Not set')}</span></dd></dl>
        <a class="tw-card-link" href="index.html#/cases/${encodeURIComponent(k.id)}"${linkTarget}>Open case</a>`;
    } else if (kind === 'observation') {
      const o = s.observations.find((x) => x.id === id);
      if (!o) return closeCard();
      html = `<p class="tw-card-kicker">Observation</p><h2 tabindex="-1">${esc(o.title || o.id)}</h2>
        <dl><dt>Reference</dt><dd>${esc(o.id)}</dd>
        <dt>Zone</dt><dd>${esc(zoneName(o.zoneId))}</dd>
        <dt>Status</dt><dd>${esc(humanStatus(o.status))}</dd></dl>
        <a class="tw-card-link" href="index.html#/observations/${encodeURIComponent(o.id)}"${linkTarget}>Open observation</a>`;
    } else if (kind === 'crew') {
      const c = s.crews.find((x) => x.id === id);
      if (!c) return closeCard();
      const active = (s.tasks ?? []).filter((t) => t.crewId === c.id && ACTIVE_TASK_STATUSES.includes(t.status)).length;
      html = `<p class="tw-card-kicker">Crew base</p><h2 tabindex="-1">${esc(c.name)}</h2>
        <dl><dt>Shift</dt><dd>${c.onShift ? 'On shift' : 'Off shift'}</dd>
        <dt>Active tasks</dt><dd>${active} of ${esc(c.capacity)}</dd></dl>`;
    } else return;
    card.innerHTML = `<button type="button" class="tw-card-close" aria-label="Close details">&times;</button>${html}`;
    card.dataset.kind = kind;
    card.dataset.id = id;
    card.hidden = false;
    card.querySelector('.tw-card-close').addEventListener('click', closeCard);
    if (!quiet) card.querySelector('h2').focus?.();
  }
  function closeCard() {
    card.hidden = true;
    delete card.dataset.kind;
    delete card.dataset.id;
  }
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !card.hidden) closeCard();
  });

  // ---------- picking ----------
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  let down = null;
  function visibleChain(o) {
    for (let x = o; x; x = x.parent) if (!x.visible) return false;
    return true;
  }
  function pickAt(ev) {
    const r = renderer.domElement.getBoundingClientRect();
    ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hits = ray.intersectObjects(overlays.pickables.filter(visibleChain), false);
    return hits[0]?.object.userData ?? null;
  }
  renderer.domElement.addEventListener('pointerdown', (ev) => (down = { x: ev.clientX, y: ev.clientY }));
  renderer.domElement.addEventListener('pointerup', (ev) => {
    if (!down || Math.hypot(ev.clientX - down.x, ev.clientY - down.y) > 5) return;
    const hit = pickAt(ev);
    if (hit) openCard(hit);
    else closeCard();
  });
  let hoverT = 0;
  renderer.domElement.addEventListener('pointermove', (ev) => {
    const now = performance.now();
    if (now - hoverT < 60 || ev.buttons) return;
    hoverT = now;
    renderer.domElement.style.cursor = pickAt(ev) ? 'pointer' : '';
  });

  // ---------- sizing ----------
  let width = 1;
  let height = 1;
  function resize() {
    width = Math.max(1, canvasHost.clientWidth);
    height = Math.max(1, canvasHost.clientHeight);
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    // Pull the overview back a little on tall, narrow screens.
    camera.fov = camera.aspect < 1 ? 44 : 32;
    camera.updateProjectionMatrix();
    dirty = true;
  }
  const ro = new ResizeObserver(resize);
  ro.observe(canvasHost);
  resize();

  // ---------- loop ----------
  const compass = $('#tw-compass');
  const clock = new THREE.Clock();
  let time = 0;
  let running = false;
  function frame() {
    const raw = clock.getDelta();
    const dt = Math.min(0.05, raw);
    adapt(raw);
    // Camera and tide use real elapsed time so they finish on time on slow devices.
    const moving = flyer.step(Math.min(0.25, raw));
    controls.update();
    if (Math.abs(levelM - targetM) > 0.002) {
      levelM += (targetM - levelM) * Math.min(1, Math.min(0.25, raw) * 2.6);
      if (Math.abs(levelM - targetM) <= 0.002) levelM = targetM;
      applyLevel(levelM);
    }
    if (!reduced) {
      time += dt;
      water.uniforms.uTime.value = time;
      drone.update(time, camera);
      ambient.update(time);
      dirty = true;
    }
    if (!dirty && !moving) return;
    dirty = false;
    overlays.setScale(camera);
    if (reduced) {
      drone.at(drone.total * 0.3, camera);
      ambient.update(40);
    }
    labels.update(camera, width, height, layerOn, overlays.scaleAt(camera));
    if (compass) compass.style.transform = `rotate(${controls.getAzimuthalAngle()}rad)`;
    renderer.render(scene, camera);
  }
  // Adaptive resolution: if frames are slow (for example software rendering),
  // step the pixel ratio down; never above 2.
  const maxRatio = Math.min(2, window.devicePixelRatio || 1);
  let ratio = maxRatio;
  let slowSum = 0;
  let slowN = 0;
  function adapt(raw) {
    if (reduced || raw <= 0 || raw > 1) return;
    slowSum += raw;
    slowN++;
    if (slowN < 15) return;
    const avg = slowSum / slowN;
    slowSum = 0;
    slowN = 0;
    if (avg > 0.034 && ratio > 0.5) {
      ratio = Math.max(0.5, ratio * 0.75);
      renderer.setPixelRatio(ratio);
      renderer.setSize(width, height, false);
    }
  }

  function run(on) {
    if (on === running) return;
    running = on;
    if (on) clock.getDelta();
    renderer.setAnimationLoop(on ? frame : null);
  }
  run(true);
  const io = new IntersectionObserver((entries) => run(entries[0].isIntersecting));
  io.observe(stage);

  reducedQuery.addEventListener('change', (e) => {
    reduced = e.matches;
    dirty = true;
  });

  setTide(tideIndex);
  stage.classList.add('is-ready');

  // ---------- teardown ----------
  window.addEventListener('pagehide', () => {
    run(false);
    unsubscribe();
    ro.disconnect();
    io.disconnect();
    controls.dispose();
    overlays.dispose();
    drone.dispose();
    ambient.dispose();
    water.dispose();
    scene.traverse((o) => {
      o.geometry?.dispose?.();
      const m = o.material;
      if (Array.isArray(m)) m.forEach((x) => x.dispose());
      else {
        m?.map?.dispose?.();
        m?.dispose?.();
      }
    });
    renderer.dispose();
  });

  // Small hook for automated checks in the browser.
  window.__twin = {
    setTide,
    stats: () => ({ frame: renderer.info.render.frame, ratio, running }),
    flyTo: (k) => flyer.flyTo(views[k], { instant: true }),
    tick: () => {
      dirty = true;
      frame();
    },
  };
}
