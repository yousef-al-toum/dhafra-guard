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
import { detectLitter, LITTERNET } from './litternet.js';
import { act } from './persist.js';
import { toast } from './components.js';
import { MAX_UPLOAD_BYTES } from '../domain/store.js';
import { scenarioPermission, draftMission, validateMission, launchCheck, envelopeCheck, gst } from '../domain/flightauth.js';
import { MockUtmProvider } from '../domain/utm.js';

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
  'UAV-06': { at: [53.4660, 24.1220], yaw: 135, place: 'Al Mirfa nearshore waters', close: 'sheen-nadir' },
};
const ZONE = {
  'UAV-01': 'zn_mirfa_public_beach', 'UAV-02': 'zn_mirfa_corniche_west', 'UAV-03': 'zn_mirfa_pier',
  'UAV-04': 'zn_mirfa_nearshore', 'UAV-05': 'zn_mirfa_east_flats', 'UAV-06': 'zn_mirfa_nearshore',
};
const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const tape = () => Array.from({ length: 73 }, (_, i) => i * 15).map((d) => {
  const k = d % 360;
  return k % 45 ? `<i style="left:${d * 1.6}px"></i>` : `<b style="left:${d * 1.6}px">${COMPASS[k / 45]}</b>`;
}).join('');
const CAMS = {
  mavic3e: [['wide', 'Wide'], ['tele', 'Tele 56x']],
  mavic3t: [['wide', 'Wide'], ['tele', 'Tele'], ['ir', 'Thermal']],
  mavic3m: [['wide', 'RGB'], ['ndvi', 'NDVI view']],
  mini4pro: [['wide', 'Wide']],
};
const PIP_FILTER = { ir: 'grayscale(1) contrast(1.5) brightness(1.1) sepia(.6) hue-rotate(-30deg) saturate(3)', ndvi: 'hue-rotate(80deg) saturate(2.2) contrast(1.2)' };
// The aircraft's own software settings (height limit and geofence), not a permission. What a flight
// may do comes from the authorisation for that flight: see the mission readiness card.
const LIMITS = { altM: 120, fenceM: 1500 };
const AREA_M = 600, CEILING_M = 90; // the scenario's simulated permission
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
const hhmmGst = (d) => { const g = new Date(d.getTime() + 240 * 60000); return `${String(g.getUTCHours()).padStart(2, '0')}:${String(g.getUTCMinutes()).padStart(2, '0')}`; };
const SPEED = { mini4pro: 12, mavic3e: 15, mavic3t: 15, mavic3m: 15 }; // normal-mode planning speeds, m/s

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
      <div><h1>Flight console <span>${a.id} · ${t.name}</span></h1>
        <p>${link.label} · ${cloud ? 'remote control with the pilot’s approval' : 'mirrors the pilot’s phone app'}</p></div>
      <span class="fc-sim" title="Simulated flight: no commands reach a real aircraft">Simulation</span>
    </div>
    ${viewOnly ? html`<p class="fc-note warn">${viewOnly}</p>` : ''}
    <div class="fc-grid">
      <section class="fc-feed src-sim" aria-label="Camera view">
        <div class="fc-world" id="fcWorld" role="img" aria-label="3D view of the aircraft over satellite imagery of Al Mirfa"></div>
        <figure class="fc-pip"><video id="fcVideo" muted loop playsinline autoplay preload="auto" poster="assets/media/video/${POSTER[a.id] ?? 'beach-survey'}.jpg" src="assets/media/video/${CLIP[a.id] ?? 'beach-survey-long'}.mp4"></video><canvas id="fcPipCv" width="480" height="270"></canvas><div class="fc-sat" aria-hidden="true"><canvas id="fcSatCv" width="768" height="768"></canvas><i class="fc-sat-haze"></i></div><figcaption>Camera · ${SPAWN[a.id]?.place ?? 'live view'}</figcaption></figure>
        <div class="fc-hud" aria-hidden="true">
          <div class="fc-top"><span id="fcMode">On the ground</span><span id="fcGps">GPS 22 · RTK ${t.rtk ? 'fix' : 'n/a'}</span><span id="fcLink">Link good</span><span id="fcBat">Battery ${best}%</span><span id="fcTime">00:00</span></div>
          <svg class="fc-horizon" viewBox="-100 -60 200 120"><g id="fcHz"><line x1="-90" y1="0" x2="-20" y2="0"/><line x1="20" y1="0" x2="90" y2="0"/></g><path d="M-8 0h5l3 4 3-4h5" class="fc-x"/></svg>
          <div class="fc-side l"><small>ALT</small><b id="fcAlt">0.0</b><small>m</small></div>
          <div class="fc-side r"><small>SPD</small><b id="fcSpd">0.0</b><small>m/s</small></div>
          <div class="fc-bottom"><span id="fcHdg">HDG 000°</span><span id="fcDist">Home 0 m</span><span id="fcGim">Gimbal −90°</span><span id="fcZoom">1.0x</span><span class="fc-rec" id="fcRec" hidden>● REC</span></div>
          <div class="fc-cam" id="fcCamLbl">${CAMS[a.type]?.[0]?.[1] ?? 'Wide'}</div>
          <div class="fc-compass"><div id="fcTape">${raw(tape())}</div><span class="fc-hdgv" id="fcHdgV">000</span></div>
          <div class="fc-gimbar" title="Gimbal pitch"><small>0°</small><i id="fcGimDot"></i><small>−90°</small></div>
        </div>
        <div class="fc-chase" aria-hidden="true"></div>
        <video class="fc-recv" id="fcRecV" muted playsinline preload="none" hidden></video>
        <div class="fc-live" id="fcLive" hidden><b>No live video</b><span>A paired aircraft's camera appears here, streamed through DJI Cloud API. No aircraft is connected in this demo.</span></div>
        <div class="fc-rechud" id="fcRecHud" hidden><span id="fcRecName"></span><span class="fc-recbar"><i id="fcRecBar"></i></span><span id="fcRecT">00:00</span><small id="fcRecCredit"></small></div>
        <div class="fc-boxes" id="fcBoxes"></div>
        <div class="fc-feedbar l">
          <div class="fc-tog" role="group" aria-label="View"><button class="on" data-view="chase" aria-pressed="true">3D view</button><button data-view="cam" aria-pressed="false">Camera</button></div>
          ${viewOnly ? '' : html`<button class="fc-pill" data-fc="patrol" title="About 90 seconds: take off, fly the beach strip, stop over the shore, zoom in, scan, return home">Patrol demo</button>`}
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
        <div class="fc-card fc-ready" id="fcReady"><h3>Mission readiness <span class="fc-chip" id="fcAuthChip" data-s="none">Authorization pending</span></h3>
          <dl class="fc-kv">
            <dt>Mission</dt><dd>Clean Coast patrol · ${SPAWN[a.id]?.place ?? 'Al Mirfa'}</dd>
            <dt>Aircraft</dt><dd>${a.id} · reg SIM-REG-${a.id} · Remote ID SIM-RID-${a.id}</dd>
            <dt>Operation</dt><dd>VLOS · within ${AREA_M} m of home</dd>
            <dt>Window</dt><dd><input type="time" id="fcWinStart" aria-label="Window start, Gulf Standard Time"> GST, <select id="fcWinDur" aria-label="Window length"><option>20</option><option selected>40</option><option>60</option><option>90</option><option>150</option></select> min</dd>
            <dt>Altitude</dt><dd>0 to <input type="number" id="fcAltMax" min="5" max="200" step="5" value="60" aria-label="Maximum altitude, metres above ground"> m AGL <small>ceiling ${CEILING_M} m (${Math.round(CEILING_M / 0.3048)} ft)</small></dd>
            <dt>Airspace</dt><dd id="fcAirspace">Checking…</dd>
            <dt>Weather</dt><dd>Wind 6 m/s, limit ${t.maxWindMs} m/s (scenario)</dd>
            <dt>Camera</dt><dd>RGB survey of the shoreline (simulated clearance)</dd>
          </dl>
          <ul class="fc-issues" id="fcIssues" hidden></ul>
          <p class="fc-go" id="fcGo" data-go="0">No-Go · request clearance</p>
          <div class="fc-row"><button class="btn sm primary" data-fc="clear" ${raw(viewOnly ? 'disabled' : '')}>Request clearance</button><button class="btn sm" data-fc="report" disabled>Post-flight report</button></div>
          <details class="fc-prov"><summary>Mock UTM (simulation) · real UTM integration pending</summary>
            <p class="fc-fine">Clearances here are simulated records, not permissions. A real flight needs a permission issued through the authorised UAE service. Provider events for the demo:</p>
            <div class="fc-row"><button class="btn sm ghost" data-fc="suspend">Simulate suspension</button><button class="btn sm ghost" data-fc="resume">Lift suspension</button><button class="btn sm ghost" data-fc="terminate">Simulate termination</button></div>
          </details>
        </div>
        <div class="fc-card"><h3>Control</h3>
          <p class="fc-auth" id="fcAuth" data-state="${viewOnly ? 'none' : 'mirror'}">${cloud ? 'Watching. Request control to fly from here.' : 'Phone app preview. The pilot flies with the RC-N2 and our app.'}</p>
          <div class="fc-row">
            ${cloud ? html`<button class="btn sm primary" data-fc="request" ${raw(viewOnly ? 'disabled' : '')}>Request control</button>` : html`<button class="btn sm primary" data-fc="preview" ${raw(viewOnly ? 'disabled' : '')}>Start app preview</button>`}
            <button class="btn sm" data-fc="release" disabled>Release</button>
            ${cloud ? html`<button class="btn sm ghost" data-fc="pilot" disabled title="What happens when the pilot on site takes back the aircraft">Pilot takes over</button>` : ''}
          </div>
        </div>
        <div class="fc-card"><h3>Flight</h3>
          <div class="fc-row">
            <button class="btn sm" data-fc="takeoff" disabled>Take off</button>
            <button class="btn sm" data-fc="land" disabled>Land</button>
            <button class="btn sm" data-fc="rth" disabled>Return to home</button>
          </div>
          <button class="btn danger fc-stop" data-fc="stop" disabled>Stop and hover</button>
        </div>
        <div class="fc-card"><h3>Auto mission</h3>
          <label class="fc-slider">Route <select id="fcArea" disabled><option value="patrol">Beach patrol, 300 m strip</option><option value="400x300">Beach strip, 400 × 300 m</option><option value="800x400">Long shore, 800 × 400 m</option><option value="300x300">Hotspot, 300 × 300 m</option></select></label>
          <div class="fc-row"><button class="btn sm primary" data-fc="auto" disabled>Fly auto survey</button></div>
          <p class="fc-fine" id="fcAutoMsg">Lawnmower lanes at 60 m with 70% side overlap, then home. Stop or the sticks take over at any time.</p>
        </div>
        <div class="fc-card"><h3>Camera</h3>
          <div class="fc-row fc-seg">${(CAMS[a.type] ?? CAMS.mini4pro).map(([k, l], i) => html`<button class="btn sm ${i === 0 ? 'on' : ''}" data-cam="${k}" data-label="${l}">${l}</button>`)}</div>
          <label class="fc-slider">Gimbal pitch <input type="range" id="fcGimIn" min="-90" max="0" value="-90" disabled></label>
          <label class="fc-slider">Zoom <input type="range" id="fcZoomIn" min="1" max="${a.type === 'mini4pro' ? 4 : 8}" step="0.1" value="1" disabled></label>
          <div class="fc-row"><button class="btn sm" data-fc="photo" disabled>Photo</button><button class="btn sm" data-fc="record" disabled>Record</button></div>
        </div>
        <div class="fc-card"><h3>Position</h3>
          <svg class="fc-radar" viewBox="-110 -110 220 220" aria-label="Position relative to home">
            <circle r="100" class="fence"/><circle r="66" class="ring"/><circle r="33" class="ring"/>
            <text y="-103" class="lbl">N</text><text x="62" y="-70" class="lbl">400 m</text>
            <polyline id="fcTrail" points=""/>
            <g class="home"><circle r="5"/><text y="16">H</text></g>
            <g id="fcAc"><path d="M0 -9 L6 7 L0 3 L-6 7 Z"/></g>
          </svg>
          <p class="fc-fine">Authorised area ${AREA_M} m from home, ceiling ${CEILING_M} m AGL (scenario permission, simulated). Aircraft settings: height limit ${LIMITS.altM} m, geofence ${LIMITS.fenceM} m. Wind limit ${t.maxWindMs} m/s, heat limit ${OPERATING_MAX_C} °C.</p>
        </div>
      </aside>
    </div>

    <div class="fc-sticks">
      <div class="fc-log"><h3>Session log</h3><ol id="fcLog"><li>Console opened. ${esc(t.control)}.</li></ol></div>
    </div>
    <p class="fl-note">Simulated aircraft and video. ${cloud
      ? 'Live use would send stick and camera commands through DJI Cloud API remote control to DJI Pilot 2 on the pilot’s controller, only after the pilot approves, and stop the moment the pilot takes over.'
      : 'The Mini 4 Pro has no DJI cloud link: live use runs in our phone app on DJI Mobile SDK V5, beside the RC-N2. The command centre would see its telemetry, not fly it.'}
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

  // Flight governance: the plan, a simulated clearance from the mock UTM provider, the launch gate,
  // envelope checks in flight and the post-flight report. Simulated records only: none of this
  // makes a real flight legal.
  const uav = root.dataset.uav, home = SPAWN[uav]?.at ?? FLIGHT_HOME;
  const perm = { ...scenarioPermission(uav, home), area: { type: 'circle', center: [0, 0], radiusM: AREA_M, home }, ceilingM: CEILING_M };
  const utm = new MockUtmProvider({ permissions: { [uav]: perm } });
  let clearance = null, missionId = null, airborne = false, airspace = utm.airspace();
  const trail = [], breaches = [], open = new Map(), scans = [], stats = { maxAlt: 0, maxDist: 0, start: null, end: null };
  const audit = (msg) => { trail.push({ at: new Date().toISOString(), msg }); log(msg); };
  {
    const now = new Date();
    $('#fcWinStart').value = hhmmGst(now);
  }
  function plan() {
    const [hh, mm] = ($('#fcWinStart').value || hhmmGst(new Date())).split(':').map(Number);
    const g = new Date(Date.now() + 240 * 60000); // today in GST
    let start = Date.UTC(g.getUTCFullYear(), g.getUTCMonth(), g.getUTCDate(), hh, mm) - 240 * 60000;
    if (start < Date.now() - 12 * 3600000) start += 86400000;
    const dur = Number($('#fcWinDur').value) || 40;
    return draftMission({ uav, zoneId: ZONE[uav], home, now: new Date(start).toISOString(), durationMin: dur, maxAltM: Number($('#fcAltMax').value) || 0, route: routeFor($('#fcArea').value) });
  }
  const CHIP = { none: 'Authorization pending', APPROVED: 'Simulated clearance', AMENDED: 'Simulated clearance', REJECTED: 'Rejected', SUSPENDED: 'Suspended', REVOKED: 'Revoked', EXPIRED: 'Expired', COMPLETED: 'Completed', TERMINATED: 'Terminated', SUPERSEDED: 'Superseded', CHANGED: 'Plan changed, revalidate', OUT: 'Outside authorized envelope' };
  function readiness() {
    const now = new Date().toISOString(), p = plan();
    if ((Date.parse(now) - Date.parse(airspace.fetchedAt)) / 60000 > 10) airspace = utm.airspace();
    $('#fcAirspace').textContent = `${airspace.status} · ${airspace.source}, checked ${gst(airspace.fetchedAt)}`;
    const lc = launchCheck(p, clearance, { now });
    const issues = validateMission(p, perm, { now, airspace });
    let state = clearance ? clearance.status : 'none';
    if (clearance && ['APPROVED', 'AMENDED'].includes(state) && !lc.go && !airborne) state = /changed/.test(lc.why) ? 'CHANGED' : /ended|expired/.test(lc.why) ? 'EXPIRED' : state;
    if (open.has('TERMINATED')) state = 'TERMINATED'; else if (open.size) state = 'OUT';
    const chip = $('#fcAuthChip');
    chip.textContent = CHIP[state] ?? state;
    chip.dataset.s = state;
    const list = $('#fcIssues');
    const lines = [...open.values()].map((b) => `<li class="out">${esc(b.msg)} <button class="btn sm ghost" data-ack="${b.code}">Acknowledge</button></li>`)
      .concat((clearance?.status === 'REJECTED' ? clearance.reasons : issues.map((i) => i.msg)).map((m) => `<li>${esc(m)}</li>`));
    list.innerHTML = lines.join('');
    list.hidden = !lines.length;
    const go = $('#fcGo');
    const ok = lc.go && !issues.length;
    go.dataset.go = airborne ? (open.size ? '0' : '1') : ok ? '1' : '0';
    go.textContent = airborne ? (open.size ? 'In flight · outside the authorised envelope' : 'In flight · inside the authorised envelope') : ok ? `Go · ${lc.why}` : `No-Go · ${issues.length && !clearance ? 'fix the plan, then request clearance' : lc.why}`;
  }
  function requestClearance() {
    const p = plan();
    const r = clearance && ['APPROVED', 'AMENDED', 'CHANGED'].includes(clearance.status) ? utm.amend(clearance.ref, p) : utm.submit(p);
    clearance = r;
    if (r.status === 'REJECTED') audit(`Clearance ${r.ref} rejected (simulated): ${r.reasons.join(' ')}`);
    else {
      audit(`Clearance ${r.ref} ${r.status === 'AMENDED' ? 'amended' : 'granted'} (simulated): ${gst(p.startUtc)} to ${gst(p.endUtc)}, 0 to ${p.maxAltM} m AGL, within ${AREA_M} m of home.`);
      if (!missionId) {
        const res = act({ type: 'PLAN_MISSION', title: `Clean Coast patrol: ${SPAWN[uav]?.place ?? 'Al Mirfa'}`, target: `zone:${ZONE[uav]}`, uav, purpose: `Clean Coast patrol (simulated clearance ${r.ref})` });
        if (res.ok) { missionId = res.data.missionId; audit(`Mission recorded in the audit log (${missionId}).`); }
      }
    }
    readiness();
    sync();
  }
  function gate() {
    const lc = launchCheck(plan(), clearance, { now: new Date().toISOString() });
    if (!lc.go) { toast(`No launch: ${lc.why}`, { error: true }); log(`Launch blocked: ${lc.why}`); }
    return lc.go;
  }
  for (const id of ['fcWinStart', 'fcWinDur', 'fcAltMax', 'fcArea']) $(`#${id}`).addEventListener('input', () => { readiness(); sync(); });
  $('#fcIssues').addEventListener('click', (e) => {
    const b = e.target.closest('[data-ack]');
    if (!b) return;
    const br = open.get(b.dataset.ack);
    if (br) { br.ackAt = new Date().toISOString(); audit(`Pilot acknowledged: ${br.msg}`); b.remove(); }
  });
  let envT = 0;
  function govTick(dt) {
    envT += dt;
    if (flying() && !airborne) { airborne = true; stats.start = new Date().toISOString(); audit(`Airborne under ${clearance?.ref ?? 'no clearance'} (simulated).`); }
    if (airborne) { stats.maxAlt = Math.max(stats.maxAlt, sim.alt); stats.maxDist = Math.max(stats.maxDist, Math.hypot(sim.e, sim.n)); }
    if (envT < 1) return;
    envT = 0;
    if (airborne) {
      const now = new Date().toISOString();
      const found = envelopeCheck(plan(), perm, { e: sim.e, n: sim.n, alt: sim.alt }, { now });
      for (const b of found) if (!open.has(b.code)) { const rec = { ...b, at: now }; open.set(b.code, rec); breaches.push(rec); audit(`Outside authorised envelope: ${b.msg}`); }
      for (const code of [...open.keys()]) if (code !== 'TERMINATED' && !found.some((b) => b.code === code)) { open.delete(code); audit(`Back inside the authorised envelope (${code.toLowerCase()}).`); }
      if (sim.phase === 'ground') {
        airborne = false; open.clear(); stats.end = now;
        utm.complete(clearance?.ref, { maxAlt: stats.maxAlt, breaches: breaches.length });
        if (missionId) { act({ type: 'ADVANCE_MISSION', missionId, to: 'FLOWN' }); act({ type: 'ADVANCE_MISSION', missionId, to: 'COMPLETE' }); }
        audit('Mission complete. The post-flight report is ready.');
        root.querySelector('[data-fc="report"]').disabled = false;
      }
    }
    readiness();
  }
  function reportText() {
    const p = plan(), c = clearance;
    const rows = [
      `POST-FLIGHT COMPLIANCE REPORT (SIMULATION)`,
      `Not a regulatory record. Clearances below come from the mock UTM provider in a demo.`,
      ``,
      `Aircraft: ${uav} · registration SIM-REG-${uav} · Remote ID SIM-RID-${uav}`,
      `Mission: Clean Coast patrol, ${SPAWN[uav]?.place ?? 'Al Mirfa'}${missionId ? ` (${missionId})` : ''}`,
      `Clearance: ${c ? `${c.ref}, ${c.status.toLowerCase()} (simulated)` : 'none'}`,
      `Window: ${gst(p.startUtc)} to ${gst(p.endUtc)} (UTC ${p.startUtc.slice(11, 16)} to ${p.endUtc.slice(11, 16)})`,
      `Planned envelope: 0 to ${p.maxAltM} m AGL, within ${AREA_M} m of home, VLOS. Authorised ceiling ${CEILING_M} m AGL.`,
      `Flown: ${stats.start ? `${gst(stats.start)} to ${stats.end ? gst(stats.end) : 'in flight'}` : 'not flown'} · max altitude ${Math.round(stats.maxAlt)} m · max distance ${Math.round(stats.maxDist)} m`,
      `Envelope breaches and notices: ${breaches.length ? breaches.length : 'none'}`,
      ...breaches.map((b) => `  - ${gst(b.at)} ${b.msg}${b.ackAt ? ` (acknowledged ${gst(b.ackAt)})` : ' (not acknowledged)'}`),
      `Detections logged for review: ${scans.length ? scans.join(', ') : 'none'}`,
      ``,
      `Event log:`,
      ...trail.map((t) => `  ${gst(t.at)} ${t.msg}`),
    ];
    return rows.join('\n');
  }
  function showReport() {
    let dlg = $('#fcRep');
    if (!dlg) {
      dlg = document.createElement('dialog');
      dlg.id = 'fcRep';
      dlg.className = 'fc-rep';
      dlg.innerHTML = '<h3>Post-flight compliance report (simulation)</h3><pre></pre><div class="fc-row"><button class="btn sm" data-r="dl">Download</button><button class="btn sm primary" data-r="close">Close</button></div>';
      root.appendChild(dlg);
      dlg.addEventListener('click', (e) => {
        const b = e.target.closest('[data-r]');
        if (!b) return;
        if (b.dataset.r === 'close') dlg.close();
        else { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([dlg.querySelector('pre').textContent], { type: 'text/plain' })); a.download = `post-flight-${uav}.txt`; a.click(); }
      });
    }
    dlg.querySelector('pre').textContent = reportText();
    dlg.showModal();
  }

  function sync() {
    const ctl = inControl();
    const set = (k, on) => root.querySelectorAll(`[data-fc="${k}"]`).forEach((b) => { b.disabled = !on; });
    set('request', !viewOnly && sim.auth === 'mirror');
    set('preview', !viewOnly && sim.auth === 'mirror');
    set('release', ctl);
    set('pilot', sim.auth === 'granted');
    const go = launchCheck(plan(), clearance, { now: new Date().toISOString() }).go;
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
    preview() { sim.auth = 'preview'; log('App preview started (simulated).'); sync(); },
    release() { sim.auth = 'mirror'; if (flying() && sim.phase !== 'rth') { sim.phase = 'hover'; } log('Control released. The aircraft hovers for the pilot.'); sync(); },
    pilot() { sim.auth = 'pilot'; sim.phase = flying() ? 'hover' : sim.phase; log('Pilot took over on the controller. Console commands stop at once.'); sync(); setTimeout(() => { if (sim.auth === 'pilot') { sim.auth = 'mirror'; sync(); } }, 4000); },
    takeoff() { if (!gate()) return; const was = sim.phase; sim.phase = 'takeoff'; sim.target = Math.max(30, Math.ceil(sim.alt)); log(was === 'landing' ? `Landing cancelled: climbing back to ${sim.target} m.` : 'Take off to 30 m (simulated).'); sync(); },
    land() { sim.phase = 'landing'; log('Landing (simulated).'); sync(); },
    rth() { sim.phase = 'rth'; log('Return to home: climb to 60 m, fly home, land (simulated).'); sync(); },
    stop() { demo = null; sim.phase = 'hover'; sim.sp = 0; sim.vs = 0; sim.wps = null; log('Stop: brake and hover.'); sync(); },
    auto() {
      if (!gate()) return;
      const v = $('#fcArea').value, wps = routeFor(v); // survey lanes 60 m apart: about 70% side overlap at 60 m
      const [w, d] = v === 'patrol' ? [0, 300] : v.split('x').map(Number);
      sim.wps = wps; sim.wpi = 0; sim.target = Math.min(60, plan().maxAltM);
      if (sim.phase === 'ground') sim.autoAfterTakeoff = true;
      sim.phase = sim.phase === 'ground' ? 'takeoff' : 'auto';
      const km = wps.reduce((a, p, i) => a + (i ? Math.hypot(p[0] - wps[i - 1][0], p[1] - wps[i - 1][1]) : Math.hypot(p[0], p[1])), 0) / 1000;
      const min = (km * 1000) / Math.min(vmax, 10) / 60;
      $('#fcAutoMsg').textContent = `${wps.length / 2} lanes, ${km.toFixed(1)} km, about ${Math.ceil(min)} min. Battery check passed.`;
      log(`Auto ${v === 'patrol' ? 'patrol' : `survey planned: ${wps.length / 2} lanes over ${w} × ${d} m`}, ${km.toFixed(1)} km (simulated).`);
      sync();
    },
    scan() { scan(); },
    clear() { requestClearance(); },
    report() { showReport(); },
    suspend() { if (!clearance) { toast('No clearance to suspend.'); return; } utm.suspend(clearance.ref); audit(`Provider suspended ${clearance.ref} (simulated). New launches blocked; the pilot holds or lands under approved procedures.`); readiness(); sync(); },
    terminate() {
      if (!clearance) { toast('No clearance to terminate.'); return; }
      utm.terminate(clearance.ref);
      open.set('TERMINATED', { code: 'TERMINATED', msg: `Provider terminated ${clearance.ref} (simulated). Land as the pilot decides under approved procedures.`, at: new Date().toISOString() });
      breaches.push(open.get('TERMINATED'));
      audit(`Termination notice for ${clearance.ref} (simulated). Acknowledgement required.`);
      readiness(); sync();
    },
    resume() { if (!clearance || clearance.status !== 'SUSPENDED') return; utm.resume(clearance.ref); audit(`Suspension of ${clearance.ref} lifted (simulated).`); readiness(); sync(); },
    patrol() { patrol(); },
    logscan() { logScan(); },
    photo() { cancelLanding(); log(`Photo taken, ${sim.cam} camera, gimbal ${sim.gim}° (simulated, not saved).`); flash(); },
    record() { cancelLanding(); sim.rec = !sim.rec; $('#fcRec').hidden = !sim.rec; log(sim.rec ? 'Recording started (simulated).' : 'Recording stopped.'); },
  };
  function flash() { const f = $('.fc-feed'); f.classList.remove('shot'); void f.offsetWidth; f.classList.add('shot'); }

  const onClick = (e) => {
    const b = e.target.closest('[data-fc]');
    if (b && !b.disabled) { actions[b.dataset.fc]?.(); return; }
    const c = e.target.closest('[data-cam]');
    if (c && !c.disabled) setCam(c);
  };
  function setCam(c) {
    sim.cam = c.dataset.cam;
    root.querySelectorAll('[data-cam]').forEach((x) => x.classList.toggle('on', x === c));
    $('#fcCamLbl').textContent = c.dataset.label + (['ir', 'ndvi'].includes(sim.cam) ? ' (simulated look)' : '');
    $('#fcVideo').dataset.look = sim.cam;
    log(`Camera: ${c.dataset.label}.`);
  }
  const setZoom = (z) => { sim.zoom = z; $('#fcZoomIn').value = z; };

  // Patrol demo: one press flies a short beach patrol from the aircraft's camera, about 90 seconds.
  // It uses the same controls a person would; touching the sticks or Stop ends it.
  let demo = null;
  function patrol() {
    if (!inControl()) { sim.auth = cloud ? 'granted' : 'preview'; }
    if (src !== 'sim') setSource('sim');
    setCam(root.querySelector('[data-cam="wide"]') ?? root.querySelector('[data-cam]'));
    sim.gim = -90; $('#fcGimIn').value = -90; setZoom(1);
    if (['ground', 'landing'].includes(sim.phase)) {
      $('#fcArea').value = 'patrol';
      if (!launchCheck(plan(), clearance, { now: new Date().toISOString() }).go) requestClearance();
      if (!gate()) { log('Patrol demo stopped: no valid clearance for this plan.'); return; }
    }
    sim.wps = routeFor('patrol'); sim.wpi = 0; sim.target = Math.min(60, plan().maxAltM);
    if (['ground', 'takeoff', 'landing'].includes(sim.phase)) { sim.phase = 'takeoff'; sim.autoAfterTakeoff = true; } else sim.phase = 'auto';
    demo = { stage: 'out', t: 0 };
    log('Patrol demo: climb to 60 m, fly the beach strip, inspect, scan, return home (simulated).');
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
      setCam(root.querySelector('[data-cam="wide"]') ?? root.querySelector('[data-cam]'));
      setZoom(1);
      sim.phase = 'rth';
      log('Patrol demo: returning home. Log the scan for review to send it to a person.');
      demo = { stage: 'home', t: 0 };
      sync();
    } else if (demo.stage === 'home' && sim.phase === 'ground') {
      log('Patrol demo complete.');
      demo = null;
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
      const found = await detectLitter(frame, { width: 1024 });
      const ms = Math.round(performance.now() - t0);
      showBoxes(frame, found);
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
    const r = act({ type: 'CREATE_OBSERVATION', title: found.length ? `Drone scan: ${found.length} possible litter item${found.length === 1 ? '' : 's'} (${root.dataset.uav})` : `Drone scan, nothing flagged (${root.dataset.uav})`, zoneId: ZONE[root.dataset.uav] ?? 'zn_mirfa_public_beach', category: 'litter', consent: true, upload, note: `Scanned in the flight console from ${what}. Test scenario, not a field sighting.` });
    if (!r.ok) { toast(r.error ?? 'Could not log the scan.', { error: true }); return; }
    const id = r.data.observationId;
    if (found.length) {
      const r2 = act({ type: 'ADD_MODEL_DETECTIONS', observationId: id, model: { id: LITTERNET.id, version: LITTERNET.version }, proposals: found.map((d) => ({ bbox: d.box.map((v) => Math.round(Math.max(0, Math.min(1, v)) * 1000) / 1000), score: d.score, label: 'litter' })) });
      if (!r2.ok) toast(r2.error ?? 'Saved the frame, but not the boxes.', { error: true });
    }
    scans.push(id);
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
    log(cloud ? 'Demo start: the pilot approved control in DJI Pilot 2 (simulated). Heartbeat every second.' : 'Demo start: app preview running (simulated).');
    log('Check the mission readiness card, then request clearance to launch.');
    sync();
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
  createFlightWorld($('#fcWorld'), { type: root.dataset.type, fenceM: AREA_M, ceilingM: CEILING_M, home: SPAWN[root.dataset.uav]?.at, pip: $('.fc-pip'), chase: $('.fc-chase'), closeup: SPAWN[root.dataset.uav]?.close ? `assets/media/stills/${SPAWN[root.dataset.uav].close}.jpg` : null }).then((w) => { if (stopped) w.dispose(); else { world = w; $('.fc-pip').classList.add('gl-cam'); } }).catch((err) => {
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
    const manual = inControl() && ['hover', 'flying'].includes(sim.phase);
    const homeDist = Math.hypot(sim.e, sim.n);
    let ve = 0, vn = 0;
    if (sim.phase === 'takeoff') { sim.vs = 3; if (sim.alt >= sim.target) { if (sim.autoAfterTakeoff) { sim.autoAfterTakeoff = false; sim.phase = 'auto'; log('Starting the auto survey.'); } else { sim.phase = 'hover'; log('Hovering at 30 m.'); } sync(); } }
    else if (sim.phase === 'auto' && sim.wps) {
      if (L[1] || R[0] || R[1]) { sim.phase = 'flying'; sim.wps = null; log('Sticks moved: auto survey paused, manual control.'); sync(); }
      else {
        sim.vs = sim.alt < sim.target - 1 ? 3 : sim.alt > sim.target + 1 ? -2 : 0;
        const [te, tn] = sim.wps[sim.wpi];
        const de = te - sim.e, dn = tn - sim.n, dist = Math.hypot(de, dn);
        if (dist < 4) {
          sim.wpi += 1;
          if (sim.wpi % 2 === 0 && sim.wpi < sim.wps.length) { log(`Lane ${sim.wpi / 2} of ${sim.wps.length / 2} done. Photos every 2 s (simulated).`); }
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
      if (sim.alt < Math.min(60, plan().maxAltM) - 1 && homeDist > 3) sim.vs = 4;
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
