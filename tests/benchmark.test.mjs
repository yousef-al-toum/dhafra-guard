import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from '../data/fixtures/al-mirfa.js';
import {
  POLICIES, SURVEY_POLICIES, generateScenario, simulate, dispatchMetrics,
  generateSurveyScenario, simulateSurvey, surveyMetrics, mulberry32, percentile, summarise, compare,
} from '../src/domain/benchmark.js';

const strip = (run) => JSON.parse(JSON.stringify(run, (k, v) => (v instanceof Map ? [...v] : v)));

test('Benchmark: the seeded generator is deterministic and seeds differ', () => {
  assert.deepEqual(generateScenario(7, fixture), generateScenario(7, fixture));
  assert.notDeepEqual(generateScenario(7, fixture).items, generateScenario(8, fixture).items);
  const r1 = mulberry32(42), r2 = mulberry32(42);
  for (let i = 0; i < 5; i++) assert.equal(r1(), r2());
});

test('Benchmark: same seed, same simulation result for every policy', () => {
  for (const p of Object.keys(POLICIES)) {
    assert.deepEqual(dispatchMetrics(simulate(generateScenario(11, fixture, { incidents: 30 }), p)), dispatchMetrics(simulate(generateScenario(11, fixture, { incidents: 30 }), p)), p);
  }
  for (const p of Object.keys(SURVEY_POLICIES)) {
    assert.deepEqual(strip(simulateSurvey(generateSurveyScenario(3, fixture), p)), strip(simulateSurvey(generateSurveyScenario(3, fixture), p)), p);
  }
});

test('Benchmark: scenarios use the real Al Mirfa zones and crews, with due times from the SLA rules', () => {
  const scn = generateScenario(5, fixture, { incidents: 40 });
  const zoneIds = new Set(fixture.zones.map((z) => z.id));
  assert.equal(scn.items.length, 40);
  assert.deepEqual(scn.crews.map((c) => c.id), fixture.crews.map((c) => c.id));
  for (const it of scn.items) {
    assert.ok(zoneIds.has(it.zoneId));
    assert.ok(it.score >= 0 && it.score <= 100);
    assert.ok(it.dueMs > it.arrivalMs);
    assert.ok((it.dueMs - it.arrivalMs) / 3600e3 <= { HIGH: 6, MEDIUM: 24, LOW: 72 }[it.band] + 1e-9);
  }
});

test('Benchmark sanity: no crew over capacity, skills respected, every item handled or counted', () => {
  for (let seed = 1; seed <= 25; seed++) {
    const scn = generateScenario(seed, fixture, { incidents: 35 });
    for (const p of Object.keys(POLICIES)) {
      const run = simulate(scn, p);
      for (const c of run.crews) assert.ok(c.maxActive <= c.capacity, `${p} seed ${seed}: ${c.id} held ${c.maxActive} > ${c.capacity}`);
      for (const it of run.items) {
        if (it.crewId) {
          const crew = fixture.crews.find((c) => c.id === it.crewId);
          assert.ok(crew.skills.includes(it.kind === 'sampling' ? 'water_sampling' : 'shoreline_cleanup'), `${p}: ${it.id} sent to a crew without the skill`);
          assert.ok(it.onSiteMs >= it.arrivalMs && it.doneMs >= it.onSiteMs);
        }
      }
      const m = dispatchMetrics(run);
      const finished = run.items.filter((i) => i.doneMs != null && i.doneMs <= run.horizonMs).length;
      assert.equal(finished + m.unhandled, run.items.length);
      assert.ok(m.missedDue >= m.unhandled, 'an unfinished item always counts as a missed due time');
    }
  }
});

for (const p of Object.keys(POLICIES)) {
  test(`Benchmark policy ${p} runs and reports every metric`, () => {
    const m = dispatchMetrics(simulate(generateScenario(2, fixture, { incidents: 25 }), p));
    for (const k of ['meanResponseH', 'p90ResponseH', 'totalKm', 'utilisation', 'sensitiveExposureH', 'missedDue', 'overtimeH']) assert.ok(Number.isFinite(m[k]), `${p} ${k}`);
    assert.ok(m.totalKm > 0 && m.utilisation > 0 && m.utilisation <= 1);
  });
}

test('Benchmark: DHAFRA serves the higher priority item first when one crew is free; FCFS serves the earlier one', () => {
  const scn = generateScenario(1, fixture, { incidents: 2 });
  const t = scn.t0 + 7 * 3600e3;
  const crew = { ...scn.crews.find((c) => c.id === 'crw_mirfa_b') };
  const base = { kind: 'cleanup', location: crew.base, workMin: 60, sensitive: false, dueMs: t + 72 * 3600e3, band: 'LOW' };
  const small = { scn, seed: 1, t0: scn.t0, horizonMs: scn.horizonMs, crews: [crew], accessWindows: [] };
  // Both items arrive while the only crew is busy, so they queue; then the policy decides the order.
  const busy = { ...base, id: 'a', arrivalMs: t, score: 40, workMin: 120 };
  const early = { ...base, id: 'b', arrivalMs: t + 60e3, score: 30 };
  const urgent = { ...base, id: 'c', arrivalMs: t + 120e3, score: 80, band: 'HIGH' };
  const scnSmall = { ...small, items: [busy, early, urgent] };
  crew.capacity = 1;
  const order = (p) => simulate(scnSmall, p).items.filter((i) => i.id !== 'a').sort((x, y) => x.onSiteMs - y.onSiteMs).map((i) => i.id);
  assert.deepEqual(order('DHAFRA'), ['c', 'b']);
  assert.deepEqual(order('FCFS'), ['b', 'c']);
});

test('Benchmark survey: both policies run; the rule never flies a weak or service-due drone', () => {
  const scn = generateSurveyScenario(4, fixture);
  for (const p of Object.keys(SURVEY_POLICIES)) {
    const m = surveyMetrics(simulateSurvey(scn, p));
    assert.ok(m.flights > 0 && m.flights <= scn.days * scn.flightsPerSlot * scn.slotsH.length, p);
    assert.ok(Number.isFinite(m.maxGapH) && Number.isFinite(m.meanDetectionDelayH), p);
  }
  const rule = simulateSurvey(scn, 'DHAFRA');
  assert.equal(rule.flights.filter((f) => f.risky).length, 0);
});

test('Benchmark statistics: percentile, summary and paired comparison', () => {
  assert.equal(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 90), 9);
  const s = summarise([2, 4, 4, 4, 5, 5, 7, 9]);
  assert.equal(s.mean, 5);
  assert.ok(s.ci95[0] < 5 && s.ci95[1] > 5);
  const c = compare([1, 2, 3], [2, 2, 4], 'lower');
  assert.deepEqual([c.wins, c.losses, c.ties], [2, 0, 1]);
});
