// Proposed responsible authority, and the manual handoff to the official drone platform.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from '../data/fixtures/al-mirfa.js';
import { createInitialState, dispatch, byId } from '../src/domain/store.js';
import { responsibleAuthority, ROUTING_NOTE } from '../src/domain/routing.js';
import { newPlan } from '../src/domain/missionauth.js';

const NOW = '2026-12-19T04:00:00.000Z';
let tick = 0;
const at = () => new Date(Date.parse(NOW) + 1000 * tick++).toISOString();
const go = (s, a) => { const r = dispatch(s, a, { now: at() }); if (!r.ok) throw new Error(`${a.type}: ${r.error}`); return r; };
const fresh = () => go(createInitialState(fixture, NOW), { type: 'SET_IDENTITY', userId: 'usr_controller' }).state;

test('litter goes to the municipality with waste services; sheen and tar go to EAD', () => {
  const s = fresh();
  const litter = s.observations.find((o) => o.observationType === 'shoreline_litter' && !/flats|mangrove/i.test(byId(s.zones, o.zoneId).name) && !s.detections.some((d) => d.observationId === o.id && /net|drum|tar|construction/.test(d.label ?? '')));
  const r1 = responsibleAuthority(s, { observationId: litter.id });
  assert.match(r1.lead.name, /Municipality/);
  assert.ok(r1.support.some((x) => /Waste/.test(x.name)));
  assert.equal(r1.note, ROUTING_NOTE);
  const sheen = s.observations.find((o) => o.observationType === 'surface_sheen');
  assert.match(responsibleAuthority(s, { observationId: sheen.id }).lead.name, /EAD/);
  const tar = s.observations.find((o) => s.detections.some((d) => d.observationId === o.id && /tar_ball/.test(d.label ?? '')));
  if (tar) assert.match(responsibleAuthority(s, { observationId: tar.id }).lead.name, /EAD/);
});

test('nets and sensitive habitat bring EAD in alongside the municipality', () => {
  const s = fresh();
  const net = s.observations.find((o) => s.detections.some((d) => d.observationId === o.id && /net/.test(d.label ?? '')));
  const r = responsibleAuthority(s, { observationId: net.id });
  assert.ok(r.lead.id === 'ead' || r.support.some((x) => x.id === 'ead'));
  assert.equal(responsibleAuthority(s, { observationId: 'nope' }), null);
});

test('manual handoff: prepared after screening, reference recorded as entered, status unchanged', () => {
  let s = fresh();
  const plan = newPlan({ now: NOW });
  s = go(s, { type: 'AUTH_CREATE', plan }).state;
  const id = s.authorizations.at(-1).id;
  assert.equal(dispatch(s, { type: 'AUTH_STEP', authId: id, step: 'HANDOFF' }, { now: at() }).ok, false); // not screened yet
  s = go(s, { type: 'AUTH_STEP', authId: id, step: 'SCREEN' }).state;
  assert.equal(byId(s.authorizations, id).status, 'SCREENED');
  assert.equal(dispatch(s, { type: 'AUTH_STEP', authId: id, step: 'RECORD_REF', ref: 'ABC-123' }, { now: at() }).ok, false); // not prepared
  s = go(s, { type: 'AUTH_STEP', authId: id, step: 'HANDOFF' }).state;
  assert.equal(dispatch(s, { type: 'AUTH_STEP', authId: id, step: 'RECORD_REF', ref: '<script>' }, { now: at() }).ok, false);
  s = go(s, { type: 'AUTH_STEP', authId: id, step: 'RECORD_REF', ref: 'UAED-2026-00417' }).state;
  const rec = byId(s.authorizations, id);
  assert.equal(rec.status, 'SCREENED'); // recording a reference never approves anything
  assert.equal(rec.handoff.ref, 'UAED-2026-00417');
  assert.match(s.activity.at(-1).summary, /Not verified/);
  assert.equal(s.activity.at(-1).type, 'AUTH_RECORD_REF');
});

test('a crew raises a blocker; only a supervisor answers; the answer reaches the crew', () => {
  let s = fresh();
  const task = s.tasks.find((t) => t.status !== 'completed');
  const lead = s.users.find((u) => u.crewId === task.crewId && u.role === 'FIELD_CREW_LEAD');
  s = go(s, { type: 'SET_IDENTITY', userId: lead.id }).state;
  assert.equal(dispatch(s, { type: 'TASK_BLOCKED', taskId: task.id, kind: 'nope', note: 'tide is in' }, { now: at() }).ok, false);
  s = go(s, { type: 'TASK_BLOCKED', taskId: task.id, kind: 'access', note: 'Tide is in, track under water.' }).state;
  assert.equal(byId(s.tasks, task.id).blocker.kind, 'access');
  assert.equal(dispatch(s, { type: 'TASK_UNBLOCK', taskId: task.id, note: 'ok' }, { now: at() }).ok, false); // a crew lead cannot answer itself
  s = go(s, { type: 'SET_IDENTITY', userId: 'usr_controller' }).state;
  s = go(s, { type: 'TASK_UNBLOCK', taskId: task.id, note: 'Wait for low tide at 16:30.' }).state;
  const t = byId(s.tasks, task.id);
  assert.equal(t.blocker, null);
  assert.equal(t.lastAnswer.answer, 'Wait for low tide at 16:30.');
  assert.deepEqual(s.activity.slice(-2).map((e) => e.type), ['TASK_BLOCKED', 'TASK_UNBLOCKED']);
});
