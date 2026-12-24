import test from 'node:test';
import assert from 'node:assert/strict';
import { flightOutlook, weatherWarnings, FLIGHT_LIMITS } from '../src/domain/sensors.js';

const hourly = (over = {}) => {
  const n = 6;
  const base = {
    time: Array.from({ length: n }, (_, i) => `2026-12-25T${String(10 + i).padStart(2, '0')}:00`),
    wind_speed_10m: Array(n).fill(4), wind_gusts_10m: Array(n).fill(6), wind_speed_120m: Array(n).fill(6),
    visibility: Array(n).fill(20000), precipitation_probability: Array(n).fill(0), precipitation: Array(n).fill(0),
    is_day: Array(n).fill(1), temperature_2m: Array(n).fill(24), uv_index: Array(n).fill(4),
  };
  return { ...base, ...over };
};

test('flight outlook: calm daylight is within limits; gusts, rain, fog and night are not', () => {
  assert.ok(flightOutlook(hourly()).every((x) => x.state === 'ok'));
  const h = hourly({ wind_gusts_10m: [6, FLIGHT_LIMITS.gustMs, 6, FLIGHT_LIMITS.careGustMs, 6, 6], precipitation_probability: [0, 0, 70, 0, 0, 0], visibility: [20000, 20000, 20000, 20000, 1500, 20000], is_day: [1, 1, 1, 1, 1, 0] });
  assert.deepEqual(flightOutlook(h).map((x) => x.state), ['ok', 'hold', 'hold', 'care', 'care', 'night']);
  assert.equal(flightOutlook(hourly(), 3).length, 3);
  assert.deepEqual(flightOutlook(null), []);
});

test('weather warnings: none when calm; each threshold raises its own warning with a time', () => {
  assert.deepEqual(weatherWarnings({ hourly: hourly() }), []);
  const w = weatherWarnings({ hourly: hourly({ wind_gusts_10m: [6, 6, 14, 6, 6, 6], visibility: [20000, 800, 20000, 20000, 20000, 20000], temperature_2m: Array(6).fill(43), uv_index: Array(6).fill(10), precipitation_probability: [0, 0, 0, 80, 0, 0] }) },
    { current: { wave_height: 1.8 } }, { current: { dust: 300 } });
  const titles = w.map((x) => x.title);
  for (const t of ['Strong wind', 'Fog', 'Dust', 'Rain', 'Heat', 'Very high UV', 'Rough sea']) assert.ok(titles.includes(t), t);
  assert.match(w.find((x) => x.title === 'Strong wind').text, /from 12:00/);
});
