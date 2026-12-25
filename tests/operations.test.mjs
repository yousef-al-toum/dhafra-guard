// Incident fusion and the allocation layer: each stated rule has a test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from '../data/fixtures/al-mirfa.js';
import { createInitialState } from '../src/domain/store.js';
import { fuse, relate } from '../src/domain/incidents.js';
import { plan, naive, middayBreak, optionsFor } from '../src/domain/allocate.js';

const NOW = '2026-12-23T10:00:00Z';
const fresh = () => createInitialState(fixture, NOW);
let n = 0;
/** Adds an observation (and its evidence asset) straight into a test state. */
function addObs(s, { at, unc = 30, type = 'shoreline_litter', category = 'litter', source = 'src_field_report', sha = null, satellite = null, time = NOW, zoneId = 'zn_mirfa_public_beach' }) {
  const id = `obs_t${++n}`, aid = `ast_t${n}`;
  s.assets.push({ id: aid, kind: satellite ? 'satellite_image' : 'upload', dataUrl: 'data:image/png;base64,AA', photo: sha ? { sha256: sha } : undefined, satellite });
  s.observations.push({ id, title: `Test ${id}`, observationType: type, category, sourceId: source, sourceMode: 'field_report', eventTime: time, ingestedAt: time, zoneId,
    location: { coordinates: at, precision: 'gps', uncertaintyM: unc }, evidenceAssetId: aid, status: 'NEW' });
  return byIdObs(s, id);
}
const byIdObs = (s, id) => s.observations.find((o) => o.id === id);
const offset = ([lon, lat], eastM, northM) => [lon + eastM / (111320 * Math.cos((lat * Math.PI) / 180)), lat + northM / 110540];
const P = [53.4700, 24.1060];

test('fusion: two reports 40 m apart join; the same kind 2 km away stays separate', () => {
  const s = fresh();
  const a = addObs(s, { at: P }), b = addObs(s, { at: offset(P, 40, 0) }), c = addObs(s, { at: offset(P, 2000, 0) });
  assert.equal(relate(s, a, b).join, true);
  assert.equal(relate(s, a, c).join, false);
});

test('fusion: a phone photo joins a satellite area only if it lies inside it, not merely nearby', () => {
  const s = fresh();
  const ring = [offset(P, -50, -50), offset(P, 50, -50), offset(P, 50, 50), offset(P, -50, 50), offset(P, -50, -50)];
  const sat = addObs(s, { at: P, unc: 70, type: 'satellite_anomaly', source: 'src_sentinel2', satellite: { polygon: ring, props: { kind: 'surface_disturbance', area_ha: 1, confidence: 0.7 } } });
  const insideObs = addObs(s, { at: offset(P, 20, 10) });
  const nearObs = addObs(s, { at: offset(P, 250, 0) });
  assert.equal(relate(s, sat, insideObs).join, true);
  assert.equal(relate(s, sat, nearObs).join, false, 'nearby is not enough for a coarse satellite area');
});

test('fusion: the same photo uploaded twice is one piece of evidence', () => {
  const s = fresh();
  addObs(s, { at: P, sha: 'abc' }); addObs(s, { at: offset(P, 10, 0), sha: 'abc' }); addObs(s, { at: offset(P, 15, 0), sha: 'def' });
  const inc = fuse(s, { now: NOW }).find((i) => i.observationIds.length === 3);
  assert.ok(inc, 'all three are one incident');
  assert.equal(inc.evidence.independent, 2);
  assert.equal(inc.evidence.repeats, 1);
});

test('fusion: a zone-level location cannot pin two reports together; different kinds stay apart', () => {
  const s = fresh();
  const a = addObs(s, { at: P, unc: 400 }), b = addObs(s, { at: offset(P, 30, 0) });
  assert.equal(relate(s, a, b).join, false);
  const oil = addObs(s, { at: offset(P, 5, 0), type: 'surface_sheen', category: 'oil_sheen' });
  assert.equal(relate(s, b, oil).join, false);
});

test('fusion: old reports do not merge with new ones; a closed case nearby is flagged as a recurrence', () => {
  const s = fresh();
  const a = addObs(s, { at: P, time: '2026-12-01T10:00:00Z' }), b = addObs(s, { at: offset(P, 10, 0) });
  assert.equal(relate(s, a, b).join, false, '22 days apart');
  s.cases.push({ id: 'cas_old', ref: 'DG-0900', observationIds: [a.id], status: 'CLOSED', closedAt: '2026-12-02T10:00:00Z' });
  a.status = 'IN_CASE';
  const inc = fuse(s, { now: NOW }).find((i) => i.observationIds.includes(b.id));
  assert.equal(inc.recurrenceOf?.ref, 'DG-0900');
});

test('scores: confidence and severity are separate; an unconfirmed oil sighting is severe and needs verification', () => {
  const s = fresh();
  const o = addObs(s, { at: [53.47, 24.115], type: 'surface_sheen', category: 'oil_sheen', zoneId: 'zn_mirfa_nearshore' });
  const inc = fuse(s, { now: NOW }).find((i) => i.observationIds.includes(o.id));
  assert.ok(inc.scores.severity >= 0.8);
  assert.ok(inc.scores.confidence < 0.6);
  assert.equal(inc.verify.needed, true);
  assert.equal(inc.scores.provisional, true);
});

test('plan: exact, deterministic, never uses an infeasible option, and beats the naive baseline on the scenario', () => {
  const s = fresh();
  const incs = fuse(s, { now: NOW });
  const p1 = plan(s, incs, { now: NOW }), p2 = plan(s, incs, { now: NOW });
  assert.equal(p1.exact, true);
  assert.deepEqual(p1.assignments.map((a) => a.option?.label), p2.assignments.map((a) => a.option?.label));
  for (const a of p1.assignments) assert.ok(!a.option || a.option.feasible);
  const nv = naive(s, incs, { now: NOW });
  assert.ok(p1.totals.sorties < nv.sorties && p1.totals.costAed < nv.costAed);
  // The scenario figures quoted in docs/OPERATIONS_RESEARCH.md section 7.
  assert.equal(s.observations.filter((o) => o.status !== 'REJECTED').length, 9);
  assert.equal(incs.length, 7);
  assert.equal(incs.filter((i) => i.observationIds.length > 1).length, 2);
  assert.equal(p1.totals.sorties, 1);
  assert.equal(p1.totals.crewTrips, 1);
  assert.equal(p1.totals.costAed, 1207);
  assert.equal(nv.sorties, 5);
  assert.equal(nv.crewTrips, 5);
  assert.equal(nv.costAed, 5947);
});

test('plan: zero-aircraft mode, high wind and heat above 40 °C remove flights, with reasons', () => {
  const s = fresh();
  const incs = fuse(s, { now: NOW });
  s.deployment = 'zero';
  assert.equal(plan(s, incs, { now: NOW }).totals.sorties, 0);
  s.deployment = 'fleet';
  const windy = { windKmh: 60, gustKmh: 70, visKm: 10, tempC: 24, sunrise: '06:52', sunset: '17:36' };
  const opts = optionsFor(s, incs[0], { now: NOW, weather: windy }).filter((o) => o.kind === 'aircraft');
  assert.ok(opts.length && opts.every((o) => !o.feasible && o.blockers.some((b) => /Wind/.test(b))));
  const hot = { windKmh: 10, gustKmh: 14, visKm: 10, tempC: 44, sunrise: '06:52', sunset: '17:36' };
  const hotOpts = optionsFor(s, incs[0], { now: NOW, weather: hot }).filter((o) => o.kind === 'aircraft');
  assert.ok(hotOpts.length && hotOpts.every((o) => !o.feasible && o.blockers.some((b) => /operating limit/.test(b))));
});

test('plan: two unverified sites 1 km apart share one sortie instead of two', () => {
  const s = fresh();
  s.observations = []; s.cases = []; s.tasks = []; s.detections = [];
  for (const c of s.crews) c.onShift = false; // no crew: the flight is the only way to look
  const ring = (c) => [offset(c, -60, -60), offset(c, 60, -60), offset(c, 60, 60), offset(c, -60, 60), offset(c, -60, -60)];
  const c1 = [53.4650, 24.1100], c2 = offset(c1, 1000, 0);
  for (const c of [c1, c2]) addObs(s, { at: c, unc: 85, type: 'satellite_anomaly', source: 'src_sentinel2', zoneId: 'zn_mirfa_east_flats', satellite: { polygon: ring(c), props: { kind: 'surface_disturbance', area_ha: 1.4, confidence: 0.6 } } });
  const p = plan(s, fuse(s, { now: NOW }), { now: NOW });
  assert.equal(p.totals.incidents, 2);
  assert.equal(p.totals.sorties, 1, JSON.stringify(p.sorties));
  assert.equal(p.sorties[0].incidents.length, 2);
  assert.equal(p.sorties[0].batteryOk, true, 'each site on its own healthy battery');
  // With one healthy battery left, the same two sites need two aircraft (or one waits).
  const uav = p.sorties[0].uav;
  const a = s.fleet.aircraft.find((x) => x.id === uav);
  for (const id of a.batteries.slice(1)) s.fleet.batteries.find((b) => b.id === id).health = 50;
  const p2 = plan(s, fuse(s, { now: NOW }), { now: NOW });
  assert.ok(p2.sorties.every((x) => x.uav !== uav || x.incidents.length === 1));
});

test('UAE midday outdoor-work break applies only in summer', () => {
  assert.equal(middayBreak('2026-07-10T09:00:00Z'), true); // 13:00 UAE
  assert.equal(middayBreak('2026-12-23T09:00:00Z'), false);
  assert.equal(middayBreak('2026-07-10T06:00:00Z'), false); // 10:00 UAE
});
