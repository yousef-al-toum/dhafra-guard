// Mission authorization lifecycle (simulated). Run with: node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from '../data/fixtures/al-mirfa.js';
import { createInitialState, dispatch, byId } from '../src/domain/store.js';
import { newPlan, screen, blocking, canActivate, effectiveStatus, envelopeAlerts, boundaryOf, TEMPLATES, LIMITS, endOf } from '../src/domain/missionauth.js';

// 07:30 GST on 20 Dec, inside daylight.
const T0 = '2026-12-20T03:30:00.000Z';
let tick = 0;
const at = () => new Date(Date.parse(T0) + 1000 * tick++).toISOString();
const go = (s, a, now = at()) => { const r = dispatch(s, a, { now }); if (!r.ok) throw new Error(`${a.type} ${a.step ?? ''}: ${r.error}`); return r; };
const fresh = () => go(createInitialState(fixture, T0), { type: 'SET_IDENTITY', userId: 'usr_controller' }).state;
const ids = (checks) => blocking(checks).map((c) => c.id).sort();
const plan = (o = {}) => ({ ...newPlan({ now: T0 }), ...o });
function approved(o = {}) {
  let s = fresh();
  const r = go(s, { type: 'AUTH_CREATE', plan: plan(o) });
  s = r.state;
  const id = r.data.authId;
  for (const step of ['SCREEN', 'SUBMIT', 'REVIEW', 'DECIDE']) s = go(s, { type: 'AUTH_STEP', authId: id, step }).state;
  return { s, id, rec: byId(s.authorizations, id) };
}

test('a clean survey plan passes screening with only conditions', () => {
  const c = screen(plan(), { now: T0 });
  assert.deepEqual(ids(c), []);
  assert.ok(c.some((x) => x.status === 'warn' && x.id === 'camera'));
});

test('negative: altitude above the scenario ceiling', () => assert.deepEqual(ids(screen(plan({ maxAltM: 120 }), { now: T0 })), ['altitude']));
test('negative: missing pilot credentials', () => assert.deepEqual(ids(screen(plan({ pilotId: 'plt_03' }), { now: T0 })), ['pilot']));
test('negative: restricted airspace conflict', () => assert.deepEqual(ids(screen(plan({ path: TEMPLATES.draft.path }), { now: T0 })), ['restricted']));
test('negative: window in the past and too long', () => {
  assert.deepEqual(ids(screen(plan({ startUtc: '2026-12-20T01:00:00.000Z' }), { now: T0 })), ['window']);
  assert.deepEqual(ids(screen(plan({ durationMin: LIMITS.maxWindowMin + 10 }), { now: T0 })), ['window']);
});
test('negative: BVLOS and remote ID not reporting', () => {
  assert.deepEqual(ids(screen(plan({ classification: 'BVLOS' }), { now: T0 })), ['vlos']);
  assert.deepEqual(ids(screen(plan({ uav: 'UAV-05' }), { now: T0 })), ['remoteId']);
});
test('negative: low pass over the environmental zone', () => assert.deepEqual(ids(screen(plan({ maxAltM: 40 }), { now: T0 })), ['environment']));

test('lifecycle: draft, screening, submission, review, conditional approval, activation, completion, archive', () => {
  let { s, id, rec } = approved();
  assert.equal(rec.status, 'APPROVED');
  assert.ok(rec.decision.conditions.length >= 4);
  assert.ok(rec.missionId, 'approval plans a fleet mission');
  s = go(s, { type: 'AUTH_STEP', authId: id, step: 'ACTIVATE' }).state;
  s = go(s, { type: 'AUTH_STEP', authId: id, step: 'COMPLETE', flight: { maxAlt: 58, breaches: [] } }).state;
  s = go(s, { type: 'AUTH_STEP', authId: id, step: 'ARCHIVE' }).state;
  rec = byId(s.authorizations, id);
  assert.equal(rec.status, 'ARCHIVED');
  assert.equal(byId(s.missions, rec.missionId).status, 'COMPLETE');
  assert.deepEqual(rec.history.map((h) => h.status), ['DRAFT', 'SCREENED', 'SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'ACTIVE', 'COMPLETED', 'ARCHIVED']);
  assert.ok(s.activity.some((e) => e.type === 'AUTH_DECIDE'));
});

test('no submission before screening passes; failed screening lists the fix', () => {
  let s = fresh();
  const r = go(s, { type: 'AUTH_CREATE', plan: plan({ maxAltM: 120, path: TEMPLATES.draft.path }) });
  s = r.state;
  assert.equal(dispatch(s, { type: 'AUTH_STEP', authId: r.data.authId, step: 'SUBMIT' }, { now: at() }).ok, false);
  s = go(s, { type: 'AUTH_STEP', authId: r.data.authId, step: 'SCREEN' }).state;
  const rec = byId(s.authorizations, r.data.authId);
  assert.equal(rec.status, 'SCREEN_FAILED');
  assert.ok(blocking(rec.screening.checks).every((c) => c.fix));
});

test('an expired authorization cannot activate', () => {
  let { s, id } = approved();
  s = go(s, { type: 'AUTH_STEP', authId: id, step: 'EXPIRE' }).state;
  const rec = byId(s.authorizations, id);
  assert.equal(effectiveStatus(rec, at()), 'EXPIRED');
  const r = dispatch(s, { type: 'AUTH_STEP', authId: id, step: 'ACTIVATE' }, { now: at() });
  assert.equal(r.ok, false);
  assert.equal(r.code, 'EXPIRED');
});

test('a changed plan invalidates the clearance until it is reassessed', () => {
  let { s, id } = approved();
  s = go(s, { type: 'AUTH_STEP', authId: id, step: 'UPDATE', patch: { maxAltM: 70 } }).state;
  assert.equal(byId(s.authorizations, id).status, 'REASSESS');
  assert.equal(dispatch(s, { type: 'AUTH_STEP', authId: id, step: 'ACTIVATE' }, { now: at() }).code, 'REASSESS');
  for (const step of ['SCREEN', 'SUBMIT', 'REVIEW', 'DECIDE']) s = go(s, { type: 'AUTH_STEP', authId: id, step }).state;
  const rec = byId(s.authorizations, id);
  assert.equal(rec.status, 'APPROVED');
  assert.ok(rec.amendment);
  assert.equal(canActivate(rec, at()).ok, true);
});

test('suspension and revocation block activation', () => {
  let { s, id } = approved();
  s = go(s, { type: 'AUTH_STEP', authId: id, step: 'SUSPEND' }).state;
  assert.equal(dispatch(s, { type: 'AUTH_STEP', authId: id, step: 'ACTIVATE' }, { now: at() }).code, 'SUSPENDED');
  s = go(s, { type: 'AUTH_STEP', authId: id, step: 'RESUME' }).state;
  s = go(s, { type: 'AUTH_STEP', authId: id, step: 'REVOKE' }).state;
  assert.equal(dispatch(s, { type: 'AUTH_STEP', authId: id, step: 'ACTIVATE' }, { now: at() }).code, 'REVOKED');
});

test('a second overlapping authorization for the same aircraft is a conflict', () => {
  let { s } = approved();
  const r = go(s, { type: 'AUTH_CREATE', plan: plan() });
  s = go(r.state, { type: 'AUTH_STEP', authId: r.data.authId, step: 'SCREEN' }).state;
  assert.ok(blocking(byId(s.authorizations, r.data.authId).screening.checks).some((c) => c.id === 'conflict'));
});

test('a reviewer without planning rights cannot create or approve', () => {
  let s = go(createInitialState(fixture, T0), { type: 'SET_IDENTITY', userId: 'usr_public' }).state;
  assert.equal(dispatch(s, { type: 'AUTH_CREATE', plan: plan() }, { now: at() }).code, 'FORBIDDEN');
});

test('in-flight envelope: altitude, boundary, time and roost buffer', () => {
  const { rec } = approved();
  const now = at();
  assert.deepEqual(envelopeAlerts(rec, { lonlat: rec.plan.launch, altM: 40 }, now), []);
  assert.deepEqual(envelopeAlerts(rec, { lonlat: rec.plan.launch, altM: 75 }, now).map((a) => a.code), ['ALTITUDE']);
  assert.ok(envelopeAlerts(rec, { lonlat: [53.48, 24.12], altM: 40 }, now).some((a) => a.code === 'BOUNDARY'));
  assert.ok(envelopeAlerts(rec, { lonlat: rec.plan.launch, altM: 40 }, new Date(Date.parse(endOf(rec.plan)) + 60000).toISOString()).some((a) => a.code === 'TIME'));
  assert.ok(boundaryOf(rec.plan).length >= 6);
});
