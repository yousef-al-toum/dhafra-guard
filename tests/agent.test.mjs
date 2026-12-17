import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from '../data/fixtures/al-mirfa.js';
import { createInitialState, dispatch, byId } from '../src/domain/store.js';
import { survey, decide, DEFAULT_POLICY } from '../src/domain/agent.js';

const NOW = Date.parse(fixture.meta.anchorTime);
const as = (s, userId) => { s.session.userId = userId; return s; };
const user = (s) => byId(s.users, s.session.userId);

test('Agent: proposes the best free crew for a prioritised case, with evidence and a no-action baseline', () => {
  const s = as(createInitialState(fixture), 'usr_controller');
  const p = survey(s, NOW).proposals.find((x) => x.type === 'assign_crew');
  assert.ok(p, 'a dispatch proposal exists');
  assert.equal(p.action.type, 'ASSIGN_CREW');
  assert.ok(p.evidence.length >= 2 && p.baseline.startsWith('No action'));
  assert.ok(p.options.every((o) => o.action.caseId === p.action.caseId));
});

test('Agent: dispatch waits for a person by default; a reviewer may not send crews at all', () => {
  const s = as(createInitialState(fixture), 'usr_controller');
  const p = survey(s, NOW).proposals.find((x) => x.type === 'assign_crew');
  assert.equal(decide(s, user(s), p, DEFAULT_POLICY).mode, 'ask');
  as(s, 'usr_reviewer');
  assert.equal(decide(s, user(s), p, { ...DEFAULT_POLICY, assign_crew: 'auto' }).mode, 'blocked');
});

test('Agent: guardrails beat the dial (high priority dispatch always asks)', () => {
  const s = as(createInitialState(fixture), 'usr_controller');
  const p = { ...survey(s, NOW).proposals.find((x) => x.type === 'assign_crew'), band: 'HIGH' };
  assert.equal(decide(s, user(s), p, { ...DEFAULT_POLICY, assign_crew: 'auto' }).mode, 'ask');
});

test('Agent: a step it runs goes through the rules engine and is marked in the audit log', () => {
  const s = as(createInitialState(fixture), 'usr_controller');
  const p = survey(s, NOW).proposals.find((x) => x.type === 'assign_crew');
  const r = dispatch(s, { ...p.action, via: 'agent' });
  assert.ok(r.ok);
  const ev = r.state.activity.at(-1);
  assert.match(ev.summary, /Run by the operations agent\./);
  assert.equal(ev.data.via, 'agent');
  assert.ok(!survey(r.state, NOW).proposals.some((x) => x.id === p.id), 'the proposal is gone once done');
});

test('Agent: finds from an uncalibrated detector are a job for people, never a proposal', () => {
  const s = createInitialState(fixture);
  const sv = survey(s, NOW);
  assert.ok(sv.notes.some((n) => n.id === 'vision:review'));
  assert.ok(!sv.proposals.some((p) => p.action.type === 'REVIEW_DETECTION'));
});

test('Agent: plans survey flights only with healthy ready drones, never over protected areas', () => {
  const s = as(createInitialState(fixture), 'usr_controller');
  const later = NOW + 3 * 24 * 3600 * 1000;
  const ps = survey(s, later).proposals.filter((p) => p.type === 'plan_survey');
  assert.ok(ps.length >= 1 && ps.length <= 2);
  for (const p of ps) {
    assert.match(p.action.target, /^zone:/);
    const a = s.fleet.aircraft.find((x) => x.id === p.action.uav);
    assert.equal(a.status, 'READY');
    const r = dispatch(s, { ...p.action, via: 'agent' });
    assert.ok(r.ok, r.error);
  }
});
