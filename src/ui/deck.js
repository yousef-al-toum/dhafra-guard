// Aerial flight deck: a satellite map of the Al Mirfa coast with the patrol drones moving on
// their routes (view cone, dashed route, route length), hatched incident areas, an alert queue
// on the left and the four drone feeds on the right. Click a drone or a feed for the full view:
// the video with a flight display (heading, altitude, speed, battery, distance home), a small map
// and Pause / Return home / Land buttons. The feeds are recorded clips played back and the
// buttons only move the drone on this screen; no aircraft is linked.

import { html, raw, esc, fmtAgo } from './dom.js';
import { byId, caseOfObservation, detectionsOf } from '../domain/store.js';

const TILE = 256;
const TILE_URL = (z, x, y) => `https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2020_3857/default/g/${z}/${y}/${x}.jpg`;
const MIN_Z = 12, MAX_Z = 16;
const DOCK = [53.4830, 24.0975];
const MAP_SPEED = 45;   // metres per second the drones move on the map (about 5x real time)
const FLY_SPEED = 8.6;  // metres per second shown on the flight display

// ---------- geometry ----------
const proj = ([lon, lat], z) => {
  const s = TILE * 2 ** z, sn = Math.sin((lat * Math.PI) / 180);
  return [((lon + 180) / 360) * s, (0.5 - Math.log((1 + sn) / (1 - sn)) / (4 * Math.PI)) * s];
};
const unproj = ([x, y], z) => {
  const s = TILE * 2 ** z, n = Math.PI - (2 * Math.PI * y) / s;
  return [(x / s) * 360 - 180, (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)))];
};
const mpp = (lat, z) => (156543.03392 * Math.cos((lat * Math.PI) / 180)) / 2 ** z;
const toM = ([lon, lat], [lon0, lat0]) => [(lon - lon0) * 111320 * Math.cos((lat0 * Math.PI) / 180), (lat - lat0) * 110540];
const fromM = ([x, y], [lon0, lat0]) => [lon0 + x / (111320 * Math.cos((lat0 * Math.PI) / 180)), lat0 + y / 110540];
const distM = (a, b) => Math.hypot(...toM(a, b));
const bearing = (a, b) => { const [x, y] = toM(b, a); return (Math.atan2(x, y) * 180 / Math.PI + 360) % 360; };

/** Shape in local metres (x east, y north), rotated by deg and placed at centre. */
function place(centre, pts, deg = 0) {
  const r = (deg * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
  return pts.map(([x, y]) => fromM([x * c - y * s, x * s + y * c], centre));
}
function lawnmower(legs, len, gap) {
  const p = [];
  for (let i = 0; i < legs; i++) { const y = (i - (legs - 1) / 2) * gap; p.push(i % 2 ? [len / 2, y] : [-len / 2, y], i % 2 ? [-len / 2, y] : [len / 2, y]); }
  return p;
}
const orbit = (r, n = 28) => Array.from({ length: n }, (_, i) => [Math.cos((i / n) * 2 * Math.PI) * r, Math.sin((i / n) * 2 * Math.PI) * r]);
const zigzag = (n, len, amp) => Array.from({ length: n }, (_, i) => [-len / 2 + (i / (n - 1)) * len, i % 2 ? amp : -amp]);

const PATROL = {
  'UAV-01': { route: () => place([53.4628, 24.1112], lawnmower(4, 520, 75), 32), loop: 'close', alt: 60, kind: 'Survey line' },
  'UAV-02': { route: () => place([53.4652, 24.1131], orbit(115)), loop: 'close', alt: 45, kind: 'Orbit' },
  'UAV-03': { route: () => place([53.4757, 24.1012], zigzag(7, 760, 70), -12), loop: 'pingpong', alt: 35, kind: 'Edge inspection' },
  'UAV-04': { route: () => place([53.4590, 24.1250], [[-480, -60], [480, -60], [480, 60], [-480, 60]], 58), loop: 'close', alt: 80, kind: 'Transect' },
};

function buildPath(coords, loop) {
  const pts = loop === 'pingpong' ? [...coords, ...coords.slice(1, -1).reverse()] : coords;
  const seg = [];
  let total = 0;
  for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; const d = distM(a, b); seg.push({ a, b, d, at: total }); total += d; }
  return { pts, seg, total, shown: coords };
}
function along(path, d) {
  let t = ((d % path.total) + path.total) % path.total;
  const s = path.seg.find((g) => t >= g.at && t < g.at + g.d) ?? path.seg[0];
  const k = (t - s.at) / s.d;
  return { pos: [s.a[0] + (s.b[0] - s.a[0]) * k, s.a[1] + (s.b[1] - s.a[1]) * k], hdg: bearing(s.a, s.b) };
}

// ---------- state that survives page re-renders ----------
const deck = {
  view: null,           // { center, zoom }
  live: null,           // drone id in the full view
  focus: null,          // observation id highlighted from the queue
  filter: 'all',
  cmd: {},              // drone id -> { mode: 'paused'|'rth'|'landing'|'landed', at, from, pos, hdg, alt }
  t0: Date.now() - 4 * 60e3,
  feeds: [],
  s: null,
  armed: null,
};
const paths = Object.fromEntries(Object.entries(PATROL).map(([id, p]) => [id, buildPath(p.route(), p.loop)]));

/** Where each drone is now, its heading, altitude, speed and mode. */
function droneNow(id, now = Date.now()) {
  const p = paths[id], c = deck.cmd[id];
  const offset = { 'UAV-01': 0, 'UAV-02': 300, 'UAV-03': 700, 'UAV-04': 1200 }[id] ?? 0;
  const base = PATROL[id].alt;
  if (!c) { const { pos, hdg } = along(p, ((now - deck.t0) / 1000) * MAP_SPEED + offset); return { pos, hdg, alt: base, spd: FLY_SPEED, mode: 'patrol' }; }
  const dt = (now - c.at) / 1000;
  if (c.mode === 'paused') return { pos: c.pos, hdg: c.hdg, alt: c.alt, spd: 0, mode: 'paused' };
  if (c.mode === 'rth') {
    const d = distM(c.pos, DOCK), run = Math.min(d, dt * MAP_SPEED);
    if (run >= d) { const descend = Math.max(0, c.alt - (dt - d / MAP_SPEED) * 3); return { pos: DOCK, hdg: c.hdg, alt: descend, spd: 0, mode: descend > 0 ? 'rth' : 'docked' }; }
    const k = run / d;
    return { pos: [c.pos[0] + (DOCK[0] - c.pos[0]) * k, c.pos[1] + (DOCK[1] - c.pos[1]) * k], hdg: bearing(c.pos, DOCK), alt: c.alt, spd: 12, mode: 'rth' };
  }
  if (c.mode === 'landing') { const alt = Math.max(0, c.alt - dt * 2.5); return { pos: c.pos, hdg: c.hdg, alt, spd: 0, vs: alt > 0 ? -2.5 : 0, mode: alt > 0 ? 'landing' : 'landed' }; }
  return { pos: c.pos, hdg: c.hdg, alt: c.alt, spd: 0, mode: c.mode };
}
const MODE_LABEL = { patrol: 'On patrol', paused: 'Hovering', rth: 'Returning home', docked: 'At the dock', landing: 'Landing', landed: 'Landed' };
const battery = (id, now = Date.now()) => Math.max(18, Math.round(({ 'UAV-01': 81, 'UAV-02': 74, 'UAV-03': 88, 'UAV-04': 69 }[id] ?? 80) - (now - deck.t0) / 60e3 * 0.6));

// ---------- alert queue ----------
function causeOf(s, o) {
  const labels = [...new Set(detectionsOf(s, o.id).filter((d) => d.reviewStatus !== 'rejected').map((d) => d.label.replace(/^possible_/, '').replace(/_/g, ' ')))];
  return labels.length ? labels.slice(0, 3).join(', ') : o.observationType?.replace(/_/g, ' ') ?? 'reported item';
}
function queueItems(s) {
  return s.observations.filter((o) => o.status !== 'REJECTED' && o.location?.coordinates).map((o) => {
    const k = caseOfObservation(s, o.id);
    const dets = detectionsOf(s, o.id);
    const pending = dets.filter((d) => d.reviewStatus === 'unreviewed').length;
    const tone = k ? (k.status === 'CLOSED' ? 'done' : (k.priority.override?.band ?? k.priority.band) === 'HIGH' ? 'crit' : 'warn') : pending ? 'warn' : 'info';
    const group = k ? (k.status === 'CLOSED' ? 'closed' : 'case') : 'review';
    return { o, k, dets, pending, tone, group };
  }).sort((a, b) => ({ review: 0, case: 1, closed: 2 }[a.group] - { review: 0, case: 1, closed: 2 }[b.group]) || Date.parse(b.o.ingestedAt) - Date.parse(a.o.ingestedAt));
}
function noteFor(q) {
  if (q.k?.status === 'CLOSED') return `Closed as ${q.k.ref}. Kept for the record.`;
  if (q.k) return `${q.k.ref} is open (${q.k.status.replace(/_/g, ' ').toLowerCase()}). ${q.dets.length} region${q.dets.length === 1 ? '' : 's'} on the capture.`;
  if (q.pending) return `${q.pending} of ${q.dets.length} marked region${q.dets.length === 1 ? '' : 's'} still need a reviewer.`;
  return `${q.dets.length} region${q.dets.length === 1 ? '' : 's'} reviewed. Ready to open a case.`;
}

// ---------- view ----------
const ICON = {
  drone: '<circle cx="5" cy="5" r="2.5"/><circle cx="19" cy="5" r="2.5"/><circle cx="5" cy="19" r="2.5"/><circle cx="19" cy="19" r="2.5"/><path d="M7 7l3.5 3.5M17 7l-3.5 3.5M7 17l3.5-3.5M17 17l-3.5-3.5"/><rect x="9.5" y="9.5" width="5" height="5" rx="1.2"/>',
  pin: '<path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/>',
  bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>',
  spark: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/>',
  tag: '<path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="7.5" r="1.5"/>',
  battery: '<rect x="3" y="7" width="16" height="10" rx="2"/><path d="M21 10v4"/>',
  home: '<path d="M4 11l8-7 8 7"/><path d="M6 10v10h12V10"/>',
  pause: '<path d="M9 5v14M15 5v14"/>',
  play: '<path d="M7 5l12 7-12 7z"/>',
  land: '<path d="M12 3v12M7 10l5 5 5-5"/><path d="M4 20h16"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  expand: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
};
const ic = (n, s = 16) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[n]}</svg>`;

export function viewDeck(s, feeds) {
  deck.s = s;
  deck.feeds = feeds;
  const items = queueItems(s);
  const shown = items.filter((q) => deck.filter === 'all' || q.group === deck.filter);
  const count = (g) => items.filter((q) => q.group === g).length;
  const asset = (o) => byId(s.assets, o.evidenceAssetId);
  return html`<div class="deck" id="deck">
    <aside class="dk-queue" aria-label="Alerts">
      <div class="dk-qh"><b>${raw(ic('bell'))} Alerts</b><span>${items.length}</span></div>
      <div class="dk-tabs" role="tablist">${[['all', 'All', items.length], ['review', 'To review', count('review')], ['case', 'In a case', count('case')], ['closed', 'Closed', count('closed')]].map(([k, l, n]) => html`<button role="tab" data-dk-filter="${k}" aria-selected="${deck.filter === k}">${l} <i>${n}</i></button>`)}</div>
      <div class="dk-cards">${shown.map((q) => html`<article class="dk-card ${q.tone} ${deck.focus === q.o.id ? 'on' : ''}" data-dk-focus="${q.o.id}">
        <div class="dk-card-top">${asset(q.o)?.src ? html`<img src="${asset(q.o).src}" alt="" loading="lazy">` : ''}<div><b>${q.o.title}</b><span class="dk-flag ${q.tone}">${q.k ? q.k.ref : q.pending ? 'Needs review' : 'Reviewed'}</span><small>${fmtAgo(q.o.ingestedAt)} · ${q.o.id}</small></div></div>
        <dl><dt>${raw(ic('pin', 13))} Location</dt><dd>${byId(s.zones, q.o.zoneId)?.name ?? 'Al Mirfa coast'}</dd><dt>${raw(ic('tag', 13))} Cause</dt><dd>${causeOf(s, q.o)}</dd></dl>
        <p class="dk-note">${raw(ic('spark', 13))}<span>${noteFor(q)}</span></p>
        <div class="dk-card-act">${q.k ? html`<a class="btn sm" href="#/cases/${q.k.id}">Open ${q.k.ref}</a>` : html`<a class="btn sm primary" href="#/observations/${q.o.id}">Review capture</a>`}<button class="btn sm ghost" data-dk-focus="${q.o.id}" data-dk-zoom="1">Show on map</button></div>
      </article>`)}</div>
    </aside>

    <div class="dk-map" id="dk-map" aria-label="Satellite map with patrol drones">
      <div class="dk-tiles" aria-hidden="true"></div>
      <svg class="dk-svg"><defs><pattern id="dk-hatch" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="7" height="7" fill="rgba(229,72,77,.16)"/><line x1="0" y1="0" x2="0" y2="7" stroke="rgba(255,120,110,.85)" stroke-width="2"/></pattern>
        <pattern id="dk-hatch-w" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="7" height="7" fill="rgba(232,169,58,.14)"/><line x1="0" y1="0" x2="0" y2="7" stroke="rgba(244,196,110,.9)" stroke-width="2"/></pattern></defs><g class="dk-dyn"></g></svg>
      <div class="dk-devs">${feeds.map((f) => html`<button class="dk-dev" data-dk-live="${f.id}"><b>${f.id}</b><span class="dk-dev-mode" data-mode-for="${f.id}">On patrol</span><span class="dk-gps" data-gps-for="${f.id}">--</span><span class="dk-dev-bat" data-bat-for="${f.id}">${raw(ic('battery', 13))} ${battery(f.id)}%</span></button>`)}</div>
      <div class="dk-zoom"><button data-dk-z="1" aria-label="Zoom in">+</button><button data-dk-z="-1" aria-label="Zoom out">−</button><button data-dk-fit aria-label="Show all">${raw(ic('expand', 15))}</button></div>
      <div class="dk-legend"><span><i class="lg-route"></i>Patrol route</span><span><i class="lg-cone"></i>Camera view</span><span><i class="lg-inc"></i>Incident area</span><span><i class="lg-rev"></i>To review</span></div>
      <div class="dk-attr">Imagery: Sentinel-2 cloudless by EOX (CC BY 4.0) · Drone motion shown at about 5x</div>
    </div>

    <aside class="dk-feeds" aria-label="Drone feeds">
      <div class="dk-qh"><b>${raw(ic('drone'))} Feeds</b><span>Click for full view</span></div>
      ${feeds.map((f) => { const zone = f.zone && byId(s.zones, f.zone); return html`<button class="dk-feed" data-dk-live="${f.id}">
        <div class="cam"><video src="${f.video}" poster="${f.poster}" muted autoplay loop playsinline preload="metadata" aria-hidden="true"></video>${f.layer}</div>
        <span class="dk-feed-tl"><i class="rec"></i>${f.id}</span><span class="dk-feed-tr">Replay</span>
        <span class="dk-feed-bl"><b>${zone?.name ?? 'Al Mirfa coast'}</b><span class="dk-gps" data-gps-for="${f.id}">--</span></span><span class="dk-feed-br" data-bat-for="${f.id}">${raw(ic('battery', 12))} ${battery(f.id)}%</span>
      </button>`; })}
    </aside>

    <section class="dk-live" id="dk-live" ${deck.live ? '' : 'hidden'} aria-label="Drone full view">${raw(liveHtml(deck.live))}</section>
  </div>`;
}

function liveHtml(id) {
  const f = deck.feeds.find((x) => x.id === id);
  if (!f) return '';
  const zone = f.zone && byId(deck.s.zones, f.zone);
  const layer = typeof f.layer === 'string' ? f.layer : f.layer?.value ?? '';
  const ticks = Array.from({ length: 73 }, (_, i) => i * 5 - 0).map((d) => `<span style="left:${d * 4}px" class="${d % 45 === 0 ? 'big' : d % 15 === 0 ? 'mid' : ''}">${d % 45 === 0 ? ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW', 'N'][d / 45] : d % 15 === 0 ? d : ''}</span>`).join('');
  return `<div class="dk-lv">
    <div class="dk-lv-video"><div class="cam"><video src="${esc(f.video)}" poster="${esc(f.poster)}" muted autoplay loop playsinline aria-hidden="true"></video>${layer}</div>
      <div class="dk-hud">
        <div class="dk-hud-top"><span class="dk-pill rec"><i></i>REC <b data-hud="rec">00:00</b></span><span class="dk-pill">${esc(f.id)} · ${esc(zone?.name ?? 'Al Mirfa coast')}</span><span class="dk-pill warn" title="Recorded clip played back, not a live link">Scenario replay</span>
          <span class="dk-pill right">${ic('battery', 14)} <b data-hud="bat">--</b>%</span><span class="dk-pill">GPS <b>18</b></span></div>
        <div class="dk-compass"><div class="dk-tape" data-hud="tape">${ticks}</div><b data-hud="hdg">000°</b><i></i></div>
        <div class="dk-ret"><i></i><i></i><i></i><i></i><b></b></div>
        <div class="dk-alt"><span>ALT</span><b data-hud="alt">--</b><em>m AGL</em></div>
        <div class="dk-spd"><span>H.S</span><b data-hud="spd">--</b><em>m/s</em><span>V.S</span><b data-hud="vs">0.0</b><em>m/s</em></div>
        <div class="dk-hud-bot"><span>Home <b data-hud="home">--</b></span><span>GPS <b data-hud="gps">--</b></span><span>Mode <b data-hud="mode">--</b></span><span>Task <b>${esc(f.task)}</b></span></div>
        <div class="dk-msg" data-hud="msg" hidden></div>
      </div>
      <div class="dk-pip" id="dk-pip"><div class="dk-tiles"></div><svg class="dk-svg"><g class="dk-dyn"></g></svg></div>
    </div>
    <div class="dk-lv-bar">
      <div class="dk-lv-tabs">${deck.feeds.map((x) => `<button data-dk-live="${x.id}" aria-selected="${x.id === id}">${x.id}</button>`).join('')}</div>
      <div class="dk-lv-ctl">
        <button class="dk-ctl" data-dk-cmd="pause">${ic('pause', 18)}<span data-hud="pauseLabel">Pause</span></button>
        <button class="dk-ctl" data-dk-cmd="rth">${ic('home', 18)}<span>Return home</span></button>
        <button class="dk-ctl danger" data-dk-cmd="land">${ic('land', 18)}<span data-hud="landLabel">Land now</span></button>
      </div>
      <a class="dk-ctl ghost" href="#/observations/${esc(f.obs ?? '')}" ${f.obs ? '' : 'hidden'}>Open capture</a>
      <button class="dk-ctl ghost" data-dk-close>${ic('close', 18)}<span>Back to map</span></button>
    </div>
  </div>`;
}

// ---------- map renderer ----------
function makeMap(el, getView, setView, { interactive = true } = {}) {
  const tiles = el.querySelector('.dk-tiles'), svg = el.querySelector('.dk-svg'), dyn = el.querySelector('.dk-dyn');
  let key = '';
  function frame() {
    const w = el.clientWidth || 600, h = el.clientHeight || 400, v = getView();
    const c = proj(v.center, v.zoom), x0 = c[0] - w / 2, y0 = c[1] - h / 2;
    const k = `${w}x${h}@${v.zoom}:${x0.toFixed(1)},${y0.toFixed(1)}`;
    if (k !== key) {
      key = k;
      let out = '';
      const n = 2 ** v.zoom;
      for (let tx = Math.floor(x0 / TILE); tx <= Math.floor((x0 + w) / TILE); tx++) for (let ty = Math.floor(y0 / TILE); ty <= Math.floor((y0 + h) / TILE); ty++) {
        if (ty < 0 || ty >= n) continue;
        out += `<img alt="" draggable="false" src="${TILE_URL(v.zoom, ((tx % n) + n) % n, ty)}" style="left:${Math.round(tx * TILE - x0)}px;top:${Math.round(ty * TILE - y0)}px">`;
      }
      tiles.innerHTML = out;
      svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    }
    return { pt: (ll) => { const p = proj(ll, v.zoom); return [p[0] - x0, p[1] - y0]; }, m: 1 / mpp(v.center[1], v.zoom), w, h, dyn, zoom: v.zoom };
  }
  if (interactive) {
    let drag = null;
    el.addEventListener('pointerdown', (e) => { if (e.target.closest('button,a,[data-dk-live]')) return; const v = getView(); drag = { x: e.clientX, y: e.clientY, c: proj(v.center, v.zoom), moved: false }; el.setPointerCapture(e.pointerId); });
    el.addEventListener('pointermove', (e) => { if (!drag) return; const v = getView(); drag.moved = true; setView({ center: unproj([drag.c[0] - (e.clientX - drag.x), drag.c[1] - (e.clientY - drag.y)], v.zoom), zoom: v.zoom }); });
    const end = () => { drag = null; };
    el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
    el.addEventListener('wheel', (e) => { e.preventDefault(); const v = getView(); const z = Math.max(MIN_Z, Math.min(MAX_Z, v.zoom + (e.deltaY < 0 ? 1 : -1))); if (z !== v.zoom) setView({ center: v.center, zoom: z }); }, { passive: false });
  }
  return frame;
}

function cone(m, pos, hdg, lenM, spreadDeg) {
  const [x, y] = m.pt(pos), L = lenM * m.m;
  const a1 = ((hdg - spreadDeg / 2) * Math.PI) / 180, a2 = ((hdg + spreadDeg / 2) * Math.PI) / 180;
  return `<path d="M${x.toFixed(1)},${y.toFixed(1)} L${(x + Math.sin(a1) * L).toFixed(1)},${(y - Math.cos(a1) * L).toFixed(1)} A${L.toFixed(1)},${L.toFixed(1)} 0 0 1 ${(x + Math.sin(a2) * L).toFixed(1)},${(y - Math.cos(a2) * L).toFixed(1)} Z" class="dk-cone"/>`;
}
/** Top view of a quadcopter (front rotors marked), turned to the heading. */
const quadIcon = (hdg, k) => `<g class="quad" transform="rotate(${hdg.toFixed(0)}) scale(${k})"><path d="M-5,-5 L5,5 M5,-5 L-5,5" class="arm"/>
  <circle cx="-5.2" cy="-5.2" r="3" class="rotor front"/><circle cx="5.2" cy="-5.2" r="3" class="rotor front"/><circle cx="-5.2" cy="5.2" r="3" class="rotor"/><circle cx="5.2" cy="5.2" r="3" class="rotor"/>
  <rect x="-2.6" y="-3.4" width="5.2" height="6.8" rx="1.6" class="hull"/><circle cx="0" cy="-2" r="0.9" class="cam"/></g>`;

/** Position as degrees north and east, 5 decimals (about 1 m). */
const gps = ([lon, lat]) => `${lat.toFixed(5)}° N, ${lon.toFixed(5)}° E`;
const fmtDist = (m) => (m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m)} m`);

function drawMain(m, now) {
  const s = deck.s;
  let out = '';
  // Incident areas.
  for (const q of queueItems(s)) {
    if (q.group === 'closed' && deck.focus !== q.o.id) continue;
    const [x, y] = m.pt(q.o.location.coordinates), r = Math.max(10, Math.max(45, q.o.location.uncertaintyM ?? 40) * m.m);
    const on = deck.focus === q.o.id;
    out += `<g class="dk-inc ${q.group} ${on ? 'on' : ''}" data-dk-focus="${q.o.id}"><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r.toFixed(1)}" fill="url(#${q.group === 'review' ? 'dk-hatch-w' : 'dk-hatch'})"/>${on || m.zoom >= 15 ? `<text x="${x.toFixed(1)}" y="${(y - r - 6).toFixed(1)}">${esc(q.k?.ref ?? q.o.id)}</text>` : ''}</g>`;
  }
  // Routes with their length.
  for (const [id, p] of Object.entries(paths)) {
    const pts = p.shown.map((c) => m.pt(c).map((v) => v.toFixed(1)).join(',')).join(' ');
    const closed = PATROL[id].loop === 'close';
    out += `<${closed ? 'polygon' : 'polyline'} points="${pts}" class="dk-route ${deck.live === id ? 'on' : ''}"/>`;
    const lab = m.pt(p.shown[Math.floor(p.shown.length / 2)]);
    out += `<g class="dk-dist"><rect x="${(lab[0] - 30).toFixed(1)}" y="${(lab[1] - 9).toFixed(1)}" width="60" height="18" rx="9"/><text x="${lab[0].toFixed(1)}" y="${(lab[1] + 4).toFixed(1)}">${fmtDist(p.total)}</text></g>`;
  }
  // Dock.
  const [dx, dy] = m.pt(DOCK);
  out += `<g class="dk-dock" transform="translate(${dx.toFixed(1)},${dy.toFixed(1)})"><rect x="-13" y="-13" width="26" height="26" rx="7"/><g transform="translate(-8,-8) scale(.67)" fill="none" stroke="#fff" stroke-width="2.2">${ICON.home}</g><text y="27">Dock</text></g>`;
  // Return lines, cones and drones.
  for (const id of Object.keys(PATROL)) {
    const d = droneNow(id, now);
    const [x, y] = m.pt(d.pos);
    if (d.mode === 'rth') { const [hx, hy] = m.pt(DOCK); out += `<line x1="${x.toFixed(1)}" y1="${y.toFixed(1)}" x2="${hx.toFixed(1)}" y2="${hy.toFixed(1)}" class="dk-rth"/>`; }
    if (d.alt > 0) out += cone(m, d.pos, d.hdg, 260, 64);
    out += `<g class="dk-drone ${deck.live === id ? 'on' : ''} m-${d.mode}" data-dk-live="${id}" transform="translate(${x.toFixed(1)},${y.toFixed(1)})">
      <circle r="17" class="halo"/><circle r="12" class="body"/>${quadIcon(d.hdg, 1)}
      <g transform="translate(16,-26)"><rect width="${id.length * 7.4 + 16}" height="20" rx="10"/><text x="8" y="14">${id}</text></g></g>`;
  }
  m.dyn.innerHTML = out;
}

function drawPip(m, id, now) {
  const d = droneNow(id, now), p = paths[id];
  const pts = p.shown.map((c) => m.pt(c).map((v) => v.toFixed(1)).join(',')).join(' ');
  const [x, y] = m.pt(d.pos);
  m.dyn.innerHTML = `<${PATROL[id].loop === 'close' ? 'polygon' : 'polyline'} points="${pts}" class="dk-route on"/>${d.alt > 0 ? cone(m, d.pos, d.hdg, 200, 64) : ''}
    <g class="dk-drone on" transform="translate(${x.toFixed(1)},${y.toFixed(1)})"><circle r="9" class="body"/>${quadIcon(d.hdg, 0.72)}</g>`;
}

function fit() {
  const el = document.getElementById('dk-map');
  if (!el) return;
  const all = Object.values(paths).flatMap((p) => p.shown).concat([DOCK]);
  const w = el.clientWidth || 800, h = el.clientHeight || 600;
  let z = MAX_Z;
  for (; z > MIN_Z; z--) {
    const ps = all.map((c) => proj(c, z));
    if (Math.max(...ps.map((p) => p[0])) - Math.min(...ps.map((p) => p[0])) <= w - 120 && Math.max(...ps.map((p) => p[1])) - Math.min(...ps.map((p) => p[1])) <= h - 140) break;
  }
  const lons = all.map((c) => c[0]), lats = all.map((c) => c[1]);
  deck.view = { center: [(Math.min(...lons) + Math.max(...lons)) / 2, (Math.min(...lats) + Math.max(...lats)) / 2 - 0.0012], zoom: z };
}

// ---------- mount ----------
let stopLoop = null;

function openLive(id) {
  deck.live = id;
  deck.armed = null;
  const sec = document.getElementById('dk-live');
  if (!sec) return;
  sec.innerHTML = liveHtml(id);
  sec.hidden = false;
  mountPip();
}
let pipFrame = null;
function mountPip() {
  const pip = document.getElementById('dk-pip');
  pipFrame = pip && deck.live ? makeMap(pip, () => ({ center: droneNow(deck.live).pos, zoom: 15 }), () => {}, { interactive: false }) : null;
}

function command(kind) {
  const id = deck.live;
  if (!id) return;
  const d = droneNow(id);
  const msg = document.querySelector('[data-hud="msg"]');
  const say = (t) => { if (msg) { msg.hidden = false; msg.textContent = t; clearTimeout(say.t); say.t = setTimeout(() => { msg.hidden = true; }, 4200); } };
  if (kind === 'pause') {
    if (deck.cmd[id]?.mode === 'paused') { delete deck.cmd[id]; deck.t0 = deck.t0; say('Resumed the patrol route (on this screen only).'); }
    else if (d.mode === 'patrol') { deck.cmd[id] = { mode: 'paused', at: Date.now(), pos: d.pos, hdg: d.hdg, alt: d.alt }; say('Hovering in place. Scenario replay: no aircraft is linked to this button.'); }
  } else if (kind === 'rth') {
    if (d.alt > 0 && d.mode !== 'rth') { deck.cmd[id] = { mode: 'rth', at: Date.now(), pos: d.pos, hdg: d.hdg, alt: d.alt }; say(`Returning home, ${fmtDist(distM(d.pos, DOCK))} to the dock. Scenario replay only.`); }
  } else if (kind === 'land') {
    if (deck.armed !== id) { deck.armed = id; const l = document.querySelector('[data-hud="landLabel"]'); if (l) l.textContent = 'Tap again to land'; say('Landing here puts the drone down on the spot. Tap again to confirm.'); return; }
    deck.armed = null;
    deck.cmd[id] = { mode: 'landing', at: Date.now(), pos: d.pos, hdg: d.hdg, alt: d.alt };
    say('Landing on the spot. Scenario replay only.');
  } else if (kind === 'reset') delete deck.cmd[id];
  const l = document.querySelector('[data-hud="landLabel"]');
  if (l) l.textContent = 'Land now';
}

/** Called after the Aerial view mounts. */
export function mountDeck() {
  if (stopLoop) stopLoop();
  const root = document.getElementById('deck');
  const mapEl = document.getElementById('dk-map');
  if (!root || !mapEl) return;
  if (!deck.view) fit();
  const frameMain = makeMap(mapEl, () => deck.view, (v) => { deck.view = v; });
  mountPip();
  const t0 = Date.now();

  root.addEventListener('click', (e) => {
    const t = e.target;
    const z = t.closest('[data-dk-z]');
    if (z) { deck.view = { ...deck.view, zoom: Math.max(MIN_Z, Math.min(MAX_Z, deck.view.zoom + Number(z.dataset.dkZ))) }; return; }
    if (t.closest('[data-dk-fit]')) { fit(); return; }
    const f = t.closest('[data-dk-filter]');
    if (f) { deck.filter = f.dataset.dkFilter; for (const b of root.querySelectorAll('[data-dk-filter]')) b.setAttribute('aria-selected', String(b === f)); for (const c of root.querySelectorAll('.dk-card')) { const g = queueItems(deck.s).find((q) => q.o.id === c.dataset.dkFocus)?.group; c.hidden = !(deck.filter === 'all' || g === deck.filter); } return; }
    const live = t.closest('[data-dk-live]');
    if (live) { e.preventDefault(); openLive(live.dataset.dkLive); return; }
    const cmd = t.closest('[data-dk-cmd]');
    if (cmd) { command(cmd.dataset.dkCmd); return; }
    if (t.closest('[data-dk-close]')) { deck.live = null; const sec = document.getElementById('dk-live'); sec.hidden = true; sec.innerHTML = ''; pipFrame = null; return; }
    const foc = t.closest('[data-dk-focus]');
    if (foc && !t.closest('a')) {
      deck.focus = foc.dataset.dkFocus;
      for (const c of root.querySelectorAll('.dk-card')) c.classList.toggle('on', c.dataset.dkFocus === deck.focus);
      const o = byId(deck.s.observations, deck.focus);
      if (o && (t.closest('[data-dk-zoom]') || foc.tagName === 'g')) deck.view = { center: o.location.coordinates, zoom: Math.max(deck.view.zoom, 15) };
      root.querySelector(`.dk-card[data-dk-focus="${deck.focus}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  });

  let raf = 0, lastGps = 0;
  const loop = () => {
    if (!root.isConnected) { stopLoop = null; return; }
    const now = Date.now();
    drawMain(frameMain(), now);
    for (const id of Object.keys(PATROL)) {
      const d = droneNow(id, now);
      for (const el of root.querySelectorAll(`[data-mode-for="${id}"]`)) el.textContent = MODE_LABEL[d.mode];
      if (now - lastGps > 450) for (const el of root.querySelectorAll(`[data-gps-for="${id}"]`)) el.textContent = gps(d.pos);
      for (const el of root.querySelectorAll(`[data-bat-for="${id}"] b, .dk-dev-bat[data-bat-for="${id}"]`)) if (el.tagName === 'SPAN') el.lastChild.textContent = ` ${battery(id, now)}%`;
    }
    if (now - lastGps > 450) lastGps = now;
    if (deck.live && pipFrame) {
      drawPip(pipFrame(), deck.live, now);
      const d = droneNow(deck.live, now);
      const set = (k, v) => { const el = root.querySelector(`[data-hud="${k}"]`); if (el && el.textContent !== v) el.textContent = v; };
      set('hdg', `${String(Math.round(d.hdg)).padStart(3, '0')}°`);
      const tape = root.querySelector('[data-hud="tape"]');
      if (tape) tape.style.transform = `translateX(${-(d.hdg + 360) % 360 * 4}px)`;
      set('alt', d.alt.toFixed(1));
      set('spd', d.spd.toFixed(1));
      set('vs', (d.vs ?? (d.mode === 'rth' && d.pos === DOCK ? -3 : 0)).toFixed(1));
      set('bat', String(battery(deck.live, now)));
      set('home', fmtDist(distM(d.pos, DOCK)));
      set('gps', gps(d.pos));
      set('mode', MODE_LABEL[d.mode]);
      set('pauseLabel', d.mode === 'paused' ? 'Resume' : 'Pause');
      const sec = Math.floor((now - t0) / 1000) + 754;
      set('rec', `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`);
    }
    raf = requestAnimationFrame(loop);
  };
  loop();
  stopLoop = () => cancelAnimationFrame(raf);
}
