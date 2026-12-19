// Dhafra Intelligence: the assistant panel (desktop side panel, mobile bottom sheet), the top-bar
// entry, and one inline suggestion line per page. Every proposal comes from src/domain/intel.js;
// record changes go through act(), the same permission checks and audit log as a click.

import { act, getState, subscribe } from './persist.js';
import { esc } from './dom.js';
import { toast } from './components.js';
import { byId } from '../domain/store.js';
import { can } from '../domain/permissions.js';
import { ENGINE, STATUS, MODES, ACTIONS, policy, draftMission, insights, brief, escalationDraft, closureDraft, rankAircraft } from '../domain/intel.js';
import { REGISTRY, gstDate, gstTime, STATUS_LABEL } from '../domain/missionauth.js';

const ui = { open: false, tab: 'page', text: '', draft: null, overrides: {}, taskId: null, saved: null, confirm: null, note: null, answer: null };
let root = null;
const nowIso = () => new Date().toISOString();
const route = () => { const [view = 'overview', id = null, sub = null] = (location.hash.replace(/^#\/?/, '') || 'overview').split('/'); return { view, id, sub }; };
const user = (s) => s.users?.find((u) => u.id === s.session?.userId) ?? null;
const mayAssist = (s) => can(user(s), 'ASSIST', s.roles).ok;

const ICON = {
  mark: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="2.2"/><path d="M12 4.5a7.5 7.5 0 0 1 7.5 7.5M4.5 12A7.5 7.5 0 0 1 12 4.5" opacity=".55"/><path d="M12 19.5A7.5 7.5 0 0 1 4.5 12" opacity=".3"/></svg>',
  x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  send: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h13M13 6l6 6-6 6"/></svg>',
  ok: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>',
};

const SUGGEST = {
  overview: ['What needs attention today?', 'Prepare a coastal litter survey at Al Mirfa tomorrow morning', 'Thermal wildlife count at the East flats tomorrow at dawn'],
  plan: ['Prepare a coastal litter survey at Al Mirfa tomorrow morning', 'Thermal wildlife count at the East flats tomorrow at dawn', 'Mapping survey of the sabkha on Sunday at 9:00'],
  fleet: ['Thermal wildlife count at the East flats tomorrow at dawn', 'Which aircraft can cover a grounded drone?', 'Prepare a coastal litter survey at the corniche tomorrow morning'],
  observations: ['Find possible duplicate reports', 'Which detections are ready to become cases?'],
  cases: ['Which cases are overdue?', 'Which cases need a crew?', 'Prepare closure reports'],
  crews: ['Which cases need a crew?', 'Which cases are overdue?'],
  wildlife: ['Thermal wildlife count at Marawah tomorrow at dawn', 'Thermal wildlife count at the East flats tomorrow at dawn'],
  analytics: ['What needs attention today?', 'Prepare closure reports'],
  twin: ['Prepare a coastal litter survey at Al Mirfa tomorrow morning'],
};
const scopeOf = (view) => (view === 'vision' ? 'observations' : view === 'activity' ? 'overview' : view);

/** Insights for this page, newest situation first. */
function pageInsights(s, view) {
  const sc = scopeOf(view);
  const { id } = route();
  const all = insights(s, { now: nowIso(), user: user(s) }).filter((x) => x.scope.includes(sc));
  return id ? [...all.filter((x) => x.key.includes(id)), ...all.filter((x) => !x.key.includes(id))] : all;
}

// ------------------------------------------------------------------ top bar entry and inline line

export function intelButton(s) {
  const n = insights(s, { now: nowIso() }).filter((x) => x.mode !== 'monitor' && x.tone !== 'ok').length;
  return `<button type="button" class="di-btn" data-di="toggle" aria-expanded="${ui.open}" aria-controls="di" title="Dhafra Intelligence">${ICON.mark}<span class="di-btn-l">Intelligence</span>${n ? `<span class="di-btn-n" aria-label="${n} suggestions">${n}</span>` : ''}</button>`;
}

/** One quiet line at the top of the page: the brief on the overview, the top suggestion elsewhere. */
export function mountInline(view) {
  const main = document.getElementById('main');
  main?.querySelector('.di-inline')?.remove();
  // Only on working pages where a suggestion is about what is on screen; nowhere else.
  if (!main || !['fleet', 'observations', 'cases', 'plan', 'wildlife', 'crews'].includes(view) || (view === 'fleet' && route().sub === 'control')) return;
  const s = getState();
  if (!mayAssist(s)) return;
  let inner = '';
  if (view === 'overview') {
    const b = brief(s, { now: nowIso() });
    inner = `<span class="di-in-k">${ICON.mark}Today</span><span class="di-in-t">${b.lines.map((l) => `<a href="${l.href}" class="di-in-x ${l.tone ?? ''}"><b>${l.n}</b> ${esc(l.text)}</a>`).join('<i>·</i>')}</span><button type="button" class="di-in-b" data-di="open">Ask</button>`;
  } else {
    const own = { fleet: ['fleet:'], plan: ['auth:'], observations: ['incident:', 'dup:'], cases: ['blocked:', 'assign:', 'escalate:', 'closure:'], crews: ['blocked:', 'assign:'], wildlife: ['auth:sensor'] }[view] ?? [];
    const mine = pageInsights(s, view).filter((x) => own.some((k) => x.key.startsWith(k)));
    const top = mine.find((x) => x.mode !== 'monitor') ?? mine[0];
    if (!top) return;
    inner = `<span class="di-in-k">${ICON.mark}${MODES[top.mode].label}</span><span class="di-in-t"><b>${esc(top.title)}</b> <span class="muted">${esc(top.detail)}</span></span><button type="button" class="di-in-b" data-di="open" data-key="${esc(top.key)}">Review</button><button type="button" class="di-in-z" data-di="hide" data-key="${esc(top.key)}" aria-label="Dismiss" title="Dismiss">${ICON.x}</button>`;
  }
  const el = document.createElement('div');
  el.className = 'di-inline';
  el.setAttribute('role', 'note');
  el.innerHTML = inner;
  main.prepend(el);
}

// ------------------------------------------------------------------ panel

function chip(status) { const st = STATUS[status]; return `<span class="di-chip t-${st.tone}">${esc(st.label)}</span>`; }

function insightCard(x, s) {
  const confirm = ui.confirm?.key === x.key ? ui.confirm : null;
  const acts = x.actions.map((a, i) => {
    if (a.href) return `<a class="btn sm ${i === 0 ? '' : 'ghost'}" href="${a.href}" data-di="nav">${esc(a.label)}</a>`;
    if (a.ask) return `<button type="button" class="btn sm" data-di="ask" data-text="${esc(a.ask)}">${esc(a.label)}</button>`;
    if (a.draft) return `<button type="button" class="btn sm primary" data-di="draftdoc" data-kind="${a.draft}" data-case="${esc(a.caseId)}">${esc(a.label)}</button>`;
    if (a.action) { const pol = policy(a.actionId); const ok = can(user(s), ACTIONS[a.actionId].cap, s.roles).ok; return `<button type="button" class="btn sm primary" data-di="propose" data-key="${esc(x.key)}" data-i="${i}" ${pol.allowed && ok ? '' : 'disabled'} title="${ok ? esc(pol.reason) : 'Your role cannot do this.'}">${esc(a.label)}</button>`; }
    return '';
  }).join('');
  return `<li class="di-card tone-${x.tone}" data-key="${esc(x.key)}">
    <div class="di-card-h"><span class="di-mode m-${x.mode}">${MODES[x.mode].label}</span><div class="di-card-x"><button type="button" data-di="snooze" data-key="${esc(x.key)}" title="Hide for 4 hours">Snooze</button><button type="button" data-di="hide" data-key="${esc(x.key)}" title="Dismiss">Dismiss</button></div></div>
    <b class="di-card-t">${esc(x.title)}</b><p>${esc(x.detail)}</p>
    ${x.evidence?.length ? `<details class="di-ev"><summary>Evidence · ${x.evidence.length}</summary><ul>${x.evidence.map((e) => `<li>${esc(e)}</li>`).join('')}</ul></details>` : ''}
    ${confirm ? `<div class="di-approve"><b>Approval needed</b><p>This will: ${esc(confirm.what)}. It is recorded in the audit log under your name.</p><div class="row"><button type="button" class="btn sm primary" data-di="approve">Approve</button><button type="button" class="btn sm ghost" data-di="reject">Reject</button></div></div>` : `<div class="di-acts">${acts}</div>`}
  </li>`;
}

function fieldRow(f, d) {
  const s = getState();
  const p = d.plan;
  let control = `<span class="di-v ${f.value ? '' : 'none'}">${esc(f.value ?? 'Not available')}</span>`;
  const startGst = p ? new Date(Date.parse(p.startUtc) + 4 * 3600000).toISOString() : null;
  if (f.key === 'aircraft' && f.options) control = `<select data-di-f="uav">${f.options.map((o) => `<option value="${o.id}" ${o.id === d.pick ? 'selected' : ''}>${esc(o.label)}${o.ok ? '' : ` (${esc(o.why ?? 'not ready')})`}</option>`).join('')}${d.pick ? '' : '<option selected disabled>Choose</option>'}</select>`;
  if (f.key === 'pilot' && f.options) control = `<select data-di-f="pilotId">${f.options.map((o) => `<option value="${o.id}" ${p?.pilotId === o.id ? 'selected' : ''}>${esc(o.label)}${o.ok ? '' : ' (no valid licence)'}</option>`).join('')}</select>`;
  if (f.key === 'place') control = `<select data-di-f="place"><option value="" ${f.value ? '' : 'selected'} disabled>Choose a location</option>${[...s.zones.map((z) => ['zone', z]), ...(s.protectedAreas ?? []).map((z) => ['protected_area', z])].map(([k, z]) => `<option value="${k}:${z.id}" ${f.value === z.name ? 'selected' : ''}>${esc(z.name)}</option>`).join('')}</select>`;
  if (f.key === 'date' && startGst) control = `<input type="date" data-di-f="day" value="${startGst.slice(0, 10)}">`;
  if (f.key === 'start' && startGst) control = `<input type="time" data-di-f="time" value="${startGst.slice(11, 16)}">`;
  if (f.key === 'duration' && p) control = `<span class="di-num"><input type="number" min="5" max="240" step="5" data-di-f="durationMin" value="${p.durationMin}"> min</span>`;
  if (f.key === 'altitude' && p) control = `<span class="di-num"><input type="number" min="10" max="150" step="5" data-di-f="altM" value="${p.maxAltM}"> m AGL</span>`;
  return `<li class="di-f s-${f.status}"><div class="di-f-h"><span>${esc(f.label)}</span>${chip(f.status)}</div>${control}<small>${esc(f.source)}</small></li>`;
}

/** Corrections a person can apply to the draft, each from a failing check. */
function fixesFor(d) {
  const s = getState();
  const out = [];
  const fails = d.checks.filter((c) => c.status === 'fail');
  const aircraftBad = fails.some((c) => ['registration', 'remoteId', 'fleet', 'sensor', 'conflict'].includes(c.id)) || (d.fields.find((f) => f.key === 'aircraft')?.status === 'confirm');
  if (aircraftBad) {
    const alt = rankAircraft(s, d.want, { startUtc: d.plan?.startUtc, durationMin: d.plan?.durationMin ?? 40 }).find((r) => r.ok && r.id !== d.pick);
    if (alt) out.push({ k: 'uav', v: alt.id, label: `Use ${alt.id} (${alt.short})`, why: alt.reasons[0] });
  }
  if (fails.some((c) => c.id === 'pilot')) { const p = REGISTRY.pilots.find((x) => x.licence && Date.parse(x.validTo ?? 0) > Date.parse(d.plan.startUtc) + d.plan.durationMin * 60000); if (p) out.push({ k: 'pilotId', v: p.id, label: `Assign ${p.name}`, why: `Licence ${p.licence}, valid to ${gstDate(p.validTo)}` }); }
  if (fails.some((c) => c.id === 'altitude')) out.push({ k: 'altM', v: 60, label: 'Lower the altitude to 60 m', why: 'Under the 90 m scenario ceiling; meets the 60 m roost buffer.' });
  if (fails.some((c) => c.id === 'window')) out.push({ k: 'durationMin', v: 60, label: 'Shorten the window to 60 min', why: 'The scenario maximum is 120 min; one battery covers about 25 to 35 min.' });
  return out;
}

function draftView(d) {
  const s = getState();
  const r = d.readiness;
  const fixes = fixesFor(d);
  const saved = ui.saved ? byId(s.authorizations ?? [], ui.saved) : null;
  const rec = saved;
  const steps = d.steps.map((x) => `<li class="done">${ICON.ok}<span>${esc(x.label)}</span>${x.note ? `<small>${esc(x.note)}</small>` : ''}</li>`).join('');
  return `<div class="di-draft">
    <button type="button" class="di-back" data-di="back">‹ Back</button>
    <p class="di-req">“${esc(d.request.text)}”</p>
    <ol class="di-steps">${steps}</ol>
    <section class="di-sum ${r.internal === 'ready' ? 'ok' : 'bad'}">
      <div class="di-sum-h"><span>Internal readiness</span><b>${r.internal === 'ready' ? 'Ready for review' : `${r.blocking.length} blocking`}</b></div>
      ${r.blocking.length ? `<ul class="di-blk">${r.blocking.slice(0, 4).map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : `<p>${r.ready.length} checks pass${r.conditions.length ? `; ${r.conditions.length} become conditions (${esc(r.conditions.join(', ').toLowerCase())})` : ''}.</p>`}
      ${r.next.length ? `<div class="di-next"><span>Next</span>${r.next.map((x) => `<em>${esc(x)}</em>`).join('')}</div>` : ''}
      ${fixes.length ? `<div class="di-fixes"><span>Proposed corrections</span>${fixes.map((f) => `<button type="button" class="di-fix" data-di="fix" data-k="${f.k}" data-v="${esc(f.v)}"><b>${esc(f.label)}</b><small>${esc(f.why)}</small></button>`).join('')}</div>` : ''}
    </section>
    <section class="di-ext"><span>External authorization</span><p>${rec?.status && !['DRAFT', 'SCREENED', 'SCREEN_FAILED'].includes(rec.status) ? `${esc(rec.ref)}: <b>${esc(STATUS_LABEL[rec.status] ?? rec.status)}</b> by the simulated provider. Not a government decision.` : esc(d.external.text)}</p></section>
    <h4 class="di-h">Mission fields <small>${d.fields.filter((f) => f.status === 'confirm').length} to confirm · ${d.fields.filter((f) => f.status === 'missing').length} missing</small></h4>
    <ul class="di-fields">${d.fields.map((f) => fieldRow(f, d)).join('')}</ul>
    <details class="di-more"><summary>Documents for the request <small>${d.documents.filter((x) => x.status === 'missing').length} not held</small></summary><ul class="di-docs">${d.documents.map((x) => `<li>${chip(x.status)}<span><b>${esc(x.label)}</b><small>${esc(x.note)}</small></span></li>`).join('')}</ul></details>
    <details class="di-more"><summary>Risk assessment draft <small>${d.risk.length} items</small></summary><ul class="di-risk">${d.risk.map((x) => `<li><span class="lv ${x.level}">${esc(x.level)}</span><span><b>${esc(x.hazard)}</b><small>${esc(x.mitigation)}</small></span></li>`).join('')}</ul></details>
    <details class="di-more"><summary>All checks <small>${d.checks.length}</small></summary><ul class="di-checks">${d.checks.map((c) => `<li class="${c.status}"><b>${esc(c.label)}</b><small>${esc(c.detail)}</small></li>`).join('')}</ul></details>
    ${ui.confirm?.kind === 'save' ? `<div class="di-approve"><b>Approval needed</b><p>This will write: a mission record (draft) for ${esc(d.pick)}, and the preflight check results on it. Nothing is sent outside Dhafra Guard.</p><div class="row"><button type="button" class="btn sm primary" data-di="approve">Approve</button><button type="button" class="btn sm ghost" data-di="reject">Reject</button></div></div>` : ''}
    ${ui.confirm?.kind === 'submit' ? `<div class="di-approve"><b>Approval needed</b><p>This will send ${esc(rec?.ref)} to the simulated provider, which decides in this browser. No authority receives it, and the result is not a permit.</p><div class="row"><button type="button" class="btn sm primary" data-di="approve">Approve</button><button type="button" class="btn sm ghost" data-di="reject">Reject</button></div></div>` : ''}
  </div>`;
}

function draftFoot(d) {
  const s = getState();
  const rec = ui.saved ? byId(s.authorizations ?? [], ui.saved) : null;
  const canPlan = can(user(s), 'PLAN_MISSION', s.roles).ok;
  if (rec) {
    const sent = !['DRAFT', 'SCREENED', 'SCREEN_FAILED', 'CANCELLED'].includes(rec.status);
    return `<div class="di-foot"><a class="btn ghost" href="#/plan/${rec.id}" data-di="nav">Open ${esc(rec.ref)}</a>${!sent && rec.status === 'SCREENED' ? `<button type="button" class="btn primary" data-di="submit" ${canPlan ? '' : 'disabled'}>Send to simulated provider</button>` : sent ? `<span class="di-done">${ICON.ok}${esc(STATUS_LABEL[rec.status] ?? rec.status)} (simulated)</span>` : `<button type="button" class="btn" data-di="undo-save">Cancel the record</button>`}</div>`;
  }
  const ok = d.plan && d.readiness.blocking.filter((b) => !/missing/.test(b)).length >= 0;
  return `<div class="di-foot"><button type="button" class="btn ghost" data-di="discard">Discard</button><button type="button" class="btn primary" data-di="save" ${d.plan && canPlan ? '' : 'disabled'} title="${canPlan ? '' : 'Your role cannot plan missions.'}">${d.readiness.internal === 'ready' ? 'Save and run checks' : 'Save draft with blockers'}</button></div>`;
}

function answerView(a) {
  return `<div class="di-ans"><button type="button" class="di-back" data-di="back">‹ Back</button><p class="di-req">“${esc(a.q)}”</p>${a.html}</div>`;
}

function panelHtml() {
  const s = getState();
  const { view } = route();
  const sug = SUGGEST[scopeOf(view)] ?? SUGGEST.overview;
  const list = pageInsights(s, view);
  const all = insights(s, { now: nowIso() });
  const tasks = (s.intel?.tasks ?? []).slice().reverse();
  let body = '';
  if (!mayAssist(s)) body = `<p class="di-empty">Sign in as a staff role to use Dhafra Intelligence. Public reporters see the public pages only.</p>`;
  else if (ui.note) body = `<div class="di-ans"><button type="button" class="di-back" data-di="back">‹ Back</button><h4 class="di-h">${esc(ui.note.title)}</h4><textarea class="di-note" rows="9">${esc(ui.note.body)}</textarea><small class="di-src">Sources: ${esc(ui.note.sources.join(', '))}. Draft only: nothing is sent.</small><div class="row"><button type="button" class="btn sm primary" data-di="copy">Copy</button><button type="button" class="btn sm ghost" data-di="back">Close</button></div></div>`;
  else if (ui.draft) body = draftView(ui.draft);
  else if (ui.answer) body = answerView(ui.answer);
  else if (ui.tab === 'tasks') body = tasks.length ? `<ul class="di-tasks">${tasks.map((t) => `<li><div><b>${esc(t.title)}</b><small>${esc(new Date(t.updatedAt ?? t.createdAt).toLocaleString('en-GB', { timeZone: 'Asia/Dubai', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }))} GST · ${esc(s.users.find((u) => u.id === t.by)?.name ?? t.by)}</small>${t.note ? `<small>${esc(t.note)}</small>` : ''}</div><span class="di-ts st-${t.status}">${esc({ running: 'Running', waiting: 'Waiting for confirmation', done: 'Done', rejected: t.note === 'Closed without saving.' ? 'Not saved' : 'Rejected', failed: 'Failed', undone: 'Undone' }[t.status])}</span></li>`).join('')}</ul>` : '<p class="di-empty">No tasks yet. Ask for a mission draft or act on a suggestion; each one is kept here with its time and who confirmed it.</p>';
  else body = list.length ? `<ul class="di-cards">${list.map((x) => insightCard(x, s)).join('')}</ul>` : `<p class="di-empty">Nothing needs you on this page. ${all.length ? `${all.length} suggestion${all.length === 1 ? '' : 's'} on other pages: switch to <button type="button" class="linkish" data-di="all">all suggestions</button>.` : ''}</p>`;
  if (ui.tab === 'all' && !ui.draft && !ui.answer && !ui.note && mayAssist(s)) body = all.length ? `<ul class="di-cards">${all.map((x) => insightCard(x, s)).join('')}</ul>` : '<p class="di-empty">No suggestions right now.</p>';
  const foot = ui.draft && mayAssist(s) && !ui.note && !ui.confirm ? draftFoot(ui.draft) : '';
  return `<div class="di-grab" aria-hidden="true"></div>
    <header class="di-h1"><div><b>Dhafra Intelligence</b><small title="${esc(ENGINE.note)}">${esc(ENGINE.label)} · no language model</small></div><button type="button" class="di-close" data-di="close" aria-label="Close">${ICON.x}</button></header>
    <div class="di-modes" role="list">${Object.entries(MODES).map(([k, m]) => `<span role="listitem" class="di-mode m-${k}" title="${esc(m.note)}">${m.label}</span>`).join('')}</div>
    ${mayAssist(s) ? `<form class="di-ask" data-di-form><input name="q" value="${esc(ui.text)}" placeholder="Ask, or request a mission" autocomplete="off" aria-label="Request"><button type="submit" aria-label="Send">${ICON.send}</button></form>
    ${ui.draft || ui.answer || ui.note ? '' : `<div class="di-sugg">${sug.map((q) => `<button type="button" data-di="ask" data-text="${esc(q)}">${esc(q)}</button>`).join('')}</div>
    <div class="di-tabs" role="tablist"><button type="button" role="tab" data-di="tab" data-tab="page" aria-selected="${ui.tab === 'page'}">This page${list.length ? ` <i>${list.length}</i>` : ''}</button><button type="button" role="tab" data-di="tab" data-tab="all" aria-selected="${ui.tab === 'all'}">All${all.length ? ` <i>${all.length}</i>` : ''}</button><button type="button" role="tab" data-di="tab" data-tab="tasks" aria-selected="${ui.tab === 'tasks'}">Activity</button></div>`}` : ''}
    <div class="di-body">${body}</div>${foot}`;
}

function paint() {
  if (!root) return;
  const keep = root.querySelector('.di-body')?.scrollTop ?? 0;
  root.innerHTML = panelHtml();
  root.classList.toggle('open', ui.open);
  root.setAttribute('aria-hidden', String(!ui.open));
  document.documentElement.classList.toggle('di-open', ui.open);
  const b = root.querySelector('.di-body'); if (b) b.scrollTop = keep;
  document.querySelectorAll('.di-btn').forEach((x) => x.setAttribute('aria-expanded', String(ui.open)));
}

export function openIntel({ key = null, text = null } = {}) {
  ui.open = true;
  if (key) { ui.draft = null; ui.answer = null; ui.note = null; ui.tab = pageInsights(getState(), route().view).some((x) => x.key === key) ? 'page' : 'all'; }
  paint();
  if (text) ask(text);
  if (key) requestAnimationFrame(() => root.querySelector(`.di-card[data-key="${CSS.escape(key)}"]`)?.scrollIntoView({ block: 'nearest' }));
}
function closeIntel() { ui.open = false; paint(); }

// ------------------------------------------------------------------ requests

function record(task) { const r = act({ type: 'INTEL_TASK', task }); return r.ok ? r.data.taskId : null; }

function redraft() {
  const d = draftMission(getState(), ui.draft?.request.text ?? ui.text, { now: nowIso(), overrides: ui.overrides });
  ui.draft = d;
  if (ui.taskId) record({ id: ui.taskId, title: `Mission draft: ${d.request.text.slice(0, 80)}`, status: 'waiting', steps: d.steps.map((x) => ({ label: x.label })) });
}

function listAnswer(q, keys, empty) {
  const s = getState();
  const items = insights(s, { now: nowIso() }).filter((x) => keys.some((k) => x.key.startsWith(k)));
  ui.answer = { q, html: items.length ? `<ul class="di-cards">${items.map((x) => insightCard(x, s)).join('')}</ul>` : `<p class="di-empty">${esc(empty)}</p>` };
}

/** A draft left without saving is closed in the task history, not left waiting. */
function settleDraft() {
  if (ui.taskId && ui.draft && !ui.saved) record({ id: ui.taskId, title: `Mission draft: ${ui.draft.request.text.slice(0, 80)}`, status: 'rejected', note: 'Closed without saving.' });
  ui.taskId = null;
}

function ask(text) {
  const q = String(text ?? '').trim();
  if (!q) return;
  settleDraft();
  ui.text = q; ui.answer = null; ui.note = null; ui.confirm = null; ui.saved = null;
  const s = getState();
  if (/attention|today|brief|summary|what.*(need|should)/i.test(q)) {
    const b = brief(s, { now: nowIso() });
    ui.draft = null;
    ui.answer = { q, html: `<ul class="di-brief">${b.lines.map((l) => `<li><a href="${l.href}" data-di="nav" class="${l.tone ?? ''}"><b>${l.n}</b> ${esc(l.text)}</a></li>`).join('')}</ul><p class="di-src">Counted from the records at ${esc(gstTime(b.at))} GST.</p>` };
  } else if (/overdue|late|escalat/i.test(q)) { ui.draft = null; listAnswer(q, ['escalate:'], 'No case is overdue.'); }
  else if (/duplicate/i.test(q)) { ui.draft = null; listAnswer(q, ['dup:'], 'No open reports of the same type within 150 m and 48 h of each other.'); }
  else if (/crew|assign|dispatch/i.test(q)) { ui.draft = null; listAnswer(q, ['assign:'], 'No prioritised case is waiting for a crew.'); }
  else if (/closure|close|report/i.test(q)) { ui.draft = null; listAnswer(q, ['closure:'], 'No clean-up is finished and waiting for a report.'); }
  else if (/ready to become|cases? from|incident/i.test(q)) { ui.draft = null; listAnswer(q, ['incident:'], 'No reviewed capture is waiting for a case.'); }
  else if (/grounded|replace|cover|unavailable/i.test(q)) { ui.draft = null; listAnswer(q, ['fleet:replace:'], 'Every aircraft is available.'); }
  else {
    const d = draftMission(s, q, { now: nowIso() });
    if (!d.request.understood) {
      ui.draft = null;
      ui.answer = { q, html: `<p class="di-empty">I can draft missions and point to work that needs a person. I did not find a task or a place in this request. Try one of these:</p><div class="di-sugg">${SUGGEST.plan.map((x) => `<button type="button" data-di="ask" data-text="${esc(x)}">${esc(x)}</button>`).join('')}</div>` };
    } else {
      ui.overrides = {}; ui.draft = d;
      ui.taskId = record({ title: `Mission draft: ${q.slice(0, 80)}`, kind: 'mission', status: 'waiting', steps: d.steps.map((x) => ({ label: x.label })) });
    }
  }
  paint();
}

function setOverride(k, v) {
  if (k === 'day') { const [y, m, dd] = v.split('-').map(Number); ui.overrides.day = { y, m: m - 1, d: dd }; }
  else if (k === 'place') { const [kind, id] = v.split(':'); ui.overrides.place = { kind, id }; }
  else if (['altM', 'durationMin'].includes(k)) ui.overrides[k] = Number(v);
  else ui.overrides[k] = v;
  if (k === 'uav' || k === 'place') ui.overrides.need = ui.draft?.want;
  redraft();
  paint();
}

function proposed(key, i) {
  const s = getState();
  const x = insights(s, { now: nowIso() }).find((y) => y.key === key);
  const a = x?.actions[i];
  if (!a?.action) return;
  const what = a.action.type === 'ASSIGN_CREW' ? `assign ${byId(s.crews, a.action.crewId)?.name} to ${byId(s.cases, a.action.caseId)?.ref}` : a.action.type === 'CREATE_CASE' ? `open a case from ${byId(s.observations, a.action.observationId)?.title}` : a.action.type === 'LINK_DUPLICATE' ? `link the report to ${byId(s.cases, a.action.caseId)?.ref} as a duplicate` : ACTIONS[a.actionId].label.toLowerCase();
  ui.confirm = { kind: 'insight', key, action: a.action, actionId: a.actionId, what, title: x.title };
  paint();
}

function approve() {
  const c = ui.confirm;
  if (!c) return;
  ui.confirm = null;
  const s0 = getState();
  if (c.kind === 'insight') {
    const r = act(c.action);
    if (!r.ok) { toast(r.error, { error: true }); record({ title: c.title, status: 'failed', kind: c.actionId, note: r.error }); paint(); return; }
    const s = getState();
    const ref = r.data?.caseId ? byId(s.cases, r.data.caseId)?.ref : null;
    record({ title: `${ACTIONS[c.actionId].label}: ${c.what}`, status: 'done', kind: c.actionId, note: `Approved by ${user(s)?.name}.${ref ? ` Created ${ref}.` : ''}` });
    toast(`Done: ${c.what}.`);
  }
  if (c.kind === 'save') {
    const d = ui.draft;
    const r = act({ type: 'AUTH_CREATE', plan: d.plan });
    if (!r.ok) { toast(r.error, { error: true }); paint(); return; }
    const id = r.data.authId;
    act({ type: 'AUTH_STEP', authId: id, step: 'SCREEN' });
    ui.saved = id;
    const rec = byId(getState().authorizations, id);
    if (ui.taskId) record({ id: ui.taskId, title: `Mission draft: ${d.request.text.slice(0, 80)}`, status: 'done', refs: [id], note: `Saved as ${rec.ref} (${STATUS_LABEL[rec.status]}), approved by ${user(getState())?.name}.`, steps: [...d.steps.map((x) => ({ label: x.label })), { label: `Saved as ${rec.ref}` }] });
    toast(`${rec.ref} saved and screened: ${STATUS_LABEL[rec.status]}.`, { buttons: [{ label: 'Undo', onClick: () => { act({ type: 'AUTH_STEP', authId: id, step: 'CANCEL', reason: 'Undone from Dhafra Intelligence.' }); ui.saved = null; record({ id: ui.taskId, title: `Mission draft: ${d.request.text.slice(0, 80)}`, status: 'undone' }); paint(); } }] });
  }
  if (c.kind === 'submit') {
    const id = ui.saved;
    for (const step of ['SUBMIT', 'REVIEW', 'DECIDE']) { const r = act({ type: 'AUTH_STEP', authId: id, step }); if (!r.ok) { toast(r.error, { error: true }); break; } }
    const rec = byId(getState().authorizations, id);
    record({ title: `Simulated provider: ${rec.ref}`, status: 'done', kind: 'auth.submit.sim', refs: [id], note: `${STATUS_LABEL[rec.status]} by the simulated provider. Not a government decision.` });
    toast(`${rec.ref}: ${STATUS_LABEL[rec.status]} (simulated).`);
  }
  void s0;
  paint();
}

function hide(key, until = null) {
  const r = act({ type: 'INTEL_HIDE', key, until });
  if (!r.ok) { toast(r.error, { error: true }); return; }
  toast(until ? 'Snoozed for 4 hours.' : 'Dismissed.', { buttons: [{ label: 'Undo', onClick: () => { act({ type: 'INTEL_HIDE', key, show: true }); paint(); } }] });
  paint();
}

function openClosure(caseId) {
  const s = getState();
  const c = closureDraft(s, caseId);
  if (!c) return;
  const img = (a, cap) => `<figure><img src="${esc(a.src)}" alt=""><figcaption>${esc(cap)}</figcaption></figure>`;
  const dlg = document.createElement('dialog');
  dlg.className = 'adoc-dlg';
  dlg.innerHTML = `<div class="adoc-bar"><b>${esc(c.title)}</b><span class="sim-flag">Draft</span><span class="grow"></span><button type="button" class="btn sm" data-x="print">Print or save as PDF</button><button type="button" class="btn sm primary" data-x="close">Close</button></div>
    <article class="adoc"><div class="adoc-ban di-ban">Draft prepared by Dhafra Intelligence from the case record · a reviewer checks it before use</div>
    <header class="adoc-h"><div class="adoc-brand"><img src="assets/brand/kit/emblem-transparent.png" alt=""><div><b>Dhafra Guard</b><span>Clean Coast · Al Dhafra</span></div></div><div class="adoc-ttl"><span>Case closure report</span><h1>${esc(c.ref)}</h1></div><dl class="adoc-id"><dt>Zone</dt><dd>${esc(c.zone)}</dd><dt>Status</dt><dd>${esc(c.status.toLowerCase().replace(/_/g, ' '))}</dd></dl></header>
    <section class="adoc-card"><h2>Before and after</h2><div class="di-ba">${c.before.map((a) => img(a, 'Before: first capture')).join('')}${c.after.map((a) => img(a, 'After: crew photo')).join('')}${c.recheck.map((a) => img(a, 'After: drone re-check')).join('')}</div>${c.quantity ? `<p>Collected: ${esc([c.quantity.bags != null ? `${c.quantity.bags} bag${c.quantity.bags === 1 ? '' : 's'}` : null, c.quantity.weightKg != null ? `${c.quantity.weightKg} kg` : null].filter(Boolean).join(', ') || 'not recorded')} (${esc(c.quantity.method ?? 'recorded')} by the crew).</p>` : ''}</section>
    ${c.missing.length ? `<section class="adoc-card"><h2>Not yet in the record</h2><ul class="adoc-ul">${c.missing.map((m) => `<li>${esc(m)}</li>`).join('')}</ul></section>` : ''}
    <section class="adoc-card"><h2>History</h2><table class="adoc-t adoc-hist">${c.events.map((e) => `<tr><td>${esc(new Date(e.at).toLocaleString('en-GB', { timeZone: 'Asia/Dubai', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }))}</td><td>${esc(e.summary)}</td></tr>`).join('')}</table></section>
    <footer class="adoc-f"><p>Scenario data. Quantities are what the crew recorded; nothing is estimated from imagery.</p></footer></article>`;
  document.body.append(dlg);
  dlg.addEventListener('click', (e) => { const x = e.target.closest('[data-x]')?.dataset.x; if (x === 'close') dlg.close(); if (x === 'print') { document.documentElement.classList.add('printing-adoc'); window.print(); document.documentElement.classList.remove('printing-adoc'); } });
  dlg.addEventListener('close', () => dlg.remove());
  dlg.showModal();
  record({ title: `Closure report drafted: ${c.ref}`, status: 'done', kind: 'report.closure', refs: [caseId], note: c.missing.length ? `Missing: ${c.missing.join('; ')}.` : 'Evidence complete.' });
}

// ------------------------------------------------------------------ wiring

export function mountIntel() {
  if (root) return;
  root = document.createElement('aside');
  root.id = 'di';
  root.className = 'di';
  root.setAttribute('aria-label', 'Dhafra Intelligence');
  root.setAttribute('aria-hidden', 'true');
  const shade = document.createElement('div');
  shade.className = 'di-shade';
  shade.addEventListener('click', closeIntel);
  document.body.append(shade, root);
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-di]');
    if (!b) return;
    const k = b.dataset.di;
    if (k === 'toggle') { ui.open ? closeIntel() : openIntel(); return; }
    if (k === 'open') { openIntel({ key: b.dataset.key ?? null }); return; }
    if (k === 'close') { closeIntel(); return; }
    if (k === 'nav') { if (window.matchMedia('(max-width: 640px)').matches) closeIntel(); return; }
    if (k === 'ask') { ui.open = true; ask(b.dataset.text); return; }
    if (k === 'tab') { ui.tab = b.dataset.tab; paint(); return; }
    if (k === 'all') { ui.tab = 'all'; paint(); return; }
    if (k === 'back') { settleDraft(); ui.draft = null; ui.answer = null; ui.note = null; ui.confirm = null; ui.saved = null; ui.text = ''; paint(); return; }
    if (k === 'discard') { if (ui.taskId) record({ id: ui.taskId, title: `Mission draft: ${ui.draft.request.text.slice(0, 80)}`, status: 'rejected', note: 'Discarded by the user.' }); ui.draft = null; ui.taskId = null; ui.text = ''; paint(); return; }
    if (k === 'fix') { setOverride(b.dataset.k, b.dataset.v); return; }
    if (k === 'save') { ui.confirm = { kind: 'save' }; paint(); root.querySelector('.di-approve')?.scrollIntoView({ block: 'nearest' }); return; }
    if (k === 'submit') { ui.confirm = { kind: 'submit' }; paint(); root.querySelector('.di-approve')?.scrollIntoView({ block: 'nearest' }); return; }
    if (k === 'undo-save') { act({ type: 'AUTH_STEP', authId: ui.saved, step: 'CANCEL', reason: 'Cancelled from Dhafra Intelligence.' }); ui.saved = null; paint(); return; }
    if (k === 'propose') { proposed(b.dataset.key, Number(b.dataset.i)); return; }
    if (k === 'approve') { approve(); return; }
    if (k === 'reject') { const c = ui.confirm; ui.confirm = null; record({ title: c?.title ?? (c?.kind === 'save' ? 'Save mission draft' : 'Send to simulated provider'), status: 'rejected', note: 'Rejected by the user.' }); paint(); return; }
    if (k === 'hide') { hide(b.dataset.key); return; }
    if (k === 'snooze') { hide(b.dataset.key, new Date(Date.now() + 4 * 3600000).toISOString()); return; }
    if (k === 'draftdoc') {
      if (b.dataset.kind === 'closure') { openClosure(b.dataset.case); return; }
      const n = escalationDraft(getState(), b.dataset.case, nowIso());
      ui.note = n; record({ title: n.title, status: 'waiting', kind: 'report.escalation', refs: [b.dataset.case], note: 'Draft ready for review.' }); ui.open = true; paint(); return;
    }
    if (k === 'copy') { const t = root.querySelector('.di-note')?.value ?? ''; navigator.clipboard?.writeText(t).then(() => toast('Copied. Nothing was sent.'), () => toast('Copy failed: select the text instead.', { error: true })); return; }
  });
  document.addEventListener('submit', (e) => { const f = e.target.closest('[data-di-form]'); if (!f) return; e.preventDefault(); ask(new FormData(f).get('q')); });
  document.addEventListener('change', (e) => { const el = e.target.closest('[data-di-f]'); if (el && el.value) setOverride(el.dataset.diF, el.value); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && ui.open && !document.querySelector('dialog[open]')) closeIntel(); });
  subscribe(() => { if (ui.open && !root.contains(document.activeElement)) paint(); });
  window.addEventListener('hashchange', () => { if (ui.open && !ui.draft) { ui.answer = null; paint(); } });
}
