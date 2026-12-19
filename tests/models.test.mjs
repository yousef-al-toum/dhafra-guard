// The model numbers in the README must match the measured results shipped next to each model.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';

const json = (p) => JSON.parse(readFileSync(new URL(`../${p}`, import.meta.url), 'utf8'));
const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');

test('all three models ship with their measured results', () => {
  for (const m of ['dhafra-litter-v1', 'dhafra-natural-v1', 'dhafra-thermal-v1']) {
    assert.ok(statSync(new URL(`../models/${m}.onnx`, import.meta.url)).size > 1e6, `${m}.onnx`);
    assert.ok(json(`models/${m}.json`).threshold > 0, `${m}.json threshold`);
  }
});

test('README thermal claim matches the thermal results file', () => {
  const t = json('models/dhafra-thermal-v1.json');
  assert.match(readme, new RegExp(`mAP50 ${t.map50} \\(vehicle ${t.classes.vehicle.ap50.toFixed(2)}`));
  assert.equal(t.images, 579);
});

test('README second-layer claim matches the layered evaluation, including the control', () => {
  const n = json('models/dhafra-natural-v1.json');
  assert.match(readme, new RegExp(`layer 1 alone calls ${n.natural.detector_flagged} litter; after layer 2, ${n.natural.after_filter}\\.`));
  assert.match(readme, new RegExp(`keeps ${n.control.kept} of ${n.control.detector_flagged} pasted litter`));
  assert.ok(n.control.kept / n.control.detector_flagged >= 0.9, 'the filter must keep at least 90% of litter in the control');
});
