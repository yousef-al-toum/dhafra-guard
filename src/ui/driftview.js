// Drift forecast card for Marine Watch: map, time slider, landing warning.

import { html } from './dom.js';
import { createMap } from './map.js';
import { forecastDrift, firstLanding, windFrom } from '../domain/drift.js';
import { valueAt } from '../domain/sensors.js';

let coastPromise = null;
const loadCoast = () => (coastPromise ??= fetch('data/geo/al-mirfa-osm.geojson').then((r) => r.json()).then((g) => {
  const lines = [];
  for (const f of g.features) if (f.properties?.natural === 'coastline') { if (f.geometry.type === 'MultiLineString') lines.push(...f.geometry.coordinates); else lines.push(f.geometry.coordinates); }
  return lines;
}));

export function driftCard(obs) {
  return html`<div class="card"><div class="card-h"><h3>Drift forecast, next 6 hours</h3><span class="meta">Forecast for planning the sampling boat</span></div><div class="card-b">
    <div id="driftMap" class="drift-map" data-lon="${obs.location.coordinates[0]}" data-lat="${obs.location.coordinates[1]}"></div>
    <label class="drift-slide"><span>Hours ahead: <b id="driftH">0</b></span><input id="driftSlider" type="range" min="0" max="24" value="0" step="1" aria-label="Hours ahead, in 15 minute steps"></label>
    <div id="driftInfo" class="drift-info" aria-live="polite"></div>
    <div class="why">Rule of thumb from spill response: a surface film moves at about 3% of the wind speed downwind, plus the tidal current along the coast. Wind from the weather station WX-01 (scenario replay). The shaded circle is the likely spread. Not a measurement.</div>
  </div></div>`;
}

export function mountDrift(el) {
  const start = [Number(el.dataset.lon), Number(el.dataset.lat)];
  const now = Date.now();
  const track = forecastDrift(start, now, 6);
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
    const wind = valueAt('WX-01', 'wind', p.t);
    info.innerHTML = `<b>${p.h === 0 ? 'Now' : `In ${p.h} h`}</b>: ${p.stranded ? 'stranded on the shore, ' : ''}about ${p.spreadM} m across, wind ${wind.toFixed(1)} m/s from ${Math.round(windFrom(p.t))}°. ${landing ? `<span class="warn">May reach the shore after about ${landing.h} h. Sample before then and warn the beach crew.</span>` : '<span class="ok">Stays offshore in the next 6 hours.</span>'}`;
  };
  slider.addEventListener('input', paint);
  paint();
  loadCoast().then((lines) => {
    landing = firstLanding(track, lines);
    if (landing) {
      // Once on the shore the film strands there; it does not keep moving over land.
      const at = track.findIndex((q) => q.t === landing.t);
      for (let j = at + 1; j < track.length; j++) track[j] = { ...track[j], coord: landing.coord, spreadM: landing.spreadM, stranded: true };
    }
    paint();
  }).catch(() => {});
  return map;
}
