// Flight governance and the UTM adapter. Run with: node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scenarioPermission, draftMission, validateMission, launchCheck, envelopeCheck, fingerprint, gst } from '../src/domain/flightauth.js';
import { MockUtmProvider, ExternalUtmProvider, UtmUnavailable } from '../src/domain/utm.js';

const NOW = '2026-12-19T06:00:00.000Z'; // 10:00 GST
const HOME = [53.4638, 24.1119];
const perm = scenarioPermission('UAV-01', HOME);
const plan = (over = {}) => ({ ...draftMission({ uav: 'UAV-01', zoneId: 'z', home: HOME, now: NOW, route: [[0, 70], [0, 190], [0, 300]] }), ...over });
const codes = (issues) => issues.map((i) => i.code);
const utm = () => new MockUtmProvider({ clock: () => NOW, permissions: { 'UAV-01': perm } });

test('a plan inside the scenario limits passes', () => {
  assert.deepEqual(validateMission(plan(), perm, { now: NOW }), []);
});

test('negative: no permission on record', () => {
  assert.deepEqual(codes(validateMission(plan(), null, { now: NOW })), ['NO_PERMISSION']);
});

test('negative: altitude above the authorised ceiling', () => {
  const issues = validateMission(plan({ maxAltM: 120 }), perm, { now: NOW });
  assert.deepEqual(codes(issues), ['ALTITUDE']);
  assert.match(issues[0].msg, /above the authorised ceiling of 90 m AGL/);
});

test('negative: time window ended, too long, or starting in the past', () => {
  const ended = plan({ startUtc: '2026-12-19T04:00:00.000Z', endUtc: '2026-12-19T05:00:00.000Z' });
  assert.ok(codes(validateMission(ended, perm, { now: NOW })).includes('TIME'));
  const long = plan({ endUtc: '2026-12-19T09:00:00.000Z' });
  assert.match(validateMission(long, perm, { now: NOW }).find((i) => i.code === 'TIME').msg, /at most 120 min/);
});

test('negative: route outside the authorised area', () => {
  const issues = validateMission(plan({ route: [[0, 100], [400, 500]] }), perm, { now: NOW });
  assert.deepEqual(codes(issues), ['BOUNDARY']);
});

test('negative: same aircraft booked in an overlapping window', () => {
  const other = { id: 'x', ref: 'SIM-FR-0009', uav: 'UAV-01', status: 'APPROVED', startUtc: NOW, endUtc: '2026-12-19T06:30:00.000Z' };
  assert.deepEqual(codes(validateMission(plan(), perm, { now: NOW, others: [other] })), ['CONFLICT']);
});

test('fails closed when airspace information is missing or stale', () => {
  assert.ok(codes(validateMission(plan(), perm, { now: NOW, airspace: { ok: false } })).includes('AIRSPACE'));
  const stale = { ok: true, fetchedAt: '2026-12-19T05:00:00.000Z', restrictions: [] };
  assert.ok(codes(validateMission(plan(), perm, { now: NOW, airspace: stale })).includes('STALE'));
});

test('mock UTM rejects an invalid plan and approves the corrected one', () => {
  const p = utm();
  const bad = p.submit(plan({ maxAltM: 120 }));
  assert.equal(bad.status, 'REJECTED');
  assert.equal(bad.simulated, true);
  const good = p.submit(plan());
  assert.equal(good.status, 'APPROVED');
  assert.equal(launchCheck(plan(), good, { now: NOW }).go, true);
});

test('editing a cleared plan needs revalidation', () => {
  const c = utm().submit(plan());
  const edited = plan({ maxAltM: 70 });
  assert.notEqual(fingerprint(edited), c.fingerprint);
  assert.equal(launchCheck(edited, c, { now: NOW }).go, false);
});

test('no launch without clearance, or when suspended, revoked or expired', () => {
  assert.equal(launchCheck(plan(), null, { now: NOW }).go, false);
  const p = utm();
  const c = p.submit(plan());
  p.suspend(c.ref);
  assert.equal(launchCheck(plan(), c, { now: NOW }).go, false);
  p.resume(c.ref);
  assert.equal(launchCheck(plan(), c, { now: NOW }).go, true);
  p.revoke(c.ref);
  assert.equal(launchCheck(plan(), c, { now: NOW }).go, false);
  const late = new Date(Date.parse(plan().endUtc) + 60000).toISOString();
  assert.equal(launchCheck(plan(), utm().submit(plan()), { now: late }).go, false);
});

test('amended plan supersedes the old request', () => {
  const p = utm();
  const c = p.submit(plan());
  const a = p.amend(c.ref, plan({ maxAltM: 80 }));
  assert.equal(a.status, 'AMENDED');
  assert.equal(p.status(c.ref).status, 'SUPERSEDED');
});

test('in flight: altitude, boundary and time breaches are reported', () => {
  const m = plan();
  assert.deepEqual(envelopeCheck(m, perm, { e: 0, n: 100, alt: 60 }, { now: NOW }), []);
  assert.deepEqual(codes(envelopeCheck(m, perm, { e: 0, n: 100, alt: 75 }, { now: NOW })), ['ALTITUDE']);
  assert.deepEqual(codes(envelopeCheck(m, perm, { e: 500, n: 500, alt: 50 }, { now: NOW })), ['BOUNDARY']);
  const late = new Date(Date.parse(m.endUtc) + 1000).toISOString();
  assert.deepEqual(codes(envelopeCheck(m, perm, { e: 0, n: 100, alt: 50 }, { now: late })), ['TIME']);
});

test('external provider fails closed', () => {
  const x = new ExternalUtmProvider();
  assert.equal(x.airspace().ok, false);
  assert.throws(() => x.submit(plan()), UtmUnavailable);
  assert.ok(codes(validateMission(plan(), perm, { now: NOW, airspace: x.airspace() })).includes('AIRSPACE'));
});

test('times show in Gulf Standard Time', () => {
  assert.equal(gst(NOW), '10:00 GST');
});

test('no relaunch after completion or termination', () => {
  const p = utm();
  const c = p.submit(plan());
  p.complete(c.ref, {});
  assert.equal(launchCheck(plan(), c, { now: NOW }).go, false);
  const d = p.submit(plan());
  p.terminate(d.ref);
  assert.equal(launchCheck(plan(), d, { now: NOW }).go, false);
});
