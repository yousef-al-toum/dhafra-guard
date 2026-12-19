// Guided judge demo: ten steps through the real app state, from planning a survey in Al Mirfa to the
// post-flight report. Each step runs real actions (the same ones the buttons on the page run) and
// ticks itself off from the state, so a judge can also do any step by hand.

import { getState, act } from './persist.js';
import { toast } from './components.js';
import { esc } from './dom.js';
import { byId, crewSuggestions, currentUser } from '../domain/store.js';
import { TEMPLATES, LAUNCH } from '../domain/missionauth.js';
import { createSurvey, step } from './planner.js';
import { openAuthDoc, openFlightReport } from './authdoc.js';

const KEY = 'dg-tour';
const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) ?? {}; } catch { return {}; } };
const save = (t) => localStorage.setItem(KEY, JSON.stringify(t));
const wait = (ms) => new Promise((f) => setTimeout(f, ms));
const go = (hash) => { if (location.hash !== hash) location.hash = hash; };
const click = async (sel, tries = 20) => { for (let i = 0; i < tries; i++) { const b = document.querySelector(sel); if (b && !b.disabled) { b.click(); return true; } await wait(300); } return false; };

const rec = (s, t) => byId(s.authorizations ?? [], t.authId);
const had = (r, st) => !!r?.history.some((h) => h.status === st);
const caseOf = (s, obsId) => s.cases.find((k) => k.observationIds.includes(obsId));

const STEPS = [
  { title: 'Plan an environmental survey in Al Mirfa', say: 'A first draft of the beach survey: 120 m high, with a leg that clips a restricted area.',
    done: (s, t) => !!rec(s, t),
    run: async (t) => { const id = createSurvey({ template: 'draft', patch: { maxAltM: 120, launch: LAUNCH['UAV-01'] } }); if (!id) return; t.authId = id; save(t); go(`#/plan/${id}`); } },
  { title: 'See the proposed mission area', say: 'Operating area, path, launch point, VLOS ring and the scenario zones on imagery, with the altitude profile and time window underneath.',
    done: (s, t) => !!t.seen2,
    run: async (t) => { go(`#/plan/${t.authId}`); await wait(300); window.dispatchEvent(new CustomEvent('dg:plan', { detail: { fit: true, tab: 'plan' } })); t.seen2 = true; save(t); } },
  { title: 'Run automated preflight screening', say: 'Credentials, aircraft, airspace, wildlife zones, VLOS, window, daylight, weather, battery and camera use.',
    done: (s, t) => had(rec(s, t), 'SCREEN_FAILED') || had(rec(s, t), 'SCREENED'),
    run: async (t) => { go(`#/plan/${t.authId}`); const r = step(t.authId, 'SCREEN'); if (!r.ok) toast(r.error, { error: true }); window.dispatchEvent(new CustomEvent('dg:plan', { detail: { tab: 'screen' } })); } },
  { title: 'Identify and resolve the restrictions', say: 'Lower the altitude under the scenario ceiling and re-route clear of R-SIM-1, then screen again.',
    done: (s, t) => had(rec(s, t), 'SCREENED'),
    run: async (t) => {
      go(`#/plan/${t.authId}`);
      const r = step(t.authId, 'UPDATE', { patch: { maxAltM: 60, path: TEMPLATES.survey.path } });
      if (!r.ok) { toast(r.error, { error: true }); return; }
      await wait(500);
      step(t.authId, 'SCREEN');
      window.dispatchEvent(new CustomEvent('dg:plan', { detail: { tab: 'screen' } }));
    } },
  { title: 'Receive a simulated conditional authorization', say: 'Submitted to the mock UTM provider; the simulated authority approves with conditions and a validity window.',
    done: (s, t) => rec(s, t)?.decision?.outcome === 'APPROVED',
    run: async (t) => {
      go(`#/plan/${t.authId}`);
      let r = step(t.authId, 'SUBMIT');
      if (!r.ok) { toast(r.error, { error: true }); return; }
      window.dispatchEvent(new CustomEvent('dg:plan', { detail: { tab: 'auth' } }));
      await wait(900); step(t.authId, 'REVIEW');
      await wait(1300); r = step(t.authId, 'DECIDE');
      if (r.ok && r.data.status === 'APPROVED') { await wait(600); openAuthDoc(getState(), rec(getState(), t)); }
    } },
  { title: 'Activate the mission in the flight simulator', say: 'Take-off is locked until the authorization activates. The patrol takes off, flies the beach strip and zooms in.',
    done: (s, t) => had(rec(s, t), 'ACTIVE'),
    run: async (t) => { document.querySelector('.adoc-dlg')?.close(); go(`#/fleet/${rec(getState(), t)?.uav ?? 'UAV-01'}/control`); await wait(1500); await click('[data-fc="patrol"]'); } },
  { title: 'Detect an environmental incident', say: 'The on-device litter model scans the camera frame. Boxes are candidates for a person to check.',
    done: (s, t) => !!t.scanAt,
    run: async (t) => { go(`#/fleet/${rec(getState(), t)?.uav ?? 'UAV-01'}/control`); await wait(400); if (!(await click('[data-fc="scan"]'))) toast('Open the flight console to scan.'); } },
  { title: 'Create an evidence-backed incident record', say: 'The frame, the boxes, the model version, the aircraft position and the authorization are logged for review.',
    done: (s, t) => !!t.obsId && !!byId(s.observations, t.obsId),
    run: async () => { if (!(await click('[data-fc="logscan"]'))) toast('Scan first, then log the result.'); } },
  { title: 'Hand off to clean-up operations', say: 'A reviewer confirms the boxes, the case is prioritised and assigned to a crew. Sending it to the municipality or Tadweer is a proposed integration, not connected.',
    done: (s, t) => ['ASSIGNED', 'IN_PROGRESS', 'FIELD_DONE', 'CLOSED'].includes(caseOf(s, t.obsId)?.status),
    run: async (t) => {
      let s = getState();
      if (!t.obsId) { toast('Log a detection first.', { error: true }); return; }
      for (const d of s.detections.filter((x) => x.observationId === t.obsId && x.reviewStatus === 'unreviewed')) act({ type: 'REVIEW_DETECTION', detectionId: d.id, decision: 'accept' });
      s = getState();
      let k = caseOf(s, t.obsId);
      if (!k) { const r = act({ type: 'CREATE_CASE', observationId: t.obsId }); if (!r.ok) { toast(r.error, { error: true }); return; } k = byId(getState().cases, r.data.caseId); }
      if (k.status === 'CONFIRMED') act({ type: 'CONFIRM_PRIORITY', caseId: k.id });
      const crew = crewSuggestions(getState(), k.id).find((c) => !c.blocked) ?? crewSuggestions(getState(), k.id)[0];
      const r = crew ? act({ type: 'ASSIGN_CREW', caseId: k.id, crewId: crew.crew.id }) : { ok: false, error: 'No crew is free.' };
      if (r.ok) toast(`${k.ref} assigned. In production this would also go to Al Dhafra Municipality or Tadweer (proposed, not connected).`, { ms: 7000 });
      else toast(r.error, { error: true });
    } },
  { title: 'Complete the mission and generate its report', say: 'Return home and land. The flight closes the authorization and the report compares it with the approved envelope.',
    done: (s, t) => ['COMPLETED', 'ARCHIVED'].includes(rec(s, t)?.status),
    run: async (t) => {
      const r0 = rec(getState(), t);
      if (r0?.status === 'ACTIVE') { go(`#/fleet/${r0.uav}/control`); await wait(500); await click('[data-fc="rth"]'); toast('Returning home. The report opens after landing.'); t.wantReport = true; save(t); return; }
      if (r0) openFlightReport(getState(), r0);
    } },
];

let el = null, busy = false;

function view() {
  const t = load();
  const s = getState();
  if (!t.open) return `<button type="button" class="tour-pill" data-t="open"><span class="tour-dot"></span>Judge demo${t.authId ? ` · ${STEPS.filter((x) => x.done(s, t)).length} of 10` : ''}</button>`;
  const cur = STEPS.findIndex((x) => !x.done(s, t));
  const canPlan = currentUser(s)?.role === 'ENVIRONMENT_CONTROLLER' || currentUser(s)?.role === 'COASTAL_REVIEWER';
  const n = STEPS.filter((x) => x.done(s, t)).length;
  const c = STEPS[cur];
  return `<div class="tour-card" role="dialog" aria-label="Guided judge demo">
    <div class="tour-h"><div><span class="pw-kicker">Guided judge demo</span><b>${cur < 0 ? 'All ten steps done' : `Step ${cur + 1} of 10`}</b></div><button type="button" class="tour-x" data-t="min" aria-label="Minimise">–</button></div>
    <div class="tour-prog" aria-hidden="true">${STEPS.map((x, i) => `<i class="${x.done(s, t) ? 'done' : i === cur ? 'cur' : ''}"></i>`).join('')}</div>
    ${c ? `<div class="tour-cur"><b>${esc(c.title)}</b><p>${esc(c.say)}</p><button type="button" class="btn sm primary" data-t="run" ${busy || !canPlan ? 'disabled' : ''}>${busy ? 'Working…' : cur === 0 ? 'Start the demo' : 'Do this step'}</button></div>` : '<div class="tour-cur"><b>Done.</b><p>The mission was planned, screened, authorised (simulated), flown, logged, handed off and reported. Every record is in the audit log.</p></div>'}
    ${canPlan ? '' : '<p class="tour-note">Switch "Viewing as" to Mariam · Environment controller to run the demo.</p>'}
    <details class="tour-all"><summary>All steps · ${n} done</summary><ol class="tour-steps">${STEPS.map((x, i) => `<li class="${x.done(s, t) ? 'done' : i === cur ? 'cur' : ''}"><span class="n">${x.done(s, t) ? '✓' : i + 1}</span><span>${esc(x.title)}</span></li>`).join('')}</ol></details>
    <div class="tour-f"><span>Live app state. Every authorization is simulated.</span><button type="button" class="btn sm ghost" data-t="restart">Restart</button></div></div>`;
}

function paint() { if (el) el.innerHTML = view(); }

export function mountTour() {
  if (!el || !el.isConnected) {
    el = document.createElement('div');
    el.className = 'tour';
    document.body.appendChild(el);
    el.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-t]');
      if (!b || b.disabled) return;
      const t = load();
      if (b.dataset.t === 'open') { t.open = true; save(t); paint(); return; }
      if (b.dataset.t === 'min') { t.open = false; save(t); paint(); return; }
      if (b.dataset.t === 'restart') { save({ open: true }); paint(); return; }
      if (b.dataset.t === 'run') {
        const i = STEPS.findIndex((x) => !x.done(getState(), t));
        if (i < 0) return;
        busy = true; paint();
        try { await STEPS[i].run(t); } finally { busy = false; paint(); }
      }
    });
    window.addEventListener('dg:tour', (e) => { const t = load(); t.open = e.detail?.open ?? true; save(t); paint(); });
    window.addEventListener('dg:scan', () => { const t = load(); if (t.authId) { t.scanAt = new Date().toISOString(); save(t); paint(); } });
    window.addEventListener('dg:logged', (e) => { const t = load(); if (t.authId && e.detail?.found) { t.obsId = e.detail.id; save(t); paint(); } });
    window.addEventListener('dg:completed', (e) => {
      const t = load();
      paint();
      if (t.wantReport && e.detail?.authId === t.authId) { t.wantReport = false; save(t); const r = rec(getState(), t); if (r) setTimeout(() => openFlightReport(getState(), r), 600); }
    });
  }
  paint();
}
