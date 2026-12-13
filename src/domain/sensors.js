// Sensor network (scenario replay) with the telemetry contract from the team's hardware plan:
// every reading carries source_type (measured | replayed | simulated), quality and calibration_id.
// Series are deterministic so the demo is repeatable; they are labelled as replayed scenario data.

export const SENSORS = [
  { id: 'WX-01', kind: 'weather', name: 'Weather station, Mirfa harbour', coord: [53.4872, 24.1012], metrics: [['wind', 'Wind', 'm/s'], ['gust', 'Gusts', 'm/s'], ['temp', 'Air temperature', '°C']], calibration: 'CAL-WX-2026-11', source: 'replayed' },
  { id: 'WQ-01', kind: 'water', name: 'Water quality sonde, nearshore north', coord: [53.4587, 24.1250], metrics: [['oil', 'Oil-in-water (fluorescence)', 'ppb'], ['turb', 'Turbidity', 'NTU'], ['sal', 'Salinity', 'PSU']], calibration: 'CAL-WQ-2026-10', source: 'replayed' },
  { id: 'TG-01', kind: 'tide', name: 'Tide gauge, Mirfa jetty', coord: [53.4869, 24.1022], metrics: [['level', 'Water level', 'm']], calibration: 'CAL-TG-2026-09', source: 'replayed' },
  { id: 'BIN-01', kind: 'bin', name: 'Smart bin, corniche north', coord: [53.4815, 24.1005], metrics: [['fill', 'Fill level', '%']], calibration: 'CAL-BIN-2026-12', source: 'simulated' },
  { id: 'BIN-02', kind: 'bin', name: 'Smart bin, public beach access', coord: [53.4640, 24.1112], metrics: [['fill', 'Fill level', '%']], calibration: 'CAL-BIN-2026-12', source: 'simulated' },
  { id: 'SOIL-01', kind: 'soil', name: 'Soil probe, Liwa date-palm farm (pilot)', coord: [53.78, 23.12], metrics: [['vwc', 'Soil moisture (calibrated)', '%'], ['ec', 'Soil salinity (EC)', 'dS/m']], calibration: 'CAL-SOIL-2026-08', source: 'simulated' },
];

// Small deterministic noise.
const hash = (n) => { const x = Math.sin(n * 12.9898) * 43758.5453; return x - Math.floor(x); };

/** Value of one metric at time t (ms). */
export function valueAt(sensorId, metric, t) {
  const h = (t / 3600e3) % 24; // hour of day
  const k = Math.floor(t / 600e3);
  const n = hash(k + sensorId.length * 7 + metric.length * 13) - 0.5;
  switch (metric) {
    case 'wind': return Math.max(0, 5 + 4.5 * Math.sin(((h - 14) / 24) * 2 * Math.PI) + n * 2);
    case 'gust': return Math.max(0, 7.5 + 6 * Math.sin(((h - 14) / 24) * 2 * Math.PI) + n * 3);
    case 'temp': return 24 + 6 * Math.sin(((h - 9) / 24) * 2 * Math.PI) + n;
    case 'oil': return Math.max(0, 1.2 + n * 0.6 + (h > 6.5 && h < 10 ? 6 * Math.exp(-((h - 7.6) ** 2) / 0.8) : 0));
    case 'turb': return Math.max(0, 3 + n * 1.5 + 2 * Math.sin((h / 12.4) * 2 * Math.PI));
    case 'sal': return 43 + n * 0.4;
    case 'level': return 0.9 * Math.sin((h / 12.42) * 2 * Math.PI) + n * 0.05;
    case 'fill': return Math.min(100, (((t / 3600e3) * (sensorId === 'BIN-01' ? 6.5 : 4)) % 110) + n * 4);
    case 'vwc': return 18 + 9 * Math.exp(-(((h + 24 - 5) % 24) / 6)) + n;
    case 'ec': return 4.2 + n * 0.3;
    default: return 0;
  }
}

/** Last 24 h of a metric at 30 min steps, plus the latest reading with quality. */
export function seriesFor(sensor, metric, nowMs = Date.now(), staleAfterMin = 30) {
  const pts = [];
  for (let i = 48; i >= 0; i--) { const t = nowMs - i * 1800e3; pts.push([t, valueAt(sensor.id, metric, t)]); }
  // BIN-02 stopped reporting 70 minutes ago: shows the stale-data state.
  const lastAt = sensor.id === 'BIN-02' ? nowMs - 70 * 60e3 : nowMs;
  const v = valueAt(sensor.id, metric, lastAt);
  const outOfRange = (metric === 'sal' && (v < 30 || v > 50)) || (metric !== 'level' && v < 0);
  const quality = nowMs - lastAt > staleAfterMin * 60e3 ? 'stale' : outOfRange ? 'out_of_range' : 'ok';
  return { pts, latest: { sensorId: sensor.id, metric, value: Math.round(v * 10) / 10, at: new Date(lastAt).toISOString(), source_type: sensor.source, quality, calibration_id: sensor.calibration } };
}

/** Decisions the readings feed, each with its rule. */
export function sensorAlerts(nowMs = Date.now()) {
  const out = [];
  const wind = seriesFor(SENSORS[0], 'wind', nowMs).latest.value;
  const gust = seriesFor(SENSORS[0], 'gust', nowMs).latest.value;
  if (gust >= 12 || wind >= 10) out.push({ tone: 'warn', sensor: 'WX-01', title: 'Drone flights: caution', rule: 'Gusts of 12 m/s or more, or wind of 10 m/s or more, are above the small-drone limit used here.', value: `${wind} m/s, gusts ${gust} m/s` });
  else out.push({ tone: 'good', sensor: 'WX-01', title: 'Drone flights: within limits', rule: 'Wind under 10 m/s and gusts under 12 m/s.', value: `${wind} m/s, gusts ${gust} m/s` });
  const oil = seriesFor(SENSORS[1], 'oil', nowMs);
  const peak = Math.max(...oil.pts.map((p) => p[1]));
  if (peak > 4) out.push({ tone: 'warn', sensor: 'WQ-01', title: 'Oil-in-water peak near the candidate sheen', rule: 'Fluorescence above 4 ppb in the last 24 h supports sampling; it does not confirm oil on its own.', value: `peak ${peak.toFixed(1)} ppb` });
  for (const id of ['BIN-01', 'BIN-02']) {
    const sn = SENSORS.find((x) => x.id === id);
    const r = seriesFor(sn, 'fill', nowMs).latest;
    if (r.quality === 'stale') out.push({ tone: 'warn', sensor: id, title: `${id} stopped reporting`, rule: 'No reading for more than 30 minutes. Values shown are the last known.', value: `last ${Math.round(r.value)}%` });
    else if (r.value >= 80) out.push({ tone: 'warn', sensor: id, title: `${sn.name} almost full`, rule: 'Empty bins above 80% before wind spreads the litter: a prevention task, not a clean-up.', value: `${Math.round(r.value)}%` });
  }
  return out;
}
