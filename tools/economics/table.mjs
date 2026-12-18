// Prints the Markdown cost tables for docs/FEASIBILITY.md from src/domain/economics.js.
// Run from the repo root: node tools/economics/table.mjs
// Paste the output into the doc; never type the numbers by hand.
import { costModel, sensitivity } from '../../src/domain/economics.js';

const aed = (n) => (n == null ? 'unknown' : `AED ${Math.round(n).toLocaleString('en-US')}`);
const out = [];
const p = (s = '') => out.push(s);
const equipment = (r) => r.lineItems.filter((i) => /^(aircraft|batteries|chargers|controller|phones|tablet|field-kit|signage|hosting-server)/.test(i.id)).reduce((s, i) => s + (i.amountAed ?? 0), 0);

p('### Summary (default inputs, cloud hosting, 3-year equipment life)');
p();
p('| Level | Fleet | Equipment | CAPEX | Annual cash OPEX | Annual staff time | Annual cost (incl. CAPEX / 3) | Missions per year | Cost per mission | Cash cost per mission | Cost per verified clean-up | Break-even vs manual patrol |');
p('|---|---|---|---|---|---|---|---|---|---|---|---|');
for (const level of [1, 2, 3]) {
  const r = costModel({ level });
  const fleet = r.fleet.mavic3e + r.fleet.mini4pro ? `${r.fleet.mavic3e} Mavic 3E, ${r.fleet.mini4pro} Mini 4 Pro` : 'None';
  const be = r.breakEven.missionsPerWeek == null ? 'not computable' : `${r.breakEven.missionsPerWeek} missions per week`;
  p(`| ${level}. ${r.levelName} | ${fleet} | ${aed(equipment(r))} | ${aed(r.capexAed)} | ${aed(r.annualOpexAed.cash)} | ${aed(r.annualOpexAed.staffTime)} | ${aed(r.annualCostAed)} | ${r.missionsPerYear} | ${aed(r.costPerMissionAed)} | ${aed(r.cashCostPerMissionAed)} | ${aed(r.costPerVerifiedCleanupAed)} | ${be} |`);
}
p();

for (const level of [1, 2, 3]) {
  const r = costModel({ level });
  const i = r.inputs;
  p(`### Level ${level}: ${r.levelName}`);
  p();
  p(`${r.summary} Inputs: ${i.missionsPerWeek} missions per week over ${i.operatingWeeksPerYear} weeks, ${i.staffHoursPerMission} staff hours per mission, ${i.adminHoursPerWeek} review hours per week, AED ${i.staffHourlyCostAed} per staff hour, ${i.hosting} hosting, ${i.equipmentLifeYears}-year equipment life, ${i.cleanupsPerMission} verified clean-ups per mission.`);
  p();
  p('| Item | Type | Qty | Unit | Amount | Basis |');
  p('|---|---|---|---|---|---|');
  for (const li of r.lineItems) {
    const type = li.kind === 'capex' ? 'CAPEX' : li.cash ? 'OPEX per year' : 'Staff time per year';
    p(`| ${li.label} | ${type} | ${li.qty} | ${aed(li.unitAed)} | ${aed(li.amountAed)} | ${li.basis} |`);
  }
  p(`| **CAPEX total** | | | | **${aed(r.capexAed)}** | |`);
  p(`| **Annual OPEX, cash** | | | | **${aed(r.annualOpexAed.cash)}** | |`);
  p(`| **Annual staff time (not new spending)** | | | | **${aed(r.annualOpexAed.staffTime)}** | |`);
  if (r.unknowns.length) p(`| **Not priced (unknown)** | | | | ${r.unknowns.length} item(s) | unknown |`);
  p();
  p(`Sensitivity, cost per mission (cash cost per mission in brackets):`);
  p();
  const rows = sensitivity({ level });
  const hours = [...new Set(rows.map((x) => x.staffHoursPerMission))];
  p(`| Missions per week | ${hours.map((h) => `${h} staff h per mission`).join(' | ')} |`);
  p(`|---|${hours.map(() => '---').join('|')}|`);
  for (const m of [...new Set(rows.map((x) => x.missionsPerWeek))]) {
    p(`| ${m} | ${hours.map((h) => { const x = rows.find((y) => y.missionsPerWeek === m && y.staffHoursPerMission === h); return `${aed(x.costPerMissionAed)} (${aed(x.cashCostPerMissionAed)})`; }).join(' | ')} |`);
  }
  p();
}

p('### On-premise hosting instead of cloud');
p();
p('| Level | CAPEX (cloud) | CAPEX (on-premise) | Annual cash OPEX (cloud) | Annual cash OPEX (on-premise) | Cost per mission (cloud) | Cost per mission (on-premise) |');
p('|---|---|---|---|---|---|---|');
for (const level of [1, 2, 3]) {
  const c = costModel({ level, hosting: 'cloud' });
  const o = costModel({ level, hosting: 'onprem' });
  p(`| ${level} | ${aed(c.capexAed)} | ${aed(o.capexAed)} | ${aed(c.annualOpexAed.cash)} | ${aed(o.annualOpexAed.cash)} | ${aed(c.costPerMissionAed)} | ${aed(o.costPerMissionAed)} |`);
}
p();
p('### Scouts plus a few enterprise aircraft, against enterprise aircraft only (level 3 inputs)');
p();
p('| Fleet (8 aircraft) | Aircraft, batteries and chargers | Total CAPEX | Annual cash OPEX | Cash cost per mission | Cost per mission |');
p('|---|---|---|---|---|---|');
for (const fleet of [{ mavic3e: 2, mini4pro: 6 }, { mavic3e: 8, mini4pro: 0 }]) {
  const r = costModel({ level: 3, fleet });
  const hw = r.lineItems.filter((i) => /^(aircraft|batteries|chargers)/.test(i.id)).reduce((s, i) => s + i.amountAed, 0);
  p(`| ${fleet.mavic3e} Mavic 3E, ${fleet.mini4pro} Mini 4 Pro | ${aed(hw)} | ${aed(r.capexAed)} | ${aed(r.annualOpexAed.cash)} | ${aed(r.cashCostPerMissionAed)} | ${aed(r.costPerMissionAed)} |`);
}
p();
p('### Level 3 with 10 scouts');
p();
const r10 = costModel({ level: 3, miniCount: 10 });
p(`2 Mavic 3E and 10 Mini 4 Pro: CAPEX ${aed(r10.capexAed)}, annual cash OPEX ${aed(r10.annualOpexAed.cash)}, cost per mission ${aed(r10.costPerMissionAed)} at ${r10.inputs.missionsPerWeek} missions per week.`);

console.log(out.join('\n'));

// Headline for the judges page (judges.html reads it). Computed from the model, never typed by hand.
{
  const { writeFileSync, mkdirSync } = await import('node:fs');
  const [l1, l2, l3] = [1, 2, 3].map((level) => costModel({ level }));
  const k = (n) => `AED ${Math.round(n).toLocaleString('en-US')}`;
  mkdirSync('docs/feasibility', { recursive: true });
  writeFileSync('docs/feasibility/headline.json', JSON.stringify({
    big: k(l1.capexAed),
    unit: 'to start: a supervisor tablet and beach QR signs. No drones; crews use their own phones',
    lines: [
      `Level 1: ${k(l1.annualOpexAed.cash)} a year in cash costs, ${k(l1.cashCostPerMissionAed)} cash per mission`,
      `Pilot (1 Mavic 3E + 2 Mini 4 Pro): ${k(l2.capexAed)} up front (aircraft at UAE list prices)`,
      `Regional (${l3.fleet.mavic3e} Mavic 3E + ${l3.fleet.mini4pro} Mini 4 Pro): ${k(l3.capexAed)}. Every line labelled list price or assumption`,
    ],
    source: 'src/domain/economics.js',
  }, null, 2) + '\n');
}
