// Desktop command centre. Reads canonical state, renders the current route,
// and sends every change through persist.act() -> domain dispatch().

import { load, getState, act, reset, subscribe, takeNotice, getSync, subscribeSync } from './persist.js';
import { viewFlight, mountFlight, flightLive } from './flight.js';
import { viewPlanner, mountPlanner, plannerLive, createSurvey } from './planner.js';
import { LAUNCH, loopPath } from '../domain/missionauth.js';
import { mountTour } from './tour.js';
import { intelButton, mountIntel, mountInline } from './intel.js';
import { MISSIONS } from './camsource.js';
import { startAuth, getAuth, signOut, lockedUserId } from './auth.js';
import { html, raw, mount, $, $$, fmtTime, fmtAgo, humanise, esc, pageHead } from './dom.js';
import { createMap, PIN_ICONS, LST_LAYERS, lstDate } from './map.js';
import {
  modeChip, statusChip, bandChip, evidenceViewer, actionButton, toast, formDialog, reportResult,
  assetMedia, mediaBoxStyle, ASSET_CLASS_LABEL, MODE_LABEL, provChip, labelFields, resolveLabel, locationPanel, bindCopy, bindMediaFallback, bindLightbox, placeLine, dueChip, seenIds, markSeen,
} from './components.js';
import { lockupHtml } from '../brand/logo.js';
import {
  byId, currentUser, caseOfObservation, detectionsOf, detectionBox, taskOfCase, activeTasksOfCrew, crewSuggestions, REPORT_CATEGORIES,
} from '../domain/store.js';
import { can } from '../domain/permissions.js';
import { CASE_STATUS_LABEL, TASK_STATUS_LABEL } from '../domain/lifecycle.js';
import { travelEstimateMin } from '../domain/geo.js';
import { notificationsFor, dueStatus, accessWindowAt, accessWindowText } from '../domain/attention.js';
import { viewAnalytics, optionsPanel, caseReportHtml, casesCsv } from './insights.js';
import { viewWildlife, missionsCard } from './wildlife.js';
import { viewFleet, mountFleet } from './fleet.js';
import { viewDeck, mountDeck } from './deck.js';
import { viewSensors } from './sensors.js';
import { mountWeather } from './weather.js';
import { viewHow } from './how.js';
import { viewAgent, startAgent, bindAgent, agentAsks } from './agent.js';
import { viewVisionLab, mountVisionLab } from './visionlab.js';
// Farms (pilot) is hidden for now (founder, 19 Dec); src/ui/agro.js stays for later.
import { driftCard, mountDrift } from './driftview.js';
import { sensorAlerts } from '../domain/sensors.js';
import { healthOf } from '../domain/fleet.js';
import { insightsFor } from '../domain/assist.js';
import { responsibleAuthority } from '../domain/routing.js';
import { BLOCKER_KINDS } from '../domain/store.js';
import { startTracks, TRACKED, LIVE } from './tracks.js';
import { proposeRegions, fuseDetections, DETECTOR } from './detector.js';
import { viewSatellite, mountSatellite } from './satellite.js';
import { fuse, MODALITIES, modalityOf } from '../domain/incidents.js';
import { DEPLOYMENTS, deploymentOf, usesAircraft, recommendResponse } from '../domain/satellite.js';

const ui = {
  caseFilter: 'open',
  caseSort: { key: 'priority', dir: -1 },
  obsFilter: 'needs_review',
  obsSource: 'all',
  view: 'overlay', // overlay | original | side
  focusDet: null,
  drawing: false,
  activityFilter: 'all',
  feed: null,
  caseZone: '', caseBand: '', caseCrew: '',
  layers: { cases: true, obs: true, crews: true, habitats: true }, lst: '',
};
let mapInstance = null;

const MIRFA_CENTER = [53.470, 24.108];
let locMapInstance = null;
let driftInstance = null;

/** Close-up map of one capture point with its uncertainty circle. */
function mountLocationMap(el) {
  const coord = [Number(el.dataset.lon), Number(el.dataset.lat)];
  return createMap(el, { center: coord, zoom: 16, markers: [{ id: 'here', coord, uncertaintyM: Number(el.dataset.unc), kind: 'obs', icon: el.dataset.icon || 'litter', label: 'Capture location' }], selectedId: 'here' });
}
const OPEN = ['CONFIRMED', 'PRIORITISED', 'ASSIGNED', 'IN_PROGRESS', 'AWAITING_VERIFICATION', 'ON_HOLD'];

// ---------------- routing ----------------

function route() {
  const [, view = 'overview', id = null, sub = null] = (location.hash || '#/overview').split('/');
  return { view, id: id ? decodeURIComponent(id) : null, sub };
}
const go = (hash) => { if (location.hash !== hash) location.hash = hash; else render(); };

// ---------------- shell ----------------

// Audit entries newest first, by time (seed and live entries are not stored in time order).
const newestFirst = (list) => list.map((e, i) => [e, i]).sort((a, b) => (Date.parse(b[0].at) - Date.parse(a[0].at)) || b[1] - a[1]).map(([e]) => e);

// First evidence step: a drone frame, a phone photo or a report with no photo.
function firstStepLabel(s, obs) {
  const a = byId(s.assets, obs.evidenceAssetId);
  if (!a) return '<span>Field report</span><em>No photo · confirmed by a reviewer</em>';
  if (a.kind === 'satellite_image') return `<span>Satellite change</span><em>${esc(a.feed ?? 'Sentinel-2')} · ${esc(a.satellite?.acquired ?? '')} · unverified until inspected</em>`;
  if (a.capture === 'drone') return `<span>Drone scan</span><em>${esc(a.feed ?? 'Drone camera')} · from above${a.assetClass === 'SIMULATED' ? ' · simulated' : ''}</em>`;
  if (a.kind === 'upload') return '<span>Field photo</span><em>Phone · ground level</em>';
  return `<span>Drone detection</span><em>${esc(a.feed ?? 'Aerial')} · from above</em>`;
}

// The number a public reporter sees for a report before it has a case (field app receipt).
const reportRef = (obsId) => `R-${obsId.replace(/^obs_/, '')}`;

function counts(s) {
  return {
    review: s.observations.filter((o) => ['NEW', 'IN_REVIEW', 'REVIEWED'].includes(o.status) && !caseOfObservation(s, o.id)).length,
    open: s.cases.filter((c) => OPEN.includes(c.status)).length,
    verify: s.cases.filter((c) => c.status === 'AWAITING_VERIFICATION').length,
  };
}

const ICON = {
  vision: '<path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2"/><rect x="8" y="8" width="8" height="8" rx="1.5"/>',
  agent: '<rect x="5" y="8" width="14" height="11" rx="3"/><path d="M12 4v4M9 13h.01M15 13h.01M9.5 16.5h5M2.5 12.5v2M21.5 12.5v2"/>',
  overview: '<path d="M3 13h8V3H3zM13 21h8V11h-8zM3 21h8v-6H3zM13 3v6h8V3z"/>',
  observations: '<circle cx="12" cy="12" r="3"/><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/>',
  cases: '<path d="M4 7h16v13H4z"/><path d="M9 7V4h6v3"/>',
  crews: '<circle cx="9" cy="8" r="3"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6"/><circle cx="17" cy="9" r="2.4"/><path d="M15.5 14.2c3 .2 5.5 2.6 5.5 5.8"/>',
  map: '<path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2z"/><path d="M9 4v14M15 6v14"/>',
  wildlife: '<path d="M4 14c2-5 6-8 11-8 2 0 4 .6 5 1.6-1 .4-2 1.2-2.6 2.4-1.6 3.3-4.6 5.6-8.4 6.2L4 17z"/><path d="M9 17l-1 3M13 16l1 3"/><circle cx="16.5" cy="9" r=".8"/>',
  sources: '<ellipse cx="12" cy="6" rx="8" ry="3"/><path d="M4 6v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6"/><path d="M4 12v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6"/>',
  activity: '<path d="M3 12h4l3 8 4-16 3 8h4"/>',
  plan: '<path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2z"/><path d="M9 4v14M15 6v14"/>',
  satellite: '<rect x="9" y="9" width="6" height="6" rx="1" transform="rotate(45 12 12)"/><path d="M4 4l4 4M16 16l4 4M7 3 3 7M21 17l-4 4"/><path d="M14.5 19.5a5 5 0 0 0 5-5"/>',
  aerial: '<path d="M4 7l4-3 4 3 4-3 4 3"/><rect x="4" y="10" width="16" height="10" rx="2"/><circle cx="12" cy="15" r="2.5"/>',
  twin: '<path d="M12 3 3 8l9 5 9-5z"/><path d="M3 13l9 5 9-5"/>',
  map: '<path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2z"/><path d="M9 4v14M15 6v14"/>',
  analytics: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  agro: '<path d="M12 21V11"/><path d="M12 11c-1-4-4-6-8-6 0 4 3 7 8 6zM12 11c1-4 4-6 8-6 0 4-3 7-8 6z"/><path d="M7 21h10"/>',
  how: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .8-1 1.5v.7"/><circle cx="12" cy="17" r=".8"/>',
  sensors: '<path d="M5 12a7 7 0 0 1 14 0M8 12a4 4 0 0 1 8 0"/><circle cx="12" cy="12" r="1.6"/><path d="M12 14v7"/>',
  fleet: '<circle cx="6" cy="6" r="2.5"/><circle cx="18" cy="6" r="2.5"/><circle cx="6" cy="18" r="2.5"/><circle cx="18" cy="18" r="2.5"/><path d="M8 8l2.5 2.5M16 8l-2.5 2.5M8 16l2.5-2.5M16 16l-2.5-2.5"/><rect x="10" y="10" width="4" height="4" rx="1"/>',
  wall: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
  field: '<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18.5h2"/>',
};
const VIEW_TITLE = { satellite: 'Satellite intelligence', plan: 'Mission planning', overview: 'Overview', aerial: 'Aerial operations', observations: 'Detections', cases: 'Cases', crews: 'Crews', twin: 'Digital twin', map: 'Map', sources: 'Sources', activity: 'Audit log', analytics: 'Analytics', wildlife: 'Wildlife', fleet: 'Drone fleet', sensors: 'Sensors', how: 'How it works', agent: 'Operations agent', vision: 'Smart Vision lab' };
const icon = (k) => raw(`<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[k]}</svg>`);

// Collapsible menu: remembered on this device.
const NAV_KEY = 'dhafra-guard.nav-collapsed';
const navCollapsed = () => { try { return localStorage.getItem(NAV_KEY) === '1'; } catch { return false; } };
document.documentElement.classList.toggle('nav-collapsed', navCollapsed());
function toggleNav() {
  const next = !navCollapsed();
  try { localStorage.setItem(NAV_KEY, next ? '1' : '0'); } catch { /* private mode: still toggles for this page */ }
  document.documentElement.classList.toggle('nav-collapsed', next);
  const b = document.querySelector('[data-nav-toggle]');
  if (b) { const l = next ? 'Expand the menu' : 'Collapse the menu'; b.title = `${l} (shortcut: [ )`; b.setAttribute('aria-label', l); b.setAttribute('aria-expanded', String(!next)); }
  window.dispatchEvent(new Event('resize'));
}
document.addEventListener('click', (e) => {
  if (e.target.closest('[data-nav-toggle]')) toggleNav();
  if (e.target.closest('[data-start-tour]')) window.dispatchEvent(new CustomEvent('dg:tour', { detail: { open: true, journey: 'satellite' } }));
  // "About this page" closes when you click anywhere else.
  for (const d of document.querySelectorAll('details.about[open]')) if (!d.contains(e.target)) d.open = false;
});
document.addEventListener('keydown', (e) => {
  if (e.key !== '[' || e.ctrlKey || e.metaKey || e.altKey || e.target.closest('input, textarea, select, [contenteditable]') || document.getElementById('fc')) return;
  toggleNav();
});

function renderShell(s) {
  const r = route();
  const c = counts(s);
  const user = currentUser(s);
  const item = (view, label, count, attn) => html`<a class="nav-item" href="#/${view}" ${raw(r.view === view ? 'aria-current="page"' : '')}>${icon(view)}<span class="label">${label}</span>${count ? html`<span class="count ${attn ? 'attn' : ''}">${count}</span>` : ''}</a>`;
  const sub = (view, label, ic, count) => html`<a class="nav-item nav-sub" href="#/${view}" ${raw(r.view === view ? 'aria-current="page"' : '')}>${icon(ic)}<span class="label">${label}</span>${count ? html`<span class="count attn">${count}</span>` : ''}</a>`;
  const ext = (href, ic, label) => html`<a class="nav-item" href="${href}" target="_blank" rel="noopener">${icon(ic)}<span class="label">${label}</span><span class="ext" aria-hidden="true">↗</span></a>`;
  // Six primary sections. A section's own pages show under it only while you are in it,
  // so the menu stays short; every route and deep link is unchanged.
  const flyId = s.fleet?.aircraft.find((a) => a.status === 'READY')?.id ?? 'UAV-01';
  const planIssues = (s.authorizations ?? []).filter((x) => ['SCREEN_FAILED', 'REASSESS', 'REJECTED'].includes(x.status)).length;
  const grounded = (() => { try { return (s.fleet?.aircraft ?? []).filter((a) => a.status === 'GROUNDED').length; } catch { return 0; } })();
  const newSightings = (s.sightings ?? []).filter((x) => x.status === 'NEW').length;
  const SECTIONS = [
    { view: 'overview', label: 'Overview', ic: 'overview', count: agentAsks(s), attn: agentAsks(s) > 0, subs: [['overview', 'Overview', 'overview'], ['agent', 'Operations agent', 'agent', agentAsks(s)]] },
    { view: 'map', label: 'Map', ic: 'map', subs: [['map', 'Coastal map', 'map'], ['satellite', 'Satellite', 'satellite'], ['twin', 'Digital twin', 'twin'], ['sensors', 'Sensors', 'sensors', sensorAlerts().filter((x) => x.tone === 'warn').length]] },
    { view: 'observations', label: 'Detections', ic: 'observations', count: c.review, attn: c.review > 0, subs: [['observations', 'Review queue', 'observations', c.review], ['vision', 'Smart Vision lab', 'vision'], ['wildlife', 'Wildlife', 'wildlife', newSightings]] },
    { view: 'cases', label: 'Cases and crews', ic: 'cases', count: c.open, subs: [['cases', 'Cases', 'cases', c.open], ['crews', 'Crews', 'crews']] },
    { view: 'fleet', label: 'Drone fleet', ic: 'fleet', count: planIssues + grounded, attn: planIssues + grounded > 0, subs: [['fleet', 'Aircraft', 'fleet', grounded], ['plan', 'Mission planning', 'plan', planIssues], [`fleet/${flyId}/control`, 'Flight console', 'aerial'], ['aerial', 'Aerial operations', 'aerial']] },
    { view: 'analytics', label: 'Reports', ic: 'analytics', subs: [['analytics', 'Analytics', 'analytics'], ['activity', 'Audit log', 'activity'], ['how', 'How it works', 'how'], ['sources', 'Sources', 'sources']] },
  ];
  if (!usesAircraft(s)) SECTIONS.splice(SECTIONS.findIndex((x) => x.view === 'fleet'), 1);
  const isFly = r.view === 'fleet' && r.sub === 'control';
  const here = (v) => (v.includes('/control') ? isFly : r.view === v && !(v === 'fleet' && isFly));
  const inSection = (sec) => here(sec.view) || sec.subs.some(([v]) => here(v));
  // Group titles are labels only; every page is a link inside its group.
  const navSection = (sec) => html`<div class="nav-parent ${inSection(sec) ? 'on' : ''}" role="presentation">${icon(sec.ic)}<span class="label">${sec.label}</span></div>
    <div class="nav-group" role="group" aria-label="${sec.label}">${sec.subs.map(([v, l, ic, n]) => html`<a class="nav-item nav-sub" href="#/${v}" ${raw(here(v) ? 'aria-current="page"' : '')}>${icon(ic)}<span class="label">${l}</span>${n ? html`<span class="count attn">${n}</span>` : ''}</a>`)}</div>`;
  mount($('#nav'), html`
    <a class="brand" href="#/overview" aria-label="Dhafra Guard home">${raw(lockupHtml({ size: 34, sub: 'Clean Coast · Al Dhafra' }))}</a>
    ${SECTIONS.map(navSection)}
    <div class="nav-section">Other screens</div>
    ${ext('wall.html', 'wall', 'Operations wall')}
    ${ext('field.html', 'field', 'Field app')}`);

  mount($('#top'), html`
    <button type="button" class="nav-toggle" data-nav-toggle aria-expanded="${navCollapsed() ? 'false' : 'true'}" aria-label="${navCollapsed() ? 'Expand the menu' : 'Collapse the menu'}" title="${navCollapsed() ? 'Expand the menu' : 'Collapse the menu'} (shortcut: [ )">${raw('<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3"/><path d="M9 4v16"/><path class="chev" d="m16 10-2 2 2 2"/></svg>')}</button>
    <div class="crumbs">Al Mirfa coastline <span class="muted">/</span> <b>${VIEW_TITLE[r.view] ?? 'Overview'}</b></div>
    <div class="search">${raw('<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>')}
      <input id="q" type="search" placeholder="Search cases, detections, zones" autocomplete="off" aria-label="Search">
      <div class="search-results" id="qres" role="listbox"></div></div>
    <div class="spacer"></div>
    <span class="sync-pill" id="syncPill" role="status"></span>
    ${raw(intelButton(s))}
    ${bellButton(s, user)}
    <span class="clock" id="clock" aria-label="Local time, Gulf Standard Time"></span>
    ${identityControls(s, user)}`);
  tickClock();
  paintSync();
}

/** Demo use: switch role freely. Signed in with an account: fixed identity and Sign out. */
function identityControls(s, user) {
  const a = getAuth();
  const signOutBtn = html`<button type="button" class="btn sm ghost" id="signOutBtn" title="Sign out of this browser">Sign out</button>`;
  const resetBtn = html`<button type="button" class="btn sm ghost" id="resetBtn" title="Restore the starting scenario in every open tab">Reset</button>`;
  if (lockedUserId()) {
    const canReset = a.mode !== 'secure' || user?.role === 'ENVIRONMENT_CONTROLLER';
    return html`<span class="dg-signed" title="Signed in as ${a.user.login}, ${s.roles[user?.role]?.label ?? ''}"><span class="dg-signed-pre">Signed in as</span> <b>${user?.name ?? a.user.name}</b><span class="dg-signed-role"> · ${s.roles[user?.role]?.label ?? ''}</span></span>${canReset ? resetBtn : ''}${signOutBtn}`;
  }
  return html`<label class="identity" for="who">Viewing as
      <select id="who">${s.users.map((u) => html`<option value="${u.id}" ${raw(u.id === user?.id ? 'selected' : '')}>${s.roles[u.role].label.startsWith(u.name.replace(' (demo)', '')) ? s.roles[u.role].label : `${u.name.replace(' (demo)', '')} · ${s.roles[u.role].label}`}</option>`)}</select></label>
    ${resetBtn}${signOutBtn}`;
}

function bellButton(s, user) {
  const items = notificationsFor(s, user);
  const seen = seenIds(user?.id);
  const unread = items.filter((n) => !seen.has(n.id));
  return html`<span class="bell-wrap"><button type="button" class="bell ${unread.some((n) => n.tone === 'crit') ? 'crit' : ''}" id="bellBtn" aria-haspopup="true" aria-expanded="${ui.bellOpen ? 'true' : 'false'}" aria-label="Notifications, ${unread.length} unread">
      ${raw('<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9a6 6 0 1 1 12 0c0 5 2 6.5 2 6.5H4S6 14 6 9"/><path d="M10 19a2 2 0 0 0 4 0"/></svg>')}
      ${unread.length ? html`<b class="bell-n">${unread.length}</b>` : ''}</button>
    ${ui.bellOpen ? html`<div class="bell-panel" role="menu"><div class="bell-h"><b>Notifications</b>${unread.length ? html`<button type="button" class="btn sm ghost" id="bellAll">Mark all read</button>` : ''}</div>
      ${items.length ? items.map((n) => html`<a class="bell-item tone-${n.tone} ${seen.has(n.id) ? '' : 'unread'}" href="${n.href}" data-note="${n.id}" role="menuitem" ${raw(n.href.startsWith('field.html') ? 'target="_blank" rel="noopener"' : '')}>
          <span class="bell-dot"></span><span><b>${n.title}</b><span>${n.body}</span><em>${fmtAgo(n.at)}</em></span></a>`)
        : html`<div class="empty small">Nothing needs you right now.</div>`}</div>` : ''}</span>`;
}

function tickClock() {
  const el = $('#clock');
  if (el) el.textContent = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dubai', hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(new Date()) + ' GST';
}

// ---------------- views ----------------


/** Which capability each console button needs. Dispatch enforces it too; this only stops a
 * read-only or field role from opening a form it can never submit. */
const ACTION_CAP = {
  'new-observation': 'CREATE_OBSERVATION', detect: 'CREATE_OBSERVATION', 'toggle-draw': 'REVIEW_DETECTION', 'confirm-report': 'REVIEW_DETECTION',
  'link-dup': 'LINK_DUPLICATE', 'create-case': 'CREATE_CASE', 'reject-obs': 'REJECT_OBSERVATION',
  'confirm-priority': 'CONFIRM_PRIORITY', 'override-priority': 'CONFIRM_PRIORITY', assign: 'ASSIGN_CREW',
  'cancel-case': 'CANCEL_CASE', hold: 'HOLD_CASE', resume: 'HOLD_CASE', 'reopen-case': 'REOPEN_CASE', recheck: 'REQUEST_DRONE_RECHECK',
  verify: 'VERIFY_CLOSE', return: 'RETURN_TO_FIELD', 'sighting-confirm': 'REVIEW_SIGHTING', 'sighting-unknown': 'REVIEW_SIGHTING',
  'sighting-reject': 'REVIEW_SIGHTING', 'plan-mission': 'PLAN_MISSION', 'mission-advance': 'PLAN_MISSION', 'mission-permit': 'RECORD_PERMIT',
  export: 'EXPORT_DATA', 'export-csv': 'EXPORT_DATA', 'case-report': 'EXPORT_DATA', fleet: 'RECORD_PERMIT',
};
function gateActions(s) {
  const user = currentUser(s);
  for (const el of document.querySelectorAll('main [data-action]')) {
    const cap = ACTION_CAP[el.dataset.action];
    if (!cap) continue;
    const r = can(user, cap, s.roles);
    if (r.ok) continue;
    el.disabled = true;
    el.setAttribute('aria-disabled', 'true');
    el.title = `${r.reason} ${r.suggestion ?? ''}`.trim();
    el.classList.add('is-gated');
  }
}

/** Date and time in Gulf Standard Time for file names, e.g. 2026-12-14_0117. */
function uaeStamp(d = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dubai', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}_${p.hour}${p.minute}`;
}

/** For a case that began as a satellite candidate: the agent's recommended response, recomputed from today's crews and fleet. */
function satRecCard(s, asset) {
  const p = asset?.kind === 'satellite_image' ? asset.satellite?.props : null;
  if (!p) return '';
  const rec = recommendResponse(s, p, { regionKind: asset.satellite.regionKind });
  return html`<div class="card"><div class="card-h"><h3>Recommended response</h3><span class="meta">Dhafra Intelligence · rules, not a language model</span></div><div class="card-b">
    <div class="sat-rec tone-${rec.action}"><div class="sat-rec-h"><span class="small">Lowest-cost response that can do the job</span><b>${rec.label}</b><span class="sat-cost">${rec.cost}</span></div>
    <ul>${rec.why.map((w) => html`<li>${w}</li>`)}</ul>
    ${rec.alternatives.length ? html`<div class="small muted">Also possible: ${rec.alternatives.map((a) => html`<span>${a.label} (${a.cost}): ${a.note}</span> `)}</div>` : ''}
    <div class="small sat-human">${rec.human}</div></div>
    <details class="small" style="margin-top:8px"><summary>Evidence used</summary><ul>${rec.facts.map((f) => html`<li>${f}</li>`)}</ul>
    <p class="muted">Satellite: Sentinel-2 L2A, ${asset.satellite.resM} m, ${asset.satellite.baselineScenes} baseline and ${asset.satellite.recentScenes} recent clear passes, latest ${asset.satellite.acquired}. Costs are planning assumptions.</p></details>
  </div></div>`;
}

/** How this institution runs Dhafra Guard. Start small; aircraft are optional. */
function deploymentCard(s) {
  const mode = deploymentOf(s);
  const ok = can(currentUser(s), 'SET_DEPLOYMENT', s.roles).ok;
  return html`<section class="card deploy-card" aria-label="Deployment">
    <div class="card-h"><h2>How this team runs Dhafra Guard</h2><span class="meta">${ok ? 'Change at any time; records are kept' : 'Set by the environment controller'}</span></div>
    <div class="card-b"><div class="deploy-row">${Object.entries(DEPLOYMENTS).map(([k, d], i) => html`<button type="button" class="deploy-opt ${k === mode ? 'is-on' : ''}" ${raw(ok ? `data-action="deploy" data-mode="${k}"` : 'disabled')} aria-pressed="${k === mode}">
      <span class="deploy-n">${i + 1}</span><b>${d.label}</b><span>${d.summary}</span></button>`)}</div></div>
  </section>`;
}

function viewOverview(s) {
  const c = counts(s);
  const open = s.cases.filter((k) => OPEN.includes(k.status));
  const high = open.filter((k) => (k.priority.override?.band ?? k.priority.band) === 'HIGH').length;
  const cleanCrews = s.crews.filter((cr) => !(cr.skills ?? []).includes('water_sampling'));
  const crewsFree = cleanCrews.filter((cr) => cr.onShift && activeTasksOfCrew(s, cr.id).length < cr.capacity).length;
  const closed = s.cases.filter((k) => k.status === 'CLOSED');
  const attention = [
    ...s.cases.filter((k) => k.status === 'AWAITING_VERIFICATION').map((k) => ({ k, what: 'Verify field work and close', href: `#/cases/${k.id}`, rank: 0 })),
    ...s.observations.filter((o) => ['NEW', 'IN_REVIEW', 'REVIEWED'].includes(o.status) && !caseOfObservation(s, o.id)).map((o) => ({ o, what: o.status === 'REVIEWED' ? 'Reviewed: create a case or reject' : 'Review detections', href: `#/observations/${o.id}`, rank: 1 })),
    ...s.cases.filter((k) => k.status === 'CONFIRMED').map((k) => ({ k, what: 'Confirm priority', href: `#/cases/${k.id}`, rank: 2 })),
    ...s.cases.filter((k) => k.status === 'PRIORITISED').map((k) => ({ k, what: 'Assign a crew', href: `#/cases/${k.id}`, rank: 3 })),
  ].sort((a, b) => a.rank - b.rank);
  const recent = newestFirst(s.activity).filter((e) => !String(e.type).startsWith('INTEL_')).slice(0, 7);
  const thumb = (o) => { const a = byId(s.assets, o.evidenceAssetId); return (a?.src ?? a?.dataUrl) ? html`<img class="th" src="${a.src ?? a.dataUrl}" alt="" loading="lazy" decoding="async">` : html`<span class="th"></span>`; };
  return html`
    <section class="hero">
      <video class="bg" src="assets/media/video/pitch-montage.mp4" poster="assets/media/video/pitch-montage.jpg" muted autoplay loop playsinline aria-hidden="true"></video>
      <div class="hero-in">
        <h1>Al Mirfa coast today</h1>
        <div class="btn-row"><button type="button" class="btn accent" data-start-tour>Start the guided demo</button><a class="btn" href="#/satellite">Satellite intelligence</a>${usesAircraft(s) ? html`<a class="btn" href="#/aerial">Aerial operations</a>` : ''}<a class="btn" href="#/observations">Review queue</a></div>
      </div>
    </section>
    <section class="flow card" aria-label="From sighting to closed">
      <div class="card-h"><h2>From detection to a clean coast</h2><span class="meta">${open.length} open case${open.length === 1 ? '' : 's'}, ${high} high priority · ${crewsFree} of ${cleanCrews.length} clean-up crews free</span></div>
      <ol class="flow-row">${[
        ['To check', c.review, 'Satellite candidates, model finds and public reports for a person to check', '#/observations', c.review ? 'attn' : ''],
        ['Confirmed', s.cases.filter((k) => ['CONFIRMED', 'PRIORITISED'].includes(k.status)).length, 'Cases waiting for a crew', '#/cases', ''],
        ['In the field', s.cases.filter((k) => ['ASSIGNED', 'IN_PROGRESS'].includes(k.status)).length, 'Crew assigned or working', '#/crews', ''],
        ['To verify', c.verify, 'Field work done, not yet checked', '#/cases', c.verify ? 'attn' : ''],
        ['Closed', closed.length, 'Verified clean', '#/cases', 'good'],
      ].map(([l, n, sub, href, cls]) => html`<li class="${cls}"><a href="${href}"><b>${n}</b><strong>${l}</strong><span class="fs">${sub}</span></a></li>`)}</ol>
    </section>
    ${deploymentCard(s)}
    <div class="dash">
      <div class="stack">
        <div class="card"><div class="card-h"><h2>Needs attention</h2><span class="meta">${attention.length} item${attention.length === 1 ? '' : 's'}</span></div>
          ${attention.length ? html`<ul class="attn2">${attention.map((a) => {
            const title = a.k ? `${a.k.ref} · ${byId(s.zones, a.k.zoneId).name}` : a.o.title;
            const chip = a.k ? bandChip(a.k.priority) : a.o.status === 'NEW' ? '' : statusChip(a.o.status);
            const verb = ['Verify', 'Review', 'Confirm', 'Assign'][a.rank];
            return html`<li class="r${a.rank}"><a href="${a.href}">${a.o ? thumb(a.o) : a.k ? thumb(byId(s.observations, a.k.observationIds[0])) : ''}<div class="what"><b>${title}</b><span>${a.what}</span><div class="chips">${chip}</div></div><span class="go">${verb} ›</span></a></li>`;
          })}</ul>` : html`<div class="empty"><strong>Nothing waiting.</strong>New detections will appear here.</div>`}
        </div>
      </div>
      <div class="stack">
        <div class="card"><div class="card-h"><h2>Coast map</h2><a class="meta" href="#/map">Full map</a></div>
          <div id="miniMap" style="height:400px;border-radius:0 0 16px 16px"></div></div>
        <div class="card"><div class="card-h"><h2>Recent activity</h2><a class="meta" href="#/activity">Audit log</a></div>
          <ul class="feed2">${recent.map((e) => { const who = byId(s.users, e.actorId)?.name.replace(' (demo)', '') ?? e.actorId; return html`<li><span class="av">${String(who).trim().slice(0, 1).toUpperCase()}</span><div><span>${e.summary}</span><small>${who} · ${fmtAgo(e.at)}</small></div></li>`; })}</ul></div>
      </div>
    </div>`;
}

// ----- aerial operations (drone feeds, captures, pipeline) -----

const FEEDS = [
  { id: 'UAV-01', zone: 'zn_mirfa_public_beach', obs: 'obs_001', video: 'assets/media/video/litter-shore-live.mp4', poster: 'assets/media/video/litter-shore-live.jpg', task: 'Survey line, high-tide band' },
  { id: 'UAV-02', zone: 'zn_mirfa_public_beach', obs: 'obs_002', video: 'assets/media/video/litter-rocks-live.mp4', poster: 'assets/media/video/litter-rocks-live.jpg', task: 'Orbit, reported hotspot' },
  { id: 'UAV-03', zone: 'zn_mirfa_east_flats', obs: 'obs_003', video: 'assets/media/video/mangrove-nets-live.mp4', poster: 'assets/media/video/mangrove-nets-live.jpg', task: 'Mangrove edge inspection' },
  { id: 'UAV-04', zone: 'zn_mirfa_nearshore', obs: 'obs_005', video: 'assets/media/video/sheen-film-live.mp4', poster: 'assets/media/video/sheen-film-live.jpg', task: 'Marine Watch, nearshore' },
];

function pipelineFor(s, obs) {
  const dets = detectionsOf(s, obs.id);
  const reviewed = dets.filter((d) => d.reviewStatus !== 'unreviewed');
  const k = caseOfObservation(s, obs.id);
  const t = k && taskOfCase(s, k.id);
  const stages = [
    ['Captured', obs.id, true],
    ['Annotated', dets.length ? `${dets.length} region${dets.length === 1 ? '' : 's'}` : 'none yet', dets.length > 0],
    ['Checked', dets.length ? `${reviewed.length}/${dets.length} by AI or a person` : 'waiting', dets.length > 0 && reviewed.length === dets.length],
    ['Case', k ? k.ref : obs.status === 'REJECTED' ? 'rejected' : 'not yet', !!k],
    ['Crew task', t ? TASK_STATUS_LABEL[t.status] : 'not assigned', !!t && t.status === 'completed'],
    ['Verified', k?.status === 'CLOSED' ? 'closed' : 'open', k?.status === 'CLOSED'],
  ];
  const now = stages.findIndex((x) => !x[2]);
  const pct = Math.round((stages.filter((x) => x[2]).length / stages.length) * 100);
  return html`<div class="evstep" aria-label="Evidence pipeline" style="--pct:${pct}%">
    <div class="evstep-h"><b>${pct}%</b><span>of the way from capture to a verified clean-up</span><i><em></em></i></div>
    <ol>${stages.map(([l, v, done], i) => html`<li class="${done ? 'done' : i === now ? 'now' : ''}"><span class="dot">${done ? raw('<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12l5 5 9-10"/></svg>') : i + 1}</span><div><b>${l}</b><span>${v}</span></div>${i === now ? html`<em class="next">Next</em>` : ''}</li>`)}</ol></div>`;
}

// Wider Al Dhafra patrol areas (region level only for wildlife; see docs/MEDIA_SHOTLIST.md).
const AREAS = [
  { img: 'wildlife-dugongs-marawah', clip: 'dugong-pair-live', place: 'Marawah Biosphere Reserve', what: 'Dugong and seagrass survey', note: 'Survey from high altitude; no approach' },
  { img: null, clip: 'wildlife-turtle-long', place: 'Al Dhafra seagrass beds', what: 'Green turtle foraging', note: 'High nadir; no approach' },
  { img: null, clip: 'wildlife-dolphins-long', place: 'Island channels', what: 'Indian Ocean humpback dolphins', note: 'Lateral drift, keep distance' },
  { img: 'khor-al-bazam-channels', place: 'Khor al Bazam', what: 'Tidal channels and mangroves', note: 'Low-tide mapping pass' },
  { img: 'wildlife-cormorants', clip: 'wildlife-cormorants-long', place: 'Al Dhafra islands', what: 'Socotra cormorants in flight', note: 'Long-lens, away from colonies' },
  { img: 'mugheirah-bay-sunrise', place: 'Al Mugheirah Bay', what: 'Beach and shoreline litter', note: 'Next zone for the clean-coast loop' },
  { img: 'moreeb-dune-rise', place: 'Moreeb Dune, Liwa', what: 'Campsite clean-up', note: 'Same loop, desert campsites' },
  { img: 'wildlife-oryx-dunes', clip: 'oryx-herd-live', place: 'Qasr Al Sarab dunes', what: 'Arabian oryx', note: 'Static high hover, no approach' },
];

/** Overlay of reviewed regions that follows the clip (see tracks.js). */
function trackLayer(s, f) {
  const clip = f.video.split('/').pop().replace('.mp4', '');
  if (LIVE.has(clip)) return html`<div class="tracks" data-live="${clip}" aria-hidden="true"></div>`;
  if (!TRACKED[clip] || !f.obs) return '';
  const boxes = detectionsOf(s, f.obs).filter((d) => d.reviewStatus !== 'rejected')
    .map((d, i) => ({ track: `T${i + 1}`, label: humanise(d.label.replace(/^possible_/, '')), state: d.reviewStatus === 'unreviewed' ? 'pending' : 'ok', box: detectionBox(s, d) }))
    .filter((b) => Array.isArray(b.box));
  return html`<div class="tracks" data-clip="${clip}" data-boxes="${JSON.stringify(boxes)}" aria-hidden="true"></div>`;
}

/** Filter group for the captures gallery. */
function galGroup(s, o) {
  if (caseOfObservation(s, o.id)) return 'case';
  return o.status === 'REJECTED' ? 'other' : 'new';
}

function viewAerial(s) {
  const sel = byId(s.observations, ui.feed) ?? byId(s.observations, 'obs_001');
  const caps = s.observations.slice().sort((a, b) => Date.parse(b.ingestedAt) - Date.parse(a.ingestedAt));
  return html`
    ${pageHead({ title: 'Aerial operations', sub: 'Patrol drones over the Al Mirfa coast on satellite imagery, with the alerts they raised. Click a drone or feed for its full view.', actions: html`<a class="btn sm" href="wall.html" target="_blank" rel="noopener">Open on the wall ↗</a>` })}
    ${viewDeck(s, FEEDS.map((f) => ({ ...f, layer: trackLayer(s, f) })))}
    ${sel ? html`<section class="spot">
      <div class="spot-media">${evidenceViewer(s, sel, { overlay: true })}</div>
      <div class="spot-side">
        <div class="spot-eyebrow"><span class="live-dot"></span>Selected capture · ${fmtAgo(sel.ingestedAt)}</div>
        <h2>${sel.title}</h2>
        <div class="spot-meta"><span>${byId(s.zones, sel.zoneId)?.name}</span><span>${sel.reportedBy.replace(' (demo)', '')}</span><span class="mono">${sel.id}</span></div>
        ${pipelineFor(s, sel)}
        <div class="spot-act"><a class="btn primary" href="#/observations/${sel.id}">Open in Detections</a>${caseOfObservation(s, sel.id) ? html`<a class="btn" href="#/cases/${caseOfObservation(s, sel.id).id}">Open ${caseOfObservation(s, sel.id).ref}</a>` : ''}</div>
      </div></section>` : ''}

    <section class="gal card">
      <div class="gal-h"><div><h2>Captures</h2><span>${caps.length} aerial and reported, newest first</span></div>
        <div class="seg-tabs" role="tablist">${[['all', 'All'], ['new', 'New'], ['case', 'In a case'], ['other', 'Rejected']].map(([k, l]) => html`<button role="tab" data-gal="${k}" aria-selected="${(ui.gal ?? 'all') === k}">${l} <i>${caps.filter((o) => galGroup(s, o) === k || k === 'all').length}</i></button>`)}</div></div>
      <div class="gal-grid">${caps.map((o) => { const a = byId(s.assets, o.evidenceAssetId); const k = caseOfObservation(s, o.id); const n = detectionsOf(s, o.id).length;
        return html`<a href="#/aerial" class="gal-card" data-feed="${o.id}" data-gal-group="${galGroup(s, o)}" ${(ui.gal ?? 'all') === 'all' || ui.gal === galGroup(s, o) ? '' : 'hidden'} aria-current="${o.id === sel?.id}">
          ${(a?.src ?? a?.dataUrl) ? html`<img src="${a.src ?? a.dataUrl}" alt="" loading="lazy">` : html`<span class="ph"></span>`}
          <span class="gal-top">${k ? statusChip('IN_CASE', k.ref) : statusChip(o.status)}<em>${n} region${n === 1 ? '' : 's'}</em></span>
          <span class="gal-bot"><b>${o.title}</b><small>${byId(s.zones, o.zoneId)?.name ?? ''} · ${fmtAgo(o.ingestedAt)}</small></span></a>`; })}</div>
    </section>

    <section class="bento-wrap card">
      <div class="gal-h"><div><h2>Across Al Dhafra</h2><span>Planned patrol areas beyond the Al Mirfa pilot. Wildlife places are named at region level only.</span></div></div>
      <div class="bento">${AREAS.map((a, i) => html`<figure class="bento-tile ${i === 0 ? 'big' : ''}"><div class="cam">${a.clip ? html`<video src="assets/media/video/${a.clip}.mp4" poster="assets/media/video/${a.clip}.jpg" muted autoplay loop playsinline preload="metadata" aria-label="${a.what}, ${a.place}"></video>${LIVE.has(a.clip) ? html`<div class="tracks" data-live="${a.clip}" aria-hidden="true"></div>` : ''}` : html`<img src="assets/media/stills/${a.img}.jpg" alt="${a.what}, ${a.place}" loading="lazy">`}</div>
        <span class="bento-chip">Planned${LIVE.has(a.clip) ? html`<span class="trk-time"></span>` : ''}</span>
        <figcaption><b>${a.place}</b><span>${a.what}</span><em>${a.note}</em></figcaption></figure>`)}</div>
    </section>
    ${missionsCard(s, currentUser(s))}`;
}

function viewTwin() {
  return html`${pageHead({ title: 'Digital twin', sub: 'Al Mirfa coast, water and tide, with current cases, crews and the planned drone survey path.', actions: html`<a class="btn sm" href="twin.html" target="_blank" rel="noopener">Open full screen ↗</a>` })}
    <iframe class="twin-frame" src="twin.html?embed=1" title="Digital twin of the Al Mirfa coast" loading="lazy"></iframe>`;
}

/** Map icon and short tag for an observation, from its type and reviewed labels. */
function markerLook(s, o) {
  if (o?.observationType === 'surface_sheen') return { icon: 'oil', tag: 'Sheen' };
  if (o?.zoneId === 'zn_mirfa_east_flats') {
    const ls = detectionsOf(s, o.id).map((d) => d.label).join(' ');
    return { icon: /drum/.test(ls) ? 'drum' : 'mangrove', tag: /drum/.test(ls) ? 'Drum, net' : 'Mangrove' };
  }
  const ls = detectionsOf(s, o?.id).filter((d) => d.reviewStatus !== 'rejected').map((d) => d.label).join(' ');
  if (/net|rope/.test(ls) && !/bottle|litter/.test(ls)) return { icon: 'net', tag: 'Net' };
  if (/drum/.test(ls)) return { icon: 'drum', tag: 'Drum' };
  return { icon: 'litter', tag: 'Litter' };
}

function mapMarkers(s, { includeClosed = false, layers = { cases: true, obs: true, crews: true } } = {}) {
  const m = [];
  for (const o of s.observations) {
    if (!layers.obs || caseOfObservation(s, o.id) || o.status === 'REJECTED') continue;
    m.push({ id: `obs:${o.id}`, coord: o.location.coordinates, uncertaintyM: o.location.uncertaintyM, kind: 'obs', ...markerLook(s, o), label: `${o.id}: ${o.title} (awaiting review)` });
  }
  for (const k of s.cases) {
    if (!layers.cases || (!includeClosed && !OPEN.includes(k.status))) continue;
    const o = byId(s.observations, k.observationIds[0]);
    m.push({ id: `case:${k.id}`, coord: o.location.coordinates, uncertaintyM: o.location.uncertaintyM, kind: k.status === 'CLOSED' ? 'closed' : 'case', band: k.priority.override?.band ?? k.priority.band, ...markerLook(s, o), tag: `${k.ref} · ${markerLook(s, o).tag}`, label: `${k.ref}: ${CASE_STATUS_LABEL[k.status]}` });
  }
  if (layers.crews) for (const cr of s.crews) {
    const live = cr.live && Date.now() - Date.parse(cr.live.at) < 30 * 60e3 ? cr.live : null;
    const k = live?.taskId ? byId(s.cases, byId(s.tasks, live.taskId)?.caseId) : null;
    m.push({ id: `crew:${cr.id}`, coord: live?.coordinates ?? cr.base, kind: live ? 'live' : 'crew', icon: 'truck',
      tag: live ? `${cr.name.replace(/\s*\(.*\)/, '')}${k ? ` · ${live.distanceM ?? '?'} m to ${k.ref}` : ''}${live.source === 'simulated' ? ' (sim)' : ''}` : cr.name.replace(/\s*\(.*\)/, ''),
      label: live ? `${cr.name}, live ${fmtAgo(live.at)}` : `${cr.name} base`, uncertaintyM: live?.accuracyM ?? 0 });
  }
  return m;
}

function onMapSelect(id) {
  const [kind, rid] = id.split(':');
  if (kind === 'obs') go(`#/observations/${rid}`);
  else if (kind === 'case') go(`#/cases/${rid}`);
  else go('#/crews');
}

function viewMap(s) {
  return html`<div class="page-head"><div><h1>Map</h1><div class="sub">Real geography around Al Mirfa. Scenario locations are approximate; dashed circles show location uncertainty.</div></div>
    <div class="actions layer-toggles">${[['cases', 'Cases'], ['obs', 'Detections'], ['crews', 'Crews'], ['habitats', 'Habitats']].map(([k, l]) => html`<label class="small"><input type="checkbox" data-layer="${k}" ${raw(ui.layers[k] ? 'checked' : '')}> ${l}</label>`)}<label class="small"><input type="checkbox" id="showClosed" ${raw(ui.showClosed ? 'checked' : '')}> Closed cases</label></div></div>
    <div class="lst-bar"><label class="small">Surface temperature (satellite) <select data-lst>${[['', 'Off'], ...Object.entries(LST_LAYERS).map(([k, v]) => [k, v.label])].map(([k, l]) => html`<option value="${k}" ${raw(ui.lst === k ? 'selected' : '')}>${l}</option>`)}</select></label>
      ${ui.lst ? html`<span class="small muted">${LST_LAYERS[ui.lst].label}, ${lstDate(ui.lst)}. Real satellite land-surface temperature, about 1 km per pixel: regional context, not drone thermal detail. Gaps are cloud or no data. Imagery: NASA GIBS, NASA EOSDIS; data: NASA LP DAAC / LANCE.</span>${LST_LAYERS[ui.lst].legend ? html`<img class="lst-legend" src="${LST_LAYERS[ui.lst].legend}" alt="Colour scale for MODIS land-surface temperature">` : html`<span class="small muted">Colours: cooler blue to hotter red.</span>`}` : ''}</div>
    <div class="card"><div id="bigMap" style="height:calc(100vh - 200px);min-height:420px;border-radius:10px 10px 0 0"></div>
    <div class="map-legend">${raw([['oil', 'Oil sheen (needs sampling)', 'lg-oil'], ['litter', 'Litter', 'lg-obs'], ['net', 'Fishing net', 'lg-obs'], ['drum', 'Drum or container', 'lg-obs'], ['case', 'Case: red high, amber medium, green low', 'lg-case'], ['truck', 'Crew base', 'lg-crew']].map(([k, t, c]) => `<span><b class="lg-ic ${c}"><svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${PIN_ICONS[k]}</svg></b>${t}</span>`).join(''))}<span><i class="lg-hab wet"></i>Mangrove wetland</span><span><i class="lg-hab res"></i>Protected area (drone permit)</span>
    <span class="muted">Basemap: OpenStreetMap contributors, live tiles. Coastline checked against OSM (retrieved Dec 2026). Pins: scenario positions.</span></div></div>`;
}

// ----- observations / review -----

// Where an observation came from: a member of the public, a crew, a drone or the satellite pipeline.
const ORIGINS = [['all', 'All sources'], ['public', 'Public reports'], ['crew', 'Crews'], ['drone', 'Drones'], ['satellite', 'Satellite']];
// A public report with a photo is scanned by our two models as soon as a reviewer opens it, once per
// report and session, so a member of the public's photo is processed without anyone pressing a button.
const autoScanned = new Set();
function autoScan(s, view, id) {
  if (view !== 'observations' || !id || autoScanned.has(id)) return;
  const o = byId(s.observations, id);
  if (!o || originOf(s, o) !== 'public') return;
  if (s.detections.some((d) => d.observationId === id && d.modelId === 'dhafra-litter-net')) return;
  if (!document.querySelector(`[data-action="detect"][data-id="${id}"]`)) return;
  autoScanned.add(id);
  // The page can re-render in the meantime, so find the button again when it is time to press it.
  setTimeout(() => {
    const btn = document.querySelector(`[data-action="detect"][data-id="${id}"]`);
    if (btn && !btn.disabled && route().id === id) btn.click(); else autoScanned.delete(id);
  }, 400);
}

function originOf(s, o) {
  const m = modalityOf(s, o);
  if (m === 'satellite_multispectral') return 'satellite';
  if (m.startsWith('drone')) return 'drone';
  if (o.sourceId === 'src_demo_report' || byId(s.users, o.reportedById)?.role === 'PUBLIC_REPORTER') return 'public';
  return 'crew';
}

function obsList(s, src = ui.obsSource) {
  const f = ui.obsFilter;
  return s.observations
    .filter((o) => src === 'all' || originOf(s, o) === src)
    .filter((o) => {
      const inCase = !!caseOfObservation(s, o.id);
      if (f === 'needs_review') return !inCase && o.status !== 'REJECTED';
      if (f === 'done') return inCase || o.status === 'REJECTED';
      return true;
    })
    .sort((a, b) => Date.parse(b.ingestedAt) - Date.parse(a.ingestedAt));
}

/** Review progress across every capture: captures waiting, regions to check, kept, rejected. */
function detStats(s) {
  const waiting = s.observations.filter((o) => !caseOfObservation(s, o.id) && o.status !== 'REJECTED').length;
  const n = (f) => s.detections.filter(f).length;
  const pend = n((d) => d.reviewStatus === 'unreviewed');
  const kept = n((d) => ['accepted', 'relabelled'].includes(d.reviewStatus));
  const unc = n((d) => d.reviewStatus === 'uncertain');
  const rej = n((d) => d.reviewStatus === 'rejected');
  const all = pend + kept + unc + rej || 1;
  const pc = (v) => `${(v / all * 100).toFixed(1)}%`;
  const done = Math.round((all - pend) / all * 100);
  return html`<section class="dstrip card" aria-label="Review progress">
    <span><b>${waiting}</b> captures waiting</span><span><b>${pend}</b> regions to check</span><span><b>${kept}</b> kept</span>${unc ? html`<span><b>${unc}</b> uncertain</span>` : ''}${rej ? html`<span><b>${rej}</b> rejected</span>` : ''}
    <div class="ds-bar" title="Regions reviewed: ${done}%. Green kept, amber uncertain, red rejected, grey still to check."><div class="ds-track"><i class="k" style="width:${pc(kept)}"></i><i class="u" style="width:${pc(unc)}"></i><i class="r" style="width:${pc(rej)}"></i></div><b>${done}% reviewed</b></div>
  </section>`;
}

function viewObservations(s, id) {
  const list = obsList(s);
  const obs = byId(s.observations, id) ?? list[0] ?? null;
  if (obs && obs.id !== id) history.replaceState(null, '', `#/observations/${obs.id}`);
  const user = currentUser(s);
  const queue = html`<div class="card queue"><div class="filters">
      <div class="seg" role="group" aria-label="Filter observations">
        ${[['needs_review', 'To review'], ['done', 'Done'], ['all', 'All']].map(([k, l]) => html`<button type="button" data-obsfilter="${k}" aria-pressed="${ui.obsFilter === k}">${l}</button>`)}
      </div><button class="btn sm" data-action="new-observation" style="margin-left:auto">+ Log</button></div>
    <div class="filters obs-src"><div class="seg" role="group" aria-label="Filter by source">
      ${ORIGINS.map(([k, l]) => html`<button type="button" data-obssource="${k}" aria-pressed="${ui.obsSource === k}">${l}${k === 'all' ? '' : html` <span class="muted">${obsList(s, k).length}</span>`}</button>`)}
    </div></div>
    ${list.length ? list.map((o) => {
      const k = caseOfObservation(s, o.id);
      const a = byId(s.assets, o.evidenceAssetId);
      const pend = s.detections.filter((d) => d.observationId === o.id && d.reviewStatus === 'unreviewed').length;
      return html`<a class="queue-item ${k ? 'is-case' : o.status === 'REJECTED' ? 'is-rej' : 'is-new'}" href="#/observations/${o.id}" aria-current="${o.id === obs?.id}">
        <span class="qi-w">${(a?.src ?? a?.dataUrl) ? html`<img class="qi" src="${a.src ?? a.dataUrl}" alt="">` : html`<span class="qi"></span>`}${pend ? html`<em class="qn" title="${pend} region${pend === 1 ? '' : 's'} to check">${pend}</em>` : ''}</span>
        <span><div class="t">${o.title}</div>
        <div class="m">${originOf(s, o) === 'public' ? html`<span class="chip tone-info">Public report</span>` : ''}${k ? statusChip('IN_CASE', k.ref) : o.status === 'NEW' ? '' : statusChip(o.status)}<span>${fmtAgo(o.ingestedAt)}</span></div></span></a>`;
    }) : html`<div class="empty"><strong>Queue is clear.</strong>No observations match this filter.</div>`}</div>`;

  if (!obs) return html`${pageHead({ title: 'Detections' })}<div class="review">${queue}<div class="card"><div class="empty"><strong>Nothing selected</strong></div></div></div>`;

  const kase = caseOfObservation(s, obs.id);
  const dets = detectionsOf(s, obs.id);
  const zone = byId(s.zones, obs.zoneId);
  const source = byId(s.sources, obs.sourceId);
  const locked = !!kase || obs.status === 'REJECTED';
  const unreviewed = dets.filter((d) => d.reviewStatus === 'unreviewed').length;
  const sheenObs = obs.observationType === 'surface_sheen';
  const accepted = dets.filter((d) => (sheenObs ? ['accepted', 'relabelled', 'uncertain'] : ['accepted', 'relabelled']).includes(d.reviewStatus)).length;

  let caseReason = null;
  if (kase) caseReason = `Already part of ${kase.ref}.`;
  else if (obs.status === 'REJECTED') caseReason = 'This observation was rejected.';
  else if (!dets.length) caseReason = obs.evidenceAssetId ? 'Draw at least one annotation first.' : 'Confirm the report first.';
  else if (unreviewed) caseReason = `Review ${unreviewed} remaining annotation${unreviewed === 1 ? '' : 's'} first.`;
  else if (!accepted) caseReason = sheenObs ? 'No region was kept as a candidate. Reject the observation instead.' : 'No annotation was accepted. Reject the observation instead.';

  const controls = html`<span style="margin-left:auto" class="seg" role="group" aria-label="Evidence view">
      <button type="button" data-view="original" aria-pressed="${ui.view === 'original'}">Original</button>
      <button type="button" data-view="overlay" aria-pressed="${ui.view === 'overlay'}">Overlay</button>
      <button type="button" data-view="side" aria-pressed="${ui.view === 'side'}">Side by side</button></span>
    ${!locked && can(user, 'REVIEW_DETECTION', s.roles).ok ? html`<button type="button" class="btn sm" data-action="detect" data-id="${obs.id}" style="height:26px" title="Runs Smart Vision on this device: our litter detector plus the scene layer. Each find waits for your check.">Run Smart Vision</button><button type="button" class="btn sm" data-action="toggle-draw" style="height:26px">${ui.drawing ? 'Cancel drawing' : 'Draw annotation'}</button>` : ''}`;

  const annotations = dets.length ? dets.map((d) => {
    const canReview = can(user, 'REVIEW_DETECTION', s.roles);
    const cur = (st) => raw(d.reviewStatus === st ? 'disabled aria-pressed="true" title="Current decision"' : '');
    const kindLabel = d.kind === 'human_annotation' || d.kind === 'report_confirmation' ? 'human_annotation' : d.kind === 'illustrative_overlay' ? 'illustrative_overlay' : 'model_output';
    return html`<div class="ann ${d.id === ui.focusDet ? 'is-focus' : ''}" data-det-row="${d.id}">
      <div class="ann-h"><b>${humanise(d.label)}</b>${statusChip(d.reviewStatus === 'unreviewed' ? 'unreviewed' : d.reviewStatus === 'rejected' ? 'rejected' : 'accepted-review', humanise(d.reviewStatus))}${modeChip(kindLabel)}</div>
      <div class="small muted" style="margin-top:4px">${d.score === null ? 'Score: none (not a model output)' : d.kind === 'illustrative_overlay' ? `AI confidence ${d.score} (scenario) · ${d.autoConfirmed ? 'confirmed by AI' : 'below 0.8, so a person checks it'}` : `${d.autoConfirmed ? 'Confidence' : d.modelId === 'smart-vision-lite' ? 'Anomaly score' : 'Model score'} ${d.score} · ${d.modelId} ${d.modelVersion}${d.autoConfirmed ? ' · confirmed by AI' : ' · not calibrated for this coast, so a person checks it'}`}${d.previousLabel ? ` · was "${humanise(d.previousLabel)}"` : ''}${d.reviewReason ? ` · "${d.reviewReason}"` : ''}${d.reviewerId ? ` · ${byId(s.users, d.reviewerId)?.name}` : ''}</div>
      ${obs.observationType === 'surface_sheen' ? html`<div class="why">An image alone cannot confirm oil. Keep it as a candidate (accept or uncertain) to send a sampling team, or mark it a lookalike.</div>` : ''}
      ${!locked ? (canReview.ok ? (obs.observationType === 'surface_sheen' ? html`<div class="btn-row">
          <button class="btn sm primary" data-review="accept" data-id="${d.id}" ${cur('accepted')}>Candidate sheen</button>
          <button class="btn sm" data-review="uncertain" data-id="${d.id}" ${cur('uncertain')}>Uncertain</button>
          <button class="btn sm" data-review="lookalike" data-id="${d.id}" ${cur('lookalike')}>Lookalike</button>
          <button class="btn sm danger" data-review="reject" data-id="${d.id}" ${cur('rejected')}>Reject</button></div>` : html`<div class="btn-row">
          <button class="btn sm primary" data-review="accept" data-id="${d.id}" ${cur('accepted')}>Accept</button>
          <button class="btn sm" data-review="relabel" data-id="${d.id}">Relabel</button>
          <button class="btn sm danger" data-review="reject" data-id="${d.id}" ${cur('rejected')}>Reject</button></div>`)
        : html`<div class="why">${canReview.reason} ${canReview.suggestion}</div>`) : ''}
    </div>`;
  }) : !obs.evidenceAssetId ? html`<div class="empty"><strong>Report with no photo.</strong>${locked ? '' : html`There is nothing to draw on. If the report is credible, confirm it; its size comes from the reporter's own estimate.
      ${can(user, 'REVIEW_DETECTION', s.roles).ok ? html`<div class="btn-row" style="margin-top:8px"><button type="button" class="btn sm primary" data-action="confirm-report" data-id="${obs.id}">Confirm report</button></div>` : ''}`}</div>`
    : html`<div class="empty"><strong>No annotations yet.</strong>${locked ? '' : 'Use “Draw annotation” and drag a box around the litter.'}</div>`;

  return html`
    ${pageHead({ title: 'Detections', sub: 'Regions the on-board AI is unsure of wait here for a person to accept, relabel or reject.', about: html`<p>The on-board AI confirms what it is sure of (0.8 confidence or more) by itself. Regions it is unsure of, and public reports, wait here for a person to accept, relabel or reject. Anyone can raise or correct a detection.</p>` })}
    ${detStats(s)}
    <div class="review">
      ${queue}
      <div class="stack">
        <div class="card"><div class="card-h"><h2>${obs.title}</h2></div>
          <div class="card-b" style="padding:10px">${evidenceViewer(s, obs, { overlay: ui.view !== 'original', side: ui.view === 'side', focusId: ui.focusDet, drawing: ui.drawing && !locked, controls })}
          ${ui.drawing && !locked ? html`<div class="note" style="margin-top:8px">Drawing mode: drag a box over the litter in the image. Press Esc to cancel.</div>` : ''}</div></div>
        <div class="card"><div class="card-h"><h3>Where it is</h3></div><div class="card-b">${raw(locationPanel({ icon: markerLook(s, obs).icon, coord: obs.location.coordinates, uncertaintyM: obs.location.uncertaintyM, precision: obs.location.precision, zoneName: zone?.name, note: byId(s.assets, obs.evidenceAssetId)?.kind === 'satellite_image' ? 'Centre of the changed area found in Sentinel-2 images; the circle covers its extent. Search it on site.' : byId(s.assets, obs.evidenceAssetId)?.capture === 'drone' ? 'Drone frame logged against this zone. The simulator has no GPS fix, so the circle covers the whole zone.' : byId(s.assets, obs.evidenceAssetId)?.kind === 'upload' ? 'Photo taken by the reporter near this point. Search the circle on site.' : obs.evidenceAssetId ? 'Marked regions are inside the drone frame taken at this point. Search the circle on site.' : 'Reported near this point, with no photo. Search the circle on site.' }))}</div></div>
        ${sheenObs ? driftCard(obs) : ''}
        <div class="card"><div class="card-h"><h3>Provenance</h3></div><div class="card-b"><dl class="kv">
          <dt>Source</dt><dd>${source?.name} ${modeChip(obs.sourceMode)}</dd>
          <dt>Reported by</dt><dd>${obs.reportedBy}${obs.category ? html` <span class="muted small">· ${REPORT_CATEGORIES[obs.category]?.label ?? obs.category}</span>` : ''}${obs.consent ? html` <span class="chip plain" title="${obs.consent.text}">Consent given</span>` : ''}</dd>
          ${(() => { const ea = byId(s.assets, obs.evidenceAssetId); return ea?.sha256 ? html`<dt>Photo</dt><dd class="small">${ea.takenAt ? html`Taken ${fmtTime(ea.takenAt)} (from the photo) · ` : ''}${Math.round((ea.originalBytes ?? 0) / 1024)} KB original · <span class="mono" title="SHA-256 of the original file">${ea.sha256.slice(0, 12)}…</span></dd>` : ''; })()}
          <dt>Event time</dt><dd>${fmtTime(obs.eventTime)} <span class="muted small">(ingested ${fmtTime(obs.ingestedAt)})</span></dd>
          <dt>Zone</dt><dd>${zone?.name}</dd>
          <dt>Location</dt><dd class="mono">${obs.location.coordinates[1].toFixed(4)}, ${obs.location.coordinates[0].toFixed(4)} <span class="muted">± ${obs.location.uncertaintyM} m · ${humanise(obs.location.precision)}</span></dd>
          <dt>Quality flags</dt><dd>${obs.qualityFlags.map((q) => html`<span class="chip plain" style="background:var(--sand-200);margin:0 4px 4px 0">${humanise(q)}</span>`)}</dd>
          ${obs.notes ? html`<dt>Notes</dt><dd>${obs.notes}</dd>` : ''}
          ${obs.rejectReason ? html`<dt>Rejected because</dt><dd>${obs.rejectReason}</dd>` : ''}
        </dl><div class="why">${source?.note}</div></div></div>
      </div>
      <div class="stack side">
        <div class="card assist"><div class="card-h"><h3>Dhafra Intelligence</h3></div><div class="card-b">${insightsFor(s, obs).map((n) => html`<div class="ins ${n.tone}"><b>${n.title}</b><span>${n.why}</span>${n.action ? (n.action.act === 'go' ? html`<a class="btn sm" href="${n.action.href}">${n.action.label}</a>` : n.action.act === 'link' ? html`<button class="btn sm" data-action="link-dup" data-id="${obs.id}" data-case="${n.action.caseId}">${n.action.label}</button>` : html`<button class="btn sm" data-action="${n.action.act}" data-id="${obs.id}">${n.action.label}</button>`) : ''}</div>`)}</div></div>
        <div class="card"><div class="card-h"><h3>Annotations</h3><span class="meta">${accepted} accepted · ${unreviewed} to review</span></div><div class="card-b tight">${annotations}</div></div>
        <div class="card"><div class="card-h"><h3>Decision</h3></div><div class="card-b" style="display:grid;gap:10px">
          ${kase ? html`<div class="note">Part of <a href="#/cases/${kase.id}">${kase.ref}</a> (${CASE_STATUS_LABEL[kase.status]}).</div>` : ''}
          ${actionButton(s, user, 'CREATE_CASE', { label: sheenObs ? 'Create water sampling case' : 'Create case from accepted evidence', action: 'create-case', cls: 'primary', extra: `data-id="${obs.id}"`, stateReason: caseReason })}
          ${!locked ? actionButton(s, user, 'REJECT_OBSERVATION', { label: 'Reject observation', action: 'reject-obs', cls: 'danger', extra: `data-id="${obs.id}"` }) : ''}
        </div></div>
      </div>
    </div>`;
}

// ----- cases -----

function caseRows(s) {
  const f = ui.caseFilter;
  const rows = s.cases.filter((k) => (f === 'open' ? OPEN.includes(k.status) : f === 'verify' ? k.status === 'AWAITING_VERIFICATION' : f === 'closed' ? k.status === 'CLOSED' : true))
    .filter((k) => (!ui.caseZone || k.zoneId === ui.caseZone) && (!ui.caseBand || (k.priority?.override?.band ?? k.priority?.band) === ui.caseBand) && (!ui.caseCrew || k.crewId === ui.caseCrew));
  const { key, dir } = ui.caseSort;
  const val = (k) => (key === 'priority' ? k.priority.score : key === 'created' ? Date.parse(k.createdAt) : key === 'ref' ? k.ref : CASE_STATUS_LABEL[k.status]);
  return rows.sort((a, b) => (val(a) > val(b) ? 1 : val(a) < val(b) ? -1 : 0) * dir);
}

/** One case as a photo card: status, priority score, progress, due date, crew. */
function caseCard(s, k) {
  const o = byId(s.observations, k.observationIds[0]);
  const a = o && byId(s.assets, o.evidenceAssetId);
  const crew = byId(s.crews, k.crewId);
  const task = taskOfCase(s, k.id);
  const band = k.priority.override?.band ?? k.priority.band;
  const at = STEPS.findIndex(([st]) => st === k.status);
  const C = 2 * Math.PI * 17;
  return html`<a class="kcard b-${band}" href="#/cases/${k.id}">
    <div class="kc-img">${(a?.src ?? a?.dataUrl) ? html`<img src="${a.src ?? a.dataUrl}" alt="" loading="lazy">` : ''}<span class="kc-st">${statusChip(k.status, CASE_STATUS_LABEL[k.status])}</span>
      <span class="kc-score" title="Priority ${k.priority.score} of 100">${raw(`<svg viewBox="0 0 44 44"><circle cx="22" cy="22" r="17" class="t"/><circle cx="22" cy="22" r="17" class="v" stroke-dasharray="${(C * k.priority.score / 100).toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 22 22)"/></svg>`)}<b>${k.priority.score}</b></span></div>
    <div class="kc-body">
      <div class="kc-t"><b>${k.ref}</b>${bandChip(k.priority)}</div>
      <div class="kc-z">${byId(s.zones, k.zoneId).name}</div>
      <div class="kc-prog" title="${CASE_STATUS_LABEL[k.status]}">${STEPS.map((_, i) => html`<i class="${i < at || k.status === 'CLOSED' ? 'on' : i === at ? 'now' : ''}"></i>`)}</div>
      <div class="kc-foot"><span class="kc-crew">${crew ? html`<span class="av">${crew.name.slice(0, 1)}</span>${crew.name}${task && TASK_STATUS_LABEL[task.status] !== CASE_STATUS_LABEL[k.status] ? html` <em>· ${TASK_STATUS_LABEL[task.status]}</em>` : ''}` : html`<span class="muted">No crew yet</span>`}</span>${dueChip(k) || ''}</div>
      <div class="kc-ev"><span>${k.observationIds.length} capture${k.observationIds.length === 1 ? '' : 's'}</span><span>${task?.afterAssetIds.length ?? 0} after photo${(task?.afterAssetIds.length ?? 0) === 1 ? '' : 's'}</span><span>${fmtAgo(k.createdAt)}</span></div>
    </div></a>`;
}

function viewCases(s, id) {
  if (id) return viewCase(s, id);
  const rows = caseRows(s);
  const th = (key, label) => html`<th aria-sort="${ui.caseSort.key === key ? (ui.caseSort.dir > 0 ? 'ascending' : 'descending') : 'none'}"><button type="button" data-sort="${key}">${label}${ui.caseSort.key === key ? (ui.caseSort.dir > 0 ? ' ↑' : ' ↓') : ''}</button></th>`;
  return html`${pageHead({ title: 'Cases', sub: 'Each case links back to reviewed evidence and forward to a verified outcome.', actions: html`<button class="btn sm" data-action="export-csv">Export CSV</button>` })}
    <div class="card"><div class="filters"><div class="seg" role="group" aria-label="Filter cases">
      ${[['open', 'Open'], ['verify', 'Awaiting verification'], ['closed', 'Closed'], ['all', 'All']].map(([k, l]) => html`<button type="button" data-casefilter="${k}" aria-pressed="${ui.caseFilter === k}">${l}</button>`)}
      </div>
      <select class="fsel" data-casefield="caseZone" aria-label="Zone"><option value="">All zones</option>${s.zones.map((z) => html`<option value="${z.id}" ${raw(ui.caseZone === z.id ? 'selected' : '')}>${z.name}</option>`)}</select>
      <select class="fsel" data-casefield="caseBand" aria-label="Priority"><option value="">All priorities</option>${['HIGH', 'MEDIUM', 'LOW'].map((b) => html`<option value="${b}" ${raw(ui.caseBand === b ? 'selected' : '')}>${b[0] + b.slice(1).toLowerCase()}</option>`)}</select>
      <select class="fsel" data-casefield="caseCrew" aria-label="Crew"><option value="">All crews</option>${s.crews.map((c) => html`<option value="${c.id}" ${raw(ui.caseCrew === c.id ? 'selected' : '')}>${c.name}</option>`)}</select>
      <span class="muted small" style="margin-left:auto">${rows.length} case${rows.length === 1 ? '' : 's'}</span>
      <div class="seg-tabs" role="group" aria-label="View">${[['cards', 'Cards'], ['table', 'Table']].map(([k, l]) => html`<button type="button" data-caseview="${k}" aria-selected="${(ui.caseView ?? 'cards') === k}">${l}</button>`)}</div></div>
    ${rows.length && (ui.caseView ?? 'cards') === 'cards' ? html`<div class="kcards">${rows.map((k) => caseCard(s, k))}</div>` : rows.length ? html`<table class="grid"><thead><tr>${th('ref', 'Case')}<th>Zone</th>${th('status', 'Status')}${th('priority', 'Priority')}<th>Due</th><th>Crew</th><th>Evidence</th>${th('created', 'Created')}</tr></thead><tbody>
      ${rows.map((k) => {
        const crew = byId(s.crews, k.crewId);
        const task = taskOfCase(s, k.id);
        return html`<tr class="row" data-href="#/cases/${k.id}" tabindex="0"><td><b>${k.ref}</b></td><td>${byId(s.zones, k.zoneId).name}</td>
          <td>${statusChip(k.status, CASE_STATUS_LABEL[k.status])}</td><td>${bandChip(k.priority)} <span class="num muted small">${k.priority.score}</span></td>
          <td>${dueChip(k) || html`<span class="muted small">After priority</span>`}</td>
          <td>${crew ? crew.name : html`<span class="muted">Unassigned</span>`}${task ? html` <span class="muted small">· ${TASK_STATUS_LABEL[task.status]}</span>` : ''}</td>
          <td class="small">${k.observationIds.length} obs · ${task?.afterAssetIds.length ?? 0} after</td><td class="small muted">${fmtTime(k.createdAt)}</td></tr>`;
      })}</tbody></table>` : html`<div class="empty"><strong>No cases here.</strong>Create one from the review queue.</div>`}</div>`;
}

const STEPS = [
  ['CONFIRMED', 'Confirmed', 'Evidence reviewed'],
  ['PRIORITISED', 'Prioritised', 'Priority confirmed'],
  ['ASSIGNED', 'Assigned', 'Crew assigned'],
  ['IN_PROGRESS', 'In progress', 'Field work'],
  ['AWAITING_VERIFICATION', 'Verification', 'Check after evidence'],
  ['CLOSED', 'Closed', 'Outcome recorded'],
];

// Shows that several observations of the same thing became one incident and one case, and why they were joined.
function mergePanel(s, k) {
  const inc = fuse(s).find((i) => i.caseId === k.id || i.observationIds.some((oid) => k.observationIds.includes(oid)));
  const ids = inc ? inc.observationIds : k.observationIds;
  if (ids.length < 2) return '';
  const obs = ids.map((oid) => byId(s.observations, oid)).filter(Boolean);
  const item = (o) => {
    const a = byId(s.assets, o.evidenceAssetId);
    const M = MODALITIES[modalityOf(s, o)];
    return html`<li><a href="#/observations/${o.id}">${(a?.src ?? a?.dataUrl) ? html`<img src="${a.src ?? a.dataUrl}" alt="" loading="lazy">` : html`<span class="mg-noimg"></span>`}
      <b>${M?.label ?? humanise(o.source ?? 'report')}</b><small>${o.id} · ${fmtTime(o.eventTime)}</small></a></li>`;
  };
  return html`<div class="merge-panel">
    <div class="mg-h"><span class="mg-n">${obs.length} → 1</span><div><b>${obs.length} observations merged into one incident</b>
      <span class="small muted">One case and one response instead of ${obs.length} separate trips.${inc?.evidence.repeats ? ` ${inc.evidence.repeats} repeat upload${inc.evidence.repeats > 1 ? 's' : ''} counted once.` : ''}</span></div></div>
    <ul class="mg-list">${obs.map(item)}</ul>
    ${inc?.links.length ? html`<div class="small"><b>Joined because:</b> ${inc.links.map((l) => l.why).join(' ')}</div>` : ''}
  </div>`;
}

function viewCase(s, id) {
  const k = byId(s.cases, id);
  if (!k) return html`<div class="card"><div class="empty"><strong>Case not found.</strong><a href="#/cases">Back to cases</a></div></div>`;
  const user = currentUser(s);
  const zone = byId(s.zones, k.zoneId);
  const task = taskOfCase(s, k.id);
  const crew = byId(s.crews, k.crewId);
  const primaryObs = byId(s.observations, k.observationIds[0]);
  const idx = STEPS.findIndex(([st]) => st === k.status);
  const p = k.priority;

  const stepper = html`<div class="stepper" aria-label="Case progress">${STEPS.map(([st, l, sub], i) => html`<div class="step ${k.status === 'ON_HOLD' ? '' : i < idx ? 'done' : i === idx ? 'now' : ''}"><b>${i < idx ? '✓ ' : ''}${l}</b>${sub}</div>`)}</div>`;

  const afterAssets = (task?.afterAssetIds ?? []).map((aid) => byId(s.assets, aid));
  const recheck = (k.recheckAssetIds ?? []).map((aid) => byId(s.assets, aid)).filter(Boolean)[0];
  const phone = afterAssets.find((a) => a?.assetClass === 'CREW_PHONE_SCENARIO') ?? afterAssets[0];
  const shot = (a, who, how) => html`<div class="evidence"><div class="media ${a.kind === 'synthetic_scene' ? 'scene' : ''}" style="${mediaBoxStyle(a)}">${assetMedia(a)}</div>
      <div class="evidence-bar"><span class="disclose">${who}</span><span>${fmtTime(a.capturedAt)}</span></div></div><div class="chain-how">${how}</div>`;
  const pending = (title, sub) => html`<div class="chain-empty"><strong>${title}</strong><span>${sub}</span></div>`;
  const firstAsset = byId(s.assets, primaryObs.evidenceAssetId);
  const recheckAngle = firstAsset?.recheckView ? firstAsset.recheckView.replace(/ \(.*\)$/, '') : 'same angle as step 1';
  // Offer a re-check only where the demo has a drone after-image for this spot (the store refuses otherwise).
  const canRecheck = k.status === 'AWAITING_VERIFICATION' && !recheck && Boolean(firstAsset?.afterSrc) && can(user, 'REQUEST_DRONE_RECHECK', s.roles).ok;
  const evidence = html`<div class="card"><div class="card-h"><h3>Evidence chain</h3></div><div class="card-b">
    <ol class="chain">
      <li class="chain-step done"><div class="chain-h"><b>1</b>${raw(firstStepLabel(s, primaryObs))}</div>
        <figure>${evidenceViewer(s, primaryObs, { overlay: true, onlyAccepted: true })}</figure>
        <div class="chain-how"><a href="#/observations/${primaryObs.id}">${primaryObs.id}</a> · reviewed regions shown</div></li>
      <li class="chain-step ${phone ? 'done' : ''}"><div class="chain-h"><b>2</b><span>Crew photo after clean-up</span><em>Phone · ground level</em></div>
        ${phone ? html`${shot(phone, phone.kind === 'upload' ? 'Field photo' : ASSET_CLASS_LABEL[phone.assetClass] ?? 'After photo', `${byId(s.users, phone.uploadedBy)?.name ?? 'Crew'} · ${crew?.name ?? ''}${task?.quantity ? ` · ${task.quantity.bags} bags` : ''}`)}${placeLine(phone) ? html`<div class="place-line ${placeLine(phone).tone}">${placeLine(phone).text}</div>` : ''}`
          : pending('Waiting for the crew', 'The crew lead adds a phone photo from the field app.')}</li>
      <li class="chain-step ${recheck ? 'done' : ''}"><div class="chain-h"><b>3</b><span>Drone re-check</span><em>${recheck?.feed ?? 'Aerial'} · ${recheckAngle}</em></div>
        ${recheck ? shot(recheck, 'Drone re-check', firstAsset?.recheckView ? 'Compare with step 1: same site from a second angle, so the clean-up is not judged from one view' : 'Compare with step 1: same frame, cleaned shoreline')
          : canRecheck ? html`<div class="chain-empty"><strong>Confirm from above</strong><span>Send the drone back over the same spot before closing.</span><button class="btn sm primary" data-action="recheck" data-id="${k.id}">Request drone re-check</button></div>`
          : k.status === 'AWAITING_VERIFICATION' && !firstAsset?.afterSrc ? pending('No drone re-check for this spot', 'Verify from the crew photo, or return the task to the field.') : pending('After the crew photo', 'A reviewer sends the drone back over the site.')}</li>
    </ol>
    ${mergePanel(s, k)}
  </div></div>`;

  const LAB = { lab_confirmed_oil: 'Oil confirmed by the lab', lab_not_oil: 'Not oil (lookalike confirmed)', lab_inconclusive: 'Inconclusive' };
  const samplingChain = k.kind === 'sampling' ? html`<div class="card"><div class="card-h"><h3>Evidence chain</h3></div><div class="card-b">
    <div class="note">Marine Watch: an image can only flag a candidate sheen. This case sends a sampling team; it does not send a clean-up crew.</div>
    <ol class="chain">
      <li class="chain-step done"><div class="chain-h"><b>1</b><span>Candidate sheen</span><em>${byId(s.assets, primaryObs.evidenceAssetId)?.feed ?? 'Aerial'} · from above</em></div>
        <figure>${evidenceViewer(s, primaryObs, { overlay: true, onlyAccepted: false })}</figure>
        <div class="chain-how"><a href="#/observations/${primaryObs.id}">${primaryObs.id}</a> · ${detectionsOf(s, primaryObs.id).map((d) => humanise(d.reviewStatus)).join(', ')}</div></li>
      <li class="chain-step ${task?.samples ? 'done' : ''}"><div class="chain-h"><b>2</b><span>Water samples</span><em>${crew?.name ?? 'Sampling team'} · on the water</em></div>
        ${task?.samples ? html`<div class="sample-card"><div class="sample-n">${task.samples.bottles}<span>bottle${task.samples.bottles === 1 ? '' : 's'}</span></div>
          <div class="sample-meta"><b class="mono">${task.samples.ids.join(', ')}</b><span>${task.samples.lab}</span><span>${fmtTime(task.samples.takenAt)} · ${byId(s.users, task.samples.takenBy)?.name ?? ''}</span>${task.samples.notes ? html`<span class="muted">${task.samples.notes}</span>` : ''}</div></div>`
          : html`<div class="chain-empty"><strong>${task ? 'Waiting for the sampling team' : 'Assign the Marine Sampling Team'}</strong><span>The team records bottle labels from the field app.</span></div>`}</li>
      <li class="chain-step ${k.verification ? 'done' : ''}"><div class="chain-h"><b>3</b><span>Lab result</span><em>Accredited lab</em></div>
        ${k.verification ? html`<div class="lab-result ${k.outcome}"><strong>${LAB[k.outcome] ?? humanise(k.outcome)}</strong><span>${k.verification.note || ''}</span></div>`
          : html`<div class="chain-empty"><strong>Result pending</strong><span>${task?.samples ? 'Record the lab result to close the case.' : 'Comes after the samples reach the lab.'}</span></div>`}</li>
    </ol></div></div>${driftCard(primaryObs)}` : null;

  const priority = html`<div class="card"><div class="card-h"><h3>Priority</h3><span class="meta">${p.method} · computed ${fmtTime(p.computedAt)}</span></div><div class="card-b">
    <div class="score"><span class="n">${p.score}</span><span class="muted">/ 100</span>${bandChip(p)}</div>
    <div class="small" style="margin:4px 0 10px">${p.explanation}${p.override ? html` <b>Overridden to ${p.override.band.toLowerCase()}</b> by ${byId(s.users, p.override.by)?.name}: “${p.override.reason}”.` : ''}</div>
    ${p.factors.map((f) => html`<div class="factor"><div class="lbl">${f.label}<div class="sub">${f.key === 'accessWindow' && accessWindowAt(s, k.zoneId) ? html`<b>Now:</b> ${accessWindowText(accessWindowAt(s, k.zoneId))}.<br>When scored (${fmtTime(p.computedAt)}): ${f.input.replace(/^Closes in/, 'closes in')}` : f.input}</div></div>
      <div><div class="bar" role="img" aria-label="${f.label} ${Math.round(f.value * 100)} percent of weight ${f.weight}"><i style="width:${f.value * 100}%"></i></div><div class="sub small muted" style="margin-top:3px">${modeChip(f.mode)} ${f.note}</div></div>
      <div class="c">${f.contribution}<span class="muted small">/${f.weight}</span></div></div>`)}
    <div class="why">A weighted index to order work. It is not a calibrated probability of harm.</div>
  </div></div>`;

  const blockCard = task?.blocker ? html`<div class="card blk-card"><div class="card-h"><h3>Crew needs a decision</h3><span class="meta">${fmtTime(task.blocker.at)}</span></div><div class="card-b"><p><b>${BLOCKER_KINDS[task.blocker.kind]}</b>: ${task.blocker.note}</p><p class="small muted">From ${byId(s.users, task.blocker.by)?.name ?? 'the crew'}, ${byId(s.crews, task.crewId)?.name ?? ''}.</p>${can(user, 'ASSIGN_CREW', s.roles).ok ? html`<button class="btn sm primary" data-action="answer-blocker" data-id="${task.id}">Answer the crew</button>` : ''}</div></div>` : '';
  const taskCard = task ? html`<div class="card"><div class="card-h"><h3>Field task</h3></div><div class="card-b"><dl class="kv">
      <dt>Crew</dt><dd>${crew?.name}${crew?.members?.length ? html`<div class="small muted">${crew.members.map((m) => `${m.name} (${m.role.toLowerCase()})`).join(', ')}</div>` : ''}</dd>
      <dt>Status</dt><dd>${statusChip(task.status, TASK_STATUS_LABEL[task.status])}</dd>
      <dt>Assigned</dt><dd>${fmtTime(task.assignedAt)}</dd>
      ${task.kind === 'sampling' ? html`<dt>Samples</dt><dd>${task.samples ? `${task.samples.bottles} bottles (${task.samples.ids.join(', ')})` : html`<span class="muted">Not recorded</span>`}</dd>` : html`<dt>Quantity</dt><dd>${task.quantity ? html`${task.quantity.bags} bags${task.quantity.weightKg !== null ? `, ${task.quantity.weightKg} kg` : ''} (${task.quantity.method === 'estimated' ? 'estimate, not measured' : task.quantity.method}) ${modeChip(task.quantity.mode)}` : html`<span class="muted">Not recorded</span>`}</dd>`}
      ${task.completionException ? html`<dt>Exception</dt><dd>${task.completionException}</dd>` : ''}
      ${k.approval ? html`<dt>Approved</dt><dd>${byId(s.users, k.approval.by)?.name} chose ${byId(s.crews, k.approval.chosen)?.name} · ${fmtTime(k.approval.at)}<div class="small muted">Also considered: ${k.approval.considered.map((c) => `${byId(s.crews, c.crewId)?.name} (${c.why})`).join('; ') || 'none'}</div></dd>` : ''}
      ${task.arrivedPlace ? html`<dt>Arrived</dt><dd>${task.arrivedPlace.inside ? 'Inside the site area' : `Outside the site area, ${task.arrivedPlace.distanceM} m away`}${task.arrivedPlace.reason ? html`<div class="small muted">Reason: ${task.arrivedPlace.reason}</div>` : ''}</dd>` : ''}
      ${(task.notes ?? []).length ? html`<dt>Field notes</dt><dd>${task.notes.map((n) => html`<div class="small"><b>${byId(s.users, n.by)?.name ?? 'Crew'}</b> <span class="muted">${fmtTime(n.at)}</span><br>${n.text}</div>`)}</dd>` : ''}
      ${task.returnedReason ? html`<dt>Returned</dt><dd>${task.returnedReason}</dd>` : ''}
    </dl></div></div>` : '';

  // Next-action panel derives from status and role.
  let next;
  if (k.status === 'CONFIRMED') {
    next = html`<p class="small">Check the factors, then confirm the priority or override it with a reason.</p><div class="btn-row">
      ${actionButton(s, user, 'CONFIRM_PRIORITY', { label: `Confirm ${p.bandLabel.toLowerCase()} priority`, action: 'confirm-priority', cls: 'primary', extra: `data-id="${k.id}"` })}
      ${can(user, 'CONFIRM_PRIORITY', s.roles).ok ? html`<button class="btn" data-action="override-priority" data-id="${k.id}">Override…</button>` : ''}</div>`;
  } else if (k.status === 'PRIORITISED') {
    const sugg = crewSuggestions(s, k.id);
    const canAssign = can(user, 'ASSIGN_CREW', s.roles);
    next = canAssign.ok ? html`<p class="small">Compare the crews in <b>Options</b> and assign the recommended one, or another.</p>` : html`<p class="small">Crews ranked by availability, then estimated travel from base (estimate, not a routed time).</p>
      ${sugg.map((o, i) => html`<div class="crew-opt ${o.blocked ? 'blocked' : ''}"><div><b>${o.crew.name}</b>${i === 0 && !o.blocked ? html` <span class="chip plain" style="background:var(--accent-50);color:var(--accent-600)">Suggested</span>` : ''}
        <div class="cap">${o.blocked ?? `${o.free} of ${o.crew.capacity} slots free`} · ~${travelEstimateMin(o.crew.base, zone.centre)} min · ${(o.metres / 1000).toFixed(1)} km</div></div>
        ${o.blocked ? html`<span class="small muted">Unavailable</span>` : canAssign.ok ? html`<button class="btn sm primary" data-action="assign" data-id="${k.id}" data-crew="${o.crew.id}">Assign</button>` : ''}</div>`)}
      ${!canAssign.ok ? html`<div class="why">${canAssign.reason} ${canAssign.suggestion}</div>` : ''}`;
  } else if (k.status === 'ASSIGNED' || k.status === 'IN_PROGRESS') {
    next = html`<p class="small">Waiting for ${crew?.name}. Their lead progresses the task in the field app and adds after evidence.</p>
      <a class="btn primary" href="field.html#/task/${task.id}" target="_blank" rel="noopener">Open field app ↗</a>
      <div class="why">Tip: in the field app, choose the crew lead identity (${byId(s.users, crew?.leadUserId)?.name ?? 'crew lead'}).</div>`;
  } else if (k.status === 'AWAITING_VERIFICATION') {
    const sampling = k.kind === 'sampling';
    const hasAfter = sampling ? Boolean(task?.samples) : (task?.afterAssetIds.length ?? 0) > 0;
    next = html`<p class="small">${sampling ? (hasAfter ? 'Samples are with the lab. Record the lab result when it arrives.' : 'No samples were recorded. Closing needs a written exception, or return the task to the field.') : hasAfter ? 'Compare before and after, then record the outcome.' : 'No after photo was provided. Closing needs a written exception, or return the task to the field.'}</p><div class="btn-row">
      ${actionButton(s, user, 'VERIFY_CLOSE', { label: k.kind === 'sampling' ? 'Record lab result…' : 'Verify & close…', action: 'verify', cls: 'primary', extra: `data-id="${k.id}"` })}
      ${actionButton(s, user, 'RETURN_TO_FIELD', { label: 'Return to field…', action: 'return', extra: `data-id="${k.id}"` })}</div>`;
  } else if (k.status === 'CLOSED') {
    const v = k.verification;
    next = html`<dl class="kv"><dt>Outcome</dt><dd>${statusChip('CLOSED', humanise(v.outcome))}</dd><dt>Verified by</dt><dd>${byId(s.users, v.by)?.name}</dd><dt>When</dt><dd>${fmtTime(v.at)}</dd>
      ${v.note ? html`<dt>Note</dt><dd>${v.note}</dd>` : ''}${v.exceptionReason ? html`<dt>Exception</dt><dd>${v.exceptionReason}</dd>` : ''}<dt>Evidence</dt><dd>${v.evidenceAssetIds.length} after asset${v.evidenceAssetIds.length === 1 ? '' : 's'}</dd></dl>`;
  } else if (k.status === 'CANCELLED') {
    next = html`<div class="note">Cancelled by ${byId(s.users, k.cancelled?.by)?.name ?? 'the controller'}: ${k.cancelled?.reason ?? ''}</div>`;
  } else if (k.status === 'ON_HOLD') {
    next = html`<div class="note warn">On hold: ${k.holdReason}</div><div class="btn-row" style="margin-top:8px">${actionButton(s, user, 'HOLD_CASE', { label: 'Resume', action: 'resume', extra: `data-id="${k.id}"` })}</div>`;
  }

  const events = newestFirst(s.activity.filter((e) => e.entity === k.id || k.observationIds.includes(e.entity)));
  return html`
    ${pageHead({ pre: html`<div class="crumb"><a href="#/cases">Cases</a> /</div>`, title: html`${k.ref} · ${zone.name}${k.kind === 'sampling' ? html` <span class="kind-chip">Water sampling</span>` : ''}`,
      sub: html`${statusChip(k.status, CASE_STATUS_LABEL[k.status])} ${bandChip(p)} ${dueChip(k)}${k.dueReason && dueStatus(k).state !== 'done' ? html`<span class="muted small"> ${k.dueReason}.</span>` : ''} <span class="muted small">Created ${fmtTime(k.createdAt)} by ${byId(s.users, k.createdBy)?.name}</span>`,
      actions: html`${['CONFIRMED', 'PRIORITISED'].includes(k.status) && can(user, 'HOLD_CASE', s.roles).ok ? html`<button class="btn sm" data-action="hold" data-id="${k.id}">Put on hold…</button>` : ''}${['CONFIRMED', 'PRIORITISED', 'ON_HOLD'].includes(k.status) && can(user, 'CANCEL_CASE', s.roles).ok ? html`<button class="btn sm danger" data-action="cancel-case" data-id="${k.id}">Cancel case…</button>` : ''}${k.status === 'CLOSED' && can(user, 'REOPEN_CASE', s.roles).ok ? html`<button class="btn sm" data-action="reopen-case" data-id="${k.id}">Reopen…</button>` : ''}<button class="btn sm" data-action="case-report" data-id="${k.id}">Evidence report</button>` })}
    ${stepper}
    <div class="case-layout">
      <div class="stack">${k.status === 'PRIORITISED' && can(user, 'ASSIGN_CREW', s.roles).ok ? html`<div class="card"><div class="card-h"><h3>Options</h3><span class="meta">Do nothing vs available crews, against the due time</span></div><div class="card-b">${optionsPanel(s, k)}</div></div>` : ''}${satRecCard(s, firstAsset)}${samplingChain ?? evidence}${priority}</div>
      <div class="stack">
        <div class="card next-card"><div class="card-h"><h3>${k.status === 'CLOSED' ? 'Outcome' : 'Next action'}</h3></div><div class="card-b">${next}</div></div>
        ${k.status !== 'CLOSED' && k.status !== 'CANCELLED' && usesAircraft(s) && can(user, 'PLAN_MISSION', s.roles).ok ? html`<div class="card"><div class="card-h"><h3>Drone look</h3></div><div class="card-b"><p class="muted small" style="margin:0 0 8px">Drafts a short survey over this spot with the nearest ready launch point, then opens mission planning: safety checks, the authorization package and the flight console. Nothing flies until a person approves; the authority step is simulated.</p><button type="button" class="btn sm" data-action="plan-look" data-id="${k.id}">Plan a drone look</button></div></div>` : ''}
        ${blockCard}
        ${taskCard}
        ${(() => { const ra = responsibleAuthority(s, { caseId: k.id }); return ra ? html`<div class="card"><div class="card-h"><h3>Responsible authority</h3><span class="meta">Proposed</span></div><div class="card-b ra"><p class="ra-lead"><b>${ra.lead.name}</b><span>${ra.lead.remit}</span></p>${ra.support.length ? html`<p class="small">Also: ${ra.support.map((x) => x.name).join(', ')}</p>` : ''}<p class="small">${ra.why}</p><p class="small muted">${ra.note}</p></div></div>` : ''; })()}
        ${(k.previous ?? []).length ? html`<div class="card"><div class="card-h"><h3>Earlier closures</h3><span class="meta">${k.previous.length}</span></div><div class="card-b">${k.previous.map((p) => html`<div class="small" style="padding:6px 0;border-top:1px solid var(--line)"><b>${humanise(p.outcome ?? 'closed')}</b> ${fmtTime(p.closedAt)} by ${byId(s.users, p.verification?.by)?.name ?? ''}<br><span class="muted">Reopened ${fmtTime(p.reopenedAt)} by ${byId(s.users, p.reopenedBy)?.name}: ${p.reason}</span></div>`)}</div></div>` : ''}
        <div class="card"><div class="card-h"><h3>Case history</h3></div><ul class="timeline">${events.map((e) => html`<li><span class="t">${fmtTime(e.at)}</span><span>${e.summary}<div class="who">${byId(s.users, e.actorId)?.name}</div></span></li>`)}</ul></div>
      </div>
    </div>`;
}

// ----- crews -----

function viewCrews(s) {
  return html`${pageHead({ title: 'Crews & tasks', sub: 'Capacity is enforced when assigning. Crew leads work from the field app.', actions: html`<a class="btn sm" href="field.html" target="_blank" rel="noopener">Open field app ↗</a>` })}
    <div class="crews crews2">${s.crews.map((cr) => {
      const active = activeTasksOfCrew(s, cr.id);
      const done = s.tasks.filter((t) => t.crewId === cr.id && t.status === 'completed');
      const lead = byId(s.users, cr.leadUserId);
      const C = 2 * Math.PI * 22, used = cr.capacity ? active.length / cr.capacity : 0;
      const live = cr.live && Date.now() - Date.parse(cr.live.at) < 30 * 60e3 ? cr.live : null;
      return html`<article class="crew2 ${cr.onShift ? 'on' : 'off'}">
        <header><div><span class="shift"><i></i>${cr.onShift ? 'On shift' : 'Off shift'}</span><h3>${cr.name}</h3><p>${cr.vehicle ?? ''}</p></div>
          <div class="cap" title="${active.length} of ${cr.capacity} task slots used">${raw(`<svg viewBox="0 0 56 56"><circle cx="28" cy="28" r="22" class="t"/><circle cx="28" cy="28" r="22" class="v" stroke-dasharray="${(C * used).toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 28 28)"/></svg>`)}<b>${active.length}/${cr.capacity}</b><span>slots</span></div></header>
        <div class="crew2-stats"><div><b>${active.length}</b><span>Active</span></div><div><b>${done.length}</b><span>Completed</span></div><div><b>${cr.members?.length ?? 0}</b><span>Members</span></div></div>
        ${live ? html`<div class="crew2-live"><span class="live-dot"></span>Live ${fmtAgo(live.at)}${live.distanceM != null ? ` · ${live.distanceM} m from the task site` : ''}${live.source === 'simulated' ? ' (simulated drive)' : ''}</div>` : ''}
        ${cr.members?.length ? html`<ul class="crew2-team">${cr.members.map((m) => html`<li><span class="av ${m.userId ? 'app' : ''}" title="${m.userId ? 'Uses the field app' : 'No app account'}">${m.name[0]}</span><div><b>${m.name}</b><em>${m.role}${lead && m.userId === lead.id && !/lead/i.test(m.role) ? ' · lead' : ''}</em></div><span class="certs">${m.certs.map((c) => html`<i>${c}</i>`)}</span></li>`)}</ul>` : ''}
        <div class="crew2-tasks"><span class="lbl">Tasks</span>${active.length ? active.map((t) => { const k = byId(s.cases, t.caseId); return html`<a href="#/cases/${k.id}" class="crew2-task"><b>${k.ref}</b>${statusChip(t.status, TASK_STATUS_LABEL[t.status])}<span>${fmtAgo(t.assignedAt)}</span></a>`; }) : html`<span class="none">No active tasks</span>`}</div>
      </article>`;
    })}</div>`;
}

// ----- sources -----

// Licensed real photos and satellite tiles of Al Dhafra (assets/media/open/MANIFEST.json).
let openMedia = null;
// Habitat and protection layers from OpenStreetMap (data/geo/al-mirfa-osm.geojson, ODbL).
let habitats = null;
fetch('data/geo/al-mirfa-osm.geojson').then((r) => r.json()).then((g) => {
  habitats = { polygons: [], lines: [] };
  for (const f of g.features) {
    const p = f.properties ?? {};
    const kind = p.natural === 'wetland' ? 'hab-wetland' : p.natural === 'sand' ? 'hab-sand' : p.natural === 'scrub' ? 'hab-scrub' : p.leisure === 'nature_reserve' ? 'hab-reserve' : null;
    if (!kind) continue;
    const title = p.leisure === 'nature_reserve' ? `${p['name:en'] ?? p.name ?? 'Protected area'}: drone flights need an EAD permit` : p.natural === 'wetland' ? 'Mangrove and tidal wetland (OSM)' : p.natural === 'sand' ? 'Sand (OSM)' : 'Scrub (OSM)';
    if (f.geometry.type === 'Polygon') habitats.polygons.push({ coords: f.geometry.coordinates[0], cls: kind, title });
    else if (f.geometry.type === 'LineString') habitats.lines.push({ coords: f.geometry.coordinates, cls: kind, title });
  }
  if (route().view === 'map') render();
}).catch(() => { habitats = { polygons: [], lines: [] }; });
fetch('assets/media/open/MANIFEST.json').then((r) => r.json()).then((m) => { openMedia = m; if (route().view === 'sources') render(); }).catch(() => { openMedia = []; });

function realPlaces() {
  if (!openMedia) return html`<div class="small muted">Loading the photo library…</div>`;
  const local = openMedia.filter((m) => (m.kind === 'photo' || m.kind === 'satellite') && !/Abu Dhabi \(|Red Sea/.test(m.place));
  return html`<div class="real-grid">${local.map((m) => html`<figure class="real"><img src="assets/media/open/${m.file}" alt="${m.title}" loading="lazy">
    <figcaption><b>${m.place}</b><span>${m.title}</span><em>${m.kind === 'satellite' ? 'Sentinel-2 cloudless 2016 (EOX), ' : ''}${m.author ? `${m.author}, ` : ''}${m.licence}${m.place.includes('Sir Bani Yas') && /oryx/i.test(m.title) ? ' · managed herd' : ''}</em></figcaption></figure>`)}</div>`;
}

function viewSources(s) {
  const usage = (id) => s.observations.filter((o) => o.sourceId === id).length + s.assets.filter((a) => a.sourceId === id).length;
  return html`${pageHead({ title: 'Sources & data modes', sub: 'What each piece of data is, where it came from, and how far to trust it.' })}
    <div class="card" style="margin-bottom:14px"><table class="grid"><thead><tr><th>Source</th><th>Mode</th><th>Provider</th><th>Licence</th><th>Used by</th><th>Note</th></tr></thead><tbody>
    ${s.sources.map((src) => html`<tr><td><b>${src.name}</b><div class="mono muted">${src.id}</div></td><td>${modeChip(src.mode)}</td><td>${src.provider}</td><td class="small">${src.licence}</td><td class="num">${usage(src.id)}</td><td class="small">${src.note}</td></tr>`)}
    </tbody></table></div>
    <div class="card" style="margin-bottom:14px"><div class="card-h"><h3>Real Al Dhafra, in licensed photos and satellite views</h3><span class="meta">Real places, not scenario imagery. Each keeps its own licence.</span></div><div class="card-b">${realPlaces()}</div></div>
    <div class="card" style="margin-bottom:14px"><div class="card-h"><h3>Recorded missions in the flight console</h3><span class="meta">Licensed aerial footage from Pexels (Pexels License). Not filmed by us or at Al Mirfa; places shown only where the source names one</span></div><div class="card-b"><ul class="small">${MISSIONS.map((m) => html`<li><b>${m.title}</b>: ${m.credit}, ${m.where}</li>`)}</ul><p class="small muted"><a href="assets/media/footage/MANIFEST.md">Footage manifest</a> lists each source page.</p></div></div>
    <div class="card" style="margin-bottom:14px"><div class="card-h"><h3>Model card: Dhafra litter detector (dhafra-litter-net v1)</h3><span class="meta">Trained for this project. Runs in the browser with ONNX Runtime Web; images never leave the device</span></div><div class="card-b"><dl class="kv">
      <dt>What it does</dt><dd>Finds litter in drone photos and video and draws a box around each item, with a score from 0 to 1. One class: litter.</dd>
      <dt>Trained on</dt><dd>283 UAVVaste drone photos with 1,509 litter boxes drawn by people (CC BY 4.0), 774 real litter cut-outs pasted onto Al Dhafra coast frames, and 78 wildlife frames with no litter. Trained 18 Dec 2026.</dd>
      <dt>Measured</dt><dd>On 62 drone photos from flights kept out of training (401 items), at threshold 0.4: 86% of its boxes are litter, it finds 64% of the items, AP50 0.69. On 38 Al Dhafra wildlife frames with no litter: 0.34 false alarms per frame.</dd>
      <dt>Limits</dt><dd>Trained mostly on European ground. On the Al Dhafra coast it is judged by eye only: good on bottles, cans and scattered plastic, weak on large close-up items and nets in mangrove roots. White oryx from above can still trigger it. Scores are not calibrated for this coast, so every find goes to a person.</dd>
      <dt>More</dt><dd><a href="docs/MODEL_CARD.md">Full model card</a> · <a href="#/vision">Try it in the Smart Vision lab</a></dd>
    </dl></div></div>
    <div class="card" style="margin-bottom:14px"><div class="card-h"><h3>Model card: scene layer (${DETECTOR.id} ${DETECTOR.version})</h3><span class="meta">In-browser preview of the Smart Vision detector. On-device, no download, no external service</span></div><div class="card-b"><dl class="kv">
      <dt>What it does</dt><dd>Learns each photo's background colours (sand, wet sand, water, seaweed), then boxes the objects that stand out by colour and shape, and guesses a label from colour and shape.</dd>
      <dt>Measured</dt><dd>On the 5 scenario stills with marked regions it found 5 of 9 regions, with 3 extra proposals. On the 3 cleaned versions of the same scenes it raised 1 false alarm. Measured 13 Dec 2026.</dd>
      <dt>Limits</dt><dd>Not trained on litter; it finds unusual colours. It misses objects close to sand colour and cannot see oil sheens (a film, not an object). Scores are anomaly strength from 0 to 1, not probabilities.</dd>
      <dt>Use</dt><dd>The lightweight, in-browser preview of Smart Vision. The production detector is a trained object detector on the drone (see the README roadmap). Its scores are not calibrated probabilities, so everything it finds goes to a person. A calibrated on-board model confirms detections at 0.8 confidence or more by itself.</dd></dl></div></div>
    <div class="card"><div class="card-h"><h3>Data modes used in Dhafra Guard</h3></div><div class="card-b"><dl class="kv" style="grid-template-columns:170px 1fr">
      ${[['measured', 'Captured or counted in the field through this app.'], ['published', 'Taken from a published public source, with attribution.'], ['replayed', 'Recorded earlier and replayed; not live.'], ['synthetic', 'Made up for the demo scenario. Never real evidence.'], ['forecast', 'A prediction, not a measurement.'], ['proposed', 'An assumption or estimate awaiting verification.'], ['model_output', 'Produced by a model, with model name, version and score.'], ['human_annotation', 'Marked by a person; carries no confidence score.'], ['illustrative_overlay', 'Placed by the demo team on a synthetic scene to show the workflow; not a detection.']]
        .map(([m, d]) => html`<dt>${modeChip(m)}</dt><dd>${d}</dd>`)}
    </dl></div></div>`;
}

// ----- activity -----

function viewActivity(s) {
  const types = [...new Set(s.activity.map((e) => e.type))];
  const rows = newestFirst(s.activity.filter((e) => ui.activityFilter === 'all' || e.type === ui.activityFilter));
  return html`${pageHead({ title: 'Audit log', sub: 'Every material change is appended here with who and when. Entries are never edited.', actions: html`<button class="btn sm" data-action="export">Export JSON</button>` })}
    <div class="card"><div class="filters"><label class="small" for="atype">Type</label>
      <select id="atype" class="btn sm" style="font-weight:400"><option value="all">All types</option>${types.map((t) => html`<option value="${t}" ${raw(ui.activityFilter === t ? 'selected' : '')}>${humanise(t).toLowerCase()}</option>`)}</select>
      <span class="muted small" style="margin-left:auto">${rows.length} event${rows.length === 1 ? '' : 's'}</span></div>
    <table class="grid"><thead><tr><th>When</th><th>Who</th><th>Type</th><th>Record</th><th>Summary</th></tr></thead><tbody>
    ${rows.map((e) => html`<tr><td class="small num">${fmtTime(e.at)}</td><td class="small">${byId(s.users, e.actorId)?.name ?? e.actorId}</td><td><span class="mono">${e.type}</span></td><td class="mono">${e.entity}</td><td>${e.summary}</td></tr>`)}
    </tbody></table></div>`;
}

// ---------------- render ----------------

function render() {
  const s = getState();
  renderShell(s);
  const { view, id, sub } = route();
  const main = $('#main');
  mountTour();
  mountIntel();
  if (view === 'fleet' && sub === 'control' && flightLive(id, currentUser(s)?.id)) return; // keep the running flight; the console updates itself
  if (view === 'plan' && plannerLive(id ?? null) && main.querySelector('#pw')) return; // the planner updates itself
  if (mapInstance) { mapInstance.destroy(); mapInstance = null; }
  if (locMapInstance) { locMapInstance.destroy(); locMapInstance = null; }
  const views = { satellite: () => viewSatellite(), vision: () => viewVisionLab(s), agent: () => viewAgent(s), overview: () => viewOverview(s), aerial: () => viewAerial(s), twin: () => viewTwin(), observations: () => viewObservations(s, id), cases: () => viewCases(s, id), crews: () => viewCrews(s), map: () => viewMap(s), analytics: () => viewAnalytics(s), wildlife: () => viewWildlife(s, id, currentUser(s)), fleet: () => (sub === 'control' ? viewFlight(s, currentUser(s), id) : viewFleet(s, currentUser(s), id)), sensors: () => viewSensors(), how: () => viewHow(), sources: () => viewSources(s), activity: () => viewActivity(s), plan: () => raw(viewPlanner(id)) };
  if (!views[view]) { toast(`There is no "${view}" page. Showing the overview.`); history.replaceState(null, '', '#/overview'); }
  if (!usesAircraft(s) && ['fleet', 'plan', 'aerial'].includes(view)) {
    const off = () => html`${pageHead({ title: VIEW_TITLE[view] ?? 'Drones' })}<div class="card"><div class="card-b"><strong>Not used in the zero-aircraft deployment.</strong>
      <p class="small">This team runs on satellite analysis, public reports and ground crews. Drone pages come back when the deployment changes to a shared service or an own fleet; their records are kept.</p>
      <div class="btn-row"><a class="btn sm primary" href="#/satellite">Satellite intelligence</a><a class="btn sm" href="#/overview">Change deployment</a></div></div></div>`;
    views.fleet = off; views.plan = off; views.aerial = off;
  }
  mount(main, html`${(views[view] ?? views.overview)()}${view === 'twin' || view === 'plan' ? '' : html`<footer class="site-foot"><span>${view === 'satellite' ? 'Satellite images: real Copernicus Sentinel-2 data. People and cases elsewhere are fictional; drone imagery is AI-generated.' : 'Scenario data. People and cases are fictional; aerial imagery is AI-generated.'}</span><a href="#/sources">Sources and licences</a></footer>`}`);
  const mapEl = $('#miniMap') ?? $('#bigMap');
  if (mapEl) {
    mapInstance = createMap(mapEl, { center: MIRFA_CENTER, zoom: mapEl.id === 'bigMap' ? 14 : 13, markers: mapMarkers(s, { includeClosed: !!ui.showClosed, layers: mapEl.id === 'bigMap' ? ui.layers : undefined }), onSelect: onMapSelect,
      overlays: mapEl.id === 'bigMap' && ui.layers.habitats && habitats ? habitats : null, lst: mapEl.id === 'bigMap' ? ui.lst : null });
    if (mapEl.id === 'bigMap' && ui.lst) mapInstance.setView(MIRFA_CENTER, 11);
  }
  if (view === 'aerial' && usesAircraft(s)) startTracks();
  gateActions(s);
  if (view === 'sensors') mountWeather();
  if (view === 'fleet' && usesAircraft(s)) { if (sub === 'control') mountFlight(); else mountFleet(); }
  if (view === 'plan' && usesAircraft(s)) mountPlanner(id);
  if (view === 'aerial' && usesAircraft(s)) mountDeck();
  if (view === 'vision') mountVisionLab();
  if (view === 'satellite') mountSatellite();
  if (driftInstance) { driftInstance.destroy(); driftInstance = null; }
  const dEl = $('#driftMap');
  if (dEl) driftInstance = mountDrift(dEl);
  const locEl = $('#locMap');
  if (locEl) locMapInstance = mountLocationMap(locEl);
  autoScan(s, view, id);
  mountInline(view);
  document.title = `Dhafra Guard · ${VIEW_TITLE[view] ?? 'Overview'}`;
}

// ---------------- events ----------------

async function onAction(btn) {
  const s = getState();
  const a = btn.dataset.action;
  const id = btn.dataset.id;
  if (['export', 'export-csv', 'case-report'].includes(a)) {
    const ok = can(currentUser(s), 'EXPORT_DATA', s.roles);
    if (!ok.ok) { toast(ok.reason, { error: true, suggestion: ok.suggestion }); return; }
  }
  if (a === 'deploy') {
    reportResult(act({ type: 'SET_DEPLOYMENT', mode: btn.dataset.mode }), `Now running as: ${DEPLOYMENTS[btn.dataset.mode]?.label ?? btn.dataset.mode}.`);
    return;
  }
  if (a === 'answer-blocker') {
    const v = await formDialog({ title: 'Answer the crew', intro: 'The crew sees your answer in the field app. It is kept in the case history.', fields: [{ name: 'note', label: 'Decision', type: 'textarea', min: 3, hint: 'For example: wait for low tide at 16:30, or stop and leave the site; the sampling team will go instead.' }], submitLabel: 'Send answer' });
    if (v) reportResult(act({ type: 'TASK_UNBLOCK', taskId: id, note: v.note }), 'Answer sent to the crew.');
    return;
  }
  if (a === 'create-case') {
    const r = act({ type: 'CREATE_CASE', observationId: id });
    if (r.ok) { toast(`Created ${byId(getState().cases, r.data.caseId).ref}.`); go(`#/cases/${r.data.caseId}`); return; }
    if (r.code === 'POSSIBLE_DUPLICATE') {
      const dup = byId(s.cases, r.details.caseId);
      toast(r.error, { error: true, suggestion: r.suggestion, buttons: [
        { label: `Link to ${dup.ref}`, onClick: () => { if (reportResult(act({ type: 'LINK_DUPLICATE', observationId: id, caseId: dup.id }), `Linked to ${dup.ref}.`)) go(`#/cases/${dup.id}`); } },
        { label: 'Create separate case…', onClick: async () => {
          const v = await formDialog({ title: 'Create a separate case', intro: `${dup.ref} is open nearby. Say why this needs its own case.`, fields: [{ name: 'reason', label: 'Reason', type: 'textarea', min: 5 }], submitLabel: 'Create case' });
          if (!v) return;
          const r2 = act({ type: 'CREATE_CASE', observationId: id, overrideDuplicateReason: v.reason });
          if (reportResult(r2, 'Created a separate case.')) go(`#/cases/${r2.data.caseId}`);
        } },
      ] });
      return;
    }
    reportResult(r);
  } else if (a === 'reject-obs') {
    const v = await formDialog({ title: 'Reject observation', intro: 'Rejected observations stay in the audit log.', fields: [{ name: 'reason', label: 'Reason', type: 'textarea', min: 3, hint: 'For example: natural seaweed wrack, not litter.' }], submitLabel: 'Reject', danger: true });
    if (v) reportResult(act({ type: 'REJECT_OBSERVATION', observationId: id, reason: v.reason }), 'Observation rejected.');
  } else if (a === 'confirm-priority') {
    reportResult(act({ type: 'CONFIRM_PRIORITY', caseId: id }), 'Priority confirmed. Next: assign a crew.');
  } else if (a === 'override-priority') {
    const v = await formDialog({ title: 'Override priority', intro: 'The index stays visible; your band and reason are recorded beside it.', fields: [
      { name: 'band', label: 'Priority band', type: 'select', value: 'HIGH', options: [{ value: 'HIGH', label: 'High' }, { value: 'MEDIUM', label: 'Medium' }, { value: 'LOW', label: 'Low' }] },
      { name: 'reason', label: 'Reason', type: 'textarea', min: 5 }], submitLabel: 'Confirm with override' });
    if (v) reportResult(act({ type: 'CONFIRM_PRIORITY', caseId: id, overrideBand: v.band, overrideReason: v.reason }), 'Priority confirmed with override.');
  } else if (a === 'assign') {
    const crew = byId(s.crews, btn.dataset.crew);
    reportResult(act({ type: 'ASSIGN_CREW', caseId: id, crewId: crew.id }), `Assigned to ${crew.name}. The task is now in their field app.`);
  } else if (a === 'recheck') {
    const k = byId(s.cases, id);
    reportResult(act({ type: 'REQUEST_DRONE_RECHECK', caseId: id }), `${k.ref}: drone re-check added to the evidence chain.`);
  } else if (a === 'verify') {
    const k = byId(s.cases, id);
    const task = taskOfCase(s, id);
    const sampling = k.kind === 'sampling';
    const hasAfter = sampling ? Boolean(task?.samples) : (task?.afterAssetIds.length ?? 0) > 0;
    const fields = sampling ? [
      { name: 'outcome', label: 'Lab result', type: 'select', value: 'lab_inconclusive', options: [{ value: 'lab_confirmed_oil', label: 'Oil confirmed by the lab' }, { value: 'lab_not_oil', label: 'Not oil (lookalike confirmed)' }, { value: 'lab_inconclusive', label: 'Inconclusive' }] },
      { name: 'note', label: 'Lab reference and next step', type: 'textarea', hint: 'Required if oil is confirmed: lab report number and the response you are starting.' },
    ] : [
      { name: 'outcome', label: 'Outcome', type: 'select', value: 'cleared', options: [{ value: 'cleared', label: 'Cleared' }, { value: 'partially_cleared', label: 'Partially cleared' }, { value: 'not_cleared', label: 'Not cleared' }] },
      { name: 'note', label: 'Verification note', type: 'textarea', hint: 'What you checked. Required if not cleared.' },
    ];
    if (!hasAfter) fields.push({ name: 'exceptionReason', label: sampling ? 'Exception: why close without samples?' : 'Exception: why close without an after photo?', type: 'textarea', min: 5 });
    const v = await formDialog({ title: `Verify and close ${k.ref}`, fields, submitLabel: 'Verify & close' });
    if (v) reportResult(act({ type: 'VERIFY_CLOSE', caseId: id, ...v }), `${k.ref} verified and closed.`);
  } else if (a === 'return') {
    const v = await formDialog({ title: 'Return to field', fields: [{ name: 'reason', label: 'What still needs doing?', type: 'textarea', min: 5 }], submitLabel: 'Return task' });
    if (v) reportResult(act({ type: 'RETURN_TO_FIELD', caseId: id, reason: v.reason }), 'Returned to the field crew.');
  } else if (a === 'hold') {
    const v = await formDialog({ title: 'Put case on hold', fields: [{ name: 'reason', label: 'Reason', type: 'textarea', min: 5 }], submitLabel: 'Put on hold' });
    if (v) reportResult(act({ type: 'HOLD_CASE', caseId: id, reason: v.reason }), 'Case on hold.');
  } else if (a === 'resume') {
    reportResult(act({ type: 'HOLD_CASE', caseId: id, resume: true }), 'Case resumed.');
  } else if (a === 'cancel-case' || a === 'reopen-case') {
    const reopen = a === 'reopen-case';
    const k = byId(s.cases, id);
    const v = await formDialog({ title: reopen ? `Reopen ${k.ref}` : `Cancel ${k.ref}`, intro: reopen ? 'The earlier closure stays on record. The case goes back to priority and assignment.' : 'Cancelled cases stay in the audit log.', fields: [{ name: 'reason', label: reopen ? 'Why reopen?' : 'Why cancel?', type: 'textarea', min: 5, hint: reopen ? 'For example: litter washed back in on the spring tide.' : 'For example: handled by the municipality.' }], submitLabel: reopen ? 'Reopen case' : 'Cancel case', danger: !reopen });
    if (v) reportResult(act({ type: reopen ? 'REOPEN_CASE' : 'CANCEL_CASE', caseId: id, reason: v.reason }), reopen ? `${k.ref} reopened.` : `${k.ref} cancelled.`);
  } else if (a === 'plan-look') {
    // A survey draft centred on the case, flown from the closest launch point; mission planning takes it from there.
    const k = byId(s.cases, id);
    const o = byId(s.observations, k?.observationIds?.[0]);
    const c = o?.location?.coordinates;
    if (!c) { toast('This case has no location to survey.', { error: true }); return; }
    const d = (p) => Math.hypot((p[0] - c[0]) * Math.cos((c[1] * Math.PI) / 180), p[1] - c[1]);
    const uav = Object.keys(LAUNCH).sort((x, y) => d(LAUNCH[x]) - d(LAUNCH[y]))[0];
    const authId = createSurvey({ uav, patch: { title: `Drone look: ${k.ref}`, objective: `Confirm and map ${k.ref} (${o.title}) before the crew goes`, path: loopPath(c), caseId: k.id } });
    if (authId) { toast(`Draft ready for ${uav}. Run the safety checks next.`); go(`#/plan/${authId}`); }
  } else if (a === 'link-dup') {
    const k = byId(s.cases, btn.dataset.case);
    if (reportResult(act({ type: 'LINK_DUPLICATE', observationId: id, caseId: k.id }), `Linked to ${k.ref}.`)) go(`#/cases/${k.id}`);
  } else if (a === 'detect') {
    const obs = byId(s.observations, id);
    const asset = byId(s.assets, obs?.evidenceAssetId);
    const src = asset?.src ?? asset?.dataUrl;
    if (!src) { toast('This observation has no photo to scan.', { error: true }); return; }
    if (obs.observationType === 'surface_sheen') toast('This detector looks for objects. A faint sheen is a film, not an object, so expect nothing here.', { ms: 6000 });
    btn.disabled = true;
    btn.textContent = 'Scanning…';
    try {
      // Smart Vision on this device: our litter detector finds the items; the general object network
      // only supplies context (cars, benches, people) that explains away scene-layer boxes.
      btn.textContent = 'Loading Smart Vision…';
      let net = [], context = [], netErr = null, liteFused = [];
      const photo = await new Promise((ok, bad) => { const im = new Image(); im.crossOrigin = 'anonymous'; im.onload = () => ok(im); im.onerror = () => bad(new Error('Could not read the photo.')); im.src = src; });
      // Context (cars, benches, people) only explains away scene-layer boxes; never wait long for it.
      const ctxP = Promise.race([import('./neural.js').then(({ detectObjects }) => detectObjects(photo, { withContext: true })).then((r) => r.context), new Promise((ok) => setTimeout(() => ok([]), 4000))]).catch(() => []);
      try {
        const { detectLitter, CASCADE } = await import('./litternet.js');
        btn.textContent = 'Finding litter…';
        // Two models: the detector proposes, the second model sets aside shells, rocks and other natural objects.
        const full = Math.min(1024, photo.naturalWidth || 1024);
        net = (await detectLitter(photo, { width: full, scales: [full, 512], max: 12, cascade: CASCADE })).filter((d) => !d.natural).map((d) => ({ bbox: d.box.map((v) => Math.round(v * 1000) / 1000), score: Math.round(d.score * 100) / 100, label: 'litter' }));
      } catch (e) { netErr = e; }
      context = await ctxP;
      const existing = detectionsOf(s, id).map((d) => ({ bbox: detectionBox(s, d), label: d.label ?? '' })).filter((d) => d.bbox);
      ({ net, lite: liteFused } = fuseDetections({ net, lite: await proposeRegions(src), context, existing, farLimit: /oblique/i.test(asset.caption ?? '') ? 0.42 : 0 }));
      // When our litter detector ran, generic colour blobs add noise (foam, shells, shadows); keep only the
      // scene layer's specific hints (nets, drums) beside it.
      const lite = netErr ? liteFused : liteFused.filter((l) => l.label !== 'possible_object');
      let added = 0;
      if (net.length) {
        const { LITTERNET } = await import('./litternet.js');
        const r1 = act({ type: 'ADD_MODEL_DETECTIONS', observationId: id, model: { id: LITTERNET.id, version: LITTERNET.version }, proposals: net });
        if (r1.ok) added += r1.data.added.length; else reportResult(r1);
      }
      const r = act({ type: 'ADD_MODEL_DETECTIONS', observationId: id, model: { id: DETECTOR.id, version: DETECTOR.version }, proposals: lite });
      if (r.ok) added += r.data.added.length; else reportResult(r);
      const what = net.length ? `${net.length} item${net.length === 1 ? '' : 's'} of possible litter from our detector and ${lite.length} from the scene layer` : `${lite.length} from the scene layer${netErr ? ' (litter detector offline)' : ', no known objects from the neural detector'}`;
      toast(added ? `Smart Vision found ${what}. Check each one.` : 'No new regions found beyond the ones already marked.', { ms: 7000 });
    } catch (e) {
      toast(e.message, { error: true });
    } finally {
      // If nothing re-rendered the page (an error, or nothing new), give the button back.
      if (btn.isConnected) { btn.disabled = false; btn.textContent = 'Run Smart Vision'; }
    }
  } else if (a === 'confirm-report') {
    const o = byId(s.observations, id);
    const label = { oil_sheen: 'possible_surface_sheen', fishing_gear: 'possible_fishing_net', hazard: 'possible_hazard', wildlife: 'injured_animal' }[o?.category] ?? 'possible_litter';
    const r = act({ type: 'ADD_ANNOTATION', observationId: id, wholeReport: true, label });
    if (reportResult(r, 'Report confirmed. You can create the case now.')) render();
  } else if (a === 'toggle-draw') {
    ui.drawing = !ui.drawing;
    render();
  } else if (a === 'new-observation') {
    const local = new Date(Date.now() + 4 * 3600e3).toISOString().slice(0, 16);
    const v = await formDialog({ title: 'Log an observation', intro: 'For phone calls, patrol radio and emails. Field users attach photos in the field app.', fields: [
      { name: 'category', label: 'Kind of issue', type: 'select', value: 'litter', options: Object.entries(REPORT_CATEGORIES).map(([value, c]) => ({ value, label: c.label })) },
      { name: 'title', label: 'What was seen', min: 4, maxLength: 160 },
      { name: 'zoneId', label: 'Zone', type: 'select', value: s.zones[0].id, options: s.zones.map((z) => ({ value: z.id, label: z.name })) },
      { name: 'eventTime', label: 'When was it seen? (Gulf time)', type: 'datetime-local', value: local },
      { name: 'coords', label: 'Exact location (optional)', placeholder: '24.11170, 53.46360', required: false, hint: 'Latitude, longitude. Leave empty to use the zone centre.' },
      { name: 'note', label: 'Notes', type: 'textarea', required: false }], submitLabel: 'Log observation' });
    if (!v) return;
    const action = { type: 'CREATE_OBSERVATION', title: v.title, zoneId: v.zoneId, note: v.note, category: v.category, eventTime: v.eventTime ? new Date(`${v.eventTime}:00+04:00`).toISOString() : undefined };
    const m = String(v.coords ?? '').match(/(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/);
    if (m) Object.assign(action, { coordinates: [Number(m[2]), Number(m[1])], precision: 'reported_by_caller', uncertaintyM: 100 });
    const r = act(action);
    if (reportResult(r, `Logged ${r.data?.observationId}.`)) go(`#/observations/${r.data.observationId}`);
  } else if (a === 'sighting-confirm' || a === 'sighting-unknown' || a === 'sighting-reject') {
    const sg = byId(s.sightings, id);
    const first = sg.candidates[0];
    const confirm = a === 'sighting-confirm';
    const fields = confirm ? [
      { name: 'speciesId', label: 'Species', type: 'select', value: first?.speciesId ?? s.species[0].id, options: s.species.map((sp) => ({ value: sp.id, label: `${sp.common} (${sp.scientific})`, group: sp.group })) },
      { name: 'count', label: 'Count on this frame', type: 'number', int: true, minValue: 0, maxValue: 5000, value: String(sg.candidates.reduce((n, c) => n + (c.count ?? 0), 0)) },
    ] : [
      { name: 'reason', label: a === 'sighting-unknown' ? 'Why can the species not be told?' : 'What is it instead?', type: 'textarea', min: 3, hint: a === 'sighting-unknown' ? 'For example: too far, motion blur, only part of the animal visible.' : 'For example: rock, debris, shadow, boat.' },
      ...(a === 'sighting-unknown' ? [{ name: 'count', label: 'Count (if clear)', type: 'number', int: true, minValue: 0, maxValue: 5000, value: '' }] : []),
    ];
    const v = await formDialog({ title: confirm ? 'Confirm species' : a === 'sighting-unknown' ? 'Record as unknown animal' : 'Not wildlife', fields, submitLabel: confirm ? 'Confirm and record' : 'Save' });
    if (v) reportResult(act({ type: 'REVIEW_SIGHTING', sightingId: id, decision: confirm ? 'confirm' : a === 'sighting-unknown' ? 'unknown' : 'not_wildlife', ...v }), 'Sighting recorded at region level.');
  } else if (a === 'fleet') {
    const kind = btn.dataset.kind;
    const ask = { fix: ['Mark issue fixed', 'What was done?', 'For example: motor replaced, test hover passed.'], ground: ['Ground this drone', 'Why ground it?', 'For example: crash damage, failed pre-flight check.'], service: ['Log scheduled service', 'Notes (optional)', 'Props, gimbal calibration, firmware update.'] }[kind];
    let note = '';
    if (ask) {
      const v = await formDialog({ title: `${ask[0]}: ${id}`, fields: [{ name: 'note', label: ask[1], type: 'textarea', min: kind === 'service' ? 0 : 4, required: kind !== 'service', hint: ask[2] }], submitLabel: ask[0], danger: kind === 'ground' });
      if (!v) return;
      note = v.note;
    }
    reportResult(act({ type: 'FLEET_MAINTENANCE', uav: id, kind, note, issueId: btn.dataset.issue, batteryId: btn.dataset.battery }), 'Fleet log updated.');
  } else if (a === 'plan-mission') {
    const targets = [...s.zones.map((z) => ({ value: `zone:${z.id}`, label: z.name, group: 'Clean Coast zones' })), ...s.protectedAreas.map((p) => ({ value: `protected_area:${p.id}`, label: `${p.name} (permit needed)`, group: 'Protected areas' }))];
    const v = await formDialog({ title: 'Plan a drone mission', intro: 'Missions over protected areas are blocked until the controller records a permit.', fields: [
      { name: 'title', label: 'Mission', min: 4, maxLength: 160, placeholder: 'For example: Morning beach survey' },
      { name: 'target', label: 'Where', type: 'select', value: targets[0].value, options: targets },
      { name: 'uav', label: 'Drone', type: 'select', value: 'UAV-01', options: s.fleet.aircraft.map((ac) => { const h = healthOf(s.fleet, ac); return { value: ac.id, label: `${ac.id} · ${ac.model}${h.state === 'grounded' ? ' (grounded)' : h.state === 'caution' ? ' (needs attention)' : ''}` }; }) },
      { name: 'purpose', label: 'Purpose', type: 'select', value: 'Clean Coast survey', options: ['Clean Coast survey', 'Marine Watch', 'Biodiversity survey', 'Drone re-check'].map((x) => ({ value: x, label: x })) }], submitLabel: 'Plan mission' });
    if (v) { const r = act({ type: 'PLAN_MISSION', ...v }); reportResult(r, r.ok && getState().missions.at(-1).status === 'BLOCKED_PERMISSION' ? 'Mission planned. It is blocked until a permit is recorded.' : 'Mission planned and approved.'); }
  } else if (a === 'mission-permit') {
    const v = await formDialog({ title: 'Record flight permit', intro: 'Enter the permit issued by EAD and the concerned authorities for this flight.', fields: [{ name: 'permitRef', label: 'Permit reference', min: 4, maxLength: 60 }], submitLabel: 'Record permit' });
    if (v) reportResult(act({ type: 'RECORD_PERMIT', missionId: id, permitRef: v.permitRef }), 'Permit recorded. The mission is approved.');
  } else if (a === 'mission-advance') {
    reportResult(act({ type: 'ADVANCE_MISSION', missionId: id, to: btn.dataset.to }), 'Mission updated.');
  } else if (a === 'export-csv') {
    const blob = new Blob([casesCsv(s)], { type: 'text/csv' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `dhafra-guard-cases-${uaeStamp()}.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 2000);
    toast('Cases exported as CSV.');
  } else if (a === 'case-report') {
    const w = window.open('', '_blank');
    if (!w) { toast('Allow pop-ups to open the report.', { error: true }); return; }
    w.document.write(caseReportHtml(s, byId(s.cases, id)));
    w.document.close();
  } else if (a === 'export') {
    const blob = new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), scenario: s.meta, activity: s.activity }, null, 2)], { type: 'application/json' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `dhafra-guard-audit-${uaeStamp()}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
}

/** After a review, focus the next region that still needs one; say so when all are done. */
function advanceReview(obsId) {
  const left = detectionsOf(getState(), obsId).filter((d) => d.reviewStatus === 'unreviewed');
  ui.focusDet = left[0]?.id ?? null;
  if (!left.length) toast('All regions reviewed. The Assistant shows the next step.');
  render();
}

async function onReview(btn) {
  const decision = btn.dataset.review;
  const id = btn.dataset.id;
  const det = byId(getState().detections, id);
  if (decision === 'accept') {
    if (reportResult(act({ type: 'REVIEW_DETECTION', detectionId: id, decision: 'accept' }), `Accepted "${humanise(det.label)}".`)) advanceReview(det.observationId);
    return;
  }
  if (decision === 'uncertain' || decision === 'lookalike') {
    const look = decision === 'lookalike';
    const v = await formDialog({
      title: look ? 'Mark as a lookalike' : 'Keep as uncertain',
      intro: look ? 'A lookalike is something that resembles a sheen but is not oil. It will not lead to sampling.' : 'Uncertain regions still go to the sampling team: only a lab result can settle it.',
      fields: look
        ? [{ name: 'reason', label: 'What is it most likely?', type: 'select', value: 'algae or plankton bloom', options: ['algae or plankton bloom', 'wind slick or calm water', 'boat wake', 'cloud shadow or sun glint', 'seagrass or shallow seabed', 'other'].map((x) => ({ value: x, label: x[0].toUpperCase() + x.slice(1) })) }]
        : [{ name: 'reason', label: 'Why uncertain?', type: 'textarea', min: 3, hint: 'For example: colour fits oil but the edges look like a wind slick.' }],
      submitLabel: look ? 'Mark lookalike' : 'Keep as uncertain',
    });
    if (v) reportResult(act({ type: 'REVIEW_DETECTION', detectionId: id, decision, reason: v.reason }), look ? 'Marked as a lookalike.' : 'Kept as uncertain. It can still go to sampling.');
    return;
  }
  const fields = decision === 'relabel'
    ? [...labelFields(det.label, 'Correct label'), { name: 'reason', label: 'Reason', type: 'textarea', min: 3 }]
    : [{ name: 'reason', label: 'Why reject?', type: 'textarea', min: 3, hint: 'For example: shells, natural debris, shadow.' }];
  const v = await formDialog({ title: decision === 'relabel' ? 'Relabel annotation' : 'Reject annotation', fields, submitLabel: decision === 'relabel' ? 'Relabel' : 'Reject', danger: decision === 'reject' });
  if (v) reportResult(act({ type: 'REVIEW_DETECTION', detectionId: id, decision, reason: v.reason, ...(decision === 'relabel' ? { label: resolveLabel(v) } : {}) }), decision === 'relabel' ? 'Relabelled.' : 'Rejected annotation.');
}

function bindDrawing() {
  document.addEventListener('pointerdown', (e) => {
    const ov = e.target.closest('.ov.drawing');
    if (!ov) return;
    e.preventDefault();
    const rect = ov.getBoundingClientRect();
    const start = { x: (e.clientX - rect.left) / rect.width, y: (e.clientY - rect.top) / rect.height };
    const draft = document.createElement('div');
    draft.className = 'box draft';
    ov.appendChild(draft);
    const clamp = (n) => Math.max(0, Math.min(1, n));
    let box = null;
    const move = (ev) => {
      const x = clamp((ev.clientX - rect.left) / rect.width);
      const y = clamp((ev.clientY - rect.top) / rect.height);
      box = [Math.min(start.x, x), Math.min(start.y, y), Math.max(start.x, x), Math.max(start.y, y)];
      Object.assign(draft.style, { left: `${box[0] * 100}%`, top: `${box[1] * 100}%`, width: `${(box[2] - box[0]) * 100}%`, height: `${(box[3] - box[1]) * 100}%` });
    };
    const up = async () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      if (!box) { draft.remove(); return; }
      const v = await formDialog({ title: 'Label this annotation', intro: 'Saved as a person-made annotation, with no confidence score.', fields: labelFields(ui.lastLabel ?? 'possible_litter'), submitLabel: 'Add annotation' });
      draft.remove();
      if (!v) return;
      const r = act({ type: 'ADD_ANNOTATION', observationId: ov.dataset.ov, bbox: box.map((n) => Math.round(n * 1000) / 1000), label: resolveLabel(v) });
      if (v.label !== '__custom') ui.lastLabel = v.label;
      if (reportResult(r, 'Annotation added. Review it to continue.')) { ui.drawing = false; ui.focusDet = r.data.detectionId; render(); }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  });
}

function bindSearch() {
  document.addEventListener('input', (e) => {
    if (e.target.id !== 'q') return;
    const q = e.target.value.trim().toLowerCase();
    const res = $('#qres');
    if (!q) { res.classList.remove('open'); res.innerHTML = ''; return; }
    const s = getState();
    const hits = [
      ...s.cases.filter((k) => `${k.ref} ${k.id} ${k.observationIds.map(reportRef).join(' ')} ${byId(s.zones, k.zoneId).name}`.toLowerCase().includes(q)).map((k) => ({ href: `#/cases/${k.id}`, label: `${k.ref} · ${byId(s.zones, k.zoneId).name} · ${CASE_STATUS_LABEL[k.status]}` })),
      ...s.observations.filter((o) => `${o.id} ${reportRef(o.id)} ${o.title}`.toLowerCase().includes(q)).map((o) => ({ href: `#/observations/${o.id}`, label: `${o.id} (${reportRef(o.id)}) · ${o.title}` })),
      ...s.zones.filter((z) => z.name.toLowerCase().includes(q)).map((z) => ({ href: '#/map', label: `Zone · ${z.name}` })),
    ].slice(0, 10);
    res.innerHTML = hits.length ? hits.map((h) => `<a href="${esc(h.href)}" role="option">${esc(h.label)}</a>`).join('') : '<div class="empty small">No matches</div>';
    res.classList.add('open');
  });
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.search')) $('#qres')?.classList.remove('open');
    if (e.target.closest('#qres a')) { $('#qres').classList.remove('open'); $('#q').value = ''; }
  });
}

function bind() {
  document.addEventListener('click', (e) => {
    const t = e.target;
    const user = currentUser(getState());
    if (t.closest('#bellBtn')) { ui.bellOpen = !ui.bellOpen; renderShell(getState()); return; }
    if (t.closest('#bellAll')) { markSeen(user?.id, notificationsFor(getState(), user).map((n) => n.id)); renderShell(getState()); return; }
    const note = t.closest('[data-note]');
    if (note) { markSeen(user?.id, [note.dataset.note]); ui.bellOpen = false; setTimeout(() => renderShell(getState())); }
    else if (ui.bellOpen && !t.closest('.bell-wrap')) { ui.bellOpen = false; renderShell(getState()); }
    const disabled = t.closest('[aria-disabled="true"]');
    if (disabled) { toast(disabled.dataset.why ?? 'Not available.', { error: true }); return; }
    const actionBtn = t.closest('[data-action]');
    if (actionBtn?.getAttribute('aria-disabled') === 'true') { toast(actionBtn.title || 'Your role cannot do this.', { error: true }); return; }
    if (actionBtn) { onAction(actionBtn); return; }
    const rev = t.closest('[data-review]');
    if (rev) { onReview(rev); return; }
    const box = t.closest('.box[data-det]');
    if (box) { ui.focusDet = box.dataset.det; render(); $(`[data-det-row="${CSS.escape(box.dataset.det)}"]`)?.scrollIntoView({ block: 'nearest' }); return; }
    const fd = t.closest('[data-feed]');
    if (fd && fd.dataset.feed) { e.preventDefault(); ui.feed = fd.dataset.feed; render(); return; }
    const cv = t.closest('[data-caseview]');
    if (cv) { ui.caseView = cv.dataset.caseview; render(); return; }
    const gl = t.closest('[data-gal]');
    if (gl) { ui.gal = gl.dataset.gal; render(); return; }
    const vw = t.closest('[data-view]');
    if (vw) { ui.view = vw.dataset.view; if (ui.view === 'original') ui.drawing = false; render(); return; }
    const of = t.closest('[data-obsfilter]');
    if (of) { ui.obsFilter = of.dataset.obsfilter; render(); return; }
    const osrc = e.target.closest('[data-obssource]');
    if (osrc) { ui.obsSource = osrc.dataset.obssource; render(); return; }
    const cf = t.closest('[data-casefilter]');
    if (cf) { ui.caseFilter = cf.dataset.casefilter; render(); return; }
    const sort = t.closest('[data-sort]');
    if (sort) { const k = sort.dataset.sort; ui.caseSort = { key: k, dir: ui.caseSort.key === k ? -ui.caseSort.dir : -1 }; render(); return; }
    const row = t.closest('tr[data-href]');
    if (row) { go(row.dataset.href); return; }
    if (t.id === 'signOutBtn') signOut();
    if (t.id === 'resetBtn') {
      formDialog({ title: 'Reset the scenario?', intro: 'This restores the starting Al Mirfa scenario in every open tab. Changes and uploaded photos will be removed.', fields: [], submitLabel: 'Reset', danger: true })
        .then((v) => { if (v) { reset(); try { const tr = JSON.parse(localStorage.getItem('dg-tour') ?? '{}'); localStorage.setItem('dg-tour', JSON.stringify({ open: !!tr.open, journey: tr.journey })); } catch { /* storage off */ } window.dispatchEvent(new CustomEvent('dg:tour', { detail: { open: false } })); ui.focusDet = null; ui.drawing = false; toast('Scenario reset.'); go('#/overview'); } });
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && ui.drawing) { ui.drawing = false; render(); }
    const row = e.target.closest?.('tr[data-href]');
    if (row && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); go(row.dataset.href); }
    if (e.key === '/' && !e.target.closest?.('input,textarea,select')) { e.preventDefault(); $('#q')?.focus(); }
    // Review shortcuts on Detections: J/K move, A accept, R reject, L relabel, F find objects.
    if (route().view === 'observations' && !e.target.closest?.('input,textarea,select,dialog') && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const rows = [...document.querySelectorAll('[data-det-row]')];
      if (!rows.length) return;
      const cur = Math.max(0, rows.findIndex((r) => r.dataset.detRow === ui.focusDet));
      const k = e.key.toLowerCase();
      if (k === 'j' || k === 'k') { e.preventDefault(); ui.focusDet = rows[(cur + (k === 'j' ? 1 : rows.length - 1)) % rows.length].dataset.detRow; render(); $(`[data-det-row="${ui.focusDet}"]`)?.scrollIntoView({ block: 'nearest' }); }
      const map = { a: 'accept', r: 'reject', l: 'relabel' };
      if (map[k]) {
        const target = ui.focusDet ?? rows.find((r) => r.querySelector('[data-review]'))?.dataset.detRow;
        const btn = $(`[data-det-row="${target}"] [data-review="${map[k]}"]`) ?? $(`[data-det-row="${target}"] [data-review]`);
        if (btn && btn.dataset.review === map[k]) { e.preventDefault(); ui.focusDet = target; btn.click(); }
      }
      if (k === 'f') $('[data-action="detect"]')?.click();
    }
  });
  document.addEventListener('change', (e) => {
    if (e.target.id === 'who') {
      const r = act({ type: 'SET_IDENTITY', userId: e.target.value });
      if (r.ok) { const u = currentUser(getState()); toast(`Now acting as ${u.name} (${getState().roles[u.role].label}).`); }
    } else if (e.target.id === 'atype') { ui.activityFilter = e.target.value; render(); }
    else if (e.target.id === 'showClosed') { ui.showClosed = e.target.checked; render(); }
    else if (e.target.dataset.layer) { ui.layers[e.target.dataset.layer] = e.target.checked; render(); }
    else if (e.target.matches('[data-lst]')) { ui.lst = e.target.value; render(); }
    else if (e.target.dataset.casefield) { ui[e.target.dataset.casefield] = e.target.value; render(); }
  });
  window.addEventListener('hashchange', () => { ui.focusDet = null; ui.drawing = false; render(); $('#main').scrollTop = 0; });
  bindDrawing();
  bindCopy();
  bindMediaFallback();
  bindLightbox();
  bindSearch();
}

await startAuth('console');
load();
bind();
subscribe(() => { render(); const m = takeNotice(); if (m) toast(m, { error: true }); });
render();
startAgent(render);
bindAgent(render);
setInterval(tickClock, 1000);
function paintSync() {
  const SYNC_TEXT = { shared: ['ok', 'Shared with all devices'], connecting: ['', 'Connecting'], offline: ['warn', 'Sync paused, retrying'], local: ['', 'This device only'] };
  const el = document.getElementById('syncPill');
  if (!el) return;
  const st = getSync();
  const [tone, text] = SYNC_TEXT[st.mode] ?? SYNC_TEXT.local;
  el.hidden = st.mode === 'local';
  el.className = `sync-pill ${tone}`;
  el.textContent = st.pending && st.mode !== 'local' ? `${text} · ${st.pending} to send` : text;
}
subscribeSync(paintSync);
setInterval(paintSync, 2000);
const n = takeNotice();
if (n) toast(n, { error: true });
