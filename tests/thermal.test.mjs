// Thermal: the staff-only report category, simulated captures, the aircraft roles and the temperature model.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from '../data/fixtures/al-mirfa.js';
import { createInitialState, dispatch, byId, REPORT_CATEGORIES } from '../src/domain/store.js';
import { AIRCRAFT_TYPES } from '../src/domain/aircraft.js';

const NOW = '2026-12-19T04:00:00.000Z';
let tick = 0;
const at = () => new Date(Date.parse(NOW) + 1000 * tick++).toISOString();
const as = (userId) => dispatch(createInitialState(fixture, NOW), { type: 'SET_IDENTITY', userId }, { now: at() }).state;
const PNG = { mime: 'image/png', bytes: 1200, width: 10, height: 10, dataUrl: 'data:image/png;base64,iVBORw0KGgo=' };

test('a thermal capture becomes a staff-only anomaly for a specialist, marked synthetic', () => {
  assert.equal(REPORT_CATEGORIES.thermal.staffOnly, true);
  const s = as('usr_controller');
  const r = dispatch(s, { type: 'CREATE_OBSERVATION', title: 'Thermal anomaly', zoneId: 'zn_mirfa_east_flats', category: 'thermal', consent: true, upload: PNG, simulated: true }, { now: at() });
  assert.ok(r.ok, r.error);
  const o = r.state.observations.at(-1);
  assert.equal(o.sourceMode, 'synthetic');
  assert.equal(o.category ?? 'thermal', 'thermal');
});

test('the public cannot file a thermal anomaly', () => {
  const s = as('usr_public');
  const r = dispatch(s, { type: 'CREATE_OBSERVATION', title: 'Hot spot', zoneId: 'zn_mirfa_public_beach', category: 'thermal', consent: true, upload: PNG }, { now: at() });
  assert.equal(r.ok, false);
});

test('each pilot aircraft carries one role: Survey, Thermal or Scout', () => {
  assert.equal(AIRCRAFT_TYPES.mavic3e.tag, 'Survey');
  assert.equal(AIRCRAFT_TYPES.mavic3t.tag, 'Thermal');
  assert.equal(AIRCRAFT_TYPES.mini3.tag, 'Scout');
});

import { detectThermalAnomalies } from '../src/domain/thermaldetect.js';
test('the thermal anomaly detector finds a fire, an engine and a roost, and says why', () => {
  const w = 160, h = 120, T = new Float32Array(w * h).map((_, i) => 19 + ((i * 7919) % 13) / 13); // 19 to 20 °C background
  const put = (x, y, t, s = 1) => { for (let dy = 0; dy < s; dy++) for (let dx = 0; dx < s; dx++) T[(y + dy) * w + x + dx] = t; };
  put(20, 20, 88, 3); // fire
  put(100, 30, 55, 4); // engine
  for (let i = 0; i < 6; i++) put(60 + i * 3, 80 + (i % 2) * 3, 34, 2); // roost
  const { anomalies, background } = detectThermalAnomalies({ w, h, T });
  assert.ok(background < 21);
  const cls = anomalies.map((a) => a.cls);
  assert.equal(cls[0], 'fire');
  assert.ok(cls.includes('engine'));
  assert.ok(cls.includes('group'));
  assert.ok(anomalies.every((a) => a.why.includes('above') && a.confidence > 0 && a.confidence < 1));
});
test('a uniform frame raises no thermal anomaly', () => {
  const T = new Float32Array(100 * 80).fill(21);
  assert.equal(detectThermalAnomalies({ w: 100, h: 80, T }).anomalies.length, 0);
});
