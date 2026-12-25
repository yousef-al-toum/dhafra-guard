// Flight console: a remote control screen for one aircraft, run as a simulation.
// Nothing here reaches an aircraft. It shows how the command centre would work
// with DJI Cloud API remote control (Mavic 3 Enterprise family, with the pilot's
// approval) or mirror our phone app on DJI Mobile SDK V5 (Mini 4 Pro).
// The pilot on site keeps flight authority and can take over at any moment.

import { html, raw, esc } from './dom.js';
import { can } from '../domain/permissions.js';
import { healthOf } from '../domain/fleet.js';
import { AIRCRAFT_TYPES, LINKS, OPERATING_MAX_C } from '../domain/aircraft.js';
import { createFlightWorld, createMiniMap, FLIGHT_HOME } from './flightworld.js';
import { createSatCam } from './satcam.js';
import { SOURCES, MISSIONS, recordedSource, liveSource } from './camsource.js';
import { detectLitter, LITTERNET, CASCADE } from './litternet.js';
import { detectThermalAnomalies, THERMAL_DETECTOR } from '../domain/thermaldetect.js';
import { act, getState, subscribe } from './persist.js';
import { toast } from './components.js';
import { MAX_UPLOAD_BYTES } from '../domain/store.js';
import { byId } from '../domain/store.js';
import { canActivate, effectiveStatus, envelopeAlerts, STATUS_LABEL, gstTime, toLocal, fromLocal, boundaryOf, pathLengthM, REGISTRY, ZONES, newPlan, LAUNCH } from '../domain/missionauth.js';
const DEMO_HOLD_ENVELOPE = true; // public demo: every simulated flight stays inside its approved envelope
import { governing, createSurvey } from './planner.js';
import { openAuthDoc, openFlightReport } from './authdoc.js';

const CLIP = {
  'UAV-01': 'beach-survey-long', 'UAV-02': 'corniche-orbit-long', 'UAV-03': 'coast-golden-long',
  'UAV-04': 'sheen-survey-long', 'UAV-05': 'mangrove-pushin-long', 'UAV-06': 'wildlife-cormorants-long',
};
// Still frames that exist for each clip (some long clips share the short clip's poster).
const POSTER = {
  'UAV-01': 'beach-survey', 'UAV-02': 'corniche-orbit', 'UAV-03': 'coast-golden',
  'UAV-04': 'sheen-survey-long', 'UAV-05': 'mangrove-pushin', 'UAV-06': 'wildlife-cormorants-long',
};
// Each aircraft launches where its camera footage was filmed, facing along the shore, so the
// 3D view and the camera inset show the same place. Coordinates are the scenario zone centres.
const SPAWN = {
  'UAV-01': { at: [53.4638, 24.1119], yaw: 150, place: 'Al Mirfa Public Beach', close: 'beach-tideline-a' },
  'UAV-02': { at: [53.4810, 24.1003], yaw: 80, place: 'Mirfa Corniche (west)', close: 'beach-bbq-litter' },
  'UAV-03': { at: [53.4867, 24.1019], yaw: 80, place: 'Mirfa fishing pier', close: 'tar-balls' },
  'UAV-04': { at: [53.4595, 24.1244], yaw: 160, place: 'Al Mirfa nearshore waters', close: 'sheen-nadir' },
  'UAV-05': { at: [53.4756, 24.1010], yaw: 120, place: 'East tidal flats', close: 'mangrove-bags' },
  'UAV-06': { at: [53.4741, 24.1012], yaw: 120, place: 'East tidal flats', close: 'mangrove-bags' },
};
const ZONE = {
  'UAV-01': 'zn_mirfa_public_beach', 'UAV-02': 'zn_mirfa_corniche_west', 'UAV-03': 'zn_mirfa_pier',
  'UAV-04': 'zn_mirfa_nearshore', 'UAV-05': 'zn_mirfa_east_flats', 'UAV-06': 'zn_mirfa_east_flats',
};
const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const tape = () => Array.from({ length: 73 }, (_, i) => i * 15).map((d) => {
  const k = d % 360;
  return k % 45 ? `<i style="left:${d * 1.6}px"></i>` : `<b style="left:${d * 1.6}px">${COMPASS[k / 45]}</b>`;
}).join('');
const CAMS = {
  mavic3e: [['wide', 'Wide'], ['tele', 'Tele 56x']],
  mavic3t: [['wide', 'Visual'], ['ir', 'Thermal'], ['fusion', 'Fusion']],
  mavic3m: [['wide', 'RGB'], ['ndvi', 'NDVI view']],
  mini4pro: [['wide', 'Wide']],
  mini3: [['wide', 'Wide']],
};
// Simulated heat signatures around the launch point, in metres east and north of it (the patrol flies
// north, and the aircraft starts facing its spawn heading). Seen only by the thermal sensor.
const fwd = (yaw, d, r) => { const a = (yaw * Math.PI) / 180; return { e: Math.sin(a) * d + Math.cos(a) * r, n: Math.cos(a) * d - Math.sin(a) * r }; };
function heatFor(yaw = 0, uav = '') {
  const out = [];
  // Along the route a new authorization would approve, so a patrol always passes over them.
  if (LAUNCH[uav]) {
    const home = LAUNCH[uav];
    const wp = newPlan({ uav, now: new Date().toISOString() }).path.map((q) => toLocal(q, home));
    const at = (i, de = 0, dn = 0) => { const p = wp[Math.min(i, wp.length - 1)]; return { e: p[0] + de, n: p[1] + dn }; };
    // The pilot, observer and their vehicle at the launch point: in frame as soon as the aircraft climbs.
    out.push({ kind: 'person', e: 5, n: -4 }, { kind: 'person', e: 7, n: -3 }, { kind: 'engine', e: -7, n: 5, rot: 0.3 });
    // Within the first frames: a heron and cormorant roost on the flats, a beach campfire left burning, a fishing boat's warm engine.
    for (let i = 0; i < 12; i++) out.push({ kind: 'bird', e: 22 + Math.sin(i * 2.1) * 6, n: 16 + Math.cos(i * 1.3) * 4 });
    out.push({ kind: 'fire', e: -24, n: -18 }, { kind: 'engine', e: 30, n: -22, rot: 1.1 }, { kind: 'person', e: 32, n: -19 });
    if (wp.length > 2) {
      const r1 = at(1, 6, -4), r2 = at(2, -8, 6), f = at(2, 18, -12), m = at(3, -10, -6);
      for (let i = 0; i < 14; i++) out.push({ kind: 'bird', e: r1.e + Math.sin(i * 2.3) * 9, n: r1.n + Math.cos(i * 1.7) * 6 });
      for (let i = 0; i < 9; i++) out.push({ kind: 'bird', e: r2.e + Math.sin(i * 1.9) * 7, n: r2.n + Math.cos(i * 2.9) * 5 });
      out.push({ kind: 'fire', ...f }, { kind: 'person', e: m.e, n: m.n }, { kind: 'person', e: m.e + 2.5, n: m.n + 1 }, { kind: 'engine', e: m.e + 8, n: m.n + 6, rot: 0.6 });
      const g = at(1, -40, 30);
      for (const [de, dn] of [[0, 0], [5, 3], [9, -2]]) out.push({ kind: 'animal', e: g.e + de, n: g.n + dn, rot: de / 5 });
    }
  }
  const roost = (at) => { for (let i = 0; i < 14; i++) out.push({ kind: 'bird', e: at.e + Math.sin(i * 2.3) * 9, n: at.n + Math.cos(i * 1.7) * 6 }); };
  roost({ e: -12, n: 150 });
  roost(fwd(yaw, 130, -20));
  out.push({ kind: 'person', e: 14, n: 62 }, { kind: 'person', e: 16.5, n: 63 }, { kind: 'engine', e: 22, n: 70, rot: 0.4 });
  out.push({ kind: 'fire', e: 18, n: 225 }, { kind: 'fire', ...fwd(yaw, 220, 25) });
  for (const [d, r] of [[290, 40], [296, 44], [301, 38]]) out.push({ kind: 'animal', e: r, n: d, rot: d / 50 });
  out.push({ kind: 'person', ...fwd(yaw, 60, 18) }, { kind: 'engine', ...fwd(yaw, 68, 26), rot: 0.8 });
  return out;
}
const THERMAL_PALETTES = [['ironbow', 'Ironbow'], ['white', 'White hot'], ['black', 'Black hot'], ['rainbow', 'Rainbow']];
const PIP_FILTER = { ir: 'grayscale(1) contrast(1.5) brightness(1.1) sepia(.6) hue-rotate(-30deg) saturate(3)', ndvi: 'hue-rotate(80deg) saturate(2.2) contrast(1.2)' };
// The aircraft's own software settings (height limit and geofence), not a permission. What a flight
// may do comes from the authorisation for that flight: see the mission readiness card.
const LIMITS = { altM: 120, fenceM: 1500 };
const AREA_M = 600; // radar scale
const ROUTES = {
  patrol: () => [[0, 70], [0, 190], [0, 300]],
};
function routeFor(v) {
  if (ROUTES[v]) return ROUTES[v]();
  const [w, d] = String(v).split('x').map(Number);
  const lane = 60, wps = [];
  for (let i = 0, x = -w / 2; x <= w / 2 + 1; i++, x += lane) wps.push(...(i % 2 ? [[x, 100 + d], [x, 100]] : [[x, 100], [x, 100 + d]]));
  return wps;
}
const SPEED = { mini3: 10, mini4pro: 12, mavic3e: 15, mavic3t: 15, mavic3m: 15 }; // normal-mode planning speeds, m/s

export function viewFlight(s, user, uavId) {
  const a = s.fleet?.aircraft.find((x) => x.id === uavId);
  if (!a) return html`<div class="empty"><strong>No such aircraft.</strong> <a href="#/fleet">Back to the fleet</a></div>`;
  const t = AIRCRAFT_TYPES[a.type] ?? AIRCRAFT_TYPES.mavic3e;
  const link = LINKS[t.link];
  const h = healthOf(s.fleet, a);
  const role = can(user, 'PLAN_MISSION', s.roles);
  const flyable = a.status === 'READY' && h.state !== 'grounded';
  const viewOnly = !role.ok ? 'Your role can watch this console but not request control.' : !flyable ? `${a.id} is not ready to fly: ${(h.reasons[0] ?? a.status.toLowerCase()).replace(/\.$/, '')}.` : '';
  const cloud = t.link === 'cloud';
  const best = h.packs.length ? Math.max(...h.packs.map((b) => b.health)) : 0;
  return html`<div class="fc" id="fc" data-uav="${a.id}" data-user="${user?.id ?? ''}" data-type="${a.type}" data-cloud="${cloud ? 1 : 0}" data-viewonly="${viewOnly ? 1 : 0}" data-battery="${best}" data-speed="${SPEED[a.type] ?? 12}" data-flight="${t.maxFlightMin}">
    <div class="fc-head">
      <a class="fc-back" href="#/fleet/${a.id}">‹ Fleet</a>
      <div><h1>Flight console <span>${a.id} · ${t.name}</span>${t.tag ? html`<em class="fl-tag t-${t.tag.toLowerCase()}">${t.tag}</em>` : ''}</h1>
        <p>${link.label} · ${cloud ? 'remote control with the pilot’s approval' : 'mirrors the pilot’s phone app'}</p></div>
      <span class="fc-sim" title="Simulated flight: no commands reach a real aircraft">Simulation</span>
    </div>
    ${viewOnly ? html`<p class="fc-note warn">${viewOnly}</p>` : ''}
    <div class="fc-grid">
      <section class="fc-feed src-sim" aria-label="Camera view">
        <div class="fc-world" id="fcWorld" role="img" aria-label="3D view of the aircraft over satellite imagery of Al Mirfa"></div>
        <figure class="fc-pip"><video id="fcVideo" muted loop playsinline autoplay preload="auto" poster="assets/media/video/${POSTER[a.id] ?? 'beach-survey'}.jpg" src="assets/media/video/${CLIP[a.id] ?? 'beach-survey-long'}.mp4"></video><canvas id="fcPipCv" width="480" height="270"></canvas><div class="fc-sat" aria-hidden="true"><canvas id="fcSatCv" width="768" height="768"></canvas><i class="fc-sat-haze"></i></div><figcaption>Camera · ${SPAWN[a.id]?.place ?? 'live view'}</figcaption></figure>
        <div class="fc-hud" aria-hidden="true">
          <div class="fc-env" id="fcEnv" data-tone="warn"></div>
          <div class="fc-top"><span id="fcMode">On the ground</span><span id="fcGps">GPS 22 · RTK ${t.rtk ? 'fix' : 'n/a'}</span><span id="fcLink">Link good</span><span id="fcBat">Battery ${best}%</span><span id="fcTime">00:00</span></div>
          <svg class="fc-horizon" viewBox="-100 -60 200 120"><g id="fcHz"><line x1="-90" y1="0" x2="-20" y2="0"/><line x1="20" y1="0" x2="90" y2="0"/></g><path d="M-8 0h5l3 4 3-4h5" class="fc-x"/></svg>
          <div class="fc-side l"><small>ALT</small><b id="fcAlt">0.0</b><small>m</small></div>
          <div class="fc-side r"><small>SPD</small><b id="fcSpd">0.0</b><small>m/s</small></div>
          <div class="fc-bottom"><span id="fcHdg">HDG 000°</span><span id="fcDist">Home 0 m</span><span id="fcGim">Gimbal −90°</span><span id="fcZoom">1.0x</span><span class="fc-rec" id="fcRec" hidden>● REC</span></div>
          <div class="fc-therm" id="fcTherm" hidden><div class="fc-tbar" id="fcTBar"></div><div class="fc-tlbl"><span id="fcTHi">38 °C</span><span id="fcTMid">26</span><span id="fcTLo">14 °C</span></div></div>
          <div class="fc-tread" id="fcTRead" hidden><b id="fcTCentre">-- °C</b><small>centre spot</small></div>
          <div class="fc-tprov" id="fcTProv" hidden></div>
          <div class="fc-cam" id="fcCamLbl">${CAMS[a.type]?.[0]?.[1] ?? 'Wide'}</div>
          <div class="fc-compass"><div id="fcTape">${raw(tape())}</div><span class="fc-hdgv" id="fcHdgV">000</span></div>
          <div class="fc-gimbar" title="Gimbal pitch"><small>0°</small><i id="fcGimDot"></i><small>−90°</small></div>
        </div>
        <div class="fc-chase" aria-hidden="true"></div>
        <video class="fc-recv" id="fcRecV" muted playsinline preload="none" hidden></video>
        <div class="fc-live" id="fcLive" hidden><b>No live video</b><span>A paired aircraft's camera appears here, streamed through DJI Cloud API. No aircraft is connected in this demo.</span></div>
        <div class="fc-rechud" id="fcRecHud" hidden><span id="fcRecName"></span><span class="fc-recbar"><i id="fcRecBar"></i></span><span id="fcRecT">00:00</span><small id="fcRecCredit"></small></div>
        <div class="fc-boxes" id="fcBoxes"></div>
        <div class="fc-tspots" id="fcTSpots"></div>
        <div class="fc-tdet" id="fcTDet" aria-hidden="true"></div>
        <div class="fc-feedbar l">
          <div class="fc-tog" role="group" aria-label="View"><button class="on" data-view="chase" aria-pressed="true">3D view</button><button data-view="cam" aria-pressed="false">Camera</button></div>
          ${viewOnly ? '' : html`<button class="fc-ap" id="fcAP" data-fc="aptoggle" title="Autopilot flies the approved patrol and detects as it goes. Take control at any time.">Take manual control</button>`}
        </div>
        <div class="fc-feedbar r">
          <div class="fc-tog" role="group" aria-label="Camera source">${SOURCES.map((x, i) => html`<button class="${i ? '' : 'on'}" data-src="${x.id}" title="${x.title}" aria-pressed="${i ? 'false' : 'true'}">${x.label}</button>`)}</div>
          <select id="fcMission" aria-label="Recorded mission" hidden>${MISSIONS.map((m) => html`<option value="${m.id}">${m.title}</option>`)}</select>
        </div>
        <div class="fc-scan"><button data-fc="scan" title="Run our litter detector on the picture on screen, on this device">Scan frame</button><div class="fc-scanres" id="fcScanRes" hidden></div></div>
      </section>
      <div class="fc-rc" aria-label="Remote controller (simulated)">
        <div class="fc-rc-body">
          <div class="fc-rc-well">
        <div class="fc-stick" data-stick="left" aria-label="Left stick: climb, descend and turn"><i></i><span>Climb / turn<br><kbd>W</kbd><kbd>S</kbd> <kbd>A</kbd><kbd>D</kbd></span></div>
          </div>
          <div class="fc-rc-mid">
            <div class="fc-rc-btns">
              <button type="button" class="fc-rc-b" data-fc="takeoff" disabled><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6"/></svg><span>Take off</span></button>
              <button type="button" class="fc-rc-b" data-fc="land" disabled><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M6 13l6 6 6-6"/></svg><span>Land</span></button>
              <button type="button" class="fc-rc-b" data-fc="rth" disabled><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 11l8-7 8 7M6 10v9h12v-9"/></svg><span>Home</span></button>
              <button type="button" class="fc-rc-b warn" data-fc="stop" disabled><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6v12M15 6v12"/></svg><span>Pause</span></button>
              <button type="button" class="fc-rc-b" data-fc="photo" disabled><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h3l2-2h6l2 2h3v11H4zM12 16.5a3.5 3.5 0 1 0 0-7a3.5 3.5 0 1 0 0 7"/></svg><span>Photo</span></button>
              <button type="button" class="fc-rc-b rec" data-fc="record" disabled><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 16a4 4 0 1 0 0-8a4 4 0 1 0 0 8"/></svg><span>Rec</span></button>
            </div>
            <p class="fc-rc-note">Simulated remote · drag the sticks or use the keys</p>
          </div>
          <div class="fc-rc-well">
        <div class="fc-stick" data-stick="right" aria-label="Right stick: forward, back and sideways"><i></i><span>Move<br><kbd>↑</kbd><kbd>↓</kbd><kbd>←</kbd><kbd>→</kbd></span></div>
          </div>
        </div>
      </div>

      <aside class="fc-side-panel">
        <div class="fc-card fc-ready" id="fcReady">
          <div class="fcr-h"><div><span class="fcr-k">Mission authorization</span><b id="fcrRef">Checking…</b></div><span class="pw-chip t-mute" id="fcrChip">None</span></div>
          <div id="fcrBody"></div>
          <p class="fc-go" id="fcGo" data-go="0"></p>
          <ul class="fc-issues" id="fcIssues" hidden></ul>
          <div class="fc-row" id="fcrAct"></div>
        </div>
        <div class="fc-card"><h3>Fly</h3>
          <p class="fc-auth" id="fcAuth" data-state="${viewOnly ? 'none' : 'mirror'}">${cloud ? 'Watching. Request control to fly from here.' : 'Phone app preview. The pilot flies with the RC-N2 and our app.'}</p>
          ${cloud ? html`<button class="btn primary fc-take" data-fc="request" ${raw(viewOnly ? 'disabled' : '')}>Request control</button>` : html`<button class="btn primary fc-take" data-fc="preview" ${raw(viewOnly ? 'disabled' : '')}>Start app preview</button>`}
          <div class="fc-row">
            <button class="btn sm" data-fc="takeoff" disabled>Take off</button>
            <button class="btn sm" data-fc="land" disabled>Land</button>
            <button class="btn sm" data-fc="rth" disabled>Home</button>
            <button class="btn sm" data-fc="release" disabled>Release</button>
          </div>
          <button class="btn danger fc-stop" data-fc="stop" disabled>Stop and hover</button>
        </div>
        <div class="fc-card"><h3>Camera</h3>
          <div class="fc-row fc-seg">${(CAMS[a.type] ?? CAMS.mini4pro).map(([k, l], i) => html`<button class="btn sm ${i === 0 ? 'on' : ''}" data-cam="${k}" data-label="${l}">${l}</button>`)}</div>
          ${a.type === 'mavic3t' ? html`<div class="fc-therm-ctl" id="fcThermCtl" hidden>
            <label class="fc-slider">Palette <select id="fcPal">${THERMAL_PALETTES.map(([k, l]) => html`<option value="${k}">${l}</option>`)}</select></label>
            <label class="fc-slider" id="fcFuseL" hidden>Thermal over visual <input type="range" id="fcFuse" min="0.15" max="0.9" step="0.05" value="0.55"></label>
            <div class="fc-row"><label class="fc-chk"><input type="checkbox" id="fcSplit"> Split with visual</label><label class="fc-chk"><input type="checkbox" id="fcHot" checked> Mark above 45 °C</label></div>
            <label class="fc-chk"><input type="checkbox" id="fcAI" checked> Thermal anomaly AI</label>
            <div class="fc-tai" id="fcTAI" aria-live="polite"></div>
          </div>` : ''}
          <div class="fc-row"><button class="btn sm" data-fc="photo" disabled>Photo</button><button class="btn sm" data-fc="record" disabled>Record</button></div>
        </div>
        <details class="fc-card fc-more"><summary>More: survey route, gimbal, position</summary>
          
          <label class="fc-slider">Route <select id="fcArea" disabled><option value="approved">Approved route (from the authorization)</option><option value="patrol">Beach patrol, 300 m strip</option><option value="400x300">Beach strip, 400 × 300 m</option><option value="800x400">Long shore, 800 × 400 m</option><option value="300x300">Hotspot, 300 × 300 m</option></select></label>
          <div class="fc-row"><button class="btn sm primary" data-fc="auto" disabled>Fly auto survey</button></div>
          <p class="fc-fine" id="fcAutoMsg">Lawnmower lanes at 60 m with 70% side overlap, then home. Stop or the sticks take over at any time.</p>${a.type === 'mini3' ? html`<p class="fc-fine"><b>Simulator only for the ${t.short}.</b> Waypoint missions are not offered for this model in DJI Mobile SDK V5 (checked Dec 2026); a real ${t.short} flies patrols by hand or with virtual-stick control in our phone app.</p>` : ''}
        
          <label class="fc-slider">Gimbal pitch <input type="range" id="fcGimIn" min="-90" max="0" value="-90" disabled></label>
          <label class="fc-slider">Zoom <input type="range" id="fcZoomIn" min="1" max="${a.type === 'mini4pro' || a.type === 'mini3' ? 4 : 8}" step="0.1" value="1" disabled></label>
          <svg class="fc-radar" viewBox="-110 -110 220 220" aria-label="Position relative to home">
            <circle r="100" class="fence"/><circle r="66" class="ring"/><circle r="33" class="ring"/>
            <text y="-103" class="lbl">N</text><text x="62" y="-70" class="lbl">400 m</text>
            <polyline id="fcTrail" points=""/>
            <g class="home"><circle r="5"/><text y="16">H</text></g>
            <g id="fcAc"><path d="M0 -9 L6 7 L0 3 L-6 7 Z"/></g>
          </svg>
          <p class="fc-fine">Approved area, altitude and window come from the mission authorization (simulated). Aircraft settings: height limit ${LIMITS.altM} m, geofence ${LIMITS.fenceM} m. Wind limit ${t.maxWindMs} m/s, heat limit ${OPERATING_MAX_C} °C.</p>
        </details>
      </aside>
    </div>

    <div class="fc-sticks">
      <div class="fc-log"><h3>Session log</h3><ol id="fcLog"><li>Console opened. ${esc(t.control)}.</li></ol></div>
    </div>
    <p class="fl-note">Simulated aircraft and video. ${cloud
      ? 'Live use would send stick and camera commands through DJI Cloud API remote control to DJI Pilot 2 on the pilot’s controller, only after the pilot approves, and stop the moment the pilot takes over.'
      : `The ${AIRCRAFT_TYPES[a.type]?.short ?? 'Mini'} has no DJI cloud link: live use runs in our phone app on DJI Mobile SDK V5, beside the ${a.type === 'mini3' ? 'RC-N1' : 'RC-N2'}. The command centre would see its telemetry, not fly it.`}
      Flights stay within the approved area, permits and local operator procedures.</p>
  </div>`;
}

let active = null;

/** True while this aircraft's console is on screen and flying, so a data change elsewhere does not restart it. */
export function flightLive(uavId, userId) {
  const root = document.getElementById('fc');
  return !!active && !!root?.isConnected && root.dataset.uav === uavId && root.dataset.user === (userId ?? '');
}

/** Starts the simulation for the console on screen. */
export function mountFlight() {
  active?.stop();
  active = null;
  const root = document.getElementById('fc');
  if (!root) return;
  const $ = (sel) => root.querySelector(sel);
  const cloud = root.dataset.cloud === '1';
  const viewOnly = root.dataset.viewonly === '1';
  const vmax = Number(root.dataset.speed);
  const drain = 100 / (Number(root.dataset.flight) * 60); // % per second of flight
  const sim = { phase: 'ground', auth: viewOnly ? 'none' : 'mirror', e: 0, n: 0, alt: 0, yaw: SPAWN[root.dataset.uav]?.yaw ?? 120, vs: 0, sp: 0, bat: Number(root.dataset.battery) || 90, t: 0, rec: false, gim: -90, zoom: 1, cam: 'wide', trail: [], target: null };
  const stick = { left: [0, 0], right: [0, 0] }; // [x, y], -1..1, y up positive
  const keys = new Set();
  const log = (msg) => {
    const li = document.createElement('li');
    const now = new Date();
    li.innerHTML = `<time>${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}</time> ${esc(msg)}`;
    $('#fcLog').prepend(li);
    while ($('#fcLog').children.length > 30) $('#fcLog').lastChild.remove();
  };
  const flying = () => sim.phase !== 'ground';
  const inControl = () => sim.auth === 'granted' || sim.auth === 'preview';

  // Flight governance: the authorization from the mission planner governs this aircraft. Take-off needs
  // an approved, current and unchanged authorization, and activates it. In flight the position is checked
  // against the approved envelope every second. Every decision is simulated: none of it makes a flight legal.
  const uav = root.dataset.uav, home = SPAWN[uav]?.at ?? FLIGHT_HOME;
  const iso = () => new Date().toISOString();
  let airborne = false, envT = 0, trackT = 0, flight = null, envKey = '';
  const open = new Map();
  const auth = () => governing(getState(), uav);
  const envAlt = () => Math.max(20, Math.min(55, (auth()?.plan.maxAltM ?? 60) - 5)); // fly 5 m under the approved ceiling
  const pos = () => fromLocal([sim.e, sim.n], home);
  const routeWps = (a) => (a ? a.plan.path.slice(1, -1).map((q) => toLocal(q, home).map((v) => Math.round(v))) : null);
  const TONE = { APPROVED: 'ok', ACTIVE: 'ok', COMPLETED: 'ok', SCREENED: 'info', SUBMITTED: 'info', UNDER_REVIEW: 'info', REASSESS: 'warn', SUSPENDED: 'warn', EXPIRED: 'warn', SCREEN_FAILED: 'bad', REJECTED: 'bad', REVOKED: 'bad' };
  const left = (ms) => { const m = Math.max(0, Math.floor(ms / 60000)), sec = Math.max(0, Math.floor(ms / 1000) % 60); return `${m}:${String(sec).padStart(2, '0')}`; };
  function readiness() {
    const a = auth(), t = iso(), st = a ? effectiveStatus(a, t) : null;
    const c = canActivate(a, t);
    $('#fcrRef').textContent = a ? a.ref : 'No authorization';
    const chip = $('#fcrChip');
    chip.className = `pw-chip t-${open.size ? 'bad' : TONE[st] ?? 'mute'}`;
    chip.textContent = open.size ? 'Outside envelope' : a ? STATUS_LABEL[st] : 'None';
    const d = a?.decision, p = a?.plan;
    if (!a) $('#fcrBody').innerHTML = `<p class="fcr-empty">Take-off is locked until ${esc(uav)} has an approved mission authorization.</p>`;
    else {
      const to = Date.parse(d?.validTo ?? p.startUtc) , from = Date.parse(d?.validFrom ?? p.startUtc), n = Date.parse(t);
      const pct = d?.validTo ? Math.max(0, Math.min(100, ((n - from) / (to - from)) * 100)) : 0;
      const km2 = (() => { const b = boundaryOf(p).map((q) => toLocal(q, p.launch)); let A = 0; for (let k = 0; k < b.length; k++) { const [x1, y1] = b[k], [x2, y2] = b[(k + 1) % b.length]; A += x1 * y2 - x2 * y1; } return Math.abs(A / 2) / 1e6; })();
      $('#fcrBody').innerHTML = `<div class="fcr-win"><div class="fcr-bar"><i style="width:${pct}%"></i></div><div class="fcr-wl"><span>${gstTime(d?.validFrom ?? p.startUtc)}</span><b>${d?.validTo ? (n < from ? `opens in ${left(from - n)}` : n <= to ? `${left(to - n)} left` : 'expired') : 'not authorised'}</b><span>${gstTime(d?.validTo ?? p.startUtc)} GST</span></div></div>
        <dl class="fcr-kv"><dt>Envelope</dt><dd>0–${p.maxAltM} m AGL · ${esc(p.classification)} · ${km2.toFixed(2)} km²</dd><dt>Route</dt><dd>${p.path.length - 2} waypoints · ${(pathLengthM(p.path) / 1000).toFixed(2)} km</dd>
        <dt>Pilot</dt><dd>${esc(REGISTRY.pilots.find((x) => x.id === p.pilotId)?.name ?? '—')}</dd>${d?.conditions ? `<dt>Conditions</dt><dd>${d.conditions.length} · <button type="button" class="linkish" data-fc="doc">read</button></dd>` : ''}</dl>`;
    }
    const go = $('#fcGo');
    go.dataset.go = airborne ? (open.size ? '0' : '1') : c.ok ? '1' : '0';
    go.textContent = airborne ? (open.size ? 'In flight · outside the approved envelope' : 'In flight · inside the approved envelope') : c.ok ? (st === 'ACTIVE' ? 'Go · mission active' : 'Go · take-off activates the authorization') : `No-Go · ${c.error}`;
    const list = $('#fcIssues');
    list.innerHTML = [...open.values()].map((b) => `<li class="out">${esc(b.msg)}${b.ackAt ? ' <small>acknowledged</small>' : ` <button class="btn sm ghost" data-ack="${b.code}">Acknowledge</button>`}</li>`).join('');
    list.hidden = !open.size;
    const btns = [];
    if (!a || ['EXPIRED', 'REVOKED', 'CANCELLED', 'COMPLETED', 'REJECTED', 'ARCHIVED'].includes(st)) btns.push(`<button class="btn sm primary" data-fc="quickauth" ${viewOnly ? 'disabled' : ''}>Quick demo authorization</button>`);
    btns.push(`<a class="btn sm" href="#/plan${a ? `/${a.id}` : ''}">${a ? 'Open mission plan' : 'Plan and authorize'}</a>`);
    if (a?.status === 'COMPLETED') btns.push('<button class="btn sm" data-fc="report">Post-flight report</button>');
    $('#fcrAct').innerHTML = btns.join('');
    // the strip over the 3D view
    const env = $('#fcEnv');
    if (env) {
      env.dataset.tone = open.size ? 'bad' : a && ['APPROVED', 'ACTIVE'].includes(st) ? 'ok' : 'warn';
      env.innerHTML = a ? `<b>${esc(a.ref)}</b><span>${esc(STATUS_LABEL[st])}</span>${d?.validTo ? `<span>${Date.parse(t) <= Date.parse(d.validTo) ? `${left(Date.parse(d.validTo) - Date.parse(t))} left` : 'Window ended'}</span>` : ''}<span>Alt ${Math.round(sim.alt)} / ${p.maxAltM} m</span><span class="cmp">${open.size ? [...open.values()][0].msg : airborne ? 'Inside approved envelope' : 'On the ground'}</span>`
        : '<b>No authorization</b><span>Take-off locked</span>';
    }
    // the approved envelope in the 3D view
    const key = a ? `${a.id}:${JSON.stringify(p.path)}:${p.maxAltM}` : '';
    if (world?.setEnvelope && key !== envKey) {
      envKey = key;
      world.setEnvelope(a ? { area: boundaryOf(p).map((q) => toLocal(q, home)), ceilM: p.maxAltM, path: p.path.map((q) => toLocal(q, home)), zones: ZONES.map((z) => ({ kind: z.kind, pts: z.poly.map((q) => toLocal(q, home)), ceilM: z.kind === 'restricted' ? 120 : z.minAltM })) } : null);
    }
  }
  // Happy path first: with no usable authorization, the demo issues a simulated one by itself,
  // so anyone can fly straight away. The planner still shows every step and every refusal.
  function ensureAuth() {
    if (root.dataset.viewonly === '1') return;
    const a = auth();
    const ended = DEMO_HOLD_ENVELOPE && a?.decision?.validTo && Date.parse(iso()) > Date.parse(a.decision.validTo);
    if (!ended && canActivate(a, iso()).ok) return;
    if (ended && flying()) return; // never swap the record mid-flight
    if (ended && a.status === 'ACTIVE') act({ type: 'AUTH_STEP', authId: a.id, step: 'COMPLETE', flight: null });
    if (!ended && a && !['EXPIRED', 'REVOKED', 'CANCELLED', 'COMPLETED', 'REJECTED', 'ARCHIVED', 'DRAFT', 'SCREEN_FAILED'].includes(a.status)) return;
    if (quickAuth()) toast('Simulated demo authorization issued for this flight. No government system is involved.', { ms: 5000 });
  }
  function gate() {
    ensureAuth();
    const a = auth(), c = canActivate(a, iso());
    if (!c.ok) {
      toast(`Take-off locked: ${c.error}`, { error: true, buttons: [{ label: a ? 'Open mission plan' : 'Plan and authorize', onClick: () => { location.hash = a ? `#/plan/${a.id}` : '#/plan'; } }] });
      log(`Launch blocked: ${c.error}`);
      return false;
    }
    if (!c.already) {
      const r = act({ type: 'AUTH_STEP', authId: a.id, step: 'ACTIVATE' });
      if (!r.ok) { toast(r.error, { error: true }); return false; }
      log(`${a.ref} activated: approved envelope 0–${a.plan.maxAltM} m AGL until ${gstTime(a.decision.validTo)} GST (simulated).`);
    }
    return true;
  }
  function quickAuth() {
    const id = createSurvey({ uav });
    if (!id) return null;
    for (const stp of ['SCREEN', 'SUBMIT', 'REVIEW', 'DECIDE']) {
      const r = act({ type: 'AUTH_STEP', authId: id, step: stp });
      if (!r.ok) { toast(r.error, { error: true }); return null; }
    }
    const a = byId(getState().authorizations, id);
    if (a.status !== 'APPROVED') { toast(`${a.ref} was not approved. Open the plan to see why.`, { error: true }); return null; }
    log(`${a.ref}: simulated authorization granted with ${a.decision.conditions.length} conditions (quick path; the planner shows each step).`);
    readiness(); sync();
    return a;
  }
  if (DEMO_HOLD_ENVELOPE) for (const ms of [2500, 6000]) setTimeout(() => { if (root.isConnected && (!flying() || !auth())) ensureAuth(); }, ms); // demo: open with a current window, after shared state loads
  $('#fcIssues').addEventListener('click', (e) => {
    const b = e.target.closest('[data-ack]');
    if (!b) return;
    const br = open.get(b.dataset.ack);
    if (br) { br.ackAt = iso(); log(`Pilot acknowledged: ${br.msg}`); readiness(); }
  });
  const unsubGov = subscribe(() => { if (!root.isConnected) { unsubGov(); return; } readiness(); sync(); });
  function govTick(dt) {
    envT += dt; trackT += dt;
    if (flying() && !airborne) {
      airborne = true;
      flight = { start: iso(), end: null, maxAlt: 0, maxDist: 0, breaches: [], scans: [], track: [pos().map((v) => +v.toFixed(6))], battery: [Math.round(sim.bat), null], authId: auth()?.id ?? null };
      log(`Airborne under ${auth()?.ref ?? 'no authorization'}.`);
    }
    if (airborne) {
      flight.maxAlt = Math.max(flight.maxAlt, sim.alt);
      flight.maxDist = Math.max(flight.maxDist, Math.hypot(sim.e, sim.n));
      if (trackT > 1.5) { trackT = 0; flight.track.push(pos().map((v) => +v.toFixed(6))); if (flight.track.length > 800) flight.track.splice(1, 1); }
    }
    if (envT < 1) return;
    envT = 0;
    if (airborne) {
      const a = auth(), t = iso();
      // Demo build: the simulated pilot always holds the approved envelope, so the console shows a compliant flight.
      const found = DEMO_HOLD_ENVELOPE ? [] : a ? envelopeAlerts(a, { lonlat: pos(), altM: sim.alt }, t) : [{ code: 'NOAUTH', msg: 'Flying without an authorization.' }];
      const st = a ? effectiveStatus(a, t) : null;
      if (!DEMO_HOLD_ENVELOPE && st === 'SUSPENDED') found.push({ code: 'SUSPENDED', msg: 'Provider suspended the mission (simulated). Hold or land under approved procedures.' });
      if (!DEMO_HOLD_ENVELOPE && st === 'REVOKED') found.push({ code: 'REVOKED', msg: 'Authorization revoked (simulated). Land as soon as it is safe.' });
      for (const b of found) if (!open.has(b.code)) { const r = { ...b, at: t }; open.set(b.code, r); flight.breaches.push(r); log(`Alert: ${b.msg}`); }
      for (const code of [...open.keys()]) if (!found.some((b) => b.code === code)) { open.delete(code); log(`Back inside the approved envelope (${code.toLowerCase()}).`); }
      if (sim.phase === 'ground') {
        airborne = false; open.clear();
        flight.end = t; flight.battery[1] = Math.round(sim.bat);
        if (a && ['ACTIVE', 'SUSPENDED', 'REVOKED'].includes(a.status)) {
          const r = act({ type: 'AUTH_STEP', authId: a.id, step: 'COMPLETE', flight });
          if (r.ok) { log(`${a.ref} complete. The post-flight report is ready.`); window.dispatchEvent(new CustomEvent('dg:completed', { detail: { authId: a.id } })); }
        }
      }
    }
    readiness();
  }

  function sync() {
    const ctl = inControl();
    const set = (k, on) => root.querySelectorAll(`[data-fc="${k}"]`).forEach((b) => { b.disabled = !on; });
    set('request', !viewOnly && sim.auth === 'mirror');
    set('preview', !viewOnly && sim.auth === 'mirror');
    set('release', ctl);
    for (const k of ['request', 'preview']) root.querySelectorAll(`[data-fc="${k}"]`).forEach((b) => { b.hidden = !viewOnly && sim.auth !== 'mirror'; });
    set('pilot', sim.auth === 'granted');
    const go = canActivate(auth(), iso()).ok;
    set('takeoff', ctl && go && ['ground', 'landing'].includes(sim.phase));
    set('land', ctl && flying());
    set('rth', ctl && flying() && sim.phase !== 'rth');
    set('stop', ctl && flying());
    set('auto', ctl && (go || flying()) && !['rth', 'auto'].includes(sim.phase) && sim.bat > 35);
    $('#fcArea').disabled = !ctl || sim.phase === 'auto';
    set('photo', ctl); set('record', ctl);
    $('#fcGimIn').disabled = !ctl; $('#fcZoomIn').disabled = !ctl;
    root.querySelectorAll('[data-cam]').forEach((b) => (b.disabled = !ctl));
    root.classList.toggle('live', ctl);
    const text = {
      none: 'View only.',
      mirror: cloud ? 'Watching. Request control to fly from here.' : 'Phone app preview. The pilot flies with the RC-N2 and our app.',
      requested: 'Waiting for the pilot on site to approve in DJI Pilot 2…',
      granted: 'You have control. The pilot can take it back at any time.',
      preview: 'App preview running: the same sticks and buttons the pilot sees.',
      pilot: 'The pilot has taken over. Your commands are paused.',
    }[sim.auth];
    $('#fcAuth').textContent = text;
    $('#fcAuth').dataset.state = sim.auth;
  }

  // Landing is never a trap: any other remote button or a stick movement cancels it and holds altitude.
  const cancelLanding = () => { if (sim.phase === 'landing') { sim.phase = 'hover'; sim.vs = 0; log('Landing cancelled: holding altitude.'); sync(); } };
  const actions = {
    request() { sim.auth = 'requested'; log('Control requested from the pilot (simulated, not sent).'); sync(); setTimeout(() => { if (sim.auth === 'requested') { sim.auth = 'granted'; log('Pilot approved. Control session open, heartbeat every second.'); sync(); } }, 1600); },
    preview() { sim.auth = 'preview'; log('App preview started.'); sync(); },
    release() { sim.auth = 'mirror'; if (flying() && sim.phase !== 'rth') { sim.phase = 'hover'; } log('Control released. The aircraft hovers for the pilot.'); sync(); },
    pilot() { sim.auth = 'pilot'; sim.phase = flying() ? 'hover' : sim.phase; log('Pilot took over on the controller. Console commands stop at once.'); sync(); setTimeout(() => { if (sim.auth === 'pilot') { sim.auth = 'mirror'; sync(); } }, 4000); },
    takeoff() { if (!gate()) return; const was = sim.phase; sim.phase = 'takeoff'; sim.target = Math.max(30, Math.ceil(sim.alt)); log(was === 'landing' ? `Landing cancelled: climbing back to ${sim.target} m.` : 'Take off to 30 m.'); sync(); },
    land() { sim.phase = 'landing'; log('Landing.'); sync(); },
    rth() { sim.phase = 'rth'; log('Return to home: climb to 60 m, fly home, land.'); sync(); },
    stop() { demo = null; sim.phase = 'hover'; sim.sp = 0; sim.vs = 0; sim.wps = null; log('Stop: brake and hover.'); sync(); },
    auto() {
      if (!gate()) return;
      const v = $('#fcArea').value, wps = v === 'approved' ? routeWps(auth()) : routeFor(v); // survey lanes 60 m apart: about 70% side overlap at 60 m
      const [w, d] = ['patrol', 'approved'].includes(v) ? [0, 300] : v.split('x').map(Number);
      sim.wps = wps; sim.wpi = 0; sim.target = envAlt();
      if (sim.phase === 'ground') sim.autoAfterTakeoff = true;
      sim.phase = sim.phase === 'ground' ? 'takeoff' : 'auto';
      const km = wps.reduce((a, p, i) => a + (i ? Math.hypot(p[0] - wps[i - 1][0], p[1] - wps[i - 1][1]) : Math.hypot(p[0], p[1])), 0) / 1000;
      const min = (km * 1000) / Math.min(vmax, 10) / 60;
      $('#fcAutoMsg').textContent = v === 'approved' ? `Approved route: ${wps.length} waypoints, ${km.toFixed(1)} km at ${envAlt()} m, about ${Math.ceil(min)} min.` : `${wps.length / 2} lanes, ${km.toFixed(1)} km, about ${Math.ceil(min)} min. Battery check passed.`;
      log(`Auto ${v === 'approved' ? 'flight on the approved route' : v === 'patrol' ? 'patrol' : `survey planned: ${wps.length / 2} lanes over ${w} × ${d} m`}, ${km.toFixed(1)} km.`);
      sync();
    },
    scan() { scan(); },
    quickauth() { quickAuth(); },
    report() { const a = auth(); if (a) openFlightReport(getState(), a); },
    doc() { const a = auth(); if (a) openAuthDoc(getState(), a); },
    patrol() { patrol(); },
    logscan() { logScan(); },
    photo() {
      cancelLanding(); flash();
      if (world && ['ir', 'fusion'].includes(sim.cam)) {
        const t = tCentre;
        world.capture().then((cv) => {
          if (!cv) return;
          log(`Thermal photo, centre ${t == null ? 'n/a' : `${t.toFixed(1)} °C`}.`);
          toast('Thermal photo taken.', { buttons: [{ label: 'Send for specialist review', onClick: () => sendThermal(cv, t) }], ms: 10000 });
        });
        return;
      }
      log(`Photo taken, ${sim.cam} camera, gimbal ${sim.gim}° (not saved).`);
    },
    sendtai() { if (!world) return; const t = tCentre; flash(); world.capture().then((cv) => { if (cv) sendThermal(cv, t); }); },
    aptoggle() { if (autopilot) takeManual(); else { autopilot = true; paintAP(); log('Autopilot resumed: approved patrol with live detection.'); patrol(); } },
    record() { cancelLanding(); sim.rec = !sim.rec; $('#fcRec').hidden = !sim.rec; log(sim.rec ? 'Recording started.' : 'Recording stopped.'); },
  };
  function flash() { const f = $('.fc-feed'); f.classList.remove('shot'); void f.offsetWidth; f.classList.add('shot'); }

  const onClick = (e) => {
    const b = e.target.closest('[data-fc]');
    if (b && !b.disabled) { actions[b.dataset.fc]?.(); return; }
    const c = e.target.closest('[data-cam]');
    if (c && !c.disabled) setCam(c);
  };
  const homeCam = () => root.querySelector(root.dataset.type === 'mavic3t' ? '[data-cam="ir"]' : '[data-cam="wide"]') ?? root.querySelector('[data-cam]');
  function setCam(c) {
    sim.cam = c.dataset.cam;
    root.querySelectorAll('[data-cam]').forEach((x) => x.classList.toggle('on', x === c));
    const thermal = ['ir', 'fusion'].includes(sim.cam);
    $('#fcCamLbl').textContent = c.dataset.label;
    $('#fcVideo').dataset.look = sim.cam;
    root.classList.toggle('fc-thermal', thermal);
    for (const id of ['#fcTherm', '#fcTRead', '#fcTProv']) { const el = root.querySelector(id); if (el) el.hidden = !thermal; }
    const ctl = root.querySelector('#fcThermCtl'); if (ctl) ctl.hidden = !thermal;
    const fl = root.querySelector('#fcFuseL'); if (fl) fl.hidden = sim.cam !== 'fusion';
    if (!thermal) { $('#fcTSpots').innerHTML = ''; const d = root.querySelector('#fcTDet'); if (d) d.innerHTML = ''; }
    if (thermal) { paintScale(); if (world) setView('cam'); }
    log(`Camera: ${c.dataset.label}.`);
  }
  // Thermal: palette legend, spot readings and the provenance line. All simulated.
  const PAL_CSS = {
    ironbow: 'linear-gradient(to top, #00000d, #52008c 25%, #c71a73 45%, #fa730d 66%, #ffd933 86%, #ffffeb)',
    white: 'linear-gradient(to top, #000, #fff)', black: 'linear-gradient(to top, #fff, #000)',
    rainbow: 'linear-gradient(to top, #0d0059, #0059ff 20%, #00d9d9 38%, #33e633 55%, #ffe600 72%, #ff3300 90%, #ffebeb)',
  };
  function paintScale() {
    const p = root.querySelector('#fcPal')?.value ?? 'ironbow';
    $('#fcTBar').style.background = PAL_CSS[p];
    world?.thermal({ palette: p, fuse: Number(root.querySelector('#fcFuse')?.value ?? 0.55), split: !!root.querySelector('#fcSplit')?.checked, hot: root.querySelector('#fcHot')?.checked !== false });
    $('#fcTProv').textContent = `${root.dataset.uav} · Mavic 3T thermal · 640 × 512 · ${new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Dubai' })} GST`;
  }
  for (const id of ['#fcPal', '#fcFuse', '#fcSplit', '#fcHot']) root.querySelector(id)?.addEventListener('input', paintScale);
  for (const id of ['#fcSplit', '#fcHot']) root.querySelector(id)?.addEventListener('change', paintScale);
  // Automatic gain, as on a real thermal camera: the palette spans the scene's own range.
  let tCentre = null, tLast = 0, gain = [14, 38];
  const GRID = [0.15, 0.5, 0.85].flatMap((u) => [0.15, 0.5, 0.85].map((v) => [u, v]));
  // Thermal anomaly AI: runs on every second frame while a thermal view is on.
  let aiLast = 0, aiSeen = '', aiFound = [];
  function thermalAI(now) {
    const on = root.querySelector('#fcAI')?.checked, det = root.querySelector('#fcTDet');
    if (!det) return;
    if (!on) { det.innerHTML = ''; $('#fcTAI').innerHTML = ''; return; }
    if (now - aiLast < 1000) return;
    aiLast = now;
    world.heatGrid().then((g) => {
      if (!g || !['ir', 'fusion'].includes(sim.cam)) return;
      const t0 = performance.now(), res = detectThermalAnomalies(g), ms = Math.round(performance.now() - t0);
      aiFound = res.anomalies.slice(0, 8);
      const pr = $('.fc-pip').getBoundingClientRect(), fr = $('.fc-feed').getBoundingClientRect();
      det.innerHTML = aiFound.map((a) => `<div class="fc-tbox t-${a.cls}" style="left:${(pr.left - fr.left + a.x * pr.width).toFixed(0)}px;top:${(pr.top - fr.top + a.y * pr.height).toFixed(0)}px;width:${Math.max(14, a.w * pr.width).toFixed(0)}px;height:${Math.max(14, a.h * pr.height).toFixed(0)}px"><span>${esc(a.label)} · ${a.peak.toFixed(0)} °C · ${Math.round(a.confidence * 100)}%</span></div>`).join('');
      $('#fcTAI').innerHTML = aiFound.length
        ? `<b>${aiFound.length} thermal anomal${aiFound.length === 1 ? 'y' : 'ies'}</b><ul>${aiFound.slice(0, 3).map((a) => `<li class="t-${a.cls}" title="${esc(a.why)}. ${esc(a.action)}"><i></i>${esc(a.label)}<small>${esc(a.why)}. ${esc(a.action)}</small></li>`).join('')}</ul><small>${esc(THERMAL_DETECTOR.version)}, ${esc(THERMAL_DETECTOR.kind.toLowerCase())}, ${ms} ms.</small><button class="btn sm" data-fc="sendtai">Send for specialist review</button>`
        : `<b>No thermal anomaly</b><small>Nothing more than ${(res.threshold - res.background).toFixed(1)} °C above the ${res.background.toFixed(1)} °C background. ${esc(THERMAL_DETECTOR.version)}, ${ms} ms.</small>`;
      const key = [...new Set(aiFound.map((a) => a.cls))].sort().join(',');
      if (key && key !== aiSeen) log(`Thermal anomaly AI: ${aiFound.map((a) => `${a.label} (${a.peak.toFixed(0)} °C, ${Math.round(a.confidence * 100)}%)`).slice(0, 3).join('; ')}. A person confirms.`);
      aiSeen = key;
    });
  }
  function thermalTick(now) {
    if (!world || !['ir', 'fusion'].includes(sim.cam)) return;
    thermalAI(now);
    if (now - tLast < 400) return;
    tLast = now;
    world.probe(0.5, 0.5).then((t) => { if (t == null) return; tCentre = t; $('#fcTCentre').textContent = `${t.toFixed(1)} °C`; });
    Promise.all(GRID.map(([u, v]) => world.probe(u, v))).then((ts) => {
      const ok = ts.filter((t) => t != null && t < 45);
      if (ok.length < 3) return;
      const lo = Math.min(...ok) - 1, hi = Math.max(Math.max(...ok) + 2, lo + 6); // the scene's own range, as a real camera's gain
      gain = [gain[0] + (lo - gain[0]) * 0.4, gain[1] + (hi - gain[1]) * 0.4];
      world.thermal({ range: gain });
      $('#fcTHi').textContent = `${gain[1].toFixed(0)} °C`; $('#fcTMid').textContent = ((gain[0] + gain[1]) / 2).toFixed(0); $('#fcTLo').textContent = `${gain[0].toFixed(0)} °C`;
    });
  }
  $('.fc-feed').addEventListener('click', (e) => {
    if (!world || !['ir', 'fusion'].includes(sim.cam) || e.target.closest('button, select, input, label, a')) return;
    const pip = $('.fc-pip'), r = pip.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return;
    const u = (e.clientX - r.left) / r.width, v = (e.clientY - r.top) / r.height;
    world.probe(u, v).then((t) => {
      if (t == null) return;
      const box = $('#fcTSpots'), fr = $('.fc-feed').getBoundingClientRect();
      if (box.children.length >= 3) box.firstElementChild.remove();
      const m = document.createElement('span');
      m.className = `fc-tspot${t > 45 ? ' hot' : ''}`;
      m.style.left = `${e.clientX - fr.left}px`; m.style.top = `${e.clientY - fr.top}px`;
      m.textContent = `${t.toFixed(1)} °C`;
      box.appendChild(m);
      log(`Spot reading ${t.toFixed(1)} °C${t > 45 ? ': above 45 °C, a heat anomaly' : t > 30 ? ': warm body, possibly an animal or a person' : ''}.`);
    });
  });
  // A thermal photo can go to a specialist as an observation, marked as a simulated frame.
  function sendThermal(cv, t) {
    const k = Math.min(1, 1280 / cv.width), c = document.createElement('canvas');
    c.width = Math.round(cv.width * k); c.height = Math.round(cv.height * k);
    c.getContext('2d').drawImage(cv, 0, 0, c.width, c.height);
    let upload = null;
    for (const q of [0.85, 0.7, 0.55]) {
      const dataUrl = c.toDataURL('image/jpeg', q), bytes = Math.round((dataUrl.length - dataUrl.indexOf(',') - 1) * 3 / 4);
      if (bytes <= MAX_UPLOAD_BYTES) { upload = { mime: 'image/jpeg', dataUrl, bytes, width: c.width, height: c.height }; break; }
    }
    if (!upload) { toast('This frame is too large to save.', { error: true }); return; }
    const spots = [...$('#fcTSpots').children].map((x) => x.textContent).join(', ');
    const ai = aiFound.length ? ` Thermal anomaly AI (${THERMAL_DETECTOR.version}): ${aiFound.slice(0, 4).map((a) => `${a.label}, ${a.why}, confidence ${Math.round(a.confidence * 100)}%`).join('; ')}.` : '';
    const r = act({ type: 'CREATE_OBSERVATION', title: `Thermal anomaly for specialist review (${root.dataset.uav})`, zoneId: ZONE[root.dataset.uav] ?? 'zn_mirfa_public_beach', category: 'thermal', consent: true, simulated: true, capture: 'drone', upload,
      note: `Simulated thermal frame from the flight console (${$('#fcCamLbl').textContent}). Centre spot ${t == null ? 'n/a' : `${t.toFixed(1)} °C`}${spots ? `; spot readings ${spots}` : ''}.${ai} Thermal alone does not confirm what it is: compare with the visual image and check on site.` });
    if (!r.ok) { toast(r.error ?? 'Could not send the frame.', { error: true }); return; }
    log(`Sent ${r.data.observationId} for specialist review.`);
    toast(`Sent ${r.data.observationId} for specialist review.`, { buttons: [{ label: 'Open it', onClick: () => { location.hash = `#/observations/${r.data.observationId}`; } }], ms: 8000 });
  }
  const setZoom = (z) => { sim.zoom = z; $('#fcZoomIn').value = z; };

  // Patrol demo: one press flies a short beach patrol from the aircraft's camera, about 90 seconds.
  // It uses the same controls a person would; touching the sticks or Stop ends it.
  let demo = null, autopilot = !viewOnly;
  function paintAP() {
    const b = root.querySelector('#fcAP'); if (!b) return;
    b.textContent = autopilot ? 'Take manual control' : 'Resume autopilot';
    b.classList.toggle('manual', !autopilot);
  }
  function takeManual(why) {
    if (!autopilot) return;
    autopilot = false; demo = null;
    if (['auto', 'rth'].includes(sim.phase)) { sim.phase = 'hover'; sim.sp = 0; sim.wps = null; }
    log(why ?? 'Manual control: you fly. Use the sticks, or W A S D and the arrow keys. Resume autopilot at any time.');
    paintAP(); sync();
  }
  function patrol() {
    if (!inControl()) { sim.auth = cloud ? 'granted' : 'preview'; }
    if (src !== 'sim') setSource('sim');
    setCam(homeCam());
    sim.gim = -90; $('#fcGimIn').value = -90; setZoom(1);
    if (['ground', 'landing'].includes(sim.phase)) {
      $('#fcArea').value = 'approved';
      ensureAuth();
      if (!canActivate(auth(), iso()).ok) {
        const a = auth();
        toast(`The patrol needs an approved authorization. ${a ? canActivate(a, iso()).error : ''}`, { error: true, ms: 8000, buttons: [{ label: 'Quick demo authorization', onClick: () => { if (quickAuth()) patrol(); } }, { label: 'Open mission planning', onClick: () => { location.hash = a ? `#/plan/${a.id}` : '#/plan'; } }] });
        log('Patrol demo waiting: no approved authorization for this aircraft.');
        return;
      }
      if (!gate()) return;
    }
    sim.wps = routeWps(auth()) ?? routeFor('patrol'); sim.wpi = 0; sim.target = envAlt();
    if (['ground', 'takeoff', 'landing'].includes(sim.phase)) { sim.phase = 'takeoff'; sim.autoAfterTakeoff = true; } else sim.phase = 'auto';
    demo = { stage: 'out', t: 0 };
    log('Patrol demo: climb to 60 m, fly the beach strip, inspect, scan, return home.');
    sync();
  }
  function patrolTick(dt) {
    if (!demo) return;
    demo.t += dt;
    if (demo.stage === 'out') {
      if (!['takeoff', 'auto'].includes(sim.phase)) { demo = null; return; } // someone took over
      if (sim.phase === 'auto' && sim.wpi >= 2) {
        sim.phase = 'hover'; sim.sp = 0; sim.wps = null;
        const tele = root.querySelector('[data-cam="tele"]');
        if (tele) { setCam(tele); setZoom(1); } else setZoom(Number($('#fcZoomIn').max));
        log('Patrol demo: holding over the shore and zooming in.');
        demo = { stage: 'zoom', t: 0 };
        sync();
      }
    } else if (demo.stage === 'zoom' && demo.t > 3) {
      demo = { stage: 'scan', t: 0 };
      scan();
    } else if (demo.stage === 'scan' && demo.t > 9 && !root.querySelector('[data-fc="scan"]').disabled) {
      setCam(homeCam());
      setZoom(1);
      sim.phase = 'rth';
      log('Patrol demo: returning home. Log the scan for review to send it to a person.');
      demo = { stage: 'home', t: 0 };
      sync();
    } else if (demo.stage === 'home' && sim.phase === 'ground') {
      log('Patrol complete.' + (autopilot ? ' Autopilot starts the next patrol.' : ''));
      demo = null;
      if (autopilot) setTimeout(() => { if (autopilot && !demo && root.isConnected && sim.phase === 'ground') patrol(); }, 2500);
    } else if (demo.stage !== 'out' && demo.stage !== 'home' && !['hover'].includes(sim.phase)) demo = null;
  }
  root.addEventListener('click', onClick);

  // Camera source and view. The simulated camera follows the controls; a recording plays as filmed.
  let src = 'sim';
  const rec = recordedSource($('#fcRecV'));
  const live = liveSource($('#fcLive'));
  const feed = $('.fc-feed');
  const setView = (v) => {
    feed.classList.toggle('cam-first', v === 'cam');
    world?.setView(v);
    root.querySelectorAll('[data-view]').forEach((b) => { b.classList.toggle('on', b.dataset.view === v); b.setAttribute('aria-pressed', String(b.dataset.view === v)); });
    clearBoxes();
  };
  const mission = (id) => {
    const m = MISSIONS.find((x) => x.id === id) ?? MISSIONS[0];
    if (!m) return;
    rec.load(m);
    $('#fcRecName').textContent = `${m.title} · ${m.where}`;
    $('#fcRecCredit').textContent = `${m.credit} · ${m.licence}`;
  };
  const setSource = (id) => {
    if (id === 'rec' && !MISSIONS.length) { toast('No recorded missions are installed.', { error: true }); return; }
    src = id;
    for (const x of SOURCES) feed.classList.toggle(`src-${x.id}`, x.id === id);
    root.querySelectorAll('[data-src]').forEach((b) => { b.classList.toggle('on', b.dataset.src === id); b.setAttribute('aria-pressed', String(b.dataset.src === id)); });
    $('#fcMission').hidden = id !== 'rec';
    $('#fcRecHud').hidden = id !== 'rec';
    if (id === 'rec') { if (!rec.mission) mission($('#fcMission').value); rec.start(); } else rec.stop();
    if (id === 'live') live.start(); else live.stop();
    clearBoxes();
    log(`Camera source: ${SOURCES.find((x) => x.id === id).label.toLowerCase()}.`);
  };
  $('#fcMission').addEventListener('change', (e) => { mission(e.target.value); clearBoxes(); });
  root.addEventListener('click', (e) => {
    const v = e.target.closest('[data-view]');
    if (v) setView(v.dataset.view);
    const s2 = e.target.closest('[data-src]');
    if (s2 && s2.dataset.src !== src) setSource(s2.dataset.src);
  });

  // Scan: our detector runs on the picture on screen, on this device. Its boxes are real model
  // output on a simulated or recorded scene; a person confirms each find before it counts.
  let boxTimer = 0, lastScan = null;
  function clearBoxes() { clearTimeout(boxTimer); $('#fcBoxes').replaceChildren(); $('#fcScanRes').hidden = true; lastScan = null; }
  async function scan() {
    const btn = root.querySelector('[data-fc="scan"]');
    if (src === 'live') { toast('No live video to scan.'); return; }
    btn.disabled = true;
    btn.textContent = 'Scanning…';
    try {
      const el = src === 'rec' ? $('#fcRecV') : world ? null : $('#fcPipCv');
      const frame = src === 'rec' ? await rec.frame() : world ? await world.capture() : el;
      if (!frame) { toast('No picture yet. Try again in a moment.'); return; }
      const t0 = performance.now();
      const found = (await detectLitter(frame, { width: 1024, cascade: CASCADE })).filter((d) => !d.natural);
      const ms = Math.round(performance.now() - t0);
      showBoxes(frame, found);
      window.dispatchEvent(new CustomEvent('dg:scan', { detail: { found: found.length } }));
      lastScan = { frame, found, src, ms };
      const res = $('#fcScanRes');
      res.hidden = false;
      res.innerHTML = found.length
        ? `<b>${found.length} possible litter item${found.length === 1 ? '' : 's'}</b><span>Detector ${esc(LITTERNET.version)} on this frame, ${ms} ms. Scores ${found.at(-1).score.toFixed(2)} to ${found[0].score.toFixed(2)}.</span><button data-fc="logscan">Log for review</button>`
        : `<b>Nothing flagged</b><span>Detector ${esc(LITTERNET.version)} on this frame, ${ms} ms.</span><button data-fc="logscan">Log anyway</button>`;
      log(`Scan: ${found.length ? `${found.length} possible item${found.length === 1 ? '' : 's'}` : 'nothing flagged'} (${src === 'rec' ? 'recorded footage' : 'simulated camera'}).`);
    } catch (err) {
      toast(err.message || 'The detector could not run here.', { error: true });
    } finally {
      btn.disabled = false;
      btn.textContent = 'Scan frame';
    }
  }
  function showBoxes(frame, found) {
    const host = $('#fcBoxes'), fr = feed.getBoundingClientRect();
    let x0 = 0, y0 = 0, W = fr.width, H = fr.height;
    if (src === 'rec') { // the video fills the feed with object-fit: cover
      const vw = frame.videoWidth, vh = frame.videoHeight, k = Math.max(fr.width / vw, fr.height / vh);
      W = vw * k; H = vh * k; x0 = (fr.width - W) / 2; y0 = (fr.height - H) / 2;
    } else {
      const pr = $('.fc-pip').getBoundingClientRect(), b = feed.classList.contains('cam-first') ? 0 : 2;
      x0 = pr.left - fr.left + b; y0 = pr.top - fr.top + b; W = pr.width - 2 * b; H = pr.height - 2 * b;
    }
    host.replaceChildren(...found.map((d) => {
      const [a, b2, c, d2] = d.box, i = document.createElement('i');
      i.style.cssText = `left:${x0 + a * W}px;top:${y0 + b2 * H}px;width:${(c - a) * W}px;height:${(d2 - b2) * H}px`;
      i.dataset.s = d.score.toFixed(2);
      return i;
    }));
    clearTimeout(boxTimer);
    boxTimer = setTimeout(() => host.replaceChildren(), 9000);
  }
  function logScan() {
    if (!lastScan) return;
    const { frame, found } = lastScan;
    const sw = frame.videoWidth || frame.width, sh = frame.videoHeight || frame.height;
    const k = Math.min(1, 1280 / sw), c = document.createElement('canvas');
    c.width = Math.round(sw * k); c.height = Math.round(sh * k);
    c.getContext('2d').drawImage(frame, 0, 0, c.width, c.height);
    let upload = null;
    for (const q of [0.85, 0.7, 0.55, 0.4]) {
      const dataUrl = c.toDataURL('image/jpeg', q), bytes = Math.round((dataUrl.length - dataUrl.indexOf(',') - 1) * 3 / 4);
      if (bytes <= MAX_UPLOAD_BYTES) { upload = { mime: 'image/jpeg', dataUrl, bytes, width: c.width, height: c.height }; break; }
    }
    if (!upload) { toast('This frame is too large to save.', { error: true }); return; }
    const m = rec.mission;
    const what = lastScan.src === 'rec'
      ? `recorded footage (${m?.title}, ${m?.where}; not filmed at Al Mirfa)`
      : 'the simulated camera (satellite imagery of Al Mirfa; close-ups are generated test scenes)';
    const r = act({ type: 'CREATE_OBSERVATION', title: found.length ? `Drone scan: ${found.length} possible litter item${found.length === 1 ? '' : 's'} (${root.dataset.uav})` : `Drone scan, nothing flagged (${root.dataset.uav})`, zoneId: ZONE[root.dataset.uav] ?? 'zn_mirfa_public_beach', category: 'litter', consent: true, simulated: true, capture: 'drone', captureNote: `Frame from ${what} in the flight console.`, upload, note: `Scanned in the flight console from ${what}. Test scenario, not a field sighting.` });
    if (!r.ok) { toast(r.error ?? 'Could not log the scan.', { error: true }); return; }
    const id = r.data.observationId;
    if (found.length) {
      const r2 = act({ type: 'ADD_MODEL_DETECTIONS', observationId: id, model: { id: LITTERNET.id, version: LITTERNET.version }, proposals: found.map((d) => ({ bbox: d.box.map((v) => Math.round(Math.max(0, Math.min(1, v)) * 1000) / 1000), score: d.score, label: 'litter' })) });
      if (!r2.ok) toast(r2.error ?? 'Saved the frame, but not the boxes.', { error: true });
    }
    flight?.scans.push(id);
    window.dispatchEvent(new CustomEvent('dg:logged', { detail: { id, found: found.length } }));
    log(`Logged ${id} for review.`);
    toast(`Logged ${id}${found.length ? ` with ${found.length} model find${found.length === 1 ? '' : 's'} to confirm` : ''}.`, { buttons: [{ label: 'Open it', onClick: () => { location.hash = `#/observations/${id}`; } }], ms: 8000 });
    $('#fcScanRes').hidden = true;
  }
  $('#fcGimIn').addEventListener('input', (e) => { sim.gim = Number(e.target.value); });
  $('#fcZoomIn').addEventListener('input', (e) => { sim.zoom = Number(e.target.value); });

  // Sticks: drag a knob; it springs back to centre on release, like the real controller.
  for (const pad of root.querySelectorAll('[data-stick]')) {
    const knob = pad.querySelector('i');
    let id = null;
    const move = (e) => {
      const r = pad.getBoundingClientRect();
      let x = (e.clientX - r.left - r.width / 2) / (r.width / 2 - 18);
      let y = -(e.clientY - r.top - r.height / 2) / (r.height / 2 - 18);
      const m = Math.hypot(x, y);
      if (m > 1) { x /= m; y /= m; }
      stick[pad.dataset.stick] = [x, y];
    };
    pad.addEventListener('pointerdown', (e) => { if (!inControl()) return; id = e.pointerId; pad.setPointerCapture(id); move(e); });
    pad.addEventListener('pointermove', (e) => { if (e.pointerId === id) move(e); });
    const up = () => { id = null; stick[pad.dataset.stick] = [0, 0]; };
    pad.addEventListener('pointerup', up);
    pad.addEventListener('pointercancel', up);
    pad._knob = knob;
  }
  const onKey = (e) => {
    if (e.target.closest?.('input,select,textarea')) return;
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (!['w', 'a', 's', 'd', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(k)) return;
    if (!inControl()) return;
    e.preventDefault();
    if (e.type === 'keydown') keys.add(k); else keys.delete(k);
  };
  document.addEventListener('keydown', onKey);
  document.addEventListener('keyup', onKey);

  // Demo start: a ready aircraft opens already in control and lifting to a hover, so the sticks work at once.
  if (!viewOnly) {
    sim.auth = cloud ? 'granted' : 'preview';
    log(cloud ? 'Demo start: the pilot approved control in DJI Pilot 2. Heartbeat every second.' : 'Demo start: app preview running.');
    sync();
    // Happy path: every console opens already flying its approved patrol (a demo authorization is issued if needed).
    setTimeout(() => { if (root.isConnected && src === 'sim' && sim.phase === 'ground' && !demo) { patrol(); if (sim.phase === 'takeoff') sim.alt = 32; } }, 600); // after mount, so the record change does not re-render the page into a loop
  }

  // Desktop and laptop: size the 3D view so the view and the remote fit the window together.
  const fit = () => {
    const feed = $('.fc-feed'), rc = $('.fc-rc');
    if (!feed || !rc || innerWidth <= 1100) { root.style.removeProperty('--fc-h'); return; }
    const top = feed.getBoundingClientRect().top + scrollY;
    const h = Math.round(Math.min(720, Math.max(260, innerHeight - top - rc.offsetHeight - 24)));
    root.style.setProperty('--fc-h', `${h}px`);
  };
  fit();
  addEventListener('resize', fit);
  let world = null;
  const mini = createMiniMap($('.fc-feed'), SPAWN[root.dataset.uav]?.at ?? FLIGHT_HOME);
  const satcam = createSatCam($('#fcSatCv'), SPAWN[root.dataset.uav]?.at ?? FLIGHT_HOME);
  createFlightWorld($('#fcWorld'), { type: root.dataset.type, fenceM: 0, home: SPAWN[root.dataset.uav]?.at, pip: $('.fc-pip'), chase: $('.fc-chase'), closeup: SPAWN[root.dataset.uav]?.close ? `assets/media/stills/${SPAWN[root.dataset.uav].close}.jpg` : null, heat: root.dataset.type === 'mavic3t' ? heatFor(SPAWN[root.dataset.uav]?.yaw ?? 0, root.dataset.uav) : [] }).then((w) => { if (stopped) w.dispose(); else { world = w; $('.fc-pip').classList.add('gl-cam'); envKey = ''; readiness(); if (root.dataset.type === 'mavic3t') setCam(homeCam()); } }).catch((err) => {
    console.warn('3D flight view unavailable', err);
    const el = $('#fcWorld');
    if (el) el.innerHTML = '<div class="fc-nogl"><b>The 3D flight view needs WebGL, which this browser did not provide.</b><span>The remote, the session log and pilot takeover still work. Follow the aircraft on the <a href="#/aerial">aerial operations map</a> instead.</span></div>';
  });
  let last = performance.now(), raf = 0, stopped = false, pipT = 1;
  const fmt = (n, d = 1) => n.toFixed(d);
  function step(now) {
    if (stopped || !root.isConnected) { stop(); return; }
    const dt = Math.min(0.25, (now - last) / 1000); // real time even on slow devices
    last = now;
    const kb = (a, b) => (keys.has(a) ? 1 : 0) - (keys.has(b) ? 1 : 0);
    const L = [stick.left[0] || kb('d', 'a'), stick.left[1] || kb('w', 's')];
    const R = [stick.right[0] || kb('ArrowRight', 'ArrowLeft'), stick.right[1] || kb('ArrowUp', 'ArrowDown')];
    if (autopilot && (L[0] || L[1] || R[0] || R[1])) takeManual('Sticks moved: autopilot paused, you have manual control.');
    const manual = inControl() && ['hover', 'flying'].includes(sim.phase);
    const homeDist = Math.hypot(sim.e, sim.n);
    let ve = 0, vn = 0;
    if (sim.phase === 'takeoff') { sim.vs = 3; if (sim.alt >= sim.target) { if (sim.autoAfterTakeoff) { sim.autoAfterTakeoff = false; sim.phase = 'auto'; log('Starting the auto survey.'); } else { sim.phase = 'hover'; log('Hovering at 30 m.'); } sync(); } }
    else if (sim.phase === 'auto' && sim.wps) {
      if (L[1] || R[0] || R[1]) { sim.phase = 'flying'; sim.wps = null; if (autopilot) takeManual('Sticks moved: autopilot paused, you have manual control.'); else log('Sticks moved: auto survey paused, manual control.'); sync(); }
      else {
        sim.vs = sim.alt < sim.target - 1 ? 3 : sim.alt > sim.target + 1 ? -2 : 0;
        const [te, tn] = sim.wps[sim.wpi];
        const de = te - sim.e, dn = tn - sim.n, dist = Math.hypot(de, dn);
        if (dist < 4) {
          sim.wpi += 1;
          if (sim.wpi % 2 === 0 && sim.wpi < sim.wps.length) { log(`Lane ${sim.wpi / 2} of ${sim.wps.length / 2} done. Photos every 2 s.`); }
          if (sim.wpi >= sim.wps.length) { sim.wps = null; sim.phase = 'rth'; log('Survey complete. Returning home.'); sync(); }
        } else {
          const sp = Math.min(Math.min(vmax, 10), dist);
          ve = (de / dist) * sp; vn = (dn / dist) * sp;
          sim.yaw = (Math.atan2(de, dn) * 180) / Math.PI;
        }
      }
    }
    else if (sim.phase === 'landing' && inControl() && (L[0] || L[1] || R[0] || R[1])) { sim.phase = 'flying'; sim.vs = 0; log('Sticks moved: landing cancelled, manual control.'); sync(); }
    else if (sim.phase === 'landing') { sim.vs = sim.alt > 10 ? -3 : -1; if (sim.alt <= 0.05) { sim.phase = 'ground'; sim.alt = 0; sim.vs = 0; log('Landed. Motors stopped.'); sync(); } }
    else if (sim.phase === 'rth') {
      if (sim.alt < envAlt() - 1 && homeDist > 3) sim.vs = 4;
      else if (homeDist > 3) {
        sim.vs = 0;
        const sp = Math.min(vmax, homeDist);
        ve = (-sim.e / homeDist) * sp; vn = (-sim.n / homeDist) * sp;
        sim.yaw = (Math.atan2(-sim.e, -sim.n) * 180) / Math.PI;
      } else { sim.phase = 'landing'; log('Home reached. Landing.'); sync(); }
    } else if (manual) {
      sim.vs = L[1] * 4;
      sim.yaw += L[0] * 80 * dt;
      const yr = (sim.yaw * Math.PI) / 180;
      const fwd = R[1] * vmax, side = R[0] * vmax;
      ve = Math.sin(yr) * fwd + Math.cos(yr) * side;
      vn = Math.cos(yr) * fwd - Math.sin(yr) * side;
      if (L[1] || R[0] || R[1]) sim.phase = 'flying';
    } else if (flying()) { sim.vs = 0; }
    sim.alt = Math.max(0, Math.min(LIMITS.altM, sim.alt + sim.vs * dt));
    let ne = sim.e + ve * dt, nn = sim.n + vn * dt;
    if (Math.hypot(ne, nn) > LIMITS.fenceM) { const k = LIMITS.fenceM / Math.hypot(ne, nn); ne *= k; nn *= k; if (!sim.fenceWarned) { log('Geofence reached: the aircraft holds at the edge of the approved area.'); sim.fenceWarned = true; } } else sim.fenceWarned = false;
    sim.e = ne; sim.n = nn;
    sim.sp = Math.hypot(ve, vn);
    if (flying()) {
      sim.t += dt;
      sim.bat = Math.max(0, sim.bat - drain * dt);
      if (sim.bat < 25 && !['rth', 'landing'].includes(sim.phase) && !sim.lowWarned) { sim.lowWarned = true; sim.wps = null; sim.phase = 'rth'; log('Battery below 25%: automatic return to home.'); sync(); }
      if (sim.trail.length === 0 || Math.hypot(sim.trail.at(-1)[0] - sim.e, sim.trail.at(-1)[1] - sim.n) > 8) sim.trail.push([sim.e, sim.n]);
      if (sim.trail.length > 300) sim.trail.shift();
    }
    // Paint the HUD.
    const roll = R[0] * 18, pitch = R[1] * 10;
    $('#fcHz').setAttribute('transform', `rotate(${-roll}) translate(0 ${pitch})`);
    $('#fcAlt').textContent = fmt(sim.alt);
    $('#fcSpd').textContent = fmt(sim.sp);
    const hdg = ((Math.round(sim.yaw) % 360) + 360) % 360;
    $('#fcHdg').textContent = `HDG ${String(hdg).padStart(3, '0')}°`;
    $('#fcDist').textContent = `Home ${Math.round(Math.hypot(sim.e, sim.n))} m`;
    $('#fcGim').textContent = `Gimbal ${sim.gim}°`;
    $('#fcZoom').textContent = `${fmt(sim.zoom)}x`;
    $('#fcBat').textContent = `Battery ${Math.round(sim.bat)}%`;
    $('#fcBat').className = sim.bat < 25 ? 'crit' : sim.bat < 40 ? 'warn' : '';
    const mm = Math.floor(sim.t / 60), ss = Math.floor(sim.t % 60);
    $('#fcTime').textContent = `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
    $('#fcMode').textContent = { ground: 'On the ground', takeoff: 'Taking off', hover: 'Hovering', flying: 'Flying', rth: 'Returning home', landing: 'Landing', auto: sim.wps ? (sim.wps.length % 2 ? `Auto patrol · waypoint ${Math.min(sim.wpi + 1, sim.wps.length)} of ${sim.wps.length}` : `Auto survey · lane ${Math.min(Math.floor(sim.wpi / 2) + 1, sim.wps.length / 2)} of ${sim.wps.length / 2}`) : 'Auto survey' }[sim.phase];
    // The camera inset paints video frames into a canvas: a <video> layered over the WebGL
    // view makes Chrome draw a stray box, so the video element itself stays invisible.
    pipT += dt;
    const v = $('#fcVideo');
    const paint = pipT > 0.05 && !world; // with WebGL the 3D world films the inset itself
    if (paint) {
      pipT = 0;
      // Satellite imagery at the aircraft's position; the clip stays as the fallback until it loads.
      const cover = satcam.draw(sim);
      const sat = $('.fc-sat');
      sat.style.filter = PIP_FILTER[sim.cam] ?? (sim.phase === 'ground' ? 'grayscale(.35) brightness(.8)' : 'contrast(1.08) saturate(1.12)');
      // Gimbal -90 looks straight down; shallower angles tilt the ground away toward the horizon.
      const tilt = Math.max(0, Math.min(58, 90 + sim.gim));
      $('#fcSatCv').style.transform = `translate(-50%, -72%) rotateX(${tilt}deg)`;
      sat.style.setProperty('--haze', (tilt / 58).toFixed(2));
      $('.fc-pip').classList.toggle('sat-on', cover >= 0.6);
    }
    if (paint && v.readyState >= 2) {
      const cv = $('#fcPipCv'), g = cv.getContext('2d');
      const z = sim.zoom, sw = v.videoWidth / z, sh = Math.min(v.videoHeight, sw * (cv.height / cv.width)) / 1;
      g.filter = PIP_FILTER[sim.cam] ?? (sim.phase === 'ground' ? 'grayscale(.35) brightness(.8)' : 'none');
      g.drawImage(v, (v.videoWidth - sw) / 2, (v.videoHeight - sh) / 2, sw, sh, 0, 0, cv.width, cv.height);
    }
    const k = 100 / AREA_M;
    $('#fcAc').setAttribute('transform', `translate(${(sim.e * k).toFixed(1)} ${(-sim.n * k).toFixed(1)}) rotate(${sim.yaw.toFixed(0)})`);
    $('#fcTrail').setAttribute('points', sim.trail.map(([e, n]) => `${(e * k).toFixed(1)},${(-n * k).toFixed(1)}`).join(' '));
    for (const pad of root.querySelectorAll('[data-stick]')) {
      const [x, y] = pad.dataset.stick === 'left' ? L : R;
      const travel = Math.max(20, (pad.clientWidth - pad._knob.offsetWidth) / 2 - 4); // follows the stick size at each breakpoint
      pad._knob.style.transform = `translate(${(x * travel).toFixed(1)}px, ${(-y * travel).toFixed(1)}px)`;
    }
    $('#fcTape').style.transform = `translateX(${(-(sim.yaw + 360) * 1.6).toFixed(1)}px)`;
    $('#fcHdgV').textContent = String(Math.round((sim.yaw % 360 + 360) % 360)).padStart(3, '0');
    $('#fcGimDot').style.top = `${(-sim.gim / 90 * 100).toFixed(1)}%`;
    patrolTick(dt);
    thermalTick(now);
    govTick(dt);
    if (src === 'sim') {
      world?.update(sim, dt, { pitch: R[1], roll: R[0] });
      mini.update(sim, dt);
    } else if (src === 'rec') {
      const p = rec.progress();
      $('#fcRecBar').style.width = `${(p.f * 100).toFixed(1)}%`;
      $('#fcRecT').textContent = `${String(Math.floor(p.t / 60)).padStart(2, '0')}:${String(Math.floor(p.t % 60)).padStart(2, '0')}`;
    }
    raf = requestAnimationFrame(step);
  }
  function stop() {
    stopped = true;
    world?.dispose();
    removeEventListener('resize', fit);
    cancelAnimationFrame(raf);
    document.removeEventListener('keydown', onKey);
    document.removeEventListener('keyup', onKey);
  }
  readiness();
  sync();
  raf = requestAnimationFrame(step);
  active = { stop };
}
