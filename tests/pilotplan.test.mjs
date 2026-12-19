import test from 'node:test';
import assert from 'node:assert/strict';
import { fleetScenario, softwareFirst, patrolRoi, softwareOffer, aircraftCost, FLEETS } from '../src/domain/pilotplan.js';

const r = Math.round;

test('aircraft acquisition matches the Rev 2 table', () => {
  assert.deepEqual([5, 6, 10].map((n) => aircraftCost(n)), [40130, 41730, 48130]);
  assert.deepEqual([5, 6, 10].map((n) => aircraftCost(n, { low: true })), [34445, 35445, 39445]);
});

test('setup, recurring cash, TCO and 90-day envelope for 7, 8 and 12 aircraft', () => {
  const want = {
    5: { subtotal: 175280, contingency: 26292, setup: 201572, fixed: 96577, annualCash: 206977, firstYearCash: 408549, cash3: 822503, tco3: 1788503, annualised: 596168, perMission: 864, envelope90: 254096, equipment: 59130 },
    6: { subtotal: 177630, contingency: 26645, setup: 204275, fixed: 98237, annualCash: 208637, firstYearCash: 412912, cash3: 830186, tco3: 1796186, annualised: 598729, perMission: 868, envelope90: 257214, equipment: 61230 },
    10: { subtotal: 187030, contingency: 28055, setup: 215085, fixed: 104877, annualCash: 215277, firstYearCash: 430362, cash3: 860916, tco3: 1826916, annualised: 608972, perMission: 883, envelope90: 269684, equipment: 69630 },
  };
  for (const [n, w] of Object.entries(want)) {
    const s = fleetScenario(Number(n));
    for (const [k, v] of Object.entries(w)) assert.equal(r(s[k]), v, `${n} minis: ${k}`);
    assert.equal(s.staff, 322000);
  }
});

test('software-first alternative', () => {
  const s = softwareFirst();
  assert.deepEqual([s.firstYearCash, s.cash3, s.tco3, r(s.annualised), r(s.perMission), s.envelope90], [69700, 147100, 305800, 101933, 443, 40675]);
});

test('permit grouping and utilisation sensitivity (reference fleet)', () => {
  assert.deepEqual([10, 5, 1].map((k) => { const s = fleetScenario(FLEETS.reference, { requestsPerSubmission: k }); return [s.permits, r(s.annualised), r(s.perMission)]; }),
    [[69000, 598729, 868], [138000, 667729, 968], [690000, 1219729, 1768]]);
  assert.equal(r(fleetScenario(6).annualised / 483), 1240);
});

test('patrol replacement ROI is a sensitivity, with break-even shares', () => {
  const ref = fleetScenario(6);
  assert.equal((patrolRoi(ref.tco3, 690, 1).roi * 100).toFixed(1), '3.7');
  assert.equal((patrolRoi(ref.tco3, 690, 0.5).roi * 100).toFixed(1), '-48.1');
  assert.equal((patrolRoi(ref.tco3, 690, 1).breakEvenShare * 100).toFixed(1), '96.4');
  assert.equal((patrolRoi(softwareFirst().tco3, 230, 1).roi * 100).toFixed(1), '103.1');
  assert.equal((patrolRoi(fleetScenario(5).tco3, 690, 0.75).roi * 100).toFixed(1), '-21.9');
});

test('existing-asset software offer', () => {
  const a = softwareOffer(1.5);
  assert.equal(a.review, 17250); assert.equal(a.annualised, 80250); assert.equal(a.full3, 240750);
  assert.equal(a.breakEvenHours.toFixed(3), '1.163'); assert.equal(a.net, 23250);
  assert.equal((a.roi * 100).toFixed(1), '29.0'); assert.equal(a.paybackYears.toFixed(2), '1.18');
  assert.equal((softwareOffer(0.5).roi * 100).toFixed(1), '-57.0');
  assert.equal(softwareOffer(0.5).paybackYears, null);
});
