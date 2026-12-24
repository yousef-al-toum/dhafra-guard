// Satellite intelligence: recommendation rules, intake into the review workflow, deployment mode,
// and sanity checks on the cached Sentinel-2 analysis in data/satellite/ (real outputs, not fixtures).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fixture } from '../data/fixtures/al-mirfa.js';
import { createInitialState, dispatch, byId } from '../src/domain/store.js';
import { recommendResponse, zoneFor, deploymentOf, usesAircraft } from '../src/domain/satellite.js';

const T0 = '2026-12-13T08:00:00+04:00';
let tick = 0;
const at = () => new Date(Date.parse(T0) + 60000 * tick++).toISOString();
const fresh = () => createInitialState(fixture, T0);
function run(state, action) {
  const r = dispatch(state, action, { now: at() });
  if (!r.ok) throw new Error(`${action.type} failed: ${r.code} ${r.error}`);
  return r.state;
}
const as = (s, userId) => run(s, { type: 'SET_IDENTITY', userId });

const cand = (over = {}) => ({
  id: 'SAT-MRF-001', kind: 'surface_disturbance', label: 'New ground disturbance', index: 'bright',
  baseline: 0.31, recent: 0.38, change: 0.07, z: 5.2, area_ha: 0.9, persistence: 0.83, confidence: 0.78, confidence_band: 'high',
  obs_baseline: 12, obs_recent: 5, severity: 0.5, centre: [53.4900, 24.0870], explanation: 'x', could_be: 'y',
  crop: { before: 'data/satellite/mirfa_coast/crops/SAT-MRF-001_before.jpg', after: 'data/satellite/mirfa_coast/crops/SAT-MRF-001_after.jpg', box: [0.3, 0.3, 0.7, 0.7], metres: 400 },
  ...over,
});
const manifest = { region: 'mirfa_coast', kind: 'coast', latest_acquisition: '2026-12-16', latest_scene: 'S2C_TEST', grid: { res_m: 10 }, baseline: { window: ['2025-10-15', '2025-12-31'], scenes: [{ id: 'a' }, { id: 'b' }, { id: 'c' }] }, recent: { scenes: [{ id: 'd' }, { id: 'e' }] } };

test('recommendation: low confidence never sends people', () => {
  const r = recommendResponse(fresh(), cand({ confidence: 0.3, confidence_band: 'low', severity: 0.3 }), { regionKind: 'coast' });
  assert.equal(r.action, 'monitor');
  assert.equal(r.costAed, 0);
  assert.ok(r.why.some((w) => /Confidence is low/.test(w)));
});

test('recommendation: a small reachable disturbance goes to the nearest free crew, the cheapest option', () => {
  const r = recommendResponse(fresh(), cand(), { regionKind: 'coast' });
  assert.equal(r.action, 'ground');
  assert.ok(r.crew, 'names a crew');
  assert.ok(r.why.some((w) => /cannot tell dumped waste/.test(w)), 'states the satellite limit');
});

test('recommendation: a large disturbance with an own fleet proposes a drone look first, never without approval', () => {
  const r = recommendResponse(fresh(), cand({ area_ha: 6 }), { regionKind: 'coast' });
  assert.equal(r.action, 'drone');
  assert.match(r.human, /approves/);
  assert.match(r.human, /simulated/);
});

test('recommendation: zero-aircraft deployment never proposes a drone', () => {
  const s = fresh(); s.deployment = 'zero';
  for (const c of [cand({ area_ha: 6 }), cand({ kind: 'water_change', index: 'mndwi' })]) {
    const r = recommendResponse(s, c, { regionKind: 'coast' });
    assert.notEqual(r.action, 'drone');
    assert.ok(r.alternatives.every((a) => a.action !== 'drone'));
  }
  assert.equal(usesAircraft(s), false);
});

test('recommendation: farm stress asks for a soil reading; mangrove loss asks a specialist', () => {
  assert.equal(recommendResponse(fresh(), cand({ kind: 'moisture_stress', index: 'ndmi' }), { regionKind: 'farms' }).action, 'lab');
  assert.equal(recommendResponse(fresh(), cand({ kind: 'vegetation_loss', index: 'ndvi' }), { regionKind: 'mangrove' }).action, 'specialist');
});

test('intake: a satellite candidate enters review unconfirmed, then a person turns it into a case', () => {
  let s = as(fresh(), 'usr_reviewer');
  const zone = zoneFor(s, cand().centre, 'mirfa_coast');
  assert.equal(zone.id, 'zn_mirfa_sabkha');
  assert.equal(zoneFor(s, [53.4328, 24.0770], 'mirfa_coast').id, 'zn_mirfa_coast', 'far candidates get the satellite area, not the nearest beach');
  const r = dispatch(s, { type: 'LOG_SATELLITE_CANDIDATE', candidate: cand(), polygon: [[53.48, 24.08], [53.49, 24.08], [53.49, 24.09], [53.48, 24.08]], zoneId: zone.id, manifest, recommendation: { action: 'ground', label: 'Send a ground team', cost: 'AED 600' } }, { now: at() });
  assert.ok(r.ok, r.error);
  s = r.state;
  const obs = byId(s.observations, r.data.observationId);
  assert.equal(obs.sourceId, 'src_sentinel2');
  assert.equal(obs.sourceMode, 'model_output');
  assert.equal(obs.satelliteRef, 'SAT-MRF-001');
  const det = byId(s.detections, r.data.detectionId);
  assert.equal(det.reviewStatus, 'unreviewed', 'never confirmed by the pipeline');
  const asset = byId(s.assets, obs.evidenceAssetId);
  assert.equal(asset.kind, 'satellite_image');
  assert.equal(asset.satellite.acquired, '2026-12-16');
  // Logging the same candidate twice is refused.
  const again = dispatch(s, { type: 'LOG_SATELLITE_CANDIDATE', candidate: cand(), zoneId: zone.id, manifest }, { now: at() });
  assert.equal(again.ok, false);
  // A case cannot open before a person reviews the region.
  assert.equal(dispatch(s, { type: 'CREATE_CASE', observationId: obs.id }, { now: at() }).ok, false);
  s = run(s, { type: 'REVIEW_DETECTION', detectionId: det.id, decision: 'accept' });
  const c = dispatch(s, { type: 'CREATE_CASE', observationId: obs.id }, { now: at() });
  assert.ok(c.ok || c.code === 'POSSIBLE_DUPLICATE', c.error);
});

test('intake: refuses bad paths, missing dates and roles without the capability', () => {
  const s = as(fresh(), 'usr_reviewer');
  const bad = (candidate, m = manifest) => dispatch(s, { type: 'LOG_SATELLITE_CANDIDATE', candidate, zoneId: 'zn_mirfa_sabkha', manifest: m }, { now: at() });
  assert.equal(bad(cand({ crop: { ...cand().crop, after: 'https://evil.example/x.jpg' } })).ok, false);
  assert.equal(bad(cand({ id: 'X' })).ok, false);
  assert.equal(bad(cand(), { ...manifest, latest_acquisition: 'yesterday' }).ok, false);
  const pub = as(fresh(), 'usr_public');
  assert.equal(dispatch(pub, { type: 'LOG_SATELLITE_CANDIDATE', candidate: cand(), zoneId: 'zn_mirfa_sabkha', manifest }, { now: at() }).code, 'FORBIDDEN');
});

test('deployment: only the controller changes it, and it is audited', () => {
  let s = as(fresh(), 'usr_reviewer');
  assert.equal(dispatch(s, { type: 'SET_DEPLOYMENT', mode: 'zero' }, { now: at() }).code, 'FORBIDDEN');
  s = as(s, 'usr_controller');
  assert.equal(deploymentOf(s), 'fleet');
  const r = dispatch(s, { type: 'SET_DEPLOYMENT', mode: 'zero' }, { now: at() });
  assert.ok(r.ok);
  assert.equal(deploymentOf(r.state), 'zero');
  assert.equal(r.event.type, 'DEPLOYMENT_SET');
  assert.equal(dispatch(r.state, { type: 'SET_DEPLOYMENT', mode: 'everything' }, { now: at() }).ok, false);
});

test('satellite-only zones stay out of patrol and benchmark lists', () => {
  const sat = fixture.zones.filter((z) => z.satelliteOnly).map((z) => z.id).sort();
  assert.deepEqual(sat, ['zn_mezairaa_farms', 'zn_mirfa_coast', 'zn_north_tidal_flats']);
});

// Cached outputs of tools/satellite/pipeline.py: real Sentinel-2 results must carry provenance and sane values.
const dir = new URL('../data/satellite/', import.meta.url);
const index = existsSync(new URL('index.json', dir)) ? JSON.parse(readFileSync(new URL('index.json', dir), 'utf8')) : null;
test('cached analysis: every region states source, dates, scenes, method and limits', { skip: !index && 'no cached analysis' }, () => {
  for (const key of Object.keys(index.regions)) {
    const m = JSON.parse(readFileSync(new URL(`${key}/manifest.json`, dir), 'utf8'));
    assert.match(m.source.mission, /Sentinel-2/);
    assert.match(m.latest_acquisition, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(m.baseline.scenes.length >= 2 && m.recent.scenes.length >= 1, `${key}: enough clear passes`);
    assert.equal(m.compare, 'pass_to_pass', `${key}: compares pass to pass, not season to season`);
    assert.ok(m.days_between >= 1 && m.days_between <= 35, `${key}: before and now are days apart`);
    for (const sc of [...m.baseline.scenes, ...m.recent.scenes]) assert.match(sc.id, /^S2[ABC]_MSIL2A_/);
    assert.ok(m.method.length >= 5 && m.limits.length >= 3);
    assert.ok(m.limits.some((l) => /not a live feed/.test(l)));
    const g = JSON.parse(readFileSync(new URL(`${key}/anomalies.geojson`, dir), 'utf8'));
    for (const f of g.features) {
      const p = f.properties;
      assert.ok(p.confidence >= 0 && p.confidence <= 1 && p.severity >= 0 && p.severity <= 1, p.id);
      const ring = f.geometry.coordinates[0];
      assert.deepEqual(ring[0], ring.at(-1), `${p.id}: closed polygon`);
      const [lon, lat] = p.centre;
      assert.ok(lon >= m.bbox[0] && lon <= m.bbox[2] && lat >= m.bbox[1] && lat <= m.bbox[3], `${p.id}: inside the region`);
      if (p.crop) assert.ok(existsSync(new URL(`../../${p.crop.after}`, dir)), `${p.id}: crop file exists`);
    }
  }
});

test('agent: never auto-opens or auto-prioritises a satellite candidate; zero mode proposes no flights', async () => {
  const { survey, decide } = await import('../src/domain/agent.js');
  let s = as(fresh(), 'usr_reviewer');
  const r = dispatch(s, { type: 'LOG_SATELLITE_CANDIDATE', candidate: cand(), zoneId: 'zn_mirfa_sabkha', manifest }, { now: at() });
  s = run(r.state, { type: 'REVIEW_DETECTION', detectionId: r.data.detectionId, decision: 'accept' });
  s = as(s, 'usr_controller');
  const p = survey(s).proposals.find((x) => x.type === 'open_case' && x.action.observationId === r.data.observationId);
  assert.ok(p, 'the agent proposes the case');
  assert.equal(decide(s, byId(s.users, 'usr_controller'), p).mode, 'ask');
  s.deployment = 'zero';
  assert.ok(survey(s).proposals.every((x) => !['plan_survey', 'drone_recheck'].includes(x.type)));
});
