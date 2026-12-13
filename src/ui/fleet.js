// Drone fleet: a light, product-style fleet screen in the brand colours. A strip of drones
// across the top, the fleet list on the left, the selected drone as a 3D model in the
// middle (drag to turn), figure tiles and drone details on the right, then the 12-hour
// flight timeline, the battery bay and the maintenance log.

import { html, raw, fmtAgo, fmtTime } from './dom.js';
import { byId } from '../domain/store.js';
import { can } from '../domain/permissions.js';
import { healthOf, STATUS_LABEL } from '../domain/fleet.js';

const TONE = { ok: 'ok', caution: 'warn', grounded: 'crit' };
const STATUS_TONE = { READY: 'ok', IN_FLIGHT: 'info', CHARGING: 'info', MAINTENANCE: 'crit', GROUNDED: 'crit' };
const batTone = (h) => (h < 70 ? 'crit' : h < 80 ? 'warn' : 'ok');
const isFixedWing = (a) => /fixed-wing/i.test(a.model);
const MODEL_URL = 'assets/models/drone.glb';

const ICON = {
  battery: '<rect x="3" y="7" width="16" height="10" rx="2"/><path d="M21 10v4"/>',
  wrench: '<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L4 17l3 3 5.3-5.3a4 4 0 0 0 5.4-5.4l-2.6 2.6-2.4-.6-.6-2.4z"/>',
  chip: '<rect x="6" y="6" width="12" height="12" rx="2"/><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  wind: '<path d="M3 8h10a3 3 0 1 0-3-3M3 12h15a3 3 0 1 1-3 3M3 16h7"/>',
  camera: '<rect x="3" y="7" width="18" height="13" rx="2"/><circle cx="12" cy="13.5" r="3.5"/><path d="M8 7l1.5-3h5L16 7"/>',
  motor: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/><path d="M12 4v5M12 15v5M4 12h5M15 12h5"/>',
  alert: '<path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18v.01"/>',
  check: '<circle cx="12" cy="12" r="9"/><path d="M8 12l3 3 5-6"/>',
  ban: '<circle cx="12" cy="12" r="9"/><path d="M5.6 5.6l12.8 12.8"/>',
  undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/>',
  cube: '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M12 12l8-4.5M12 12v9M12 12L4 7.5"/>',
  route: '<circle cx="6" cy="18" r="2"/><circle cx="18" cy="6" r="2"/><path d="M8 18h6a4 4 0 0 0 0-8h-4a4 4 0 0 1 0-8h6"/>',
  pin: '<path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/>',
};
const icon = (n, s = 16) => html`<svg class="fl-i" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${raw(ICON[n])}</svg>`;

/** Clean product-style drawing of the fixed-wing VTOL (no 3D model for this class). */
function vtolArt(size = 'lg') {
  return raw(`<svg class="fl-vtol ${size}" viewBox="0 0 320 170" aria-hidden="true">
    <defs><linearGradient id="vb-${size}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFFFFF"/><stop offset="1" stop-color="#DCE5E0"/></linearGradient></defs>
    <ellipse cx="160" cy="150" rx="120" ry="9" fill="#0F4433" opacity=".08"/>
    <path d="M20 80 L300 80 L292 92 L28 92 Z" fill="url(#vb-${size})" stroke="#9FB3A8" stroke-width="1.5"/>
    <path d="M100 86 h120 M100 86 v-22 M220 86 v-22" stroke="#5F9A82" stroke-width="5" stroke-linecap="round"/>
    <rect x="132" y="70" width="56" height="30" rx="14" fill="url(#vb-${size})" stroke="#9FB3A8" stroke-width="1.5"/>
    <path d="M144 70 q16-12 32 0" fill="#155A43" opacity=".85"/>
    <path d="M160 100 L160 128 M138 128 h44" stroke="#9FB3A8" stroke-width="5" stroke-linecap="round"/>
    <g fill="#44524B"><rect x="78" y="58" width="44" height="4" rx="2"/><rect x="198" y="58" width="44" height="4" rx="2"/><circle cx="100" cy="64" r="4"/><circle cx="220" cy="64" r="4"/></g>
    <rect x="62" y="84" width="16" height="4" rx="2" fill="#C49A4A"/><rect x="242" y="84" width="16" height="4" rx="2" fill="#C49A4A"/>
    <circle cx="160" cy="104" r="6" fill="#16241E"/></svg>`);
}

const pill = (tone, text) => html`<span class="fl-pill ${tone}"><i></i>${text}</span>`;

/** Component state from open issues (keyword match), battery and firmware. */
function components(f, a, h) {
  const has = (re) => a.issues.find((i) => re.test(i.text));
  const motor = has(/motor|prop/i), cam = has(/gimbal|camera|lens/i);
  return [
    ['camera', 'Camera and gimbal', cam ? (cam.severity === 'critical' ? 'crit' : 'warn') : 'ok', cam ? 'Check dampers' : 'Calibrated'],
    ['motor', 'Motors', motor ? (motor.severity === 'critical' ? 'crit' : 'warn') : 'ok', motor ? 'Replace before flight' : 'Nominal'],
    ['battery', 'Battery packs', h.packs.some((b) => b.health < 70) ? 'crit' : h.packs.some((b) => b.health < 80) ? 'warn' : 'ok', `${h.packs.length} pack${h.packs.length === 1 ? '' : 's'}`],
    ['chip', 'Firmware', a.firmware === f.latestFirmware ? 'ok' : 'warn', a.firmware === f.latestFirmware ? a.firmware : `${a.firmware} to ${f.latestFirmware}`],
  ];
}

function timeline(s, f, selId) {
  const now = Date.now(), from = now - 12 * 3600e3, span = now - from;
  const x = (t) => Math.max(0, Math.min(100, ((t - from) / span) * 100));
  const hours = [];
  for (let t = Math.ceil(from / 3600e3) * 3600e3; t <= now; t += 3600e3) if (new Date(t).getUTCHours() % 2 === 0) hours.push(t);
  const hm = (t) => new Date(t).toLocaleTimeString('en-GB', { timeZone: 'Asia/Dubai', hour: '2-digit', minute: '2-digit' });
  const nowIso = new Date(now).toISOString();
  return html`<div class="fl-tl">
    <div class="fl-tl-row axis"><span></span><div>${hours.map((t) => html`<em style="left:${x(t)}%">${hm(t)}</em>`)}<em class="now" style="left:100%">Now</em></div></div>
    ${f.aircraft.map((a) => {
      const flights = s.missions.filter((m) => m.uav === a.id && m.flownAt && Date.parse(m.completedAt ?? nowIso) > from);
      const planned = s.missions.filter((m) => m.uav === a.id && !m.flownAt && m.plannedAt && Date.parse(m.plannedAt) > from);
      const events = f.log.filter((l) => l.uav === a.id && Date.parse(l.at) > from);
      return html`<div class="fl-tl-row ${a.id === selId ? 'sel' : ''}"><a href="#/fleet/${a.id}">${a.id}</a><div class="lane">
        ${flights.map((m) => { const l = x(Date.parse(m.flownAt)), r = x(Date.parse(m.completedAt ?? nowIso)); return html`<span class="fl-fl" style="left:${l}%;width:${Math.max(1.4, r - l)}%" title="${m.ref} ${m.title}, ${hm(Date.parse(m.flownAt))} to ${m.completedAt ? hm(Date.parse(m.completedAt)) : 'now'}">${m.ref}</span>`; })}
        ${planned.map((m) => html`<span class="fl-plan ${m.status === 'BLOCKED_PERMISSION' ? 'blocked' : ''}" style="left:${x(Date.parse(m.plannedAt))}%" title="${m.ref} ${m.title}: ${m.status === 'BLOCKED_PERMISSION' ? 'blocked until a permit is recorded' : 'planned'}"></span>`)}
        ${events.map((l) => html`<span class="fl-ev" style="left:${x(Date.parse(l.at))}%" title="${hm(Date.parse(l.at))} ${l.text}"></span>`)}
      </div></div>`;
    })}
    <div class="fl-legend"><span><i class="lg-fl"></i>Flight</span><span><i class="lg-plan"></i>Planned</span><span><i class="lg-blk"></i>Blocked, no permit</span><span><i class="lg-ev"></i>Maintenance event</span></div>
  </div>`;
}

export function viewFleet(s, user, selId) {
  const f = s.fleet;
  if (!f) return html`<div class="empty"><strong>No fleet data.</strong></div>`;
  const canAct = can(user, 'RECORD_PERMIT', s.roles).ok;
  const rows = f.aircraft.map((a) => {
    const h = healthOf(f, a);
    const st = h.state === 'grounded' && a.status === 'READY' ? 'GROUNDED' : a.status;
    const best = h.packs.length ? Math.max(...h.packs.map((b) => b.health)) : 0;
    return { a, h, st, best };
  });
  const sel = rows.find((r) => r.a.id === selId) ?? rows.find((r) => r.st === 'READY') ?? rows[0];
  const idx = rows.indexOf(sel);
  const ready = rows.filter((r) => r.st === 'READY').length;
  const flying = rows.filter((r) => r.st === 'IN_FLIGHT').length;
  const { a, h, st, best } = sel;
  const used = a.flightHours - a.lastServiceH;
  const svcLeft = Math.max(0, Math.round(100 - (used / a.serviceEveryH) * 100));
  const lastMission = s.missions.filter((m) => m.uav === a.id && m.flownAt).sort((x, y) => Date.parse(y.flownAt) - Date.parse(x.flownAt))[0];
  const nextMission = s.missions.find((m) => m.uav === a.id && !m.flownAt);
  const crit = a.issues.some((i) => i.severity === 'critical');
  const perf = [
    ['Best pack', best, batTone(best)],
    ['Service life', svcLeft, h.hoursToService <= 0 ? 'crit' : h.hoursToService <= 10 ? 'warn' : 'ok'],
    ['Firmware', a.firmware === f.latestFirmware ? 100 : 60, a.firmware === f.latestFirmware ? 'ok' : 'warn'],
    ['Airframe', crit ? 20 : a.issues.length ? 70 : 100, crit ? 'crit' : a.issues.length ? 'warn' : 'ok'],
  ];
  const prev = rows[(idx - 1 + rows.length) % rows.length].a.id, next = rows[(idx + 1) % rows.length].a.id;

  return html`<div class="fl">
    <div class="fl-car">
      <button class="fl-car-btn" data-fl-scroll="-1" aria-label="Scroll left">‹</button>
      <div class="fl-track" role="tablist" aria-label="Aircraft">${rows.map((r) => html`<a role="tab" href="#/fleet/${r.a.id}" aria-selected="${r === sel}" class="fl-item ${r === sel ? 'on' : ''}">
        <div class="top"><div><b>${r.a.id}</b><span>${r.a.model}</span></div>${pill(TONE[r.h.state], r.h.state === 'ok' ? 'Healthy' : r.h.state === 'caution' ? 'Attention' : 'Grounded')}</div>
        <div class="pic" data-thumb="${isFixedWing(r.a) ? 'vtol' : 'quad'}">${isFixedWing(r.a) ? vtolArt('sm') : ''}<span class="bat ${batTone(r.best)}">${icon('battery', 13)} ${r.best}%</span></div>
        <div class="foot"><span>${r.a.role}</span><span class="st ${STATUS_TONE[r.st] ?? 'ok'}"><i></i>${STATUS_LABEL[r.st] ?? r.st}</span></div></a>`)}</div>
      <button class="fl-car-btn" data-fl-scroll="1" aria-label="Scroll right">›</button>
    </div>

    <div class="fl-grid">
      <section class="fl-main">
        <div class="fl-head"><h1><span class="big">${ready}</span> of ${f.aircraft.length} drones ready to fly</h1>
          <p id="fl-wx">${flying ? `${flying} in flight · ` : ''}${f.base}</p></div>
        <div class="fl-stage">
          <div class="fl-stage-top"><span class="fl-tag">${icon('cube', 15)} ${a.id} · ${isFixedWing(a) ? 'Fixed-wing VTOL' : '3D model, drag to turn'}</span>${pill(STATUS_TONE[st] ?? 'ok', STATUS_LABEL[st] ?? st)}</div>
          <div class="fl-view" id="fl-view" data-kind="${isFixedWing(a) ? 'vtol' : 'quad'}">${isFixedWing(a) ? vtolArt('lg') : html`<div class="fl-load">Loading 3D model…</div>`}</div>
          <div class="fl-stage-bot">
            <div class="fl-zoom"><button data-fl-zoom="-1" aria-label="Zoom out">−</button><button data-fl-zoom="1" aria-label="Zoom in">+</button></div>
            <button class="fl-ghost" data-fl-reset>${icon('undo', 14)} Reset view</button>
            <div class="fl-nav"><a href="#/fleet/${prev}" aria-label="Previous drone">‹</a><a href="#/fleet/${next}" aria-label="Next drone">›</a></div>
          </div>
        </div>
        <div class="fl-two">
          <div class="fl-card"><div class="fl-card-h">${icon('check', 16)}<b>Health overview</b></div>
            <div class="fl-bars">${perf.map(([l, v, t]) => html`<div class="fl-bar ${t}"><span>${l}</span><i style="height:${Math.max(8, v)}%"></i><b>${v}%</b></div>`)}</div></div>
          <div class="fl-card"><div class="fl-card-h">${icon('chip', 16)}<b>Component check</b></div>
            <div class="fl-comps">${components(f, a, h).map(([ic, l, t, sub]) => html`<div class="fl-comp ${t}">${icon(ic, 22)}<b>${l}</b><span><i></i>${sub}</span></div>`)}</div></div>
        </div>
      </section>

      <aside class="fl-side">
        <div class="fl-tiles">
          <div class="fl-tile">${icon('battery', 18)}<span>Best battery</span><b class="${batTone(best)}">${best}%</b></div>
          <div class="fl-tile" id="fl-wind">${icon('wind', 18)}<span>Wind, Al Mirfa</span><b>…</b></div>
          <div class="fl-tile">${icon('wrench', 18)}<span>To next service</span><b class="${h.hoursToService <= 0 ? 'crit' : h.hoursToService <= 10 ? 'warn' : ''}">${h.hoursToService <= 0 ? 'Overdue' : `${Math.round(h.hoursToService)} h`}</b></div>
          <div class="fl-tile">${icon('calendar', 18)}<span>Last service</span><b>${new Date(a.lastServiceAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</b></div>
        </div>
        <div class="fl-card fl-info"><div class="fl-card-h">${icon('cube', 16)}<b>Drone information</b></div>
          <div class="fl-id"><span>Drone ID</span><b>${a.id}</b></div>
          <dl>
            <dt>${icon('route', 14)} Type</dt><dd>${a.model}</dd>
            <dt>${icon('pin', 14)} Role</dt><dd>${a.role}</dd>
            <dt>${icon('chip', 14)} Serial</dt><dd class="mono">${a.serial}</dd>
            <dt>${icon('clock', 14)} Flight hours</dt><dd>${a.flightHours.toFixed(1)} h</dd>
            <dt>${icon('clock', 14)} Last flight</dt><dd>${fmtAgo(a.lastFlightAt)}${lastMission ? ` · ${lastMission.ref}` : ''}</dd>
            ${nextMission ? html`<dt>${icon('calendar', 14)} Next</dt><dd>${nextMission.ref}${nextMission.status === 'BLOCKED_PERMISSION' ? ' · needs permit' : ''}</dd>` : ''}
          </dl>
          <div class="fl-charge"><span>Battery packs</span>${h.packs.map((b) => html`<div class="pk ${batTone(b.health)}" title="${b.id}: ${b.health}% health, ${b.cycles} cycles"><span>${b.id}</span><em><i style="width:${b.health}%"></i></em><b>${b.health}%</b>
            ${canAct && b.health < 80 ? html`<button class="fl-x" data-action="fleet" data-kind="retire_battery" data-id="${a.id}" data-battery="${b.id}" aria-label="Retire ${b.id}">Retire</button>` : ''}</div>`)}</div>
          <div class="fl-state ${TONE[h.state]}">${icon(h.state === 'ok' ? 'check' : h.state === 'grounded' ? 'ban' : 'alert', 16)}<span>${h.reasons.length ? h.reasons.join(' ') : 'All checks passed. Cleared to fly.'}</span></div>
          ${canAct ? html`<div class="fl-actions">
            ${a.issues[0] ? html`<button class="btn sm" data-action="fleet" data-kind="fix" data-id="${a.id}" data-issue="${a.issues[0].id}">Mark issue fixed…</button>` : ''}
            <button class="btn sm" data-action="fleet" data-kind="service" data-id="${a.id}">Log service</button>
            ${st === 'GROUNDED' || st === 'MAINTENANCE' ? html`<button class="btn sm primary" data-action="fleet" data-kind="return" data-id="${a.id}">Return to service</button>` : html`<button class="btn sm danger" data-action="fleet" data-kind="ground" data-id="${a.id}">Ground…</button>`}
          </div>` : ''}
        </div>
      </aside>
    </div>

    <section class="fl-card wide"><div class="fl-card-h">${icon('clock', 16)}<b>Last 12 hours</b><span>Hover a bar for details</span></div>${timeline(s, f, a.id)}</section>
    <div class="fl-bottom">
      <section class="fl-card"><div class="fl-card-h">${icon('battery', 16)}<b>Battery bay</b><span>Retire at 70% health</span></div>
        <div class="fl-bay">${f.batteries.map((b) => { const on = f.aircraft.find((x) => x.batteries.includes(b.id)); return html`<div class="fl-pack ${batTone(b.health)} ${on ? '' : 'off'}" title="${b.id}: ${b.health}% health, ${b.cycles} cycles${on ? `, on ${on.id}` : ', retired'}">
          <span class="cap"></span><span class="tank"><i style="height:${b.health}%"></i></span><b>${b.health}%</b><span class="mono">${b.id}</span><em>${on ? on.id : 'Retired'}</em></div>`; })}</div></section>
      <section class="fl-card"><div class="fl-card-h">${icon('wrench', 16)}<b>Maintenance log</b><span>Newest first</span></div>
        <ol class="fl-log">${f.log.map((l) => html`<li class="${/ground/i.test(l.text) ? 'bad' : ''}"><span class="dot"></span><div><b>${l.uav}</b> ${l.text}<small>${fmtTime(l.at)} · ${byId(s.users, l.by)?.name ?? ''}</small></div></li>`)}</ol></section>
    </div>
    <p class="fl-note">Scenario fleet with generic aircraft classes. In a real deployment battery health and hours come from the aircraft flight logs.</p>
  </div>`;
}

// ---------- 3D model viewer ----------

const TURNTABLE = 'assets/media/fleet/drone-turntable';
const FRAMES = 36;
let lib = null;
let stillProbe = null;

function webglOk() {
  try { const c = document.createElement('canvas'); return Boolean(c.getContext('webgl2') || c.getContext('webgl')); } catch { return false; }
}
function stillOk() {
  stillProbe ??= fetch(`${TURNTABLE}/frame-00.png`, { method: 'HEAD' }).then((r) => r.ok).catch(() => false);
  return stillProbe;
}

/** Pre-rendered 36-frame turntable of the same model: drag to turn, no WebGL needed. */
async function mountTurntable(view) {
  if (!(await stillOk())) { view.innerHTML = '<div class="fl-load">3D view needs WebGL in this browser.</div>'; return; }
  const src = (i) => `${TURNTABLE}/frame-${String(i).padStart(2, '0')}.png`;
  view.innerHTML = `<img class="fl-turn" alt="Drone model, drag to turn" draggable="false" src="${src(4)}"><div class="fl-shadow"></div>`;
  const img = view.querySelector('img');
  for (let i = 0; i < FRAMES; i++) new Image().src = src(i);
  let f = 4, auto = true, x0 = null, f0 = 0, zoom = 1;
  const show = () => { img.src = src(((f % FRAMES) + FRAMES) % FRAMES); img.style.transform = `scale(${zoom})`; };
  const tick = setInterval(() => { if (!img.isConnected) return clearInterval(tick); if (auto) { f++; show(); } }, 140);
  img.addEventListener('pointerdown', (e) => { auto = false; x0 = e.clientX; f0 = f; img.setPointerCapture(e.pointerId); });
  img.addEventListener('pointermove', (e) => { if (x0 === null) return; f = f0 - Math.round((e.clientX - x0) / 12); show(); });
  img.addEventListener('pointerup', () => { x0 = null; });
  const stage = view.closest('.fl-stage');
  const onClick = (e) => {
    const z = e.target.closest('[data-fl-zoom]');
    if (z) { zoom = Math.max(0.7, Math.min(1.5, zoom + Number(z.dataset.flZoom) * 0.12)); show(); return; }
    if (e.target.closest('[data-fl-reset]')) { zoom = 1; f = 4; auto = true; show(); }
  };
  stage.addEventListener('click', onClick);
  active = { stop() { clearInterval(tick); stage.removeEventListener('click', onClick); } };
}
let sceneTemplate = null;
let thumbCache = null;
let active = null;

async function loadLib() {
  if (lib) return lib;
  const [THREE, { GLTFLoader }, { OrbitControls }] = await Promise.all([import('three'), import('../../vendor/three/loaders/GLTFLoader.js'), import('../../vendor/three/OrbitControls.js')]);
  lib = { THREE, GLTFLoader, OrbitControls };
  return lib;
}

async function loadModel() {
  if (sceneTemplate) return sceneTemplate;
  const { GLTFLoader } = await loadLib();
  sceneTemplate = await new Promise((res, rej) => new GLTFLoader().load(MODEL_URL, (g) => res(g.scene), undefined, rej));
  return sceneTemplate;
}

function buildScene(THREE, model, w, h) {
  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(32, w / h, 0.01, 100);
  scene.add(new THREE.HemisphereLight(0xffffff, 0xd9e6df, 2.2));
  const key = new THREE.DirectionalLight(0xffffff, 2.4); key.position.set(3, 5, 4); scene.add(key);
  const rim = new THREE.DirectionalLight(0xe9d2a6, 1.2); rim.position.set(-4, 2, -3); scene.add(rim);
  const obj = model.clone(true);
  const box = new THREE.Box3().setFromObject(obj);
  const size = box.getSize(new THREE.Vector3()), centre = box.getCenter(new THREE.Vector3());
  const k = 2 / Math.max(size.x, size.y, size.z);
  obj.scale.setScalar(k);
  obj.position.sub(centre.multiplyScalar(k));
  scene.add(obj);
  cam.position.set(2.1, 1.25, 2.4); cam.lookAt(0, 0, 0);
  return { scene, cam };
}

function makeRenderer(THREE, w, h, canvas) {
  const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, canvas, preserveDrawingBuffer: !canvas });
  r.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  r.setSize(w, h, false);
  r.outputColorSpace = THREE.SRGBColorSpace;
  r.toneMapping = THREE.ACESFilmicToneMapping;
  r.toneMappingExposure = 1.05;
  return r;
}

/** One static render of the model, reused for every quad thumbnail in the list. */
async function thumbnail() {
  if (thumbCache) return thumbCache;
  const { THREE } = await loadLib();
  const model = await loadModel();
  const w = 520, h = 300;
  const r = makeRenderer(THREE, w, h);
  const { scene, cam } = buildScene(THREE, model, w, h);
  cam.position.set(2.0, 0.95, 2.6); cam.lookAt(0, -0.05, 0);
  r.render(scene, cam);
  thumbCache = r.domElement.toDataURL('image/png');
  r.dispose();
  return thumbCache;
}

/** Called after the fleet view mounts. */
export async function mountFleet() {
  if (active) { active.stop(); active = null; }
  const view = document.getElementById('fl-view');
  if (!view) return;
  // Wind from the live weather desk (shared cache), when it is reachable.
  import('./weather.js').then(({ getData }) => getData()).then((d) => {
    const c = d?.point?.current;
    const el = document.querySelector('#fl-wind b');
    if (!c || !el?.isConnected) return;
    const w = Math.round(c.wind_speed_10m * 10) / 10, g = Math.round(c.wind_gusts_10m * 10) / 10;
    el.textContent = `${w} m/s`;
    const p = document.getElementById('fl-wx');
    if (p) { p.dataset.base ??= p.textContent; p.textContent = `${p.dataset.base} · wind ${w} m/s, gusts ${g} m/s${d.live ? '' : ' (replayed station)'}`; }
  }).catch(() => {});
  const hasGL = webglOk();
  try {
    const url = (await stillOk()) ? `${TURNTABLE}/frame-04.png` : hasGL ? await thumbnail() : null;
    if (!url) throw new Error('no thumbnail');
    for (const el of document.querySelectorAll('.fl-item .pic[data-thumb="quad"]')) if (!el.querySelector('img')) el.insertAdjacentHTML('afterbegin', `<img alt="" src="${url}">`);
  } catch { /* thumbnails stay empty; the list still works */ }
  const track = document.querySelector('.fl-track');
  const on = track?.querySelector('.fl-item.on');
  if (on) track.scrollLeft = on.offsetLeft - track.offsetLeft - (track.clientWidth - on.offsetWidth) / 2;
  for (const b of document.querySelectorAll('[data-fl-scroll]')) b.onclick = () => track.scrollBy({ left: Number(b.dataset.flScroll) * track.clientWidth * 0.8, behavior: 'smooth' });
  if (view.dataset.kind !== 'quad' || !view.isConnected) return;
  if (!hasGL) { mountTurntable(view); return; }
  const { THREE, OrbitControls } = await loadLib();
  let model;
  try { model = await loadModel(); } catch { view.innerHTML = '<div class="fl-load">3D model unavailable.</div>'; return; }
  if (!view.isConnected) return;
  view.innerHTML = '<canvas aria-label="3D model of the drone. Drag to turn."></canvas><div class="fl-shadow"></div>';
  const canvas = view.querySelector('canvas');
  const r = makeRenderer(THREE, view.clientWidth, view.clientHeight, canvas);
  const { scene, cam } = buildScene(THREE, model, view.clientWidth, view.clientHeight);
  const ctl = new OrbitControls(cam, canvas);
  Object.assign(ctl, { enableDamping: true, enablePan: false, enableZoom: false, autoRotate: true, autoRotateSpeed: 1.6, minPolarAngle: 0.35, maxPolarAngle: 1.45 });
  const home = cam.position.clone();
  let dist = 1, raf = 0, stopped = false;
  const loop = () => {
    if (stopped || !canvas.isConnected) { r.dispose(); return; }
    ctl.update(); r.render(scene, cam); raf = requestAnimationFrame(loop);
  };
  loop();
  const stage = view.closest('.fl-stage');
  const onClick = (e) => {
    const z = e.target.closest('[data-fl-zoom]');
    if (z) { dist = Math.max(0.6, Math.min(1.6, dist - Number(z.dataset.flZoom) * 0.15)); cam.position.setLength(home.length() * dist); return; }
    if (e.target.closest('[data-fl-reset]')) { dist = 1; cam.position.copy(home); ctl.autoRotate = true; }
  };
  stage.addEventListener('click', onClick);
  canvas.addEventListener('pointerdown', () => { ctl.autoRotate = false; });
  const ro = new ResizeObserver(() => { const W = view.clientWidth, H = view.clientHeight; if (W && H) { r.setSize(W, H, false); cam.aspect = W / H; cam.updateProjectionMatrix(); } });
  ro.observe(view);
  active = { stop() { stopped = true; cancelAnimationFrame(raf); ro.disconnect(); stage.removeEventListener('click', onClick); ctl.dispose(); r.dispose(); } };
}
