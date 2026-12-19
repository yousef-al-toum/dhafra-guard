// Mission authorization lifecycle for one drone flight, as a pilot or operator would take it
// through an authorised UTM service: plan, pre-flight screening, submission, review, decision,
// activation, completion, archive.
//
// Every decision here is SIMULATED. The registry, airspace zones, weather and the "authority" are
// scenario data in this prototype. Nothing in this file makes a real flight legal: only a permission
// issued by the competent authority through an authorised service does.
//
// Geometry is lon/lat (WGS-84). Times are UTC ISO strings, shown in Gulf Standard Time (UTC+4).
// Heights are metres above ground level (AGL), with feet alongside where a document asks for them.

export const SIMULATED = true;
const GST_MS = 4 * 3600e3;

/** Lifecycle stages shown in the stepper. */
export const STAGES = ['Draft', 'Preflight screening', 'Submitted', 'Under review', 'Decision', 'Mission active', 'Completed', 'Archived'];
const STAGE_OF = { DRAFT: 0, SCREEN_FAILED: 1, SCREENED: 1, REASSESS: 1, SUBMITTED: 2, UNDER_REVIEW: 3, APPROVED: 4, REJECTED: 4, EXPIRED: 4, SUSPENDED: 4, REVOKED: 4, CANCELLED: 4, ACTIVE: 5, COMPLETED: 6, ARCHIVED: 7 };
export const stageOf = (status) => STAGE_OF[status] ?? 0;
export const STATUS_LABEL = {
  DRAFT: 'Draft', SCREEN_FAILED: 'Screening failed', SCREENED: 'Screened', REASSESS: 'Reassessment needed', SUBMITTED: 'Submitted',
  UNDER_REVIEW: 'Under review', APPROVED: 'Approved with conditions', REJECTED: 'Rejected', EXPIRED: 'Expired', SUSPENDED: 'Suspended',
  REVOKED: 'Revoked', CANCELLED: 'Cancelled by operator', ACTIVE: 'Mission active', COMPLETED: 'Completed', ARCHIVED: 'Archived',
};

// ---------------------------------------------------------------- scenario data (simulated)

/** Scenario registry: what an authority's records might say. Every reference is invented for the demo. */
/** The official platform for drone flight requests. No API connection is confirmed: handoff is manual. */
export const OFFICIAL_PORTAL = { name: 'UAE Drones (drones.gov.ae)', url: 'https://drones.gov.ae/', note: 'No API connection is confirmed. Dhafra Guard prepares the application details; a person submits them on the official platform and records the reference it returns. Dhafra Guard never issues or verifies an authorization.' };

export const REGISTRY = {
  operator: { ref: 'SIM-UOA-0001', name: 'Dhafra Guard demo operator', validTo: '2027-06-30T20:00:00Z' },
  pilots: [
    { id: 'plt_01', name: 'Pilot A (scenario)', licence: 'SIM-RPL-0142', validTo: '2027-09-30T20:00:00Z' },
    { id: 'plt_02', name: 'Pilot B (scenario)', licence: 'SIM-RPL-0177', validTo: '2027-03-31T20:00:00Z' },
    { id: 'plt_03', name: 'Trainee C (scenario)', licence: null, validTo: null },
    { id: 'plt_04', name: 'Pilot D (scenario)', licence: 'SIM-RPL-0098', validTo: '2026-12-01T20:00:00Z' },
  ],
  aircraft: {
    'UAV-01': { model: 'DJI Mavic 3E', registration: 'SIM-REG-UAV-01', remoteId: 'SIM-RID-1581F5', rid: 'broadcasting', enduranceMin: 40, maxWindKmh: 43 },
    'UAV-02': { model: 'DJI Mini 3', registration: 'SIM-REG-UAV-02', remoteId: 'SIM-RID-1581F6', rid: 'broadcasting', enduranceMin: 28, maxWindKmh: 38 },
    'UAV-03': { model: 'DJI Mini 3', registration: 'SIM-REG-UAV-03', remoteId: 'SIM-RID-1581F7', rid: 'broadcasting', enduranceMin: 28, maxWindKmh: 38 },
    'UAV-04': { model: 'DJI Mini 3', registration: 'SIM-REG-UAV-04', remoteId: 'SIM-RID-1581F8', rid: 'broadcasting', enduranceMin: 28, maxWindKmh: 38 },
    'UAV-05': { model: 'DJI Mini 3', registration: 'SIM-REG-UAV-05', remoteId: null, rid: 'not reporting', enduranceMin: 28, maxWindKmh: 38 },
    'UAV-06': { model: 'DJI Mavic 3T', registration: 'SIM-REG-UAV-06', remoteId: 'SIM-RID-1581FA', rid: 'broadcasting', enduranceMin: 38, maxWindKmh: 43 },
    'UAV-07': { model: 'DJI Mini 3', registration: null, remoteId: 'SIM-RID-1581FB', rid: 'broadcasting', enduranceMin: 28, maxWindKmh: 38 },
    'UAV-08': { model: 'DJI Mini 3', registration: 'SIM-REG-UAV-08', remoteId: 'SIM-RID-1581FC', rid: 'broadcasting', enduranceMin: 28, maxWindKmh: 38 },
  },
};

/** Launch points (the flight console's spawn points for each aircraft). */
export const LAUNCH = {
  'UAV-01': [53.4638, 24.1119], 'UAV-02': [53.4810, 24.1003], 'UAV-03': [53.4867, 24.1019],
  'UAV-04': [53.4595, 24.1244], 'UAV-05': [53.4756, 24.1010], 'UAV-06': [53.4741, 24.1012],
  'UAV-07': [53.4700, 24.1060], 'UAV-08': [53.4830, 24.1010],
};

/** Scenario limits that a simulated permission sets. Not general UAE rules. */
export const LIMITS = { ceilingM: 90, vlosM: 500, maxWindowMin: 120, minVisKm: 5, reservePct: 25, bufferM: 40 };

/** Scenario airspace and environmental zones near Al Mirfa. Illustrative shapes, NOT real airspace data. */
export const ZONES = [
  { id: 'R-SIM-1', kind: 'restricted', name: 'Restricted area R-SIM-1 (scenario)', rule: 'No flight without a specific approval (scenario rule).', floorM: 0, ceilM: 9999,
    poly: [[53.461238, 24.114148], [53.463899, 24.114148], [53.463899, 24.116127], [53.461238, 24.116127]] },
  { id: 'ENV-SIM-1', kind: 'environment', name: 'Shorebird roost buffer (scenario)', rule: 'Stay at or above 60 m and do not hover over the roost (scenario condition).', minAltM: 60,
    poly: [[53.465189, 24.11074], [53.466076, 24.1102], [53.465633, 24.109526], [53.464746, 24.110065]] },
];

/** Scenario weather for the window. A real deployment reads the provider's weather service. */
export const WEATHER = { source: 'Scenario forecast (simulated)', windKmh: 14, gustKmh: 22, visKm: 10, tempC: 24, sunrise: '06:52', sunset: '17:36' };

/** Mission templates for Al Mirfa. `path` is the proposed flight path, starting and ending at launch. */
export const TEMPLATES = {
  survey: { title: 'Clean Coast survey, Al Mirfa Public Beach', objective: 'Map litter on the tideline after the weekend and send confirmed items to a crew.',
    path: [[53.4638, 24.1119], [53.462736, 24.113708], [53.463564, 24.112763], [53.465041, 24.111145], [53.465987, 24.109661], [53.465396, 24.109337], [53.464214, 24.110956], [53.463031, 24.112494], [53.4638, 24.1119]] },
  // The judge demo's first draft: too high, and it clips the scenario restricted area.
  draft: { title: 'Clean Coast survey, Al Mirfa Public Beach', objective: 'Map litter on the tideline after the weekend and send confirmed items to a crew.',
    path: [[53.4638, 24.1119], [53.462322, 24.114868], [53.462736, 24.113708], [53.463564, 24.112763], [53.465041, 24.111145], [53.465987, 24.109661], [53.465396, 24.109337], [53.464214, 24.110956], [53.4638, 24.1119]] },
};

// ---------------------------------------------------------------- geometry

const R = 6371008.8;
export function toLocal([lon, lat], [lon0, lat0]) {
  return [((lon - lon0) * Math.PI / 180) * R * Math.cos(lat0 * Math.PI / 180), ((lat - lat0) * Math.PI / 180) * R];
}
export function fromLocal([e, n], [lon0, lat0]) {
  return [lon0 + (e / (R * Math.cos(lat0 * Math.PI / 180))) * 180 / Math.PI, lat0 + (n / R) * 180 / Math.PI];
}
const metres = (a, b) => Math.hypot(...toLocal(a, b));
export const pathLengthM = (path) => path.slice(1).reduce((t, p, i) => t + metres(p, path[i]), 0);

function hull(pts) {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], hi = [];
  for (const q of p) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (const q of [...p].reverse()) { while (hi.length >= 2 && cross(hi[hi.length - 2], hi[hi.length - 1], q) <= 0) hi.pop(); hi.push(q); }
  return lo.slice(0, -1).concat(hi.slice(0, -1));
}

/** The operating area: the flight path and launch point, buffered. */
export function boundaryOf(plan) {
  const o = plan.launch;
  const loc = [plan.launch, ...plan.path].map((p) => toLocal(p, o));
  const b = plan.bufferM ?? LIMITS.bufferM;
  const ring = [];
  for (const [e, n] of loc) for (let k = 0; k < 12; k++) ring.push([e + b * Math.cos((k * Math.PI) / 6), n + b * Math.sin((k * Math.PI) / 6)]);
  return hull(ring).map((p) => fromLocal(p, o));
}

export function insidePoly(pt, poly) {
  let ok = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > pt[1]) !== (yj > pt[1]) && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) ok = !ok;
  }
  return ok;
}
function segX(a, b, c, d) {
  const o = (p, q, r) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
  return o(a, b, c) !== o(a, b, d) && o(c, d, a) !== o(c, d, b);
}
export function polysOverlap(a, b) {
  if (a.some((p) => insidePoly(p, b)) || b.some((p) => insidePoly(p, a))) return true;
  for (let i = 0; i < a.length; i++) for (let j = 0; j < b.length; j++) if (segX(a[i], a[(i + 1) % a.length], b[j], b[(j + 1) % b.length])) return true;
  return false;
}
export function pathCrosses(path, poly) {
  if (path.some((p) => insidePoly(p, poly))) return true;
  for (let i = 1; i < path.length; i++) for (let j = 0; j < poly.length; j++) if (segX(path[i - 1], path[i], poly[j], poly[(j + 1) % poly.length])) return true;
  return false;
}

// ---------------------------------------------------------------- plan

export function gstTime(iso) {
  const d = new Date(Date.parse(iso) + GST_MS);
  return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
}
export function gstDate(iso) {
  const d = new Date(Date.parse(iso) + GST_MS);
  return `${d.getUTCDate()} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}
export const endOf = (plan) => new Date(Date.parse(plan.startUtc) + plan.durationMin * 60000).toISOString();

/** A short survey loop around another aircraft's launch point. */
export const loopPath = (launch) => [[0, 0], [-160, 120], [160, 120], [160, -90], [-160, -90], [0, 0]].map((q) => fromLocal(q, launch).map((v) => +v.toFixed(6)));

export function newPlan({ uav = 'UAV-01', template = 'survey', now, pilotId = 'plt_01', maxAltM = 60 } = {}) {
  const t = TEMPLATES[template] ?? TEMPLATES.survey;
  const start = new Date(Math.floor(Date.parse(now) / 60000) * 60000).toISOString(); // starts now, to the minute
  return {
    uav, pilotId, title: t.title, purpose: 'Environmental survey: coastal litter', objective: t.objective,
    launch: [...(LAUNCH[uav] ?? LAUNCH['UAV-01'])], path: uav === 'UAV-01' || !LAUNCH[uav] ? t.path.map((p) => [...p]) : loopPath(LAUNCH[uav]), bufferM: LIMITS.bufferM,
    startUtc: start, durationMin: 40, minAltM: 0, maxAltM, datum: 'AGL', classification: 'VLOS', speedMs: 8,
    camera: { use: true, kind: 'RGB nadir and oblique, shoreline only', privacy: 'Seaward framing; faces and plates blurred before storage' },
    contingency: { lostLink: 'Return to launch at 60 m AGL', lowBattery: 'Return to launch at 25%', flyaway: 'Aircraft geofence at the operating area; notify the provider', emergency: 'Land at the nearest clear point on the beach; report within 3 hours' },
  };
}

/** The fields an authorization covers. Editing any of them after a decision needs reassessment. */
export function fingerprint(p) {
  return JSON.stringify([p.uav, p.pilotId, p.launch, p.path, p.bufferM, p.startUtc, p.durationMin, p.minAltM, p.maxAltM, p.datum, p.classification, p.camera?.use]);
}

/** Flight time, with climb, descent and a hover allowance for detection passes. */
export function energy(plan) {
  const ac = REGISTRY.aircraft[plan.uav] ?? REGISTRY.aircraft['UAV-01'];
  const lenM = pathLengthM(plan.path);
  const cruise = lenM / (plan.speedMs || 8) / 60;
  const climb = (2 * plan.maxAltM) / 4 / 60; // 4 m/s up and down
  const hover = 6; // minutes of hover for zoom and scans
  const needMin = cruise + climb + hover;
  const usable = ac.enduranceMin * (1 - LIMITS.reservePct / 100);
  return { lenM, needMin, usableMin: usable, enduranceMin: ac.enduranceMin, batteries: Math.max(1, Math.ceil(needMin / usable)), marginMin: usable - needMin };
}

/** Furthest point of the path from the launch point. */
export const reachM = (plan) => Math.max(0, ...plan.path.map((p) => metres(p, plan.launch)));

// ---------------------------------------------------------------- screening

/** One check: id, group, label, status (pass | warn | fail), detail, and a fix for a person to apply. */
const check = (id, group, label, status, detail, fix = null) => ({ id, group, label, status, detail, fix });

export function screen(plan, { now, others = [], weather = WEATHER, zones = ZONES } = {}) {
  const out = [];
  const reg = REGISTRY;
  const op = reg.operator;
  const pilot = reg.pilots.find((x) => x.id === plan.pilotId);
  const ac = reg.aircraft[plan.uav];
  const boundary = boundaryOf(plan);
  const end = endOf(plan);
  const t = Date.parse(now);

  out.push(op && Date.parse(op.validTo) > Date.parse(end)
    ? check('operator', 'Credentials', 'Operator authorization', 'pass', `${op.ref}, valid to ${gstDate(op.validTo)} (simulated record)`)
    : check('operator', 'Credentials', 'Operator authorization', 'fail', 'No valid operator authorization on file.', 'Record the operator authorization (UOA).'));
  if (!pilot) out.push(check('pilot', 'Credentials', 'Pilot licence', 'fail', 'No pilot assigned.', 'Assign a licensed pilot.'));
  else if (!pilot.licence) out.push(check('pilot', 'Credentials', 'Pilot licence', 'fail', `${pilot.name} has no remote pilot licence on file.`, 'Assign a licensed pilot.'))
  else if (Date.parse(pilot.validTo ?? 0) < Date.parse(end)) out.push(check('pilot', 'Credentials', 'Pilot licence', 'fail', `${pilot.name}'s licence ${pilot.licence} expired on ${gstDate(pilot.validTo)}.`, 'Assign a pilot with a current licence.'));
  else out.push(check('pilot', 'Credentials', 'Pilot licence', 'pass', `${pilot.name}, ${pilot.licence}`));
  out.push(ac?.registration
    ? check('registration', 'Aircraft', 'Aircraft registration', 'pass', `${plan.uav} · ${ac.model} · ${ac.registration}`)
    : check('registration', 'Aircraft', 'Aircraft registration', 'fail', 'Aircraft not registered.', 'Register the aircraft.'));
  out.push(ac?.rid === 'broadcasting'
    ? check('remoteId', 'Aircraft', 'Remote identification', 'pass', `Broadcasting ${ac.remoteId}`)
    : check('remoteId', 'Aircraft', 'Remote identification', 'fail', 'Remote ID is not reporting for this aircraft.', 'Choose an aircraft with a working Remote ID module.'));

  out.push(plan.maxAltM <= LIMITS.ceilingM
    ? check('altitude', 'Airspace', 'Altitude envelope', 'pass', `${plan.minAltM} to ${plan.maxAltM} m ${plan.datum} (${Math.round(plan.maxAltM / 0.3048)} ft), scenario ceiling ${LIMITS.ceilingM} m`)
    : check('altitude', 'Airspace', 'Altitude envelope', 'fail', `Planned ${plan.maxAltM} m ${plan.datum} is above the scenario ceiling of ${LIMITS.ceilingM} m ${plan.datum}.`, `Lower the operating altitude to ${LIMITS.ceilingM} m or less.`));
  const hits = zones.filter((z) => z.kind === 'restricted' && (polysOverlap(boundary, z.poly) || pathCrosses(plan.path, z.poly)));
  out.push(hits.length
    ? check('restricted', 'Airspace', 'Restricted airspace', 'fail', `The operating area overlaps ${hits.map((z) => z.name).join(', ')}.`, 'Re-route the path clear of the restricted area.')
    : check('restricted', 'Airspace', 'Restricted airspace', 'pass', 'No overlap with scenario restricted areas'));
  const env = zones.filter((z) => z.kind === 'environment' && pathCrosses(plan.path, z.poly));
  out.push(env.length
    ? (plan.maxAltM >= Math.max(...env.map((z) => z.minAltM ?? 0))
      ? check('environment', 'Airspace', 'Environmental protection zones', 'warn', `Path crosses ${env.map((z) => z.name).join(', ')}. Allowed as a condition: ${env[0].rule}`)
      : check('environment', 'Airspace', 'Environmental protection zones', 'fail', `Path crosses ${env[0].name} below ${env[0].minAltM} m.`, `Fly at ${env[0].minAltM} m or more, or route around the zone.`))
    : check('environment', 'Airspace', 'Environmental protection zones', 'pass', 'Path stays out of scenario protection zones'));
  const reach = reachM(plan);
  if (plan.classification !== 'VLOS') out.push(check('vlos', 'Operation', 'Operation class', 'fail', `${plan.classification} needs a specific approval and safety assessment.`, 'Plan the flight within visual line of sight.'));
  else out.push(reach <= LIMITS.vlosM
    ? check('vlos', 'Operation', 'Visual line of sight', 'pass', `Furthest point ${Math.round(reach)} m from the pilot (VLOS limit ${LIMITS.vlosM} m, scenario)`)
    : check('vlos', 'Operation', 'Visual line of sight', 'fail', `Furthest point is ${Math.round(reach)} m from the pilot, beyond the ${LIMITS.vlosM} m VLOS limit.`, 'Shorten the path or move the launch point.'));

  const startT = Date.parse(plan.startUtc);
  if (startT < t - 10 * 60000) out.push(check('window', 'Schedule', 'Time window', 'fail', 'The window starts in the past.', 'Move the start time to now or later.'));
  else if (plan.durationMin > LIMITS.maxWindowMin) out.push(check('window', 'Schedule', 'Time window', 'fail', `${plan.durationMin} min is longer than the ${LIMITS.maxWindowMin} min scenario maximum.`, `Shorten the window to ${LIMITS.maxWindowMin} min.`));
  else out.push(check('window', 'Schedule', 'Time window', 'pass', `${gstDate(plan.startUtc)}, ${gstTime(plan.startUtc)} to ${gstTime(end)} GST`));
  const st = gstTime(plan.startUtc), et = gstTime(end);
  out.push(st >= weather.sunrise && et <= weather.sunset
    ? check('daylight', 'Schedule', 'Daylight', 'pass', `Inside ${weather.sunrise} to ${weather.sunset} GST`)
    : check('daylight', 'Schedule', 'Daylight', 'warn', `Outside daylight (${weather.sunrise} to ${weather.sunset} GST). Default rules allow daytime flights only; this demo continues, a real flight would need a night approval.`));
  const clash = others.find((o) => o.uav === plan.uav && Date.parse(o.startUtc) < Date.parse(end) && Date.parse(endOf(o)) > startT);
  out.push(clash
    ? check('conflict', 'Schedule', 'Aircraft schedule', 'fail', `${plan.uav} is already authorised for an overlapping window.`, 'Move the window or choose another aircraft.')
    : check('conflict', 'Schedule', 'Aircraft schedule', 'pass', 'No overlapping authorization for this aircraft'));

  const ok = weather.windKmh <= (ac?.maxWindKmh ?? 40) * 0.7 && weather.visKm >= LIMITS.minVisKm;
  out.push(check('weather', 'Conditions', 'Weather', ok ? 'pass' : 'fail', `Wind ${weather.windKmh} km/h, gusts ${weather.gustKmh}, visibility ${weather.visKm} km · ${weather.source}`, ok ? null : 'Wait for better weather.'));
  const en = energy(plan);
  out.push(en.marginMin >= 0
    ? check('battery', 'Conditions', 'Battery and endurance', 'pass', `Needs about ${Math.round(en.needMin)} min; ${Math.round(en.usableMin)} min usable after ${LIMITS.reservePct}% reserve`)
    : check('battery', 'Conditions', 'Battery and endurance', 'warn', `Needs about ${Math.round(en.needMin)} min, more than ${Math.round(en.usableMin)} min usable. Plan ${en.batteries} batteries with a landing to swap.`));
  out.push(plan.camera?.use
    ? check('camera', 'Conditions', 'Camera and imagery', 'warn', `Imaging flight: prior approval for aerial photography is required. Condition: ${plan.camera.privacy}.`)
    : check('camera', 'Conditions', 'Camera and imagery', 'pass', 'No imaging'));
  return out;
}

export const blocking = (checks) => checks.filter((c) => c.status === 'fail');

/** Risk assessment with mitigations, derived from the plan (a summary, not a full SORA). */
export function risks(plan) {
  const env = ZONES.some((z) => z.kind === 'environment' && pathCrosses(plan.path, z.poly));
  return [
    { id: 'ground', label: 'People on the ground', level: 'Medium', mitigation: 'Early window; keep 30 m from people; no flight over gatherings.' },
    { id: 'air', label: 'Other air traffic', level: 'Low', mitigation: `VLOS below ${plan.maxAltM} m AGL; observer; traffic advisories from the provider.` },
    { id: 'wildlife', label: 'Wildlife disturbance', level: env ? 'Medium' : 'Low', mitigation: env ? 'Hold 60 m or more over the roost buffer; no hovering there.' : 'Avoid hovering low near birds.' },
    { id: 'privacy', label: 'Privacy', level: 'Medium', mitigation: plan.camera?.privacy ?? 'No imaging.' },
    { id: 'link', label: 'Lost link or fly-away', level: 'Low', mitigation: `${plan.contingency?.lostLink}; geofence at the operating area.` },
  ];
}

/** The simulated authority's conditions for an approved plan. */
export function conditionsFor(plan, checks) {
  const c = [
    `Operate only inside the approved area, ${plan.minAltM} to ${plan.maxAltM} m AGL, within visual line of sight.`,
    `Operate only between ${gstTime(plan.startUtc)} and ${gstTime(endOf(plan))} GST on ${gstDate(plan.startUtc)}.`,
  ];
  for (const k of checks) if (k.status === 'warn') {
    if (k.id === 'environment') c.push('Hold 60 m AGL or more over the shorebird roost buffer; do not hover there.');
    if (k.id === 'camera') c.push('Imagery of the shoreline only; blur faces and plates before storage.');
    if (k.id === 'daylight') c.push('Demo only: a real flight outside daylight needs a night approval.');
    if (k.id === 'battery') c.push('Land to swap batteries; keep a 25% reserve.');
  }
  c.push('Keep Remote ID broadcasting for the whole flight.', 'Report completion; report any accident within 3 hours.');
  return c;
}

// ---------------------------------------------------------------- lifecycle

/** Status as of `now`: an approved authorization past its window has expired. */
export function effectiveStatus(rec, now) {
  if (rec.status === 'APPROVED' && rec.decision && Date.parse(now) > Date.parse(rec.decision.validTo)) return 'EXPIRED';
  return rec.status;
}

const err = (code, error, extra = {}) => ({ ok: false, code, error, ...extra });

/** Can this authorization start a (simulated) flight now? */
export function canActivate(rec, now) {
  if (!rec) return err('NO_AUTH', 'No authorization for this mission.');
  const s = effectiveStatus(rec, now);
  if (s === 'ACTIVE') return { ok: true, already: true };
  if (s === 'EXPIRED') return err('EXPIRED', `${rec.ref} expired at ${gstTime(rec.decision.validTo)} GST. Submit a new request.`);
  if (s === 'SUSPENDED') return err('SUSPENDED', `${rec.ref} is suspended by the provider (simulated).`);
  if (s === 'REVOKED') return err('REVOKED', `${rec.ref} was revoked (simulated).`);
  if (s === 'REASSESS') return err('REASSESS', 'The plan changed after approval. Screen and submit it again.');
  if (s !== 'APPROVED') return err('NOT_APPROVED', `${rec.ref} is ${STATUS_LABEL[s].toLowerCase()}, not approved.`);
  if (fingerprint(rec.plan) !== rec.decision.fingerprint) return err('REASSESS', 'The plan differs from the approved one.');
  if (Date.parse(now) < Date.parse(rec.decision.validFrom) - 60000) return err('EARLY', `Valid from ${gstTime(rec.decision.validFrom)} GST.`);
  return { ok: true };
}

/** Pure transitions. Each returns { ok, rec, note } or an error. `rec` is a fresh copy. */
export function transition(recIn, type, a = {}, { now, others = [] } = {}) {
  const rec = JSON.parse(JSON.stringify(recIn));
  const s = effectiveStatus(rec, now);
  const step = (status, note) => { rec.status = status; rec.history.push({ at: now, status, note, by: a.by ?? null }); return { ok: true, rec, note }; };
  switch (type) {
    case 'UPDATE': {
      if (['ACTIVE', 'COMPLETED', 'ARCHIVED', 'REVOKED'].includes(s)) return err('STATE', `${rec.ref} is ${STATUS_LABEL[s].toLowerCase()}; the plan is locked.`);
      Object.assign(rec.plan, a.patch ?? {});
      if (['APPROVED', 'SUBMITTED', 'UNDER_REVIEW', 'SUSPENDED', 'EXPIRED'].includes(s)) {
        if (rec.decision && fingerprint(rec.plan) === rec.decision.fingerprint && s === 'APPROVED') return { ok: true, rec, note: 'No change to the approved plan.' };
        return step('REASSESS', `Plan changed (${Object.keys(a.patch ?? {}).join(', ')}): the previous simulated clearance no longer applies.`);
      }
      if (s === 'REASSESS') return { ok: true, rec, note: 'Plan updated.' };
      rec.screening = null;
      return rec.status === 'DRAFT' ? { ok: true, rec, note: 'Plan updated.' } : step('DRAFT', 'Plan changed; screen it again.');
    }
    case 'SCREEN': {
      if (!['DRAFT', 'SCREEN_FAILED', 'SCREENED', 'REASSESS', 'REJECTED', 'EXPIRED'].includes(s)) return err('STATE', `Screening is not available while ${STATUS_LABEL[s].toLowerCase()}.`);
      rec.screening = { at: now, checks: screen(rec.plan, { now, others }) };
      const bad = blocking(rec.screening.checks);
      if (s === 'REASSESS' && !bad.length) { rec.amendment = true; return step('SCREENED', 'Modified plan screened; submit it as an amendment.'); }
      return bad.length ? step('SCREEN_FAILED', `${bad.length} issue${bad.length > 1 ? 's' : ''} to resolve: ${bad.map((b) => b.label.toLowerCase()).join(', ')}.`) : step('SCREENED', 'Preflight screening passed.');
    }
    // Manual route to the official platform: Dhafra Guard prepares the details, a person submits them on
    // the official portal and records the reference it gave. No status changes and nothing is verified.
    case 'HANDOFF': {
      if (!['SCREENED', 'SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'REASSESS'].includes(s)) return err('STATE', 'Pass preflight screening before preparing the official application.');
      rec.handoff = { at: now, by: a.by ?? null, portal: OFFICIAL_PORTAL.name, ref: rec.handoff?.ref ?? null, refAt: rec.handoff?.refAt ?? null };
      rec.history.push({ at: now, status: rec.status, note: `Application details prepared for manual submission on ${OFFICIAL_PORTAL.name}.`, by: a.by ?? null });
      return { ok: true, rec, note: `Application details prepared for manual submission on ${OFFICIAL_PORTAL.name}.` };
    }
    case 'RECORD_REF': {
      if (!rec.handoff) return err('STATE', 'Prepare the official application first.');
      const ref = String(a.ref ?? '').trim();
      if (!/^[A-Za-z0-9][A-Za-z0-9\-\/ ]{2,39}$/.test(ref)) return err('VALIDATION', 'Enter the reference exactly as the official portal shows it (3 to 40 letters, numbers, dashes or slashes).');
      Object.assign(rec.handoff, { ref, refAt: now, refBy: a.by ?? null });
      rec.history.push({ at: now, status: rec.status, note: `Official reference ${ref} recorded by a person. Not verified by Dhafra Guard.`, by: a.by ?? null });
      return { ok: true, rec, note: `Official reference ${ref} recorded by a person. Not verified by Dhafra Guard.` };
    }
    case 'SUBMIT':
      if (s !== 'SCREENED') return err('STATE', 'Run preflight screening and resolve every issue before submitting.');
      rec.request = { at: now, provider: 'Mock UTM provider (simulated)', ref: rec.ref.replace('AUTH', 'REQ') };
      return step('SUBMITTED', `${rec.amendment ? 'Amendment' : 'Request'} sent to the mock UTM provider (simulated).`);
    case 'REVIEW':
      if (s !== 'SUBMITTED') return err('STATE', 'Nothing submitted to review.');
      return step('UNDER_REVIEW', 'Under review by the simulated authority.');
    case 'DECIDE': {
      if (s !== 'UNDER_REVIEW') return err('STATE', 'The request is not under review.');
      const checks = screen(rec.plan, { now, others });
      const bad = blocking(checks);
      if (bad.length) { rec.decision = { outcome: 'REJECTED', at: now, reasons: bad.map((b) => b.detail), simulated: true }; return step('REJECTED', `Rejected (simulated): ${bad[0].detail}`); }
      rec.decision = { outcome: 'APPROVED', at: now, conditions: conditionsFor(rec.plan, checks), validFrom: rec.plan.startUtc, validTo: endOf(rec.plan), fingerprint: fingerprint(rec.plan), simulated: true, authority: 'Simulated authority (no government system connected)' };
      return step('APPROVED', `Approved with ${rec.decision.conditions.length} conditions (simulated), valid ${gstTime(rec.plan.startUtc)} to ${gstTime(endOf(rec.plan))} GST.`);
    }
    case 'ACTIVATE': {
      const c = canActivate(rec, now);
      if (!c.ok) return c;
      if (c.already) return { ok: true, rec, note: 'Already active.' };
      rec.activatedAt = now;
      return step('ACTIVE', 'Mission activated in the flight simulator.');
    }
    case 'SUSPEND':
      if (!['APPROVED', 'ACTIVE'].includes(s)) return err('STATE', 'Only an approved or active mission can be suspended.');
      rec.suspendedFrom = s;
      return step('SUSPENDED', a.reason || 'Suspended by the provider (simulated).');
    case 'RESUME':
      if (s !== 'SUSPENDED') return err('STATE', 'Not suspended.');
      return step(rec.suspendedFrom ?? 'APPROVED', 'Suspension lifted (simulated).');
    case 'REVOKE':
      if (!['APPROVED', 'ACTIVE', 'SUSPENDED', 'EXPIRED'].includes(s)) return err('STATE', 'Nothing to revoke.');
      return step('REVOKED', a.reason || 'Revoked by the authority (simulated).');
    case 'EXPIRE':
      // Demo control: move the validity window into the past, as if the clock had run out.
      if (!['APPROVED', 'SUSPENDED'].includes(s) || !rec.decision) return err('STATE', 'Only an approved authorization can expire.');
      rec.decision.validTo = new Date(Date.parse(now) - 60000).toISOString();
      rec.history.push({ at: now, status: 'EXPIRED', note: 'Validity ended (demo clock control).', by: a.by ?? null });
      return { ok: true, rec, note: 'Validity ended.' };
    case 'COMPLETE':
      if (!['ACTIVE', 'SUSPENDED', 'REVOKED'].includes(s)) return err('STATE', 'The mission is not active.');
      rec.flight = a.flight ?? null;
      rec.completedAt = now;
      return step('COMPLETED', `Flight complete${a.flight?.breaches?.length ? ` with ${a.flight.breaches.length} envelope alert${a.flight.breaches.length > 1 ? 's' : ''}` : ', inside the approved envelope'}.`);
    case 'CANCEL':
      if (['ACTIVE', 'COMPLETED', 'ARCHIVED', 'REVOKED', 'CANCELLED'].includes(s)) return err('STATE', `${STATUS_LABEL[s]} records cannot be cancelled.`);
      return step('CANCELLED', a.reason || 'Cancelled by the operator.');
    case 'ARCHIVE':
      if (!['COMPLETED', 'REJECTED', 'REVOKED', 'EXPIRED', 'CANCELLED', 'DRAFT', 'SCREEN_FAILED'].includes(s)) return err('STATE', `${STATUS_LABEL[s]} records cannot be archived yet.`);
      return step('ARCHIVED', 'Archived with its full history.');
    default:
      return err('UNKNOWN', `Unknown step ${type}.`);
  }
}

/** Is a (simulated) aircraft position inside the authorised envelope? Returns alerts. */
export function envelopeAlerts(rec, { lonlat, altM }, now) {
  const out = [];
  if (!rec?.decision?.validTo) return out;
  if (altM > rec.plan.maxAltM + 2) out.push({ code: 'ALTITUDE', msg: `Above the approved ${rec.plan.maxAltM} m AGL (now ${Math.round(altM)} m).` });
  if (altM > 3 && !insidePoly(lonlat, boundaryOf(rec.plan))) out.push({ code: 'BOUNDARY', msg: 'Outside the approved operating area.' });
  if (Date.parse(now) > Date.parse(rec.decision.validTo)) out.push({ code: 'TIME', msg: `Past the approved window (ended ${gstTime(rec.decision.validTo)} GST).` });
  for (const z of ZONES) if (z.kind === 'environment' && altM > 3 && altM < z.minAltM && insidePoly(lonlat, z.poly)) out.push({ code: 'ENV', msg: `Below ${z.minAltM} m over the ${z.name.replace(' (scenario)', '')}.` });
  for (const z of ZONES) if (z.kind === 'restricted' && insidePoly(lonlat, z.poly)) out.push({ code: 'RESTRICTED', msg: `Inside ${z.name}.` });
  return out;
}
