// Operations agent page and loop. The loop runs while the console is open. It reads the shared
// state, asks the domain agents what is next, and either queues the step for a person or, where
// the policy allows it, runs it after a countdown that anyone can stop. Steps run as the signed-in
// person through persist.act(), so permissions, sync and the audit log work exactly as for a click.

import { html, raw, esc, pageHead } from './dom.js';
import { getState, act, subscribe } from './persist.js';
import { currentUser } from '../domain/store.js';
import { AGENTS, POLICY_TYPES, LEVELS, LEVEL_LABEL, DEFAULT_POLICY, survey, decide } from '../domain/agent.js';
import { toast } from './components.js';
import { opsPlanSection } from './opsplan.js';

const KEY = 'dhafra-guard.agent.v1';
const COUNTDOWN_S = 12;

function loadCfg() {
  try {
    const c = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return { paused: Boolean(c.paused), policy: { ...DEFAULT_POLICY, ...(c.policy ?? {}) }, feed: Array.isArray(c.feed) ? c.feed.slice(0, 80) : [], held: c.held ?? {}, aside: c.aside ?? {} };
  } catch { return { paused: false, policy: { ...DEFAULT_POLICY }, feed: [], held: {}, aside: {} }; }
}
const cfg = loadCfg();
const pending = new Map(); // proposal id -> run-at ms
function saveCfg() { try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch { /* private mode: settings last for this tab */ } }

function log(entry) {
  cfg.feed.unshift({ at: new Date().toISOString(), ...entry });
  cfg.feed = cfg.feed.slice(0, 80);
  saveCfg();
}

/** Proposals with what happens to each one for the person signed in here. */
export function agentPlan(s = getState()) {
  const user = currentUser(s);
  const sv = survey(s);
  const items = sv.proposals.map((p) => {
    let d = user ? decide(s, user, p, cfg.policy) : { mode: 'blocked', why: 'Sign in first.' };
    if (d.mode === 'auto' && (cfg.paused || cfg.held[p.id])) d = { mode: 'ask', why: cfg.paused ? 'The agent is paused.' : 'You stopped the countdown, so it waits for you.' };
    return { ...p, ...d };
  });
  return { ...sv, items, user };
}

/** How many steps wait for this person (nav badge). */
export function agentAsks(s) { return agentPlan(s).items.filter((p) => p.mode === 'ask' && !cfg.aside[p.id]).length; }

function run(p, action, how) {
  const r = act({ ...action, via: 'agent' });
  const agent = AGENTS.find((a) => a.id === p.agent)?.name ?? 'Agent';
  if (r.ok) log({ agent, title: p.title, outcome: how, by: currentUser(getState())?.name ?? null, ref: p.ref });
  else { log({ agent, title: p.title, outcome: 'failed', note: r.error }); toast(r.error ?? 'The step did not run.'); }
  if (location.hash.startsWith('#/agent')) onTick?.();
  return r;
}

let timer = null;
let onTick = null;
/** Start the loop once. `rerender` redraws the page when the agent changes something only it knows. */
export function startAgent(rerender) {
  onTick = rerender;
  if (timer) return;
  timer = setInterval(tick, 1000);
  subscribe(() => { for (const id of [...pending.keys()]) if (!agentPlan().items.some((p) => p.id === id && p.mode === 'auto')) pending.delete(id); });
}

function tick() {
  const plan = agentPlan();
  const now = Date.now();
  let changed = false;
  for (const p of plan.items) {
    if (p.mode !== 'auto') continue;
    if (!pending.has(p.id)) { pending.set(p.id, now + COUNTDOWN_S * 1000); changed = true; continue; }
    if (now >= pending.get(p.id)) { pending.delete(p.id); run(p, p.action, 'auto'); return; }
  }
  for (const id of [...pending.keys()]) if (!plan.items.some((p) => p.id === id && p.mode === 'auto')) { pending.delete(id); changed = true; }
  // Live countdowns without a full redraw.
  document.querySelectorAll('[data-cd]').forEach((el) => {
    const at = pending.get(el.dataset.cd);
    if (at) el.textContent = `${Math.max(0, Math.ceil((at - now) / 1000))} s`;
  });
  if (changed && location.hash.startsWith('#/agent')) onTick?.();
}

// ---------- view: orchestration canvas ----------

const CW = 1240, CH = 470;
const SOURCES = [
  { id: 'src_sat', label: 'Satellite' },
  { id: 'src_drones', label: 'Drone patrols' },
  { id: 'src_reports', label: 'Public reports' },
  { id: 'src_tide', label: 'Tide and weather' },
  { id: 'src_sensors', label: 'Coast sensors' },
  { id: 'src_fleet', label: 'Fleet health' },
];
const PIPE = [
  { id: 'events', x: 200, w: 140, title: 'Live events', sub: 'Sense · fuse' },
  { id: 'hub', x: 372, w: 196, title: 'Dhafra Guard agent', sub: 'Orchestrator', hero: true },
  { id: 'decide', x: 600, w: 128, title: 'Proposals', sub: 'Decide' },
  { id: 'policy', x: 752, w: 128, title: 'Guardrails', sub: 'Check' },
  { id: 'approve', x: 904, w: 128, title: 'Your approval', sub: 'You decide' },
  { id: 'execute', x: 1056, w: 128, title: 'Execute', sub: 'Act' },
];
const PY = 52, PH = 62;
const OUTCOME_N = { id: 'outcome', x: 1056, y: 170, w: 128, title: 'Verified clean', sub: 'Outcome' };
const AGENT_ROW = [
  { id: 'vision', title: 'Vision agent' }, { id: 'triage', title: 'Triage agent' }, { id: 'dispatch', title: 'Dispatch agent' },
  { id: 'verify', title: 'Verify agent' }, { id: 'fleet', title: 'Fleet agent' }, { id: 'sla', title: 'Deadline agent' },
];
const AY = 352, AR = 30;
const ax = (i) => 300 + i * 168;
const svgIcon = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICONS = {
  events: '<path d="M3 12h4l3-7 4 14 3-7h4"/>',
  hub: '<path d="M12 3l1.9 4.6L18.5 9.5l-4.6 1.9L12 16l-1.9-4.6L5.5 9.5l4.6-1.9z"/><path d="M18.5 15.5l.8 1.9 1.9.8-1.9.8-.8 1.9-.8-1.9-1.9-.8 1.9-.8z"/>',
  decide: '<circle cx="6" cy="5" r="2"/><circle cx="6" cy="19" r="2"/><circle cx="18" cy="12" r="2"/><path d="M6 7v10M6 12h4a4 4 0 0 0 4-4V8M14 16a4 4 0 0 0-4-4"/>',
  policy: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M12 8v5M12 16h.01"/>',
  approve: '<circle cx="10" cy="8" r="4"/><path d="M3 21c.8-4 3.8-6 7-6 1.4 0 2.8.4 4 1.1M15.5 19l2 2 4-4"/>',
  execute: '<path d="M13 2L4.5 14H11l-1 8 8.5-12H12z"/>',
  outcome: '<circle cx="12" cy="12" r="9"/><path d="M8 12.5l2.7 2.7L16.2 9.8"/>',
  vision: '<path d="M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8M20 16v2.5a1.5 1.5 0 0 1-1.5 1.5H16M8 20H5.5A1.5 1.5 0 0 1 4 18.5V16"/><path d="M7 12s1.8-3.5 5-3.5 5 3.5 5 3.5-1.8 3.5-5 3.5S7 12 7 12z"/><circle cx="12" cy="12" r="1.2"/>',
  triage: '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 3h6v3H9zM8.5 11h7M8.5 14.5h7M8.5 18h4"/>',
  dispatch: '<path d="M2.5 6.5h11v10h-11zM13.5 10h4.2l3 3.2v3.3h-7.2"/><circle cx="6.5" cy="17.5" r="1.9"/><circle cx="17" cy="17.5" r="1.9"/>',
  verify: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M8.5 12l2.5 2.5 4.5-5"/>',
  fleet: '<circle cx="5.5" cy="5.5" r="2.5"/><circle cx="18.5" cy="5.5" r="2.5"/><circle cx="5.5" cy="18.5" r="2.5"/><circle cx="18.5" cy="18.5" r="2.5"/><path d="M7.5 7.5l2 2M16.5 7.5l-2 2M7.5 16.5l2-2M16.5 16.5l-2-2"/><rect x="9.5" y="9.5" width="5" height="5" rx="1.5"/>',
  sla: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.8 1.8M9.5 2.5h5M19 5l1.5 1.5"/>',
  src_drones: '<circle cx="5.5" cy="5.5" r="2.5"/><circle cx="18.5" cy="5.5" r="2.5"/><circle cx="5.5" cy="18.5" r="2.5"/><circle cx="18.5" cy="18.5" r="2.5"/><path d="M7.5 7.5l2 2M16.5 7.5l-2 2M7.5 16.5l2-2M16.5 16.5l-2-2"/><rect x="9.5" y="9.5" width="5" height="5" rx="1.5"/>',
  src_reports: '<rect x="6.5" y="2.5" width="11" height="19" rx="2.5"/><path d="M10.5 18.5h3M9.5 9l2 2 3.5-3.5"/>',
  src_tide: '<path d="M2 13c2.5 0 2.5-2 5-2s2.5 2 5 2 2.5-2 5-2 2.5 2 5 2M2 18c2.5 0 2.5-2 5-2s2.5 2 5 2 2.5-2 5-2 2.5 2 5 2"/><circle cx="17" cy="5.5" r="2.5"/>',
  src_sensors: '<circle cx="12" cy="12" r="2"/><path d="M8.2 8.2a5.4 5.4 0 0 0 0 7.6M15.8 8.2a5.4 5.4 0 0 1 0 7.6M5.3 5.3a9.5 9.5 0 0 0 0 13.4M18.7 5.3a9.5 9.5 0 0 1 0 13.4"/>',
  src_sat: '<path d="M13 7l4 4M5.5 13.5l5 5M9.5 9.5l5 5"/><rect x="8" y="8" width="6" height="6" rx="1" transform="rotate(45 11 11)"/><path d="M15 3l6 6-2.5 2.5-6-6zM3 15l6 6 2.5-2.5-6-6z"/><path d="M17 15.5a5 5 0 0 1-1.5 3.5M19.5 15a8 8 0 0 1-2.5 6"/>',
  src_fleet: '<rect x="2.5" y="7" width="16" height="10" rx="2"/><path d="M21 10.5v3M6.5 10v4M10 10v4M13.5 10v4"/>',
};
// One colour per step and agent, used as a soft tint behind its icon.
const TINT = { events: 'var(--dg-sea-600)', hub: 'var(--dg-navy-800)', decide: 'var(--dg-green-600)', policy: 'var(--dg-amber-600)', approve: 'var(--dg-amber-600)', execute: 'var(--dg-navy-800)', outcome: 'var(--dg-green-800)', vision: 'var(--dg-sea-600)', triage: 'var(--dg-amber-600)', dispatch: 'var(--dg-green-600)', verify: 'var(--dg-navy-800)', fleet: 'var(--dg-sea-400)', sla: 'var(--dg-green-800)', src_sat: 'var(--dg-sea-800, var(--dg-navy-800))', src_drones: 'var(--dg-navy-800)', src_reports: 'var(--dg-green-600)', src_tide: 'var(--dg-sea-400)', src_sensors: 'var(--dg-amber-600)', src_fleet: 'var(--dg-sea-600)' };

let selected = null;

function agentState(id, plan) {
  const items = plan.items.filter((p) => p.agent === id);
  const notes = plan.notes.filter((x) => x.agent === id);
  return { items, notes, asks: items.filter((p) => (p.mode === 'ask' || p.mode === 'blocked') && !cfg.aside[p.id]), autos: items.filter((p) => p.mode === 'auto') };
}

function curve(x1, y1, x2, y2, vertical = false) {
  if (vertical) { const d = Math.max(30, (y2 - y1) / 2); return `M${x1} ${y1} C${x1} ${y1 + d} ${x2} ${y2 - d} ${x2} ${y2}`; }
  const d = Math.max(30, (x2 - x1) / 2);
  return `M${x1} ${y1} C${x1 + d} ${y1} ${x2 - d} ${y2} ${x2} ${y2}`;
}

function canvas(plan) {
  const A = Object.fromEntries(AGENT_ROW.map((a) => [a.id, agentState(a.id, plan)]));
  const all = Object.values(A);
  const asks = all.reduce((t, s) => t + s.asks.length, 0);
  const autos = all.reduce((t, s) => t + s.autos.length, 0);
  const blocked = plan.items.filter((p) => p.mode === 'blocked').length;
  const counts = { events: plan.counts.capture + plan.counts.review, hub: null, decide: plan.items.length, policy: plan.items.filter((p) => /a person|Sensitive|High priority|oil/i.test(p.why)).length + blocked, approve: asks, execute: autos, outcome: plan.counts.closed };
  const live = !cfg.paused;
  const pct = (v) => `${v}px`;
  let wires = '';
  // sources -> live events
  SOURCES.forEach((s, i) => { const y = 34 + i * 46 + 17; wires += `<path class="oc-w src${live ? ' on' : ''}" d="${curve(170, y, 200, PY + PH / 2)}"/>`; });
  // pipeline
  PIPE.slice(0, -1).forEach((p, i) => { const q = PIPE[i + 1]; const on = live && (counts[q.id] ?? 1) > 0; wires += `<path class="oc-w pipe${on ? ' on' : ''}" d="M${p.x + p.w} ${PY + PH / 2} L${q.x} ${PY + PH / 2}"/>`; });
  wires += `<path class="oc-w pipe${live && counts.outcome ? ' on' : ''}" d="M${OUTCOME_N.x + OUTCOME_N.w / 2} ${PY + PH} L${OUTCOME_N.x + OUTCOME_N.w / 2} ${OUTCOME_N.y}"/>`;
  // hub -> agents
  const hub = PIPE[1];
  AGENT_ROW.forEach((a, i) => {
    const s = A[a.id]; const engaged = s.items.length || s.notes.length;
    wires += `<path class="oc-w fan${engaged ? ' on' : ''}${live && (s.autos.length || s.asks.length) ? ' flow' : ''}" d="${curve(hub.x + hub.w / 2, PY + PH, ax(i), AY - AR, true)}"/>`;
  });
  const ports = (x, y) => `<circle class="oc-port" cx="${x}" cy="${y}" r="3.5"/>`;
  let portsSvg = '';
  PIPE.forEach((p) => { portsSvg += ports(p.x, PY + PH / 2) + ports(p.x + p.w, PY + PH / 2); });

  const srcHtml = SOURCES.map((s, i) => `<div class="oc-src" style="--c:${TINT[s.id]};left:${pct(18, CW)};top:${pct(34 + i * 46, CH)};width:${pct(152, CW)};height:${pct(34, CH)}"><span class="oc-ic">${svgIcon(ICONS[s.id])}</span><span>${esc(s.label)}</span><i class="oc-live${live ? '' : ' off'}"></i></div>`).join('');
  const node = (p, y) => {
    const c = counts[p.id];
    const label = p.hero ? (cfg.paused ? 'Paused' : `${autos ? `${autos} acting · ` : ''}${asks} for you`) : p.sub;
    return `<button type="button" class="oc-node${p.hero ? ' oc-hero' : ''}${selected === p.id ? ' sel' : ''}${p.id === 'approve' && asks ? ' attn' : ''}" data-agent="select" data-node="${p.id}" style="--c:${TINT[p.id]};left:${pct(p.x, CW)};top:${pct(y, CH)};width:${pct(p.w, CW)};height:${pct(PH, CH)}">
      <span class="oc-ic">${svgIcon(ICONS[p.id])}</span><span class="oc-t"><b>${esc(p.title)}</b><small>${esc(label)}</small></span>${c ? `<span class="oc-c">${c}</span>` : ''}</button>`;
  };
  const pipeHtml = PIPE.map((p) => node(p, PY)).join('') + node(OUTCOME_N, OUTCOME_N.y);
  const agentHtml = AGENT_ROW.map((a, i) => {
    const s = A[a.id]; const engaged = s.items.length || s.notes.length;
    const st = s.autos.length ? 'acting' : s.asks.length ? 'ask' : s.notes.some((x) => x.tone === 'bad') ? 'bad' : engaged ? 'note' : 'idle';
    const sub = s.autos.length ? 'Acting now' : s.asks.length ? `${s.asks.length} for you` : engaged ? `${s.notes.length + s.items.length} watching` : 'Idle';
    return `<button type="button" class="oc-agent s-${st}${selected === a.id ? ' sel' : ''}" data-agent="select" data-node="${a.id}" style="--c:${TINT[a.id]};left:${pct(ax(i) - 60, CW)};top:${pct(AY - AR, CH)};width:${pct(120, CW)}">
      <span class="oc-dot" style="width:${pct(AR * 2, 120)}">${svgIcon(ICONS[a.id])}${s.asks.length ? `<i class="oc-b">${s.asks.length}</i>` : ''}</span><b>${esc(a.title)}</b><small>${esc(sub)}</small></button>`;
  }).join('');
  return { html: `<div class="oc-canvas" style="width:${CW}px;height:${CH}px"><svg class="oc-wires" width="${CW}" height="${CH}" viewBox="0 0 ${CW} ${CH}" aria-hidden="true">${wires}${portsSvg}</svg>${srcHtml}${pipeHtml}${agentHtml}</div>`, A, asks };
}

const RISK_TONE = { low: 'ok', medium: 'warn', high: 'bad' };
function proposalCard(p) {
  const risk = POLICY_TYPES[p.type]?.risk ?? 'medium';
  const choose = p.options.length > 1;
  return html`<article class="ag-card">
    <div class="ag-card-h"><span class="ag-agent">${AGENTS.find((a) => a.id === p.agent)?.name}</span><span class="chip ag-risk ${RISK_TONE[risk]}">${risk[0].toUpperCase() + risk.slice(1)} risk</span>${p.mode === 'blocked' ? html`<span class="chip ag-risk bad">Needs another role</span>` : ''}</div>
    <h3>${p.title}</h3>
    <ul class="ag-ev">${p.evidence.map((e) => html`<li>${e}</li>`)}</ul>
    ${choose ? html`<div class="ag-opts" role="radiogroup" aria-label="Options">${p.options.map((o, i) => html`<label class="ag-opt"><input type="radio" name="opt-${p.id}" value="${o.id}" ${raw(i === 0 ? 'checked' : '')}><span><b>${o.label}</b>${o.recommended ? html`<em>Recommended</em>` : ''}<small>${o.detail ?? ''}</small></span></label>`)}</div>` : ''}
    <p class="ag-base">${p.baseline}</p>
    <p class="ag-why">${p.why}</p>
    <div class="ag-act">${p.mode === 'blocked' ? '' : html`<button class="btn primary sm" type="button" data-agent="approve" data-pid="${p.id}">Approve</button>`}
      <button class="btn sm" type="button" data-agent="decline" data-pid="${p.id}">Not now</button></div>
  </article>`;
}
function autoCard(p) {
  const at = pending.get(p.id);
  const left = at ? Math.max(0, Math.ceil((at - Date.now()) / 1000)) : COUNTDOWN_S;
  return html`<article class="ag-card auto">
    <div class="ag-card-h"><span class="ag-agent">${AGENTS.find((a) => a.id === p.agent)?.name}</span><span class="ag-cd-wrap"><span class="ag-spin" aria-hidden="true"></span>Runs in <b data-cd="${p.id}">${left} s</b></span></div>
    <h3>${p.title}</h3>
    <ul class="ag-ev">${p.evidence.map((e) => html`<li>${e}</li>`)}</ul>
    <div class="ag-act"><button class="btn sm" type="button" data-agent="hold" data-pid="${p.id}">Stop, I will decide</button></div>
  </article>`;
}
const OUTCOME = { auto: ['Ran by itself', 'agent'], approved: ['Approved', 'ok'], declined: ['Not now', 'muted'], held: ['Stopped', 'warn'], failed: ['Did not run', 'bad'], policy: ['Policy', 'muted'], paused: ['Paused', 'warn'], resumed: ['Resumed', 'ok'] };
const ABOUT = {
  events: 'New drone captures and public reports, fused with tide, weather, sensor and fleet data.',
  hub: 'Runs the six agents, applies your autonomy settings and the guardrails, and writes every step to the audit log. Grounded and rule-based: no language model.',
  decide: 'Every next step the agents propose, each with its evidence, options and what happens if nobody acts.',
  policy: 'Rules the autonomy setting cannot lower. These steps always wait for a person.',
  approve: 'Steps waiting for you. Approve, pick another option, or set aside.',
  execute: 'Steps running on their own after a short countdown. Stop any of them.',
  outcome: 'Cases verified clean. Each one feeds the next survey plan and the training set.',
};

function panelBody(id, plan, A) {
  const list = (ps) => ps.map((p) => (p.mode === 'auto' ? autoCard(p) : proposalCard(p)));
  const open = plan.items.filter((p) => !cfg.aside[p.id]);
  if (id === 'hub') return html`<div class="fl-pol">${Object.entries(POLICY_TYPES).map(([k, t]) => html`<div class="ag-pol"><div><b>${t.label}</b><small>${t.undo}</small></div>
      <div class="ag-seg" role="radiogroup" aria-label="${t.label}">${LEVELS.map((l) => html`<button type="button" role="radio" aria-checked="${cfg.policy[k] === l}" data-agent="policy" data-k="${k}" data-l="${l}">${LEVEL_LABEL[l]}</button>`)}</div></div>`)}</div>`;
  if (id === 'decide') return list(open);
  if (id === 'approve') return list(open.filter((p) => p.mode === 'ask' || p.mode === 'blocked'));
  if (id === 'execute') return list(open.filter((p) => p.mode === 'auto'));
  if (id === 'policy') return html`<ul class="ag-rails"><li>Confirming what the drone found, until the detector is calibrated for this coast</li><li>Sending a crew to high-priority work, sensitive habitat or possible oil</li><li>Survey flights over sensitive habitat</li><li>Closing a case</li><li>Flying where a permit is needed</li></ul>${list(open.filter((p) => p.mode === 'blocked' || (p.mode === 'ask' && !/Waits for your approval/.test(p.why))))}`;
  if (id === 'events') return html`<div class="ag-notes">${plan.notes.filter((n) => n.agent === 'vision' || n.agent === 'fleet').map((x) => html`<a class="ag-note ${x.tone}" href="${x.href}"><b>${x.title}</b><small>${x.evidence.join(' ')}</small></a>`)}</div>`;
  if (id === 'outcome') return html`<p class="ag-fine" style="margin:0">${plan.counts.closed} case${plan.counts.closed === 1 ? '' : 's'} verified clean. <a href="#/analytics">See the analytics</a>.</p>`;
  const s = A[id];
  if (!s) return '';
  return html`${list(s.items.filter((p) => !cfg.aside[p.id]))}${s.notes.length ? html`<div class="ag-notes">${s.notes.map((x) => html`<a class="ag-note ${x.tone}" href="${x.href}"><b>${x.title}</b><small>${x.evidence.join(' ')}</small></a>`)}</div>` : ''}`;
}

// Inbox layout: one line per item, the reason in plain words, one primary action. Detail folds away.
const short = (t, n = 110) => { const x = String(t ?? '').replace(/\s+/g, ' ').trim(); return x.length > n ? `${x.slice(0, n - 1).replace(/[ ,.;:]+\S*$/, '')}…` : x; };
function inboxRow(p) {
  const agent = AGENTS.find((a) => a.id === p.agent)?.name ?? 'Agent';
  const risk = POLICY_TYPES[p.type]?.risk ?? 'medium';
  const choose = p.options.length > 1;
  return html`<li class="ib-row" data-risk="${risk}">
    <span class="ib-dot" aria-hidden="true"></span>
    <div class="ib-main">
      <div class="ib-title">${p.title}</div>
      <div class="ib-why">${short(p.evidence[0])}</div>
      <details class="ib-more"><summary>Details</summary>
        <ul class="ib-ev">${p.evidence.map((e) => html`<li>${e}</li>`)}</ul>
        ${choose ? html`<div class="ag-opts" role="radiogroup" aria-label="Options">${p.options.map((o, i) => html`<label class="ag-opt"><input type="radio" name="opt-${p.id}" value="${o.id}" ${raw(i === 0 ? 'checked' : '')}><span><b>${o.label}</b>${o.recommended ? html`<em>Recommended</em>` : ''}<small>${o.detail ?? ''}</small></span></label>`)}</div>` : ''}
        <p class="ib-fine">If nobody acts: ${p.baseline.replace(/^No action:\s*/, '')}</p>
        <p class="ib-fine">${agent} · ${risk} risk</p>
      </details>
    </div>
    <div class="ib-act">${p.mode === 'blocked' ? html`<span class="ib-tag">Needs another role</span>` : html`<button class="btn primary sm" type="button" data-agent="approve" data-pid="${p.id}">Approve</button>`}
      <button class="ib-x" type="button" data-agent="decline" data-pid="${p.id}" aria-label="Not now" title="Not now">Not now</button></div>
  </li>`;
}
function autoRow(p) {
  const at = pending.get(p.id);
  const left = at ? Math.max(0, Math.ceil((at - Date.now()) / 1000)) : COUNTDOWN_S;
  return html`<li class="ib-row auto"><span class="ag-spin" aria-hidden="true"></span>
    <div class="ib-main"><div class="ib-title">${p.title}</div><div class="ib-why">Runs by itself in <b data-cd="${p.id}">${left} s</b> · ${short(p.evidence[0], 80)}</div></div>
    <div class="ib-act"><button class="ib-x" type="button" data-agent="hold" data-pid="${p.id}">Stop</button></div></li>`;
}

export function viewAgent(s) {
  const plan = agentPlan(s);
  const { html: cv } = canvas(plan);
  const open = plan.items.filter((p) => !cfg.aside[p.id]);
  const asks = open.filter((p) => p.mode === 'ask' || p.mode === 'blocked');
  const autos = open.filter((p) => p.mode === 'auto');
  const done = cfg.feed.filter((f) => ['auto', 'approved'].includes(f.outcome)).length;
  const aside = plan.items.filter((p) => cfg.aside[p.id]).length;
  const summary = cfg.paused ? 'Paused. Nothing runs until you resume.'
    : asks.length ? `${asks.length} ${asks.length === 1 ? 'step needs' : 'steps need'} your approval${autos.length ? `, ${autos.length} running on ${autos.length === 1 ? 'its' : 'their'} own` : ''}.`
    : autos.length ? `All clear. ${autos.length} running on ${autos.length === 1 ? 'its' : 'their'} own.` : 'All clear. Nothing needs you right now.';
  return html`
  <div class="ib">
    <header class="ib-head">
      <div><h1>Operations agent</h1><p class="ib-sum">${summary}${done ? html` <span class="ib-muted">${done} handled today.</span>` : ''}</p></div>
      <div class="ib-ctl"><span class="ag-status ${cfg.paused ? 'paused' : 'on'}"><span class="dot"></span>${cfg.paused ? 'Paused' : 'Running'}</span>
        <button class="btn sm ${cfg.paused ? 'primary' : ''}" type="button" data-agent="${cfg.paused ? 'resume' : 'pause'}">${cfg.paused ? 'Resume' : 'Pause'}</button></div>
    </header>
    ${asks.length ? html`<section class="ib-sec"><h2>Needs you</h2><ul class="ib-list">${asks.map(inboxRow)}</ul></section>` : ''}
    ${autos.length ? html`<section class="ib-sec"><h2>Running on its own</h2><ul class="ib-list">${autos.map(autoRow)}</ul></section>` : ''}
    ${!asks.length && !autos.length ? html`<div class="ib-empty">Nothing needs you right now. New drone captures, reports and sensor readings are checked as they arrive.</div>` : ''}
    ${aside ? html`<button class="ib-link" type="button" data-agent="unaside">${aside} set aside · show again</button>` : ''}
    ${opsPlanSection(s)}
  </div>
  <section class="ib-flow"><div class="ib-flow-h"><h2>Agent workflow, live</h2><span>Six agents between the sources and your decision. Counts update as they work.</span></div><div class="oc-board">${raw(cv)}</div></section>
  <div class="ib">
    <section class="ib-sec"><h2>Done</h2>
      ${cfg.feed.length ? html`<ol class="ib-log">${cfg.feed.slice(0, 6).map((f) => { const [label] = OUTCOME[f.outcome] ?? [f.outcome]; return html`<li><time>${new Date(f.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</time><span>${f.title}</span><small>${label}${f.by && f.outcome !== 'auto' ? `, ${f.by}` : ''}</small></li>`; })}</ol><a class="ib-link" href="#/activity">Full audit log</a>` : html`<p class="ib-muted">What the agents run, or what you approve, shows here and in the audit log.</p>`}
    </section>
    <details class="ib-fold"><summary>Autonomy settings</summary>${panelBody('hub', plan, {})}<p class="ib-muted">Some steps always wait for a person: confirming detections, high-priority dispatch, flights over sensitive habitat, closing a case, permit flights.</p></details>
  </div>`;
}

/** Scales the fixed-size canvas to the width of its board, like a zoom-to-fit. */
export function fitAgentCanvas() {
  const b = document.querySelector('.oc-board');
  const c = b?.querySelector('.oc-canvas');
  if (!c) return;
  const k = Math.min(1.15, Math.max(0.55, (b.clientWidth - 24) / CW));
  c.style.transform = `scale(${k})`;
  b.style.height = `${Math.round(CH * k + 28)}px`;
}

/** Click handling for the page; bound once on the document. */
let fitBound = false;
export function bindAgent(rerender) {
  if (!fitBound) {
    fitBound = true;
    window.addEventListener('resize', fitAgentCanvas);
    new MutationObserver(() => { if (document.querySelector('.oc-canvas')) fitAgentCanvas(); }).observe(document.body, { childList: true, subtree: true });
    document.addEventListener('toggle', () => fitAgentCanvas(), true);
  }
  document.addEventListener('click', (e) => {
    const b = e.target.closest?.('[data-agent]');
    if (!b) return;
    const kind = b.dataset.agent;
    const plan = agentPlan();
    const p = plan.items.find((x) => x.id === b.dataset.pid);
    if (kind === 'pause' || kind === 'resume') {
      cfg.paused = kind === 'pause'; pending.clear();
      log({ agent: 'Operations agent', title: cfg.paused ? 'All agent steps paused' : 'Agent resumed', outcome: cfg.paused ? 'paused' : 'resumed', by: plan.user?.name });
      rerender(); return;
    }
    if (kind === 'select') { selected = b.dataset.node; rerender(); return; }
    if (kind === 'policy') {
      cfg.policy[b.dataset.k] = b.dataset.l;
      log({ agent: 'Operations agent', title: `${POLICY_TYPES[b.dataset.k].label} set to ${LEVEL_LABEL[b.dataset.l]}`, outcome: 'policy', by: plan.user?.name });
      rerender(); return;
    }
    if (kind === 'unaside') { cfg.aside = {}; saveCfg(); rerender(); return; }
    if (!p) { rerender(); return; }
    if (kind === 'hold') { cfg.held[p.id] = true; pending.delete(p.id); log({ agent: AGENTS.find((a) => a.id === p.agent)?.name, title: p.title, outcome: 'held', by: plan.user?.name }); rerender(); return; }
    if (kind === 'decline') { cfg.held[p.id] = true; cfg.aside[p.id] = true; log({ agent: AGENTS.find((a) => a.id === p.agent)?.name, title: p.title, outcome: 'declined', by: plan.user?.name }); toast('Set aside. Nothing was changed.'); rerender(); return; }
    if (kind === 'approve') {
      const picked = document.querySelector(`input[name="opt-${CSS.escape(p.id)}"]:checked`)?.value;
      const opt = p.options.find((o) => o.id === picked);
      const r = run(p, opt?.action ?? p.action, 'approved');
      if (r.ok) { delete cfg.held[p.id]; saveCfg(); toast(`Done: ${p.title}.`); }
      rerender();
    }
  });
}
