// Drift forecast card for Marine Watch: map, time slider, landing warning.

import { html } from './dom.js';
import { createMap } from './map.js';
import { forecastDrift, firstLanding } from '../domain/drift.js';

let coastPromise = null;
const loadCoast = () => (coastPromise ??= fetch('data/geo/al-mirfa-osm.geojson').then((r) => r.json()).then((g) => {
  const lines = [];
  for (const f of g.features) if (f.properties?.natural === 'coastline') { if (f.geometry.type === 'MultiLineString') lines.push(...f.geometry.coordinates); else lines.push(f.geometry.coordinates); }
  return lines;
}));

// Live hourly wind (10 m) and surface current for the spot, from the Open-Meteo forecast and marine
// models (no key). Times are requested in UTC. Resolves to null when offline or blocked, so the card
// falls back to the scenario replay and says so.
const cardinal16 = (d) => ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'][Math.round((((d % 360) + 360) % 360) / 22.5) % 16];
async function liveEnv([lon, lat]) {
  const get = async (url) => {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 7000);
    try { const r = await fetch(url, { signal: ctl.signal }); return r.ok ? await r.json() : null; } catch { return null; } finally { clearTimeout(t); }
  };
  const q = `latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}&timezone=GMT&forecast_hours=12`;
  const [w, m] = await Promise.all([
    get(`https://api.open-meteo.com/v1/forecast?${q}&wind_speed_unit=ms&hourly=wind_speed_10m,wind_direction_10m`),
    get(`https://marine-api.open-meteo.com/v1/marine?${q}&hourly=ocean_current_velocity,ocean_current_direction`),
  ]);
  const series = (j, f) => (j?.hourly?.time ?? []).map((tm, i) => f(Date.parse(`${tm}Z`), i, j.hourly)).filter((p) => Object.values(p).every((v) => v != null && !Number.isNaN(v)));
  const wind = series(w, (t, i, h) => ({ t, speedMs: h.wind_speed_10m[i], from: h.wind_direction_10m[i] }));
  // The marine model gives the current in km/h and the direction it flows towards.
  const current = series(m, (t, i, h) => ({ t, speedMs: h.ocean_current_velocity[i] == null ? null : h.ocean_current_velocity[i] / 3.6, towards: h.ocean_current_direction[i] }));
  if (!wind.length && !current.length) return null;
  return { wind, current, at: Date.now() };
}

export function driftCard(obs) {
  return html`<div class="card"><div class="card-h"><h3>Drift forecast, next 6 hours</h3><span class="meta">Forecast for planning the sampling boat</span></div><div class="card-b">
    <div id="driftMap" class="drift-map" data-lon="${obs.location.coordinates[0]}" data-lat="${obs.location.coordinates[1]}"></div>
    <label class="drift-slide"><span>Hours ahead: <b id="driftH">0</b></span><input id="driftSlider" type="range" min="0" max="24" value="0" step="1" aria-label="Hours ahead, in 15 minute steps"></label>
    <div id="driftInfo" class="drift-info" aria-live="polite"></div>
    <div class="why">Rule of thumb from spill response: a surface film moves at about 3% of the wind speed downwind, plus the surface current. Wind and current come from the live hourly forecast for this spot when online (Open-Meteo weather and marine models); offline, from the WX-01 scenario replay and a tidal cycle. No weathering or evaporation. The shaded circle is the likely spread. Not a measurement.</div>
  </div></div>`;
}

export function mountDrift(el) {
  const start = [Number(el.dataset.lon), Number(el.dataset.lat)];
  const now = Date.now();
  let track = forecastDrift(start, now, 6);
  let env = null;
  const map = createMap(el, { center: start, zoom: 13, markers: [] });
  map.fitBounds(track.map((p) => p.coord), 60);
  const slider = document.getElementById('driftSlider');
  const info = document.getElementById('driftInfo');
  let landing = null;
  const paint = () => {
    const i = Number(slider.value);
    const p = track[i];
    document.getElementById('driftH').textContent = (p.h % 1 ? p.h.toFixed(2) : p.h).toString();
    map.setMarkers([
      { id: 'start', coord: start, kind: 'obs', icon: 'oil', tag: 'Seen here', label: 'Where the sheen was seen' },
      { id: 'now', coord: p.coord, kind: 'case', band: 'MEDIUM', icon: 'oil', tag: `+${p.h} h`, label: `Forecast position after ${p.h} hours` },
      ...(landing ? [{ id: 'land', coord: landing.coord, kind: 'case', band: 'HIGH', icon: 'dot', tag: `Shore +${landing.h} h`, label: 'Where it may reach the shore' }] : []),
    ], 'now');
    map.setOverlays({ lines: [{ coords: track.map((q) => q.coord), cls: 'drift' }], circles: [{ coord: p.coord, radiusM: p.spreadM, cls: 'spread' }] });
    const src = p.live?.wind || p.live?.current
      ? `<span class="small muted">Live forecast for this spot (Open-Meteo${p.live.wind ? ' wind' : ''}${p.live.wind && p.live.current ? ' and' : ''}${p.live.current ? ' marine current' : ''}), fetched ${new Date(env.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Dubai' })} GST.${p.live.current ? '' : ' Current: tidal cycle model.'}</span>`
      : '<span class="small muted">Offline: wind from the WX-01 scenario replay and a tidal-cycle current.</span>';
    info.innerHTML = `<b>${p.h === 0 ? 'Now' : `In ${p.h} h`}</b>: ${p.stranded ? 'stranded on the shore, ' : ''}about ${p.spreadM} m across, wind ${p.windMs.toFixed(1)} m/s from the ${cardinal16(p.windFrom)}, current ${(p.curMs * 3.6).toFixed(1)} km/h towards the ${cardinal16(p.curTo)}. ${landing ? `<span class="warn">May reach the shore after about ${landing.h} h. Sample before then and warn the beach crew.</span>` : '<span class="ok">Stays offshore in the next 6 hours.</span>'}<br>${src}`;
  };
  slider.addEventListener('input', paint);
  paint();
  let coastLines = null;
  const strand = () => {
    landing = coastLines ? firstLanding(track, coastLines) : null;
    if (landing) {
      // Once on the shore the film strands there; it does not keep moving over land.
      const at = track.findIndex((q) => q.t === landing.t);
      for (let j = at + 1; j < track.length; j++) track[j] = { ...track[j], coord: landing.coord, spreadM: landing.spreadM, stranded: true };
    }
  };
  liveEnv(start).then((e) => {
    if (!e) return;
    env = e; track = forecastDrift(start, now, 6, env); strand();
    map.fitBounds(track.map((p) => p.coord), 60); paint();
  });
  loadCoast().then((lines) => {
    coastLines = lines; strand();
    paint();
  }).catch(() => {});
  return map;
}
