// Weather desk for the Sensors screen: live conditions, an animated wind map, rain radar
// and forecast layers, marine and dust readings, and what they mean for drone flights.
// Public, keyless sources: Open-Meteo (forecast, marine, air quality; CC BY 4.0) and
// RainViewer (radar). Base map: Sentinel-2 cloudless 2016 by EOX (CC BY 4.0).
// Offline, the desk falls back to the replayed WX-01 station and says so.

import { html, mount, raw } from './dom.js';
import { valueAt } from '../domain/sensors.js';

const MIRFA = { lat: 24.1, lon: 53.45 };
const BBOX = { w: 51.6, e: 54.9, s: 22.8, n: 24.75 };
const Z = 8;
const LONS = [0, 1, 2, 3, 4, 5].map((i) => +(BBOX.w + (i * (BBOX.e - BBOX.w)) / 5).toFixed(3));
const LATS = [0, 1, 2, 3].map((j) => +(BBOX.s + (j * (BBOX.n - BBOX.s)) / 3).toFixed(3));
const PLACES = [['Al Mirfa', 53.45, 24.1], ['Ruwais', 52.73, 24.11], ['Delma', 52.31, 24.51], ['Sir Bani Yas', 52.6, 24.32], ['Marawah', 53.3, 24.29], ['Madinat Zayed', 53.7, 23.68], ['Ghayathi', 52.8, 23.84], ['Liwa', 53.77, 23.13], ['Abu Dhabi', 54.37, 24.45]];
const TTL = 10 * 60e3;

let cache = null; // { at, data, promise }
const ui = { layer: 'wind', hour: 0, playing: false };
let anim = null;

// ---------- data ----------

async function getJSON(url) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 9000);
  try { const r = await fetch(url, { signal: ctl.signal }); if (!r.ok) throw new Error(r.status); return await r.json(); } finally { clearTimeout(t); }
}

async function fetchLive() {
  const pt = `latitude=${MIRFA.lat}&longitude=${MIRFA.lon}&timezone=Asia%2FDubai`;
  const gridQ = `latitude=${LATS.flatMap((la) => LONS.map(() => la)).join(',')}&longitude=${LATS.flatMap(() => LONS).join(',')}`;
  const [point, grid, marine, air, radar] = await Promise.allSettled([
    getJSON(`https://api.open-meteo.com/v1/forecast?${pt}&wind_speed_unit=ms&forecast_hours=24&forecast_days=5`
      + '&current=temperature_2m,apparent_temperature,relative_humidity_2m,pressure_msl,cloud_cover,weather_code,wind_speed_10m,wind_direction_10m,wind_gusts_10m,precipitation,visibility'
      + '&hourly=temperature_2m,precipitation_probability,precipitation,wind_speed_10m,wind_direction_10m,wind_gusts_10m,weather_code'
      + '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,wind_speed_10m_max,wind_direction_10m_dominant,sunrise,sunset'),
    getJSON(`https://api.open-meteo.com/v1/forecast?${gridQ}&wind_speed_unit=ms&forecast_hours=24&timezone=Asia%2FDubai&hourly=temperature_2m,precipitation,wind_speed_10m,wind_direction_10m,cloud_cover`),
    getJSON(`https://marine-api.open-meteo.com/v1/marine?latitude=24.16&longitude=53.42&timezone=Asia%2FDubai&current=wave_height,wave_direction,wave_period,sea_surface_temperature,ocean_current_velocity,ocean_current_direction`),
    getJSON(`https://air-quality-api.open-meteo.com/v1/air-quality?${pt}&current=us_aqi,pm10,pm2_5,dust`),
    getJSON('https://api.rainviewer.com/public/weather-maps.json'),
  ]);
  if (point.status !== 'fulfilled' || grid.status !== 'fulfilled') throw new Error('forecast unavailable');
  const g = Array.isArray(grid.value) ? grid.value : [grid.value];
  return {
    live: true,
    fetchedAt: Date.now(),
    point: point.value,
    grid: g.map((x) => x.hourly),
    times: g[0].hourly.time,
    marine: marine.status === 'fulfilled' ? marine.value.current : null,
    air: air.status === 'fulfilled' ? air.value.current : null,
    radar: radar.status === 'fulfilled' ? radar.value : null,
  };
}

/** Offline stand-in built from the replayed WX-01 series, clearly labelled. */
function scenarioData() {
  const now = Date.now();
  const hours = Array.from({ length: 24 }, (_, i) => now + i * 3600e3);
  const wind = (t, k = 0) => Math.round((valueAt('WX-01', 'wind', t) + k) * 10) / 10;
  const temp = (t, k = 0) => Math.round((valueAt('WX-01', 'temp', t) + k) * 10) / 10;
  const dir = (t, k = 0) => (315 + 25 * Math.sin(t / 7.2e6) + k) % 360;
  const iso = (t) => new Date(t + 4 * 3600e3).toISOString().slice(0, 16);
  const grid = LATS.flatMap((la, j) => LONS.map((lo, i) => ({
    temperature_2m: hours.map((t) => temp(t, (24.75 - la) * 2.2)),
    precipitation: hours.map(() => 0),
    wind_speed_10m: hours.map((t) => wind(t, (la - 23.5) * 1.5 + (i % 2) * 0.6)),
    wind_direction_10m: hours.map((t) => dir(t, (i - 2.5) * 6 + j * 4)),
    cloud_cover: hours.map(() => 10),
  })));
  const hourly = {
    time: hours.map(iso), temperature_2m: hours.map((t) => temp(t)), precipitation_probability: hours.map(() => 0), precipitation: hours.map(() => 0),
    wind_speed_10m: hours.map((t) => wind(t)), wind_direction_10m: hours.map((t) => dir(t)), wind_gusts_10m: hours.map((t) => Math.round(valueAt('WX-01', 'gust', t) * 10) / 10), weather_code: hours.map(() => 1),
  };
  const days = Array.from({ length: 5 }, (_, d) => now + d * 864e5);
  return {
    live: false, fetchedAt: now, times: hourly.time, grid, marine: null, air: null, radar: null,
    point: {
      current: { temperature_2m: temp(now), apparent_temperature: temp(now, 1), relative_humidity_2m: 62, pressure_msl: 1016, cloud_cover: 10, weather_code: 1, wind_speed_10m: wind(now), wind_direction_10m: Math.round(dir(now)), wind_gusts_10m: Math.round(valueAt('WX-01', 'gust', now) * 10) / 10, precipitation: 0, visibility: 10000 },
      hourly,
      daily: { time: days.map((t) => iso(t).slice(0, 10)), weather_code: days.map(() => 1), temperature_2m_max: days.map(() => 27), temperature_2m_min: days.map(() => 18), precipitation_probability_max: days.map(() => 0), wind_speed_10m_max: days.map(() => 8), wind_direction_10m_dominant: days.map(() => 315), sunrise: [], sunset: [] },
    },
  };
}

function getData() {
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

function flightVerdict(c, air) {
  const wind = c.wind_speed_10m, gust = c.wind_gusts_10m, dust = air?.dust ?? 0, vis = c.visibility ?? 10000;
  if (gust >= 12 || wind >= 10) return { tone: 'bad', title: 'Hold drone flights', why: `Gusts ${r1(gust)} m/s, wind ${r1(wind)} m/s. Limit here: wind 10, gusts 12.` };
  if (dust > 150 || vis < 3000) return { tone: 'warn', title: 'Fly, imagery degraded', why: `Dust ${Math.round(dust)} µg/m³, visibility ${Math.round(vis / 100) / 10} km. Detections need a re-check.` };
  if (gust >= 9) return { tone: 'warn', title: 'Fly with care', why: `Gusts ${r1(gust)} m/s, close to the 12 m/s limit.` };
  return { tone: 'good', title: 'Good to fly', why: `Wind ${r1(wind)} m/s, gusts ${r1(gust)} m/s, clear air.` };
}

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
const EOX = (z, x, y) => `https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/${z}/${y}/${x}.jpg`;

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
function ramp(stops, v) {
  if (v <= stops[0][0]) return stops[0][1];
  for (let i = 1; i < stops.length; i++) if (v <= stops[i][0]) { const [a, ca] = stops[i - 1], [b, cb] = stops[i]; const t = (v - a) / (b - a); return ca.map((c, k) => c + (cb[k] - c) * t); }
  return stops.at(-1)[1];
}

function paintField(canvas, d, layer, hour) {
  const W = 66, H = Math.round((66 * MH) / MW);
  const off = document.createElement('canvas'); off.width = W; off.height = H;
  const c = off.getContext('2d'), img = c.createImageData(W, H);
  const key = layer === 'temp' ? 'temperature_2m' : 'precipitation';
  const f = sampler(d, key, hour);
  const vals = d.grid.map((g) => g[key][hour] ?? 0);
  const [lo, hi] = tempRange(d, hour);
  const tscale = (v) => 14 + ((v - lo) / (hi - lo || 1)) * 22;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const v = f(lonAt((x / W) * MW), latAt((y / H) * MH));
    const col = layer === 'temp' ? [...ramp(TEMP_STOPS, tscale(v)), 0.5] : ramp(RAIN_STOPS, v);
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
    if (layer !== 'temp' && v < 0.1) return;
    const [x, y] = px(lo2, la + 0.12);
    const label = layer === 'temp' ? `${Math.round(v)}°` : `${Math.round(v * 10) / 10} mm`;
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

function hourlyStrip(h) {
  const n = Math.min(24, h.time.length), W = 720, H = 120, pad = 18;
  const temps = h.temperature_2m.slice(0, n);
  const lo = Math.min(...temps) - 1, hi = Math.max(...temps) + 1;
  const x = (i) => pad + (i / (n - 1)) * (W - 2 * pad);
  const y = (t) => 18 + (1 - (t - lo) / (hi - lo || 1)) * 46;
  const line = temps.map((t, i) => `${x(i).toFixed(1)},${y(t).toFixed(1)}`).join(' ');
  let svg = `<svg viewBox="0 0 ${W} ${H}" class="wx-hours" role="img" aria-label="Next 24 hours at Al Mirfa: temperature, rain chance and wind">`;
  svg += `<defs><linearGradient id="wxT" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#F7C84B" stop-opacity=".35"/><stop offset="1" stop-color="#F7C84B" stop-opacity="0"/></linearGradient></defs>`;
  svg += `<polygon points="${x(0)},70 ${line} ${x(n - 1)},70" fill="url(#wxT)"/><polyline points="${line}" fill="none" stroke="#F7C84B" stroke-width="2"/>`;
  for (let i = 0; i < n; i++) {
    const pp = h.precipitation_probability?.[i] ?? 0;
    if (pp > 0) svg += `<rect x="${x(i) - 5}" y="${100 - pp * 0.22}" width="10" height="${pp * 0.22}" rx="2" fill="#4BA3D9" opacity=".8"><title>${pp}% rain chance</title></rect>`;
    if (i % 3 === 0) {
      svg += `<text x="${x(i)}" y="${y(temps[i]) - 6}" text-anchor="middle" class="t">${Math.round(temps[i])}°</text>`;
      svg += `<g transform="translate(${x(i)},84) rotate(${(h.wind_direction_10m[i] + 180) % 360})"><path d="M0 -6l4 7h-3v5h-2v-5h-3z" fill="#9DB3A9"/></g>`;
      svg += `<text x="${x(i)}" y="114" text-anchor="middle" class="h">${i === 0 ? 'Now' : hhmm(h.time[i])}</text>`;
    }
  }
  return raw(svg + '</svg>');
}

function deskHtml(d) {
  const c = d.point.current, h = d.point.hourly, dl = d.point.daily;
  const [cond, ico] = codeInfo(c.weather_code);
  const v = flightVerdict(c, d.air);
  const m = d.marine, a = d.air;
  const aqiTone = a ? (a.us_aqi > 150 ? 'bad' : a.us_aqi > 100 ? 'warn' : 'good') : '';
  const fetched = new Date(d.fetchedAt).toLocaleTimeString('en-GB', { timeZone: 'Asia/Dubai', hour: '2-digit', minute: '2-digit' });
  const radarOk = Boolean(d.radar?.radar?.past?.length);
  const layers = [['wind', 'Wind'], ['rain', 'Rain forecast'], ['radar', 'Rain radar'], ['temp', 'Temperature']];
  return html`
    <div class="wx-top">
      <div class="wx-live ${d.live ? '' : 'off'}"><i></i>${d.live ? 'Live' : 'Offline'}</div>
      <h2>Al Dhafra weather desk</h2>
      <span class="wx-src">${d.live ? html`Open-Meteo, RainViewer · updated ${fetched}` : 'Live feed unreachable: showing replayed station WX-01'}</span>
    </div>
    <div class="wx-now">
      <div class="wx-hero">${wxIcon(ico, 72)}<div><b>${Math.round(c.temperature_2m)}°</b><span>${cond}</span><small>Feels ${Math.round(c.apparent_temperature)}° · Al Mirfa</small></div></div>
      <div class="wx-tile wx-wind"><div class="wx-compass"><span>N</span>${arrow(c.wind_direction_10m, 46, '#7EE0AE')}</div>
        <div><b>${r1(c.wind_speed_10m)}<small> m/s</small></b><span>${cardinal(c.wind_direction_10m)} wind · gusts ${r1(c.wind_gusts_10m)}</span></div></div>
      <div class="wx-tile"><em>Humidity</em><b>${c.relative_humidity_2m}<small>%</small></b><em>Pressure</em><b>${Math.round(c.pressure_msl)}<small> hPa</small></b></div>
      <div class="wx-tile"><em>Waves</em><b>${m ? r1(m.wave_height) : '–'}<small> m</small></b><em>Sea surface</em><b>${m ? r1(m.sea_surface_temperature) : '–'}<small>°C</small></b></div>
      <div class="wx-tile ${aqiTone}"><em>Dust</em><b>${a ? Math.round(a.dust) : '–'}<small> µg/m³</small></b><em>Air quality (US AQI)</em><b>${a ? a.us_aqi : '–'}</b></div>
      <div class="wx-verdict ${v.tone}"><em>Drone flights</em><b>${v.title}</b><span>${v.why}</span></div>
    </div>
    <div class="wx-mapwrap">
      <div class="wx-layers" role="tablist">${layers.map(([k, l]) => html`<button role="tab" data-wx-layer="${k}" aria-selected="${ui.layer === k}" ${k === 'radar' && !radarOk ? 'disabled title="Radar feed unavailable"' : ''}>${l}</button>`)}</div>
      <div class="wx-map" style="aspect-ratio:${MW}/${MH}">
        <div class="wx-base">${raw(tilesHtml(EOX))}</div>
        <div class="wx-radar"></div>
        <canvas class="wx-field" width="${MW}" height="${MH}"></canvas>
        <canvas class="wx-flow" width="${MW}" height="${MH}"></canvas>
        <svg class="wx-places" viewBox="0 0 ${MW} ${MH}" aria-hidden="true">${PLACES.map(([n, lo, la]) => { const [x, y] = px(lo, la); return raw(`<g transform="translate(${x.toFixed(1)},${y.toFixed(1)})"><circle r="${n === 'Al Mirfa' ? 4 : 2.6}" class="${n === 'Al Mirfa' ? 'home' : ''}"/><text x="7" y="4">${n}</text></g>`); })}</svg>
        <div class="wx-legend"></div>
      </div>
      <div class="wx-scrub"><button class="wx-play" data-wx-play aria-label="Play forecast">${ui.playing ? '❚❚' : '▶'}</button>
        <input type="range" min="0" max="${d.times.length - 1}" value="${ui.hour}" data-wx-hour aria-label="Forecast hour"><span class="wx-when"></span></div>
    </div>
    <div class="wx-bottom">
      <div class="wx-panel"><div class="wx-ph">Next 24 hours at Al Mirfa</div>${hourlyStrip(h)}</div>
      <div class="wx-panel"><div class="wx-ph">5 days</div><div class="wx-days">${dl.time.slice(0, 5).map((t, i) => { const [l, k] = codeInfo(dl.weather_code[i]); return html`<div class="wx-day"><span>${i === 0 ? 'Today' : new Date(`${t}T12:00:00+04:00`).toLocaleDateString('en-GB', { weekday: 'short' })}</span>${wxIcon(k, 34)}<b>${Math.round(dl.temperature_2m_max[i])}°</b><em>${Math.round(dl.temperature_2m_min[i])}°</em><small title="${l}">${arrow(dl.wind_direction_10m_dominant[i], 11, '#9DB3A9')} ${Math.round(dl.wind_speed_10m_max[i])} m/s</small>${dl.precipitation_probability_max[i] ? html`<small class="rain">${dl.precipitation_probability_max[i]}% rain</small>` : ''}</div>`; })}</div></div>
    </div>
    <p class="wx-foot">Forecasts are model output, not observations. Sources: Open-Meteo (CC BY 4.0), RainViewer radar, Sentinel-2 cloudless 2016 by EOX IT Services (CC BY 4.0). Only the coordinates of the area are sent.</p>`;
}

function legendHtml(layer, range = [14, 36]) {
  if (layer === 'wind') return '<span><i style="background:#EBF8FF"></i>under 6 m/s</span><span><i style="background:#FFE28C"></i>6 to 10</span><span><i style="background:#FF786E"></i>over 10 (no fly)</span>';
  if (layer === 'temp') { const [lo, hi] = range; return `<span>${lo}°</span><span class="bar" style="background:linear-gradient(90deg,${TEMP_STOPS.map(([, c]) => `rgb(${c})`).join(',')})"></span><span>${hi}°</span>`; }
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
    when.textContent = last ? `Radar ${new Date(last.time * 1000).toLocaleTimeString('en-GB', { timeZone: 'Asia/Dubai', hour: '2-digit', minute: '2-digit' })} · the UAE gets little rain in December; an empty map means no rain` : 'Radar unavailable';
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

let playTimer = null;

/** Called after the Sensors view mounts. */
export function mountWeather() {
  const root = document.getElementById('wx-desk');
  if (!root) return;
  getData().then((d) => {
    if (!root.isConnected) return;
    mount(root, deskHtml(d));
    root.classList.remove('loading');
    paint(root, d);
    root.addEventListener('click', (e) => {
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
    root.querySelector('[data-wx-hour]').addEventListener('input', (e) => { ui.hour = +e.target.value; paint(root, d); });
  });
}

export function weatherDeskShell() {
  return html`<section id="wx-desk" class="wx loading"><div class="wx-top"><div class="wx-live"><i></i>Loading</div><h2>Al Dhafra weather desk</h2></div><div class="wx-skel"></div></section>`;
}
