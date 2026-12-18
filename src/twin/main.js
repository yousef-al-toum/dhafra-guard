// Dhafra Guard coastal twin: bootstraps the scene, the UI and the live overlays.

import * as THREE from 'three';
import { OrbitControls } from '../../vendor/three/OrbitControls.js';
import { RGBELoader } from '../../vendor/three/loaders/RGBELoader.js';
import { load, getState, subscribe } from '../ui/persist.js';
import { startAuth } from '../ui/auth.js';
import { lockupHtml } from '../brand/logo.js';
import { ACTIVE_TASK_STATUSES } from '../domain/lifecycle.js';
import { TILE, VEX, SAT, toLocal, detailedSatCanvas } from './geo.js';
import { TIDES, setCoast } from './land.js';
import { OSM_URL, parseOsm, createCoastField, ringDistance } from './coast.js';
import { buildHeightField } from './heightfield.js';
import { buildTerrain, buildSurroundings } from './terrain.js';
import { buildProps } from './props.js';
import { buildSky, HORIZON } from './sky.js';
import { createAmbient } from './ambient.js';
import { buildWater } from './water.js';
import { createLabels } from './labels.js';
import { createOverlays, BAND, humanStatus, caseBand } from './overlays.js';
import { createDrone } from './drone.js';
import { createSheen } from './sheen.js';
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

// Openly licensed textures (see assets/twin/MANIFEST.json).
const TEX = 'assets/twin/textures/';
const HDRI = 'assets/twin/env/kloofendal_43d_clear_puresky_1k.hdr';

// Planned drone surveys with their capture clips.
const DRONES = [
  {
    id: 'UAV-01', type: 'mavic3e', zoneId: 'zn_mirfa_public_beach', pattern: 'lawnmower', alt: 150,
    clip: 'assets/media/video/beach-survey-long.mp4', poster: 'assets/media/video/beach-survey.jpg',
    obsId: 'obs_001', task: 'Survey line, high-tide band',
  },
  {
    id: 'UAV-04', type: 'mavic3m', obsId: 'obs_005', zoneId: 'zn_mirfa_nearshore', pattern: 'orbit', alt: 190, speed: 0.8, phase: 0.2,
    clip: 'assets/media/video/sheen-drift-long.mp4', poster: 'assets/media/video/sheen-drift-long.jpg',
    task: 'Marine Watch, candidate sheen', note: 'An image alone cannot confirm oil. Next step: water sampling.',
  },
];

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
  start().catch((err) => {
    console.warn('Coastal twin could not start', err);
    showFallback('The 3D view could not start on this device.');
  });
}

/** Resolve with the value, or null on error or after `ms`. */
function soft(promise, ms = 20000) {
  return Promise.race([promise.catch(() => null), new Promise((r) => setTimeout(() => r(null), ms))]);
}

function loadTexture(loader, url, { srgb = false, repeat = true } = {}) {
  return new Promise((resolve, reject) => {
    loader.load(url, (t) => {
      t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = 4;
      resolve(t);
    }, undefined, reject);
  });
}

async function start() {
  await startAuth('twin');
  load();
  const reducedQuery = matchMedia('(prefers-reduced-motion: reduce)');
  let reduced = reducedQuery.matches;

  // ---------- renderer, scene, camera ----------
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.92;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false; // the shadow casters are static
  renderer.domElement.setAttribute('aria-label', 'Interactive 3D model of the Al Mirfa coast. Use the view buttons, or drag to orbit and scroll to zoom.');
  renderer.domElement.setAttribute('role', 'img');
  canvasHost.appendChild(renderer.domElement);

  // Software renderers (no GPU) get fewer props; textures stay.
  const gl = renderer.getContext();
  const dbg = gl.getExtension('WEBGL_debug_renderer_info');
  const gpuName = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : '';
  const software = /swiftshader|llvmpipe|software|basic render/i.test(gpuName);
  const quality = params.get('quality') === 'high' ? 1 : params.get('quality') === 'low' || software ? 0.55 : 1; // ?quality=high forces full detail

  // ---------- data and textures (in parallel) ----------
  const texLoader = new THREE.TextureLoader();
  const [osmJson, satTex, beach, beachN, coastT, coastN, ripN, hdr] = await Promise.all([
    soft(fetch(OSM_URL).then((r) => (r.ok ? r.json() : null))),
    soft(loadTexture(texLoader, SAT.url, { srgb: true, repeat: false })),
    soft(loadTexture(texLoader, `${TEX}beach-sand_diff_1k.jpg`, { srgb: true })),
    soft(loadTexture(texLoader, `${TEX}beach-sand_nor_1k.jpg`)),
    soft(loadTexture(texLoader, `${TEX}coast-sand_diff_1k.jpg`, { srgb: true })),
    soft(loadTexture(texLoader, `${TEX}coast-sand_nor_1k.jpg`)),
    soft(loadTexture(texLoader, `${TEX}aerial-sand_nor_1k.jpg`)),
    soft(new RGBELoader().loadAsync(HDRI)),
  ]);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(32, 1, 10, 200000);
  scene.background = HORIZON;
  scene.fog = new THREE.Fog(HORIZON, 9000, 62000);

  const sunDir = new THREE.Vector3(-0.45, 0.62, 0.64).normalize();
  scene.add(buildSky(sunDir));
  scene.add(new THREE.HemisphereLight('#F2F6F6', '#CDBB94', hdr ? 0.45 : 1.35));
  const sun = new THREE.DirectionalLight('#FFF1DA', hdr ? 2.0 : 2.6);
  sun.position.copy(sunDir).multiplyScalar(7000).add(new THREE.Vector3(700, 0, -600));
  sun.target.position.set(700, 0, -600);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -5200, right: 5200, top: 4600, bottom: -4600, near: 1000, far: 16000 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 2;
  sun.shadow.radius = 3;
  scene.add(sun, sun.target);

  // Image-based lighting from the HDRI sky.
  let envTex = null;
  if (hdr) {
    hdr.mapping = THREE.EquirectangularReflectionMapping;
    const pmrem = new THREE.PMREMGenerator(renderer);
    envTex = pmrem.fromEquirectangular(hdr).texture;
    pmrem.dispose();
    scene.environment = envTex;
  }

  // ---------- real coastline ----------
  const osm = osmJson ? parseOsm(osmJson) : null;
  const coast = osm?.coast?.length ? createCoastField(osm.coast) : null;
  if (coast) setCoast({ signedDistance: coast.signedDistance, wetlands: osm.wetlands });

  // ---------- model ----------
  const field = buildHeightField(411, 336);
  const terrain = buildTerrain(field);
  scene.add(terrain.group);
  const surroundings = buildSurroundings(terrain.material);
  scene.add(surroundings);
  const gu = terrain.uniforms;
  if (satTex) {
    satTex.anisotropy = 8;
    gu.uSat.value = satTex;
    gu.uSatOn.value = 1;
  }
  if (beach && beachN && coastT && coastN && ripN) {
    gu.uBeach.value = beach;
    gu.uBeachN.value = beachN;
    gu.uCoast.value = coastT;
    gu.uCoastN.value = coastN;
    gu.uRipN.value = ripN;
    gu.uDetailOn.value = 1;
  } else {
    // Keep the shader valid with a 1x1 texture.
    const blank = new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1);
    blank.needsUpdate = true;
    for (const k of ['uBeach', 'uBeachN', 'uCoast', 'uCoastN', 'uRipN']) gu[k].value = blank;
  }
  if (!satTex) {
    const blank = new THREE.DataTexture(new Uint8Array([200, 190, 160, 255]), 1, 1);
    blank.needsUpdate = true;
    gu.uSat.value = blank;
  }

  let props = null;
  if (coast) {
    props = buildProps({ field, osm, coast, quality });
    scene.add(props.group);
  }
  const water = buildWater([terrain.surface.geometry, surroundings.geometry], scene.fog, sunDir);
  water.uniforms.uSat.value = gu.uSat.value;
  water.uniforms.uSatOn.value = satTex ? 1 : 0;
  // Swap in detailed imagery (about 2 to 4 m per pixel) once its tiles arrive; Sentinel-2 stays if they don't.
  detailedSatCanvas(software ? 15 : 16).then((c) => {
    if (!c) return;
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    const old = gu.uSat.value;
    gu.uSat.value = t;
    gu.uSatOn.value = 1;
    if (water.uniforms.uSat) water.uniforms.uSat.value = t;
    if (water.uniforms.uSatOn) water.uniforms.uSatOn.value = 1;
    gu.uEsri.value = 1;
    water.uniforms.uEsri.value = 1;
    if (old && old !== t && old !== satTex) old.dispose?.();
    document.documentElement.dataset.imagery = 'esri';
  }).catch(() => {});
  if (hdr) {
    water.uniforms.uEnv.value = hdr;
    water.uniforms.uEnvOn.value = 1;
  } else {
    const blank = new THREE.DataTexture(new Uint8Array([190, 215, 224, 255]), 1, 1);
    blank.needsUpdate = true;
    water.uniforms.uEnv.value = blank;
  }
  scene.add(water.group);

  // Ambient life: boats only where the real coast says there is sea.
  const moorings = [];
  for (const ring of osm?.marinas ?? []) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [e, n] of ring) { x0 = Math.min(x0, e); y0 = Math.min(y0, n); x1 = Math.max(x1, e); y1 = Math.max(y1, n); }
    let placed = 0;
    for (let k = 0; k < 80 && placed < 5; k++) {
      const e = x0 + ((k * 0.618) % 1) * (x1 - x0);
      const n = y0 + ((k * 0.382) % 1) * (y1 - y0);
      if (ringDistance(ring, e, n) < -12 && (!coast || coast.signedDistance(e, n) < -6)) {
        moorings.push({ e, n, yaw: 0.6 + (k % 3) * 0.1 });
        placed++;
      }
    }
  }
  const wet0 = osm?.wetlands?.[0]?.[0];
  const ambient = createAmbient({
    seaAt: coast ? (e, n) => coast.signedDistance(e, n) < -120 : null,
    moorings,
    birdCentre: wet0 ? [wet0[0], wet0[1]] : [2400, 450],
  });
  scene.add(ambient.group);
  renderer.shadowMap.needsUpdate = true;

  // ---------- overlays ----------
  const labels = createLabels($('#tw-labels'));
  const overlays = createOverlays({ field, labels, onPick: (p) => openCard(p) });
  scene.add(overlays.root);
  const drones = DRONES.map((spec) => createDrone({ field, labels, spec, onPick: (p) => openFeed(p.id) }));
  drones.forEach((d) => scene.add(d.group));
  const droneById = new Map(drones.map((d) => [d.spec.id, d]));
  const sheen = createSheen({ labels, onPick: () => openFeed('UAV-04') });
  scene.add(sheen.group);

  const layers = { zones: true, cases: true, observations: true, crews: true, drone: true, marine: true, labels: true };
  const layerOn = (name) => layers.labels && layers[name] !== false;

  // ---------- controls ----------
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.maxPolarAngle = 1.4;
  controls.minDistance = 160;
  controls.maxDistance = 16000;
  controls.zoomSpeed = 0.9;
  controls.rotateSpeed = 0.6;
  const flyer = createFlyer(camera, controls);
  let views = presets(getState(), coast?.signedDistance);
  let currentView = 'overview';
  flyer.flyTo(views.overview, { instant: true });

  let dirty = true;
  // Redraw once the model palms and boats replace the code meshes (matters when the camera is idle).
  Promise.all([props?.ready, ambient.ready]).then(() => { renderer.shadowMap.needsUpdate = true; dirty = true; });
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
    drones.forEach((d) => d.setLevel(y));
    ambient.setLevel(y);
    sheen.setLevel(y);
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
    views = presets(state, coast?.signedDistance);
    overlays.build(state);
    overlays.setLevel(levelM * VEX);
    for (const d of drones) {
      const s = d.spec;
      if (s.pattern === 'orbit') {
        const obs = state?.observations?.find((o) => o.id === s.obsId);
        const zone = state?.zones?.find((z) => z.id === s.zoneId);
        const c = obs?.location?.coordinates ?? zone?.centre;
        d.setTarget(c ? { centre: c } : null);
      } else {
        const zone = state?.zones?.find((z) => z.id === s.zoneId) ?? state?.zones?.[0];
        d.setTarget(zone ?? null);
      }
    }
    const sheenObs = state?.observations?.find((o) => o.id === 'obs_005' || o.observationType === 'surface_sheen');
    if (sheenObs?.location?.coordinates && sheenObs.status !== 'REJECTED') {
      const { e, n } = toLocal(sheenObs.location.coordinates);
      sheen.place(e, n, sheenObs.id);
    } else sheen.hide();
    applyLayers();
    renderFloodList();
    if (card.dataset.kind) openCard({ kind: card.dataset.kind, id: card.dataset.id }, { quiet: true });
    dirty = true;
  }

  // ---------- views ----------
  document.querySelectorAll('[data-view]').forEach((b) =>
    b.addEventListener('click', () => {
      const v = views[b.dataset.view];
      if (!v) return;
      setFollow(false, { restore: false });
      currentView = b.dataset.view;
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
    drones.forEach((d) => (d.group.visible = layers.drone && d.total > 0));
    sheen.group.visible = layers.marine && sheen.placed;
    const mask = layers.marine ? sheen.waterMask() : null;
    if (mask) {
      water.uniforms.uSlick.value.set(mask.x, mask.z, mask.rx, mask.rz);
      water.uniforms.uSlickA.value = mask.angle;
    } else water.uniforms.uSlick.value.set(0, 0, 0, 1);
    stage.classList.toggle('labels-off', !layers.labels);
    dirty = true;
  }

  // ---------- side card ----------
  const linkTarget = embedded ? ' target="_top"' : '';
  function esc(t) {
    return String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  }
  function openCard({ kind, id }, { quiet = false } = {}) {
    if (kind === 'drone') return openFeed(id);
    if (kind === 'sheen') return openFeed('UAV-04');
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

  // ---------- drone feed ----------
  const feed = $('#tw-feed');
  const feedVideo = $('#tw-feed-video');
  const feedPoster = $('#tw-feed-poster');
  const feedPlay = $('#tw-feed-play');
  const feedProgress = $('#tw-feed-progress');
  const followBtn = $('#tw-feed-follow');
  const feedCv = $('#tw-feed-cv');
  let feedRaf = 0;
  // Paint the playing clip into the canvas, cropped to fill it like object-fit: cover.
  function paintFeed() {
    feedRaf = 0;
    if (feed.hidden || feedVideo.hidden || feedVideo.paused) return;
    if (feedVideo.readyState >= 2 && feedCv) {
      const vw = feedVideo.videoWidth, vh = feedVideo.videoHeight, cw = feedCv.width, ch = feedCv.height;
      const k = Math.max(cw / vw, ch / vh), sw = cw / k, sh = ch / k;
      feedCv.getContext('2d').drawImage(feedVideo, (vw - sw) / 2, (vh - sh) / 2, sw, sh, 0, 0, cw, ch);
    }
    feedRaf = requestAnimationFrame(paintFeed);
  }
  const startPaint = () => { if (feedCv) { feedCv.hidden = feedVideo.hidden; if (!feedRaf) feedRaf = requestAnimationFrame(paintFeed); } };
  feedVideo.addEventListener('playing', startPaint);
  let feedDrone = null;
  let follow = false;
  let followFrom = null;

  function zoneNameFor(spec) {
    return getState()?.zones?.find((z) => z.id === spec.zoneId)?.name ?? 'Al Mirfa';
  }
  function openFeed(id) {
    const d = droneById.get(id);
    if (!d) return;
    const s = d.spec;
    feedDrone = d;
    closeCard();
    $('#tw-feed-title').textContent = `${s.id} · ${zoneNameFor(s)}`;
    $('#tw-feed-task').textContent = s.task;
    const note = $('#tw-feed-note');
    note.textContent = s.note ?? '';
    note.hidden = !s.note;
    const link = $('#tw-feed-link');
    link.href = `index.html#/observations/${encodeURIComponent(s.obsId)}`;
    if (embedded) link.target = '_top';
    else link.removeAttribute('target');
    feedPoster.src = s.poster;
    feedPoster.hidden = false;
    feedVideo.hidden = true;
    if (feedCv) feedCv.hidden = true;
    feedVideo.pause();
    feedVideo.poster = s.poster;
    feedVideo.dataset.failed = '';
    if (s.clip) {
      feedVideo.src = s.clip;
      feedVideo.load();
      if (reduced) {
        feedPlay.hidden = false;
      } else {
        feedPlay.hidden = true;
        showVideo();
      }
    } else feedPlay.hidden = true;
    feed.hidden = false;
    feed.dataset.drone = s.id;
    updateFeedHud();
    $('#tw-feed-close').focus({ preventScroll: true });
    setFollow(true); // clicking a drone follows it straight away
    dirty = true;
  }
  function showVideo() {
    if (feedVideo.dataset.failed) return;
    feedVideo.hidden = false;
    feedPoster.hidden = true;
    feedVideo.play().catch(() => {
      // Autoplay refused: keep the poster with a play button.
      feedVideo.hidden = true;
      if (feedCv) feedCv.hidden = true;
      feedPoster.hidden = false;
      feedPlay.hidden = false;
    });
  }
  feedVideo.addEventListener('error', () => {
    if (!feedVideo.getAttribute('src')) return;
    feedVideo.dataset.failed = '1';
    feedVideo.hidden = true;
    if (feedCv) feedCv.hidden = true;
    feedPoster.hidden = false;
    feedPlay.hidden = true;
  });
  feedPlay.addEventListener('click', () => {
    feedPlay.hidden = true;
    showVideo();
  });
  function closeFeed() {
    if (!feed || feed.hidden) return;
    feedVideo.pause();
    feed.hidden = true;
    setFollow(false);
    feedDrone = null;
    delete feed.dataset.drone;
    dirty = true;
  }
  $('#tw-feed-close').addEventListener('click', closeFeed);
  function updateFeedHud() {
    if (feedDrone && feedProgress) feedProgress.textContent = feedDrone.progress || '';
  }

  // Follow drone: ease to a chase view behind and above, then track.
  function setFollow(on, { restore = true } = {}) {
    if (on === follow) return;
    follow = on;
    followBtn?.setAttribute('aria-pressed', String(on));
    if (followBtn) followBtn.textContent = on ? 'Stop following' : 'Follow drone';
    if (on) {
      flyer.cancel();
      followFrom = currentView;
    } else if (restore && followFrom && views[followFrom]) {
      flyer.flyTo(views[followFrom], { instant: reduced });
      followFrom = null;
    }
    dirty = true;
  }
  followBtn?.addEventListener('click', () => setFollow(!follow));
  const chasePos = new THREE.Vector3();
  const chaseTarget = new THREE.Vector3();
  const back = new THREE.Vector3();
  function stepFollow(dt) {
    if (!follow || !feedDrone) return false;
    const p = feedDrone.position;
    back.copy(feedDrone.heading).setY(0);
    if (back.lengthSq() < 1e-6) back.set(0, 0, 1);
    back.normalize();
    chasePos.copy(p).addScaledVector(back, -340).add(new THREE.Vector3(0, 210, 0));
    chaseTarget.copy(p).addScaledVector(back, 120).setY(Math.max(0, p.y - 120));
    const k = reduced ? 1 : Math.min(1, dt * 2.2);
    camera.position.lerp(chasePos, k);
    controls.target.lerp(chaseTarget, k);
    controls.update();
    return true;
  }

  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (feed && !feed.hidden) closeFeed();
    else if (!card.hidden) closeCard();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) feedVideo.pause();
    else if (feed && !feed.hidden && !reduced && !feedVideo.hidden) feedVideo.play().catch(() => {});
  });

  // ---------- picking ----------
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  let down = null;
  function visibleChain(o) {
    for (let x = o; x; x = x.parent) if (!x.visible) return false;
    return true;
  }
  function pickables() {
    return [...overlays.pickables, ...drones.map((d) => d.hit), sheen.hit].filter(visibleChain);
  }
  function pickAt(ev) {
    const r = renderer.domElement.getBoundingClientRect();
    ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hits = ray.intersectObjects(pickables(), false);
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
    let moving = flyer.step(Math.min(0.25, raw));
    if (Math.abs(levelM - targetM) > 0.002) {
      levelM += (targetM - levelM) * Math.min(1, Math.min(0.25, raw) * 2.6);
      if (Math.abs(levelM - targetM) <= 0.002) levelM = targetM;
      applyLevel(levelM);
    }
    if (!reduced) {
      time += dt;
      water.uniforms.uTime.value = time;
      drones.forEach((d) => d.update(time, camera));
      ambient.update(time);
      sheen.update(time);
      dirty = true;
    }
    if (stepFollow(Math.min(0.25, raw))) moving = true;
    else controls.update();
    if (!dirty && !moving) return;
    dirty = false;
    overlays.setScale(camera);
    if (reduced) {
      drones.forEach((d, i) => d.update(40 + i * 25, camera, true));
      ambient.update(40);
    }
    updateFeedHud();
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

  rebuild(getState());
  applyLevel(levelM);
  const unsubscribe = subscribe((s) => rebuild(s));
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
    feedVideo.pause();
    unsubscribe();
    ro.disconnect();
    io.disconnect();
    controls.dispose();
    overlays.dispose();
    drones.forEach((d) => d.dispose());
    sheen.dispose();
    ambient.dispose();
    props?.dispose();
    water.dispose();
    for (const t of [satTex, beach, beachN, coastT, coastN, ripN, hdr, envTex]) t?.dispose?.();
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
    stats: () => ({ frame: renderer.info.render.frame, ratio, running, triangles: renderer.info.render.triangles, gpu: gpuName, quality, props: props?.counts ?? null, coast: !!coast }),
    flyTo: (k) => {
      setFollow(false, { restore: false });
      currentView = k;
      flyer.flyTo(views[k], { instant: true });
    },
    openFeed,
    closeFeed,
    // Check only: preview the Marine Watch slick and UAV-04 orbit at another position.
    sheenAt: (lonLat) => {
      const { e, n } = toLocal(lonLat);
      sheen.place(e, n, 'obs_005');
      droneById.get('UAV-04')?.setTarget({ centre: lonLat });
      applyLayers();
    },
    follow: (on = true) => setFollow(on),
    drones: () => drones.map((d) => ({ id: d.spec.id, progress: d.progress, p: d.position.toArray().map(Math.round) })),
    camera: (pos, target) => {
      setFollow(false, { restore: false });
      flyer.cancel();
      camera.position.set(...pos);
      controls.target.set(...target);
      controls.update();
      dirty = true;
    },
    tick: () => {
      dirty = true;
      frame();
    },
  };
}
