// Dhafra Intelligence: request reading, aircraft choice, provenance, readiness, policy and insights.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from '../data/fixtures/al-mirfa.js';
import { createInitialState, dispatch, byId } from '../src/domain/store.js';
import { interpret, draftMission, rankAircraft, capabilityFit, policy, insights, brief, duplicatePairs, escalationDraft, closureDraft } from '../src/domain/intel.js';

const NOW = '2026-12-19T04:00:00.000Z'; // 08:00 GST, 19 Dec
let tick = 0;
const at = () => new Date(Date.parse(NOW) + 1000 * tick++).toISOString();
const go = (s, a) => { const r = dispatch(s, a, { now: at() }); if (!r.ok) throw new Error(`${a.type}: ${r.error}`); return r; };
const fresh = (who = 'usr_controller') => go(createInitialState(fixture, NOW), { type: 'SET_IDENTITY', userId: who }).state;
const f = (d, key) => d.fields.find((x) => x.key === key);

test('reads a plain request into task, place, day and time, saying which words matched', () => {
  const r = interpret('Prepare a coastal litter survey at Al Mirfa tomorrow morning.', null, NOW);
  assert.equal(r.task.value, 'litter');
  assert.equal(r.place.value.id, 'zn_mirfa_public_beach');
  assert.equal(r.place.broad, true);
  assert.deepEqual(r.day.value, { y: 2026, m: 11, d: 20 });
  assert.equal(r.time.value, '07:30');
  assert.equal(interpret('thermal count of turtles at Marawah on friday at 6:30 am', null, NOW).time.value, '06:30');
  assert.equal(interpret('hello', null, NOW).understood, false);
});

test('litter request becomes a populated draft with a source and status on every field', () => {
  const s = fresh();
  const d = draftMission(s, 'Prepare a coastal litter survey at Al Mirfa tomorrow morning.', { now: NOW });
  for (const x of d.fields) { assert.ok(x.source, `${x.key} has a source`); assert.ok(['request', 'record', 'simulated', 'confirm', 'missing'].includes(x.status)); }
  assert.equal(f(d, 'place').status, 'confirm'); // "Al Mirfa" is broad
  assert.equal(f(d, 'date').value, '20 Dec 2026');
  assert.equal(f(d, 'start').value, '07:30 GST');
  assert.equal(f(d, 'weather').status, 'simulated');
  assert.match(f(d, 'aircraft').value, /Mini 3/); // routine patrol goes to a Mini 3, not the specialists
  assert.equal(d.plan.startUtc, '2026-12-20T03:30:00.000Z');
  assert.equal(d.readiness.internal, 'ready');
  assert.equal(d.external.status, 'not_requested');
  assert.ok(d.documents.some((x) => x.label === 'Aerial imaging approval' && x.status === 'missing'));
});

test('thermal and wildlife requests pick the Mavic 3T; mapping picks the Mavic 3E', () => {
  const s = fresh();
  assert.equal(draftMission(s, 'thermal wildlife count at the east flats tomorrow at dawn', { now: NOW }).pick, 'UAV-06');
  assert.equal(rankAircraft(s, 'thermal', { now: NOW })[0].id, 'UAV-06');
  assert.equal(rankAircraft(s, 'mapping', { now: NOW })[0].id, 'UAV-01');
  assert.equal(capabilityFit('mini3', 'thermal').fit, 'no');
});

test('with the only thermal aircraft grounded, nothing is invented: the aircraft is missing', () => {
  let s = fresh();
  s = go(s, { type: 'FLEET_MAINTENANCE', uav: 'UAV-06', kind: 'ground', note: 'Gimbal fault' }).state;
  const d = draftMission(s, 'thermal survey at the corniche tomorrow morning', { now: NOW });
  assert.equal(f(d, 'aircraft').status, 'missing');
  assert.equal(d.plan, null);
  assert.equal(d.readiness.internal, 'blocked');
});

test('blockers: missing registration, expired licence, altitude, sensor mismatch, long window', () => {
  const s = fresh();
  const reg = draftMission(s, 'litter survey at the public beach tomorrow morning', { now: NOW, overrides: { uav: 'UAV-07' } });
  assert.ok(reg.checks.some((c) => c.id === 'registration' && c.status === 'fail'));
  const lic = draftMission(s, 'litter survey at the public beach tomorrow morning', { now: NOW, overrides: { pilotId: 'plt_04' } });
  assert.match(lic.checks.find((c) => c.id === 'pilot').detail, /expired/);
  const alt = draftMission(s, 'litter survey at the public beach tomorrow morning at 120 m', { now: NOW });
  assert.ok(alt.checks.some((c) => c.id === 'altitude' && c.status === 'fail'));
  const sensor = draftMission(s, 'thermal survey at the public beach tomorrow morning', { now: NOW, overrides: { uav: 'UAV-03' } });
  assert.ok(sensor.checks.some((c) => c.id === 'sensor' && c.status === 'fail'));
  const long = draftMission(s, 'litter survey at the public beach tomorrow morning for 3 hours', { now: NOW });
  assert.ok(long.checks.some((c) => c.id === 'window' && c.status === 'fail'));
  assert.equal(long.readiness.internal, 'blocked');
});

test('policy: drafting runs, record changes need a person, external actions never run', () => {
  assert.deepEqual([policy('mission.draft').allowed, policy('mission.draft').confirm], [true, false]);
  assert.deepEqual([policy('response.assign').allowed, policy('response.assign').confirm], [true, true]);
  for (const x of ['gov.submit', 'auth.grant', 'flight.activate']) assert.equal(policy(x).allowed, false);
});

test('insights: grounded aircraft gets a same-capability replacement; dismiss and snooze persist', () => {
  let s = fresh();
  const rep = insights(s, { now: NOW }).find((x) => x.key === 'fleet:replace:UAV-08');
  assert.ok(rep);
  assert.match(rep.title, /UAV-0\d can cover/);
  assert.ok(!/UAV-07/.test(rep.title)); // UAV-07 has no registration, so it is not offered
  s = go(s, { type: 'INTEL_HIDE', key: 'fleet:replace:UAV-08' }).state;
  assert.ok(!insights(s, { now: NOW }).some((x) => x.key === 'fleet:replace:UAV-08'));
  s = go(s, { type: 'INTEL_HIDE', key: 'fleet:replace:UAV-08', show: true }).state;
  s = go(s, { type: 'INTEL_HIDE', key: 'fleet:replace:UAV-08', until: '2026-12-19T05:00:00.000Z' }).state;
  assert.ok(!insights(s, { now: NOW }).some((x) => x.key === 'fleet:replace:UAV-08'));
  assert.ok(insights(s, { now: '2026-12-19T06:00:00.000Z' }).some((x) => x.key === 'fleet:replace:UAV-08'));
  assert.equal(s.activity.at(-1).type, 'INTEL_HIDE');
});

test('duplicates, escalation and closure drafts come from records', () => {
  const s = fresh();
  const pairs = duplicatePairs(s);
  for (const p of pairs) assert.ok(p.metres <= 150 && p.hours <= 48);
  const k = s.cases[0];
  const e = escalationDraft(s, k.id, NOW);
  assert.match(e.body, new RegExp(k.ref));
  const c = closureDraft(s, k.id);
  assert.equal(c.ref, k.ref);
  assert.ok(Array.isArray(c.missing));
  assert.ok(brief(s, { now: NOW }).lines.some((l) => /aircraft ready/.test(l.text)));
});

test('task records are audited; a public reporter cannot use the assistant', () => {
  let s = fresh();
  const r = go(s, { type: 'INTEL_TASK', task: { title: 'Draft a mission', status: 'waiting', kind: 'mission', steps: [{ label: 'Reading the request' }] } });
  s = r.state;
  const id = r.data.taskId;
  s = go(s, { type: 'INTEL_TASK', task: { id, title: 'Draft a mission', status: 'done' } }).state;
  assert.equal(s.intel.tasks.find((t) => t.id === id).status, 'done');
  assert.equal(s.activity.filter((e) => e.type === 'INTEL_TASK').length, 1); // only the settled outcome is audited
  const pub = fresh('usr_public');
  assert.equal(dispatch(pub, { type: 'INTEL_TASK', task: { title: 'x', status: 'done' } }, { now: NOW }).ok, false);
});
