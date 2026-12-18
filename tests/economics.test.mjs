// Economics model tests. Run with: node --test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { costModel, sensitivity, BASIS, PRICES, LEVELS } from '../src/domain/economics.js';

const levels = [1, 2, 3];
const add = (items) => items.reduce((s, i) => s + (i.amountAed ?? 0), 0);

test('totals add up from the line items', () => {
  for (const level of levels) {
    for (const hosting of ['cloud', 'onprem']) {
      const r = costModel({ level, hosting });
      assert.equal(r.capexAed, add(r.lineItems.filter((i) => i.kind === 'capex')));
      assert.equal(r.annualOpexAed.cash, add(r.lineItems.filter((i) => i.kind === 'opex' && i.cash)));
      assert.equal(r.annualOpexAed.staffTime, add(r.lineItems.filter((i) => i.kind === 'opex' && !i.cash)));
      assert.equal(r.annualOpexAed.total, r.annualOpexAed.cash + r.annualOpexAed.staffTime);
      assert.equal(r.annualCostAed, r.annualisedCapexAed + r.annualOpexAed.total);
      assert.equal(r.missionsPerYear, r.inputs.missionsPerWeek * r.inputs.operatingWeeksPerYear);
      assert.equal(r.costPerMissionAed, Math.round(r.annualCostAed / r.missionsPerYear));
      for (const i of r.lineItems) if (i.amountAed != null) assert.ok(Number.isInteger(i.amountAed) && i.amountAed >= 0, i.id);
    }
  }
});

test('level 1 has zero aircraft CAPEX and no aircraft-only items', () => {
  const r = costModel({ level: 1 });
  assert.deepEqual(r.fleet, { mavic3e: 0, mini4pro: 0 });
  const aircraftLines = r.lineItems.filter((i) => /^(aircraft|batteries|chargers|controller|field-kit|permit|insurance|maintenance|replacement)/.test(i.id));
  assert.equal(add(aircraftLines), 0);
  assert.equal(aircraftLines.length, 0);
});

test('levels 2 and 3 carry the agreed fleets', () => {
  assert.deepEqual(costModel({ level: 2 }).fleet, { mavic3e: 1, mini4pro: 2 });
  assert.deepEqual(costModel({ level: 3 }).fleet, { mavic3e: 2, mini4pro: 6 });
  assert.deepEqual(costModel({ level: 3, miniCount: 10 }).fleet, { mavic3e: 2, mini4pro: 10 });
  assert.throws(() => costModel({ level: 3, miniCount: 12 }));
  assert.deepEqual(costModel({ level: 3, fleet: { mavic3e: 8 } }).fleet, { mavic3e: 8, mini4pro: 0 });
  assert.ok(costModel({ level: 3, fleet: { mavic3e: 8 } }).capexAed > costModel({ level: 3 }).capexAed);
  assert.throws(() => costModel({ level: 1, fleet: { mavic3e: 1 } }));
  assert.throws(() => costModel({ level: 4 }));
  assert.throws(() => costModel({ level: 2, hosting: 'mainframe' }));
});

test('cost per mission falls as missions per week rise', () => {
  for (const level of levels) {
    let prev = Infinity;
    for (const missionsPerWeek of [1, 2, 4, 8, 16, 32]) {
      const c = costModel({ level, missionsPerWeek }).costPerMissionAed;
      assert.ok(c < prev, `level ${level}: ${missionsPerWeek}/week gave ${c}, previous ${prev}`);
      prev = c;
    }
  }
});

test('every line item has an allowed basis, and list prices carry a source and date', () => {
  for (const level of levels) {
    for (const hosting of ['cloud', 'onprem']) {
      for (const i of costModel({ level, hosting }).lineItems) {
        assert.ok(BASIS.includes(i.basis), `${i.id} has basis ${i.basis}`);
        assert.notEqual(i.basis, 'quote', `${i.id}: no quotes exist yet`);
        assert.ok(i.note && i.note.length > 10, `${i.id} needs a note`);
        if (i.basis === 'list price') assert.ok(i.source?.url?.startsWith('https://') && /^\d{4}-\d{2}-\d{2}$/.test(i.source.retrieved), `${i.id} needs a source`);
        if (i.basis === 'unknown') assert.equal(i.amountAed, null);
      }
    }
  }
  for (const [k, p] of Object.entries(PRICES)) assert.ok(BASIS.includes(p.basis), k);
});

test('unknown permit costs are listed, not priced', () => {
  const r = costModel({ level: 2 });
  assert.ok(r.unknowns.some((u) => /EAD/.test(u)));
  assert.ok(r.unknowns.some((u) => /GCAA operational permission/.test(u)));
  assert.equal(costModel({ level: 1 }).unknowns.length, 0);
});

test('staff time is never counted as cash', () => {
  const r = costModel({ level: 2 });
  for (const i of r.lineItems.filter((x) => /time/.test(x.id))) assert.equal(i.cash, false);
  assert.equal(r.annualCashCostAed, r.annualisedCapexAed + r.annualOpexAed.cash);
});

test('cost per verified clean-up and break-even behave', () => {
  const r = costModel({ level: 2, cleanupsPerMission: 0.5 });
  assert.equal(r.costPerVerifiedCleanupAed, Math.round(r.annualCostAed / (r.missionsPerYear * 0.5)));
  assert.equal(costModel({ level: 2, cleanupsPerMission: 0 }).costPerVerifiedCleanupAed, null);
  const be = r.breakEven;
  assert.ok(be.missionsPerWeek > 0);
  const at = costModel({ level: 2, missionsPerWeek: be.missionsPerWeek });
  assert.ok(Math.abs(at.costPerMissionAed - r.inputs.baselinePatrolCostAed) <= r.inputs.baselinePatrolCostAed * 0.01, `cost at break-even ${at.costPerMissionAed}`);
  assert.equal(costModel({ level: 2, baselinePatrolCostAed: 100 }).breakEven.missionsPerWeek, null);
});

test('sensitivity grid covers missions and staffing', () => {
  const rows = sensitivity({ level: 3 });
  assert.equal(rows.length, 9);
  const base = LEVELS[3].defaults;
  const atBase = rows.find((x) => x.missionsPerWeek === base.missionsPerWeek && x.staffHoursPerMission === base.staffHoursPerMission);
  assert.equal(atBase.costPerMissionAed, costModel({ level: 3 }).costPerMissionAed);
});
