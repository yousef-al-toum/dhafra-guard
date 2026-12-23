// Mission planning and authorization workspace (#/plan/<authId>).
// Map-first: the operating area, path, launch point and scenario zones are drawn on imagery, with
// the altitude profile and the time window under the map. The side panel walks the plan through
// screening, a simulated decision and activation. Every decision here is simulated.

import { getState, act, subscribe } from './persist.js';
import { toast } from './components.js';
import { esc } from './dom.js';
import { currentUser, byId } from '../domain/store.js';
import { can } from '../domain/permissions.js';
import {
  STAGES, stageOf, STATUS_LABEL, REGISTRY, LIMITS, ZONES, WEATHER, TEMPLATES, LAUNCH, newPlan, boundaryOf, pathLengthM, reachM, energy,
  risks, effectiveStatus, endOf, gstTime, gstDate, insidePoly, toLocal, blocking, OFFICIAL_PORTAL,
} from '../domain/missionauth.js';
import { createPlanMap } from './planmap.js';
import { openAuthDoc, openFlightReport } from './authdoc.js';
import { integrationSection, bindIntegration } from './govlink.js';

const ui = { id: null, tab: 'plan', layers: { airspace: true, environment: true, vlos: true }, editing: false, busy: false, hot: [] };
let map = null, root = null, unsub = null, tick = null, mounted = undefined;

const now = () => new Date().toISOString();
const recs = (s) => (s.authorizations ?? []).filter((r) => r.status !== 'ARCHIVED' || r.id === ui.id);
const ICON = {
  pass: '<svg viewBox="0 0 16 16" width="14" height="14"><path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  warn: '<svg viewBox="0 0 16 16" width="14" height="14"><path d="M8 3.5v5.5M8 12v.5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>',
  fail: '<svg viewBox="0 0 16 16" width="14" height="14"><path d="M4.5 4.5l7 7M11.5 4.5l-7 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
};
const TONE = { APPROVED: 'ok', ACTIVE: 'ok', COMPLETED: 'ok', SCREENED: 'ok', ARCHIVED: 'mute', DRAFT: 'mute', CANCELLED: 'mute', SUBMITTED: 'info', UNDER_REVIEW: 'info', REASSESS: 'warn', SUSPENDED: 'warn', EXPIRED: 'warn', SCREEN_FAILED: 'bad', REJECTED: 'bad', REVOKED: 'bad' };
const chip = (st) => `<span class="pw-chip t-${TONE[st] ?? 'mute'}">${esc(STATUS_LABEL[st] ?? st)}</span>`;
const mins = (ms) => { const m = Math.max(0, Math.round(ms / 60000)); return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`; };

/** Scenarios for judges: each creates a fresh record and walks it to the named situation. */
const SCENARIOS = [
  ['granted', 'Granted with conditions', {}, ['SCREEN', 'SUBMIT', 'REVIEW', 'DECIDE']],
  ['restricted', 'Restricted airspace conflict', { path: TEMPLATES.draft.path }, ['SCREEN']],
  ['pilot', 'Missing pilot credentials', { pilotId: 'plt_03' }, ['SCREEN']],
  ['altitude', 'Altitude violation', { maxAltM: 120 }, ['SCREEN']],
  ['expired', 'Authorization expired', {}, ['SCREEN', 'SUBMIT', 'REVIEW', 'DECIDE', 'EXPIRE']],
  ['modified', 'Modification requiring reassessment', {}, ['SCREEN', 'SUBMIT', 'REVIEW', 'DECIDE', ['UPDATE', { patch: { maxAltM: 75 } }]]],
  ['suspended', 'Mission suspended by provider', {}, ['SCREEN', 'SUBMIT', 'REVIEW', 'DECIDE', 'SUSPEND']],
  ['revoked', 'Authorization revoked', {}, ['SCREEN', 'SUBMIT', 'REVIEW', 'DECIDE', 'REVOKE']],
];

/** Cancel open approvals for the aircraft so a new plan does not conflict with them. */
function clearWay(uav) {
  const s = getState();
  const open = (s.authorizations ?? []).filter((r) => r.uav === uav && ['APPROVED', 'SUSPENDED', 'REASSESS', 'SUBMITTED', 'UNDER_REVIEW'].includes(effectiveStatus(r, now())));
  if ((s.authorizations ?? []).some((r) => r.uav === uav && r.status === 'ACTIVE')) return false;
  for (const r of open) act({ type: 'AUTH_STEP', authId: r.id, step: 'CANCEL', reason: 'Cancelled by the operator to plan a new flight.' });
  return true;
}

export function createSurvey({ template = 'survey', patch = {}, uav = 'UAV-01' } = {}) {
  if (!clearWay(uav)) { toast(`${uav} is flying an active mission. Land and complete it first.`, { error: true }); return null; }
  const r = act({ type: 'AUTH_CREATE', plan: { ...newPlan({ uav, template, now: now() }), ...patch } });
  if (!r.ok) { toast(r.error, { error: true }); return null; }
  return r.data.authId;
}
export const step = (authId, stepName, extra = {}) => act({ type: 'AUTH_STEP', authId, step: stepName, ...extra });

function runScenario(key) {
  const sc = SCENARIOS.find((x) => x[0] === key);
  const id = createSurvey({ patch: sc[2] });
  if (!id) return;
  for (const st of sc[3]) {
    const [name, extra] = Array.isArray(st) ? st : [st, {}];
    const r = step(id, name, extra);
    if (!r.ok) { toast(r.error, { error: true }); break; }
  }
  ui.id = id;
  ui.tab = ['restricted', 'pilot', 'altitude'].includes(key) ? 'screen' : 'auth';
  location.hash = `#/plan/${id}`;
  render();
  toast(`Scenario loaded: ${sc[1]}. Simulated records only.`);
}

/** Apply the fix a failed check proposes, then screen again. */
function applyFix(rec, id) {
  const p = rec.plan;
  // Each fix is built only when it is the one chosen, so one fix can never break another.
  const fixes = {
    altitude: () => ({ maxAltM: 60 }), environment: () => ({ maxAltM: 60 }),
    restricted: () => ({ path: TEMPLATES.survey.path, launch: LAUNCH[p.uav] ?? LAUNCH['UAV-01'] }),
    pilot: () => ({ pilotId: 'plt_01' }),
    remoteId: () => ({ uav: 'UAV-01', launch: LAUNCH['UAV-01'], path: TEMPLATES.survey.path }),
    registration: () => ({ uav: 'UAV-01', launch: LAUNCH['UAV-01'], path: TEMPLATES.survey.path }),
    vlos: () => ({ classification: 'VLOS', ...(reachM(p) > LIMITS.vlosM ? { path: TEMPLATES.survey.path } : {}) }),
    window: () => ({ startUtc: newPlan({ now: now() }).startUtc, durationMin: Math.min(p.durationMin, LIMITS.maxWindowMin) }),
    conflict: () => {
      const ends = (getState().authorizations ?? [])
        .filter((o) => o.id !== rec.id && o.uav === p.uav && ['APPROVED', 'ACTIVE'].includes(effectiveStatus(o, now())))
        .map((o) => Date.parse(endOf(o.plan)))
        .filter(Number.isFinite);
      if (!ends.length) return null;
      return { startUtc: new Date(Math.max(...ends) + 5 * 60000).toISOString() };
    },
  };
  const patch = fixes[id]?.();
  if (!patch) { toast('Nothing to change for this check. Screen again.', { error: true }); return; }
  const r = step(rec.id, 'UPDATE', { patch });
  if (!r.ok) { toast(r.error, { error: true }); return; }
  const r2 = step(rec.id, 'SCREEN');
  if (r2.ok) toast(r2.data.status === 'SCREENED' ? 'Fixed. Screening passed: ready to submit.' : 'Fixed. Screening still has an issue to resolve.');
}

/** Submit and let the simulated authority review and decide, with a short visible pause per stage. */
async function submit(rec) {
  ui.busy = true;
  let r = step(rec.id, 'SUBMIT');
  if (!r.ok) { ui.busy = false; toast(r.error, { error: true }); render(); return; }
  ui.tab = 'auth';
  render();
  await new Promise((f) => setTimeout(f, 900));
  step(rec.id, 'REVIEW');
  await new Promise((f) => setTimeout(f, 1400));
  r = step(rec.id, 'DECIDE');
  ui.busy = false;
  render();
  if (r.ok) toast(r.data.status === 'APPROVED' ? 'Simulated authorization granted with conditions.' : 'The simulated authority rejected the request.', { error: r.data.status !== 'APPROVED' });
}

// ---------------------------------------------------------------- view

export function viewPlanner(id) {
  ui.id = id ?? ui.id;
  return '<div id="pw" class="pw"></div>';
}
export const plannerLive = (id) => !!root?.isConnected && !!map && (id ?? null) === mounted;

export function mountPlanner(id) {
  const s = getState();
  const list = recs(s);
  if (id && !byId(s.authorizations ?? [], id)) id = null;
  ui.id = id ?? list.filter((r) => !['ARCHIVED', 'CANCELLED'].includes(r.status)).at(-1)?.id ?? null;
  if (ui.id && !id) { history.replaceState(null, '', `#/plan/${ui.id}`); id = ui.id; }
  mounted = id ?? null;
  root = document.getElementById('pw');
  if (map) { map.destroy(); map = null; }
  root.innerHTML = shell();
  const rec = byId(s.authorizations ?? [], ui.id);
  map = createPlanMap(root.querySelector('#pwMap'), { plan: rec?.plan ?? newPlan({ now: now() }), onChange: onMapChange, layers: ui.layers });
  root.addEventListener('click', onClick);
  root.addEventListener('change', onField);
  root.addEventListener('input', onInput);
  root.addEventListener('submit', (e) => {
    const f = e.target.closest('[data-pw-ref]');
    if (!f) return;
    e.preventDefault();
    const rec = byId(getState().authorizations ?? [], ui.id);
    if (!rec) return;
    const r = step(rec.id, 'RECORD_REF', { ref: new FormData(f).get('ref') });
    if (!r.ok) toast(r.error, { error: true }); else toast('Reference recorded as entered. Dhafra Guard has not verified it.');
  });
  bindIntegration(root);
  if (!window.__dgPlanEv) {
    window.__dgPlanEv = true;
    window.addEventListener('dg:plan', (e) => { if (e.detail?.tab) ui.tab = e.detail.tab; render(); if (e.detail?.fit) { map?.fit(); root?.querySelector('.pw-mapwrap')?.classList.add('flash'); setTimeout(() => root?.querySelector('.pw-mapwrap')?.classList.remove('flash'), 1800); } });
  }
  unsub?.();
  unsub = subscribe(() => { if (!root?.isConnected) { unsub?.(); unsub = null; clearInterval(tick); return; } render(); });
  clearInterval(tick);
  tick = setInterval(() => { if (!root?.isConnected) { clearInterval(tick); return; } renderClock(); }, 15000);
  render();
}

function shell() {
  return `
  <header class="pw-head">
    <div class="pw-ttl"><span class="pw-kicker">Mission operations</span><h1>Mission planning and authorization</h1>
      <p>Plan a flight on the map, screen it against the rules that would apply, and take it through a simulated authorization before it can fly.</p></div>
    <div class="pw-hr">
      <span class="sim-flag" title="No government system is connected. Every decision on this page is simulated.">Simulation · not a government permit</span>
      <label class="sr-only" for="pwRec">Mission</label><select id="pwRec" class="pw-sel"></select>
      <details class="pw-menu"><summary class="btn sm">Scenarios</summary><div class="pw-menu-b"><button type="button" data-pw="tour"><b>Guided ten-step demo</b></button><p>Or load a simulated situation. Each creates a new record.</p>
        ${SCENARIOS.map(([k, l]) => `<button type="button" data-scn="${k}">${esc(l)}</button>`).join('')}</div></details>
      <button type="button" class="btn sm primary" data-pw="new">New survey plan</button>
    </div>
  </header>
  <ol class="pw-steps" aria-label="Authorization lifecycle"></ol>
  <div class="pw-grid">
    <section class="pw-mapwrap" aria-label="Mission map">
      <div id="pwMap" class="pw-map"></div>
      <div class="pw-layers" role="group" aria-label="Map layers">
        <button type="button" data-layer="airspace" class="on"><i class="lg-r"></i>Airspace</button>
        <button type="button" data-layer="environment" class="on"><i class="lg-e"></i>Environment</button>
        <button type="button" data-layer="vlos" class="on"><i class="lg-v"></i>VLOS</button>
      </div>
      <div class="pw-legend"><span><i class="lg-a"></i>Operating area</span><span><i class="lg-p"></i>Flight path</span><span><b>H</b>Launch and recovery</span></div>
      <div class="pw-edit"></div>
      <div class="pw-empty" hidden></div>
      <div class="pw-profile"></div>
    </section>
    <aside class="pw-side" aria-label="Mission details"></aside>
  </div>
  ${integrationSection()}`;
}

function render() {
  if (!root?.isConnected) return;
  const s = getState();
  const rec = byId(s.authorizations ?? [], ui.id);
  const t = now();
  const st = rec ? effectiveStatus(rec, t) : null;
  const canPlan = can(currentUser(s), 'PLAN_MISSION', s.roles).ok;
  // record picker
  const sel = root.querySelector('#pwRec');
  const list = recs(s).slice().reverse();
  sel.innerHTML = list.length ? list.map((r) => `<option value="${r.id}" ${r.id === ui.id ? 'selected' : ''}>${esc(r.ref)} · ${esc(STATUS_LABEL[effectiveStatus(r, t)])}</option>`).join('') : '<option>No missions yet</option>';
  sel.disabled = !list.length;
  // stepper
  const cur = rec ? stageOf(st) : -1;
  const bad = ['SCREEN_FAILED', 'REJECTED', 'REVOKED', 'EXPIRED', 'SUSPENDED', 'REASSESS', 'CANCELLED'].includes(st);
  root.querySelector('.pw-steps').innerHTML = STAGES.map((label, i) => `<li class="${i < cur ? 'done' : i === cur ? `cur${bad ? ' bad' : ''}` : ''}"><span class="n">${i < cur ? ICON.pass : i + 1}</span><span class="l">${esc(i === cur && st && stageOf(st) === 4 ? STATUS_LABEL[st] : i === cur && bad ? STATUS_LABEL[st] : label)}</span></li>`).join('');
  // map
  const plan = rec?.plan ?? newPlan({ now: t });
  ui.hot = [];
  for (const c of rec?.screening?.checks ?? []) if (c.status === 'fail') { if (c.id === 'restricted') ui.hot.push('R-SIM-1', 'area'); if (c.id === 'environment') ui.hot.push('ENV-SIM-1'); if (c.id === 'vlos') ui.hot.push('area'); }
  const locked = !rec || !canPlan || ['ACTIVE', 'COMPLETED', 'ARCHIVED', 'REVOKED', 'CANCELLED', 'SUBMITTED', 'UNDER_REVIEW'].includes(st) || ui.busy;
  if (locked) ui.editing = false;
  map?.update(plan, { layers: ui.layers, hot: ui.hot, editing: ui.editing });
  for (const b of root.querySelectorAll('[data-layer]')) b.classList.toggle('on', ui.layers[b.dataset.layer] !== false);
  root.querySelector('.pw-edit').innerHTML = rec && !locked ? (ui.editing
    ? `<span class="pw-hint">Click the map to add a waypoint. Drag a point or H to move it.</span><button type="button" class="btn sm" data-pw="undo">Undo point</button><button type="button" class="btn sm" data-pw="tpl">Reset route</button><button type="button" class="btn sm primary" data-pw="edit">Done</button>`
    : `<button type="button" class="btn sm pw-glass" data-pw="edit">Edit route on map</button><button type="button" class="btn sm pw-glass" data-pw="fit">Fit</button>`) : `<button type="button" class="btn sm pw-glass" data-pw="fit">Fit</button>`;
  const empty = root.querySelector('.pw-empty');
  empty.hidden = !!rec;
  if (!rec) empty.innerHTML = `<div class="pw-emptyc"><span class="pw-kicker">Al Mirfa · Clean Coast</span><h2>Plan an environmental survey</h2><p>Draw the route over the beach, check it against airspace, wildlife and time limits, and request a simulated authorization.</p>
    <div class="row"><button type="button" class="btn primary" data-pw="new" ${canPlan ? '' : 'disabled'}>Plan a survey</button><button type="button" class="btn" data-pw="tour">Guided judge demo</button></div>${canPlan ? '' : '<p class="muted small">Switch to the Environment controller to plan missions.</p>'}</div>`;
  root.querySelector('.pw-profile').innerHTML = profile(plan, rec, t);
  // side panel
  const side = root.querySelector('.pw-side');
  const keep = side.querySelector('.pw-body')?.scrollTop ?? 0;
  side.innerHTML = rec ? sidePanel(s, rec, st, t, locked, canPlan) : sideEmpty();
  const body = side.querySelector('.pw-body');
  if (body) body.scrollTop = keep;
}

function renderClock() {
  const s = getState();
  const rec = byId(s.authorizations ?? [], ui.id);
  if (!rec) return;
  const p = root.querySelector('.pw-profile');
  if (p) p.innerHTML = profile(rec.plan, rec, now());
  if (rec.status === 'APPROVED' && effectiveStatus(rec, now()) === 'EXPIRED') render();
  const v = root.querySelector('[data-valid]');
  if (v) v.outerHTML = validity(rec, now());
}

function sideEmpty() {
  return `<div class="pw-side-empty"><h3>How it works</h3><ol class="pw-how">
    <li><b>Plan</b> the route, altitude, window, aircraft and pilot on the map.</li>
    <li><b>Screen</b> it against credentials, airspace, wildlife zones, VLOS, weather and battery.</li>
    <li><b>Submit</b> to a mock UTM provider; a simulated authority decides with conditions.</li>
    <li><b>Activate</b> it in the flight console: the drone cannot take off without it.</li>
    <li><b>Report</b> the flight against the approved envelope.</li></ol>
    <p class="muted small">Scenario data and simulated decisions only. Real flights need a permission from the competent authority through an authorised service.</p></div>`;
}

function sidePanel(s, rec, st, t, locked, canPlan) {
  const tabs = [['plan', 'Plan'], ['screen', 'Screening'], ['auth', 'Authorization'], ['log', 'History']];
  const fails = rec.screening ? blocking(rec.screening.checks).length : 0;
  const badge = { screen: rec.screening ? (fails ? `<em class="b bad">${fails}</em>` : '<em class="b ok">✓</em>') : '', auth: ['APPROVED', 'ACTIVE'].includes(st) ? '<em class="b ok">✓</em>' : '' };
  return `<div class="pw-rec"><div><span class="pw-ref">${esc(rec.ref)}</span>${rec.amendment ? '<span class="pw-ref">· amendment</span>' : ''}<h2>${esc(rec.plan.title)}</h2></div>${chip(st)}</div>
    <nav class="pw-tabs" role="tablist">${tabs.map(([k, l]) => `<button type="button" role="tab" aria-selected="${ui.tab === k}" data-tab="${k}">${l}${badge[k] ?? ''}</button>`).join('')}</nav>
    <div class="pw-body">${{ plan: () => tabPlan(rec, locked), screen: () => tabScreen(rec, st, locked), auth: () => tabAuth(rec, st, t, canPlan), log: () => tabLog(s, rec) }[ui.tab]()}</div>
    <footer class="pw-cta">${cta(rec, st, canPlan)}</footer>`;
}

function cta(rec, st, canPlan) {
  if (!canPlan) return '<span class="muted small">View only. The Environment controller plans missions.</span>';
  if (ui.busy || ['SUBMITTED', 'UNDER_REVIEW'].includes(st)) return '<button class="btn primary wide" disabled><span class="pw-spin"></span>Simulated authority is reviewing…</button>';
  const b = (label, act, cls = 'primary') => `<button type="button" class="btn ${cls} wide" data-pw="${act}">${label}</button>`;
  switch (st) {
    case 'DRAFT': case 'REASSESS': return b(st === 'REASSESS' ? 'Screen the modified plan' : 'Run preflight screening', 'screen');
    case 'SCREEN_FAILED': return b('Screen again', 'screen');
    case 'SCREENED': return b(rec.amendment ? 'Submit amendment (simulated)' : 'Submit to UTM provider (simulated)', 'submit');
    case 'APPROVED': return `${b('Activate in flight console', 'fly')}<button type="button" class="btn ghost" data-pw="doc">Authorization document</button>`;
    case 'ACTIVE': return b('Open flight console', 'fly');
    case 'COMPLETED': return `${b('Post-flight report', 'report')}<button type="button" class="btn ghost" data-pw="archive">Archive</button>`;
    case 'REJECTED': return b('Edit the plan', 'toplan', '');
    case 'SUSPENDED': return '<button class="btn wide" disabled>Suspended by the provider (simulated)</button>';
    default: return b('Start a new request from this plan', 'clone', '');
  }
}

// ---------------------------------------------------------------- tabs

function tabPlan(rec, locked) {
  const p = rec.plan;
  const dis = locked ? 'disabled' : '';
  const ac = REGISTRY.aircraft[p.uav];
  const pilot = REGISTRY.pilots.find((x) => x.id === p.pilotId);
  const en = energy(p);
  const startG = new Date(Date.parse(p.startUtc) + 4 * 3600e3);
  const today = new Date(Date.now() + 4 * 3600e3).toISOString().slice(0, 10);
  const day = startG.toISOString().slice(0, 10);
  const tom = new Date(Date.now() + 28 * 3600e3).toISOString().slice(0, 10);
  const over = p.maxAltM > LIMITS.ceilingM;
  const sel = (f, opts, v) => `<select data-f="${f}" ${dis}>${opts.map(([k, l]) => `<option value="${esc(k)}" ${String(k) === String(v) ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
  const usedPct = Math.min(100, (en.needMin / en.enduranceMin) * 100), resPct = LIMITS.reservePct;
  return `
  <section class="pw-sec"><h3>Mission</h3>
    <label class="pw-f"><span>Purpose</span>${sel('purpose', [['Environmental survey: coastal litter', 'Environmental survey: coastal litter'], ['Incident verification', 'Incident verification'], ['Post-cleanup verification', 'Post-cleanup verification'], ['Wildlife-sensitive survey', 'Wildlife-sensitive survey']], p.purpose)}</label>
    <label class="pw-f"><span>Objective</span><textarea data-f="objective" rows="2" ${dis}>${esc(p.objective)}</textarea></label>
  </section>
  <section class="pw-sec"><h3>Aircraft and crew</h3>
    <div class="pw-2">
      <label class="pw-f"><span>Aircraft</span>${sel('uav', Object.entries(REGISTRY.aircraft).map(([k, a]) => [k, `${k} · ${a.model}`]), p.uav)}</label>
      <label class="pw-f"><span>Pilot in command</span>${sel('pilotId', REGISTRY.pilots.map((x) => [x.id, x.name]), p.pilotId)}</label>
    </div>
    <dl class="pw-kv">
      <dt>Registration</dt><dd class="mono">${esc(ac?.registration ?? 'none')}</dd>
      <dt>Remote ID</dt><dd>${ac?.rid === 'broadcasting' ? `<span class="pw-dot ok"></span>Broadcasting <span class="mono">${esc(ac.remoteId)}</span>` : '<span class="pw-dot bad"></span>Not reporting'}</dd>
      <dt>Licence</dt><dd>${pilot?.licence ? `<span class="pw-dot ok"></span><span class="mono">${esc(pilot.licence)}</span>` : '<span class="pw-dot bad"></span>No licence on file'}</dd>
      <dt>Operator</dt><dd><span class="mono">${esc(REGISTRY.operator.ref)}</span> · ${esc(REGISTRY.operator.name)}</dd>
    </dl>
  </section>
  <section class="pw-sec"><h3>Schedule <small>times in GST</small></h3>
    <div class="pw-3">
      <label class="pw-f"><span>Date</span>${sel('date', [[today, `Today, ${gstDate(new Date(Date.parse(today + 'T12:00:00Z')).toISOString())}`], [tom, `Tomorrow, ${gstDate(new Date(Date.parse(tom + 'T12:00:00Z')).toISOString())}`]].concat(day !== today && day !== tom ? [[day, day]] : []), day)}</label>
      <label class="pw-f"><span>Start</span><input type="time" data-f="time" value="${gstTime(p.startUtc)}" ${dis}></label>
      <label class="pw-f"><span>Duration</span>${sel('durationMin', [20, 30, 40, 60, 90, 120, 150].map((m) => [m, `${m} min`]), p.durationMin)}</label>
    </div>
    <p class="pw-note">Expires ${gstTime(endOf(p))} GST (${endOf(p).slice(11, 16)} UTC). Stored in UTC.</p>
  </section>
  <section class="pw-sec"><h3>Altitude and operation</h3>
    <div class="pw-alt ${over ? 'over' : ''}">
      <div class="pw-altv"><b>${p.maxAltM}</b> m AGL <small>${Math.round(p.maxAltM / 0.3048)} ft</small></div>
      <input type="range" min="20" max="150" step="5" value="${p.maxAltM}" data-f="maxAltM" ${dis} aria-label="Maximum altitude in metres above ground" style="--ceil:${((LIMITS.ceilingM - 20) / 130) * 100}%">
      <div class="pw-altscale"><span>20</span><span class="c" style="left:${((LIMITS.ceilingM - 20) / 130) * 100}%">Scenario ceiling ${LIMITS.ceilingM} m</span><span>150</span></div>
    </div>
    <div class="pw-seg" role="radiogroup" aria-label="Operation class">${['VLOS', 'EVLOS', 'BVLOS'].map((k) => `<button type="button" role="radio" aria-checked="${p.classification === k}" data-cls="${k}" ${dis}>${k}</button>`).join('')}</div>
    <p class="pw-note">Datum: above ground level at launch. VLOS limit ${LIMITS.vlosM} m from the pilot (scenario).</p>
  </section>
  <section class="pw-sec"><h3>Route and endurance</h3>
    <div class="pw-stats"><div><b>${(pathLengthM(p.path) / 1000).toFixed(2)}</b><span>km path</span></div><div><b>${Math.round(reachM(p))}</b><span>m furthest</span></div><div><b>${p.path.length - 2}</b><span>waypoints</span></div><div><b>${Math.round(en.needMin)}</b><span>min flight</span></div></div>
    <div class="pw-batt" aria-label="Battery plan"><i class="use" style="width:${usedPct}%"></i><i class="res" style="width:${resPct}%"></i></div>
    <p class="pw-note">${en.marginMin >= 0 ? `One battery: about ${Math.round(en.needMin)} of ${Math.round(en.usableMin)} usable minutes, with a ${LIMITS.reservePct}% reserve.` : `Needs ${en.batteries} batteries: land to swap.`} Endurance ${en.enduranceMin} min (${esc(ac?.model ?? '')}, maker figure, reduced for wind).</p>
  </section>
  <section class="pw-sec"><h3>Conditions <small>${esc(WEATHER.source)}</small></h3>
    <div class="pw-wx"><div><b>${WEATHER.windKmh}</b><span>km/h wind</span></div><div><b>${WEATHER.gustKmh}</b><span>km/h gusts</span></div><div><b>${WEATHER.visKm}</b><span>km visibility</span></div><div><b>${WEATHER.sunrise}–${WEATHER.sunset}</b><span>daylight</span></div></div>
  </section>
  <details class="pw-sec pw-det"><summary><h3>Risk assessment</h3><span>${risks(p).filter((r) => r.level !== 'Low').length} medium</span></summary>
    <ul class="pw-risk">${risks(p).map((r) => `<li><span class="lv ${r.level.toLowerCase()}">${r.level}</span><div><b>${esc(r.label)}</b><p>${esc(r.mitigation)}</p></div></li>`).join('')}</ul></details>
  <details class="pw-sec pw-det"><summary><h3>Camera and imagery</h3><span>${p.camera.use ? 'Imaging flight' : 'No imaging'}</span></summary>
    <label class="pw-tog"><input type="checkbox" data-f="camera" ${p.camera.use ? 'checked' : ''} ${dis}> Camera in use (needs prior approval for aerial photography)</label>
    <dl class="pw-kv"><dt>Imagery</dt><dd>${esc(p.camera.kind)}</dd><dt>Privacy</dt><dd>${esc(p.camera.privacy)}</dd></dl></details>
  <details class="pw-sec pw-det"><summary><h3>Emergency and contingency</h3><span>4 procedures</span></summary>
    <dl class="pw-kv"><dt>Lost link</dt><dd>${esc(p.contingency.lostLink)}</dd><dt>Low battery</dt><dd>${esc(p.contingency.lowBattery)}</dd><dt>Fly-away</dt><dd>${esc(p.contingency.flyaway)}</dd><dt>Emergency</dt><dd>${esc(p.contingency.emergency)}</dd></dl></details>`;
}

function tabScreen(rec, st, locked) {
  if (!rec.screening) return `<div class="pw-blank"><h3>Not screened yet</h3><p>Screening checks the plan against the operator, pilot and aircraft records, the scenario airspace and environmental zones, the time window, daylight, weather and battery.</p></div>`;
  const c = rec.screening.checks;
  const n = (k) => c.filter((x) => x.status === k).length;
  const groups = [...new Set(c.map((x) => x.group))];
  const stale = st === 'DRAFT' || st === 'REASSESS';
  return `<div class="pw-sum ${n('fail') ? 'bad' : 'ok'}"><div class="ring"><b>${n('pass')}</b><span>of ${c.length}</span></div>
      <div><h3>${n('fail') ? `${n('fail')} issue${n('fail') > 1 ? 's' : ''} to resolve` : 'Clear to submit'}</h3><p>${n('pass')} passed · ${n('warn')} become conditions · ${n('fail')} blocking</p><p class="muted small">Screened ${gstTime(rec.screening.at)} GST${stale ? ' · the plan changed since' : ''}</p></div></div>
    ${groups.map((g) => `<section class="pw-chk"><h4>${esc(g)}</h4><ul>${c.filter((x) => x.group === g).map((x) => `<li class="${x.status}"><span class="ic">${ICON[x.status]}</span><div><b>${esc(x.label)}</b><p>${esc(x.detail)}</p>${x.fix && !locked ? `<button type="button" class="btn sm" data-fix="${x.id}">Fix: ${esc(x.fix)}</button>` : ''}</div></li>`).join('')}</ul></section>`).join('')}`;
}

function validity(rec, t) {
  const d = rec.decision;
  if (!d?.validTo) return '<div data-valid></div>';
  const a = Date.parse(d.validFrom), b = Date.parse(d.validTo), n = Date.parse(t);
  const pct = Math.max(0, Math.min(100, ((n - a) / (b - a)) * 100));
  const msg = n < a ? `Opens in ${mins(a - n)}` : n <= b ? `${mins(b - n)} left` : `Expired ${gstTime(d.validTo)} GST`;
  return `<div class="pw-valid" data-valid><div class="bar"><i style="width:${pct}%"></i></div><div class="lbl"><span>${gstTime(d.validFrom)}</span><b>${msg}</b><span>${gstTime(d.validTo)} GST</span></div></div>`;
}

/** Plain-text application details for manual submission on the official portal. */
function handoffText(rec) {
  const p = rec.plan;
  const ac = REGISTRY.aircraft[rec.uav] ?? {};
  const pilot = REGISTRY.pilots.find((x) => x.id === p.pilotId);
  const area = boundaryOf(p).map(([lon, lat]) => `${lat.toFixed(5)}, ${lon.toFixed(5)}`).join('; ');
  return [
    `Flight application details prepared by Dhafra Guard (${rec.ref}). Scenario data: check every value before submitting.`,
    `Operator: ${REGISTRY.operator.name} (${REGISTRY.operator.ref})`,
    `Aircraft: ${rec.uav}, ${ac.model ?? ''}, registration ${ac.registration ?? 'missing'}, Remote ID ${ac.remoteId ?? 'missing'}`,
    `Pilot in command: ${pilot?.name ?? 'not set'}, licence ${pilot?.licence ?? 'missing'}`,
    `Purpose: ${p.purpose}. ${p.objective ?? ''}`,
    `Date and time: ${gstDate(p.startUtc)}, ${gstTime(p.startUtc)} to ${gstTime(endOf(p))} GST (${p.durationMin} min)`,
    `Maximum altitude: ${p.maxAltM} m above ground; ${p.bvlos ? 'BVLOS' : 'within visual line of sight'}`,
    `Operating area (lat, lon): ${area}`,
    `Weather assessment: wind ${WEATHER.windKmh} km/h, gusts ${WEATHER.gustKmh}, visibility ${WEATHER.visKm} km (scenario forecast; check the official forecast)`,
    `Camera use: ${p.camera?.use ? `${p.camera.kind}. ${p.camera.privacy ?? ''}` : 'none'}`,
  ].join('\n');
}

function handoffSection(rec, st, canPlan) {
  const h = rec.handoff;
  const can = canPlan && ['SCREENED', 'SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'REASSESS'].includes(st);
  return `<section class="pw-sec pw-handoff"><h3>Official route: ${esc(OFFICIAL_PORTAL.name)}</h3>
    <p class="pw-note">${esc(OFFICIAL_PORTAL.note)}</p>
    <ol class="pw-hand">
      <li class="${h ? 'done' : ''}"><b>Prepare the application details</b><span>${h ? `Prepared ${gstTime(h.at)} GST.` : 'Operator, aircraft, pilot, area, altitude, time and purpose as plain text.'}</span>${can ? `<button type="button" class="btn sm" data-pw="handoff">${h ? 'Copy again' : 'Prepare and copy'}</button>` : ''}</li>
      <li><b>Submit on the official platform</b><span>Done by the operator, signed in on the portal.</span><a class="btn sm ghost" href="${OFFICIAL_PORTAL.url}" target="_blank" rel="noopener">Open drones.gov.ae ↗</a></li>
      <li class="${h?.ref ? 'done' : ''}"><b>Record the reference it gives you</b>${h?.ref ? `<span><span class="mono">${esc(h.ref)}</span>, entered ${gstTime(h.refAt)} GST. Not verified by Dhafra Guard.</span>` : '<span>Stored as entered, for the audit trail.</span>'}${h && canPlan ? `<form class="pw-ref" data-pw-ref><input name="ref" placeholder="Reference from the portal" aria-label="Official reference" autocomplete="off"><button class="btn sm">Save</button></form>` : ''}</li>
    </ol></section>`;
}

function tabAuth(rec, st, t, canPlan) {
  const d = rec.decision;
  const track = [['SUBMITTED', 'Request sent to the mock UTM provider'], ['UNDER_REVIEW', 'Simulated authority reviewing'], ['DECISION', 'Decision']];
  const reached = (k) => rec.history.some((h) => h.status === k || (k === 'DECISION' && ['APPROVED', 'REJECTED'].includes(h.status)));
  const timeline = `<ol class="pw-track">${track.map(([k, l]) => `<li class="${reached(k) ? 'done' : ''}"><i></i><span>${l}</span><time>${(() => { const h = [...rec.history].reverse().find((x) => x.status === k || (k === 'DECISION' && ['APPROVED', 'REJECTED'].includes(x.status))); return h ? gstTime(h.at) : ''; })()}</time></li>`).join('')}</ol>`;
  const sim = '<p class="pw-simnote">Simulated decision by a mock provider. No government system is connected and this is not a permission to fly.</p>';
  if (!rec.request) return `${handoffSection(rec, st, canPlan)}<div class="pw-blank"><h3>Simulated provider</h3><p>For the demo, submit to the mock UTM provider: a simulated authority approves with conditions or rejects. This stands in for the official decision and is never one.</p></div>${sim}`;
  let head = '';
  if (['APPROVED', 'ACTIVE', 'COMPLETED', 'SUSPENDED', 'EXPIRED'].includes(st) && d?.outcome === 'APPROVED') {
    head = `<div class="pw-grant t-${TONE[st]}"><div class="seal">${ICON[st === 'APPROVED' || st === 'ACTIVE' || st === 'COMPLETED' ? 'pass' : 'warn']}</div><div><span class="pw-kicker">Simulated authorization</span><h3>${esc(STATUS_LABEL[st])}</h3><p class="mono">${esc(rec.ref)} · decided ${gstTime(d.at)} GST</p></div></div>
      ${validity(rec, t)}
      <h4 class="pw-h4">Conditions</h4><ol class="pw-cond">${d.conditions.map((c) => `<li>${esc(c)}</li>`).join('')}</ol>
      <div class="row"><button type="button" class="btn sm" data-pw="doc">Authorization document</button>${rec.flight ? '<button type="button" class="btn sm" data-pw="report">Post-flight report</button>' : ''}</div>`;
  } else if (st === 'REJECTED' || d?.outcome === 'REJECTED') {
    head = `<div class="pw-grant t-bad"><div class="seal">${ICON.fail}</div><div><span class="pw-kicker">Simulated decision</span><h3>Rejected</h3><p class="mono">${esc(rec.ref)}</p></div></div><ul class="pw-cond bad">${(d?.reasons ?? []).map((r) => `<li>${esc(r)}</li>`).join('')}</ul>`;
  } else if (st === 'REVOKED' || st === 'CANCELLED') {
    head = `<div class="pw-grant t-${TONE[st]}"><div class="seal">${ICON.fail}</div><div><span class="pw-kicker">Simulated authorization</span><h3>${esc(STATUS_LABEL[st])}</h3><p>${esc(rec.history.at(-1).note)}</p></div></div>`;
  } else if (st === 'REASSESS') {
    head = `<div class="pw-grant t-warn"><div class="seal">${ICON.warn}</div><div><span class="pw-kicker">Clearance no longer applies</span><h3>Reassessment needed</h3><p>${esc(rec.history.at(-1).note)}</p></div></div>`;
  }
  const events = ['APPROVED', 'ACTIVE', 'SUSPENDED'].includes(st) && canPlan
    ? `<details class="pw-sec pw-det pw-prov"><summary><h3>Simulate provider events</h3><span>demo controls</span></summary><div class="row">
        ${st !== 'SUSPENDED' ? '<button type="button" class="btn sm" data-ev="SUSPEND">Suspend</button>' : '<button type="button" class="btn sm" data-ev="RESUME">Lift suspension</button>'}
        <button type="button" class="btn sm" data-ev="REVOKE">Revoke</button>${st === 'APPROVED' ? '<button type="button" class="btn sm" data-ev="EXPIRE">End validity now</button><button type="button" class="btn sm ghost" data-ev="CANCEL">Cancel request</button>' : ''}</div>
        <p class="pw-note">These stand in for messages a real provider would send. They are logged like any other step.</p></details>` : '';
  return `${head}${timeline}${events}${handoffSection(rec, st, canPlan)}${sim}`;
}

function tabLog(s, rec) {
  const name = (id) => byId(s.users, id)?.name ?? 'System';
  return `<ol class="pw-hist">${[...rec.history].reverse().map((h) => `<li><span class="pw-chip t-${TONE[h.status] ?? 'mute'}">${esc(STATUS_LABEL[h.status] ?? h.status)}</span><div><p>${esc(h.note)}</p><time>${gstDate(h.at)}, ${gstTime(h.at)} GST · ${esc(name(h.by))}</time></div></li>`).join('')}</ol>
    <p class="pw-note">Every step is also in the <a href="#/activity">audit log</a>.</p>`;
}

// ---------------------------------------------------------------- profile strip

function profile(plan, rec, t) {
  const W = 560, H = 92, padL = 34, padR = 10, top = 10, bot = 18;
  const total = Math.max(1, pathLengthM(plan.path));
  const maxY = Math.max(LIMITS.ceilingM, plan.maxAltM) + 25;
  const x = (d) => padL + (d / total) * (W - padL - padR);
  const y = (a) => top + (1 - a / maxY) * (H - top - bot);
  const ramp = Math.min(total * 0.18, (plan.maxAltM / 4) * (plan.speedMs || 8));
  const envZ = ZONES.filter((z) => z.kind === 'environment');
  // sample along the path for the roost buffer
  const spans = [];
  let acc = 0, inZ = false, s0 = 0;
  for (let i = 1; i < plan.path.length; i++) {
    const seg = Math.hypot(...toLocal(plan.path[i], plan.path[i - 1]));
    for (let k = 0; k <= 20; k++) {
      const f = k / 20, q = [plan.path[i - 1][0] + f * (plan.path[i][0] - plan.path[i - 1][0]), plan.path[i - 1][1] + f * (plan.path[i][1] - plan.path[i - 1][1])];
      const now = envZ.some((z) => insidePoly(q, z.poly));
      if (now && !inZ) s0 = acc + f * seg;
      if (!now && inZ) spans.push([s0, acc + f * seg]);
      inZ = now;
    }
    acc += seg;
  }
  if (inZ) spans.push([s0, acc]);
  const over = plan.maxAltM > LIMITS.ceilingM;
  const line = `M${x(0)},${y(0)} L${x(ramp)},${y(plan.maxAltM)} L${x(total - ramp)},${y(plan.maxAltM)} L${x(total)},${y(0)}`;
  const svg = `<svg viewBox="0 0 ${W} ${H}" class="pw-prof" role="img" aria-label="Altitude profile: planned ${plan.maxAltM} m against a ${LIMITS.ceilingM} m scenario ceiling">
    ${spans.map(([a, b]) => `<rect x="${x(a)}" y="${y(maxY)}" width="${Math.max(2, x(b) - x(a))}" height="${y(0) - y(maxY)}" class="pf-env"/><line x1="${x(a)}" x2="${x(b)}" y1="${y(60)}" y2="${y(60)}" class="pf-envmin"/>`).join('')}
    <rect x="${padL}" y="${y(maxY)}" width="${W - padL - padR}" height="${y(LIMITS.ceilingM) - y(maxY)}" class="pf-above"/>
    <line x1="${padL}" x2="${W - padR}" y1="${y(LIMITS.ceilingM)}" y2="${y(LIMITS.ceilingM)}" class="pf-ceil"/>
    <text x="${W - padR}" y="${y(LIMITS.ceilingM) - 4}" class="pf-t r">Scenario ceiling ${LIMITS.ceilingM} m</text>
    <line x1="${padL}" x2="${W - padR}" y1="${y(0)}" y2="${y(0)}" class="pf-ground"/>
    <path d="${line} L${x(total)},${y(0)} Z" class="pf-fill ${over ? 'over' : ''}"/><path d="${line}" class="pf-line ${over ? 'over' : ''}"/>
    <text x="${x(ramp) + 4}" y="${y(plan.maxAltM) - 5}" class="pf-t ${over ? 'bad' : ''}">${plan.maxAltM} m AGL</text>
    ${spans.length ? `<text x="${x(spans[0][0]) + 3}" y="${y(maxY) + 10}" class="pf-t env">Roost buffer · min 60 m</text>` : ''}
    <text x="${padL - 6}" y="${y(0) + 3}" class="pf-t r">0</text><text x="${padL - 6}" y="${y(50) + 3}" class="pf-t r">50</text><text x="${padL - 6}" y="${y(100) + 3}" class="pf-t r">100</text>
    <text x="${padL}" y="${H - 3}" class="pf-t">Launch</text><text x="${W - padR}" y="${H - 3}" class="pf-t r">${(total / 1000).toFixed(2)} km · recovery</text></svg>`;
  // time window
  const a = Date.parse(plan.startUtc), b = Date.parse(endOf(plan)), n = Date.parse(t);
  const vTo = rec?.decision?.validTo ? Date.parse(rec.decision.validTo) : b;
  const lo = Math.min(a, n) - 20 * 60000, hi = Math.max(b, n) + 20 * 60000;
  const px = (v) => ((v - lo) / (hi - lo)) * 100;
  const ticks = [];
  for (let k = Math.ceil(lo / 1800000) * 1800000; k < hi; k += 1800000) ticks.push(k);
  const st = rec ? effectiveStatus(rec, t) : 'DRAFT';
  const time = `<div class="pw-time"><div class="pw-tl">${ticks.map((k) => `<span class="tk" style="left:${px(k)}%">${gstTime(new Date(k).toISOString())}</span>`).join('')}
      <i class="win ${['APPROVED', 'ACTIVE'].includes(st) ? 'ok' : st === 'EXPIRED' ? 'exp' : ''}" style="left:${px(a)}%;width:${Math.max(0.8, px(Math.min(b, vTo)) - px(a))}%"><span>${gstTime(plan.startUtc)}–${gstTime(new Date(Math.min(b, vTo)).toISOString())}</span></i>
      <i class="now" style="left:${px(n)}%"><span>Now</span></i></div></div>`;
  return `<div class="pw-pcard"><div class="pw-ph"><b>Altitude envelope</b><span>metres above ground</span></div>${svg}</div>
    <div class="pw-pcard pw-tcard"><div class="pw-ph"><b>Time window</b><span>${gstDate(plan.startUtc)} · GST</span></div>${time}
      <div class="pw-tmeta"><span>${plan.durationMin} min window</span><span>${st === 'EXPIRED' ? 'Expired' : rec?.decision?.validTo ? `Valid to ${gstTime(rec.decision.validTo)}` : 'Not yet authorised'}</span></div></div>`;
}

// ---------------------------------------------------------------- events

function current() { return byId(getState().authorizations ?? [], ui.id); }

function onMapChange(patch) {
  const rec = current();
  if (!rec) return;
  const r = step(rec.id, 'UPDATE', { patch });
  if (!r.ok) toast(r.error, { error: true });
  else if (r.data.status === 'REASSESS') toast('The route changed after approval. The clearance no longer applies until it is reassessed.');
}

function patchFromField(rec, f, el) {
  const p = rec.plan;
  if (f === 'date' || f === 'time') {
    const day = f === 'date' ? el.value : new Date(Date.parse(p.startUtc) + 4 * 3600e3).toISOString().slice(0, 10);
    const tm = f === 'time' ? el.value : gstTime(p.startUtc);
    if (!/^\d\d:\d\d$/.test(tm)) return null;
    return { startUtc: new Date(Date.parse(`${day}T${tm}:00Z`) - 4 * 3600e3).toISOString() };
  }
  if (f === 'maxAltM' || f === 'durationMin') return { [f]: Number(el.value) };
  if (f === 'camera') return { camera: { ...p.camera, use: el.checked } };
  if (f === 'uav') return { uav: el.value, launch: LAUNCH[el.value] ?? p.launch, path: el.value === p.uav ? p.path : TEMPLATES.survey.path.map((q, i, arr) => (i === 0 || i === arr.length - 1 ? LAUNCH[el.value] ?? q : q)) };
  return { [f]: el.value };
}

function onField(e) {
  const el = e.target;
  if (el.id === 'pwRec') { location.hash = `#/plan/${el.value}`; return; }
  const f = el.dataset.f;
  const rec = current();
  if (!f || !rec) return;
  const patch = patchFromField(rec, f, el);
  if (!patch) return;
  const r = step(rec.id, 'UPDATE', { patch });
  if (!r.ok) toast(r.error, { error: true });
  else if (r.data.status === 'REASSESS') toast('The plan changed after approval: the simulated clearance no longer applies. Screen and submit again.');
}

function onInput(e) {
  // live altitude readout while dragging; the change event commits it
  const el = e.target;
  if (el.dataset.f !== 'maxAltM') return;
  const v = root.querySelector('.pw-altv b');
  if (v) v.textContent = el.value;
  el.closest('.pw-alt')?.classList.toggle('over', Number(el.value) > LIMITS.ceilingM);
  const rec = current();
  if (rec) { map?.update({ ...rec.plan, maxAltM: Number(el.value) }, {}); root.querySelector('.pw-profile').innerHTML = profile({ ...rec.plan, maxAltM: Number(el.value) }, rec, now()); }
}

function onClick(e) {
  const t = e.target.closest('button, [data-tab]');
  if (!t || t.disabled) return;
  const rec = current();
  if (t.dataset.tab) { ui.tab = t.dataset.tab; render(); return; }
  if (t.dataset.layer) { ui.layers[t.dataset.layer] = ui.layers[t.dataset.layer] === false; render(); return; }
  if (t.dataset.scn) { t.closest('details')?.removeAttribute('open'); runScenario(t.dataset.scn); return; }
  if (t.dataset.fix && rec) { applyFix(rec, t.dataset.fix); return; }
  if (t.dataset.cls && rec) { const r = step(rec.id, 'UPDATE', { patch: { classification: t.dataset.cls } }); if (!r.ok) toast(r.error, { error: true }); return; }
  if (t.dataset.ev && rec) {
    const r = step(rec.id, t.dataset.ev, { reason: { SUSPEND: 'Suspended by the provider: temporary airspace activity nearby (simulated).', REVOKE: 'Revoked by the authority (simulated).' }[t.dataset.ev] });
    if (!r.ok) toast(r.error, { error: true }); else toast(`${STATUS_LABEL[r.data.status] ?? 'Done'} (simulated).`);
    return;
  }
  const a = t.dataset.pw;
  if (!a) return;
  t.closest("details.pw-menu")?.removeAttribute("open");
  if (a === 'new') { const id = createSurvey(); if (id) { ui.id = id; ui.tab = 'plan'; location.hash = `#/plan/${id}`; } return; }
  if (a === 'tour') { window.dispatchEvent(new CustomEvent('dg:tour', { detail: { open: true, journey: 'drone' } })); return; }
  if (a === 'fit') { map?.fit(); return; }
  if (a === 'edit') { ui.editing = !ui.editing; render(); return; }
  if (!rec) return;
  if (a === 'undo') { if (rec.plan.path.length > 3) onMapChange({ path: [...rec.plan.path.slice(0, -2), rec.plan.path.at(-1)] }); return; }
  if (a === 'tpl') { onMapChange({ path: TEMPLATES.survey.path, launch: LAUNCH['UAV-01'] }); return; }
  if (a === 'screen') { const r = step(rec.id, 'SCREEN'); if (!r.ok) toast(r.error, { error: true }); ui.tab = 'screen'; render(); return; }
  if (a === 'submit') { submit(rec); return; }
  if (a === 'toplan') { ui.tab = 'plan'; render(); return; }
  if (a === 'handoff') {
    const r = step(rec.id, 'HANDOFF');
    if (!r.ok) { toast(r.error, { error: true }); return; }
    const text = handoffText(byId(getState().authorizations, rec.id));
    navigator.clipboard?.writeText(text).then(() => toast('Application details copied. Paste them into the official portal and check each value.'), () => toast('Prepared. Copy failed in this browser: open the authorization document instead.', { error: true }));
    return;
  }
  if (a === 'doc') { openAuthDoc(getState(), rec); return; }
  if (a === 'report') { openFlightReport(getState(), rec); return; }
  if (a === 'archive') { const r = step(rec.id, 'ARCHIVE'); if (!r.ok) toast(r.error, { error: true }); return; }
  if (a === 'fly') { location.hash = `#/fleet/${rec.uav}/control`; return; }
  if (a === 'clone') {
    const id = createSurvey({ uav: rec.uav, patch: { ...rec.plan, startUtc: newPlan({ now: now() }).startUtc } });
    if (id) { ui.id = id; ui.tab = 'plan'; location.hash = `#/plan/${id}`; }
  }
}

/** For the flight console: the authorization that governs this aircraft now, if any. */
export function governing(s, uav, t = now()) {
  const list = (s.authorizations ?? []).filter((r) => r.uav === uav && !['ARCHIVED', 'CANCELLED'].includes(r.status));
  return list.find((r) => r.status === 'ACTIVE') ?? list.filter((r) => ['APPROVED', 'SUSPENDED', 'REASSESS'].includes(r.status)).at(-1) ?? list.at(-1) ?? null;
}
export { boundaryOf };
