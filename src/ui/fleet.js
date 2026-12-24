// Drone fleet: a light, product-style fleet screen in the brand colours. A strip of drones
// across the top, the fleet list on the left, the selected drone as a 3D model in the
// middle (drag to turn), figure tiles and drone details on the right, then the 12-hour
// flight timeline, the battery bay and the maintenance log.

import { html, raw, fmtAgo, fmtTime } from './dom.js';
import { byId } from '../domain/store.js';
import { can } from '../domain/permissions.js';
import { healthOf, STATUS_LABEL } from '../domain/fleet.js';
import { AIRCRAFT_TYPES, LINKS, OPERATING_MAX_C } from '../domain/aircraft.js';

const TONE = { ok: 'ok', caution: 'warn', grounded: 'crit' };
const STATUS_TONE = { READY: 'ok', IN_FLIGHT: 'info', CHARGING: 'info', MAINTENANCE: 'crit', GROUNDED: 'crit' };
const batTone = (h) => (h < 70 ? 'crit' : h < 80 ? 'warn' : 'ok');
const ROLE_ORDER = (a) => ({ Survey: 0, Thermal: 1, Scout: 2 })[AIRCRAFT_TYPES[a.type]?.tag] ?? 3;
const kindOf = (a) => (AIRCRAFT_TYPES[a.type] ? a.type : 'mavic3e');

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

const pill = (tone, text) => html`<span class="fl-pill ${tone}"><i></i>${text}</span>`;

const TONE_HEX = { ok: ['#2E7D5B', '#5FB58C'], warn: ['#B86E0E', '#E6B15E'], crit: ['#B93A2A', '#E07A6C'] };
const SEGS = 20;
const segBar = (v, t) => raw(`<span class="fl-seg ${t}">${Array.from({ length: SEGS }, (_, i) => `<i class="${i < Math.round((v / 100) * SEGS) ? 'on' : ''}"></i>`).join('')}</span>`);

/** Health score ring (the plain average of the four checks) and one segmented bar per check. */
function healthPanel(perf, h) {
  const score = Math.round(perf.reduce((n, p) => n + p[1], 0) / perf.length);
  const tone = h.state === 'grounded' ? 'crit' : h.state === 'caution' || score < 80 ? 'warn' : 'ok';
  const R = 64, C = 2 * Math.PI * R, arc = 0.75;
  const [c1, c2] = TONE_HEX[tone];
  const word = { ok: 'Cleared to fly', caution: 'Fly with care', grounded: 'Grounded' }[h.state];
  return html`<div class="fl-health">
    <div class="fl-score ${tone}">
      <svg viewBox="0 0 160 160" aria-hidden="true"><defs><linearGradient id="fl-sg" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient></defs>
        <circle cx="80" cy="80" r="${R}" class="trk" stroke-dasharray="${(C * arc).toFixed(1)} ${C.toFixed(1)}" transform="rotate(135 80 80)"/>
        <circle cx="80" cy="80" r="${R}" class="val" stroke="url(#fl-sg)" stroke-dasharray="${(C * arc * score / 100).toFixed(1)} ${C.toFixed(1)}" transform="rotate(135 80 80)"/>
        ${raw(Array.from({ length: 31 }, (_, i) => { const a = (135 + i * 9) * Math.PI / 180; return `<line x1="${(80 + Math.cos(a) * 50).toFixed(1)}" y1="${(80 + Math.sin(a) * 50).toFixed(1)}" x2="${(80 + Math.cos(a) * (i % 5 ? 47 : 44)).toFixed(1)}" y2="${(80 + Math.sin(a) * (i % 5 ? 47 : 44)).toFixed(1)}" class="tick"/>`; }).join(''))}
      </svg>
      <div class="lbl"><b>${score}</b><span>Health score</span></div>
      <em class="word"><i></i>${word}</em>
    </div>
    <div class="fl-rows">${perf.map(([l, v, t, hint]) => html`<div class="fl-row"><div class="tx"><b>${l}</b><span>${hint}</span></div>${segBar(v, t)}<em class="${t}">${v}%</em></div>`)}
      <p class="fl-fine">Score is the plain average of the four checks.</p></div>
  </div>`;
}

/** Top view of the drone with a callout per component, coloured by its state. */
function schematic(f, a, h, st) {
  const find = (re) => a.issues.find((i) => re.test(i.text));
  const motor = find(/motor|prop/i), cam = find(/gimbal|camera|lens/i);
  const sev = (i) => (i ? (i.severity === 'critical' ? 'crit' : 'warn') : 'ok');
  const best = h.packs.length ? Math.max(...h.packs.map((b) => b.health)) : 0;
  const parts = [
    { k: 'cam', at: [280, 96], box: [280, 22], t: sev(cam), title: 'Camera and gimbal', sub: cam ? 'Check dampers' : 'Calibrated' },
    { k: 'm1', at: [186, 78], box: [70, 44], t: 'ok', title: 'Motor M1', sub: 'Nominal' },
    { k: 'm2', at: [374, 78], box: [490, 44], t: 'ok', title: 'Motor M2', sub: 'Nominal' },
    { k: 'm3', at: [186, 222], box: [70, 256], t: sev(motor), title: 'Motor M3', sub: motor ? 'Replace before flight' : 'Nominal' },
    { k: 'm4', at: [374, 222], box: [490, 256], t: 'ok', title: 'Motor M4', sub: 'Nominal' },
    { k: 'bat', at: [262, 160], box: [70, 150], t: best < 70 ? 'crit' : best < 80 ? 'warn' : 'ok', title: 'Battery', sub: `${h.packs.length} pack${h.packs.length === 1 ? '' : 's'}, best ${best}% health` },
    { k: 'fc', at: [298, 160], box: [490, 150], t: a.firmware === f.latestFirmware ? 'ok' : 'warn', title: 'Flight controller', sub: a.firmware === f.latestFirmware ? `Firmware ${a.firmware}` : `${a.firmware}, update to ${f.latestFirmware}` },
  ];
  const tone = (k) => parts.find((p) => p.k === k).t;
  const rotor = (x, y, k) => `<g class="rot ${tone(k)}" transform="translate(${x},${y})"><circle r="44" class="guard"/><circle r="36" class="disc"/><g class="blades ${st === 'IN_FLIGHT' ? 'fast' : ''}"><rect x="-34" y="-3" width="68" height="6" rx="3"/><rect x="-3" y="-34" width="6" height="68" rx="3" opacity=".35"/></g><circle r="7" class="hub"/></g>`;
  const ok = parts.filter((p) => p.t === 'ok').length;
  return html`<div class="fl-sch">
    <div class="fl-sch-stage">
      <svg viewBox="0 0 560 300" aria-hidden="true">
        <defs><radialGradient id="fl-sch-bg" cx="50%" cy="50%" r="55%"><stop offset="0" stop-color="#FFFFFF"/><stop offset="1" stop-color="#EEF3EF"/></radialGradient>
          <pattern id="fl-grid" width="20" height="20" patternUnits="userSpaceOnUse"><path d="M20 0H0V20" fill="none" stroke="#DDE6E0" stroke-width=".7"/></pattern></defs>
        <rect width="560" height="300" rx="18" fill="url(#fl-grid)"/>
        ${raw(parts.map((p) => `<polyline points="${p.at.join(',')} ${p.box[0] < 280 ? p.box[0] + 64 : p.box[0] > 280 ? p.box[0] - 64 : p.box[0]},${p.box[1] + (p.box[1] < p.at[1] ? 12 : p.box[1] > p.at[1] ? -12 : 0)}" class="lead ${p.t}"/><circle cx="${p.at[0]}" cy="${p.at[1]}" r="4" class="node ${p.t}"/>`).join(''))}
        <g class="frame"><path d="M186 78 L374 222 M374 78 L186 222" class="arm"/>
          ${raw(rotor(186, 78, 'm1') + rotor(374, 78, 'm2') + rotor(186, 222, 'm3') + rotor(374, 222, 'm4'))}
          <rect x="242" y="110" width="76" height="82" rx="22" class="body"/><rect x="254" y="138" width="52" height="40" rx="10" class="pack ${tone('bat')}"/>
          <rect x="266" y="92" width="28" height="18" rx="7" class="gimbal ${tone('cam')}"/><circle cx="280" cy="101" r="4.5" class="lens"/></g>
        <text x="280" y="214" class="fwd">REAR</text><text x="280" y="64" class="fwd">FRONT</text>
      </svg>
      ${parts.map((p) => html`<div class="fl-call ${p.t}" style="left:${(p.box[0] / 560) * 100}%;top:${(p.box[1] / 300) * 100}%"><i></i><div><b>${p.title}</b><span>${p.sub}</span></div></div>`)}
    </div>
    <div class="fl-sch-foot"><span><b>${ok}</b> of ${parts.length} parts nominal</span>${a.issues.map((i) => html`<span class="iss ${i.severity === 'critical' ? 'crit' : 'warn'}">${i.text}</span>`)}</div>
  </div>`;
}

/** Charging rack: one segmented cell per pack, with a summary strip. */
function bay(f) {
  const packs = f.batteries.map((b) => ({ ...b, on: f.aircraft.find((x) => x.batteries.includes(b.id)) }));
  const live = packs.filter((b) => b.on);
  const avg = live.length ? Math.round(live.reduce((n, b) => n + b.health, 0) / live.length) : 0;
  const retire = live.filter((b) => b.health < 70).length, watch = live.filter((b) => b.health >= 70 && b.health < 80).length;
  const word = (b) => (!b.on ? 'Retired' : b.health < 70 ? 'Retire' : b.health < 80 ? 'Watch' : 'Good');
  return html`<div class="fl-bay2">
    <div class="fl-bay-sum">
      <div><span>In service</span><b>${live.length}</b><em>of ${packs.length} packs</em></div>
      <div><span>Average health</span><b class="${batTone(avg)}">${avg}%</b>${segBar(avg, batTone(avg))}</div>
      <div><span>Watch</span><b class="${watch ? 'warn' : ''}">${watch}</b><em>70 to 79%</em></div>
      <div><span>Retire now</span><b class="${retire ? 'crit' : ''}">${retire}</b><em>under 70%</em></div>
      <div><span>Total cycles</span><b>${live.reduce((n, b) => n + b.cycles, 0)}</b><em>packs in service</em></div>
    </div>
    <div class="fl-rack">${packs.map((b) => { const t = b.on ? batTone(b.health) : 'off'; const lit = Math.round(b.health / 10); return html`<div class="fl-cell ${t}" title="${b.id}: ${b.health}% health, ${b.cycles} cycles${b.on ? `, on ${b.on.id}` : ', retired'}">
      <div class="slot"><span class="cap"></span><span class="cellbody">${raw(Array.from({ length: 10 }, (_, i) => `<i class="${9 - i < lit ? 'on' : ''}"></i>`).join(''))}</span><span class="led"></span></div>
      <b>${b.health}%</b><span class="mono">${b.id}</span><em class="chip">${word(b)}</em><small>${b.cycles} cycles · ${b.on ? b.on.id : 'off the rack'}</small></div>`; })}</div>
  </div>`;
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

/** What this aircraft type carries, how it connects, and the remote control entry. */
function typeCard(s, user, a, st, h) {
  const t = AIRCRAFT_TYPES[a.type];
  if (!t) return '';
  const link = LINKS[t.link];
  const pilotOk = can(user, 'PLAN_MISSION', s.roles).ok;
  const flyable = st === 'READY' && h.state !== 'grounded';
  const spec = [
    ['Class', `${t.klass}, ${t.weightG} g`], ['Flight time', `${t.maxFlightMin} min max, plan ${t.sortieMin} min sorties`],
    ['Wind limit', `${t.maxWindMs} m/s`], ['Heat limit', `${OPERATING_MAX_C} °C operating ceiling`],
    ['Camera', `${t.rgbMp} MP RGB${t.thermal ? `, thermal ${t.thermal}` : ''}${t.multispectral ? `, multispectral ${t.multispectral}` : ''}`],
    ['RTK', t.rtk ?? 'Not available'], ['Planning cost', t.costAed ? `AED ${t.costAed.toLocaleString('en-US')}` : 'On request'],
  ];
  return html`<section class="fl-card fl-type"><div class="fl-card-h">${icon('chip', 16)}<b>${t.name}</b><span>${t.role}</span></div>
    <div class="fl-type-grid">
      <dl class="fl-spec">${spec.map(([k, v]) => html`<dt>${k}</dt><dd>${v}</dd>`)}</dl>
      <div><h4>Sensors</h4><ul class="fl-tlist">${t.sensors.map((x) => html`<li>${x}</li>`)}</ul>
        <h4>Used for</h4><ul class="fl-tlist">${t.uses.map((x) => html`<li>${x}</li>`)}</ul></div>
      <div class="fl-link"><h4>Connection</h4><p class="fl-link-name">${link.label}</p><p class="fl-fine">${t.control}</p>
        <ul class="fl-chips">${link.live.map((x) => html`<li>${x}</li>`)}</ul>
        <p class="fl-fine"><b>Remote control:</b> ${link.remote}.</p>
        ${t.link === 'cloud-verify' ? '' : html`<a class="btn sm ${flyable && pilotOk ? 'primary' : ''}" href="#/fleet/${a.id}/control">Open flight console${flyable ? '' : ' (view only)'}</a>`}
      </div>
    </div></section>`;
}

/** The hybrid fleet plan in one table: counts, sortie hours and planning cost. */
function fleetPlan(f) {
  const counts = {};
  for (const a of f.aircraft) counts[a.type] = (counts[a.type] ?? 0) + 1;
  const rows = Object.entries(counts).map(([k, n]) => ({ t: AIRCRAFT_TYPES[k], n })).filter((r) => r.t);
  const hours = rows.reduce((x, r) => x + (r.n * 3 * r.t.sortieMin) / 60, 0);
  return html`<section class="fl-card"><div class="fl-card-h">${icon('route', 16)}<b>Fleet plan</b><span>3 batteries per aircraft, conservative sorties</span></div>
    <table class="grid fl-fleetplan"><thead><tr><th>Type</th><th>Role</th><th>In this fleet</th><th>Sortie</th><th>Hours before recharge</th><th>Connection</th><th>Planning cost each</th></tr></thead>
    <tbody>${rows.map(({ t, n }) => html`<tr><td><b>${t.short}</b>${t.tag ? html` <em class="fl-tag t-${t.tag.toLowerCase()}">${t.tag}</em>` : ''}</td><td>${t.role}</td><td>${n}</td><td>${t.sortieMin} min</td><td>${((n * 3 * t.sortieMin) / 60).toFixed(2)} h</td><td>${LINKS[t.link].label}</td><td>${t.costAed ? `AED ${t.costAed.toLocaleString('en-US')}` : 'On request'}</td></tr>`)}</tbody>
    <tfoot><tr><td colspan="4"><b>Total</b></td><td><b>${hours.toFixed(2)} h</b></td><td colspan="2">Not continuous coverage: aircraft land to swap and charge.</td></tr></tfoot></table>
  </section>`;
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
  }).sort((x, y) => ROLE_ORDER(x.a) - ROLE_ORDER(y.a)); // Survey, then Thermal, then the Scouts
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
    ['Best pack health', best, batTone(best), h.packs.length ? `${h.packs.find((b) => b.health === best)?.id}, ${h.packs.length} on board` : 'No packs'],
    ['Service life', svcLeft, h.hoursToService <= 0 ? 'crit' : h.hoursToService <= 10 ? 'warn' : 'ok', h.hoursToService <= 0 ? 'Service overdue' : `${Math.round(h.hoursToService)} h to next service`],
    ['Firmware', a.firmware === f.latestFirmware ? 100 : 60, a.firmware === f.latestFirmware ? 'ok' : 'warn', a.firmware === f.latestFirmware ? `${a.firmware}, latest` : `${a.firmware}, ${f.latestFirmware} available`],
    ['Airframe', crit ? 20 : a.issues.length ? 70 : 100, crit ? 'crit' : a.issues.length ? 'warn' : 'ok', a.issues.length ? `${a.issues.length} open issue${a.issues.length === 1 ? '' : 's'}` : 'No open issues'],
  ];
  const prev = rows[(idx - 1 + rows.length) % rows.length].a.id, next = rows[(idx + 1) % rows.length].a.id;

  return html`<div class="fl">
    <div class="fl-car">
      <button class="fl-car-btn" data-fl-scroll="-1" aria-label="Scroll left">‹</button>
      <div class="fl-track" role="tablist" aria-label="Aircraft">${rows.map((r) => html`<a role="tab" href="#/fleet/${r.a.id}" aria-selected="${r === sel}" class="fl-item ${r === sel ? 'on' : ''}">
        <div class="top"><div><b>${r.a.id}</b><span>${r.a.model}</span>${AIRCRAFT_TYPES[r.a.type]?.tag ? html`<em class="fl-tag t-${AIRCRAFT_TYPES[r.a.type].tag.toLowerCase()}">${AIRCRAFT_TYPES[r.a.type].tag}</em>` : ''}</div>${pill(TONE[r.h.state], r.h.state === 'ok' ? 'Healthy' : r.h.state === 'caution' ? 'Check due' : 'Grounded')}</div>
        <div class="pic" data-thumb="${kindOf(r.a)}"><span class="bat ${batTone(r.best)}" title="Battery health of the best pack (capacity left), not charge">${icon('battery', 13)} ${r.best}% health</span></div>
        <div class="foot"><span>${r.a.role}</span><span class="st ${STATUS_TONE[r.st] ?? 'ok'}"><i></i>${STATUS_LABEL[r.st] ?? r.st}</span></div></a>`)}</div>
      <button class="fl-car-btn" data-fl-scroll="1" aria-label="Scroll right">›</button>
    </div>

    <div class="fl-grid">
      <section class="fl-main">
        <div class="fl-head"><div><h1><span class="big">${ready}</span> of ${f.aircraft.length} drones ready to fly</h1>
          <p id="fl-wx">${flying ? `${flying} in flight · ` : ''}${f.base}</p></div>
          ${AIRCRAFT_TYPES[a.type]?.link === 'cloud-verify' ? '' : html`<a class="fl-fly" href="#/fleet/${a.id}/control" aria-label="Open the flight console for ${a.id}">
            <span class="fl-fly-ic">${icon('cube', 22)}</span><span><b>Fly ${a.id}</b><em>Flight console · manual or auto survey</em></span><span class="fl-fly-go" aria-hidden="true">›</span></a>`}</div>
        <div class="fl-stage">
          <div class="fl-stage-top"><span class="fl-tag">${icon('cube', 15)} ${a.id} · ${a.model} · drag to turn</span>${pill(STATUS_TONE[st] ?? 'ok', STATUS_LABEL[st] ?? st)}</div>
          <div class="fl-view" id="fl-view" data-kind="${kindOf(a)}"><div class="fl-load">Loading 3D model…</div></div>
          <div class="fl-stage-bot">
            <div class="fl-zoom"><button data-fl-zoom="-1" aria-label="Zoom out">−</button><button data-fl-zoom="1" aria-label="Zoom in">+</button></div>
            <button class="fl-ghost" data-fl-reset>${icon('undo', 14)} Reset view</button>
            <div class="fl-nav"><a href="#/fleet/${prev}" aria-label="Previous drone">‹</a><a href="#/fleet/${next}" aria-label="Next drone">›</a></div>
          </div>
        </div>
      </section>

      <aside class="fl-side">
        <div class="fl-tiles">
          <div class="fl-tile">${icon('battery', 18)}<span>Best battery health</span><b class="${batTone(best)}">${best}%</b></div>
          <div class="fl-tile" id="fl-wind">${icon('wind', 18)}<span>Wind, Al Mirfa</span><b>…</b></div>
          <div class="fl-tile">${icon('wrench', 18)}<span>To next service</span><b class="${h.hoursToService <= 0 ? 'crit' : h.hoursToService <= 10 ? 'warn' : ''}">${h.hoursToService <= 0 ? 'Overdue' : `${Math.round(h.hoursToService)} h`}</b></div>
          <div class="fl-tile">${icon('calendar', 18)}<span>Last service</span><b>${new Date(a.lastServiceAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</b></div>
        </div>
        <div class="fl-card fl-info"><div class="fl-card-h">${icon('cube', 16)}<b>Drone information</b></div>
          <div class="fl-id"><span>Drone ID</span><b>${a.id}</b></div>
          <dl>
            <dt>Type</dt><dd>${a.model}</dd>
            <dt>Role</dt><dd>${a.role}</dd>
            <dt>Serial</dt><dd class="mono">${a.serial}</dd>
            <dt>Flight hours</dt><dd>${a.flightHours.toFixed(1)} h</dd>
            <dt>Last flight</dt><dd>${fmtAgo(a.lastFlightAt)}${lastMission ? ` · ${lastMission.ref}` : ''}</dd>
            ${nextMission ? html`<dt>Next</dt><dd>${nextMission.ref}${nextMission.status === 'BLOCKED_PERMISSION' ? ' · needs permit' : ''}</dd>` : ''}
          </dl>
          <div class="fl-charge"><span>Battery packs: health (capacity left), not charge</span>${h.packs.map((b) => html`<div class="pk ${batTone(b.health)}" title="${b.id}: ${b.health}% health, ${b.cycles} cycles"><span>${b.id}</span><em><i style="width:${b.health}%"></i></em><b>${b.health}%</b>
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

    ${typeCard(s, user, a, st, h)}
    <div class="fl-two">
      <section class="fl-card"><div class="fl-card-h">${icon('check', 16)}<b>Health overview</b><span>${a.id}</span></div>${healthPanel(perf, h)}</section>
      <section class="fl-card"><div class="fl-card-h">${icon('chip', 16)}<b>Component check</b><span>Top view, front up</span></div>${schematic(f, a, h, st)}</section>
    </div>
    <section class="fl-card"><div class="fl-card-h">${icon('battery', 16)}<b>Battery bay</b><span>Retire at 70% health</span></div>${bay(f)}</section>
    <section class="fl-card wide"><div class="fl-card-h">${icon('clock', 16)}<b>Last 12 hours</b><span>Hover a bar for details</span></div>${timeline(s, f, a.id)}</section>
    <div class="fl-bottom one">
      <section class="fl-card"><div class="fl-card-h">${icon('wrench', 16)}<b>Maintenance log</b><span>Newest first</span></div>
        <ol class="fl-log">${f.log.map((l) => html`<li class="${/ground/i.test(l.text) ? 'bad' : ''}"><span class="dot"></span><div><b>${l.uav}</b> ${l.text}<small>${fmtTime(l.at)} · ${byId(s.users, l.by)?.name ?? ''}</small></div></li>`)}</ol></section>
    </div>
    ${fleetPlan(f)}
    <p class="fl-note">Scenario fleet from pilot plan Rev 2 (19 Dec 2026). Specifications from the manufacturer pages; costs are planning figures, not quotations. 3D models are DJI's product-page models (see assets/models/dji/NOTICE.md); code-built likenesses load only if a file fails. In a real deployment battery health and hours come from the aircraft flight logs.</p>
  </div>`;
}

// ---------- 3D model viewer ----------

let lib = null;
function webglOk() {
  try { const c = document.createElement('canvas'); return Boolean(c.getContext('webgl2') || c.getContext('webgl')); } catch { return false; }
}
let thumbCache = null;
let active = null;

async function loadLib() {
  if (lib) return lib;
  const [THREE, { OrbitControls }, models] = await Promise.all([import('three'), import('../../vendor/three/OrbitControls.js'), import('./dronemodels.js')]);
  lib = { THREE, OrbitControls, ...models };
  return lib;
}

/** DJI model of this aircraft type, or the code-built fallback (see dronemodels.js). */
async function loadModel(kind) {
  const { THREE, loadDrone } = await loadLib();
  return loadDrone(THREE, kind);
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

/** One static render per aircraft type, reused for the thumbnails in the list. */
async function thumbnail(kind) {
  thumbCache ??= {};
  if (thumbCache[kind]) return thumbCache[kind];
  const { THREE } = await loadLib();
  const model = await loadModel(kind);
  const w = 520, h = 300;
  const r = makeRenderer(THREE, w, h);
  const { scene, cam } = buildScene(THREE, model, w, h);
  cam.position.set(2.0, 0.95, 2.6); cam.lookAt(0, -0.05, 0);
  r.render(scene, cam);
  thumbCache[kind] = r.domElement.toDataURL('image/png');
  r.dispose();
  return thumbCache[kind];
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
    el.textContent = d.live ? `${w} m/s` : `${w} m/s (replay)`;
    const p = document.getElementById('fl-wx');
    if (p) { p.dataset.base ??= p.textContent; p.textContent = `${p.dataset.base} · wind ${w} m/s, gusts ${g} m/s${d.live ? '' : ' (replayed station)'}`; }
  }).catch(() => {});
  const hasGL = webglOk();
  if (hasGL) {
    for (const el of document.querySelectorAll('.fl-item .pic[data-thumb]')) {
      try {
        const url = await thumbnail(el.dataset.thumb);
        if (el.isConnected && !el.querySelector('img')) el.insertAdjacentHTML('afterbegin', `<img alt="" src="${url}">`);
      } catch { /* thumbnails stay empty; the list still works */ }
    }
  }
  const track = document.querySelector('.fl-track');
  const on = track?.querySelector('.fl-item.on');
  if (on) track.scrollLeft = on.offsetLeft - track.offsetLeft - (track.clientWidth - on.offsetWidth) / 2;
  for (const b of document.querySelectorAll('[data-fl-scroll]')) b.onclick = () => track.scrollBy({ left: Number(b.dataset.flScroll) * track.clientWidth * 0.8, behavior: 'smooth' });
  if (!view.isConnected) return;
  if (!hasGL) { view.innerHTML = '<figure class="fl-nogl"><img src="assets/media/stills/mavic3e-render.jpg" alt="A still render of the DJI Mavic 3E model" loading="lazy"><figcaption>A still render. The interactive 3D view needs WebGL, which this browser did not provide; the specifications below still apply.</figcaption></figure>'; return; }
  const { THREE, OrbitControls, spinProps } = await loadLib();
  let model;
  try { model = await loadModel(view.dataset.kind); } catch { view.innerHTML = '<div class="fl-load">3D model unavailable.</div>'; return; }
  if (!view.isConnected) return;
  view.innerHTML = '<canvas aria-label="3D model of the drone. Drag to turn."></canvas><div class="fl-shadow"></div>';
  const canvas = view.querySelector('canvas');
  const r = makeRenderer(THREE, view.clientWidth, view.clientHeight, canvas);
  const { scene, cam } = buildScene(THREE, model, view.clientWidth, view.clientHeight);
  const ctl = new OrbitControls(cam, canvas);
  Object.assign(ctl, { enableDamping: true, enablePan: false, enableZoom: false, autoRotate: true, autoRotateSpeed: 1.6, minPolarAngle: 0.35, maxPolarAngle: 1.45 });
  const home = cam.position.clone();
  let dist = 1, raf = 0, stopped = false, last = performance.now();
  const spinning = view.closest('.fl-stage')?.querySelector('.fl-pill.info') != null; // props turn only when the aircraft is in flight
  const loop = () => {
    if (stopped || !canvas.isConnected) { r.dispose(); return; }
    const now = performance.now();
    if (spinning) spinProps(scene, (now - last) / 1000);
    last = now;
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
