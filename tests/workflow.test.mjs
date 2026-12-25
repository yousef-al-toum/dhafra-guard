// Domain tests. Run with: node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from '../data/fixtures/al-mirfa.js';
import { createInitialState, dispatch, byId, crewSuggestions, detectionBox, DUPLICATE_RADIUS_M } from '../src/domain/store.js';
import { computePriority, PRIORITY_WEIGHTS } from '../src/domain/priority.js';
import { dueStatus, notificationsFor, SLA_HOURS } from '../src/domain/attention.js';

const T0 = '2026-12-13T08:00:00+04:00';
let tick = 0;
const at = () => new Date(Date.parse(T0) + 60000 * tick++).toISOString();

function run(state, action) {
  const r = dispatch(state, action, { now: at() });
  if (!r.ok) throw new Error(`${action.type} failed: ${r.code} ${r.error}`);
  return r.state;
}
const as = (state, userId) => run(state, { type: 'SET_IDENTITY', userId });
const fresh = () => createInitialState(fixture, T0);
const PNG = { mime: 'image/png', bytes: 1200, width: 10, height: 10, dataUrl: 'data:image/png;base64,iVBORw0KGgo=' };

function reviewAll(s, obsId) {
  for (const d of s.detections.filter((x) => x.observationId === obsId)) {
    s = run(s, { type: 'REVIEW_DETECTION', detectionId: d.id, decision: 'accept' });
  }
  return s;
}

test('fixture: every reference resolves', () => {
  const s = fresh();
  for (const o of s.observations) {
    assert.ok(byId(s.zones, o.zoneId), `zone for ${o.id}`);
    assert.ok(byId(s.sources, o.sourceId), `source for ${o.id}`);
    assert.ok(byId(s.assets, o.evidenceAssetId), `asset for ${o.id}`);
  }
  for (const d of s.detections) {
    assert.ok(byId(s.observations, d.observationId));
    assert.ok(detectionBox(s, d), `box for ${d.id}`);
    if (d.kind === 'human_annotation') assert.equal(d.score, null, `${d.id}: human annotations must not carry a score`);
    if (d.kind === 'illustrative_overlay') assert.equal(d.modelVersion, 'scenario', `${d.id}: simulated AI regions are labelled as scenario data`);
  }
  for (const c of s.cases) assert.ok(c.priority && Number.isFinite(c.priority.score));
});

test('P0 happy path: observation to verified closure', () => {
  let s = fresh();
  s = reviewAll(s, 'obs_001');
  assert.equal(byId(s.observations, 'obs_001').status, 'REVIEWED');

  let r = dispatch(s, { type: 'CREATE_CASE', observationId: 'obs_001' }, { now: at() });
  assert.ok(r.ok, r.error);
  s = r.state;
  const caseId = r.data.caseId;
  let kase = byId(s.cases, caseId);
  assert.equal(kase.ref, 'DG-0009');
  assert.equal(kase.status, 'CONFIRMED');
  assert.equal(kase.priority.factors.length, 6);

  s = run(s, { type: 'CONFIRM_PRIORITY', caseId });
  s = as(s, 'usr_controller');
  s = run(s, { type: 'ASSIGN_CREW', caseId, crewId: 'crw_mirfa_a' });
  const taskId = byId(s.cases, caseId).taskId;

  s = as(s, 'usr_lead_a');
  for (const to of ['accepted', 'en_route', 'arrived', 'in_progress']) s = run(s, { type: 'TASK_PROGRESS', taskId, to });
  assert.equal(byId(s.cases, caseId).status, 'IN_PROGRESS');

  s = run(s, { type: 'ADD_FIELD_EVIDENCE', taskId, upload: PNG });
  s = run(s, { type: 'RECORD_QUANTITY', taskId, bags: 4, weightKg: 11.5, method: 'weighed' });
  s = run(s, { type: 'TASK_PROGRESS', taskId, to: 'completed' });
  assert.equal(byId(s.cases, caseId).status, 'AWAITING_VERIFICATION');

  s = as(s, 'usr_reviewer');
  s = run(s, { type: 'VERIFY_CLOSE', caseId, outcome: 'cleared', note: 'Matches after photo' });
  kase = byId(s.cases, caseId);
  assert.equal(kase.status, 'CLOSED');
  assert.equal(kase.verification.evidenceAssetIds.length, 1);
  assert.equal(byId(s.tasks, taskId).quantity.mode, 'measured');

  const types = s.activity.filter((e) => e.entity === caseId).map((e) => e.type);
  for (const t of ['CASE_CREATED', 'PRIORITY_CONFIRMED', 'CREW_ASSIGNED', 'AFTER_EVIDENCE_ADDED', 'QUANTITY_RECORDED', 'CASE_CLOSED']) {
    assert.ok(types.includes(t), `audit has ${t}`);
  }
});

test('dispatch never mutates the input state', () => {
  const s = fresh();
  const before = JSON.stringify(s);
  dispatch(s, { type: 'REVIEW_DETECTION', detectionId: 'det_001_a', decision: 'accept' }, { now: at() });
  assert.equal(JSON.stringify(s), before);
});

test('roles are enforced in the action handler, not only in the UI', () => {
  let s = as(fresh(), 'usr_auditor');
  let r = dispatch(s, { type: 'REVIEW_DETECTION', detectionId: 'det_001_a', decision: 'accept' }, { now: at() });
  assert.equal(r.code, 'FORBIDDEN');
  s = as(s, 'usr_lead_b');
  r = dispatch(s, { type: 'VERIFY_CLOSE', caseId: 'cas_0007', outcome: 'cleared' }, { now: at() });
  assert.equal(r.code, 'FORBIDDEN');
  // A crew lead cannot progress another crew's task.
  s = as(s, 'usr_lead_a');
  r = dispatch(s, { type: 'TASK_PROGRESS', taskId: 'tsk_0007', to: 'accepted' }, { now: at() });
  assert.equal(r.code, 'FORBIDDEN');
});

test('case creation needs every annotation reviewed and one accepted', () => {
  let s = fresh();
  let r = dispatch(s, { type: 'CREATE_CASE', observationId: 'obs_001' }, { now: at() });
  assert.equal(r.code, 'STATE');
  for (const d of s.detections.filter((x) => x.observationId === 'obs_001')) {
    s = run(s, { type: 'REVIEW_DETECTION', detectionId: d.id, decision: 'reject', reason: 'not litter' });
  }
  r = dispatch(s, { type: 'CREATE_CASE', observationId: 'obs_001' }, { now: at() });
  assert.equal(r.code, 'STATE');
  assert.match(r.error, /nothing to clean/);
});

test('reject and relabel require a reason', () => {
  const s = fresh();
  let r = dispatch(s, { type: 'REVIEW_DETECTION', detectionId: 'det_001_a', decision: 'reject', reason: '' }, { now: at() });
  assert.equal(r.code, 'VALIDATION');
  r = dispatch(s, { type: 'REVIEW_DETECTION', detectionId: 'det_001_a', decision: 'relabel', label: 'fishing_net', reason: '' }, { now: at() });
  assert.equal(r.code, 'VALIDATION');
  r = dispatch(s, { type: 'REVIEW_DETECTION', detectionId: 'det_001_a', decision: 'relabel', label: 'fishing_net', reason: 'mesh visible' }, { now: at() });
  assert.ok(r.ok);
  assert.equal(byId(r.state.detections, 'det_001_a').label, 'fishing_net');
});

test('a nearby report is flagged as a possible duplicate and can be linked', () => {
  let s = reviewAll(fresh(), 'obs_001');
  let r = dispatch(s, { type: 'CREATE_CASE', observationId: 'obs_001' }, { now: at() });
  s = r.state;
  const caseId = r.data.caseId;
  s = reviewAll(s, 'obs_002');
  r = dispatch(s, { type: 'CREATE_CASE', observationId: 'obs_002' }, { now: at() });
  assert.equal(r.code, 'POSSIBLE_DUPLICATE');
  assert.equal(r.details.caseId, caseId);
  s = run(s, { type: 'LINK_DUPLICATE', observationId: 'obs_002', caseId });
  assert.deepEqual(byId(s.cases, caseId).observationIds, ['obs_001', 'obs_002']);
  assert.ok(DUPLICATE_RADIUS_M > 0);
  // Linking twice is refused (double-submit safety).
  r = dispatch(s, { type: 'LINK_DUPLICATE', observationId: 'obs_002', caseId }, { now: at() });
  assert.equal(r.ok, false);
});

test('crew capacity and shift are enforced', () => {
  let s = reviewAll(fresh(), 'obs_001');
  const r = dispatch(s, { type: 'CREATE_CASE', observationId: 'obs_001' }, { now: at() });
  s = run(r.state, { type: 'CONFIRM_PRIORITY', caseId: r.data.caseId });
  s = as(s, 'usr_controller');
  // Crew B already has DG-0007 and capacity 1.
  let a = dispatch(s, { type: 'ASSIGN_CREW', caseId: r.data.caseId, crewId: 'crw_mirfa_b' }, { now: at() });
  assert.equal(a.code, 'CAPACITY');
  a = dispatch(s, { type: 'ASSIGN_CREW', caseId: r.data.caseId, crewId: 'crw_mirfa_c' }, { now: at() });
  assert.equal(a.code, 'CAPACITY');
  const sugg = crewSuggestions(s, r.data.caseId);
  assert.equal(sugg[0].crew.id, 'crw_mirfa_a');
  assert.equal(sugg[0].blocked, null);
});

test('assigning before confirming priority is refused', () => {
  let s = reviewAll(fresh(), 'obs_001');
  const r = dispatch(s, { type: 'CREATE_CASE', observationId: 'obs_001' }, { now: at() });
  s = as(r.state, 'usr_controller');
  const a = dispatch(s, { type: 'ASSIGN_CREW', caseId: r.data.caseId, crewId: 'crw_mirfa_a' }, { now: at() });
  assert.equal(a.code, 'STATE');
});

test('task cannot complete without after evidence or an exception, and cannot skip steps', () => {
  let s = as(fresh(), 'usr_lead_b');
  let r = dispatch(s, { type: 'TASK_PROGRESS', taskId: 'tsk_0007', to: 'arrived' }, { now: at() });
  assert.equal(r.code, 'STATE');
  for (const to of ['accepted', 'en_route', 'arrived', 'in_progress']) s = run(s, { type: 'TASK_PROGRESS', taskId: 'tsk_0007', to });
  r = dispatch(s, { type: 'TASK_PROGRESS', taskId: 'tsk_0007', to: 'completed' }, { now: at() });
  assert.equal(r.code, 'EVIDENCE');
  s = run(s, { type: 'TASK_PROGRESS', taskId: 'tsk_0007', to: 'completed', exceptionReason: 'Tide came in, area unsafe' });
  // Closing without after evidence also needs an explicit exception.
  s = as(s, 'usr_reviewer');
  r = dispatch(s, { type: 'VERIFY_CLOSE', caseId: 'cas_0007', outcome: 'cleared' }, { now: at() });
  assert.equal(r.code, 'EVIDENCE');
  s = run(s, { type: 'RETURN_TO_FIELD', caseId: 'cas_0007', reason: 'Please return at low tide' });
  assert.equal(byId(s.cases, 'cas_0007').status, 'IN_PROGRESS');
});

test('estimated quantities are not recorded as measured', () => {
  let s = as(fresh(), 'usr_lead_b');
  for (const to of ['accepted', 'en_route', 'arrived']) s = run(s, { type: 'TASK_PROGRESS', taskId: 'tsk_0007', to });
  s = run(s, { type: 'RECORD_QUANTITY', taskId: 'tsk_0007', bags: 3, weightKg: null, method: 'estimated' });
  assert.equal(byId(s.tasks, 'tsk_0007').quantity.mode, 'proposed');
  const r = dispatch(s, { type: 'RECORD_QUANTITY', taskId: 'tsk_0007', bags: 3, method: 'weighed' }, { now: at() });
  assert.equal(r.code, 'VALIDATION');
});

test('uploads are validated by type, header and size', () => {
  let s = as(fresh(), 'usr_worker_a');
  const bad = [
    { ...PNG, mime: 'image/svg+xml', dataUrl: 'data:image/svg+xml;base64,PHN2Zz4=' },
    { ...PNG, mime: 'image/jpeg' },
    { ...PNG, bytes: 5_000_000 },
  ];
  for (const upload of bad) {
    const r = dispatch(s, { type: 'CREATE_OBSERVATION', title: 'Litter near path', zoneId: 'zn_mirfa_public_beach', upload, consent: true }, { now: at() });
    assert.equal(r.code, 'VALIDATION');
  }
  const r = dispatch(s, { type: 'CREATE_OBSERVATION', title: 'Litter near path', zoneId: 'zn_mirfa_public_beach', upload: PNG, consent: true }, { now: at() });
  assert.ok(r.ok);
  assert.equal(byId(r.state.observations, r.data.observationId).sourceMode, 'measured');
});

test('a new field report can be annotated, reviewed and turned into a case', () => {
  let s = as(fresh(), 'usr_worker_a');
  let r = dispatch(s, { type: 'CREATE_OBSERVATION', title: 'Bottles by corniche bench', zoneId: 'zn_mirfa_corniche_west', upload: PNG, consent: true }, { now: at() });
  s = as(r.state, 'usr_reviewer');
  const obsId = r.data.observationId;
  r = dispatch(s, { type: 'ADD_ANNOTATION', observationId: obsId, bbox: [0.2, 0.2, 0.205, 0.4] }, { now: at() });
  assert.equal(r.code, 'VALIDATION', 'a sliver box is refused');
  r = dispatch(s, { type: 'ADD_ANNOTATION', observationId: obsId, bbox: [0.2, 0.2, 0.45, 0.4], label: 'bottles' }, { now: at() });
  assert.ok(r.ok, r.error);
  s = run(r.state, { type: 'REVIEW_DETECTION', detectionId: r.data.detectionId, decision: 'accept' });
  r = dispatch(s, { type: 'CREATE_CASE', observationId: obsId }, { now: at() });
  assert.ok(r.ok, r.error);
  const p = byId(r.state.cases, r.data.caseId).priority;
  assert.equal(p.factors.find((f) => f.key === 'evidenceQuality').mode, 'measured');
});

test('priority: weights sum to 100 and contributions add up to the score', () => {
  const total = Object.values(PRIORITY_WEIGHTS).reduce((a, b) => a + b, 0);
  assert.equal(total, 100);
  const s = fresh();
  const p = byId(s.cases, 'cas_0007').priority;
  const sum = p.factors.reduce((a, f) => a + f.contribution, 0);
  assert.equal(p.score, Math.round(sum));
  assert.match(p.explanation, /priority/);
});

test('priority: lower evidence quality and no exposure lower the score', () => {
  const base = {
    acceptedDetections: [{ areaFraction: 0.03 }, { areaFraction: 0.02 }],
    zone: { id: 'z', name: 'Z', publicExposure: 0.9, habitatSensitivity: 0.5 },
    sourceMode: 'measured', history: [], accessWindow: { closesInHours: 24 }, now: T0,
  };
  const hi = computePriority(base);
  const lo = computePriority({ ...base, sourceMode: 'synthetic', zone: { ...base.zone, publicExposure: 0 } });
  assert.ok(hi.score > lo.score);
  const none = computePriority({ ...base, accessWindow: null });
  assert.equal(none.factors.find((f) => f.key === 'accessWindow').mode, 'missing');
});

test('reset is deterministic', () => {
  assert.equal(JSON.stringify(createInitialState(fixture, T0)), JSON.stringify(createInitialState(fixture, T0)));
});

test('evidence chain: crew phone photo, then a drone re-check, both kept at closure', () => {
  let s = as(fresh(), 'usr_lead_b');
  for (const to of ['accepted', 'en_route', 'arrived', 'in_progress']) s = run(s, { type: 'TASK_PROGRESS', taskId: 'tsk_0007', to });
  s = run(s, { type: 'ADD_FIELD_EVIDENCE', taskId: 'tsk_0007', syntheticAfterOf: true });
  const phone = byId(s.assets, byId(s.tasks, 'tsk_0007').afterAssetIds[0]);
  assert.equal(phone.assetClass, 'CREW_PHONE_SCENARIO');
  assert.match(phone.src, /-phone\.jpg$/);
  s = run(s, { type: 'TASK_PROGRESS', taskId: 'tsk_0007', to: 'completed' });
  // A crew lead cannot order the drone back; a reviewer can, once.
  let r = dispatch(s, { type: 'REQUEST_DRONE_RECHECK', caseId: 'cas_0007' }, { now: at() });
  assert.equal(r.ok, false);
  s = as(s, 'usr_reviewer');
  s = run(s, { type: 'REQUEST_DRONE_RECHECK', caseId: 'cas_0007' });
  const k = byId(s.cases, 'cas_0007');
  const re = byId(s.assets, k.recheckAssetIds[0]);
  assert.equal(re.assetClass, 'DRONE_RECHECK');
  assert.match(re.src, /-clean\.jpg$/);
  r = dispatch(s, { type: 'REQUEST_DRONE_RECHECK', caseId: 'cas_0007' }, { now: at() });
  assert.equal(r.code, 'STATE');
  s = run(s, { type: 'VERIFY_CLOSE', caseId: 'cas_0007', outcome: 'cleared', note: 'Phone and drone agree' });
  assert.deepEqual(byId(s.cases, 'cas_0007').verification.evidenceAssetIds, [phone.id, re.id]);
});

test('crew photos record where they were taken and flag ones far from the site', () => {
  let s = as(fresh(), 'usr_lead_b');
  for (const to of ['accepted', 'en_route', 'arrived']) s = run(s, { type: 'TASK_PROGRESS', taskId: 'tsk_0007', to });
  const site = byId(s.observations, 'obs_003').location.coordinates;
  s = run(s, { type: 'ADD_FIELD_EVIDENCE', taskId: 'tsk_0007', upload: PNG, position: { coordinates: [site[0] + 0.0002, site[1]], accuracyM: 5 } });
  s = run(s, { type: 'ADD_FIELD_EVIDENCE', taskId: 'tsk_0007', upload: PNG, position: { coordinates: [site[0] + 0.05, site[1]], accuracyM: 5 } });
  s = run(s, { type: 'ADD_FIELD_EVIDENCE', taskId: 'tsk_0007', upload: PNG });
  const [near, far, none] = byId(s.tasks, 'tsk_0007').afterAssetIds.map((id) => byId(s.assets, id).place);
  assert.equal(near.farFromSite, false);
  assert.ok(near.distanceM > 10 && near.distanceM < 40);
  assert.equal(far.farFromSite, true);
  assert.ok(far.distanceM > 4000);
  assert.equal(none.source, 'none');
  assert.match(s.activity.at(-2).summary, /needs a check/);
});

test('Marine Watch: a candidate sheen leads to water sampling and a lab result, never a clean-up crew', () => {
  let s = as(fresh(), 'usr_reviewer');
  let r = dispatch(s, { type: 'REVIEW_DETECTION', detectionId: 'det_001_a', decision: 'uncertain', reason: 'not sure' }, { now: at() });
  assert.equal(r.ok, false); // uncertain is for sheens only
  s = run(s, { type: 'REVIEW_DETECTION', detectionId: 'det_005_a', decision: 'uncertain', reason: 'colour fits but edges look like a wind slick' });
  s = run(s, { type: 'CREATE_CASE', observationId: 'obs_005' });
  const k = s.cases.at(-1);
  assert.equal(k.kind, 'sampling');
  s = run(s, { type: 'CONFIRM_PRIORITY', caseId: k.id });
  s = as(s, 'usr_controller');
  r = dispatch(s, { type: 'ASSIGN_CREW', caseId: k.id, crewId: 'crw_mirfa_a' }, { now: at() });
  assert.equal(r.code, 'SKILL');
  s = run(s, { type: 'ASSIGN_CREW', caseId: k.id, crewId: 'crw_marine_s' });
  const taskId = byId(s.cases, k.id).taskId;
  assert.equal(byId(s.tasks, taskId).kind, 'sampling');
  s = as(s, 'usr_lead_m');
  for (const to of ['accepted', 'en_route', 'arrived', 'in_progress']) s = run(s, { type: 'TASK_PROGRESS', taskId, to });
  r = dispatch(s, { type: 'TASK_PROGRESS', taskId, to: 'completed' }, { now: at() });
  assert.equal(r.code, 'EVIDENCE');
  s = run(s, { type: 'RECORD_SAMPLES', taskId, bottles: 2, sampleIds: 'MW-1, MW-2' });
  s = run(s, { type: 'TASK_PROGRESS', taskId, to: 'completed' });
  s = as(s, 'usr_reviewer');
  r = dispatch(s, { type: 'VERIFY_CLOSE', caseId: k.id, outcome: 'cleared' }, { now: at() });
  assert.equal(r.code, 'VALIDATION');
  r = dispatch(s, { type: 'VERIFY_CLOSE', caseId: k.id, outcome: 'lab_confirmed_oil' }, { now: at() });
  assert.equal(r.code, 'VALIDATION'); // needs the lab reference and the response
  s = run(s, { type: 'VERIFY_CLOSE', caseId: k.id, outcome: 'lab_not_oil', note: 'Lab ref 2026-114: algal film' });
  assert.equal(byId(s.cases, k.id).status, 'CLOSED');
});

test('due times follow the priority band or the tide window, and drive notifications', () => {
  let s = fresh();
  const seed = byId(s.cases, 'cas_0007');
  assert.match(seed.dueReason, /tide/); // east flats close before the 24 h service level
  s = as(s, 'usr_reviewer');
  s = reviewAll(s, 'obs_001');
  s = run(s, { type: 'CREATE_CASE', observationId: 'obs_001' });
  const id = s.cases.at(-1).id;
  s = run(s, { type: 'CONFIRM_PRIORITY', caseId: id });
  const k = byId(s.cases, id);
  const band = k.priority.override?.band ?? k.priority.band;
  const hours = (Date.parse(k.dueAt) - Date.parse(k.priorityConfirmedAt)) / 3600e3;
  assert.ok(hours <= SLA_HOURS[band] + 1e-9);
  assert.equal(dueStatus(k, Date.parse(k.dueAt) + 60e3).state, 'overdue');
  const controller = byId(s.users, 'usr_controller');
  assert.ok(notificationsFor(s, controller).some((n) => n.title === `${k.ref} needs a crew`));
  const late = notificationsFor(s, controller, Date.parse(k.dueAt) + 60e3);
  assert.ok(late.some((n) => n.tone === 'crit' && n.title.includes(k.ref)));
  const aisha = byId(s.users, 'usr_lead_b');
  assert.ok(notificationsFor(s, aisha).some((n) => n.title === 'New task DG-0007'));
});

test('field depth: consent and category on reports, dated notes, workers move only the middle steps', () => {
  let s = as(fresh(), 'usr_worker_a');
  let r = dispatch(s, { type: 'CREATE_OBSERVATION', title: 'Sheen near the jetty', zoneId: 'zn_mirfa_nearshore', category: 'oil_sheen' }, { now: at() });
  assert.equal(r.code, 'CONSENT');
  s = run(s, { type: 'CREATE_OBSERVATION', title: 'Sheen near the jetty', zoneId: 'zn_mirfa_nearshore', category: 'oil_sheen', consent: true });
  const o = s.observations.at(-1);
  assert.equal(o.observationType, 'surface_sheen');
  assert.equal(o.sourceMode, 'reported');
  assert.equal(o.reportedById, 'usr_worker_a');
  // Crew A worker on a crew A task: may not accept, may move it on site once the lead accepted.
  s = as(s, 'usr_controller');
  s = reviewAll(as(s, 'usr_reviewer'), 'obs_001');
  s = run(s, { type: 'CREATE_CASE', observationId: 'obs_001' });
  const k = s.cases.at(-1);
  s = run(s, { type: 'CONFIRM_PRIORITY', caseId: k.id });
  s = run(as(s, 'usr_controller'), { type: 'ASSIGN_CREW', caseId: k.id, crewId: 'crw_mirfa_a' });
  const taskId = byId(s.cases, k.id).taskId;
  s = as(s, 'usr_worker_a');
  r = dispatch(s, { type: 'TASK_PROGRESS', taskId, to: 'accepted' }, { now: at() });
  assert.equal(r.code, 'FORBIDDEN');
  s = run(as(s, 'usr_lead_a'), { type: 'TASK_PROGRESS', taskId, to: 'accepted' });
  s = run(as(s, 'usr_worker_a'), { type: 'TASK_PROGRESS', taskId, to: 'en_route' });
  s = run(s, { type: 'ADD_FIELD_NOTE', taskId, text: 'Track flooded at the north end, walking in.' });
  assert.equal(byId(s.tasks, taskId).notes.length, 1);
});

test('wildlife: sightings are reviewed by a person and keep region-level locations only', () => {
  let s = as(fresh(), 'usr_lead_a');
  let r = dispatch(s, { type: 'REVIEW_SIGHTING', sightingId: 'sgt_001', decision: 'confirm', speciesId: 'sp_dugong' }, { now: at() });
  assert.equal(r.ok, false); // field crews cannot settle species
  s = as(s, 'usr_reviewer');
  s = run(s, { type: 'REVIEW_SIGHTING', sightingId: 'sgt_001', decision: 'confirm', speciesId: 'sp_dugong', count: 1 });
  s = run(s, { type: 'REVIEW_SIGHTING', sightingId: 'sgt_003', decision: 'unknown', reason: 'Too far to tell cormorant from other seabirds' });
  assert.equal(byId(s.sightings, 'sgt_001').status, 'RECORDED');
  assert.equal(byId(s.sightings, 'sgt_003').review.speciesId, null);
  for (const sg of s.sightings) assert.equal(sg.location, undefined, 'sightings carry no exact coordinates');
  r = dispatch(s, { type: 'REVIEW_SIGHTING', sightingId: 'sgt_001', decision: 'not_wildlife', reason: 'again' }, { now: at() });
  assert.equal(r.code, 'STATE');
});

test('missions over protected areas stay blocked until a permit is recorded', () => {
  let s = as(fresh(), 'usr_reviewer');
  s = run(s, { type: 'PLAN_MISSION', title: 'Gazelle count', uav: 'UAV-03', target: 'protected_area:pa_al_houbara', purpose: 'Biodiversity survey' });
  const m = s.missions.at(-1);
  assert.equal(m.status, 'BLOCKED_PERMISSION');
  let r = dispatch(s, { type: 'ADVANCE_MISSION', missionId: m.id, to: 'FLOWN' }, { now: at() });
  assert.equal(r.code, 'STATE');
  r = dispatch(s, { type: 'RECORD_PERMIT', missionId: m.id, permitRef: 'P-200' }, { now: at() });
  assert.equal(r.ok, false); // only the controller records permits
  s = run(as(s, 'usr_controller'), { type: 'RECORD_PERMIT', missionId: m.id, permitRef: 'EAD P-200' });
  s = run(s, { type: 'ADVANCE_MISSION', missionId: m.id, to: 'FLOWN' });
  s = run(s, { type: 'ADVANCE_MISSION', missionId: m.id, to: 'COMPLETE' });
  assert.equal(byId(s.missions, m.id).status, 'COMPLETE');
  s = run(s, { type: 'PLAN_MISSION', title: 'Beach pass', uav: 'UAV-01', target: 'zone:zn_mirfa_public_beach' });
  assert.equal(s.missions.at(-1).status, 'APPROVED');
});

test('model proposals are stored as model outputs with model name, version and score, and skip already marked areas', () => {
  let s = as(fresh(), 'usr_reviewer');
  const marked = detectionBox(s, byId(s.detections, 'det_001_a'));
  s = run(s, { type: 'ADD_MODEL_DETECTIONS', observationId: 'obs_001', model: { id: 'colour-anomaly', version: 'v1' }, proposals: [
    { bbox: marked, score: 0.9, label: 'possible_bottles' },
    { bbox: [0.5, 0.1, 0.55, 0.15], score: 0.4, label: 'possible_object' },
  ] });
  const m = s.detections.filter((d) => d.kind === 'model_output');
  assert.equal(m.length, 1);
  assert.equal(m[0].modelId, 'colour-anomaly');
  assert.equal(m[0].score, 0.4);
  const r = dispatch(s, { type: 'ADD_MODEL_DETECTIONS', observationId: 'obs_001', model: {}, proposals: [] }, { now: at() });
  assert.equal(r.code, 'VALIDATION');
});

test('AI-first: a calibrated model confirms confident detections itself; low confidence and uncalibrated scores wait for a person', () => {
  let s = as(fresh(), 'usr_reviewer');
  s = run(s, { type: 'ADD_MODEL_DETECTIONS', observationId: 'obs_002', model: { id: 'onboard', version: 'v1', calibrated: true }, proposals: [
    { bbox: [0.05, 0.05, 0.12, 0.12], score: 0.93, label: 'bottles' },
    { bbox: [0.6, 0.6, 0.7, 0.7], score: 0.55, label: 'possible_net' },
  ] });
  const m = s.detections.filter((d) => d.modelId === 'onboard');
  assert.equal(m.find((d) => d.score === 0.93).reviewStatus, 'accepted');
  assert.equal(m.find((d) => d.score === 0.93).autoConfirmed, true);
  assert.equal(m.find((d) => d.score === 0.55).reviewStatus, 'unreviewed');
  s = run(s, { type: 'ADD_MODEL_DETECTIONS', observationId: 'obs_002', model: { id: 'colour-anomaly', version: 'v1' }, proposals: [{ bbox: [0.3, 0.3, 0.36, 0.36], score: 0.97, label: 'possible_object' }] });
  assert.equal(s.detections.at(-1).reviewStatus, 'unreviewed');
});

test('AI-first: when the AI confirms every region, the case opens by itself', () => {
  let s = as(fresh(), 'usr_reviewer');
  s = run(s, { type: 'CREATE_OBSERVATION', zoneId: 'zn_mirfa_corniche_west', title: 'Bottles on the corniche beach', category: 'litter', consent: true });
  const obsId = s.observations.at(-1).id;
  const r = dispatch(s, { type: 'ADD_MODEL_DETECTIONS', observationId: obsId, model: { id: 'onboard', version: 'v1', calibrated: true }, proposals: [{ bbox: [0.2, 0.2, 0.3, 0.3], score: 0.92, label: 'bottles' }] }, { now: at() });
  assert.ok(r.ok);
  assert.ok(r.data.caseId, 'case opened automatically');
});

test('navigation: road routes on OSM data, geofence entry is logged, arriving off site needs a reason', async () => {
  const fs = await import('node:fs');
  const { buildGraph, route, fenceStatus } = await import('../src/domain/route.js');
  const g = buildGraph(JSON.parse(fs.readFileSync(new URL('../data/geo/al-mirfa-osm.geojson', import.meta.url), 'utf8')));
  let s = as(fresh(), 'usr_lead_b');
  const site = byId(s.observations, 'obs_003').location;
  const r = route(g, byId(s.crews, 'crw_mirfa_b').base, site.coordinates);
  assert.ok(r && r.roadM > 100 && r.coords.length > 5);
  for (const to of ['accepted', 'en_route']) s = run(s, { type: 'TASK_PROGRESS', taskId: 'tsk_0007', to });
  s = run(s, { type: 'UPDATE_CREW_POSITION', coordinates: byId(s.crews, 'crw_mirfa_b').base, accuracyM: 10, taskId: 'tsk_0007' });
  const far = { coordinates: byId(s.crews, 'crw_mirfa_b').base, accuracyM: 10 };
  let res = dispatch(s, { type: 'TASK_PROGRESS', taskId: 'tsk_0007', to: 'arrived', position: far }, { now: at() });
  assert.equal(res.code, 'GEOFENCE');
  const near = [site.coordinates[0] + 0.0002, site.coordinates[1]];
  assert.equal(fenceStatus(near, site.coordinates, site.uncertaintyM).inside, true);
  s = run(s, { type: 'UPDATE_CREW_POSITION', coordinates: near, accuracyM: 8, taskId: 'tsk_0007' });
  assert.match(s.activity.at(-1).summary, /entered the site area/);
  s = run(s, { type: 'TASK_PROGRESS', taskId: 'tsk_0007', to: 'arrived', position: { coordinates: near, accuracyM: 8 } });
  assert.equal(byId(s.tasks, 'tsk_0007').arrivedPlace.inside, true);
});

test('fleet health: grounded drones cannot take missions until repaired and returned to service', async () => {
  const { healthOf } = await import('../src/domain/fleet.js');
  let s = as(fresh(), 'usr_controller');
  const f = s.fleet;
  assert.equal(healthOf(f, f.aircraft.find((a) => a.id === 'UAV-08')).state, 'grounded');
  assert.equal(healthOf(f, f.aircraft.find((a) => a.id === 'UAV-02')).state, 'caution'); // worn pack
  let r = dispatch(s, { type: 'PLAN_MISSION', title: 'Night oryx count', uav: 'UAV-08', target: 'zone:zn_mirfa_public_beach' }, { now: at() });
  assert.equal(r.code, 'GROUNDED');
  r = dispatch(s, { type: 'FLEET_MAINTENANCE', uav: 'UAV-08', kind: 'return' }, { now: at() });
  assert.equal(r.code, 'STATE');
  s = run(s, { type: 'FLEET_MAINTENANCE', uav: 'UAV-08', kind: 'fix', issueId: 'iss-2', note: 'Motor replaced and test hover done' });
  s = run(s, { type: 'FLEET_MAINTENANCE', uav: 'UAV-08', kind: 'return' });
  s = run(s, { type: 'PLAN_MISSION', title: 'Night oryx count', uav: 'UAV-08', target: 'zone:zn_mirfa_public_beach' });
  assert.equal(s.missions.at(-1).uav, 'UAV-08');
});

test('assistant: flags nearby reports, rough locations and the next step, with reasons', async () => {
  const { insightsFor } = await import('../src/domain/assist.js');
  let s = fresh();
  const titles = (o) => insightsFor(s, o).map((n) => n.title);
  assert.ok(titles(byId(s.observations, 'obs_001')).some((t) => /within 150 m/.test(t))); // obs_002 is beside it
  assert.ok(titles(byId(s.observations, 'obs_001')).some((t) => /Next: review 4 regions/.test(t)));
  s = as(s, 'usr_reviewer');
  s = reviewAll(s, 'obs_001');
  assert.ok(titles(byId(s.observations, 'obs_001')).includes('Ready to become a case'));
  for (const n of insightsFor(s, byId(s.observations, 'obs_005'))) assert.ok(n.why.length > 10, 'every insight explains itself');
});

test('cases can be cancelled before assignment and reopened after closure, keeping the history', () => {
  let s = as(fresh(), 'usr_reviewer');
  s = reviewAll(s, 'obs_001');
  s = run(s, { type: 'CREATE_CASE', observationId: 'obs_001' });
  const id = s.cases.at(-1).id;
  let r = dispatch(s, { type: 'CANCEL_CASE', caseId: id, reason: 'Duplicate of a council job' }, { now: at() });
  assert.equal(r.code, 'FORBIDDEN'); // controller only
  s = run(as(s, 'usr_controller'), { type: 'CANCEL_CASE', caseId: id, reason: 'Duplicate of a council job' });
  assert.equal(byId(s.cases, id).status, 'CANCELLED');
  // Close DG-0007 the long way, then reopen it.
  s = as(s, 'usr_lead_b');
  for (const to of ['accepted', 'en_route', 'arrived', 'in_progress']) s = run(s, { type: 'TASK_PROGRESS', taskId: 'tsk_0007', to });
  s = run(s, { type: 'ADD_FIELD_EVIDENCE', taskId: 'tsk_0007', syntheticAfterOf: true });
  s = run(s, { type: 'TASK_PROGRESS', taskId: 'tsk_0007', to: 'completed' });
  s = run(as(s, 'usr_reviewer'), { type: 'VERIFY_CLOSE', caseId: 'cas_0007', outcome: 'cleared', note: 'Clean' });
  s = run(s, { type: 'REOPEN_CASE', caseId: 'cas_0007', reason: 'Net washed back in on the spring tide' });
  const k = byId(s.cases, 'cas_0007');
  assert.equal(k.status, 'CONFIRMED');
  assert.equal(k.previous.length, 1);
  s = run(s, { type: 'CONFIRM_PRIORITY', caseId: 'cas_0007' });
  s = run(as(s, 'usr_controller'), { type: 'ASSIGN_CREW', caseId: 'cas_0007', crewId: 'crw_mirfa_a' });
  assert.equal(byId(s.cases, 'cas_0007').taskId, 'tsk_0007_2');
  assert.ok(byId(s.cases, 'cas_0007').approval.considered.length >= 1);
});

test('drift forecast moves the sheen downwind and with the tide, and finds where it could reach the shore', async () => {
  const fs = await import('node:fs');
  const { forecastDrift, firstLanding } = await import('../src/domain/drift.js');
  const g = JSON.parse(fs.readFileSync(new URL('../data/geo/al-mirfa-osm.geojson', import.meta.url), 'utf8'));
  const lines = [];
  for (const f of g.features) if (f.properties.natural === 'coastline') { if (f.geometry.type === 'MultiLineString') lines.push(...f.geometry.coordinates); else lines.push(f.geometry.coordinates); }
  const t0 = Date.parse('2026-12-13T06:00:00+04:00');
  const tr = forecastDrift([53.4587, 24.1250], t0, 6);
  assert.equal(tr.length, 25);
  assert.ok(tr.at(-1).spreadM > tr[0].spreadM);
  const land = firstLanding(tr, lines);
  assert.ok(land && land.h > 0 && land.h <= 6);
  // Live forecast: a 10 m/s wind from the west and no current moves the film east at about 0.3 m/s.
  const hrs = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => t0 + k * 3600e3);
  const env = { wind: hrs.map((t) => ({ t, speedMs: 10, from: 270 })), current: hrs.map((t) => ({ t, speedMs: 0, towards: 0 })) };
  const lv = forecastDrift([53.4, 24.3], t0, 1, env);
  assert.ok(lv[1].live.wind && lv[1].live.current);
  const east = (lv.at(-1).coord[0] - 53.4) * 110570 * Math.cos((24.3 * Math.PI) / 180);
  assert.ok(Math.abs(east - 0.3 * 3600) < 20, `east ${east}`);
  assert.ok(Math.abs(lv.at(-1).coord[1] - 24.3) < 1e-6);
});

test('farm pilot: December ET0 is in a realistic range and the probe-guided plan never uses more than the fixed one when soil is in range', async () => {
  const { et0Hargreaves, budget, PARCELS } = await import('../src/domain/agro.js');
  const et0 = et0Hargreaves();
  assert.ok(et0 > 2 && et0 < 5, `ET0 ${et0}`);
  for (const p of PARCELS) {
    const b = budget(p, Date.parse('2026-12-13T12:00:00+04:00'));
    if (b.state !== 'stress') assert.ok(b.smartM3 <= b.fixedM3);
  }
});

test('roles: public reporters can only report; specialists review sightings; exports are role-gated', async () => {
  const { can } = await import('../src/domain/permissions.js');
  let s = as(fresh(), 'usr_public');
  s = run(s, { type: 'CREATE_OBSERVATION', title: 'Nets on the beach', zoneId: 'zn_mirfa_public_beach', category: 'fishing_gear', consent: true });
  let r = dispatch(s, { type: 'REVIEW_DETECTION', detectionId: 'det_001_a', decision: 'accept' }, { now: at() });
  assert.equal(r.ok, false);
  s = run(as(s, 'usr_specialist'), { type: 'REVIEW_SIGHTING', sightingId: 'sgt_002', decision: 'confirm', speciesId: 'sp_arabian_oryx', count: 6 });
  const user = (id) => byId(s.users, id);
  assert.equal(can(user('usr_lead_a'), 'EXPORT_DATA', s.roles).ok, false);
  assert.equal(can(user('usr_data'), 'EXPORT_DATA', s.roles).ok, true);
  assert.equal(can(user('usr_public'), 'EXPORT_DATA', s.roles).ok, false);
});

test('hardening: text limits, upload signature and size, wildlife reports stay at zone level, no repeated review', () => {
  let s = as(fresh(), 'usr_reviewer');
  const big = 'x'.repeat(5000);
  for (const a of [
    { type: 'CREATE_OBSERVATION', title: 'y'.repeat(161), zoneId: 'zn_mirfa_public_beach' },
    { type: 'REJECT_OBSERVATION', observationId: 'obs_001', reason: big },
    { type: 'ADD_ANNOTATION', observationId: 'obs_001', label: 'z'.repeat(61), bbox: [0.1, 0.1, 0.3, 0.3] },
  ]) assert.equal(dispatch(s, a, { now: at() }).code, 'VALIDATION', a.type);
  const jpegAsPng = { ...PNG, dataUrl: 'data:image/png;base64,/9j/4AAQSkZJRg==' };
  const tooBig = { ...PNG, dataUrl: `data:image/png;base64,iVBORw0KGgo${'A'.repeat(1_300_000)}` };
  for (const upload of [jpegAsPng, tooBig]) {
    assert.equal(dispatch(s, { type: 'CREATE_OBSERVATION', title: 'Litter near path', zoneId: 'zn_mirfa_public_beach', upload }, { now: at() }).code, 'VALIDATION');
  }
  s = as(s, 'usr_public');
  const r = dispatch(s, { type: 'CREATE_OBSERVATION', title: 'Dead turtle on the sand', category: 'wildlife', zoneId: 'zn_mirfa_public_beach', coordinates: [53.45678, 24.11234], uncertaintyM: 5, consent: true }, { now: at() });
  assert.ok(r.ok, r.error);
  const loc = byId(r.state.observations, r.data.observationId).location;
  assert.equal(loc.precision, 'zone_centre');
  assert.notDeepEqual(loc.coordinates, [53.45678, 24.11234]);
  s = as(fresh(), 'usr_reviewer');
  const det = s.detections.find((d) => d.observationId === 'obs_001');
  s = run(s, { type: 'REVIEW_DETECTION', detectionId: det.id, decision: 'accept' });
  assert.equal(dispatch(s, { type: 'REVIEW_DETECTION', detectionId: det.id, decision: 'accept' }, { now: at() }).code, 'STATE');
  assert.ok(dispatch(s, { type: 'REVIEW_DETECTION', detectionId: det.id, decision: 'reject', reason: 'Changed my mind' }, { now: at() }).ok);
});

test('server audit table: every audit entry type maps to the capability its handler checks', async () => {
  const { EVENT_CAPABILITY: EV } = await import('../src/domain/permissions.js');
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../src/domain/store.js', import.meta.url), 'utf8');
  const handlers = src.split(/\n  (?=[A-Z_]+\(s, )/).slice(1);
  let seen = 0;
  for (const h of handlers) {
    const name = h.match(/^[A-Z_]+/)[0];
    const caps = [...h.matchAll(/guard\(user, '([A-Z_]+)'/g)].map((m) => m[1]);
    for (const [, type] of h.matchAll(/logEvent\(s, now, user\.id, '([A-Z_]+)'/g)) {
      seen++;
      assert.ok(EV[type], `${type} (from ${name}) is missing in EVENT_CAPABILITY`);
      assert.ok(caps.includes(EV[type]), `${type}: ${name} checks ${caps.join(', ')}, table says ${EV[type]}`);
    }
  }
  assert.ok(seen >= 27);
});

test('Smart Vision fusion: no "person" inside a litter pile, no scene boxes on explained objects', async () => {
  const { fuseDetections } = await import('../src/ui/detector.js');
  const pile = { bbox: [0.2, 0.5, 0.5, 0.9], label: 'possible_litter_cluster' };
  const out = fuseDetections({
    net: [{ bbox: [0.25, 0.55, 0.3, 0.7], score: 0.45, label: 'person' }, { bbox: [0.6, 0.2, 0.62, 0.3], score: 0.76, label: 'person' }],
    lite: [{ bbox: [0.3, 0.6, 0.4, 0.7], score: 0.6, label: 'possible_litter' }, { bbox: [0.1, 0.1, 0.15, 0.15], score: 0.6, label: 'possible_litter' },
      { bbox: [0.7, 0.7, 0.75, 0.75], score: 0.3, label: 'possible_litter' }, { bbox: [0.8, 0.6, 0.85, 0.7], score: 0.5, label: 'possible_litter' }],
    context: [{ bbox: [0.09, 0.09, 0.16, 0.16], score: 0.3, cocoClass: 'car' }],
    existing: [pile],
  });
  assert.deepEqual(out.net.map((d) => d.bbox[0]), [0.6]);
  assert.deepEqual(out.lite.map((d) => d.bbox[0]), [0.8]);
});

test('Smart Vision fusion: a "person" on debris the scene layer also sees is the debris', async () => {
  const { fuseDetections } = await import('../src/ui/detector.js');
  const out = fuseDetections({
    net: [{ bbox: [0.4, 0.4, 0.45, 0.5], score: 0.74, label: 'person' }, { bbox: [0.1, 0.1, 0.12, 0.15], score: 0.9, label: 'person' }],
    lite: [{ bbox: [0.39, 0.41, 0.47, 0.52], score: 0.5, label: 'possible_litter' }],
    context: [{ bbox: [0.4, 0.4, 0.45, 0.5], score: 0.74, cocoClass: 'person' }],
  });
  assert.deepEqual(out.net.map((d) => d.score), [0.9]);
  assert.equal(out.lite.length, 1);
});

test('Smart Vision fusion: a giant "animal" from the air is dropped', async () => {
  const { fuseDetections } = await import('../src/ui/detector.js');
  const out = fuseDetections({ net: [{ bbox: [0.1, 0.17, 0.36, 0.59], score: 0.67, label: 'animal' }, { bbox: [0.5, 0.5, 0.55, 0.56], score: 0.7, label: 'bird (wildlife)' }] });
  assert.deepEqual(out.net.map((d) => d.label), ['bird (wildlife)']);
});

test('a report with no photo is confirmed without a made-up box; priority uses the reporter estimate', () => {
  let s = as(fresh(), 'usr_public');
  let r = dispatch(s, { type: 'CREATE_OBSERVATION', title: 'Lots of bags by the path', zoneId: 'zn_mirfa_public_beach', amount: '10+', consent: true }, { now: at() });
  assert.ok(r.ok, r.error);
  const obsId = r.data.observationId;
  s = as(r.state, 'usr_reviewer');
  r = dispatch(s, { type: 'ADD_ANNOTATION', observationId: obsId, wholeReport: true }, { now: at() });
  assert.ok(r.ok, r.error);
  const det = byId(r.state.detections, r.data.detectionId);
  assert.equal(det.bbox, null);
  assert.equal(det.reviewStatus, 'accepted');
  r = dispatch(r.state, { type: 'CREATE_CASE', observationId: obsId }, { now: at() });
  assert.ok(r.ok, r.error);
  const extent = byId(r.state.cases, r.data.caseId).priority.factors.find((f) => f.key === 'extent');
  assert.match(extent.input, /more than 10 bags/);
});
