// Sensor network (scenario replay) with the telemetry contract from the team's hardware plan:
// every reading carries source_type (measured | replayed | simulated), quality and calibration_id.
// Series are deterministic so the demo is repeatable; they are labelled as replayed scenario data.

export const SENSORS = [
  { id: 'WX-01', kind: 'weather', name: 'Weather station, Mirfa harbour', coord: [53.4872, 24.1012], metrics: [['wind', 'Wind', 'm/s'], ['gust', 'Gusts', 'm/s'], ['temp', 'Air temperature', '°C']], calibration: 'CAL-WX-2026-11', source: 'replayed' },
  { id: 'WQ-01', kind: 'water', name: 'Water quality sonde, nearshore north', coord: [53.4587, 24.1250], metrics: [['oil', 'Oil-in-water (fluorescence)', 'ppb'], ['turb', 'Turbidity', 'NTU'], ['sal', 'Salinity', 'PSU']], calibration: 'CAL-WQ-2026-10', source: 'replayed' },
  { id: 'TG-01', kind: 'tide', name: 'Tide gauge, Mirfa jetty', coord: [53.4869, 24.1022], metrics: [['level', 'Water level', 'm']], calibration: 'CAL-TG-2026-09', source: 'replayed' },
  { id: 'BIN-01', kind: 'bin', name: 'Smart bin, corniche north', coord: [53.4815, 24.1005], metrics: [['fill', 'Fill level', '%']], calibration: 'CAL-BIN-2026-12', source: 'simulated' },
  { id: 'BIN-02', kind: 'bin', name: 'Smart bin, public beach access', coord: [53.4640, 24.1112], metrics: [['fill', 'Fill level', '%']], calibration: 'CAL-BIN-2026-12', source: 'simulated' },
  { id: 'TH-01', kind: 'thermal', name: 'Fixed thermal camera, Mirfa harbour fuel dock', coord: [53.4878, 24.1031], metrics: [['hot', 'Hottest spot', '°C'], ['delta', 'Above background', '°C']], calibration: 'CAL-TH-2026-12', source: 'simulated' },
  { id: 'TH-02', kind: 'thermal', name: 'Thermal night watch, protected shoreline west', coord: [53.4433, 24.1006], metrics: [['bodies', 'Warm bodies on the shore', 'count'], ['sand', 'Sand surface', '°C']], calibration: 'CAL-TH-2026-12', source: 'simulated' },
  { id: 'SOIL-01', kind: 'soil', name: 'Soil probe, Liwa date-palm farm (pilot)', coord: [53.78, 23.12], metrics: [['vwc', 'Soil moisture (calibrated)', '%'], ['ec', 'Soil salinity (EC)', 'dS/m']], calibration: 'CAL-SOIL-2026-08', source: 'simulated' },
];

// Small deterministic noise.
const hash = (n) => { const x = Math.sin(n * 12.9898) * 43758.5453; return x - Math.floor(x); };

/** Value of one metric at time t (ms). */
export function valueAt(sensorId, metric, t) {
  const h = (t / 3600e3) % 24; // hour of day (UTC)
  const hl = (h + 4) % 24; // local hour, Gulf Standard Time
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
    case 'hot': return valueAt(sensorId, 'bg', t) + valueAt(sensorId, 'delta', t);
    case 'bg': return 22 + 8 * Math.sin(((hl - 8) / 24) * 2 * Math.PI) + n; // dock deck surface, December
    case 'delta': return Math.max(2, 6 + n * 3 + (hl > 10.5 && hl < 13 ? 34 * Math.exp(-((hl - 11.8) ** 2) / 0.25) : 0)); // a pump running hot late morning
    case 'bodies': return hl < 5 || hl > 19 ? Math.round(1 + 3 * (n + 0.5)) : 0;
    case 'sand': return 21 + 9 * Math.sin(((hl - 8) / 24) * 2 * Math.PI) + n;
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

/** Small-drone limits used for the flight recommendation. */
export const FLIGHT_LIMITS = { windMs: 10, gustMs: 12, careGustMs: 9, dustUgM3: 150, visibilityM: 3000 };
/** Live provider data older than this is not used to clear a flight. */
export const LIVE_MAX_AGE_MIN = 60;

const r1 = (v) => Math.round(v * 10) / 10;
const hhmm = (ms) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dubai', hour: '2-digit', minute: '2-digit' }).format(new Date(ms));

/**
 * THE drone-flight recommendation for the operator: one answer, with its source and time.
 * Only fresh live provider data can say "Good to fly". Replayed scenario data, stale data or
 * missing values never read as safe: they ask for a check before flying.
 * @param {object} d { live, fetchedAt (ms), current: { wind_speed_10m, wind_gusts_10m, visibility }, air: { dust } }
 * @returns {{ tone: 'good'|'warn'|'bad', title, why, source, at, verified }}
 */
export function flightRecommendation(d, nowMs = Date.now()) {
  const c = d?.current ?? null;
  const wind = c?.wind_speed_10m, gust = c?.wind_gusts_10m;
  const at = Number.isFinite(d?.fetchedAt) ? d.fetchedAt : null;
  const L = FLIGHT_LIMITS;
  if (!d?.live) {
    const read = Number.isFinite(wind) && Number.isFinite(gust) ? ` It reads wind ${r1(wind)} m/s, gusts ${r1(gust)} m/s, but that is not today's weather.` : '';
    return { tone: 'warn', title: 'Not verified: check wind on site before flying', why: `The live weather feed is unavailable. Only the replayed scenario station WX-01 is shown.${read}`, source: 'Replay: scenario station WX-01 (not live)', at, verified: false };
  }
  const source = `Live: Open-Meteo forecast model${at ? `, updated ${hhmm(at)}` : ''}`;
  if (!Number.isFinite(wind) || !Number.isFinite(gust)) return { tone: 'warn', title: 'Not verified: check wind on site before flying', why: 'The live feed did not include wind and gusts.', source, at, verified: false };
  if (at === null || nowMs - at > LIVE_MAX_AGE_MIN * 60e3) return { tone: 'warn', title: 'Weather data is out of date: refresh before flying', why: `Last reading ${at === null ? 'has no time' : `is ${Math.round((nowMs - at) / 60e3)} min old`}. Wind ${r1(wind)} m/s, gusts ${r1(gust)} m/s.`, source, at, verified: false };
  const dust = d.air?.dust ?? null, vis = c.visibility ?? null;
  if (gust >= L.gustMs || wind >= L.windMs) return { tone: 'bad', title: 'Hold drone flights', why: `Gusts ${r1(gust)} m/s, wind ${r1(wind)} m/s. Limit here: wind ${L.windMs}, gusts ${L.gustMs}.`, source, at, verified: true };
  if ((dust !== null && dust > L.dustUgM3) || (vis !== null && vis < L.visibilityM)) return { tone: 'warn', title: 'Fly, imagery degraded', why: `Dust ${dust === null ? 'unknown' : `${Math.round(dust)} µg/m³`}, visibility ${vis === null ? 'unknown' : `${Math.round(vis / 100) / 10} km`}. Detections need a re-check.`, source, at, verified: true };
  if (gust >= L.careGustMs) return { tone: 'warn', title: 'Fly with care', why: `Gusts ${r1(gust)} m/s, close to the ${L.gustMs} m/s limit.`, source, at, verified: true };
  const clearAir = dust !== null && vis !== null;
  return { tone: 'good', title: 'Good to fly', why: `Wind ${r1(wind)} m/s, gusts ${r1(gust)} m/s${clearAir ? ', clear air' : ''}.`, source, at, verified: true };
}

/** Decisions the readings feed, each with its rule. */
export function sensorAlerts(nowMs = Date.now()) {
  const out = [];
  const wind = seriesFor(SENSORS[0], 'wind', nowMs).latest.value;
  const gust = seriesFor(SENSORS[0], 'gust', nowMs).latest.value;
  // Replayed station: shown for the scenario, never used to clear or hold a flight.
  // The one drone-flight recommendation is flightRecommendation(), on the weather desk.
  out.push({ tone: 'info', sensor: 'WX-01', title: 'Weather station replay (scenario data)', rule: 'Not today\'s weather and not used for flight decisions. The drone flight recommendation is on the weather desk above.', value: `${wind} m/s, gusts ${gust} m/s` });
  const oil = seriesFor(SENSORS[1], 'oil', nowMs);
  const peak = Math.max(...oil.pts.map((p) => p[1]));
  if (peak > 4) out.push({ tone: 'warn', sensor: 'WQ-01', title: 'Oil-in-water peak near the candidate sheen', rule: 'Fluorescence above 4 ppb in the last 24 h supports sampling; it does not confirm oil on its own.', value: `peak ${peak.toFixed(1)} ppb` });
  for (const id of ['BIN-01', 'BIN-02']) {
    const sn = SENSORS.find((x) => x.id === id);
    const r = seriesFor(sn, 'fill', nowMs).latest;
    if (r.quality === 'stale') out.push({ tone: 'warn', sensor: id, title: `${id} stopped reporting`, rule: 'No reading for more than 30 minutes. Values shown are the last known.', value: `last ${Math.round(r.value)}%` });
    else if (r.value >= 80) out.push({ tone: 'warn', sensor: id, title: `${sn.name} almost full`, rule: 'Empty bins above 80% before wind spreads the litter: a prevention task, not a clean-up.', value: `${Math.round(r.value)}%` });
  }
  const th = seriesFor(SENSORS.find((x) => x.id === 'TH-01'), 'delta', nowMs);
  const thPeak = Math.max(...th.pts.map((p) => p[1]));
  if (thPeak > 25) out.push({ tone: 'warn', sensor: 'TH-01', title: 'Hot spot at the fuel dock in the last 24 h', rule: 'More than 25 °C above the background: check for fire or overheating equipment. A thermal reading alone does not confirm a fire.', value: `peak +${Math.round(thPeak)} °C` });
  const nb = seriesFor(SENSORS.find((x) => x.id === 'TH-02'), 'bodies', nowMs).latest;
  if (nb.value > 0) out.push({ tone: 'info', sensor: 'TH-02', title: 'Warm bodies on the protected shore tonight', rule: 'People, animals or nesting turtles: check the visual view before any action, and keep disturbance low.', value: `${nb.value} now` });
  return out;
}

/**
 * Hour-by-hour planning outlook for drone flights from forecast data (not a clearance:
 * flightRecommendation() on live data is the only verdict). Returns one entry per hour:
 * { time, state: 'ok'|'care'|'hold'|'night', why }.
 */
export function flightOutlook(hourly, n = 24) {
  const L = FLIGHT_LIMITS;
  const out = [];
  const len = Math.min(n, hourly?.time?.length ?? 0);
  for (let i = 0; i < len; i++) {
    const w = hourly.wind_speed_10m?.[i], g = hourly.wind_gusts_10m?.[i], w120 = hourly.wind_speed_120m?.[i];
    const vis = hourly.visibility?.[i], pp = hourly.precipitation_probability?.[i] ?? 0, pr = hourly.precipitation?.[i] ?? 0;
    const day = hourly.is_day?.[i];
    let state = 'ok', why = `Wind ${r1(w)} m/s, gusts ${r1(g)} m/s`;
    if (day === 0) { state = 'night'; why = 'Night'; }
    else if (g >= L.gustMs || w >= L.windMs || w120 >= L.windMs + 4) { state = 'hold'; why = `Gusts ${r1(g)} m/s, wind ${r1(w)} m/s (${r1(w120)} at 120 m)`; }
    else if (pr >= 0.5 || pp >= 60) { state = 'hold'; why = `Rain likely (${pp}%)`; }
    else if ((vis != null && vis < L.visibilityM) || g >= L.careGustMs || pp >= 30) { state = 'care'; why = vis != null && vis < L.visibilityM ? `Visibility ${r1(vis / 1000)} km` : g >= L.careGustMs ? `Gusts ${r1(g)} m/s, near the limit` : `Rain chance ${pp}%`; }
    out.push({ time: hourly.time[i], state, why });
  }
  return out;
}

/**
 * Weather warnings derived from forecast thresholds for crews and flights (not official warnings).
 * p = { hourly, daily }, marine = { hourly? , current? }, air = { current?, hourly? }.
 */
export function weatherWarnings(p, marine = null, air = null, n = 24) {
  const h = p?.hourly ?? {}, out = [];
  const first = (arr, test) => { const len = Math.min(n, arr?.length ?? 0); for (let i = 0; i < len; i++) if (arr[i] != null && test(arr[i], i)) return i; return -1; };
  const when = (i) => (i <= 0 ? 'now' : `from ${String(h.time?.[i] ?? '').slice(11, 16)}`);
  const max = (arr) => Math.max(...(arr ?? []).slice(0, n).filter((v) => v != null), -Infinity);
  const L = FLIGHT_LIMITS;
  let i = first(h.wind_gusts_10m, (g, k) => g >= L.gustMs || (h.wind_speed_10m?.[k] ?? 0) >= L.windMs);
  if (i >= 0) out.push({ level: 'bad', title: 'Strong wind', text: `Gusts up to ${r1(max(h.wind_gusts_10m))} m/s ${when(i)}. Hold drone flights; secure bins and loose litter.` });
  i = first(h.visibility, (v) => v < 1000);
  if (i >= 0) out.push({ level: 'bad', title: 'Fog', text: `Visibility under 1 km ${when(i)}. No flights; drive with care.` });
  else if ((i = first(h.visibility, (v) => v < L.visibilityM)) >= 0) out.push({ level: 'warn', title: 'Poor visibility', text: `Visibility under ${L.visibilityM / 1000} km ${when(i)}. Imagery degraded.` });
  const dustNow = air?.current?.dust, dustMax = max(air?.hourly?.dust);
  if ((dustNow ?? 0) > L.dustUgM3 || dustMax > L.dustUgM3) out.push({ level: 'warn', title: 'Dust', text: `Dust up to ${Math.round(Math.max(dustNow ?? 0, dustMax))} µg/m³. Imagery degraded; masks for crews.` });
  i = first(h.precipitation_probability, (pp, k) => pp >= 50 || (h.precipitation?.[k] ?? 0) >= 1);
  if (i >= 0) out.push({ level: 'warn', title: 'Rain', text: `Rain chance up to ${max(h.precipitation_probability)}% ${when(i)}. Wet sabkha: keep vehicles on tracks.` });
  const tmax = max(h.temperature_2m);
  if (tmax >= 40) out.push({ level: tmax >= 45 ? 'bad' : 'warn', title: 'Heat', text: `Up to ${Math.round(tmax)}°C. Shift outdoor work to early morning; water and shade for crews.` });
  const uv = max(h.uv_index);
  if (uv >= 8) out.push({ level: 'warn', title: 'Very high UV', text: `UV index up to ${r1(uv)} around midday. Cover up and limit exposure.` });
  const wave = Math.max(marine?.current?.wave_height ?? 0, max(marine?.hourly?.wave_height));
  if (wave >= 1.5) out.push({ level: wave >= 2.5 ? 'bad' : 'warn', title: 'Rough sea', text: `Waves up to ${r1(wave)} m. No boat work near the shore.` });
  return out;
}
