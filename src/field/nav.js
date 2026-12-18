// In-app navigation for crews: road route on OpenStreetMap data, live position, geofence.
// Works offline once the road file is cached. "Simulate drive" moves along the route for demos
// and indoor testing, and says so wherever the position is shown or logged.

import { createMap } from '../ui/map.js';

/** Height of the route sheet over the map, so the route is framed in the part you can see. */
function sheetInset() {
  const sheet = document.querySelector('.fx-g-sheet');
  const map = document.querySelector('#navMap');
  if (!sheet || !map) return 0;
  return Math.max(0, map.getBoundingClientRect().bottom - sheet.getBoundingClientRect().top);
}
import { buildGraph, route, fenceStatus, fenceRadius, bearing, tripMinutes, minutesOf } from '../domain/route.js';
import { distanceM, travelEstimateMin } from '../domain/geo.js';

let graphPromise = null;
let graphReady = null;
const loadGraph = () => (graphPromise ??= fetch('data/geo/al-mirfa-osm.geojson').then((r) => r.json()).then(buildGraph).then((g) => (graphReady = g)));

const tripCache = new Map();
/**
 * Travel time for a task card, from the same road route the navigation screen uses.
 * Returns { totalMin, driveMin, walkMin, routed: true } once the road data is loaded. Until then
 * (or if it cannot load) it returns a rough straight-line drive estimate marked routed: false,
 * and calls `onReady` when the routed time becomes available.
 */
export function tripEstimate(start, site, onReady) {
  if (graphReady) {
    const key = `${start.join()}>${site.join()}`;
    if (!tripCache.has(key)) tripCache.set(key, tripMinutes(route(graphReady, start, site)));
    const t = tripCache.get(key);
    if (t) return { ...t, routed: true };
  } else {
    loadGraph().then(() => onReady?.()).catch(() => {});
  }
  const m = travelEstimateMin(start, site);
  return { totalMin: m, driveMin: m, walkMin: 0, routed: false };
}

const fmtDist = (m) => (m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m)} m`);
const fmtMin = (s) => `${minutesOf(s)} min`;
const DIRS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
const dirName = (deg) => DIRS[Math.round(deg / 45) % 8];

/** Mounts navigation into `root`. Returns a stop function. */
export function mountNav(root, { start, site, uncertaintyM, siteLabel, byBoat = false, onPosition, onArrive, canArrive }) {
  const mapEl = root.querySelector('#navMap');
  const panel = root.querySelector('#navPanel');
  const radius = fenceRadius(uncertaintyM);
  const map = createMap(mapEl, { center: start, zoom: 14, markers: [] });
  let me = { coord: start, accuracyM: null, source: 'base' };
  let plan = null;
  let watchId = null;
  let simTimer = null;
  let lastSent = 0;
  let wasInside = null;
  let stopped = false;
  let following = false;

  function draw() {
    const markers = [
      { id: 'site', coord: site, kind: 'case', band: 'HIGH', icon: 'case', tag: siteLabel, label: siteLabel },
      { id: 'me', coord: me.coord, kind: 'me', icon: 'dot', tag: me.source === 'simulated' ? 'You (simulated)' : me.source === 'gps' ? 'You' : 'Crew base', label: 'Your position', uncertaintyM: me.accuracyM ?? 0 },
    ];
    map.setMarkers(markers, 'me');
    map.setOverlays({ lines: plan ? [{ coords: plan.coords, cls: 'route' }] : [], circles: [{ coord: site, radiusM: radius, cls: 'fence' }] });
  }

  function remainingAlong() {
    if (!plan) return null;
    // Distance left: from the nearest route point onward.
    let best = 0;
    let bd = Infinity;
    plan.coords.forEach((c, i) => { const d = distanceM(c, me.coord); if (d < bd) { bd = d; best = i; } });
    let m = bd;
    for (let i = best + 1; i < plan.coords.length; i++) m += distanceM(plan.coords[i - 1], plan.coords[i]);
    const next = plan.coords.slice(best + 1).find((c) => distanceM(c, me.coord) > 40) ?? site;
    return { m, offRouteM: bd, next };
  }

  function paint() {
    const f = fenceStatus(me.coord, site, uncertaintyM, me.accuracyM ?? 0);
    const rem = remainingAlong();
    const left = rem ? rem.m : f.distanceM;
    // Same model as the task card: routed drive plus walk; a rough straight-line drive until the route loads.
    const secs = plan ? plan.seconds * (left / Math.max(1, plan.roadM + plan.walkM + plan.accessM)) : travelEstimateMin(me.coord, site) * 60;
    const head = rem ? bearing(me.coord, rem.next) : bearing(me.coord, site);
    const arriveBtn = f.inside && canArrive();
    panel.innerHTML = `
      <div class="nav-top ${f.inside ? 'in' : ''}">
        <div class="nav-arrow" style="transform:rotate(${head.toFixed(0)}deg)" aria-hidden="true"><svg viewBox="0 0 24 24" width="34" height="34"><path d="M12 2 19 21 12 17 5 21z" fill="currentColor"/></svg></div>
        <div class="nav-big"><b>${f.inside ? 'You are at the site' : fmtDist(left)}</b><span>${f.inside ? `Inside the ${radius} m site area · ${f.distanceM} m from the pin` : `About ${fmtMin(secs)}${plan ? '' : ' (rough, until the road route loads)'} · head ${dirName(head)}${rem && rem.offRouteM > 80 ? ' · off route, re-routing' : ''}`}</span></div>
      </div>
      <div class="nav-meta"><span class="nav-pill ${f.inside ? 'ok' : ''}">${f.inside ? 'Inside site area' : 'Outside site area'}</span>
        <span>${me.source === 'simulated' ? 'Simulated drive' : me.source === 'gps' ? `GPS ±${me.accuracyM ?? '?'} m` : 'From crew base'}</span>
        ${plan ? `<span>Route: ${fmtDist(plan.roadM)} drive (${fmtMin(plan.driveSeconds)}) + ${fmtDist(plan.walkM + plan.accessM)} ${byBoat ? 'by boat' : 'on foot'} (${fmtMin(plan.walkSeconds)})</span>` : '<span>Finding a road route…</span>'}</div>
      ${arriveBtn ? '<button type="button" class="fx-btn nav-arrive" data-nav-arrive>Mark arrived</button>' : ''}
      <div class="nav-actions">
        <button type="button" class="fx-btn ghost" data-nav-gps>${watchId !== null ? 'Following your GPS' : 'Use my location'}</button>
        <button type="button" class="fx-btn ghost" data-nav-sim>${simTimer ? 'Stop simulation' : simWanted ? 'Starting…' : 'Simulate drive'}</button>
      </div>`;
    if (f.inside !== wasInside) {
      if (f.inside && wasInside === false) { navigator.vibrate?.([80, 60, 80]); }
      wasInside = f.inside;
    }
    if (rem && rem.offRouteM > 80 && me.source === 'gps') replan();
  }

  function update(coord, accuracyM, source) {
    me = { coord, accuracyM, source };
    const crossed = fenceStatus(coord, site, uncertaintyM, accuracyM ?? 0).inside !== wasInside;
    draw();
    paint();
    if (following) map.setView(coord, Math.max(map.getView().zoom, 16));
    const now = Date.now();
    if (now - lastSent > 8000 || crossed) { lastSent = now; onPosition?.({ coordinates: coord, accuracyM, source }); }
  }

  async function replan() {
    try {
      const g = await loadGraph();
      if (stopped) return;
      plan = route(g, me.coord, site);
      draw();
      if (plan && !following) map.fitBounds(plan.coords, 50, { bottom: sheetInset() });
      paint();
      if (plan && simWanted) { simWanted = false; startSim(); paint(); }
    } catch {
      panel.insertAdjacentHTML('beforeend', '<p class="fx-fine">Road data could not load; showing the straight-line direction.</p>');
    }
  }

  function stopSim() { if (simTimer) { clearInterval(simTimer); simTimer = null; } }
  let simWanted = false;
  function startSim() {
    stopWatch();
    if (!plan) { simWanted = true; return; } // starts as soon as the route is ready
    // Walk the route at about 15x real time: 60 km/h on screen.
    const pts = plan.coords;
    let i = 0;
    let pos = pts[0];
    following = true;
    simTimer = setInterval(() => {
      let step = 250; // metres per tick
      while (step > 0 && i < pts.length - 1) {
        const d = distanceM(pos, pts[i + 1]);
        if (d <= step) { step -= d; pos = pts[++i]; } else { const t = step / d; pos = [pos[0] + (pts[i + 1][0] - pos[0]) * t, pos[1] + (pts[i + 1][1] - pos[1]) * t]; step = 0; }
      }
      update(pos, 5, 'simulated');
      if (i >= pts.length - 1) stopSim();
    }, 900);
  }
  function stopWatch() { if (watchId !== null) { navigator.geolocation.clearWatch(watchId); watchId = null; } }
  function startWatch() {
    stopSim();
    if (!navigator.geolocation) { panel.insertAdjacentHTML('beforeend', '<p class="fx-fine">This browser has no location service. Use Simulate drive to try it.</p>'); return; }
    following = true;
    watchId = navigator.geolocation.watchPosition(
      (p) => update([p.coords.longitude, p.coords.latitude], Math.round(p.coords.accuracy), 'gps'),
      () => { stopWatch(); panel.insertAdjacentHTML('beforeend', '<p class="fx-fine">Location is off or not allowed. Use Simulate drive, or allow location in the browser.</p>'); },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 },
    );
    paint();
  }

  root.addEventListener('click', (e) => {
    if (e.target.closest('[data-nav-sim]')) { if (simTimer) stopSim(); else startSim(); paint(); }
    else if (e.target.closest('[data-nav-gps]')) { if (watchId === null) startWatch(); }
    else if (e.target.closest('[data-nav-arrive]')) onArrive?.({ coordinates: me.coord, accuracyM: me.accuracyM ?? 10, source: me.source });
  });

  draw();
  paint();
  replan();
  return () => { stopped = true; stopSim(); stopWatch(); map.destroy(); };
}
