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
import { demoCandidate, selectCandidate, logFeature } from './satellite.js';
import { recommendResponse } from '../domain/satellite.js';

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
  { title: 'Identify and resolve the restrictions', say: 'Lower the altitude under the scenario ceiling and re-route clear of the restricted area (a demo zone), then screen again.',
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

// Satellite to verified clean-up: one Al Mirfa candidate from real Sentinel-2 analysis, carried through
// review, the agent's recommendation, a simulated drone authorization, the crew's phone and closure.
const satCase = (s, t) => (t.obsId ? caseOf(s, t.obsId) : null);
const satAsset = (s, t) => { const o = t.obsId && byId(s.observations, t.obsId); return o && byId(s.assets, o.evidenceAssetId); };
const SAT_STEPS = [
  { title: 'See what changed from space', say: 'Real Sentinel-2 images of Al Mirfa: the newest pass against the passes before it, every 2 to 5 days. The pipeline flags change that is large and unusual.',
    done: (s, t) => !!t.satSeen,
    run: async (t) => {
      const d = await demoCandidate();
      if (!d) { toast('No satellite candidate is cached. Run tools/satellite/pipeline.py first.', { error: true }); return; }
      t.satId = d.f.properties.id; t.satRegion = d.region; save(t);
      go('#/satellite'); await wait(700); selectCandidate(d.region, t.satId); t.satSeen = true; save(t);
    } },
  { title: 'Send the candidate to the review queue', say: 'It enters the same queue as drone finds and public reports, with its dates, scenes, confidence and limits attached.',
    done: (s, t) => !!t.obsId && !!byId(s.observations, t.obsId),
    run: async (t) => {
      const d = await demoCandidate();
      const existing = getState().observations.find((o) => o.satelliteRef === d?.f.properties.id && o.status !== 'REJECTED');
      if (existing) { t.obsId = existing.id; save(t); go(`#/observations/${existing.id}`); return; }
      const r = logFeature(d.f, d.R);
      if (!r.ok) { toast(r.error, { error: true }); return; }
      t.obsId = r.data.observationId; save(t); go(`#/observations/${t.obsId}`);
    } },
  { title: 'A reviewer confirms the change and a case opens', say: 'A person, not the model, accepts the satellite region. The case gets an explained priority.',
    done: (s, t) => !!satCase(s, t) && satCase(s, t).status !== 'CONFIRMED',
    run: async (t) => {
      let s = getState();
      for (const dd of s.detections.filter((x) => x.observationId === t.obsId && x.reviewStatus === 'unreviewed')) {
        const r = act({ type: 'REVIEW_DETECTION', detectionId: dd.id, decision: 'accept' });
        if (!r.ok) { toast(r.error, { error: true }); return; }
      }
      s = getState();
      let k = caseOf(s, t.obsId);
      if (!k) {
        let r = act({ type: 'CREATE_CASE', observationId: t.obsId });
        if (!r.ok && r.code === 'POSSIBLE_DUPLICATE') r = act({ type: 'CREATE_CASE', observationId: t.obsId, overrideDuplicateReason: 'Satellite area is separate from the open beach case.' });
        if (!r.ok) { toast(r.error, { error: true }); return; }
        k = byId(getState().cases, r.data.caseId);
      }
      if (k.status === 'CONFIRMED') act({ type: 'CONFIRM_PRIORITY', caseId: k.id });
      go(`#/cases/${k.id}`);
    } },
  { title: 'The agent recommends the lowest-cost response', say: 'Rules weigh confidence, size, place, free crews, ready aircraft and cost, and say why. People decide.',
    done: (s, t) => !!t.recSeen,
    run: async (t) => {
      const s = getState(); const k = satCase(s, t); const a = satAsset(s, t);
      go(`#/cases/${k.id}`); await wait(500);
      const rec = a?.satellite?.props ? recommendResponse(s, a.satellite.props, { regionKind: a.satellite.regionKind }) : null;
      t.recSeen = true; t.recAction = rec?.action ?? 'ground';
      // Follow the recommendation: no drone look when the lowest-cost response is a ground team.
      if (t.recAction !== 'drone') t.skipDrone = true;
      save(t);
      document.querySelector('.sat-rec')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      if (rec) toast(`Recommended: ${rec.label} (${rec.cost}).${t.skipDrone ? ' No drone needed: the crew goes directly.' : ''}`, { ms: 6000 });
    } },
  { title: 'Authorise a drone look before people go', say: 'A survey over the flagged area is screened against the scenario rules and approved by the simulated authority, ready to fly from the flight console. Real flights need a real permission.',
    done: (s, t) => t.skipDrone === true || rec(s, t)?.decision?.outcome === 'APPROVED',
    run: async (t) => {
      const s = getState(); const a = satAsset(s, t);
      const [lon, lat] = a?.satellite?.props?.centre ?? LAUNCH['UAV-01'];
      const dx = 0.0018, dy = 0.0014;
      const path = [[lon - dx, lat - dy], [lon + dx, lat - dy], [lon + dx, lat + dy], [lon - dx, lat + dy], [lon - dx, lat - dy]];
      const id = createSurvey({ patch: { maxAltM: 60, path, launch: [lon - dx, lat - dy], title: `Satellite follow-up ${a?.satellite?.candidate ?? ''}`.trim(), purpose: 'Environmental inspection: satellite change follow-up', objective: `Look closely at the area Sentinel-2 flagged (${a?.satellite?.props?.label ?? 'change'}) and tell the crew what is there before they go.`, location: `${lat.toFixed(4)} N, ${lon.toFixed(4)} E, Al Dhafra Region, Abu Dhabi` } });
      if (!id) { t.skipDrone = true; save(t); toast('Drone step skipped: no aircraft free. The crew goes directly.'); return; }
      t.authId = id; save(t); go(`#/plan/${id}`);
      let r = step(id, 'SCREEN');
      if (!r.ok || r.data?.status !== 'SCREENED') { window.dispatchEvent(new CustomEvent('dg:plan', { detail: { tab: 'screen' } })); toast('Screening found an issue: fix it on the page, or skip the drone and send the crew.', { ms: 8000 }); return; }
      r = step(id, 'SUBMIT'); if (!r.ok) { toast(r.error, { error: true }); return; }
      window.dispatchEvent(new CustomEvent('dg:plan', { detail: { tab: 'auth' } }));
      await wait(800); step(id, 'REVIEW'); await wait(1100); r = step(id, 'DECIDE');
      if (r.ok && r.data.status === 'APPROVED') { await wait(500); openAuthDoc(getState(), rec(getState(), t)); }
    } },
  { title: 'Assign the nearest free crew', say: 'The crew gets the area, the satellite crops and the route on their phone.',
    done: (s, t) => ['ASSIGNED', 'IN_PROGRESS', 'AWAITING_VERIFICATION', 'CLOSED'].includes(satCase(s, t)?.status),
    run: async (t) => {
      document.querySelector('.adoc-dlg')?.close();
      const k = satCase(getState(), t);
      const crew = crewSuggestions(getState(), k.id).find((c) => !c.blocked) ?? crewSuggestions(getState(), k.id)[0];
      const r = crew ? act({ type: 'ASSIGN_CREW', caseId: k.id, crewId: crew.crew.id }) : { ok: false, error: 'No crew is free.' };
      if (!r.ok) { toast(r.error, { error: true }); return; }
      go(`#/cases/${k.id}`);
    } },
  { title: 'The crew acts on site, on the phone', say: 'Open the field app as the crew lead: start the task, check the area, add an after photo. It syncs back here.',
    done: (s, t) => ['AWAITING_VERIFICATION', 'CLOSED'].includes(satCase(s, t)?.status),
    run: async (t) => {
      const k = satCase(getState(), t);
      const task = k ? [...getState().tasks].reverse().find((x) => x.caseId === k.id) : null;
      const crew = task ? byId(getState().crews, task.crewId) : null;
      window.open(`field.html?as=${encodeURIComponent(crew?.leadUserId ?? 'crew')}`, '_blank', 'noopener'); toast('The field app opened in a new tab. Finish the task there; this step ticks itself when the photo arrives.', { ms: 9000 }); } },
  { title: 'Verify the result and close the case', say: 'A reviewer compares the satellite crops with the crew photo and closes it. The audit log keeps every step.',
    done: (s, t) => satCase(s, t)?.status === 'CLOSED',
    run: async (t) => {
      const k = satCase(getState(), t);
      const r = act({ type: 'VERIFY_CLOSE', caseId: k.id, outcome: 'cleared', note: 'Crew checked the flagged area and photographed it; the next clear satellite passes will show whether the change persists.' });
      if (!r.ok) { toast(r.error, { error: true, suggestion: r.suggestion }); return; }
      go(`#/cases/${k.id}`);
    } },
];
const stepsOf = (t) => (t.journey === 'drone' ? STEPS : SAT_STEPS);

let el = null, busy = false, deepLinked = false;

function view() {
  const t = load();
  const s = getState();
  if (!t.open) return ''; // no floating button: the demo opens from Mission planning only
  const STEPS = stepsOf(t);
  const cur = STEPS.findIndex((x) => !x.done(s, t));
  const canPlan = currentUser(s)?.role === 'ENVIRONMENT_CONTROLLER' || currentUser(s)?.role === 'COASTAL_REVIEWER';
  const n = STEPS.filter((x) => x.done(s, t)).length;
  const c = STEPS[cur];
  return `<div class="tour-card" role="dialog" aria-label="Guided judge demo">
    <div class="tour-h"><div><span class="pw-kicker">${t.journey === 'drone' ? 'Guided demo: drone mission' : 'Guided demo: satellite to verified clean-up'}</span><b>${cur < 0 ? `All ${STEPS.length} steps done` : `Step ${cur + 1} of ${STEPS.length}`}</b></div><button type="button" class="tour-x" data-t="min" aria-label="Close the guided demo">×</button></div>
    <div class="tour-prog" aria-hidden="true">${STEPS.map((x, i) => `<i class="${x.done(s, t) ? 'done' : i === cur ? 'cur' : ''}"></i>`).join('')}</div>
    ${c ? `<div class="tour-cur"><b>${esc(c.title)}</b><p>${esc(c.say)}</p><button type="button" class="btn sm primary" data-t="run" ${busy || !canPlan ? 'disabled' : ''}>${busy ? 'Working…' : cur === 0 ? 'Start the demo' : 'Do this step'}</button></div>` : (t.journey === 'drone' ? '<div class="tour-cur"><b>Done.</b><p>The mission was planned, screened, authorised (simulated), flown, logged, handed off and reported. Every record is in the audit log.</p></div>' : '<div class="tour-cur"><b>Done.</b><p>A real satellite change was reviewed by a person, turned into a case, given the lowest-cost response, checked by a crew on the phone and verified. Every record is in the audit log.</p></div>')}
    ${canPlan ? '' : '<p class="tour-note">Switch "Viewing as" to Mariam · Environment controller to run the demo.</p>'}
    <details class="tour-all"><summary>All steps · ${n} done</summary><ol class="tour-steps">${STEPS.map((x, i) => `<li class="${x.done(s, t) ? 'done' : i === cur ? 'cur' : ''}"><span class="n">${x.done(s, t) ? '✓' : i + 1}</span><span>${esc(x.title)}</span></li>`).join('')}</ol></details>
    <div class="tour-f"><span>Live app state. Every authorization is simulated.</span><button type="button" class="btn sm ghost" data-t="switch">${t.journey === 'drone' ? 'Satellite journey' : 'Drone journey'}</button><button type="button" class="btn sm ghost" data-t="restart">Restart</button></div></div>`;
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
      if (b.dataset.t === 'restart') { save({ open: true, journey: t.journey }); paint(); return; }
      if (b.dataset.t === 'switch') { save({ open: true, journey: t.journey === 'drone' ? 'satellite' : 'drone' }); paint(); return; }
      if (b.dataset.t === 'run') {
        const list = stepsOf(t);
        const i = list.findIndex((x) => !x.done(getState(), t));
        if (i < 0) return;
        busy = true; paint();
        try { await list[i].run(t); } finally { busy = false; paint(); }
      }
    });
    window.addEventListener('dg:tour', (e) => { const t = load(); if (e.detail?.journey && e.detail.journey !== (t.journey ?? 'satellite')) { save({ open: true, journey: e.detail.journey }); paint(); return; } t.open = e.detail?.open ?? true; save(t); paint(); });
    window.addEventListener('dg:scan', () => { const t = load(); if (t.authId && t.journey === 'drone') { t.scanAt = new Date().toISOString(); save(t); paint(); } });
    window.addEventListener('dg:logged', (e) => { const t = load(); if (t.authId && t.journey === 'drone' && e.detail?.found) { t.obsId = e.detail.id; save(t); paint(); } });
    window.addEventListener('dg:completed', (e) => {
      const t = load();
      paint();
      if (t.wantReport && e.detail?.authId === t.authId) { t.wantReport = false; save(t); const r = rec(getState(), t); if (r) setTimeout(() => openFlightReport(getState(), r), 600); }
    });
  }
  const want = deepLinked ? null : new URLSearchParams(location.search).get('tour');
  deepLinked = true;
  if (want === 'satellite' || want === 'drone') {
    const t = load();
    if (!t.open || (t.journey ?? 'satellite') !== want) save({ ...(t.journey === want ? t : {}), open: true, journey: want });
  }
  paint();
}
