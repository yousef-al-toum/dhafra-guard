// Dhafra Guard Field: phone-first app for crew leads and field workers.
// Shares the same canonical state and domain rules as the desktop command
// centre (src/ui/persist.js + src/domain/*). Installable as a PWA (see sw.js).

import { load, getState, act, reset, subscribe, takeNotice, getSync, subscribeSync } from '../ui/persist.js';
import { html, raw, mount, $, fmtTime, fmtAgo, humanise } from '../ui/dom.js';
import { modeChip, statusChip, bandChip, evidenceViewer, assetMedia, mediaBoxStyle, ASSET_CLASS_LABEL, toast, formDialog, reportResult, compressImage, locationPanel, bindCopy, bindMediaFallback, placeLine, dueChip, seenIds, markSeen, fileMeta, bindLightbox } from '../ui/components.js';
import { createMap } from '../ui/map.js';
import { proposeRegions } from '../ui/detector.js';
import { mountNav, tripEstimate } from './nav.js';
import { startAuth, getAuth, signOut, lockedUserId } from '../ui/auth.js';
import { byId, currentUser, caseOfObservation, taskOfCase, REPORT_CATEGORIES, BLOCKER_KINDS } from '../domain/store.js';
import { can } from '../domain/permissions.js';
import { TASK_STATUSES, TASK_STATUS_LABEL, nextTaskStatus } from '../domain/lifecycle.js';
import { notificationsFor, dueStatus, accessWindowAt, accessWindowText } from '../domain/attention.js';
import { lockupHtml, markSvg } from '../brand/logo.js';
import { CAT_ICON } from '../brand/category-icons.js';

const FIELD_ROLES = ['FIELD_CREW_LEAD', 'FIELD_WORKER', 'PUBLIC_REPORTER'];
const isPublic = (s) => currentUser(s)?.role === 'PUBLIC_REPORTER';
const NEXT_LABEL = { accepted: 'Accept task', en_route: 'Leave for site', arrived: 'Arrived on site', in_progress: 'Start cleaning', completed: 'Mark work complete' };
/** A task that began as a satellite candidate: the crew checks what is there before anyone cleans. */
const satTask = (s, k) => byId(s.observations, k?.observationIds?.[0])?.sourceId === 'src_sentinel2';
const nextLabel = (s, k, next) => (next === 'in_progress' && satTask(s, k) ? 'Start the site check' : NEXT_LABEL[next]);
const STEP_HINT = {
  assigned: 'The command centre assigned this site to your crew.',
  accepted: 'Your crew lead accepted the task.',
  en_route: 'The crew is travelling to the site.',
  arrived: 'The crew is on site. Photos and quantities can be added.',
  in_progress: 'Clean-up under way.',
  completed: 'Work finished and sent for verification.',
};
const STILL = 'assets/media/stills/';
const ZONE_STILL = {
  zn_mirfa_public_beach: 'beach-tideline-a.jpg',
  zn_mirfa_corniche_west: 'corniche-a.jpg',
  zn_mirfa_east_flats: 'mangrove-edge-a.jpg',
};
const CLASS_LABEL = { AI_GENERATED_AERIAL: 'AI-generated aerial image', AI_GENERATED_ILLUSTRATION: 'AI-generated illustration', TEAM_CAPTURED: 'Photo taken in the field' };
const classLabel = (c) => ASSET_CLASS_LABEL[c] ?? CLASS_LABEL[c] ?? humanise(c);
const ROLE_LABEL = { FIELD_CREW_LEAD: 'Crew lead', FIELD_WORKER: 'Field worker' };

let busy = false;
let installPrompt = null;
let swState = 'off'; // off | registering | ready | unsupported
let cacheInfo = null;

/* ---------- icons (drawn for this app, 24px grid, stroke) ---------- */
const P = {
  home: '<path d="M3.5 10.5 12 4l8.5 6.5"/><path d="M5.5 9.5V20h13V9.5"/><path d="M10 20v-5h4v5"/>',
  tasks: '<rect x="4" y="3.5" width="16" height="17" rx="3"/><path d="m8 9 1.5 1.5L12 8"/><path d="M14 9.5h3"/><path d="m8 15 1.5 1.5L12 14"/><path d="M14 15.5h3"/>',
  report: '<path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z"/><path d="M12 7v4"/><path d="M12 13.6v.1"/>',
  user: '<circle cx="12" cy="8" r="3.8"/><path d="M4.5 20c1.2-3.6 4.1-5.5 7.5-5.5s6.3 1.9 7.5 5.5"/>',
  shield: '<path d="M12 3 5 6v5.5c0 4.3 3 7.9 7 9.5 4-1.6 7-5.2 7-9.5V6z"/><path d="m9 12 2.2 2.2L15.5 10"/>',
  sync: '<path d="M20 11a8 8 0 0 0-14.3-4.9L4 8"/><path d="M4 4v4h4"/><path d="M4 13a8 8 0 0 0 14.3 4.9L20 16"/><path d="M20 20v-4h-4"/>',
  back: '<path d="M15 5 8 12l7 7"/>',
  chev: '<path d="m9 5 7 7-7 7"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  bell: '<path d="M6 9a6 6 0 1 1 12 0c0 5 2 6.5 2 6.5H4S6 14 6 9"/><path d="M10 19a2 2 0 0 0 4 0"/>',
  pin: '<path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.4"/>',
  alert: '<path d="M12 4 2.8 19.5h18.4z"/><path d="M12 10v4.2"/><path d="M12 17v.1"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  copy: '<rect x="8.5" y="8.5" width="11" height="11" rx="2.5"/><path d="M15.5 8.5V6A1.5 1.5 0 0 0 14 4.5H6A1.5 1.5 0 0 0 4.5 6v8A1.5 1.5 0 0 0 6 15.5h2.5"/>',
  camera: '<path d="M4 8.5h3.2L9 6h6l1.8 2.5H20V19H4z"/><circle cx="12" cy="13.2" r="3.3"/>',
  download: '<path d="M12 4v11"/><path d="m7.5 10.5 4.5 4.5 4.5-4.5"/><path d="M5 19.5h14"/>',
  offline: '<path d="M3 3l18 18"/><path d="M8.5 8.8A9.8 9.8 0 0 0 4 11.5"/><path d="M20 11.5a9.8 9.8 0 0 0-6.6-2.9"/><path d="M7.5 15a6 6 0 0 1 6.7-1"/><path d="M12 19.2v.1"/>',
  truck: '<path d="M3 6.5h11v9H3z"/><path d="M14 9.5h3.8l3.2 3.5v2.5h-7"/><circle cx="7" cy="17.5" r="1.8"/><circle cx="17" cy="17.5" r="1.8"/>',
  bag: '<path d="M6 8h12l-1 12H7z"/><path d="M9 8V6.5a3 3 0 0 1 6 0V8"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>',
  hand: '<path d="M8 12V6.5a1.5 1.5 0 0 1 3 0V11"/><path d="M11 10.5V5a1.5 1.5 0 0 1 3 0v6"/><path d="M14 10.5V6.5a1.5 1.5 0 0 1 3 0V14c0 3.6-2.4 6.5-6 6.5-2.4 0-4-1.2-5.2-3.2L4 14.2a1.5 1.5 0 0 1 2.5-1.6L8 14"/>',
  wave: '<path d="M3 9c2-1.6 4-1.6 6 0s4 1.6 6 0 4-1.6 6 0"/><path d="M3 15c2-1.6 4-1.6 6 0s4 1.6 6 0 4-1.6 6 0"/>',
  leaf: '<path d="M5 19c0-8 5-13 14-14-1 9-6 14-14 14z"/><path d="M5 19 13 11"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/>',
  note: '<path d="M6 3.5h9l3 3V20.5H6z"/><path d="M9 10h6M9 13.5h6M9 17h4"/>',
  swap: '<path d="M7 4 4 7l3 3"/><path d="M4 7h13"/><path d="m17 20 3-3-3-3"/><path d="M20 17H7"/>',
  reset: '<path d="M4 12a8 8 0 1 0 2.4-5.7L4 8.5"/><path d="M4 4v4.5h4.5"/>',
  info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5"/><path d="M12 8v.1"/>',
  desk: '<rect x="3" y="4.5" width="18" height="12" rx="2"/><path d="M9 20h6M12 16.5V20"/>',
};
const icon = (name, cls = '') => raw(`<svg class="fx-ic ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name] ?? ''}</svg>`);

/* ---------- helpers ---------- */

// The scenario after-photo exists only for seeded scenes; a new report has none.
const hasDemoAfter = (s, obs) => { const b = obs && byId(s.assets, obs.evidenceAssetId); return Boolean(b && (b.phoneAfterSrc || b.afterSrc || b.scene)); };
function route() {
  const [, view = 'home', id = null] = (location.hash || '#/home').split('/');
  return { view: view || 'home', id };
}

function ensureFieldIdentity() {
  const s = getState();
  const u = currentUser(s);
  if (u && FIELD_ROLES.includes(u.role)) return;
  // Start as the crew lead with the most open work, so a first-time tester sees a task.
  const open = (crewId) => s.tasks.filter((t) => t.crewId === crewId && t.status !== 'completed').length;
  const leads = s.users.filter((x) => x.role === 'FIELD_CREW_LEAD');
  const best = leads.sort((a, b) => open(b.crewId) - open(a.crewId))[0];
  act({ type: 'SET_IDENTITY', userId: best && open(best.crewId) > 0 ? best.id : 'usr_lead_a' });
}

const firstName = (u) => String(u?.name ?? '').replace(/\s*\(.*\)\s*$/, '').split(' ')[0] || 'there';
const initials = (u) => firstName(u).slice(0, 1).toUpperCase();

function dubaiHour() {
  return Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dubai', hour: '2-digit', hour12: false }).format(new Date()));
}
function greeting() {
  const h = dubaiHour();
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}
function todayLabel() {
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dubai', weekday: 'long', day: 'numeric', month: 'long' }).format(new Date());
}

const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

function taskBits(s, t) {
  const k = byId(s.cases, t.caseId);
  const zone = byId(s.zones, k.zoneId);
  const crew = byId(s.crews, t.crewId);
  const obs = byId(s.observations, k.observationIds[0]);
  // Same start, end and travel model as the navigation screen, so the two never disagree.
  const start = crew ? crew.live?.coordinates ?? crew.base : null;
  const site = obs?.location?.coordinates ?? zone?.centre;
  const trip = start && site ? tripEstimate(start, site, () => render()) : null;
  const eta = trip?.totalMin ?? null;
  return { k, zone, crew, obs, eta, trip };
}

/** Picture for a case: the observation's own image when it has a path or upload, else a zone still. */
function heroMedia(s, obs, zone) {
  const a = obs ? byId(s.assets, obs.evidenceAssetId) : null;
  if (a?.src) return { src: a.src, prov: a.assetClass === 'TEAM_CAPTURED' ? 'Field photo' : a.kind === 'satellite_image' ? 'Satellite, Sentinel-2' : a.kind === 'aerial_image' ? '' : 'AI-generated image', alt: a.caption ?? `${zone?.name ?? 'Site'} image` };
  if (a?.kind === 'upload' && /^data:image\/(jpeg|png|webp);base64,/.test(a.dataUrl ?? '')) return { src: a.dataUrl, prov: a.capture === 'drone' ? 'Drone frame' : 'Field photo', alt: a.caption ?? 'Photo from the field report' };
  return { src: STILL + (ZONE_STILL[zone?.id] ?? 'coast-golden-a.jpg'), prov: '', alt: `Aerial view of ${zone?.name ?? 'the coast'} (AI-generated illustration)` };
}

function safetyFlags(s, k, zone, obs) {
  const flags = [];
  // Counted from now, on the same clock as the due time, so a passed window never reads as open.
  const win = zone ? accessWindowAt(s, zone.id) : null;
  if (win?.closed) flags.push({ ic: 'wave', t: 'Tide window passed', d: `${accessWindowText(win)} (illustrative forecast, not an official tide table). Check the real tide before going onto the flats.` });
  else if (win && win.closesInHours <= 12) flags.push({ ic: 'wave', t: 'Short tide window', d: `${accessWindowText(win)} (illustrative forecast, not an official tide table). Plan to be off the flats before the tide returns.` });
  if (zone?.habitatSensitivity >= 0.7) flags.push({ ic: 'leaf', t: 'Sensitive habitat', d: 'Stay on firm sand and marked tracks. Do not drive on vegetation or disturb nesting birds.' });
  const labels = s.detections.filter((d) => d.observationId === obs?.id && d.reviewStatus !== 'rejected').map((d) => d.label);
  const text = `${obs?.title ?? ''} ${obs?.notes ?? ''} ${labels.join(' ')}`.toLowerCase();
  if (/drum|cylinder|barrel|oil|chemical|medical|syringe/.test(text)) flags.push({ ic: 'alert', t: 'Possible hazardous item', d: 'Do not open or move drums or unknown containers. Photograph from a distance and tell the command centre.' });
  if (labels.some((l) => /\b(nets?|line|rope)\b/i.test(l)) || /\bnets?\b|fishing line|rope/.test(text)) flags.push({ ic: 'hand', t: 'Net or line fragments', d: 'Wear cut-resistant gloves. Cut tangled line free rather than pulling it.' });
  return flags;
}

/* ---------- media (works before and after components.js learns about image paths) ---------- */
const UNSUPPORTED = 'Unsupported media';
function media(a) {
  const m = assetMedia(a);
  if (a?.src && String(m.value ?? '').includes(UNSUPPORTED)) return html`<img src="${a.src}" alt="${a.caption ?? 'Site image'}" loading="lazy">`;
  return m;
}
function beforeViewer(s, obs) {
  const a = byId(s.assets, obs.evidenceAssetId);
  const v = evidenceViewer(s, obs, { overlay: true, onlyAccepted: true });
  if (!a?.src || !String(v.value ?? '').includes(UNSUPPORTED)) return v;
  return html`<div class="evidence"><div class="media">${media(a)}</div>
    <div class="evidence-bar"><span class="disclose">${classLabel(a.assetClass)}</span><span>Not a photograph of a real incident.</span></div></div>`;
}

/* ---------- shell ---------- */
function appBar(s, { title = null, back = null } = {}) {
  const user = currentUser(s);
  const crew = byId(s.crews, user?.crewId);
  const shift = crew ? (crew.onShift ? 'On shift' : 'Off shift') : 'No crew';
  const left = back
    ? html`<a class="fx-iconbtn" href="${back}" aria-label="Back">${icon('back')}</a><h1 class="fx-bar-title">${title}</h1>`
    : title ? html`<h1 class="fx-bar-title root">${title}</h1>`
    : html`<a class="fx-brand" href="#/home" aria-label="Dhafra Guard Field home">${raw(lockupHtml({ size: 30, sub: 'Field' }))}</a>`;
  const notes = notificationsFor(s, user);
  const seen = seenIds(user?.id);
  const unread = notes.filter((n) => !seen.has(n.id)).length;
  return html`<header class="fx-bar">
    <div class="fx-bar-in">${left}
      ${fromPoster(s) ? '' : html`<a class="fx-iconbtn fx-bell" href="#/inbox" aria-label="Inbox, ${unread} unread">${icon('bell')}${unread ? html`<b class="fx-bell-n">${unread}</b>` : ''}</a>
      <a class="fx-crew ${crew?.onShift ? 'on' : ''}" href="#/profile" title="${user?.name ?? ''}">
        <span class="fx-avatar" aria-hidden="true">${initials(user)}</span>
        <span class="fx-crew-txt"><b>${crew ? crew.name.replace(/\s*\(.*\)/, '') : user?.role === 'PUBLIC_REPORTER' ? user.name : 'No crew'}</b><span><i class="fx-dot"></i>${user?.role === 'PUBLIC_REPORTER' ? 'Public reporter' : shift}</span></span>
      </a>`}
    </div>
    ${navigator.onLine ? '' : html`<div class="fx-offline" role="status">${icon('offline')}<span>Offline: changes are saved on this device</span></div>`}
  </header>`;
}

function tabBar(view) {
  const tab = (key, label, ic, href, on) => html`<a class="fx-tab ${on ? 'on' : ''}" href="${href}" ${raw(on ? 'aria-current="page"' : '')}>${icon(ic)}<span>${label}</span></a>`;
  return html`<nav class="fx-tabs" aria-label="Main">
    <div class="fx-tabs-in">
      ${tab('home', 'Home', 'home', '#/home', ['home', 'safety', 'sync'].includes(view))}
      ${isPublic(getState()) ? tab('reports', 'My reports', 'note', '#/reports', ['reports', 'receipt'].includes(view)) : tab('tasks', 'Tasks', 'tasks', '#/tasks', ['tasks', 'task'].includes(view))}
      ${tab('report', 'Report', 'report', '#/report', view === 'report')}
      ${tab('profile', 'Profile', 'user', '#/profile', view === 'profile')}
    </div>
  </nav>`;
}

/* ---------- Home ---------- */
function viewPublicHome(s) {
  const user = currentUser(s);
  const mine = s.observations.filter((o) => o.reportedById === user.id).slice().reverse();
  const closed = s.cases.filter((k) => k.status === 'CLOSED');
  return html`${appBar(s)}
  <main class="fx-main fx-g-home">
    <section class="fx-g-hero">
      <img class="fx-g-hero-img" src="${STILL}mugheirah-bay-sunrise.jpg" alt="The Al Dhafra coast at sunrise">
      <div class="fx-g-glass">
        <span class="fx-g-kicker">${icon('pin', 'sm')} Al Mirfa coast</span>
        <h2>Seen litter or a lost net?</h2>
        <p>Send a photo and the place. The coastal team checks every report and you can follow it to a verified clean-up.</p>
        <a class="fx-btn fx-g-cta" href="#/report">${icon('camera')} Report an issue</a>
      </div>
    </section>

    <section class="fx-g-sec" aria-labelledby="mineH">
      <div class="fx-g-head"><h3 id="mineH">My reports</h3>${mine.length ? html`<a href="#/reports">All ${icon('chev', 'sm')}</a>` : ''}</div>
      ${mine.length ? html`<div class="fx-g-row">${mine.slice(0, 3).map((o) => { const st = reportStatus(s, o); const m = heroMedia(s, o, byId(s.zones, o.zoneId)); return html`<a class="fx-g-rep tone-${st.tone}" href="#/receipt/${o.id}">
          <img src="${m.src}" alt="" loading="lazy"><span class="fx-g-rep-txt"><b>${SHORT_CAT[o.category] ?? o.title}</b><span>${st.text}</span></span></a>`; })}</div>`
        : html`<p class="fx-g-empty">Nothing sent yet. Your reports and what happens to them appear here.</p>`}
    </section>

    ${closed.length ? html`<section class="fx-g-impact">${icon('check')}<div><b>${closed.length} ${closed.length === 1 ? 'site' : 'sites'} verified clean</b><span>Each closed only after an after photo or a drone re-check. Demo scenario.</span></div></section>` : ''}

    <p class="fx-g-safe">${icon('shield', 'sm')}<span>Stay off soft mud and away from wildlife. Do not touch drums, oil or unknown containers: report them instead.</span></p>
  </main>`;
}

function viewHome(s) {
  if (isPublic(s)) return viewPublicHome(s);
  const user = currentUser(s);
  const crew = byId(s.crews, user.crewId);
  const mine = s.tasks.filter((t) => t.crewId === user.crewId);
  const active = mine.filter((t) => t.status !== 'completed');
  // Next up: the task due soonest; work already started wins a tie.
  const dueMs = (t) => Date.parse(byId(s.cases, t.caseId)?.dueAt ?? '') || Infinity;
  const next = [...active].sort((a, b) => (dueMs(a) - dueMs(b)) || (TASK_STATUSES.indexOf(b.status) - TASK_STATUSES.indexOf(a.status)))[0];
  const members = crew?.members ?? s.users.filter((u) => u.crewId === user.crewId);

  const tile = (href, ic, label, sub, badge, tone = '') => html`<a class="fx-tile ${tone}" href="${href}">
      <span class="fx-tile-ic">${icon(ic)}</span>${badge ? html`<span class="fx-badge">${badge}</span>` : ''}
      <b>${label}</b><span>${sub}</span></a>`;

  return html`${appBar(s)}
  <main class="fx-main">
    <section class="fx-hello">
      <div class="fx-hello-txt">
        <span class="fx-date">${todayLabel()}</span>
        <h2>${greeting()}, ${firstName(user)}</h2>
        <p>${ROLE_LABEL[user.role] ?? s.roles[user.role]?.short} · ${crew?.name ?? 'No crew'} · ${members.length} ${members.length === 1 ? 'member' : 'members'}</p>
      </div>
      <span class="fx-shift ${crew?.onShift ? 'on' : ''}"><i class="fx-dot"></i>${crew?.onShift ? 'Crew on shift' : 'Crew off shift'}</span>
    </section>

    <section class="fx-card fx-today ${next ? 'has-next' : ''}" aria-labelledby="todayH">
      <div class="fx-card-head"><h3 id="todayH">${next ? 'Your next task' : 'Today'}</h3>${active.length > 1 ? html`<a href="#/tasks">${active.length} open ${icon('chev', 'sm')}</a>` : ''}</div>
      ${next ? nextUp(s, next) : html`<div class="fx-quiet">${icon('check')}<span>No open tasks for your crew. New assignments from the command centre appear here.</span></div>`}
      ${next ? html`<a class="fx-btn fx-next-go" href="#/task/${next.id}">${next.status === 'assigned' ? 'Open and accept' : 'Continue this task'}</a>` : ''}
    </section>

    <div class="fx-tiles">
      ${tile('#/tasks', 'tasks', 'My tasks', active.length ? `${active.length} open` : 'Nothing open', active.length || '', 'navy')}
      ${tile('#/report', 'report', 'Report an issue', 'Three steps')}
    </div>

    ${installCard()}
  </main>`;
}

function nextUp(s, t) {
  const { k, zone, obs, eta } = taskBits(s, t);
  const m = heroMedia(s, obs, zone);
  const step = TASK_STATUSES.indexOf(t.status);
  return html`<a class="fx-next" href="#/task/${t.id}">
    <span class="fx-next-img"><img src="${m.src}" alt="" loading="lazy"></span>
    <span class="fx-next-txt"><span class="fx-kicker">Next up · ${k.ref}</span><b>${zone.name}</b>
      <span class="fx-progress" aria-label="Step ${fieldStepNo(t.status)} of ${STEPS_FIELD.length}"><i style="width:${Math.round((step / (TASK_STATUSES.length - 1)) * 100)}%"></i></span>
      <span class="fx-meta">${TASK_STATUS_LABEL[t.status]}${eta ? ` · about ${eta} min away` : ''}</span></span>
    ${icon('chev', 'fx-next-chev')}</a>`;
}

function installCard() {
  if (isStandalone()) return '';
  if (installPrompt) {
    return html`<section class="fx-install">${raw(markSvg({ size: 40, tone: 'light' }))}<div><b>Install Dhafra Field</b><span>Open it from your home screen. Works offline on this device.</span></div>
      <button type="button" class="fx-btn sm amber" data-install>Install</button></section>`;
  }
  if (isIos()) {
    return html`<section class="fx-install">${raw(markSvg({ size: 40, tone: 'light' }))}<div><b>Add to Home Screen</b><span>In Safari, tap Share, then Add to Home Screen.</span></div></section>`;
  }
  return '';
}

/* ---------- Tasks ---------- */
function taskCard(s, t) {
  const { k, zone, obs, eta } = taskBits(s, t);
  const m = heroMedia(s, obs, zone);
  return html`<a class="fx-task" href="#/task/${t.id}">
    <span class="fx-thumb"><img src="${m.src}" alt="" loading="lazy">${m.prov === 'Field photo' ? html`<span class="prov">Photo</span>` : ''}</span>
    <span class="fx-task-body">
      <span class="fx-row"><b class="fx-ref">${k.ref}</b>${bandChip(k.priority)}${dueChip(k, { title: false })}</span>
      <b class="fx-zone">${zone.name}</b>
      <span class="fx-obs">${obs?.title ?? ''}</span>
      <span class="fx-row fx-meta">${statusChip(t.status, TASK_STATUS_LABEL[t.status])}${eta ? html`<span class="fx-eta">${icon('truck', 'sm')}~${eta} min</span>` : ''}<span>${fmtAgo(t.assignedAt)}</span></span>
    </span></a>`;
}

function viewTasks(s, filter) {
  const user = currentUser(s);
  const crew = byId(s.crews, user.crewId);
  const mine = s.tasks.filter((t) => t.crewId === user.crewId);
  const active = mine.filter((t) => t.status !== 'completed');
  const done = mine.filter((t) => t.status === 'completed');
  // Soonest due first, so a high-priority task never hides below a low one.
  const dueOf = (t) => Date.parse(byId(s.cases, t.caseId)?.dueAt ?? '') || Infinity;
  active.sort((a, b) => dueOf(a) - dueOf(b));
  done.sort((a, b) => Date.parse(b.completedAt ?? b.assignedAt ?? 0) - Date.parse(a.completedAt ?? a.assignedAt ?? 0));
  const showDone = filter === 'done';
  const list = showDone ? done : active;
  return html`${appBar(s, { title: 'My tasks' })}
  <main class="fx-main">
    <div class="fx-seg" role="tablist" aria-label="Task filter">
      <a role="tab" href="#/tasks" aria-selected="${String(!showDone)}" class="${showDone ? '' : 'on'}">Active <span>${active.length}</span></a>
      <a role="tab" href="#/tasks/done" aria-selected="${String(showDone)}" class="${showDone ? 'on' : ''}">Completed <span>${done.length}</span></a>
    </div>
    ${list.length ? html`<div class="fx-list">${list.map((t) => taskCard(s, t))}</div>`
      : html`<div class="fx-empty">${icon(showDone ? 'check' : 'tasks')}<b>${showDone ? 'No completed tasks yet.' : 'No active tasks.'}</b>
        <span>${showDone ? 'Finished work appears here while it waits for verification.' : `New assignments for ${crew?.name ?? 'your crew'} from the command centre appear here.`}</span></div>`}
    <a class="fx-btn ghost" href="#/report">${icon('report')} Report an issue</a>
  </main>`;
}

/* ---------- Task detail ---------- */
function viewTask(s, id) {
  const t = byId(s.tasks, id);
  if (!t) {
    return html`${appBar(s, { title: 'Task', back: '#/tasks' })}<main class="fx-main"><div class="fx-empty">${icon('info')}<b>Task not found.</b><a href="#/tasks">Back to my tasks</a></div></main>`;
  }
  const user = currentUser(s);
  const { k, zone, obs, eta, trip } = taskBits(s, t);
  const mineCrew = user.crewId === t.crewId;
  const next = nextTaskStatus(t.status);
  const progress = can(user, 'PROGRESS_TASK', s.roles);
  const canEvidence = mineCrew && can(user, 'ADD_FIELD_EVIDENCE', s.roles).ok && ['arrived', 'in_progress'].includes(t.status);
  const after = t.afterAssetIds.map((aid) => byId(s.assets, aid)).filter(Boolean);
  const idx = TASK_STATUSES.indexOf(t.status);
  const m = heroMedia(s, obs, zone);
  const flags = safetyFlags(s, k, zone, obs);
  const stamp = (st) => (st === 'assigned' ? t.assignedAt : t[`${st}At`]);

  let action;
  if (!mineCrew) action = html`<div class="fx-why">${icon('info')}<span>This task belongs to another crew.</span></div>`;
  else if (next && progress.ok) {
    action = html`${next === 'completed' && (t.kind === 'sampling' ? !t.samples : !after.length) ? html`<div class="fx-hint">${icon(t.kind === 'sampling' ? 'note' : 'camera', 'sm')}${t.kind === 'sampling' ? 'Record the samples first, or you will be asked why none could be taken.' : 'Add an after photo first, or you will be asked why it is not possible.'}</div>` : ''}
      <button type="button" class="fx-btn" data-next="${next}">${nextLabel(s, k, next)}</button>`;
  } else if (next) action = html`<div class="fx-why">${icon('info')}<span>${progress.reason} Your crew lead moves the task forward; you can still add photos and quantities on site.</span></div>`;
  else action = html`<div class="fx-done">${icon('check')}<span>Work completed ${fmtTime(t.completedAt)}. ${k.status === 'CLOSED' ? `Verified: ${humanise(k.outcome)}.` : 'Waiting for the reviewer to verify.'}</span></div>`;

  const coords = obs?.location?.coordinates;

  return html`${appBar(s, { title: k.ref, back: '#/tasks' })}
  <main class="fx-main has-action">
    <section class="fx-hero">
      <img src="${m.src}" alt="${m.alt}">
      ${m.prov === 'Field photo' ? html`<span class="prov">Field photo</span>` : ''}
      <div class="fx-hero-txt"><span class="fx-row">${bandChip(k.priority)}${statusChip(t.status, TASK_STATUS_LABEL[t.status])}</span>
        <h2>${zone.name}</h2><p>${obs?.title ?? ''}</p></div>
    </section>

    ${taskStepper(s, t, k, after)}

    <dl class="fx-facts">
      <div>${icon('truck')}<dt>Travel</dt><dd>${eta ? html`~${eta} min${trip.routed ? html`<small>${trip.walkMin ? `${trip.driveMin} min drive + ${trip.walkMin} min on foot` : 'drive'}, road route</small>` : html`<small>rough drive estimate</small>`}` : 'Unknown'}</dd></div>
      <div>${icon('clock')}<dt>Due</dt><dd>${k.dueAt ? html`${dueStatus(k).text}<small>${k.dueReason ?? ''}</small>` : fmtAgo(t.assignedAt)}</dd></div>
      <div>${icon('pin')}<dt>Location</dt><dd>${coords ? `${coords[1].toFixed(4)}, ${coords[0].toFixed(4)}` : 'Zone centre'}</dd></div>
    </dl>
    ${coords ? html`<section class="fx-card fx-loc" aria-labelledby="locH"><div class="fx-card-head"><h3 id="locH">${icon('pin', 'sm')} Go here</h3></div>${raw(locationPanel({ icon: obs.observationType === 'surface_sheen' ? 'oil' : obs.zoneId === 'zn_mirfa_east_flats' ? 'drum' : 'litter', coord: coords, uncertaintyM: obs.location.uncertaintyM, precision: obs.location.precision, zoneName: zone.name, mapId: 'fxLocMap' }))}
      ${mineCrew ? html`<a class="fx-btn nav-start" href="#/nav/${t.id}">${icon('pin')} Navigate in the app</a>` : ''}
      </section>` : ''}

    ${t.returnedReason && t.status === 'in_progress' ? html`<div class="fx-alert warn">${icon('alert')}<div><b>Returned by the reviewer</b><span>${t.returnedReason}</span></div></div>` : ''}

    ${flags.length ? html`<section class="fx-card fx-safety" aria-labelledby="safeH"><div class="fx-card-head"><h3 id="safeH">${icon('shield', 'sm')} Safety for this site</h3><a href="#/safety">Guidance ${icon('chev', 'sm')}</a></div>
      <ul>${flags.map((f) => html`<li>${icon(f.ic)}<div><b>${f.t}</b><span>${f.d}</span></div></li>`)}</ul></section>` : ''}

    <details class="fx-card fx-fold">
      <summary class="fx-card-head"><h3>Progress and times</h3><span class="fx-step-count">${t.status === 'completed' ? 'Done' : `Step ${fieldStepNo(t.status)} of ${STEPS_FIELD.length}`}</span></summary>
      <ol class="fx-timeline">${TASK_STATUSES.map((st, i) => {
        const state = i < idx ? 'done' : i === idx ? (st === 'completed' ? 'done' : 'now') : 'todo';
        const at = stamp(st);
        return html`<li class="${state}" ${raw(i === idx ? 'aria-current="step"' : '')}>
          <span class="fx-node">${state === 'done' ? icon('check') : html`<i>${i + 1}</i>`}</span>
          <div><b>${TASK_STATUS_LABEL[st]}</b>${state !== 'todo' && at ? html`<time>${fmtTime(at)}</time>` : ''}
          ${i === idx ? html`<span class="fx-step-hint">${STEP_HINT[st]}</span>` : ''}</div></li>`;
      })}</ol>
    </details>

    <section class="fx-card" aria-labelledby="evH">
      <div class="fx-card-head"><h3 id="evH">Before and after</h3></div>
      <div class="fx-ba">
        <figure><figcaption><span class="fx-tag">Before</span>What was reported</figcaption>
          ${obs ? beforeViewer(s, obs) : ''}
          <div class="fx-meta">${obs?.sourceId === 'src_sentinel2' ? 'Satellite image, latest pass. The box marks the flagged area; 10 m pixels cannot show objects.' : 'Boxes show reviewed litter.'} ${obs ? modeChip(obs.sourceMode) : ''}</div></figure>
        <figure><figcaption><span class="fx-tag after">After</span>${after.length ? `${after.length} item${after.length === 1 ? '' : 's'} added` : 'No after photo yet'}</figcaption>
          ${after.length ? html`<div class="fx-thumbs">${after.map((a) => html`<div class="fx-after"><div class="evidence"><div class="media ${a.kind === 'synthetic_scene' ? 'scene' : ''}" style="${mediaBoxStyle(a)}">${media(a)}</div></div>
            <span class="fx-meta">${classLabel(a.assetClass)} · ${fmtTime(a.capturedAt)}</span>${placeLine(a) ? html`<span class="fx-place ${placeLine(a).tone}">${icon('pin', 'sm')}${placeLine(a).text}</span>` : ''}</div>`)}</div>`
            : html`<div class="fx-placeholder">${icon('camera')}<span>${mineCrew ? 'Add an after photo once the crew has arrived on site.' : 'No after evidence yet.'}</span></div>`}
        </figure>
      </div>
      ${canEvidence ? html`<label class="fx-btn ghost" for="photo">${icon('camera')} Take or attach after photo</label>
        <input id="photo" type="file" accept="image/jpeg,image/png,image/webp" capture="environment" class="sr-only" data-task="${t.id}">
        ${t.kind === 'sampling' || !hasDemoAfter(s, obs) ? '' : html`<button type="button" class="fx-link" data-demo-after="${t.id}">No camera? Use the scenario phone photo</button>`}` : ''}
    </section>

    ${t.kind === 'sampling' ? html`<section class="fx-card fx-samples" aria-labelledby="smH">
      <div class="fx-card-head"><h3 id="smH">${icon('note', 'sm')} Water samples</h3></div>
      <p class="fx-fine">Candidate sheen only: take samples, do not start a clean-up. The lab result decides what happens next.</p>
      ${t.samples ? html`<div class="fx-q">${icon('check')}<div><b>${t.samples.bottles} bottle${t.samples.bottles === 1 ? '' : 's'} · ${t.samples.ids.join(', ')}</b><span class="fx-meta">${t.samples.lab} · ${fmtTime(t.samples.takenAt)}</span></div></div>` : html`<p class="fx-meta">No samples recorded yet.</p>`}
      ${canEvidence ? html`<button type="button" class="fx-btn ghost" data-samples="${t.id}">${t.samples ? 'Update samples' : 'Record samples'}</button>` : ''}
    </section>` : ''}
    <section class="fx-card" aria-labelledby="qH" ${t.kind === 'sampling' ? 'hidden' : ''}>
      <div class="fx-card-head"><h3 id="qH">Quantity removed${satTask(s, k) ? ', if any' : ''}</h3></div>
      ${t.quantity ? html`<div class="fx-q">${icon('bag')}<div><b>${t.quantity.bags} bag${t.quantity.bags === 1 ? '' : 's'}${t.quantity.weightKg !== null ? ` · ${t.quantity.weightKg} kg` : ''}</b>
        <span class="fx-meta">${t.quantity.method === 'estimated' ? 'Estimate, not measured' : humanise(t.quantity.method)} ${modeChip(t.quantity.mode)}</span></div></div>` : html`<p class="fx-meta">Not recorded yet.</p>`}
      ${canEvidence ? html`<button type="button" class="fx-btn ghost" data-qty="${t.id}">${t.quantity ? 'Update quantity' : 'Record quantity'}</button>` : ''}
    </section>

    <section class="fx-card" aria-labelledby="nH">
      <div class="fx-card-head"><h3 id="nH">Notes</h3></div>
      <div class="fx-notes">
        <div>${icon('note')}<div><b>From the report</b><span>${obs?.notes || 'No notes on the report.'}</span></div></div>
        ${t.completionException ? html`<div>${icon('info')}<div><b>Completed without an after photo</b><span>${t.completionException}</span></div></div>` : ''}
        ${(t.notes ?? (t.fieldNotes ? [{ text: t.fieldNotes }] : [])).map((n) => html`<div>${icon('user')}<div><b>${n.by ? `${byId(s.users, n.by)?.name ?? 'Crew'} · ${fmtTime(n.at)}` : 'Field note'}</b><span>${n.text}</span></div></div>`)}
      </div>
      ${t.blocker ? html`<div class="fx-block open">${icon('info')}<div><b>Waiting for the supervisor: ${BLOCKER_KINDS[t.blocker.kind]}</b><span>${t.blocker.note} · ${fmtTime(t.blocker.at)}</span></div></div>` : t.lastAnswer ? html`<div class="fx-block">${icon('user')}<div><b>Supervisor: ${byId(s.users, t.lastAnswer.answeredBy)?.name ?? ''} · ${fmtTime(t.lastAnswer.answeredAt)}</b><span>${t.lastAnswer.answer}</span></div></div>` : ''}
      ${mineCrew ? html`<div class="fx-row2"><button type="button" class="fx-btn ghost" data-note-task="${t.id}">${icon('note')} Add a note</button>${t.status !== 'completed' && !t.blocker ? html`<button type="button" class="fx-btn ghost warn" data-block-task="${t.id}">${icon('info')} Report a problem</button>` : ''}</div>` : ''}
    </section>
  </main>
  <div class="fx-action" role="region" aria-label="Task action"><div class="fx-action-in">${action}</div></div>`;
}

/* ---------- Report ---------- */
// Report in three quick steps: what (one tap), details (dropdown, amount, photo), where and send.
// Tester feedback: the single long form with many chips felt cluttered.
const SUBTYPES = {
  litter: ['Plastic bottles and bags', 'Food packaging', 'Dumped waste pile', 'Other litter'],
  fishing_gear: ['Tangled fishing net', 'Rope and floats', 'Other fishing gear'],
  hazard: ['Drum or container', 'Broken glass or sharps', 'Chemical smell or spill'],
  oil_sheen: ['Oil sheen on the water', 'Tar balls on the sand'],
  wildlife: ['Injured bird', 'Injured or stranded turtle or dugong', 'Dead animal on the beach'],
  other: ['Something else on the coast'],
};
// The beach poster's words, in the poster's order, then Hazard and Other.
const SHORT_CAT = { litter: 'Litter', fishing_gear: 'Lost net', oil_sheen: 'Oil sheen', wildlife: 'Injured animal', hazard: 'Hazard', other: 'Other' };
const CAT_ORDER = ['litter', 'fishing_gear', 'oil_sheen', 'wildlife', 'hazard', 'other'];
// Size choices that fit what was seen. Values are the store's amount scale (priority extent).
const SIZE_PICK = {
  fishing_gear: [['few', 'Small piece'], ['1-3', 'About an arm\u2019s length'], ['10+', 'Large or heavy']],
  oil_sheen: [['1-3', 'A patch'], ['10+', 'A long streak']],
  default: [['few', 'A few items'], ['1-3', '1 to 3 bags'], ['10+', 'A lot']],
};
const ALIVE_PICK = [['yes', 'Yes'], ['no', 'No'], ['unsure', 'Not sure']];
function sizeFieldset(cat) {
  if (!cat) return '';
  if (cat === 'wildlife') return `<fieldset class="fx-amt"><legend>Is it alive?</legend>${ALIVE_PICK.map(([v, l]) => `<label><input type="radio" name="alive" value="${v}"><span>${l}</span></label>`).join('')}</fieldset>`;
  const opts = SIZE_PICK[cat] ?? SIZE_PICK.default;
  return `<fieldset class="fx-amt" style="grid-template-columns:repeat(${opts.length},1fr)"><legend>How big?</legend>${opts.map(([v, l]) => `<label><input type="radio" name="amount" value="${v}"><span>${l}</span></label>`).join('')}</fieldset>`;
}
let reportStep = 1;
let reportLocated = false;
// Zone from a poster QR code (field.html?at=<zone>): the report already knows where it is.
const scanZoneId = new URLSearchParams(location.search).get('at');
// On demo day the code on the big screen adds stage=1.
const onStage = new URLSearchParams(location.search).get('stage') === '1';
// A visitor who came from a poster code sees no bell, profile or tabs: just the report.
const fromPoster = (s) => Boolean(scanZoneId) && isPublic(s);
const scanZone = (s) => (scanZoneId ? byId(s.zones, scanZoneId) : null);
if (scanZoneId && !location.hash) history.replaceState(null, '', `${location.pathname}${location.search}#/report`);
const subOptions = (cat) => (SUBTYPES[cat] ?? SUBTYPES.other).map((t) => `<option value="${t}">${t}</option>`).join('');
function viewReport(s) {
  const step = reportStep;
  const on = (n) => (n <= step ? 'on' : '');
  return html`${appBar(s, { title: 'New report' })}
  <main class="fx-main">
    <ol class="fx-steps" aria-label="Report steps"><li class="${on(1)}"><i>1</i>What</li><li class="${on(2)}"><i>2</i>Details</li><li class="${on(3)}"><i>3</i>Where</li></ol>
    <form id="reportForm" class="fx-card fx-form fx-wiz" novalidate>
      <section data-panel="1" ${raw(step === 1 ? '' : 'hidden')}>
        <label class="fx-file fx-file-big fx-photo-first">${icon('camera')}<span><b>Start with a photo</b><span>The phone suggests what it is. Your photo stays with this report only.</span></span><input name="photo" type="file" accept="image/jpeg,image/png,image/webp" capture="environment"></label>
        <p class="fx-ai" id="aiHint" hidden aria-live="polite"></p>
        <h2 class="fx-wiz-h">What did you see?</h2>
        <div class="fx-cat-grid" role="radiogroup" aria-label="What did you see?">${CAT_ORDER.map((key) => html`<label class="fx-cat-tile" data-pick-cat="${key}"><input type="radio" name="category" value="${key}"><span>${raw(`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${CAT_ICON[key]}</svg>`)}<b>${SHORT_CAT[key]}</b></span></label>`)}</div>
      </section>
      <section data-panel="2" ${raw(step === 2 ? '' : 'hidden')}>
        <div class="fx-wiz-picked"><span id="pickedCat"></span><button type="button" class="fx-link" data-step="1">Change</button></div>
        <div class="fx-wiz-photo" id="photoNote" hidden>${icon('camera', 'sm')}<span id="photoNoteTxt"></span><button type="button" class="fx-link" data-step="1">Change</button></div>
        <label>Which one?<select name="title" id="titleSel">${raw(subOptions('litter'))}</select></label>
        <div id="sizeBox"></div>
        <button type="button" class="fx-btn" data-step="3" id="detailsNext" disabled>Next</button>
      </section>
      <section data-panel="3" ${raw(step === 3 ? '' : 'hidden')}>
        <div class="fx-where">${icon('pin')}<span><b id="locateMsg" aria-live="polite">${scanZone(s) ? `At ${scanZone(s).name}` : 'Finding your location…'}</b><span id="locateSub">${scanZone(s) ? 'From the code you scanned. Change it below if you moved.' : 'The nearest zone is picked for you.'}</span></span></div>
        <input type="hidden" name="useGps" value="${scanZone(s) ? '' : 'on'}">
        <details class="fx-more" id="zoneMore"><summary>Not the right place?</summary><label>Zone<select name="zoneId">${s.zones.filter((z) => !z.satelliteOnly).map((z) => html`<option value="${z.id}" ${raw(z.id === scanZoneId ? 'selected' : '')}>${z.name}</option>`)}</select></label></details>
        <details class="fx-more"><summary>Add a note (optional)</summary><label class="fx-sr-label">Note<textarea name="note" rows="3" maxlength="2000" placeholder="Size, access, anything the reviewer should know"></textarea></label></details>
        <label class="fx-check fx-consent"><input type="checkbox" name="consent" required aria-describedby="consentErr"><span><b id="consentText">The coastal team may use this report and its location</b><span>Only for this report.<span id="consentPhoto" hidden> Avoid faces and car plates in the photo.</span></span></span></label>
        <p class="fx-err" id="consentErr" role="alert" hidden>Tick the box to send. It lets the team use what you shared, only for this report.</p>
        <button class="fx-btn" type="submit">Send report</button>
        <p class="fx-fine">You get a receipt and can follow it under My reports.</p>
      </section>
    </form>
  </main>`;
}
function setReportCategory(cat) {
  const form = $('#reportForm'); if (!form) return;
  const r = form.querySelector(`[name=category][value="${cat}"]`); if (r) r.checked = true;
  const sel = $('#titleSel'); const keep = sel?.value;
  if (sel) { sel.innerHTML = subOptions(cat); if ([...sel.options].some((o) => o.value === keep)) sel.value = keep; }
  const pc = $('#pickedCat'); if (pc) pc.textContent = SHORT_CAT[cat] ?? 'Other';
  const box = $('#sizeBox'); if (box && box.dataset.cat !== cat) { box.innerHTML = sizeFieldset(cat); box.dataset.cat = cat; }
  syncDetailsNext();
}
/** The consent line names only what is actually attached. */
function syncConsentText() {
  const has = Boolean($('#reportForm [name=photo]')?.files?.length);
  const b = $('#consentText'); if (b) b.textContent = has ? 'The coastal team may use this photo, report and location' : 'The coastal team may use this report and its location';
  const p = $('#consentPhoto'); if (p) p.hidden = !has;
}
/** Step 2's Next waits until a size (or, for an animal, alive or not) is chosen. */
function syncDetailsNext() {
  const f = $('#reportForm'); const next = $('#detailsNext');
  if (f && next) next.disabled = !(f.querySelector('[name=amount]:checked') || f.querySelector('[name=alive]:checked'));
}
function goReportStep(n) {
  reportStep = n;
  document.querySelectorAll('#reportForm [data-panel]').forEach((p) => { p.hidden = Number(p.dataset.panel) !== n; });
  document.querySelectorAll('.fx-steps li').forEach((li, i) => li.classList.toggle('on', i < n));
  window.scrollTo({ top: 0 });
  if (n === 3 && !reportLocated) locateForReport();
}
async function locateForReport() {
  const msg = $('#locateMsg'), sub = $('#locateSub');
  if (!msg || scanZone(getState())) return;
  msg.textContent = 'Finding your location…';
  const pos = await getPosition();
  if (!$('#locateMsg')) return;
  if (!pos) {
    // No GPS (off, denied or timed out): show the place chooser straight away, not behind a fold.
    msg.textContent = 'Location unavailable';
    sub.textContent = 'Location is off or not allowed. Choose the place below.';
    const form = $('#reportForm');
    if (form?.elements.useGps) form.elements.useGps.value = '';
    const more = $('#zoneMore');
    if (more) { more.open = true; more.querySelector('summary').textContent = 'Choose the place'; }
    return;
  }
  reportLocated = true;
  const near = nearestZone(getState(), pos.coordinates);
  if (near) $('#reportForm').elements.zoneId.value = near.zone.id;
  msg.textContent = near ? `Near ${near.zone.name}` : 'Location found';
  sub.textContent = `Accurate to about ${pos.uncertaintyM} m${near ? ` · ${near.m < 1000 ? `${near.m} m` : `${(near.m / 1000).toFixed(1)} km`} from the zone centre` : ''}`;
}
const severityFor = (cat, amount) => (['hazard', 'oil_sheen', 'wildlife'].includes(cat) ? 'high' : amount === '10+' ? 'medium' : 'low');

const SEVERITY = [['low', 'Low: tidy-up'], ['medium', 'Medium: needs a crew'], ['high', 'High: blocks access or harms wildlife'], ['danger', 'Dangerous: keep people away']];
const optLabel = (list, v) => list.find(([k]) => k === v)?.[1] ?? '';
function nearestZone(s, [lon, lat]) {
  let best = null, bestD = Infinity;
  for (const z of s.zones) {
    if (!z.centre) continue;
    const dx = (z.centre[0] - lon) * Math.cos((lat * Math.PI) / 180), dy = z.centre[1] - lat;
    const d = Math.hypot(dx, dy) * 111320;
    if (d < bestD) { bestD = d; best = z; }
  }
  return best ? { zone: best, m: Math.round(bestD) } : null;
}

/* ---------- Safety ---------- */
function viewSafety(s) {
  const items = [
    ['sun', 'Heat and water', 'Drink water every 20 minutes in the heat. Take shade breaks. Stop and tell your lead if you feel dizzy.'],
    ['hand', 'Gloves and sharp items', 'Wear gloves at all times. Use a picker for glass, needles and metal. Never reach into a bag by hand.'],
    ['alert', 'Do not touch hazardous items', 'Drums, gas cylinders, oil, medical waste or unknown containers: keep clear, photograph from a distance and report it.'],
    ['wave', 'Tides and soft ground', 'Check the access window before going onto the flats. Keep vehicles on firm tracks. Leave before the water turns.'],
    ['leaf', 'Sensitive habitat', 'Around mangroves and bird areas, walk on marked paths and keep noise down. Do not remove natural seaweed wrack.'],
    ['eye', 'Privacy', 'Photograph the litter, not people. Avoid faces and car plates.'],
  ];
  return html`${appBar(s, { title: 'Safety guidance', back: '#/home' })}
  <main class="fx-main">
    <p class="fx-lead">Read before going on site. Your supervisor's safety briefing comes first.</p>
    <div class="fx-guide">${items.map(([ic, t, d]) => html`<article class="fx-card fx-guide-item"><span class="fx-tile-ic">${icon(ic)}</span><div><h3>${t}</h3><p>${d}</p></div></article>`)}</div>
    <p class="fx-fine">General guidance written for this prototype. It is not an official safety standard.</p>
  </main>`;
}

/* ---------- Sync ---------- */
function viewSync(s) {
  const raw0 = localStorage.getItem('dhafra-guard.state.v1') ?? '';
  const kb = Math.round((raw0.length * 2) / 1024);
  const last = s.activity[s.activity.length - 1];
  const offlineReady = swState === 'ready' && !!navigator.serviceWorker?.controller;
  const sy = getSync();
  const row = (ic, label, value, tone = '') => html`<li class="${tone}">${icon(ic)}<div><b>${label}</b><span>${value}</span></div></li>`;
  return html`${appBar(s, { title: 'Sync status', back: '#/home' })}
  <main class="fx-main">
    <section class="fx-card fx-syncbox">
      <span class="fx-sync-ic ${navigator.onLine ? 'on' : ''}">${icon(navigator.onLine ? 'sync' : 'offline')}</span>
      <h2>${!navigator.onLine ? 'Offline: changes are saved on this device' : sy.mode === 'shared' ? 'Shared with the command centre' : sy.mode === 'offline' ? 'Sync paused, retrying' : 'Saved on this device'}</h2>
      <p>${sy.mode === 'shared' || sy.mode === 'offline' ? 'Every update you make goes to the shared scenario that the command centre, the wall and other phones read. If the connection drops, changes wait on this phone and are sent when it is back.' : 'This copy is not connected to the shared scenario, so updates stay in this browser.'}</p>
    </section>
    <ul class="fx-card fx-rows">
      ${row(navigator.onLine ? 'sync' : 'offline', 'Connection', navigator.onLine ? 'Online' : 'Offline', navigator.onLine ? 'ok' : 'warn')}
      ${row('download', 'App files', offlineReady ? `Ready to open offline${cacheInfo ? ` (${cacheInfo.entries} files saved)` : ''}` : swState === 'unsupported' ? 'Offline mode needs HTTPS or localhost' : 'Preparing offline copy. Reload once to finish.', offlineReady ? 'ok' : '')}
      ${row('sync', 'Shared scenario', sy.mode === 'shared' ? `Connected${sy.pending ? `, ${sy.pending} update${sy.pending === 1 ? '' : 's'} sending` : ', all updates sent'}` : sy.mode === 'offline' ? `Not reachable${sy.pending ? `, ${sy.pending} waiting to send` : ''}` : sy.mode === 'connecting' ? 'Connecting' : 'Not available on this address', sy.mode === 'shared' ? 'ok' : sy.mode === 'offline' ? 'warn' : '')}
      ${row('note', 'Data on this device', `${kb} KB of scenario data and photos`)}
      ${row('clock', 'Last change', last ? `${fmtAgo(last.at)}: ${last.summary}` : 'No changes yet')}
    </ul>
  </main>`;
}

/* ---------- Task stepper ---------- */
const STEPS_FIELD = [['accepted', 'Accept'], ['en_route', 'Travel'], ['arrived', 'On site'], ['in_progress', 'Work'], ['completed', 'Done']];
/** The step the crew is on, as the stepper shows it (a new task is on step 1, Accept). */
const fieldStepNo = (status) => Math.max(1, STEPS_FIELD.findIndex(([k]) => k === status) + 1);
function taskStepper(s, t, k, after) {
  const order = ['assigned', ...STEPS_FIELD.map(([st]) => st)];
  const at = order.indexOf(t.status);
  const sampling = t.kind === 'sampling';
  const sat = !sampling && satTask(s, k);
  const now = {
    assigned: 'Accept the task so the control room knows your crew has it.',
    accepted: sampling ? 'Load sample bottles, labels and the cool box, then leave for the site.' : sat ? 'Satellite area: take water, gloves and bags in case, then leave for the site.' : 'Load bags, gloves, pickers and water, then leave for the site.',
    en_route: 'Use Navigate in the app. Mark arrived once you are inside the site area.',
    arrived: sampling ? 'Check the water surface and start sampling.' : sat ? 'Check the site is safe, then find the flagged area and photograph what is there.' : 'Check the site is safe, then start cleaning.',
    in_progress: 'Finish the checklist below, then mark the work complete.',
    completed: k.status === 'CLOSED' ? 'Verified and closed. Thank you.' : 'Waiting for the reviewer to verify.',
  }[t.status];
  const checks = ['arrived', 'in_progress'].includes(t.status) ? (sampling
    ? [['Samples recorded', !!t.samples], ['Field note (optional)', (t.notes ?? []).length > 0]]
    : sat ? [['Site photo', after.length > 0], ['Note on what you found', (t.notes ?? []).length > 0], ['Quantity, if you removed anything', !!t.quantity]]
    : [['After photo', after.length > 0], ['Quantity recorded', !!t.quantity], ['Field note (optional)', (t.notes ?? []).length > 0]]) : [];
  return html`<section class="fx-card fx-stepper" aria-label="Task progress">
    <ol>${STEPS_FIELD.map(([st, label], i) => html`<li class="${i + 1 < at ? 'done' : i + 1 === at ? 'now' : ''}"><i>${i + 1 < at ? '✓' : i + 1}</i><span>${label}</span></li>`)}</ol>
    <p class="fx-now">${now}</p>
    ${checks.length ? html`<ul class="fx-checks">${checks.map(([l, ok]) => html`<li class="${ok ? 'ok' : ''}">${icon(ok ? 'check' : 'note', 'sm')}${l}</li>`)}</ul>` : ''}
  </section>`;
}

/* ---------- Navigation ---------- */
function viewNav(s, id) {
  const t = byId(s.tasks, id);
  return html`${appBar(s, { title: t ? `To ${byId(s.cases, t.caseId)?.ref ?? 'site'}` : 'Navigate', back: t ? `#/task/${id}` : '#/tasks' })}
  <main class="fx-main fx-nav">
    <div id="navMap" class="nav-map"></div>
    <div class="fx-g-sheet">
      <section class="fx-card nav-panel" id="navPanel"></section>
      <details class="fx-g-about"><summary>About this route</summary><p class="fx-fine">Road route from OpenStreetMap data, worked out on this phone. Not a traffic-aware route. Your position is shared with the command centre only while this screen is open.</p></details>
    </div>
  </main>`;
}

function startNav(s, id) {
  const t = byId(s.tasks, id);
  if (!t) return;
  const k = byId(s.cases, t.caseId);
  const o = byId(s.observations, k?.observationIds[0]);
  const crew = byId(s.crews, t.crewId);
  if (!o?.location || !crew) return;
  navTask = id;
  navStop = mountNav($('#app'), {
    start: crew.live?.coordinates ?? crew.base,
    site: o.location.coordinates,
    uncertaintyM: o.location.uncertaintyM,
    siteLabel: `${k.ref} · ${byId(s.zones, k.zoneId)?.name ?? ''}`,
    byBoat: o.observationType === 'surface_sheen',
    onPosition: (p) => act({ type: 'UPDATE_CREW_POSITION', coordinates: p.coordinates, accuracyM: p.accuracyM, source: p.source, taskId: id }),
    onArrive: (p) => arriveOrProgress(id, 'arrived', { coordinates: p.coordinates, accuracyM: p.accuracyM }),
    canArrive: () => byId(getState().tasks, id)?.status === 'en_route' && currentUser(getState())?.crewId === t.crewId,
  });
}

/* ---------- Report receipt and my reports ---------- */
function reportStatus(s, o) {
  const k = caseOfObservation(s, o.id);
  if (o.status === 'REJECTED') return { tone: 'muted', text: 'Closed without action', detail: o.rejectReason ?? 'The reviewer found nothing to act on.' };
  if (o.status === 'LINKED_DUPLICATE') return { tone: 'ok', text: 'Joined an existing case', detail: 'Someone already reported this spot.' };
  if (k?.status === 'CLOSED') return { tone: 'ok', text: k.kind === 'sampling' ? 'Lab result recorded' : 'Cleaned and verified', detail: `${k.ref} closed ${fmtAgo(k.closedAt)}.` };
  if (k) return { tone: 'info', text: `In case ${k.ref}`, detail: k.crewId ? `${byId(s.crews, k.crewId)?.name} is on it.` : 'Waiting for a crew.' };
  if (o.status === 'IN_REVIEW' || o.status === 'REVIEWED') return { tone: 'info', text: 'Being reviewed', detail: 'A coastal reviewer is looking at it.' };
  return { tone: 'info', text: 'Received', detail: 'Waiting for a coastal reviewer.' };
}

/** A reference a person can read aloud: the case number (DG-0005) once there is one, else the report number (R-011). */
const readableRef = (s, o) => caseOfObservation(s, o.id)?.ref ?? `R-${o.id.replace(/^obs_/, '')}`;
function refLine(s, o) {
  const k = caseOfObservation(s, o.id);
  const ref = readableRef(s, o);
  const was = `R-${o.id.replace(/^obs_/, '')}`;
  return html`<p class="fx-ref"><span>${k ? 'Case' : 'Report'}</span><b class="mono">${ref}</b>${k ? html`<em class="fx-was">was ${was}</em>` : ''}<button type="button" class="fx-copy" data-copy="${ref}" data-copy-done="Reference copied." data-copy-name="Reference" aria-label="Copy reference ${ref}">${icon('copy', 'sm')}</button></p>
    <p class="fx-ref-note">${k ? 'Your report number still finds this case.' : 'You get a case number once the team opens it.'}</p>`;
}

/** Where the report is now, like a parcel tracker: each reached step with its time. */
function reportTimeline(s, o) {
  const k = caseOfObservation(s, o.id);
  const t = k ? taskOfCase(s, k.id) : null;
  const sampling = o.observationType === 'surface_sheen';
  const checkedAt = s.activity.filter((e) => e.entity === o.id && e.type !== 'OBSERVATION_CREATED').map((e) => e.at).sort()[0] ?? k?.createdAt ?? null;
  const steps = o.status === 'REJECTED'
    ? [['Received', o.ingestedAt], ['Closed without action', checkedAt, o.rejectReason ?? 'The reviewer found nothing to act on.']]
    : [
      ['Received', o.ingestedAt],
      ['Checked by the coastal team', checkedAt],
      [t ? `Routed to ${byId(s.crews, t.crewId)?.name ?? 'a crew'}` : 'Routed to a crew', t?.assignedAt],
      [sampling ? 'Water sampled on site' : 'Crew on site', t?.arrivedAt],
      [sampling ? 'Lab result recorded' : 'Verified clean', k?.status === 'CLOSED' ? k.closedAt : null],
    ];
  const reached = steps.filter(([, at]) => at).length;
  return html`<ol class="fx-track" aria-label="Progress of this report">${steps.map(([label, at, note], i) => html`<li class="${at ? 'done' : ''} ${i === reached - 1 ? 'now' : ''}">
    <i aria-hidden="true"></i><span><b>${label}</b>${at ? html`<time>${fmtTime(at)}</time>` : html`<em>Not yet</em>`}${note ? html`<small>${note}</small>` : ''}</span></li>`)}</ol>`;
}

// The report this device just sent: only its receipt says thank you.
let justSent = null;
const LAST_SENT_KEY = 'dhafra-guard.last-report';

function viewReceipt(s, id) {
  const o = byId(s.observations, id);
  if (!o) return viewMyReports(s);
  return html`${appBar(s, { title: justSent === o.id ? 'Sent' : 'Report', back: '#/home' })}
  <main class="fx-main">
    <section class="fx-card fx-receipt">
      <span class="fx-receipt-ic">${icon('check')}</span>
      <h2>${justSent === o.id ? 'Thank you, your report is in' : 'Your report'}</h2>
      ${justSent === o.id && onStage ? html`<p class="fx-stage">Look up: it is on the big screen.</p>` : ''}
      ${refLine(s, o)}
      ${justSent === o.id && !navigator.onLine ? html`<p class="fx-queued">Saved on this phone. It will send when you are back in signal.</p>` : ''}
      <dl class="fx-facts"><div>${icon('note')}<dt>What</dt><dd>${SHORT_CAT[o.category] ?? o.title}</dd></div><div>${icon('pin')}<dt>Where</dt><dd>${byId(s.zones, o.zoneId)?.name}</dd></div></dl>
      ${reportTimeline(s, o)}
      ${isPublic(s) ? html`<div class="fx-privacy"><b>Shared with the coastal team</b><span>What you saw, where${byId(s.assets, o.evidenceAssetId)?.kind === 'upload' ? ', and your photo' : ''}.</span><b>Not shared</b><span>Your name or contacts.</span></div>` : ''}
      ${isPublic(s) ? html`<a class="fx-btn ghost" href="#/report">Report something else</a><a class="fx-link fx-center" href="#/reports">My reports</a>` : html`<a class="fx-btn" href="#/reports">Follow it in My reports</a>`}
    </section>
  </main>`;
}

function viewMyReports(s) {
  const user = currentUser(s);
  const mine = s.observations.filter((o) => o.reportedById === user?.id).slice().reverse();
  return html`${appBar(s, { title: 'My reports', back: '#/profile' })}
  <main class="fx-main">
    ${mine.length ? html`<ul class="fx-card fx-inbox">${mine.map((o) => { const st = reportStatus(s, o); return html`<li class="tone-${st.tone}"><a href="#/receipt/${o.id}"><span class="fx-inbox-dot"></span><span><b>${o.title}</b><span>${st.text}. ${st.detail}</span><em>${readableRef(s, o)}${caseOfObservation(s, o.id) ? ` (was R-${o.id.replace(/^obs_/, '')})` : ''} · ${fmtAgo(o.ingestedAt)}</em></span>${icon('chev', 'sm')}</a></li>`; })}</ul>`
      : html`<section class="fx-card fx-empty">${icon('note')}<b>No reports yet</b><span>Reports you send appear here with their progress.</span><a class="fx-btn ghost" href="#/report">Report an issue</a></section>`}
  </main>`;
}

/* ---------- Inbox ---------- */
function viewInbox(s) {
  const user = currentUser(s);
  const notes = notificationsFor(s, user);
  const seen = seenIds(user?.id);
  setTimeout(() => { if (notes.some((n) => !seen.has(n.id))) { markSeen(user?.id, notes.map((n) => n.id)); updateBadge(); } }, 1200);
  return html`${appBar(s, { title: 'Inbox', back: '#/home' })}
  <main class="fx-main">
    ${notes.length ? html`<ul class="fx-card fx-inbox">${notes.map((n) => html`<li class="tone-${n.tone} ${seen.has(n.id) ? '' : 'unread'}"><a href="${n.href.replace(/^field\.html/, '')}">
        <span class="fx-inbox-dot"></span><span><b>${n.title}</b><span>${n.body}</span><em>${fmtAgo(n.at)}</em></span>${icon('chev', 'sm')}</a></li>`)}</ul>`
      : html`<section class="fx-card fx-empty">${icon('check')}<b>All caught up</b><span>${isPublic(s) ? 'News about your reports appears here: when a case opens, a crew goes out, and the site is clean.' : 'New tasks, returned work and due reminders appear here.'}</span></section>`}
    <p class="fx-fine">Allow notifications in the browser to get these on the lock screen while the app is open.</p>
  </main>`;
}

let lastUnread = null;
function updateBadge() {
  const s = getState();
  const user = currentUser(s);
  const seen = seenIds(user?.id);
  const unread = notificationsFor(s, user).filter((n) => !seen.has(n.id));
  if ('setAppBadge' in navigator) (unread.length ? navigator.setAppBadge(unread.length) : navigator.clearAppBadge?.())?.catch?.(() => {});
  // Tell the person about items that arrived since the last update (for example a task assigned on the desktop).
  if (lastUnread) {
    const fresh = unread.filter((n) => !lastUnread.has(n.id));
    for (const n of fresh.slice(0, 2)) {
      toast(`${n.title}. ${n.body}`);
      if ('Notification' in window && Notification.permission === 'granted') {
        try { new Notification(n.title, { body: n.body, tag: n.id, icon: 'assets/brand/icons/icon-192.png' }); } catch { /* some browsers need a service worker */ }
      }
    }
  }
  lastUnread = new Set(unread.map((n) => n.id));
}

/* ---------- Profile ---------- */
function viewProfile(s) {
  const user = currentUser(s);
  const crew = byId(s.crews, user.crewId);
  return html`${appBar(s, { title: 'Profile' })}
  <main class="fx-main">
    <section class="fx-card fx-me">
      <span class="fx-avatar lg" aria-hidden="true">${initials(user)}</span>
      <div><h2>${user.name}</h2><p>${ROLE_LABEL[user.role] ?? s.roles[user.role]?.short}${crew ? ` · ${crew.name}` : ''}</p>
      ${crew ? html`<span class="fx-shift sm ${crew.onShift ? 'on' : ''}"><i class="fx-dot"></i>${crew.onShift ? 'On shift' : 'Off shift'}</span>` : ''}</div>
    </section>

    ${crew?.members?.length ? html`<section class="fx-card" aria-labelledby="teamH"><div class="fx-card-head"><h3 id="teamH">${icon('user', 'sm')} My team</h3><span class="fx-meta">${crew.vehicle ?? ''}</span></div>
      <ul class="fx-team">${crew.members.map((m) => html`<li><span class="fx-avatar" aria-hidden="true">${m.name[0]}</span><div><b>${m.name}${m.userId === user.id ? ' (you)' : ''}</b><span>${m.role}</span><span class="fx-certs">${m.certs.map((c) => html`<i>${c}</i>`)}</span></div></li>`)}</ul></section>` : ''}

    <section class="fx-card">
      ${lockedUserId()
        ? html`<p class="fx-who"><span>${icon('shield', 'sm')} Signed in as</span> <b>${user.name} · ${s.roles[user.role].short}</b></p>
          <p class="fx-fine">Account ${getAuth().user.login}. Your role decides what you can change.</p>`
        : html`<label class="fx-who" for="who"><span>${icon('swap', 'sm')} Acting as</span>
        <select id="who">${s.users.filter((u) => FIELD_ROLES.includes(u.role)).map((u) => html`<option value="${u.id}" ${raw(u.id === user.id ? 'selected' : '')}>${u.name} · ${s.roles[u.role].short}</option>`)}</select></label>
      <p class="fx-fine">Demo mode: switch between field identities to try the crew lead and field worker views.</p>`}
    </section>

    <ul class="fx-card fx-menu">
      ${installPrompt && !isStandalone() ? html`<li><button type="button" data-install>${icon('download')}<span>Install app</span>${icon('chev', 'sm')}</button></li>` : ''}
      <li><a href="#/reports">${icon('note')}<span>My reports</span>${icon('chev', 'sm')}</a></li>
      <li><a href="#/inbox">${icon('bell')}<span>Inbox</span>${icon('chev', 'sm')}</a></li>
      <li><a href="#/sync">${icon('sync')}<span>Sync status</span>${icon('chev', 'sm')}</a></li>
      <li><a href="#/safety">${icon('shield')}<span>Safety guidance</span>${icon('chev', 'sm')}</a></li>
      <li><a href="index.html">${icon('desk')}<span>Open the command centre</span>${icon('chev', 'sm')}</a></li>
      ${getAuth().mode === 'secure' ? '' : html`<li><button type="button" id="resetBtn" class="danger">${icon('reset')}<span>Reset scenario data</span></button></li>`}
      <li><button type="button" id="signOutBtn">${icon('swap')}<span>Sign out</span>${icon('chev', 'sm')}</button></li>
    </ul>
    ${!installPrompt && !isStandalone() && isIos() ? html`<p class="fx-fine">To install on iPhone: tap Share in Safari, then Add to Home Screen.</p>` : ''}

    <footer class="fx-about">${raw(lockupHtml({ size: 26, sub: '' }))}
      <p>Prototype for Tatweer Edition 2. Scenario data; aerial images are AI-generated.</p></footer>
  </main>`;
}

/* ---------- render ---------- */
let fxMap = null;
let reportProposals = null;

let navStop = null;
let navTask = null;

function render() {
  const s = getState();
  if (!s) return; // not signed in yet (for example an install prompt fires before sign-in)
  const { view, id } = route();
  const app = $('#app');
  // Keep the navigation screen running across sync updates; only refresh its bar.
  if (view === 'nav' && navTask === id && $('#navMap')) return;
  if (navStop) { navStop(); navStop = null; navTask = null; }
  let body;
  if (isPublic(s) && ['task', 'tasks', 'nav'].includes(view)) { location.hash = '#/home'; return; }
  if (view === 'task') body = viewTask(s, id);
  else if (view === 'tasks') body = viewTasks(s, id);
  else if (view === 'report') body = viewReport(s);
  else if (view === 'safety') body = viewSafety(s);
  else if (view === 'sync') body = viewSync(s);
  else if (view === 'profile') body = viewProfile(s);
  else if (view === 'inbox') body = viewInbox(s);
  else if (view === 'nav') body = viewNav(s, id);
  else if (view === 'receipt') body = viewReceipt(s, id);
  else if (view === 'reports') body = viewMyReports(s);
  else body = viewHome(s);
  // Keep any half-typed report when the state changes in another tab.
  const draft = view === 'report' ? new FormData($('#reportForm') ?? undefined) : null;
  if (fxMap) { fxMap.destroy(); fxMap = null; }
  mount(app, html`${body}${view === 'task' || fromPoster(s) ? '' : tabBar(view)}`);
  if (view === 'nav' && $('#navMap')) startNav(s, id);
  const locEl = $('#fxLocMap');
  if (locEl) {
    const coord = [Number(locEl.dataset.lon), Number(locEl.dataset.lat)];
    fxMap = createMap(locEl, { center: coord, zoom: 16, markers: [{ id: 'here', coord, uncertaintyM: Number(locEl.dataset.unc), kind: 'obs', icon: locEl.dataset.icon || 'litter', tag: 'Site', label: 'Site' }], selectedId: 'here' });
  }
  if (draft && $('#reportForm')) {
    for (const [k, v] of draft.entries()) {
      if (k === 'category') { setReportCategory(v); continue; }
      const el = $(`#reportForm [name="${k}"]`);
      if (!el || el.type === 'file' || el.type === 'hidden') continue;
      if (el.type === 'checkbox') el.checked = true;
      else if (el.type === 'radio') { const r = $(`#reportForm [name="${k}"][value="${v}"]`); if (r) r.checked = true; }
      else el.value = v;
    }
  }
  if (view === 'report') syncDetailsNext();
  if (view === 'report' && reportStep === 3) { reportLocated = false; locateForReport(); }
  const titles = { nav: 'Navigate', receipt: 'Report sent', reports: 'My reports', inbox: 'Inbox', home: 'Home', tasks: 'My tasks', task: 'Task', report: 'Report an issue', safety: 'Safety guidance', sync: 'Sync status', profile: 'Profile' };
  document.title = `${titles[view] ?? 'Home'} · Dhafra Guard Field`;
}

/** Progress a task; arriving checks the phone's position against the site geofence. */
async function arriveOrProgress(taskId, to, position = null) {
  let pos = position;
  if (to === 'arrived' && !pos) {
    toast('Checking your position…', { ms: 1500 });
    const fix = await getPosition();
    if (fix) pos = { coordinates: fix.coordinates, accuracyM: fix.uncertaintyM };
  }
  let r = act({ type: 'TASK_PROGRESS', taskId, to, ...(pos ? { position: pos } : {}) });
  if (!r.ok && r.code === 'GEOFENCE') {
    const v = await formDialog({ title: 'You seem to be away from the site', intro: `${r.error} The reviewer will see your reason.`, fields: [{ name: 'reason', label: 'Why mark arrived from here?', type: 'textarea', min: 5, hint: 'For example: access is blocked, working from the nearest track.' }], submitLabel: 'Mark arrived anyway' });
    if (!v) return;
    r = act({ type: 'TASK_PROGRESS', taskId, to, position: pos, offsiteReason: v.reason });
  }
  if (!r.ok && r.code === 'EVIDENCE') {
    const v = await formDialog({ title: 'Complete without an after photo?', intro: 'The reviewer will see this reason and may send the task back.', fields: [{ name: 'reason', label: 'Why is there no after photo?', type: 'textarea', min: 5 }], submitLabel: 'Complete anyway' });
    if (!v) return;
    r = act({ type: 'TASK_PROGRESS', taskId, to, exceptionReason: v.reason });
  }
  reportResult(r, `${TASK_STATUS_LABEL[to]}.`);
  if (r.ok && to === 'arrived' && route().view === 'nav') location.hash = `#/task/${taskId}`;
}

function getPosition() {
  return new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(null);
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ coordinates: [p.coords.longitude, p.coords.latitude], uncertaintyM: Math.round(p.coords.accuracy) }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: 8000 },
    );
  });
}

/* ---------- events ---------- */
async function onClick(e) {
  const t = e.target;
  if (busy) return;
  const nextBtn = t.closest('[data-next]');
  if (nextBtn) {
    const { id } = route();
    const to = nextBtn.dataset.next;
    await arriveOrProgress(id, to);
    return;
  }
  const demo = t.closest('[data-demo-after]');
  if (demo) {
    reportResult(act({ type: 'ADD_FIELD_EVIDENCE', taskId: demo.dataset.demoAfter, syntheticAfterOf: true }), 'After photo added from the crew phone.');
    return;
  }
  const pick = t.closest('[data-pick-cat]');
  if (pick) {
    e.preventDefault();
    setReportCategory(pick.dataset.pickCat);
    goReportStep(2);
    return;
  }
  const stepBtn = t.closest('#reportForm [data-step]');
  if (stepBtn) { goReportStep(Number(stepBtn.dataset.step)); return; }
  const bt = t.closest('[data-block-task]');
  if (bt) {
    const v = await formDialog({ title: 'Report a problem', intro: 'Your supervisor is alerted at once and answers here. Keep everyone safe first.', fields: [
      { name: 'kind', label: 'What is stopping the work?', type: 'select', options: Object.entries(BLOCKER_KINDS).map(([value, label]) => ({ value, label })), value: 'access' },
      { name: 'note', label: 'What is happening', type: 'textarea', min: 5, hint: 'For example: tide is in, the access track is under water.' }], submitLabel: 'Send to supervisor' });
    if (v) reportResult(act({ type: 'TASK_BLOCKED', taskId: bt.dataset.blockTask, kind: v.kind, note: v.note }), 'Sent. Your supervisor has been alerted.');
    return;
  }
  const nt = t.closest('[data-note-task]');
  if (nt) {
    const v = await formDialog({ title: 'Field note', fields: [{ name: 'text', label: 'Note', type: 'textarea', min: 3, hint: 'Access, hazards, what you found, anything the reviewer should know.' }], submitLabel: 'Save note' });
    if (v) reportResult(act({ type: 'ADD_FIELD_NOTE', taskId: nt.dataset.noteTask, text: v.text }), 'Note saved and shared with the command centre.');
    return;
  }
  const smp = t.closest('[data-samples]');
  if (smp) {
    const v = await formDialog({ title: 'Water samples', intro: 'Label each bottle, keep them cool, and note the time.', fields: [
      { name: 'bottles', label: 'Bottles filled', type: 'number', value: '2', int: true, required: true, minValue: 1, maxValue: 50 },
      { name: 'sampleIds', label: 'Bottle labels', value: 'MW-005-1, MW-005-2', min: 3, hint: 'Separate labels with commas.' },
      { name: 'lab', label: 'Lab', value: 'Accredited lab (to be confirmed)' },
      { name: 'notes', label: 'Notes', type: 'textarea', hint: 'Smell, colour, film thickness, wind and sea state.' }], submitLabel: 'Save samples' });
    if (v) reportResult(act({ type: 'RECORD_SAMPLES', taskId: smp.dataset.samples, bottles: Number(v.bottles), sampleIds: v.sampleIds, lab: v.lab, notes: v.notes }), 'Samples saved. Hand them to the lab.');
    return;
  }
  const qty = t.closest('[data-qty]');
  if (qty) {
    const v = await formDialog({ title: 'Quantity removed', fields: [
      { name: 'bags', label: 'Bags filled', type: 'number', value: '', int: true, required: true, minValue: 1, maxValue: 500 },
      { name: 'method', label: 'How do you know?', type: 'select', value: 'counted', options: [{ value: 'counted', label: 'Counted the bags' }, { value: 'weighed', label: 'Weighed (enter kg)' }, { value: 'estimated', label: 'Estimate only' }] },
      { name: 'weightKg', label: 'Weight in kg (only if weighed)', type: 'number', step: '0.1', value: '', minValue: 0, maxValue: 5000 }], submitLabel: 'Save quantity',
      check: (v) => (v.method === 'weighed' && String(v.weightKg).trim() === '' ? { weightKg: 'Enter the weighed amount, or choose another method.' } : null) });
    if (v) reportResult(act({ type: 'RECORD_QUANTITY', taskId: qty.dataset.qty, bags: Number(v.bags), method: v.method, weightKg: v.weightKg === '' ? null : Number(v.weightKg) }), 'Quantity saved.');
    return;
  }
  if (t.closest('[data-install]') && installPrompt) {
    const p = installPrompt;
    installPrompt = null;
    p.prompt();
    const choice = await p.userChoice.catch(() => null);
    if (choice?.outcome !== 'accepted') installPrompt = null;
    render();
    return;
  }
  if (t.closest('#signOutBtn')) { signOut(); return; }
  if (t.closest('#resetBtn')) {
    const v = await formDialog({ title: 'Reset scenario data?', intro: 'Restores the starting scenario on this device, in every open tab.', fields: [], submitLabel: 'Reset', danger: true });
    if (v) { reset(); toast('Scenario data reset.'); location.hash = '#/home'; }
  }
}

async function onChange(e) {
  const t = e.target;
  if (t.name === 'amount' || t.name === 'alive') { syncDetailsNext(); return; }
  if (t.name === 'consent' && t.checked) { const err = $('#consentErr'); if (err) err.hidden = true; }
  if (t.form?.id === 'reportForm' && t.name === 'photo') syncConsentText();
  if (t.id === 'who') {
    act({ type: 'SET_IDENTITY', userId: t.value });
    toast(`Now acting as ${currentUser(getState()).name}.`);
  } else if (t.id === 'photo' && t.files?.[0]) {
    busy = true;
    toast('Saving photo and its location…', { ms: 1800 });
    try {
      const [up, meta, fix] = await Promise.all([compressImage(t.files[0]), fileMeta(t.files[0]), getPosition()]);
      const upload = { ...up, ...meta };
      const position = fix ? { coordinates: fix.coordinates, accuracyM: fix.uncertaintyM, source: 'gps' } : null;
      const r = act({ type: 'ADD_FIELD_EVIDENCE', taskId: t.dataset.task, upload, position });
      const place = r.ok ? placeLine(getState().assets.find((x) => x.id === r.data.assetId)) : null;
      reportResult(r, place ? `After photo added. ${place.text}.` : 'After photo added.');
    } catch (err) {
      toast(err.message, { error: true });
    } finally {
      busy = false;
    }
  } else if (t.name === 'photo' && t.closest('#reportForm')) {
    const label = t.closest('.fx-file')?.querySelector('b');
    if (label) label.textContent = t.files?.[0] ? 'Photo added' : 'Start with a photo';
    const note = $('#photoNote'); if (note) { note.hidden = !t.files?.[0]; const nt = $('#photoNoteTxt'); if (nt) nt.textContent = t.files?.[0] ? 'Photo added' : ''; }
    reportProposals = null;
    const hint = $('#aiHint');
    if (t.files?.[0] && hint) {
      hint.hidden = false;
      hint.textContent = 'Checking the photo on this phone…';
      const url = URL.createObjectURL(t.files[0]);
      proposeRegions(url).then((props) => {
        reportProposals = props;
        const kinds = [...new Set(props.map((p) => p.label.replace('possible_', '').replace(/_/g, ' ')))].slice(0, 3).join(', ');
        hint.textContent = props.length ? `Spotted ${props.length} object${props.length === 1 ? '' : 's'} that may be litter (${kinds}). A reviewer will check each one.` : 'Nothing stood out automatically. That is fine: a reviewer will look at the photo.';
        // Suggest a category; the person confirms it by tapping the tile (nothing is sent until they do).
        const sug = props.some((p) => p.label === 'possible_drum') ? 'hazard' : props.some((p) => p.label === 'possible_net_fragment') ? 'fishing_gear' : props.length ? 'litter' : null;
        document.querySelectorAll('#reportForm .fx-cat-tile').forEach((el) => el.classList.toggle('suggested', el.dataset.pickCat === sug));
        if (sug && !$('#reportForm [name=category]:checked')) hint.textContent += ` Suggested: ${SHORT_CAT[sug]}. Tap it to confirm, or pick another.`;
      }).catch(() => { hint.textContent = ''; hint.hidden = true; }).finally(() => URL.revokeObjectURL(url));
    }
  }
}

async function onSubmit(e) {
  if (e.target.id !== 'reportForm') return;
  e.preventDefault();
  if (busy) return;
  const f = new FormData(e.target);
  const severity = severityFor(f.get('category'), f.get('amount'));
  const cat = f.get('category') ?? 'litter';
  const sizeText = cat === 'wildlife' ? `Alive: ${optLabel(ALIVE_PICK, f.get('alive')) || 'Not said'}.` : `Size: ${optLabel(SIZE_PICK[cat] ?? SIZE_PICK.default, f.get('amount')) || 'Not said'}.`;
  const structured = `Severity: ${optLabel(SEVERITY, severity).split(':')[0]}. ${sizeText}`;
  const freeNote = String(f.get('note') ?? '').trim();
  const action = { type: 'CREATE_OBSERVATION', title: String(f.get('title') ?? ''), zoneId: f.get('zoneId'), note: freeNote ? `${structured} ${freeNote}` : structured, category: f.get('category') ?? 'litter', consent: f.get('consent') === 'on' };
  const ago = Number(f.get('seen') ?? 0);
  action.amount = String(f.get('amount') ?? '');
  if (ago > 0) action.eventTime = new Date(Date.now() - ago * 60e3).toISOString();
  if (action.title.trim().length < 4) { toast('Pick what you saw.', { error: true }); goReportStep(2); return; }
  if (!action.consent) { const err = $('#consentErr'); if (err) { err.hidden = false; $('#reportForm [name=consent]')?.focus(); } return; }
  // One public report per device every 30 seconds, so the wall counter stays honest.
  const lastSent = Number(localStorage.getItem(LAST_SENT_KEY)) || 0;
  if (isPublic(getState()) && Date.now() - lastSent < 30e3) { toast(`Thanks. You can send another report in ${Math.ceil((30e3 - (Date.now() - lastSent)) / 1000)} s.`, { error: true }); return; }
  busy = true;
  try {
    const file = f.get('photo');
    if (file && file.size) {
      const [up, meta] = await Promise.all([compressImage(file), fileMeta(file)]);
      action.upload = { ...up, ...meta };
    }
    if (f.get('useGps')) {
      const pos = await getPosition();
      if (pos) Object.assign(action, pos, { precision: 'device_reported' });
      else toast('Location unavailable; the zone centre will be used.', { error: true });
    }
    const r = act(action);
    // The phone's quick check only suggests the category. The command centre runs our two trained models on
    // the photo when the report is opened, so the reviewer sees their boxes, not the quick colour check.
    reportProposals = null;
    if (reportResult(r, null)) { reportStep = 1; reportLocated = false; justSent = r.data.observationId; localStorage.setItem(LAST_SENT_KEY, String(Date.now())); location.hash = `#/receipt/${r.data.observationId}`; }
  } catch (err) {
    toast(err.message, { error: true });
  } finally {
    busy = false;
  }
}

/* ---------- PWA ---------- */
function registerServiceWorker() {
  const local = ['localhost', '127.0.0.1', '[::1]', '::1'].includes(location.hostname) || location.hostname.endsWith('.localhost');
  if (!('serviceWorker' in navigator) || !(location.protocol === 'https:' || (location.protocol === 'http:' && local))) {
    swState = 'unsupported';
    return;
  }
  swState = 'registering';
  navigator.serviceWorker.register('sw.js').catch(() => { swState = 'unsupported'; });
  navigator.serviceWorker.ready.then((reg) => {
    swState = 'ready';
    reg.active?.postMessage('cache-status');
    if (route().view === 'sync') render();
  });
  navigator.serviceWorker.addEventListener('message', (ev) => {
    if (ev.data?.type === 'cache-status') {
      cacheInfo = ev.data;
      if (route().view === 'sync') render();
    }
  });
}

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installPrompt = e;
  render();
});
window.addEventListener('appinstalled', () => {
  installPrompt = null;
  toast('Dhafra Field installed. Open it from your home screen.');
  render();
});

/* ---------- boot ---------- */
await startAuth('field');
load();
ensureFieldIdentity();
document.addEventListener('click', onClick);
bindCopy();
bindMediaFallback();
bindLightbox();
document.addEventListener('change', onChange);
document.addEventListener('submit', onSubmit);
window.addEventListener('hashchange', () => { render(); window.scrollTo(0, 0); });
window.addEventListener('online', render);
window.addEventListener('offline', render);
subscribe(() => { render(); updateBadge(); const m = takeNotice(); if (m) toast(m, { error: true }); });
subscribeSync(() => { if (route().view === 'sync' || route().view === 'home') render(); });
render();
registerServiceWorker();
updateBadge();
if ('Notification' in window && Notification.permission === 'default') document.addEventListener('click', () => Notification.requestPermission().catch(() => {}), { once: true });
const n = takeNotice();
if (n) toast(n, { error: true });
