// Commander operations wall: a read-only big-screen view of the canonical state.
// It never dispatches actions. It re-renders when the desktop console or the
// field app changes the shared state (localStorage `storage` events via persist.js).
// Every number on it is counted from state; nothing is estimated or invented.

import { load, getState, subscribe } from '../ui/persist.js';
import { startAuth } from '../ui/auth.js';
import { byId, taskOfCase, activeTasksOfCrew } from '../domain/store.js';
import { CASE_STATUS_LABEL, TASK_STATUS_LABEL } from '../domain/lifecycle.js';
import { lockupHtml } from '../brand/logo.js';
import { esc } from '../ui/dom.js';
import { createWallMap } from './wallmap.js';
import { createFeeds } from './feeds.js';
import { bindMediaFallback } from '../ui/components.js';
import { dueStatus } from '../domain/attention.js';

const OPEN = ['CONFIRMED', 'PRIORITISED', 'ASSIGNED', 'IN_PROGRESS', 'AWAITING_VERIFICATION', 'ON_HOLD'];
const BAND_RANK = { HIGH: 0, MEDIUM: 1, LOW: 2 };
const BAND_LABEL = { HIGH: 'High', MEDIUM: 'Medium', LOW: 'Low' };
const FOCUS_MS = 12000;
const TZ = 'Asia/Dubai';

const $ = (sel) => document.querySelector(sel);
const BANDS = ['HIGH', 'MEDIUM', 'LOW'];
const bandOf = (k) => { const b = k.priority?.override?.band ?? k.priority?.band; return BANDS.includes(b) ? b : 'LOW'; };
const isOpen = (k) => OPEN.includes(k.status);

// ---------------- time ----------------

const clockFmt = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
const dateFmt = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
const hmFmt = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false });

function age(iso, now = Date.now()) {
  const ms = now - Date.parse(iso);
  if (!Number.isFinite(ms) || ms < 0) return 'just now';
  const m = Math.floor(ms / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h} h ${String(m % 60).padStart(2, '0')} m`;
  return `${Math.floor(h / 24)} d ${h % 24} h`;
}

function tickClock() {
  const now = new Date();
  $('#clock-time').textContent = clockFmt.format(now);
  $('#clock-date').textContent = dateFmt.format(now);
}

// ---------------- selectors ----------------

function openCasesByPriority(s) {
  return s.cases
    .filter(isOpen)
    .sort((a, b) => BAND_RANK[bandOf(a)] - BAND_RANK[bandOf(b)] || (b.priority?.score ?? 0) - (a.priority?.score ?? 0) || Date.parse(a.createdAt) - Date.parse(b.createdAt));
}

function caseCoord(s, k) {
  const obs = byId(s.observations, k.observationIds[0]);
  return obs?.location?.coordinates ?? byId(s.zones, k.zoneId)?.centre ?? null;
}

/** Hourly counts of the given activity types over the last 12 hours, or null if too sparse to mean anything. */
function hourlySeries(s, types, hours = 12) {
  const now = Date.now();
  const bins = new Array(hours).fill(0);
  let total = 0;
  for (const ev of s.activity) {
    if (!types.includes(ev.type)) continue;
    const ago = (now - Date.parse(ev.at)) / 3600000;
    if (!(ago >= 0 && ago < hours)) continue;
    bins[hours - 1 - Math.floor(ago)]++;
    total++;
  }
  return total >= 2 ? bins : null;
}

// ---------------- panels ----------------

function sparkline(bins) {
  if (!bins) return '';
  const max = Math.max(1, ...bins);
  const w = 100;
  const h = 24;
  const step = w / (bins.length - 1);
  const pts = bins.map((v, i) => `${(i * step).toFixed(1)},${(h - 2 - (v / max) * (h - 4)).toFixed(1)}`);
  return `<svg class="spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true">
      <polyline points="0,${h} ${pts.join(' ')} ${w},${h}" class="spark-fill"/>
      <polyline points="${pts.join(' ')}" class="spark-line"/></svg>
    <span class="spark-cap">events per hour, last 12 h</span>`;
}

function renderKpis(s) {
  const open = s.cases.filter(isOpen);
  const awaiting = s.observations.filter((o) => o.status === 'NEW' || o.status === 'IN_REVIEW');
  const reviewedNoCase = s.observations.filter((o) => o.status === 'REVIEWED' && !s.cases.some((k) => k.observationIds.includes(o.id)));
  const high = open.filter((k) => bandOf(k) === 'HIGH');
  const onShift = s.crews.filter((c) => c.onShift);
  const withCapacity = onShift.filter((c) => activeTasksOfCrew(s, c.id).length < c.capacity);
  const verifying = s.cases.filter((k) => k.status === 'AWAITING_VERIFICATION');
  const since = Date.parse(s.meta?.createdAt ?? 0);
  const closed = s.cases.filter((k) => k.status === 'CLOSED' && Date.parse(k.closedAt ?? 0) >= since);
  const onHold = open.filter((k) => k.status === 'ON_HOLD').length;

  const tiles = [
    { key: 'obs', label: 'Observations awaiting review', value: awaiting.length, sub: reviewedNoCase.length ? `${reviewedNoCase.length} reviewed, no case yet` : 'Patrol and public reports', spark: hourlySeries(s, ['OBSERVATION_CREATED']) },
    { key: 'open', label: 'Open cases', value: open.length, sub: onHold ? `${onHold} on hold` : 'Confirmed to verification', spark: hourlySeries(s, ['CASE_CREATED']) },
    { key: 'high', label: 'High priority', value: high.length, sub: high.length ? high.map((k) => k.ref).slice(0, 3).join(' · ') : 'None open', tone: high.length ? 'crit' : '' },
    { key: 'crews', label: 'Crews on shift', value: `${onShift.length}<small>/${s.crews.length}</small>`, raw: true, sub: `${withCapacity.length} with free capacity` },
    { key: 'verify', label: 'Awaiting verification', value: verifying.length, sub: verifying.length ? verifying.map((k) => k.ref).slice(0, 3).join(' · ') : 'Nothing waiting', tone: verifying.length ? 'warn' : '' },
    { key: 'closed', label: 'Closed this session', value: closed.length, sub: `Since ${hmFmt.format(new Date(since || Date.now()))}`, spark: hourlySeries(s, ['CASE_CLOSED']), tone: closed.length ? 'ok' : '' },
  ];

  $('#kpis').innerHTML = tiles
    .map(
      (t) => `<section class="kpi ${t.tone ? `tone-${t.tone}` : ''}" aria-label="${esc(t.label)}">
        <h2 class="kpi-label">${esc(t.label)}</h2>
        <div class="kpi-value">${t.raw ? t.value : esc(t.value)}</div>
        <div class="kpi-foot"><span class="kpi-sub">${esc(t.sub)}</span>${t.spark ? `<span class="kpi-spark">${sparkline(t.spark)}</span>` : ''}</div>
      </section>`,
    )
    .join('');
}

function bandChip(band) {
  return `<span class="band band-${band}"><i></i>${BAND_LABEL[band] ?? band}</span>`;
}

function renderStream(s, focusId) {
  const list = openCasesByPriority(s);
  const max = 7;
  const rows = list.slice(0, max);
  $('#stream-count').textContent = list.length ? `${list.length} open` : '';
  $('#stream').innerHTML = rows.length
    ? rows
        .map((k) => {
          const zone = byId(s.zones, k.zoneId);
          return `<li class="row ${k.id === focusId ? 'is-focus' : ''}" data-band="${bandOf(k)}">
            <span class="row-ref">${esc(k.ref)}</span>
            <span class="row-main"><span class="row-zone">${esc(zone?.name ?? k.zoneId)}</span>
              <span class="row-status">${esc(CASE_STATUS_LABEL[k.status] ?? k.status)}</span></span>
            ${bandChip(bandOf(k))}
            ${(() => { const d = dueStatus(k); return d.state === 'none' ? `<span class="row-age">${esc(age(k.createdAt))}</span>` : `<span class="row-age due-${d.state}">${esc(d.text)}</span>`; })()}
          </li>`;
        })
        .join('') + (list.length > max ? `<li class="row-more">${list.length - max} more open in the console</li>` : '')
    : `<li class="empty">No open cases. New cases appear here when a reviewer confirms an observation.</li>`;
}

function renderCrews(s) {
  $('#crews').innerHTML = s.crews
    .map((c) => {
      const active = activeTasksOfCrew(s, c.id);
      const tasks = active.length
        ? active
            .map((t) => {
              const k = byId(s.cases, t.caseId);
              return `<span class="task"><b>${esc(k?.ref ?? t.caseId)}</b> ${esc(TASK_STATUS_LABEL[t.status] ?? t.status)}</span>`;
            })
            .join('')
        : `<span class="task is-idle">${c.onShift ? 'No active task' : 'Off shift'}</span>`;
      return `<li class="crew ${c.onShift ? '' : 'is-off'}">
        <span class="crew-dot" aria-hidden="true"></span>
        <span class="crew-name">${esc(c.name)}</span>
        <span class="crew-shift">${c.onShift ? 'On shift' : 'Off shift'}</span>
        <span class="crew-load" aria-label="${active.length} of ${Number(c.capacity) || 0} task slots in use">${Array.from({ length: Math.min(Number(c.capacity) || 0, 12) }, (_, i) => `<i class="${i < active.length ? 'on' : ''}"></i>`).join('')}</span>
        <span class="crew-tasks">${tasks}</span>
      </li>`;
    })
    .join('');
}

let lastTopEvent = null;
function renderActivity(s) {
  const events = [...s.activity].sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(0, 10);
  const top = events[0]?.id ?? null;
  const fresh = lastTopEvent !== null && top !== lastTopEvent;
  lastTopEvent = top;
  $('#activity').innerHTML = events.length
    ? events
        .map((ev, i) => {
          const actor = byId(s.users, ev.actorId)?.name ?? 'System';
          return `<li class="ev ${fresh && i === 0 ? 'is-new' : ''}">
            <time datetime="${esc(ev.at)}">${esc(hmFmt.format(new Date(ev.at)))}</time>
            <span class="ev-body"><span class="ev-sum">${esc(ev.summary)}</span><span class="ev-actor">${esc(actor)}</span></span>
          </li>`;
        })
        .join('')
    : `<li class="empty">No activity yet.</li>`;
  fitList($('#activity'));
}

/** Drops trailing items that would be cut off, so no half-visible row shows. */
function fitList(list) {
  while (list.children.length > 1 && list.scrollHeight > list.clientHeight + 1) list.lastElementChild.remove();
}

// ---------------- focus spotlight ----------------

let focusIndex = 0;
let focusList = [];
let focusMode = 'high';

function computeFocus(s) {
  const open = openCasesByPriority(s);
  const high = open.filter((k) => bandOf(k) === 'HIGH');
  focusMode = high.length ? 'high' : 'top';
  focusList = (high.length ? high : open.slice(0, 3)).map((k) => k.id);
  if (focusIndex >= focusList.length) focusIndex = 0;
  return focusList[focusIndex] ?? null;
}

function renderFocus(s, id) {
  const host = $('#focus');
  const k = id ? byId(s.cases, id) : null;
  if (!k) {
    host.hidden = true;
    return;
  }
  host.hidden = false;
  const zone = byId(s.zones, k.zoneId);
  const task = taskOfCase(s, k.id);
  const crew = k.crewId ? byId(s.crews, k.crewId) : null;
  const obs = byId(s.observations, k.observationIds[0]);
  const heading = focusMode === 'high' ? 'High-priority focus' : 'Top of the priority stream';
  const crewLine = crew ? `${crew.name}${task ? ` · ${TASK_STATUS_LABEL[task.status] ?? task.status}` : ''}` : 'No crew assigned yet';
  host.innerHTML = `
    <div class="focus-head"><span class="focus-kicker">${heading}</span><span class="focus-pos">${focusIndex + 1} of ${focusList.length}</span></div>
    <div class="focus-title"><span class="focus-ref">${esc(k.ref)}</span>${bandChip(bandOf(k))}</div>
    <div class="focus-zone">${esc(zone?.name ?? '')}</div>
    <dl class="focus-facts">
      <div><dt>Status</dt><dd>${esc(CASE_STATUS_LABEL[k.status] ?? k.status)}</dd></div>
      <div><dt>Crew</dt><dd>${esc(crewLine)}</dd></div>
      <div><dt>Open for</dt><dd>${esc(age(k.createdAt))}</dd></div>
      <div><dt>Priority index</dt><dd>${esc(k.priority?.score ?? 'n/a')}<small> / 100</small>${k.priority?.override ? ' <small>(overridden)</small>' : ''}</dd></div>
    </dl>
    ${obs ? `<p class="focus-obs">${esc(obs.title)}</p>` : ''}
    <div class="focus-progress" aria-hidden="true"><i style="animation-duration:${FOCUS_MS}ms"></i></div>`;
}

// ---------------- map ----------------

let wallMap = null;

function renderMap(s, focusId) {
  const zones = s.zones.map((z) => ({ name: z.name, centre: z.centre }));
  const inCase = new Set(s.cases.flatMap((k) => k.observationIds));
  const observations = s.observations
    .filter((o) => !inCase.has(o.id) && o.location?.coordinates)
    .map((o) => ({ coord: o.location.coordinates, rejected: o.status === 'REJECTED', sheen: o.observationType === 'surface_sheen' && o.status !== 'REJECTED' }));
  const baseMap = new Map();
  for (const c of s.crews) {
    const key = c.base.join(',');
    const letter = (c.name.match(/Crew\s+([A-Z])/i)?.[1] ?? c.name[0]).toUpperCase();
    const prev = baseMap.get(key);
    if (prev) {
      prev.letters += letter;
      prev.onShift ||= c.onShift;
    } else baseMap.set(key, { coord: c.base, letters: letter, onShift: c.onShift });
  }
  const crews = [...baseMap.values()];
  const cases = s.cases
    .filter((k) => isOpen(k) || k.status === 'CLOSED')
    .map((k) => ({ id: k.id, ref: k.ref, coord: caseCoord(s, k), band: bandOf(k), closed: k.status === 'CLOSED' }))
    .filter((k) => k.coord);
  const points = [...zones.map((z) => z.centre), ...crews.map((c) => c.coord), ...observations.map((o) => o.coord), ...cases.map((k) => k.coord),
    // Head room above a sheen so its label clears the legend.
    ...observations.filter((o) => o.sheen).map((o) => [o.coord[0], o.coord[1] + 0.006])];
  wallMap.update({ points, zones, crews, observations, cases, focusId });
}

// ---------------- link state ----------------

function setLink(kind) {
  const el = $('#link');
  const online = navigator.onLine;
  el.classList.toggle('is-offline', !online);
  const t = clockFmt.format(new Date());
  if (!online) el.querySelector('.link-text').textContent = `Network offline · last sync ${t}`;
  else if (kind === 'sync') el.querySelector('.link-text').textContent = `Scenario updated · ${t}`;
  else if (kind === 'start') el.querySelector('.link-text').textContent = `Showing the shared scenario · ${t}`;
}

// ---------------- fullscreen ----------------

function wireFullscreen() {
  const btn = $('#fs');
  if (!document.fullscreenEnabled) {
    btn.hidden = true;
    return;
  }
  const sync = () => {
    const on = Boolean(document.fullscreenElement);
    btn.setAttribute('aria-label', on ? 'Exit full screen' : 'Enter full screen');
    btn.setAttribute('aria-pressed', String(on));
    btn.title = on ? 'Exit full screen' : 'Enter full screen';
  };
  btn.addEventListener('click', () => {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else document.documentElement.requestFullscreen().catch(() => {});
  });
  document.addEventListener('fullscreenchange', sync);
  sync();
}

// ---------------- boot ----------------

let feeds = null;

function renderAll(s) {
  const focusId = computeFocus(s);
  renderKpis(s);
  renderStream(s, focusId);
  renderCrews(s);
  renderActivity(s);
  renderFocus(s, focusId);
  renderMap(s, focusId);
  feeds.update(s);
}

function advanceFocus() {
  const s = getState();
  if (!s || focusList.length < 2) return;
  focusIndex = (focusIndex + 1) % focusList.length;
  const id = focusList[focusIndex];
  renderStream(s, id);
  renderFocus(s, id);
  renderMap(s, id);
}

async function boot() {
  $('#brand').innerHTML = lockupHtml({ size: 40, tone: 'light', sub: 'Clean Coast · Al Dhafra' });
  bindMediaFallback();
  wallMap = createWallMap($('#map'));
  feeds = createFeeds($('#feeds'));
  wireFullscreen();
  tickClock();
  setInterval(tickClock, 1000);

  await startAuth('wall');
  const s = load();
  renderAll(s);
  setLink('start');

  subscribe((next) => {
    renderAll(next);
    setLink('sync');
  });
  window.addEventListener('online', () => setLink('sync'));
  window.addEventListener('offline', () => setLink('sync'));

  // Re-fit the activity list when the screen size changes.
  new ResizeObserver(() => getState() && renderActivity(getState())).observe($('.activity-panel'));

  setInterval(advanceFocus, FOCUS_MS);
  // Ages ("open for 2 h") drift with the clock; refresh the text panels each minute.
  setInterval(() => {
    const cur = getState();
    if (!cur) return;
    const id = focusList[focusIndex] ?? null;
    renderStream(cur, id);
    renderFocus(cur, id);
    renderKpis(cur);
  }, 60000);
}

boot();
