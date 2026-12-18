// Tests for fixes from real-tester findings: one clock for access windows and due times,
// one travel model for task and navigation, one drone-flight recommendation.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fixture } from '../data/fixtures/al-mirfa.js';
import { createInitialState, byId, recomputePriority } from '../src/domain/store.js';
import { accessWindowAt, accessWindowText, dueStatus, windowClosesAtMs } from '../src/domain/attention.js';
import { buildGraph, route, tripMinutes } from '../src/domain/route.js';
import { flightRecommendation, sensorAlerts, LIVE_MAX_AGE_MIN } from '../src/domain/sensors.js';

const T0 = '2026-12-13T08:00:00+04:00';
const H = 3600e3;

test('access window: pinned to a clock time at reset and counted from now, like the due time', () => {
  const s = createInitialState(fixture, T0);
  const win = s.accessWindows.find((w) => w.zoneId === 'zn_mirfa_east_flats');
  assert.equal(Date.parse(win.closesAt), Date.parse(T0) + win.closesInHours * H);
  const k = s.cases.find((c) => c.ref === 'DG-0007');

  // At reset the window is open and the due time is the window close.
  const atStart = accessWindowAt(s, k.zoneId, Date.parse(T0));
  assert.equal(atStart.closed, false);
  assert.equal(atStart.closesInHours, win.closesInHours);
  assert.equal(Date.parse(k.dueAt), Date.parse(win.closesAt));

  // A day and a half later, both the due time and the window read as passed.
  const later = Date.parse(T0) + 39 * H;
  assert.equal(dueStatus(k, later).state, 'overdue');
  const w = accessWindowAt(s, k.zoneId, later);
  assert.equal(w.closed, true);
  assert.match(accessWindowText(w), /^Scenario tide window closed 33 h ago$/);

  // Re-scoring then gives no access-window urgency and says the window is closed.
  const p = recomputePriority(s, k, new Date(later).toISOString());
  const f = p.factors.find((x) => x.key === 'accessWindow');
  assert.equal(f.value, 0);
  assert.match(f.input, /closed/);
});

test('access window: older saved states without closesAt fall back to the scenario start', () => {
  const s = createInitialState(fixture, T0);
  for (const w of s.accessWindows) delete w.closesAt;
  const win = s.accessWindows[0];
  assert.equal(windowClosesAtMs(s, win), Date.parse(T0) + win.closesInHours * H);
  assert.equal(accessWindowText(null), 'No access window data');
});

test('travel: task card and navigation share one model, drive plus walk', () => {
  const s = createInitialState(fixture, T0);
  const g = buildGraph(JSON.parse(fs.readFileSync(new URL('../data/geo/al-mirfa-osm.geojson', import.meta.url), 'utf8')));
  const crew = byId(s.crews, 'crw_mirfa_b');
  const site = byId(s.observations, 'obs_003').location.coordinates;
  const plan = route(g, crew.base, site);
  const t = tripMinutes(plan);
  assert.equal(t.totalMin, Math.max(1, Math.round(plan.seconds / 60)));
  assert.ok(Math.abs(plan.driveSeconds + plan.walkSeconds - plan.seconds) < 1e-6);
  assert.ok(t.walkMin > 0, 'the walk from the road is counted, not hidden');
  assert.equal(tripMinutes(null), null);
});

test('weather: one recommendation; only fresh live data can clear a flight', () => {
  const now = Date.parse('2026-12-18T10:00:00+04:00');
  const calm = { wind_speed_10m: 4, wind_gusts_10m: 6, visibility: 10000 };
  const live = flightRecommendation({ live: true, fetchedAt: now - 5 * 60e3, current: calm, air: { dust: 20 } }, now);
  assert.equal(live.tone, 'good');
  assert.match(live.source, /^Live: Open-Meteo/);

  const replay = flightRecommendation({ live: false, fetchedAt: now, current: calm, air: null }, now);
  assert.notEqual(replay.tone, 'good');
  assert.equal(replay.verified, false);
  assert.match(replay.source, /Replay/);

  const stale = flightRecommendation({ live: true, fetchedAt: now - (LIVE_MAX_AGE_MIN + 1) * 60e3, current: calm, air: { dust: 20 } }, now);
  assert.notEqual(stale.tone, 'good');

  const missing = flightRecommendation({ live: true, fetchedAt: now, current: { wind_speed_10m: null }, air: null }, now);
  assert.notEqual(missing.tone, 'good');
  assert.equal(flightRecommendation(null, now).verified, false);

  const windy = flightRecommendation({ live: true, fetchedAt: now, current: { wind_speed_10m: 11, wind_gusts_10m: 14 }, air: null }, now);
  assert.equal(windy.tone, 'bad');

  // The replayed station never issues its own flight verdict.
  const wx = sensorAlerts(now).filter((a) => a.sensor === 'WX-01');
  assert.equal(wx.length, 1);
  assert.equal(wx[0].tone, 'info');
  assert.doesNotMatch(wx[0].title, /within limits|good to fly/i);
});
