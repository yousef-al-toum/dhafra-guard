// Al Dhafra weather centre for the Sensors screen: a station network, warnings, full current
// conditions, marine and tide, a 48-hour meteogram, a drone flight-window outlook, a 7-day table
// and an animated map (wind, gusts, rain, radar, temperature, humidity, cloud, pressure).
// Public, keyless sources: Open-Meteo (forecast, marine, air quality; CC BY 4.0) and RainViewer
// (radar). Base map: Sentinel-2 cloudless 2024 by EOX IT Services (CC BY-NC-SA 4.0).
// Offline, the centre falls back to the replayed WX-01 station and says so.

import { html, mount, raw } from './dom.js';
import { valueAt, flightRecommendation, flightOutlook, weatherWarnings, FLIGHT_LIMITS } from '../domain/sensors.js';

const BBOX = { w: 51.6, e: 54.9, s: 22.8, n: 24.75 };
const Z = 8;
const LONS = [0, 1, 2, 3, 4, 5].map((i) => +(BBOX.w + (i * (BBOX.e - BBOX.w)) / 5).toFixed(3));
const LATS = [0, 1, 2, 3].map((j) => +(BBOX.s + (j * (BBOX.n - BBOX.s)) / 3).toFixed(3));
const PLACES = [['Al Mirfa', 53.45, 24.1], ['Ruwais', 52.73, 24.11], ['Delma', 52.31, 24.51], ['Sir Bani Yas', 52.6, 24.32], ['Marawah', 53.3, 24.29], ['Madinat Zayed', 53.7, 23.68], ['Ghayathi', 52.8, 23.84], ['Liwa', 53.77, 23.13], ['Abu Dhabi', 54.37, 24.45]];
// Stations shown in the network table; the first is the operations base.
const SITES = [['Al Mirfa', 24.1, 53.45], ['Ruwais', 24.11, 52.73], ['Madinat Zayed', 23.68, 53.7], ['Liwa', 23.13, 53.77], ['Delma', 24.51, 52.31], ['Sir Bani Yas', 24.32, 52.6]];
const TTL = 10 * 60e3;

let cache = null; // { at, data, promise }
const ui = { layer: 'wind', hour: 0, playing: false, site: 0 };
let anim = null;

// ---------- data ----------

async function getJSON(url) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 9000);
  try { const r = await fetch(url, { signal: ctl.signal }); if (!r.ok) throw new Error(r.status); return await r.json(); } finally { clearTimeout(t); }
}

const CUR = 'temperature_2m,apparent_temperature,relative_humidity_2m,dew_point_2m,pressure_msl,cloud_cover,cloud_cover_low,cloud_cover_mid,cloud_cover_high,weather_code,wind_speed_10m,wind_direction_10m,wind_gusts_10m,precipitation,visibility,uv_index,is_day';
const HRS = 'temperature_2m,dew_point_2m,relative_humidity_2m,apparent_temperature,precipitation_probability,precipitation,pressure_msl,cloud_cover,visibility,wind_speed_10m,wind_speed_80m,wind_speed_120m,wind_direction_10m,wind_gusts_10m,weather_code,uv_index,is_day';
const DLY = 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,wind_speed_10m_max,wind_gusts_10m_max,wind_direction_10m_dominant,uv_index_max,sunrise,sunset,daylight_duration';

async function fetchLive() {
  const sitesQ = `latitude=${SITES.map((x) => x[1]).join(',')}&longitude=${SITES.map((x) => x[2]).join(',')}&timezone=Asia%2FDubai&wind_speed_unit=ms`;
  const gridQ = `latitude=${LATS.flatMap((la) => LONS.map(() => la)).join(',')}&longitude=${LATS.flatMap(() => LONS).join(',')}`;
  const [points, grid, marine, air, radar] = await Promise.allSettled([
    getJSON(`https://api.open-meteo.com/v1/forecast?${sitesQ}&forecast_hours=48&forecast_days=7&current=${CUR}&hourly=${HRS}&daily=${DLY}`),
    getJSON(`https://api.open-meteo.com/v1/forecast?${gridQ}&wind_speed_unit=ms&forecast_hours=24&timezone=Asia%2FDubai&hourly=temperature_2m,precipitation,wind_speed_10m,wind_direction_10m,wind_gusts_10m,cloud_cover,relative_humidity_2m,pressure_msl`),
    getJSON('https://marine-api.open-meteo.com/v1/marine?latitude=24.16&longitude=53.42&timezone=Asia%2FDubai&forecast_hours=48&current=wave_height,wave_direction,wave_period,swell_wave_height,swell_wave_direction,wind_wave_height,sea_surface_temperature,ocean_current_velocity,ocean_current_direction,sea_level_height_msl&hourly=wave_height,sea_level_height_msl'),
    getJSON('https://air-quality-api.open-meteo.com/v1/air-quality?latitude=24.1&longitude=53.45&timezone=Asia%2FDubai&forecast_hours=48&current=us_aqi,pm10,pm2_5,dust,aerosol_optical_depth&hourly=dust,pm10'),
    getJSON('https://api.rainviewer.com/public/weather-maps.json'),
  ]);
  if (points.status !== 'fulfilled' || grid.status !== 'fulfilled') throw new Error('forecast unavailable');
  const g = Array.isArray(grid.value) ? grid.value : [grid.value];
  const pts = Array.isArray(points.value) ? points.value : [points.value];
  return {
    live: true,
    fetchedAt: Date.now(),
    points: pts.map((x) => ({ current: x.current, hourly: x.hourly, daily: x.daily })),
    grid: g.map((x) => x.hourly),
    times: g[0].hourly.time,
    marine: marine.status === 'fulfilled' ? marine.value : null,
    air: air.status === 'fulfilled' ? air.value : null,
    radar: radar.status === 'fulfilled' ? radar.value : null,
  };
}

/** Offline stand-in built from the replayed WX-01 series, clearly labelled. Marine and air are left empty. */
function scenarioData() {
  const now = Date.now();
  const hours = Array.from({ length: 48 }, (_, i) => now + i * 3600e3);
  const wind = (t, k = 0) => Math.round((valueAt('WX-01', 'wind', t) + k) * 10) / 10;
  const temp = (t, k = 0) => Math.round((valueAt('WX-01', 'temp', t) + k) * 10) / 10;
  const gust = (t) => Math.round(valueAt('WX-01', 'gust', t) * 10) / 10;
  const dir = (t, k = 0) => (315 + 25 * Math.sin(t / 7.2e6) + k) % 360;
  const iso = (t) => new Date(t + 4 * 3600e3).toISOString().slice(0, 16);
  const day = (t) => { const h = new Date(t + 4 * 3600e3).getUTCHours(); return h >= 7 && h < 18 ? 1 : 0; };
  const grid = LATS.flatMap((la, j) => LONS.map((lo, i) => ({
    temperature_2m: hours.slice(0, 24).map((t) => temp(t, (24.75 - la) * 2.2)),
    precipitation: hours.slice(0, 24).map(() => 0),
    wind_speed_10m: hours.slice(0, 24).map((t) => wind(t, (la - 23.5) * 1.5 + (i % 2) * 0.6)),
    wind_gusts_10m: hours.slice(0, 24).map((t) => gust(t)),
    wind_direction_10m: hours.slice(0, 24).map((t) => dir(t, (i - 2.5) * 6 + j * 4)),
    cloud_cover: hours.slice(0, 24).map(() => 10),
    relative_humidity_2m: hours.slice(0, 24).map(() => 60),
    pressure_msl: hours.slice(0, 24).map(() => 1016),
  })));
  const hourly = {
    time: hours.map(iso), temperature_2m: hours.map((t) => temp(t)), dew_point_2m: hours.map((t) => temp(t, -9)), relative_humidity_2m: hours.map(() => 62),
    apparent_temperature: hours.map((t) => temp(t, 1)), precipitation_probability: hours.map(() => 0), precipitation: hours.map(() => 0), pressure_msl: hours.map(() => 1016),
    cloud_cover: hours.map(() => 10), visibility: hours.map(() => 10000), wind_speed_10m: hours.map((t) => wind(t)), wind_speed_80m: hours.map((t) => wind(t, 1.5)),
    wind_speed_120m: hours.map((t) => wind(t, 2)), wind_direction_10m: hours.map((t) => dir(t)), wind_gusts_10m: hours.map((t) => gust(t)), weather_code: hours.map(() => 1),
    uv_index: hours.map((t) => (day(t) ? 3 : 0)), is_day: hours.map(day),
  };
  const days = Array.from({ length: 7 }, (_, d) => now + d * 864e5);
  const point = {
    current: { temperature_2m: temp(now), apparent_temperature: temp(now, 1), relative_humidity_2m: 62, dew_point_2m: temp(now, -9), pressure_msl: 1016, cloud_cover: 10, cloud_cover_low: 10, cloud_cover_mid: 0, cloud_cover_high: 0, weather_code: 1, wind_speed_10m: wind(now), wind_direction_10m: Math.round(dir(now)), wind_gusts_10m: gust(now), precipitation: 0, visibility: 10000, uv_index: null, is_day: day(now) },
    hourly,
    daily: { time: days.map((t) => iso(t).slice(0, 10)), weather_code: days.map(() => 1), temperature_2m_max: days.map(() => 27), temperature_2m_min: days.map(() => 18), precipitation_sum: days.map(() => 0), precipitation_probability_max: days.map(() => 0), wind_speed_10m_max: days.map(() => 8), wind_gusts_10m_max: days.map(() => 11), wind_direction_10m_dominant: days.map(() => 315), uv_index_max: days.map(() => null), sunrise: [], sunset: [], daylight_duration: [] },
  };
  return { live: false, fetchedAt: now, times: hourly.time.slice(0, 24), grid, marine: null, air: null, radar: null, points: SITES.map(() => point) };
}

export function getData() {
  if (cache?.data && Date.now() - cache.at < TTL) return Promise.resolve(cache.data);
  if (cache?.promise) return cache.promise;
  const promise = fetchLive().catch(() => scenarioData()).then((data) => { cache = { at: Date.now(), data }; return data; });
  cache = { ...(cache ?? {}), promise };
  return promise;
}

// ---------- small helpers ----------

const CARD = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
const cardinal = (deg) => CARD[Math.round(((deg % 360) + 360) % 360 / 22.5) % 16];
const r1 = (v) => (v == null ? '–' : Math.round(v * 10) / 10);
const hhmm = (s) => s.slice(11, 16);

function codeInfo(c) {
  if (c === 0) return ['Clear', 'sun'];
  if (c <= 2) return [c === 1 ? 'Mainly clear' : 'Partly cloudy', 'partly'];
  if (c === 3) return ['Overcast', 'cloud'];
  if (c === 45 || c === 48) return ['Fog', 'fog'];
  if (c >= 95) return ['Thunderstorm', 'storm'];
  if (c >= 51) return [c >= 80 ? 'Showers' : c >= 61 ? 'Rain' : 'Drizzle', 'rain'];
  return ['Unsettled', 'cloud'];
}

const WX_ICON = {
  sun: '<circle cx="24" cy="24" r="9" fill="#F7C84B"/><g stroke="#F7C84B" stroke-width="3" stroke-linecap="round"><path d="M24 4v5M24 39v5M4 24h5M39 24h5M9.9 9.9l3.5 3.5M34.6 34.6l3.5 3.5M9.9 38.1l3.5-3.5M34.6 13.4l3.5-3.5"/></g>',
  partly: '<circle cx="18" cy="18" r="8" fill="#F7C84B"/><g stroke="#F7C84B" stroke-width="2.6" stroke-linecap="round"><path d="M18 3v4M3 18h4M7.4 7.4l2.8 2.8M28.6 7.4l-2.8 2.8"/></g><path d="M15 38h22a8 8 0 0 0 0-16 11 11 0 0 0-21 3 6.5 6.5 0 0 0-1 13z" fill="#E9EEF2"/>',
  cloud: '<path d="M12 36h24a9 9 0 0 0 0-18 12 12 0 0 0-23 3.5A7.3 7.3 0 0 0 12 36z" fill="#C9D3DB"/>',
  fog: '<path d="M12 26h24a9 9 0 0 0 0-14 12 12 0 0 0-23 2" fill="none" stroke="#C9D3DB" stroke-width="3"/><g stroke="#C9D3DB" stroke-width="3" stroke-linecap="round"><path d="M8 32h32M12 38h24"/></g>',
  rain: '<path d="M12 30h24a9 9 0 0 0 0-18 12 12 0 0 0-23 3.5A7.3 7.3 0 0 0 12 30z" fill="#C9D3DB"/><g stroke="#4BA3D9" stroke-width="3" stroke-linecap="round"><path d="M16 35l-2 6M24 35l-2 6M32 35l-2 6"/></g>',
  storm: '<path d="M12 28h24a9 9 0 0 0 0-18 12 12 0 0 0-23 3.5A7.3 7.3 0 0 0 12 28z" fill="#9AA6B0"/><path d="M25 28l-6 9h6l-3 8 9-11h-6l3-6z" fill="#F7C84B"/>',
};
const wxIcon = (kind, size = 48) => raw(`<svg width="${size}" height="${size}" viewBox="0 0 48 48" aria-hidden="true">${WX_ICON[kind]}</svg>`);
const arrow = (deg, size = 16, color = '#E8F0EC') => raw(`<svg width="${size}" height="${size}" viewBox="0 0 24 24" style="transform:rotate(${(deg + 180) % 360}deg)" aria-hidden="true"><path d="M12 3l5 9h-3.5v9h-3v-9H7z" fill="${color}"/></svg>`);

// ---------- map geometry ----------

function proj(lon, lat) {
  const sc = 256 * 2 ** Z, s = Math.sin((lat * Math.PI) / 180);
  return [((lon + 180) / 360) * sc, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * sc];
}
const [X0, Y0] = proj(BBOX.w, BBOX.n);
const [X1, Y1] = proj(BBOX.e, BBOX.s);
const MW = Math.round(X1 - X0), MH = Math.round(Y1 - Y0);
const px = (lon, lat) => { const [x, y] = proj(lon, lat); return [x - X0, y - Y0]; };
const lonAt = (x) => BBOX.w + (x / MW) * (BBOX.e - BBOX.w);
const latAt = (y) => { const sc = 256 * 2 ** Z; const n = Math.PI - (2 * Math.PI * (y + Y0)) / sc; return (180 / Math.PI) * Math.atan(Math.sinh(n)); };

function tilesHtml(urlFn, z = Z, cls = '') {
  const k = 2 ** (Z - z), out = [];
  for (let tx = Math.floor(X0 / 256 / k); tx <= Math.floor(X1 / 256 / k); tx++) {
    for (let ty = Math.floor(Y0 / 256 / k); ty <= Math.floor(Y1 / 256 / k); ty++) {
      const l = ((tx * 256 * k - X0) / MW) * 100, t = ((ty * 256 * k - Y0) / MH) * 100;
      out.push(`<img class="${cls}" alt="" crossorigin="anonymous" src="${urlFn(z, tx, ty)}" style="left:${l}%;top:${t}%;width:${(256 * k / MW) * 100}%;height:${(256 * k / MH) * 100}%" onerror="this.remove()">`);
    }
  }
  return out.join('');
}
const EOX = (z, x, y) => `https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2024_3857/default/g/${z}/${y}/${x}.jpg`;

/** Bilinear sample of a grid field at fractional grid coordinates. */
function sampler(d, key, hour) {
  const nx = LONS.length, ny = LATS.length;
  const at = (i, j) => d.grid[j * nx + i]?.[key]?.[hour] ?? 0;
  return (lon, lat) => {
    const fx = Math.max(0, Math.min(nx - 1.001, ((lon - BBOX.w) / (BBOX.e - BBOX.w)) * (nx - 1)));
    const fy = Math.max(0, Math.min(ny - 1.001, ((lat - BBOX.s) / (BBOX.n - BBOX.s)) * (ny - 1)));
    const i = Math.floor(fx), j = Math.floor(fy), u = fx - i, v = fy - j;
    return at(i, j) * (1 - u) * (1 - v) + at(i + 1, j) * u * (1 - v) + at(i, j + 1) * (1 - u) * v + at(i + 1, j + 1) * u * v;
  };
}
function windUV(d, hour) {
  const nx = LONS.length;
  const uv = d.grid.map((g) => { const s = g.wind_speed_10m[hour] ?? 0, a = ((g.wind_direction_10m[hour] ?? 0) * Math.PI) / 180; return [-s * Math.sin(a), -s * Math.cos(a)]; });
  const fake = { grid: uv.map(([u, v]) => ({ u: [u], v: [v] })) };
  const su = sampler(fake, 'u', 0), sv = sampler(fake, 'v', 0);
  void nx;
  return (lon, lat) => [su(lon, lat), sv(lon, lat)];
}

const RAIN_STOPS = [[0.1, [120, 190, 255, 0.0]], [0.3, [120, 190, 255, 0.55]], [1, [60, 130, 240, 0.7]], [4, [120, 70, 220, 0.8]], [10, [230, 60, 160, 0.85]]];
const TEMP_STOPS = [[14, [70, 130, 220]], [20, [90, 200, 200]], [25, [240, 220, 110]], [30, [245, 150, 60]], [36, [220, 60, 50]]];
const HUM_STOPS = [[10, [220, 170, 90, 0.45]], [40, [240, 230, 190, 0.3]], [65, [110, 190, 220, 0.45]], [90, [30, 90, 200, 0.6]]];
const CLOUD_STOPS = [[5, [255, 255, 255, 0]], [30, [235, 240, 245, 0.35]], [70, [215, 222, 230, 0.6]], [100, [190, 198, 208, 0.78]]];
const GUST_STOPS = [[4, [120, 200, 170, 0.25]], [8, [240, 220, 110, 0.5]], [12, [245, 130, 70, 0.65]], [16, [210, 50, 80, 0.75]]];
const PRES_STOPS = [[1005, [190, 90, 170, 0.5]], [1012, [120, 150, 220, 0.4]], [1018, [120, 200, 180, 0.4]], [1026, [230, 200, 110, 0.5]]];
// layer: [grid key, stops, label format]
const FIELDS = {
  temp: ['temperature_2m', null, (v) => `${Math.round(v)}°`],
  rain: ['precipitation', RAIN_STOPS, (v) => `${Math.round(v * 10) / 10} mm`],
  humidity: ['relative_humidity_2m', HUM_STOPS, (v) => `${Math.round(v)}%`],
  cloud: ['cloud_cover', CLOUD_STOPS, (v) => `${Math.round(v)}%`],
  gusts: ['wind_gusts_10m', GUST_STOPS, (v) => `${Math.round(v)} m/s`],
  pressure: ['pressure_msl', PRES_STOPS, (v) => `${Math.round(v)}`],
};
function ramp(stops, v) {
  if (v <= stops[0][0]) return stops[0][1];
  for (let i = 1; i < stops.length; i++) if (v <= stops[i][0]) { const [a, ca] = stops[i - 1], [b, cb] = stops[i]; const t = (v - a) / (b - a); return ca.map((c, k) => c + (cb[k] - c) * t); }
  return stops.at(-1)[1];
}

function paintField(canvas, d, layer, hour) {
  const W = 66, H = Math.round((66 * MH) / MW);
  const off = document.createElement('canvas'); off.width = W; off.height = H;
  const c = off.getContext('2d'), img = c.createImageData(W, H);
  const [key, stops, fmt] = FIELDS[layer];
  const f = sampler(d, key, hour);
  const vals = d.grid.map((g) => g[key]?.[hour] ?? 0);
  const [lo, hi] = tempRange(d, hour);
  const tscale = (v) => 14 + ((v - lo) / (hi - lo || 1)) * 22;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const v = f(lonAt((x / W) * MW), latAt((y / H) * MH));
    const col = layer === 'temp' ? [...ramp(TEMP_STOPS, tscale(v)), 0.5] : ramp(stops, v);
    const p = (y * W + x) * 4; img.data[p] = col[0]; img.data[p + 1] = col[1]; img.data[p + 2] = col[2]; img.data[p + 3] = (col[3] ?? 0.4) * 255;
  }
  c.putImageData(img, 0, 0);
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(off, 0, 0, canvas.width, canvas.height);
  // Broadcast-style value labels at the inner grid points.
  ctx.font = '700 13px Segoe UI, system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  LATS.forEach((la, j) => LONS.forEach((lo2, i) => {
    if (i === 0 || i === LONS.length - 1 || j === LATS.length - 1) return;
    const v = vals[j * LONS.length + i];
    if (layer === 'rain' && v < 0.1) return;
    const [x, y] = px(lo2, la + 0.12);
    const label = fmt(v);
    ctx.fillStyle = 'rgba(6,16,23,.72)'; const w = ctx.measureText(label).width + 12;
    ctx.beginPath(); ctx.roundRect(x - w / 2, y - 10, w, 20, 10); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.fillText(label, x, y + 1);
  }));
}
function tempRange(d, hour) {
  const v = d.grid.map((g) => g.temperature_2m[hour] ?? 0);
  return [Math.floor(Math.min(...v)) - 1, Math.ceil(Math.max(...v)) + 1];
}

function startParticles(canvas, d, hour) {
  const ctx = canvas.getContext('2d');
  const uv = windUV(d, hour);
  const N = 1000, P = [];
  const spawn = () => ({ x: Math.random() * MW, y: Math.random() * MH, age: Math.floor(Math.random() * 80) });
  for (let i = 0; i < N; i++) P.push(spawn());
  const token = {};
  anim = token;
  ctx.clearRect(0, 0, MW, MH);
  const step = () => {
    if (anim !== token || !canvas.isConnected) return;
    ctx.globalCompositeOperation = 'destination-in';
    ctx.fillStyle = 'rgba(0,0,0,0.9)'; ctx.fillRect(0, 0, MW, MH);
    ctx.globalCompositeOperation = 'source-over';
    ctx.lineWidth = 1.3;
    for (const p of P) {
      const [u, v] = uv(lonAt(p.x), latAt(p.y));
      const s = Math.hypot(u, v);
      const nx = p.x + u * 0.42, ny = p.y - v * 0.42;
      ctx.strokeStyle = s > 10 ? 'rgba(255,120,110,.9)' : s > 6 ? 'rgba(255,226,140,.85)' : 'rgba(235,248,255,.6)';
      ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(nx, ny); ctx.stroke();
      p.x = nx; p.y = ny; p.age++;
      if (p.age > 90 || p.x < 0 || p.y < 0 || p.x > MW || p.y > MH) Object.assign(p, spawn(), { age: 0 });
    }
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

// ---------- render ----------

const fmtTime = (s) => (s ? s.slice(11, 16) : '–');
const site = (d) => d.points[ui.site] ?? d.points[0];
const hoursLeft = (h) => Math.min(48, h?.time?.length ?? 0);

/** 48-hour meteogram: stacked panels on one time axis (one y-scale per panel, never two). */
const MG = { W: 960, L: 56, R: 16, top: 8 };
const PANELS = [
  { key: 'temp', title: 'Temperature and dew point (°C)', h: 92, series: [['temperature_2m', '#F7C84B', 'Temperature'], ['dew_point_2m', '#6FC3E8', 'Dew point']] },
  { key: 'wind', title: 'Wind (m/s): 10 m, 120 m and gusts', h: 92, series: [['wind_speed_10m', '#7EE0AE', 'Wind 10 m'], ['wind_speed_120m', '#B9A5F5', 'Wind 120 m'], ['wind_gusts_10m', '#FF8A80', 'Gusts']], limits: [[FLIGHT_LIMITS.gustMs, 'gust limit']], arrows: true },
  { key: 'rain', title: 'Rain chance (%) and amount (mm)', h: 64, bars: ['precipitation_probability', '#4BA3D9', 'Rain chance', 100], amount: 'precipitation' },
  { key: 'hum', title: 'Relative humidity (%)', h: 64, series: [['relative_humidity_2m', '#8FB8FF', 'Humidity']], fixed: [0, 100] },
  { key: 'pres', title: 'Pressure (hPa)', h: 64, series: [['pressure_msl', '#D9C38F', 'Pressure']] },
  { key: 'vis', title: 'Visibility (km) and cloud (%)', h: 64, series: [['visibility', '#E8F0EC', 'Visibility', (v) => v / 1000]], cloud: 'cloud_cover' },
];
function meteogram(h) {
  const n = hoursLeft(h);
  if (n < 2) return raw('<p class="small">No hourly forecast.</p>');
  const W = MG.W, iw = W - MG.L - MG.R;
  const x = (i) => MG.L + (i / (n - 1)) * iw;
  let y0 = MG.top, out = '';
  // night shading across all panels
  const total = PANELS.reduce((a, p) => a + p.h + 22, 0) + 18;
  for (let i = 0; i < n; i++) if (h.is_day?.[i] === 0) out += `<rect x="${x(i) - iw / (n - 1) / 2}" y="0" width="${iw / (n - 1)}" height="${total - 18}" fill="rgba(0,0,0,.22)"/>`;
  for (const p of PANELS) {
    const top = y0 + 16, bot = top + p.h;
    out += `<text x="${MG.L}" y="${y0 + 10}" class="mg-t">${p.title}</text>`;
    let lo, hi;
    if (p.bars) { lo = 0; hi = 100; } else {
      const vals = p.series.flatMap(([k, , , tf]) => (h[k] ?? []).slice(0, n).filter((v) => v != null).map((v) => (tf ? tf(v) : v)));
      if (!vals.length) { y0 = bot + 6; continue; }
      [lo, hi] = p.fixed ?? [Math.min(...vals), Math.max(...vals, ...(p.limits ?? []).map((l) => l[0]))];
      const padv = (hi - lo) * 0.12 || 1; if (!p.fixed) { const nonneg = lo >= 0; lo -= padv; hi += padv; if (nonneg) lo = Math.max(0, lo); }
    }
    const y = (v) => bot - ((v - lo) / (hi - lo || 1)) * (bot - top);
    // grid: 3 recessive lines with labels
    for (const t of [lo, (lo + hi) / 2, hi]) out += `<line x1="${MG.L}" x2="${W - MG.R}" y1="${y(t).toFixed(1)}" y2="${y(t).toFixed(1)}" class="mg-g"/><text x="${MG.L - 6}" y="${y(t) + 3}" class="mg-y">${Math.round(t)}</text>`;
    if (p.cloud) for (let i = 0; i < n; i++) { const c = h[p.cloud]?.[i] ?? 0; out += `<rect x="${x(i) - 4}" y="${top}" width="8" height="${p.h}" fill="rgba(200,210,220,${(c / 100) * 0.35})"/>`; }
    if (p.bars) {
      const [k, col] = p.bars;
      for (let i = 0; i < n; i++) { const v = h[k]?.[i] ?? 0; if (v > 0) out += `<rect x="${x(i) - 4}" y="${y(v).toFixed(1)}" width="8" height="${(bot - y(v)).toFixed(1)}" rx="2" fill="${col}" opacity=".85"/>`; }
      for (let i = 0; i < n; i++) { const mm = h[p.amount]?.[i] ?? 0; if (mm >= 0.1) out += `<text x="${x(i)}" y="${top + 9}" class="mg-v" text-anchor="middle">${Math.round(mm * 10) / 10}</text>`; }
    }
    for (const [lv, lab] of p.limits ?? []) out += `<line x1="${MG.L}" x2="${W - MG.R}" y1="${y(lv)}" y2="${y(lv)}" class="mg-lim"/><text x="${W - MG.R - 2}" y="${y(lv) - 3}" class="mg-limt" text-anchor="end">${lab} ${lv}</text>`;
    for (const [k, col, , tf] of p.series ?? []) {
      const pts = (h[k] ?? []).slice(0, n).map((v, i) => (v == null ? null : `${x(i).toFixed(1)},${y(tf ? tf(v) : v).toFixed(1)}`)).filter(Boolean).join(' ');
      out += `<polyline points="${pts}" fill="none" stroke="${col}" stroke-width="2" stroke-linejoin="round"/>`;
    }
    if (p.arrows) for (let i = 0; i < n; i += 3) out += `<g transform="translate(${x(i)},${bot + 9}) rotate(${((h.wind_direction_10m?.[i] ?? 0) + 180) % 360})"><path d="M0 -5l3.5 6h-2.5v4h-2v-4h-2.5z" fill="#9DB3A9"/></g>`;
    // legend for multi-series panels
    if ((p.series?.length ?? 0) > 1) { let lx = W - MG.R; for (const [, col, name] of [...p.series].reverse()) { lx -= name.length * 6 + 22; out += `<g transform="translate(${lx},${y0 + 6})"><rect width="10" height="3" y="1" rx="1.5" fill="${col}"/><text x="14" y="5" class="mg-leg">${name}</text></g>`; } }
    y0 = bot + (p.arrows ? 20 : 8);
  }
  // time axis
  for (let i = 0; i < n; i += 3) out += `<text x="${x(i)}" y="${y0 + 10}" class="mg-x" text-anchor="middle">${i === 0 ? 'Now' : h.time[i].slice(11, 13) === '00' ? h.time[i].slice(5, 10) : fmtTime(h.time[i])}</text>`;
  out += `<line class="mg-cross" x1="0" x2="0" y1="0" y2="${y0}" style="display:none"/><rect class="mg-hit" x="${MG.L}" y="0" width="${iw}" height="${y0}" fill="transparent"/>`;
  return raw(`<svg viewBox="0 0 ${W} ${y0 + 16}" class="wx-mg" role="img" aria-label="48-hour meteogram: temperature, dew point, wind, gusts, rain, humidity, pressure, visibility and cloud">${out}</svg><div class="mg-tip" hidden></div>`);
}

function tideCurve(m) {
  const hh = m?.hourly; const v = hh?.sea_level_height_msl; if (!v?.length) return '';
  const n = Math.min(48, v.length), W = 640, H = 130, L = 30, R = 8, T = 16, B = 22;
  const lo = Math.min(...v.slice(0, n)), hi = Math.max(...v.slice(0, n));
  const x = (i) => L + (i / (n - 1)) * (W - L - R), y = (t) => T + (1 - (t - lo) / (hi - lo || 1)) * (H - T - B);
  const pts = v.slice(0, n).map((t, i) => `${x(i).toFixed(1)},${y(t).toFixed(1)}`).join(' ');
  let s = `<polygon points="${x(0)},${H - B} ${pts} ${x(n - 1)},${H - B}" fill="rgba(75,163,217,.22)"/><polyline points="${pts}" fill="none" stroke="#4BA3D9" stroke-width="2"/>`;
  for (let i = 1; i < n - 1; i++) {
    const hiP = v[i] >= v[i - 1] && v[i] > v[i + 1], loP = v[i] <= v[i - 1] && v[i] < v[i + 1];
    if (hiP || loP) s += `<circle cx="${x(i)}" cy="${y(v[i])}" r="3" fill="${loP ? '#7EE0AE' : '#F7C84B'}"/><text x="${x(i)}" y="${loP ? y(v[i]) + 13 : y(v[i]) - 6}" class="mg-v" text-anchor="middle">${loP ? 'Low' : 'High'} ${fmtTime(hh.time[i])}</text>`;
  }
  for (let i = 0; i < n; i += 6) s += `<text x="${x(i)}" y="${H - 6}" class="mg-x" text-anchor="middle">${i === 0 ? 'Now' : fmtTime(hh.time[i])}</text>`;
  s += `<text x="${L - 4}" y="${y(hi) + 3}" class="mg-y">${hi.toFixed(1)}</text><text x="${L - 4}" y="${y(lo) + 3}" class="mg-y">${lo.toFixed(1)}</text>`;
  return raw(`<svg viewBox="0 0 ${W} ${H}" class="wx-tide" role="img" aria-label="Sea level at Al Mirfa, next 48 hours, with high and low water">${s}</svg>`);
}

function flightStrip(h) {
  const o = flightOutlook(h, 24);
  const word = { ok: 'Fly', care: 'Care', hold: 'Hold', night: 'Night' };
  return html`<div class="wx-fw">${o.map((x, i) => html`<div class="fw-c ${x.state}" title="${fmtTime(x.time)} · ${word[x.state]}: ${x.why}"><span>${i % 2 === 0 ? (i === 0 ? 'Now' : fmtTime(x.time).slice(0, 2)) : ''}</span></div>`)}</div>
    <div class="fw-leg"><span><i class="ok"></i>Within limits</span><span><i class="care"></i>Fly with care</span><span><i class="hold"></i>Hold</span><span><i class="night"></i>Night</span><span class="muted">Planning outlook from the forecast, not a clearance.</span></div>`;
}

function stationTable(d) {
  return html`<table class="wx-st"><thead><tr><th>Station</th><th>Now</th><th>Feels</th><th>Humidity</th><th>Wind</th><th>Gusts</th><th>Today</th><th>Rain</th></tr></thead><tbody>
    ${SITES.map(([name], i) => { const p = d.points[i]; if (!p?.current) return ''; const c = p.current, dl = p.daily; const [cond, ico] = codeInfo(c.weather_code);
    return html`<tr class="${i === ui.site ? 'on' : ''}" data-wx-site="${i}"><td><b>${name}</b>${i === 0 ? html`<em>ops base</em>` : ''}</td><td><span class="st-ico">${wxIcon(ico, 22)}</span>${Math.round(c.temperature_2m)}° <small>${cond}</small></td><td>${Math.round(c.apparent_temperature)}°</td><td>${c.relative_humidity_2m}%</td><td>${arrow(c.wind_direction_10m, 12, '#9DB3A9')} ${r1(c.wind_speed_10m)} m/s ${cardinal(c.wind_direction_10m)}</td><td>${r1(c.wind_gusts_10m)}</td><td>${Math.round(dl.temperature_2m_max[0])}° / ${Math.round(dl.temperature_2m_min[0])}°</td><td>${dl.precipitation_probability_max[0] ?? 0}%</td></tr>`; })}
  </tbody></table>`;
}

function weekTable(dl) {
  return html`<table class="wx-wk"><thead><tr><th>Day</th><th></th><th>High</th><th>Low</th><th>Rain</th><th>Wind max</th><th>Gusts</th><th>UV</th><th>Sunrise</th><th>Sunset</th></tr></thead><tbody>
  ${dl.time.slice(0, 7).map((t, i) => { const [l, k] = codeInfo(dl.weather_code[i]); return html`<tr><td><b>${i === 0 ? 'Today' : new Date(`${t}T12:00:00+04:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}</b></td><td title="${l}">${wxIcon(k, 26)}</td><td class="hi">${Math.round(dl.temperature_2m_max[i])}°</td><td class="lo">${Math.round(dl.temperature_2m_min[i])}°</td><td>${dl.precipitation_probability_max[i] ?? 0}%${dl.precipitation_sum?.[i] ? ` · ${r1(dl.precipitation_sum[i])} mm` : ''}</td><td>${arrow(dl.wind_direction_10m_dominant[i], 11, '#9DB3A9')} ${Math.round(dl.wind_speed_10m_max[i])} m/s</td><td>${dl.wind_gusts_10m_max?.[i] != null ? Math.round(dl.wind_gusts_10m_max[i]) : '–'}</td><td>${dl.uv_index_max?.[i] != null ? r1(dl.uv_index_max[i]) : '–'}</td><td>${fmtTime(dl.sunrise?.[i])}</td><td>${fmtTime(dl.sunset?.[i])}</td></tr>`; })}
  </tbody></table>`;
}

function deskHtml(d) {
  const P = site(d), c = P.current, h = P.hourly, dl = P.daily;
  const siteName = SITES[ui.site]?.[0] ?? 'Al Mirfa';
  const [cond, ico] = codeInfo(c.weather_code);
  // The one operational drone-flight recommendation (Al Mirfa ops base), with its source and time.
  const base = d.points[0];
  const v = flightRecommendation({ live: d.live, fetchedAt: d.fetchedAt, current: base.current, air: d.air?.current ?? null });
  const mc = d.marine?.current, a = d.air?.current;
  const aqiTone = a ? (a.us_aqi > 150 ? 'bad' : a.us_aqi > 100 ? 'warn' : 'good') : '';
  const fetched = new Date(d.fetchedAt).toLocaleTimeString('en-GB', { timeZone: 'Asia/Dubai', hour: '2-digit', minute: '2-digit' });
  const radarOk = Boolean(d.radar?.radar?.past?.length);
  const warns = weatherWarnings(P, ui.site === 0 ? d.marine : null, ui.site === 0 ? d.air : null);
  const n24 = Math.min(24, h.time.length);
  const rain24 = h.precipitation.slice(0, n24).reduce((s2, x) => s2 + (x ?? 0), 0), pmax = Math.max(...h.precipitation_probability.slice(0, n24));
  const p3 = h.pressure_msl?.[3] != null ? h.pressure_msl[3] - h.pressure_msl[0] : null;
  const uvMax = dl.uv_index_max?.[0];
  const sunset = dl.sunset?.[0], sunrise = dl.sunrise?.[0];
  const minsToSunset = sunset ? Math.round((Date.parse(`${sunset}:00+04:00`) - d.fetchedAt) / 60e3) : null;
  const layers = [['wind', 'Wind'], ['gusts', 'Gusts'], ['rain', 'Rain'], ['radar', 'Radar'], ['temp', 'Temperature'], ['humidity', 'Humidity'], ['cloud', 'Cloud'], ['pressure', 'Pressure']];
  return html`
    <div class="wx-top">
      <div class="wx-live ${d.live ? '' : 'off'}"><i></i>${d.live ? 'Live' : 'Offline'}</div>
      <h2>Al Dhafra weather centre</h2>
      <span class="wx-src">${d.live ? html`Open-Meteo models, RainViewer radar · updated ${fetched} UAE` : 'Live feed unreachable: showing replayed station WX-01'}</span>
    </div>
    <div class="wx-sites" role="tablist" aria-label="Station">${SITES.map(([n2], i) => html`<button role="tab" data-wx-site="${i}" aria-selected="${i === ui.site}">${n2}</button>`)}</div>
    <div class="wx-warn">${warns.length ? warns.map((w) => html`<div class="ww ${w.level}"><b>${w.title}</b><span>${w.text}</span></div>`) : html`<div class="ww ok"><b>No weather warnings</b><span>Next 24 hours at ${siteName}: within crew and flight thresholds.</span></div>`}
      <small>Derived from forecast thresholds for crews and flights. Official warnings come from the National Center of Meteorology.</small></div>
    <div class="wx-now">
      <div class="wx-hero">${wxIcon(ico, 76)}<div><b>${Math.round(c.temperature_2m)}°</b><span>${cond}</span><small>Feels ${Math.round(c.apparent_temperature)}° · ${siteName} · H ${Math.round(dl.temperature_2m_max[0])}° L ${Math.round(dl.temperature_2m_min[0])}°</small></div></div>
      <div class="wx-tile wx-wind"><div class="wx-compass"><span>N</span>${arrow(c.wind_direction_10m, 46, '#7EE0AE')}</div>
        <div><b>${r1(c.wind_speed_10m)}<small> m/s</small></b><span>${cardinal(c.wind_direction_10m)} (${Math.round(c.wind_direction_10m)}°) · gusts ${r1(c.wind_gusts_10m)}</span><span>At 80 m ${r1(h.wind_speed_80m?.[0])} · 120 m ${r1(h.wind_speed_120m?.[0])} m/s</span></div></div>
      <div class="wx-tile"><em>Humidity</em><b>${c.relative_humidity_2m}<small>%</small></b><em>Dew point</em><b>${r1(c.dew_point_2m)}<small>°C</small></b></div>
      <div class="wx-tile"><em>Pressure</em><b>${Math.round(c.pressure_msl)}<small> hPa</small></b><em>Next 3 h</em><b class="sm">${p3 == null ? '–' : `${p3 > 0.4 ? 'Rising' : p3 < -0.4 ? 'Falling' : 'Steady'} ${p3 > 0 ? '+' : ''}${r1(p3)}`}</b></div>
      <div class="wx-tile"><em>Visibility</em><b>${c.visibility != null ? r1(c.visibility / 1000) : '–'}<small> km</small></b><em>Cloud low / mid / high</em><b class="sm">${c.cloud_cover_low ?? '–'} / ${c.cloud_cover_mid ?? '–'} / ${c.cloud_cover_high ?? '–'}%</b></div>
      <div class="wx-tile"><em>Rain now</em><b>${r1(c.precipitation)}<small> mm</small></b><em>Next 24 h</em><b class="sm">${r1(rain24)} mm · max ${pmax}%</b></div>
      <div class="wx-tile"><em>UV index</em><b>${c.uv_index != null ? r1(c.uv_index) : '–'}<small>${uvMax != null ? ` max ${r1(uvMax)}` : ''}</small></b><em>Sunrise · sunset</em><b class="sm">${fmtTime(sunrise)} · ${fmtTime(sunset)}${minsToSunset != null && minsToSunset > 0 ? html` <small>(${Math.floor(minsToSunset / 60)} h ${minsToSunset % 60} min of light)</small>` : ''}</b></div>
      <div class="wx-tile ${aqiTone}"><em>Dust · AQI (US)</em><b>${a ? Math.round(a.dust) : '–'}<small> µg/m³</small> · ${a ? a.us_aqi : '–'}</b><em>PM10 · PM2.5 · haze (AOD)</em><b class="sm">${a ? `${Math.round(a.pm10)} · ${Math.round(a.pm2_5)} µg/m³ · ${r1(a.aerosol_optical_depth)}` : '–'}</b></div>
      <div class="wx-verdict ${v.tone}"><em>Drone flights at Al Mirfa · recommendation</em><b>${v.title}</b><span>${v.why}</span><small class="wx-vsrc">${v.source}</small></div>
    </div>
    <div class="wx-panel"><div class="wx-ph">Drone flight window · next 24 hours at ${siteName}</div>${flightStrip(h)}</div>
    <div class="wx-mapwrap">
      <div class="wx-layers" role="tablist">${layers.map(([k, l]) => html`<button role="tab" data-wx-layer="${k}" aria-selected="${ui.layer === k}" ${k === 'radar' && !radarOk ? 'disabled title="Radar feed unavailable"' : ''}>${l}</button>`)}</div>
      <div class="wx-map" style="aspect-ratio:${MW}/${MH}">
        <div class="wx-base">${raw(tilesHtml(EOX))}</div>
        <div class="wx-radar"></div>
        <canvas class="wx-field" width="${MW}" height="${MH}"></canvas>
        <canvas class="wx-flow" width="${MW}" height="${MH}"></canvas>
        <svg class="wx-places" viewBox="0 0 ${MW} ${MH}" aria-hidden="true">${PLACES.map(([n2, lo, la]) => { const [x, y] = px(lo, la); return raw(`<g transform="translate(${x.toFixed(1)},${y.toFixed(1)})"><circle r="${n2 === 'Al Mirfa' ? 4 : 2.6}" class="${n2 === 'Al Mirfa' ? 'home' : ''}"/><text x="7" y="4">${n2}</text></g>`); })}</svg>
        <div class="wx-legend"></div>
      </div>
      <div class="wx-scrub"><button class="wx-play" data-wx-play aria-label="Play forecast">${ui.playing ? '❚❚' : '▶'}</button>
        <input type="range" min="0" max="${d.times.length - 1}" value="${ui.hour}" data-wx-hour aria-label="Forecast hour"><span class="wx-when"></span></div>
    </div>
    <div class="wx-panel wx-mgp"><div class="wx-ph">Meteogram · next 48 hours at ${siteName}</div>${meteogram(h)}</div>
    <div class="wx-bottom">
      <div class="wx-panel"><div class="wx-ph">Sea at Al Mirfa · marine model</div>
        ${mc ? html`<div class="wx-sea">
          <div><em>Waves</em><b>${r1(mc.wave_height)}<small> m</small></b><span>${arrow(mc.wave_direction, 11, '#9DB3A9')} from ${cardinal(mc.wave_direction)} · ${r1(mc.wave_period)} s</span></div>
          <div><em>Swell · wind waves</em><b>${r1(mc.swell_wave_height)} · ${r1(mc.wind_wave_height)}<small> m</small></b></div>
          <div><em>Sea surface</em><b>${r1(mc.sea_surface_temperature)}<small>°C</small></b></div>
          <div><em>Current</em><b>${r1(mc.ocean_current_velocity)}<small> km/h</small></b><span>towards ${cardinal(mc.ocean_current_direction)}</span></div>
          <div><em>Sea level now</em><b>${r1(mc.sea_level_height_msl)}<small> m</small></b><span>vs mean sea level</span></div></div>
          <div class="wx-ph sm">Tide · next 48 hours (plan shore checks and mapping flights at low water)</div>${tideCurve(d.marine)}`
        : html`<p class="small muted">Marine feed unavailable.</p>`}</div>
      <div class="wx-panel"><div class="wx-ph">Station network · now</div>${stationTable(d)}</div>
    </div>
    <div class="wx-panel"><div class="wx-ph">7-day forecast · ${siteName}</div>${weekTable(dl)}</div>
    <p class="wx-foot">Forecasts are model output, not observations; the marine and tide values are modelled, not a tide gauge. Sources: Open-Meteo forecast, marine and air-quality APIs (CC BY 4.0), RainViewer radar, Sentinel-2 cloudless 2024 by EOX IT Services GmbH (contains modified Copernicus Sentinel data 2024, CC BY-NC-SA 4.0). Only the coordinates of the stations are sent.</p>`;
}

function legendHtml(layer, range = [14, 36]) {
  if (layer === 'wind') return '<span><i style="background:#EBF8FF"></i>under 6 m/s</span><span><i style="background:#FFE28C"></i>6 to 10</span><span><i style="background:#FF786E"></i>over 10 (no fly)</span>';
  if (layer === 'temp') { const [lo, hi] = range; return `<span>${lo}°</span><span class="bar" style="background:linear-gradient(90deg,${TEMP_STOPS.map(([, c]) => `rgb(${c})`).join(',')})"></span><span>${hi}°</span>`; }
  const bar = (stops, lo, hi, unit) => `<span>${lo}${unit}</span><span class="bar" style="background:linear-gradient(90deg,${stops.map(([, c]) => `rgba(${c[0]},${c[1]},${c[2]},${Math.max(0.5, c[3] ?? 1)})`).join(',')})"></span><span>${hi}${unit}</span>`;
  if (layer === 'humidity') return bar(HUM_STOPS, 10, 90, '%');
  if (layer === 'cloud') return bar(CLOUD_STOPS, 0, 100, '%');
  if (layer === 'gusts') return bar(GUST_STOPS, 4, 16, ' m/s');
  if (layer === 'pressure') return bar(PRES_STOPS, 1005, 1026, ' hPa');
  return '<span><i style="background:#78BEFF"></i>light</span><span><i style="background:#3C82F0"></i>moderate</span><span><i style="background:#7846DC"></i>heavy</span><span><i style="background:#E63CA0"></i>intense</span>';
}

function radarTiles(d) {
  const frames = d.radar?.radar?.past ?? [];
  const f = frames.at(-1);
  if (!f) return '';
  const url = (z, x, y) => `${d.radar.host}${f.path}/256/${z}/${x}/${y}/2/1_1.png`;
  return tilesHtml(url, 7);
}

function paint(root, d) {
  const field = root.querySelector('.wx-field'), flow = root.querySelector('.wx-flow'), radar = root.querySelector('.wx-radar');
  const when = root.querySelector('.wx-when');
  const t = d.times[ui.hour] ?? '';
  const frames = d.radar?.radar?.past ?? [];
  if (ui.layer === 'radar') {
    const last = frames.at(-1);
    when.textContent = last ? `Radar ${new Date(last.time * 1000).toLocaleTimeString('en-GB', { timeZone: 'Asia/Dubai', hour: '2-digit', minute: '2-digit' })} · an empty map means no rain detected` : 'Radar unavailable';
  } else when.textContent = `${ui.hour === 0 ? 'Now' : `+${ui.hour} h`} · ${t.replace('T', ' ')}`;
  root.querySelector('.wx-scrub input').disabled = ui.layer === 'radar';
  radar.innerHTML = ui.layer === 'radar' ? radarTiles(d) : '';
  root.querySelector('.wx-legend').innerHTML = legendHtml(ui.layer === 'radar' ? 'rain' : ui.layer, tempRange(d, ui.hour));
  for (const b of root.querySelectorAll('[data-wx-layer]')) b.setAttribute('aria-selected', String(b.dataset.wxLayer === ui.layer));
  if (ui.layer === 'wind') { field.getContext('2d').clearRect(0, 0, MW, MH); startParticles(flow, d, ui.hour); return; }
  anim = null; flow.getContext('2d').clearRect(0, 0, MW, MH);
  if (ui.layer === 'radar') { field.getContext('2d').clearRect(0, 0, MW, MH); return; }
  paintField(field, d, ui.layer, ui.hour);
}

/** Hover crosshair and tooltip on the meteogram. */
function wireMeteogram(root, d) {
  const svg = root.querySelector('.wx-mg'), tip = root.querySelector('.mg-tip');
  if (!svg || !tip) return;
  const h = site(d).hourly, n = hoursLeft(h), iw = MG.W - MG.L - MG.R, cross = svg.querySelector('.mg-cross');
  svg.querySelector('.mg-hit').addEventListener('mousemove', (e) => {
    const r = svg.getBoundingClientRect(), sx = ((e.clientX - r.left) / r.width) * MG.W;
    const i = Math.max(0, Math.min(n - 1, Math.round(((sx - MG.L) / iw) * (n - 1))));
    const x = MG.L + (i / (n - 1)) * iw;
    cross.setAttribute('x1', x); cross.setAttribute('x2', x); cross.style.display = '';
    tip.hidden = false;
    tip.innerHTML = `<b>${h.time[i].replace('T', ' ')}</b><span>Temperature ${r1(h.temperature_2m[i])}° · dew point ${r1(h.dew_point_2m?.[i])}°</span><span>Wind ${r1(h.wind_speed_10m[i])} m/s ${cardinal(h.wind_direction_10m[i])} · 120 m ${r1(h.wind_speed_120m?.[i])} · gusts ${r1(h.wind_gusts_10m[i])}</span><span>Rain ${h.precipitation_probability[i] ?? 0}% · ${r1(h.precipitation[i])} mm · humidity ${h.relative_humidity_2m?.[i] ?? '–'}%</span><span>Pressure ${Math.round(h.pressure_msl?.[i] ?? 0)} hPa · visibility ${h.visibility?.[i] != null ? r1(h.visibility[i] / 1000) : '–'} km · cloud ${h.cloud_cover?.[i] ?? '–'}%</span>`;
    const left = ((x / MG.W) * r.width);
    tip.style.left = `${Math.min(r.width - 270, Math.max(0, left + 12))}px`;
  });
  svg.querySelector('.mg-hit').addEventListener('mouseleave', () => { tip.hidden = true; cross.style.display = 'none'; });
}

let playTimer = null;

function render(root, d) {
  mount(root, deskHtml(d));
  root.classList.remove('loading');
  paint(root, d);
  wireMeteogram(root, d);
  root.querySelector('[data-wx-hour]').addEventListener('input', (e) => { ui.hour = +e.target.value; paint(root, d); });
}

/** Called after the Sensors view mounts. */
export function mountWeather() {
  const root = document.getElementById('wx-desk');
  if (!root) return;
  getData().then((d) => {
    if (!root.isConnected) return;
    render(root, d);
    root.addEventListener('click', (e) => {
      const st = e.target.closest('[data-wx-site]');
      if (st) { ui.site = +st.dataset.wxSite; clearInterval(playTimer); ui.playing = false; render(root, d); return; }
      const b = e.target.closest('[data-wx-layer]');
      if (b && !b.disabled) { ui.layer = b.dataset.wxLayer; paint(root, d); return; }
      if (e.target.closest('[data-wx-play]')) {
        ui.playing = !ui.playing;
        e.target.closest('[data-wx-play]').textContent = ui.playing ? '❚❚' : '▶';
        clearInterval(playTimer);
        if (ui.playing) {
          if (ui.layer === 'radar') { ui.layer = 'wind'; }
          playTimer = setInterval(() => {
            if (!root.isConnected) { clearInterval(playTimer); ui.playing = false; return; }
            ui.hour = (ui.hour + 1) % d.times.length;
            root.querySelector('[data-wx-hour]').value = ui.hour; paint(root, d);
          }, 1100);
        }
      }
    });
  });
}

export function weatherDeskShell() {
  return html`<section id="wx-desk" class="wx loading"><div class="wx-top"><div class="wx-live"><i></i>Loading</div><h2>Al Dhafra weather centre</h2></div><div class="wx-skel"></div></section>`;
}
