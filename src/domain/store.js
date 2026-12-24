// Canonical application state and the only place it changes.
//
// `dispatch(state, action, ctx)` is pure: it never mutates its input. It
// returns { ok: true, state, event } or { ok: false, code, error, suggestion?, details? }.
// Role checks, workflow rules and evidence rules are enforced here, so the
// desktop and field views cannot bypass them by hiding or showing buttons.

import { can } from './permissions.js';
import { transition as authTransition, effectiveStatus } from './missionauth.js';
import { computePriority } from './priority.js';
import { canTransitionCase, canTransitionTask, ACTIVE_TASK_STATUSES } from './lifecycle.js';
import { distanceM, isValidLonLat } from './geo.js';
import { dueFor, accessWindowAt } from './attention.js';
import { fenceStatus } from './route.js';
import { canFly, healthOf } from './fleet.js';

/** Where a field photo was taken, compared with the site it is evidence for. */
export function placeOfCapture(pos, site, siteUncertaintyM = 0) {
  if (!pos || !isValidLonLat(pos.coordinates)) return { source: 'none', coordinates: null, accuracyM: null, distanceM: null, farFromSite: null };
  const d = Array.isArray(site) ? Math.round(distanceM(pos.coordinates, site)) : null;
  const limit = Math.max(150, siteUncertaintyM + (pos.accuracyM ?? 0) + 50);
  return { source: pos.source ?? 'gps', coordinates: pos.coordinates, accuracyM: pos.accuracyM ?? null, distanceM: d, farFromSite: d === null ? null : d > limit };
}

const placeSummary = (p) => p.source === 'none' ? 'location not shared' : p.farFromSite ? `taken ${p.distanceM >= 1000 ? `${(p.distanceM / 1000).toFixed(1)} km` : `${p.distanceM} m`} from the site, needs a check` : `taken ${p.distanceM} m from the site`;

export const DUPLICATE_RADIUS_M = 150;
export const MAX_UPLOAD_BYTES = 900_000;
export const ALLOWED_UPLOAD_MIME = ['image/jpeg', 'image/png', 'image/webp'];
const OPEN_CASE_STATUSES = ['CONFIRMED', 'PRIORITISED', 'ASSIGNED', 'IN_PROGRESS', 'AWAITING_VERIFICATION', 'ON_HOLD'];
const ACCEPTED_REVIEW = ['accepted', 'relabelled'];
/** AI-first: a calibrated model's detections at or above this confidence are confirmed without a person. */
export const AUTO_CONFIDENCE = 0.8;

/** What kind of field work an observation leads to. A surface sheen is never cleaned up from an image: it is sampled. */
export const caseKindOf = (obs) => (obs?.observationType === 'surface_sheen' ? 'sampling' : 'cleanup');
export const SKILL_FOR_KIND = { cleanup: 'shoreline_cleanup', sampling: 'water_sampling' };
export const crewSkills = (crew) => crew?.skills ?? ['shoreline_cleanup'];
export const LAB_OUTCOMES = ['lab_confirmed_oil', 'lab_not_oil', 'lab_inconclusive'];

/** What a person can report from the field app, and the observation type each becomes. */
export const REPORT_CATEGORIES = {
  litter: { label: 'Litter or dumping', type: 'shoreline_litter' },
  fishing_gear: { label: 'Fishing net or gear', type: 'shoreline_litter' },
  hazard: { label: 'Drum, container or hazard', type: 'shoreline_litter' },
  oil_sheen: { label: 'Oil or sheen on the water', type: 'surface_sheen' },
  wildlife: { label: 'Injured or dead animal', type: 'wildlife_concern' },
  other: { label: 'Something else', type: 'shoreline_litter' },
  thermal: { label: 'Thermal anomaly for a specialist', type: 'thermal_anomaly', staffOnly: true },
  satellite: { label: 'Satellite change to inspect', type: 'satellite_anomaly', staffOnly: true },
};
const photoMeta = (u) => ({ sha256: u.sha256 ?? null, originalBytes: u.originalBytes ?? null, takenAt: u.takenAt ?? null });
const SOURCE_MODE_RANK = ['measured', 'human_annotation', 'replayed', 'published', 'model_output', 'synthetic', 'forecast', 'proposed'];

const clone = (o) => JSON.parse(JSON.stringify(o));
const fail = (code, error, extra = {}) => ({ ok: false, code, error, ...extra });

// ---------- selectors (read-only helpers shared with the UI) ----------

export const byId = (list, id) => list.find((x) => x.id === id) ?? null;
export const currentUser = (s) => byId(s.users, s.session.userId);

/** Why a crew cannot finish a task. */
export const BLOCKER_KINDS = { access: 'Cannot reach the site', unsafe: 'Unsafe, needs a specialist', too_big: 'More than this crew can handle', equipment: 'Missing equipment or vehicle', other: 'Something else' };
export const caseOfObservation = (s, obsId) => s.cases.find((c) => c.observationIds.includes(obsId)) ?? null;
export const detectionsOf = (s, obsId) => s.detections.filter((d) => d.observationId === obsId);
export const taskOfCase = (s, caseId) => s.tasks.find((t) => t.caseId === caseId) ?? null;
export const activeTasksOfCrew = (s, crewId) =>
  s.tasks.filter((t) => t.crewId === crewId && ACTIVE_TASK_STATUSES.includes(t.status));

/** Area (fraction of image) of a detection, derived from its debris box or its own bbox. */
export function detectionBox(s, det) {
  if (det.bbox) return det.bbox;
  const obs = byId(s.observations, det.observationId);
  const asset = obs && byId(s.assets, obs.evidenceAssetId);
  const d = (asset?.regions ?? asset?.scene?.debris)?.find((x) => x.id === det.debrisRef);
  if (!d) return null;
  // Scene debris is stored by centre; boxes are [x0, y0, x1, y1] normalised.
  return [d.x - d.w / 2, d.y - d.h / 2, d.x + d.w / 2, d.y + d.h / 2];
}

export function crewSuggestions(s, caseId) {
  const kase = byId(s.cases, caseId);
  const zone = kase && byId(s.zones, kase.zoneId);
  if (!zone) return [];
  return s.crews
    .map((crew) => {
      const active = activeTasksOfCrew(s, crew.id).length;
      const free = crew.capacity - active;
      const metres = distanceM(crew.base, zone.centre);
      let blocked = null;
      const need = SKILL_FOR_KIND[kase.kind ?? 'cleanup'];
      if (!crewSkills(crew).includes(need)) blocked = need === 'water_sampling' ? 'Not equipped for water sampling' : 'Sampling team, not a clean-up crew';
      else if (!crew.onShift) blocked = 'Off shift';
      else if (free <= 0) blocked = `At capacity (${active}/${crew.capacity})`;
      return { crew, active, free, metres, blocked };
    })
    .sort((a, b) => (a.blocked ? 1 : 0) - (b.blocked ? 1 : 0) || a.metres - b.metres);
}

// Reporter's "How much?" as a stand-in extent for reports with no photo (a fraction of a survey frame).
const REPORT_EXTENT = { unsure: 0.01, few: 0.005, '1-3': 0.015, '3-10': 0.035, '10+': 0.06 };

function priorityInputFor(s, kase, now) {
  const obsList = kase.observationIds.map((id) => byId(s.observations, id)).filter(Boolean);
  const accepted = s.detections
    .filter((d) => kase.observationIds.includes(d.observationId) && ACCEPTED_REVIEW.includes(d.reviewStatus))
    .map((d) => {
      const b = detectionBox(s, d);
      if (d.kind === 'report_confirmation') {
        const o = byId(s.observations, d.observationId);
        return { ...d, areaFraction: REPORT_EXTENT[o?.amount] ?? 0.01, reporterAmount: o?.amount ?? 'unsure' };
      }
      return { ...d, areaFraction: b ? Math.max(0, (b[2] - b[0]) * (b[3] - b[1])) : 0 };
    });
  const modes = obsList.map((o) => o.sourceMode);
  const sourceMode = SOURCE_MODE_RANK.find((m) => modes.includes(m)) ?? 'proposed';
  return {
    acceptedDetections: accepted,
    zone: byId(s.zones, kase.zoneId),
    sourceMode,
    history: s.history,
    // Measured from `now`, the same clock as due times, so a passed window never reads as open.
    accessWindow: accessWindowAt(s, kase.zoneId, Date.parse(now)),
    now,
  };
}

export function recomputePriority(s, kase, now) {
  return computePriority(priorityInputFor(s, kase, now));
}

// ---------- initial state ----------

const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;

/** Shift every ISO timestamp in the fixture so the scenario's "now" is the reset time. */
function shiftTimes(node, deltaMs) {
  if (Array.isArray(node)) return node.map((n) => shiftTimes(n, deltaMs));
  if (node && typeof node === 'object') {
    for (const k of Object.keys(node)) node[k] = shiftTimes(node[k], deltaMs);
    return node;
  }
  if (typeof node === 'string' && ISO_RE.test(node)) return new Date(Date.parse(node) + deltaMs).toISOString();
  return node;
}

export function createInitialState(fixture, now = fixture.meta.anchorTime) {
  const anchor = fixture.meta.anchorTime;
  const s = shiftTimes(clone(fixture), Date.parse(now) - Date.parse(anchor));
  s.meta.anchorTime = anchor;
  s.meta.scenarioNow = now;
  // Pin each scenario access window to a clock time, so later readings count down from now.
  for (const w of s.accessWindows ?? []) w.closesAt ??= new Date(Date.parse(now) + w.closesInHours * 3600e3).toISOString();
  s.session = { userId: 'usr_reviewer' };
  // Next free number after the scenario's own ids, so new records never collide.
  const after = (list, prefix) => 1 + Math.max(0, ...list.map((x) => Number(String(x.id).replace(prefix, '')) || 0));
  s.counters = { case: 9, event: 1, observation: after(s.observations, 'obs_'), asset: 1, detection: 1, mission: after(s.missions ?? [], 'msn_'), auth: 1 };
  s.missions ??= []; s.authorizations ??= []; s.sightings ??= []; s.species ??= []; s.protectedAreas ??= [];
  for (const kase of s.cases) {
    if (!kase.priority) kase.priority = recomputePriority(s, kase, now);
    if (kase.priorityConfirmedBy && !kase.dueAt) {
      kase.priorityConfirmedAt ??= kase.createdAt;
      Object.assign(kase, dueFor(s, kase, kase.priorityConfirmedAt));
    }
  }
  s.meta.createdAt = now;
  return s;
}

// ---------- dispatch ----------

function nextId(s, counter, prefix, pad = 4) {
  const n = s.counters[counter]++;
  return `${prefix}${String(n).padStart(pad, '0')}`;
}

function logEvent(s, now, actorId, type, entity, summary, data) {
  const ev = { id: nextId(s, 'event', 'evt_', 5), at: now, actorId, type, entity, summary };
  if (data) ev.data = data;
  s.activity.push(ev);
  return ev;
}

function requireText(value, min, field, max = 2000) {
  const v = typeof value === 'string' ? value.trim() : '';
  if (v.length < min) return fail('VALIDATION', `${field} needs at least ${min} characters.`);
  if (v.length > max) return fail('VALIDATION', `${field} can be at most ${max} characters.`);
  return null;
}

/** Longest free text any action may carry (notes, reasons). Photos travel in upload.dataUrl, not here. */
export const MAX_TEXT = 4000;
function tooLong(action) {
  for (const [k, v] of Object.entries(action ?? {})) {
    if (k === 'upload') continue;
    const vals = Array.isArray(v) ? v : [v];
    if (vals.some((x) => typeof x === 'string' && x.length > MAX_TEXT)) return fail('VALIDATION', `Text is too long (at most ${MAX_TEXT} characters).`);
  }
  return null;
}

export function dispatch(state, action, ctx = {}) {
  const now = ctx.now ?? new Date().toISOString();
  const s = clone(state);
  const user = currentUser(s);
  const handler = HANDLERS[action?.type];
  if (!handler) return fail('UNKNOWN_ACTION', `Unknown action ${action?.type}.`);
  const long = tooLong(action);
  if (long) return long;
  const result = handler(s, action, { now, user });
  if (!result.ok) return result;
  // A step the operations agent ran under this person's policy says so in the audit log.
  if (action.via === 'agent' && result.event) { result.event.summary += ' Run by the operations agent.'; result.event.data = { ...(result.event.data ?? {}), via: 'agent' }; }
  return { ok: true, state: s, event: result.event ?? null, data: result.data };
}

function guard(user, capability, s) {
  const r = can(user, capability, s.roles);
  return r.ok ? null : fail('FORBIDDEN', r.reason, { suggestion: r.suggestion });
}

/** AI-first: once every region on an observation is settled, by the AI or a person, the case
 * is opened automatically when the acting role may open cases. Duplicates and other refusals leave it to a person. */
function autoCase(s, obsId, ctx) {
  const obs = byId(s.observations, obsId);
  if (!obs || caseOfObservation(s, obsId) || obs.status === 'REJECTED') return null;
  const dets = detectionsOf(s, obsId);
  if (!dets.length || dets.some((d) => d.reviewStatus === 'unreviewed')) return null;
  if (!can(ctx.user, 'CREATE_CASE', s.roles).ok) return null;
  const r = HANDLERS.CREATE_CASE(s, { observationId: obsId, auto: true }, ctx);
  return r.ok ? r : null;
}

const HANDLERS = {
  SET_IDENTITY(s, { userId }, { now }) {
    const u = byId(s.users, userId);
    if (!u) return fail('NOT_FOUND', 'Unknown identity.');
    s.session.userId = userId;
    return { ok: true, event: null };
  },

  CREATE_OBSERVATION(s, a, { now, user }) {
    const g = guard(user, 'CREATE_OBSERVATION', s);
    if (g) return g;
    const bad = requireText(a.title, 4, 'Title', 160);
    if (bad) return bad;
    const zone = byId(s.zones, a.zoneId);
    if (!zone) return fail('VALIDATION', 'Choose the zone where litter was seen.');
    const category = a.category ?? 'litter';
    if (!REPORT_CATEGORIES[category]) return fail('VALIDATION', 'Choose what kind of issue it is.');
    const staff = ['COASTAL_REVIEWER', 'ENVIRONMENT_CONTROLLER'].includes(user.role);
    if (REPORT_CATEGORIES[category].staffOnly && !staff) return fail('FORBIDDEN', 'Only coastal staff can log this kind of observation.');
    if (!staff && a.consent !== true) return fail('CONSENT', 'Please confirm the photo and location can be used by the coastal team.');
    let coordinates = zone.centre;
    let precision = 'zone_centre';
    let uncertaintyM = 400;
    if (a.coordinates) {
      if (!isValidLonLat(a.coordinates)) return fail('VALIDATION', 'Coordinates are not valid longitude/latitude.');
      coordinates = a.coordinates;
      precision = a.precision ?? 'device_reported';
      uncertaintyM = Number.isFinite(a.uncertaintyM) && a.uncertaintyM >= 0 && a.uncertaintyM <= 50000 ? a.uncertaintyM : 50;
    }
    // Animals: never store where exactly (nests, dens). Keep the zone only, like wildlife sightings.
    if (REPORT_CATEGORIES[category].type === 'wildlife_concern' && precision !== 'zone_centre') {
      coordinates = zone.centre;
      precision = 'zone_centre';
      uncertaintyM = 400;
    }
    let eventTime = now;
    if (a.eventTime) {
      const t = Date.parse(a.eventTime);
      if (!Number.isFinite(t)) return fail('VALIDATION', 'The time it was seen is not a valid date.');
      if (t > Date.parse(now) + 5 * 60e3) return fail('VALIDATION', 'The time it was seen cannot be in the future.');
      if (t < Date.parse(now) - 30 * 86400e3) return fail('VALIDATION', 'Log sightings from the last 30 days only.');
      eventTime = new Date(t).toISOString();
    }
    let assetId = null;
    let sourceMode = 'reported'; // a person's report without a photo: real, but unverified
    let sourceId = 'src_field_report';
    if (a.upload) {
      const v = validateUpload(a.upload);
      if (v) return v;
      assetId = nextId(s, 'asset', 'ast_up_');
      s.assets.push({
        id: assetId,
        kind: 'upload',
        sourceId: 'src_field_upload',
        assetClass: 'TEAM_CAPTURED',
        mime: a.upload.mime,
        bytes: a.upload.bytes,
        width: a.upload.width,
        height: a.upload.height,
        dataUrl: a.upload.dataUrl,
        capturedAt: now,
        uploadedBy: user.id,
        caption: 'Photo uploaded in Dhafra Guard by a field user.',
        ...photoMeta(a.upload),
      });
      sourceMode = 'measured';
      sourceId = 'src_field_upload';
      // A frame from the simulated drone camera is a test picture, not a measurement.
      if (a.simulated === true) { sourceMode = 'synthetic'; s.assets.at(-1).assetClass = 'SIMULATED'; s.assets.at(-1).caption = 'Frame from the simulated drone camera in the flight console.'; }
      // A frame taken from the aircraft, not a phone: label it as a drone frame everywhere.
      if (a.capture === 'drone') {
        const x = s.assets.at(-1);
        x.capture = 'drone';
        x.feed = x.feed ?? 'Drone camera';
        if (typeof a.captureNote === 'string' && a.captureNote.trim()) x.caption = a.captureNote.trim().slice(0, 240);
      }
    }
    const id = nextId(s, 'observation', 'obs_', 3);
    s.observations.push({
      id,
      title: a.title.trim(),
      observationType: REPORT_CATEGORIES[category].type,
      category,
      sourceId,
      sourceMode,
      eventTime,
      ingestedAt: now,
      zoneId: zone.id,
      location: { coordinates, precision, uncertaintyM },
      evidenceAssetId: assetId,
      reportedBy: `${user.name}`,
      reportedById: user.id,
      consent: staff ? null : { at: now, text: 'Photo and location may be used by the coastal team for this report.' },
      amount: ['unsure', 'few', '1-3', '3-10', '10+'].includes(a.amount) ? a.amount : null,
      qualityFlags: [assetId ? 'user_photo' : 'no_photo', precision === 'zone_centre' ? 'location_zone_only' : 'location_reported'],
      status: 'NEW',
      notes: (a.note ?? '').trim(),
    });
    const event = logEvent(s, now, user.id, 'OBSERVATION_CREATED', id, `Logged ${id}: ${a.title.trim()}.`);
    return { ok: true, event, data: { observationId: id } };
  },

  /** A candidate area from the satellite pipeline enters the same review queue as every other source. */
  LOG_SATELLITE_CANDIDATE(s, a, { now, user }) {
    const g = guard(user, 'SATELLITE_INTAKE', s);
    if (g) return g;
    const c = a.candidate ?? {};
    const m = a.manifest ?? {};
    if (!/^SAT-[A-Z]{3}-\d{3}$/.test(c.id ?? '')) return fail('VALIDATION', 'Unknown satellite candidate.');
    if (!isValidLonLat(c.centre)) return fail('VALIDATION', 'The candidate has no valid location.');
    if (!(c.confidence >= 0 && c.confidence <= 1)) return fail('VALIDATION', 'The candidate has no confidence score.');
    const crop = c.crop ?? {};
    const okPath = (p) => typeof p === 'string' && /^data\/satellite\/[\w./-]+\.(jpe?g|png)$/.test(p);
    if (!okPath(crop.after) || !okPath(crop.before) || !Array.isArray(crop.box)) return fail('VALIDATION', 'This candidate has no image crop; only the strongest candidates have one.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(m.latest_acquisition ?? '')) return fail('VALIDATION', 'The analysis has no acquisition date.');
    const dupe = s.observations.find((o) => o.satelliteRef === c.id && o.status !== 'REJECTED');
    if (dupe) return fail('STATE', `Already logged as ${dupe.id}.`, { details: { observationId: dupe.id } });
    const zone = byId(s.zones, a.zoneId);
    if (!zone) return fail('VALIDATION', 'No zone covers this area.');
    const assetId = nextId(s, 'asset', 'ast_sat_');
    const taken = `${m.latest_acquisition}T07:00:00.000Z`;
    s.assets.push({
      id: assetId, kind: 'satellite_image', sourceId: 'src_sentinel2', assetClass: 'SATELLITE_ANALYSIS',
      src: crop.after, beforeSrc: crop.before, width: 320, height: 320, capturedAt: taken, capture: 'satellite',
      feed: `Sentinel-2 L2A · ${m.grid?.res_m ?? 10} m`,
      caption: `Sentinel-2, about ${crop.metres ?? '?'} m across. Now: the clear pass of ${m.latest_acquisition}. Before: median of the clear passes to ${m.previous_pass ?? m.baseline?.window?.[1] ?? '?'}.`,
      satellite: {
        candidate: c.id, region: m.region, scene: m.latest_scene, acquired: m.latest_acquisition,
        baselineWindow: m.baseline?.window ?? null, baselineScenes: (m.baseline?.scenes ?? []).length, recentScenes: (m.recent?.scenes ?? []).length,
        resM: m.grid?.res_m ?? null, index: c.index, baseline: c.baseline, recent: c.recent, change: c.change, z: c.z,
        persistence: c.persistence, areaHa: c.area_ha, polygon: Array.isArray(a.polygon) ? a.polygon.slice(0, 200) : null,
        regionKind: ['coast', 'mangrove', 'farms'].includes(m.kind) ? m.kind : 'coast',
        props: Object.fromEntries(['id', 'kind', 'label', 'index', 'baseline', 'recent', 'change', 'z', 'area_ha', 'persistence', 'confidence', 'confidence_band', 'obs_baseline', 'obs_recent', 'severity', 'centre', 'could_be', 'explanation'].map((k) => [k, c[k]])),
        method: 'tools/satellite/pipeline.py',
      },
    });
    const id = nextId(s, 'observation', 'obs_', 3);
    const unc = Math.max(m.grid?.res_m ?? 10, Math.round(Math.sqrt((c.area_ha ?? 0) * 10000) / 2));
    s.observations.push({
      id, title: `${c.label} (satellite, ${c.area_ha} ha)`.slice(0, 160), observationType: 'satellite_anomaly', category: 'satellite',
      sourceId: 'src_sentinel2', sourceMode: 'model_output', eventTime: taken, ingestedAt: now, zoneId: zone.id,
      location: { coordinates: c.centre, precision: 'satellite_polygon', uncertaintyM: unc },
      evidenceAssetId: assetId, reportedBy: user.name, reportedById: user.id, consent: null, amount: null,
      qualityFlags: ['satellite_candidate', `confidence_${c.confidence_band ?? 'unknown'}`],
      status: 'IN_REVIEW', satelliteRef: c.id,
      recommendation: a.recommendation && typeof a.recommendation.action === 'string' ? { action: a.recommendation.action, label: String(a.recommendation.label ?? '').slice(0, 80), cost: String(a.recommendation.cost ?? '').slice(0, 40) } : null,
      notes: `${c.explanation ?? ''} Could be: ${c.could_be ?? 'unknown'} Unverified until someone checks on site.`.trim(),
    });
    const did = nextId(s, 'detection', 'det_sat_', 3);
    s.detections.push({
      id: did, observationId: id, bbox: crop.box.map((v) => Math.max(0, Math.min(1, Number(v) || 0))), kind: 'satellite_change',
      label: c.label, score: c.confidence, modelId: 'dhafra-sat-change', modelVersion: '1', reviewStatus: 'unreviewed',
      reviewerId: null, reviewReason: null, annotatedBy: null, annotatedAt: now,
    });
    const event = logEvent(s, now, user.id, 'SATELLITE_LOGGED', id,
      `Logged ${id} from satellite candidate ${c.id} (Sentinel-2, ${m.latest_acquisition}, confidence ${Math.round(c.confidence * 100)}%). Unverified until inspected.`);
    return { ok: true, event, data: { observationId: id, detectionId: did } };
  },

  /** How this institution runs Dhafra Guard: zero aircraft, shared service, own fleet or regional. */
  SET_DEPLOYMENT(s, a, { now, user }) {
    const g = guard(user, 'SET_DEPLOYMENT', s);
    if (g) return g;
    if (!['zero', 'shared', 'fleet', 'regional'].includes(a.mode)) return fail('VALIDATION', 'Choose zero, shared, fleet or regional.');
    const before = s.deployment ?? 'fleet';
    if (before === a.mode) return { ok: true, event: null };
    s.deployment = a.mode;
    const event = logEvent(s, now, user.id, 'DEPLOYMENT_SET', 'deployment', `Deployment changed from ${before} to ${a.mode}.`);
    return { ok: true, event };
  },

  ADD_ANNOTATION(s, a, { now, user }) {
    const g = guard(user, 'REVIEW_DETECTION', s);
    if (g) return g;
    const obs = byId(s.observations, a.observationId);
    if (!obs) return fail('NOT_FOUND', 'Observation not found.');
    if (caseOfObservation(s, obs.id)) return fail('STATE', 'This observation is already part of a case.');
    if (obs.status === 'REJECTED') return fail('STATE', 'This observation was rejected.');
    if (a.wholeReport) {
      // A report with no photo: the reviewer confirms the report itself. No box, no made-up area.
      if (obs.evidenceAssetId) return fail('STATE', 'This report has a photo. Draw a box on it instead.');
      if (detectionsOf(s, obs.id).length) return fail('STATE', 'This report is already confirmed.');
      const rid = nextId(s, 'detection', 'det_new_', 3);
      s.detections.push({
        id: rid, observationId: obs.id, bbox: null, kind: 'report_confirmation', label: (typeof a.label === 'string' && a.label.trim()) || 'possible_litter', score: null,
        modelId: null, modelVersion: null, reviewStatus: 'accepted', reviewerId: user.id, reviewReason: 'Report confirmed without a photo.',
        annotatedBy: user.id, annotatedAt: now,
      });
      obs.status = 'REVIEWED';
      const ev = logEvent(s, now, user.id, 'REPORT_CONFIRMED', obs.id, `Confirmed report ${obs.id} without a photo; extent comes from the reporter's estimate.`);
      return { ok: true, event: ev, data: { detectionId: rid } };
    }
    const b = a.bbox;
    const okBox = Array.isArray(b) && b.length === 4 && b.every((n) => Number.isFinite(n) && n >= 0 && n <= 1) && b[2] - b[0] >= 0.01 && b[3] - b[1] >= 0.01;
    if (!okBox) return fail('VALIDATION', 'Draw a box at least 1% of the image wide and tall.');
    const label = (typeof a.label === 'string' ? a.label.trim() : '') || 'possible_litter';
    if (label.length > 60) return fail('VALIDATION', 'Label can be at most 60 characters.');
    const id = nextId(s, 'detection', 'det_new_', 3);
    s.detections.push({
      id, observationId: obs.id, bbox: b, kind: 'human_annotation', label, score: null,
      modelId: null, modelVersion: null, reviewStatus: 'unreviewed', reviewerId: null, reviewReason: null,
      annotatedBy: user.id, annotatedAt: now,
    });
    if (obs.status === 'NEW') obs.status = 'IN_REVIEW';
    const event = logEvent(s, now, user.id, 'ANNOTATION_ADDED', obs.id, `Added a human annotation "${label}" to ${obs.id}.`);
    return { ok: true, event, data: { detectionId: id } };
  },

  /** Store region proposals from an on-device model as model outputs awaiting human review. */
  ADD_MODEL_DETECTIONS(s, a, { now, user }) {
    const g = guard(user, 'CREATE_OBSERVATION', s);
    if (g) return g;
    const obs = byId(s.observations, a.observationId);
    if (!obs) return fail('NOT_FOUND', 'Observation not found.');
    if (caseOfObservation(s, obs.id)) return fail('STATE', 'This observation is already part of a case.');
    if (!a.model?.id || !a.model?.version) return fail('VALIDATION', 'Model name and version are required for model outputs.');
    const okBox = (b) => Array.isArray(b) && b.length === 4 && b.every((n) => Number.isFinite(n) && n >= 0 && n <= 1) && b[2] > b[0] && b[3] > b[1];
    const iou = (p, q) => {
      const w = Math.max(0, Math.min(p[2], q[2]) - Math.max(p[0], q[0]));
      const h = Math.max(0, Math.min(p[3], q[3]) - Math.max(p[1], q[1]));
      const i = w * h;
      return i / ((p[2] - p[0]) * (p[3] - p[1]) + (q[2] - q[0]) * (q[3] - q[1]) - i || 1);
    };
    const existing = detectionsOf(s, obs.id).map((d) => detectionBox(s, d)).filter(Boolean);
    const added = [];
    for (const pr of (a.proposals ?? []).slice(0, 12)) {
      if (!okBox(pr.bbox) || !Number.isFinite(pr.score)) continue;
      if (existing.some((b) => iou(b, pr.bbox) > 0.4)) continue; // already marked
      const id = nextId(s, 'detection', 'det_m_', 3);
      s.detections.push({
        id, observationId: obs.id, bbox: pr.bbox, kind: 'model_output', label: String(pr.label || 'possible_object').slice(0, 60),
        score: Math.round(Math.max(0, Math.min(1, pr.score)) * 100) / 100, modelId: a.model.id, modelVersion: a.model.version,
        reviewStatus: 'unreviewed', reviewerId: null, reviewReason: null, inferredAt: now, inferredBy: user.id,
      });
      const d = s.detections.at(-1);
      if (a.model.calibrated === true && d.score >= AUTO_CONFIDENCE) { d.reviewStatus = 'accepted'; d.autoConfirmed = true; d.reviewedAt = now; }
      existing.push(pr.bbox);
      added.push(id);
    }
    if (added.length && obs.status === 'NEW') obs.status = 'IN_REVIEW';
    const auto = added.filter((id) => byId(s.detections, id).autoConfirmed).length;
    if (added.length && detectionsOf(s, obs.id).every((d) => d.reviewStatus !== 'unreviewed')) obs.status = 'REVIEWED';
    const event = logEvent(s, now, user.id, 'MODEL_PROPOSALS', obs.id, `${a.model.id} ${a.model.version} found ${added.length} region${added.length === 1 ? '' : 's'} on ${obs.id}: ${auto} confirmed by AI, ${added.length - auto} for a human check.`);
    const opened = auto ? autoCase(s, obs.id, { now, user }) : null;
    return { ok: true, event, data: { added, caseId: opened?.data?.caseId ?? null } };
  },

  REVIEW_DETECTION(s, a, { now, user }) {
    const g = guard(user, 'REVIEW_DETECTION', s);
    if (g) return g;
    const det = byId(s.detections, a.detectionId);
    if (!det) return fail('NOT_FOUND', 'Annotation not found.');
    const obs = byId(s.observations, det.observationId);
    if (caseOfObservation(s, obs.id)) return fail('STATE', 'Annotations are locked once a case exists.');
    if (obs.status === 'REJECTED') return fail('STATE', 'The observation was rejected.');
    const sheen = obs.observationType === 'surface_sheen';
    const decisions = sheen ? ['accept', 'reject', 'relabel', 'uncertain', 'lookalike'] : ['accept', 'reject', 'relabel'];
    if (!decisions.includes(a.decision)) return fail('VALIDATION', sheen ? 'Unknown review decision.' : 'Uncertain and lookalike apply to surface sheens only.');
    const target = { accept: 'accepted', reject: 'rejected', relabel: 'relabelled', uncertain: 'uncertain', lookalike: 'lookalike' }[a.decision];
    if (a.decision !== 'relabel' && det.reviewStatus === target) return fail('STATE', `This region is already marked ${target}.`);
    if (a.decision !== 'accept') {
      const bad = requireText(a.reason, 3, 'Reason');
      if (bad) return bad;
    }
    if (a.decision === 'relabel') {
      const bad = requireText(a.label, 3, 'New label', 60);
      if (bad) return bad;
      det.previousLabel = det.label;
      det.label = a.label.trim();
    }
    det.reviewStatus = { accept: 'accepted', reject: 'rejected', relabel: 'relabelled', uncertain: 'uncertain', lookalike: 'lookalike' }[a.decision];
    det.reviewerId = user.id;
    det.reviewReason = (a.reason ?? '').trim() || null;
    det.reviewedAt = now;
    const all = detectionsOf(s, obs.id);
    obs.status = all.every((d) => d.reviewStatus !== 'unreviewed') ? 'REVIEWED' : 'IN_REVIEW';
    const event = logEvent(s, now, user.id, 'ANNOTATION_REVIEWED', obs.id,
      `${det.reviewStatus[0].toUpperCase()}${det.reviewStatus.slice(1)} "${det.label}" on ${obs.id}${det.reviewReason ? `: ${det.reviewReason}` : ''}.`);
    return { ok: true, event };
  },

  REJECT_OBSERVATION(s, a, { now, user }) {
    const g = guard(user, 'REJECT_OBSERVATION', s);
    if (g) return g;
    const obs = byId(s.observations, a.observationId);
    if (!obs) return fail('NOT_FOUND', 'Observation not found.');
    if (caseOfObservation(s, obs.id)) return fail('STATE', 'This observation is already part of a case.');
    if (obs.status === 'REJECTED') return fail('STATE', 'Already rejected.');
    const bad = requireText(a.reason, 3, 'Reason');
    if (bad) return bad;
    obs.status = 'REJECTED';
    obs.rejectReason = a.reason.trim();
    obs.reviewedAt = now;
    const event = logEvent(s, now, user.id, 'OBSERVATION_REJECTED', obs.id, `Rejected ${obs.id}: ${obs.rejectReason}.`);
    return { ok: true, event };
  },

  CREATE_CASE(s, a, { now, user }) {
    const g = guard(user, 'CREATE_CASE', s);
    if (g) return g;
    const obs = byId(s.observations, a.observationId);
    if (!obs) return fail('NOT_FOUND', 'Observation not found.');
    const existing = caseOfObservation(s, obs.id);
    if (existing) return fail('STATE', `Already part of ${existing.ref}.`, { details: { caseId: existing.id } });
    if (obs.status === 'REJECTED') return fail('STATE', 'A rejected observation cannot become a case.');
    const dets = detectionsOf(s, obs.id);
    if (dets.length === 0) return fail('STATE', 'Add and review at least one annotation first.', { suggestion: 'Draw a box around the litter in the evidence image.' });
    if (dets.some((d) => d.reviewStatus === 'unreviewed')) return fail('STATE', 'Review every annotation before creating a case.');
    const kind = caseKindOf(obs);
    const worth = kind === 'sampling' ? [...ACCEPTED_REVIEW, 'uncertain'] : ACCEPTED_REVIEW;
    if (!dets.some((d) => worth.includes(d.reviewStatus))) {
      return fail('STATE', kind === 'sampling' ? 'No region was kept as a candidate sheen, so there is nothing to sample.' : 'No annotation was accepted, so there is nothing to clean.', { suggestion: 'Reject the observation instead.' });
    }

    if (!a.overrideDuplicateReason) {
      const dup = s.cases.find((c) => {
        if (!OPEN_CASE_STATUSES.includes(c.status) || c.zoneId !== obs.zoneId) return false;
        return c.observationIds.some((oid) => {
          const o = byId(s.observations, oid);
          return o && distanceM(o.location.coordinates, obs.location.coordinates) <= DUPLICATE_RADIUS_M;
        });
      });
      if (dup) {
        return fail('POSSIBLE_DUPLICATE', `An open case ${dup.ref} is within ${DUPLICATE_RADIUS_M} m in the same zone.`, {
          suggestion: `Link this observation to ${dup.ref}, or create a separate case with a reason.`,
          details: { caseId: dup.id },
        });
      }
    } else {
      const bad = requireText(a.overrideDuplicateReason, 5, 'Reason for a separate case');
      if (bad) return bad;
    }

    const n = s.counters.case;
    const id = nextId(s, 'case', 'cas_');
    const kase = {
      id,
      ref: `DG-${String(n).padStart(4, '0')}`,
      observationIds: [obs.id],
      zoneId: obs.zoneId,
      kind,
      status: 'CONFIRMED',
      createdAt: now,
      createdBy: user.id,
      priority: null,
      priorityConfirmedBy: null,
      crewId: null,
      taskId: null,
      verification: null,
      outcome: null,
      separateFromDuplicateReason: a.overrideDuplicateReason?.trim() ?? null,
    };
    kase.priority = recomputePriority(s, kase, now);
    s.cases.push(kase);
    obs.status = 'IN_CASE';
    const event = logEvent(s, now, user.id, 'CASE_CREATED', id,
      `Created ${kase.ref} from ${obs.id}${kind === 'sampling' ? ' as a water sampling case (an image cannot confirm oil)' : ''}. Suggested priority ${kase.priority.bandLabel} (${kase.priority.score}).`);
    return { ok: true, event, data: { caseId: id } };
  },

  LINK_DUPLICATE(s, a, { now, user }) {
    const g = guard(user, 'LINK_DUPLICATE', s);
    if (g) return g;
    const obs = byId(s.observations, a.observationId);
    const kase = byId(s.cases, a.caseId);
    if (!obs || !kase) return fail('NOT_FOUND', 'Observation or case not found.');
    if (caseOfObservation(s, obs.id)) return fail('STATE', 'Already linked to a case.');
    if (!OPEN_CASE_STATUSES.includes(kase.status)) return fail('STATE', `${kase.ref} is ${kase.status.toLowerCase()} and cannot take new observations.`);
    kase.observationIds.push(obs.id);
    obs.status = 'LINKED_DUPLICATE';
    let summary = `Linked ${obs.id} to ${kase.ref} as a duplicate report.`;
    if (['CONFIRMED', 'PRIORITISED'].includes(kase.status)) {
      kase.priority = recomputePriority(s, kase, now);
      summary += ` Priority recalculated: ${kase.priority.bandLabel} (${kase.priority.score}).`;
    }
    const event = logEvent(s, now, user.id, 'DUPLICATE_LINKED', kase.id, summary);
    return { ok: true, event };
  },

  CONFIRM_PRIORITY(s, a, { now, user }) {
    const g = guard(user, 'CONFIRM_PRIORITY', s);
    if (g) return g;
    const kase = byId(s.cases, a.caseId);
    if (!kase) return fail('NOT_FOUND', 'Case not found.');
    if (!canTransitionCase(kase.status, 'PRIORITISED')) return fail('STATE', `${kase.ref} is ${kase.status.toLowerCase()}; priority can only be confirmed on a confirmed case.`);
    kase.priority = recomputePriority(s, kase, now);
    if (a.overrideBand) {
      if (!['HIGH', 'MEDIUM', 'LOW'].includes(a.overrideBand)) return fail('VALIDATION', 'Unknown priority band.');
      const bad = requireText(a.overrideReason, 5, 'Override reason');
      if (bad) return bad;
      kase.priority.override = { band: a.overrideBand, reason: a.overrideReason.trim(), by: user.id, at: now };
    }
    kase.status = 'PRIORITISED';
    kase.priorityConfirmedBy = user.id;
    kase.priorityConfirmedAt = now;
    Object.assign(kase, dueFor(s, kase, now));
    const band = kase.priority.override?.band ?? kase.priority.band;
    const event = logEvent(s, now, user.id, 'PRIORITY_CONFIRMED', kase.id,
      `Confirmed ${kase.ref} priority as ${band.toLowerCase()}${kase.priority.override ? ` (override: ${kase.priority.override.reason})` : ` (index ${kase.priority.score})`}. Due ${kase.dueReason}.`);
    return { ok: true, event };
  },

  ASSIGN_CREW(s, a, { now, user }) {
    const g = guard(user, 'ASSIGN_CREW', s);
    if (g) return g;
    const kase = byId(s.cases, a.caseId);
    const crew = byId(s.crews, a.crewId);
    if (!kase || !crew) return fail('NOT_FOUND', 'Case or crew not found.');
    if (kase.status !== 'PRIORITISED') return fail('STATE', `Confirm the priority of ${kase.ref} before assigning a crew.`);
    const need = SKILL_FOR_KIND[kase.kind ?? 'cleanup'];
    if (!crewSkills(crew).includes(need)) {
      return fail('SKILL', need === 'water_sampling' ? `${crew.name} is not equipped to take water samples.` : `${crew.name} is a sampling team, not a clean-up crew.`, { suggestion: need === 'water_sampling' ? 'Assign the Marine Sampling Team.' : 'Assign a clean-up crew.' });
    }
    if (!crew.onShift) return fail('CAPACITY', `${crew.name} is off shift.`, { suggestion: 'Choose an on-shift crew.' });
    const active = activeTasksOfCrew(s, crew.id).length;
    if (active >= crew.capacity) return fail('CAPACITY', `${crew.name} is at capacity (${active}/${crew.capacity} active tasks).`, { suggestion: 'Choose another crew or wait for a task to finish.' });
    let taskId = `tsk_${kase.id.slice(4)}`;
    for (let n = 2; byId(s.tasks, taskId); n++) taskId = `tsk_${kase.id.slice(4)}_${n}`; // a reopened case gets a new task
    s.tasks.push({ id: taskId, caseId: kase.id, crewId: crew.id, kind: kase.kind ?? 'cleanup', status: 'assigned', assignedAt: now, afterAssetIds: [], quantity: null, samples: null, fieldNotes: '' });
    kase.status = 'ASSIGNED';
    kase.crewId = crew.id;
    kase.taskId = taskId;
    // Approval record: who chose which option, and what else was on the table.
    const others = crewSuggestions(s, kase.id).filter((o) => o.crew.id !== crew.id);
    kase.approval = { by: user.id, at: now, chosen: crew.id, considered: others.map((o) => ({ crewId: o.crew.id, why: o.blocked ?? `${o.free} slots free, ${(o.metres / 1000).toFixed(1)} km away` })), note: (a.note ?? '').trim() || null };
    const event = logEvent(s, now, user.id, 'CREW_ASSIGNED', kase.id, `Assigned ${kase.ref} to ${crew.name}.`);
    return { ok: true, event, data: { taskId } };
  },

  TASK_PROGRESS(s, a, { now, user }) {
    const g = guard(user, 'PROGRESS_TASK', s);
    if (g) return g;
    const task = byId(s.tasks, a.taskId);
    if (!task) return fail('NOT_FOUND', 'Task not found.');
    if (user.crewId !== task.crewId) return fail('FORBIDDEN', 'This task belongs to another crew.', { suggestion: 'Switch to that crew lead.' });
    if (a.to === 'arrived' && a.position) {
      const kz = byId(s.cases, task.caseId);
      const so = byId(s.observations, kz?.observationIds[0]);
      if (so?.location && isValidLonLat(a.position.coordinates)) {
        const f = fenceStatus(a.position.coordinates, so.location.coordinates, so.location.uncertaintyM, a.position.accuracyM);
        if (!f.inside && (a.offsiteReason ?? '').trim().length < 5) {
          return fail('GEOFENCE', `You are ${f.distanceM >= 1000 ? `${(f.distanceM / 1000).toFixed(1)} km` : `${f.distanceM} m`} from the site, outside its ${f.radiusM} m area.`, { suggestion: 'Move closer, or give a reason (for example the site is only reachable from here).' });
        }
        task.arrivedPlace = { distanceM: f.distanceM, inside: f.inside, accuracyM: a.position.accuracyM ?? null, reason: f.inside ? null : a.offsiteReason.trim() };
      }
    }
    if (user.role === 'FIELD_WORKER' && ['accepted', 'completed'].includes(a.to)) {
      return fail('FORBIDDEN', 'Your crew lead accepts and completes tasks.', { suggestion: 'You can mark the crew en route, on site and working.' });
    }
    if (!canTransitionTask(task.status, a.to)) return fail('STATE', `A task that is ${task.status.replace('_', ' ')} cannot move to ${String(a.to).replace('_', ' ')}.`);
    const kase = byId(s.cases, task.caseId);
    if (kase.status === 'ON_HOLD') return fail('STATE', `${kase.ref} is on hold.`);
    if (a.to === 'completed') {
      const sampling = task.kind === 'sampling';
      const hasAfter = sampling ? Boolean(task.samples) : task.afterAssetIds.length > 0;
      const exception = (a.exceptionReason ?? '').trim();
      if (!hasAfter && exception.length < 5) {
        return fail('EVIDENCE', sampling ? 'Record the samples taken before completing, or explain why none could be taken.' : 'Add an after photo before completing, or explain why it is not possible.');
      }
      if (!hasAfter) task.completionException = exception;
    }
    task.status = a.to;
    task[`${a.to}At`] = now;
    const STEP_TEXT = { accepted: 'crew accepted the task', en_route: 'crew on the way', arrived: 'crew arrived on site', in_progress: 'work started', completed: 'work complete' };
    let summary = `${kase.ref}: ${STEP_TEXT[a.to] ?? a.to.replace('_', ' ')}.`;
    if (a.to === 'accepted' && kase.status === 'ASSIGNED') {
      kase.status = 'IN_PROGRESS';
    }
    if (a.to === 'completed') {
      kase.status = 'AWAITING_VERIFICATION';
      summary = `${kase.ref}: field work completed${task.completionException ? ` without after photo (${task.completionException})` : ''}. Awaiting verification.`;
    }
    const event = logEvent(s, now, user.id, 'TASK_PROGRESS', kase.id, summary);
    return { ok: true, event };
  },

  /** A reviewer sends the drone back over the cleaned site; the re-check joins the evidence chain. */
  REQUEST_DRONE_RECHECK(s, a, { now, user }) {
    const g = guard(user, 'REQUEST_DRONE_RECHECK', s);
    if (g) return g;
    const kase = byId(s.cases, a.caseId);
    if (!kase) return fail('NOT_FOUND', 'Case not found.');
    if (kase.status !== 'AWAITING_VERIFICATION') return fail('STATE', `${kase.ref} is not awaiting verification.`);
    if ((kase.recheckAssetIds ?? []).length) return fail('STATE', 'A drone re-check is already attached.');
    const obs = byId(s.observations, kase.observationIds[0]);
    const before = byId(s.assets, obs?.evidenceAssetId);
    if (!before?.afterSrc) return fail('STATE', 'No drone covers this site yet.', { suggestion: 'Verify from the crew photo, or return the task to the field.' });
    const assetId = nextId(s, 'asset', 'ast_recheck_');
    s.assets.push({
      id: assetId, kind: 'aerial_image', sourceId: before.sourceId, assetClass: 'DRONE_RECHECK', src: before.afterSrc,
      width: before.width, height: before.height, regions: [], feed: before.feed,
      caption: `Drone re-check from above (${before.feed ?? 'UAV'}), ${before.recheckView ?? 'same angle as the first capture'}.`,
      location: obs.location?.coordinates ?? null, capturedAt: now, uploadedBy: user.id,
    });
    kase.recheckAssetIds = [assetId];
    const event = logEvent(s, now, user.id, 'DRONE_RECHECK', kase.id, `${kase.ref}: drone re-check image added (${before.feed ?? 'aerial'}, ${before.recheckView ?? 'same angle as the first capture'}).`);
    return { ok: true, event, data: { assetId } };
  },

  ADD_FIELD_EVIDENCE(s, a, { now, user }) {
    const g = guard(user, 'ADD_FIELD_EVIDENCE', s);
    if (g) return g;
    const task = byId(s.tasks, a.taskId);
    if (!task) return fail('NOT_FOUND', 'Task not found.');
    if (user.crewId !== task.crewId) return fail('FORBIDDEN', 'This task belongs to another crew.');
    if (!['arrived', 'in_progress'].includes(task.status)) return fail('STATE', 'After evidence can be added once the crew has arrived.');
    const assetId = nextId(s, 'asset', 'ast_after_');
    const siteObs = byId(s.observations, byId(s.cases, task.caseId)?.observationIds[0]);
    const site = siteObs?.location?.coordinates;
    const siteUnc = siteObs?.location?.uncertaintyM ?? 0;
    let place = null;
    if (a.upload) {
      const v = validateUpload(a.upload);
      if (v) return v;
      place = placeOfCapture(a.position, site, siteUnc);
      s.assets.push({
        id: assetId, kind: 'upload', sourceId: 'src_field_upload', assetClass: 'TEAM_CAPTURED',
        mime: a.upload.mime, bytes: a.upload.bytes, width: a.upload.width, height: a.upload.height,
        dataUrl: a.upload.dataUrl, capturedAt: now, uploadedBy: user.id, caption: 'After photo uploaded by the field crew.', ...photoMeta(a.upload),
        place,
      });
    } else if (a.syntheticAfterOf) {
      // Demo path for testers without a camera: the same synthetic scene with debris removed.
      const kase = byId(s.cases, task.caseId);
      const obs = byId(s.observations, kase.observationIds[0]);
      const before = byId(s.assets, obs.evidenceAssetId);
      if (before?.kind === 'aerial_image' && (before.phoneAfterSrc || before.afterSrc)) {
        // Scenario phone shot: the crew lead photographs the cleaned site at ground level.
        const phone = Boolean(before.phoneAfterSrc);
        // Scenario stand-in for the phone's GPS fix: a few metres from the reported spot.
        const fix = site ? { coordinates: [site[0] + 0.00009, site[1] + 0.00006], accuracyM: 6, source: 'scenario' } : null;
        place = placeOfCapture(fix, site, siteUnc);
        s.assets.push({
          place,
          id: assetId, kind: 'aerial_image', sourceId: before.sourceId, assetClass: phone ? 'CREW_PHONE_SCENARIO' : before.assetClass,
          src: phone ? before.phoneAfterSrc : before.afterSrc, width: phone ? 900 : 1376, height: phone ? 1200 : 768, regions: [],
          caption: phone ? 'Crew phone photo after clean-up, taken at ground level.' : 'Reference after image.',
          capture: phone ? { device: 'Crew phone', view: 'Ground level' } : null,
          location: obs.location?.coordinates ?? null, capturedAt: now, uploadedBy: user.id,
        });
        task.afterAssetIds.push(assetId);
        const k = byId(s.cases, task.caseId);
        const ev = logEvent(s, now, user.id, 'AFTER_EVIDENCE_ADDED', k.id, `${k.ref}: ${phone ? `crew phone photo of the cleaned site added (ground level, ${placeSummary(place)})` : 'after evidence added (reference image)'}.`);
        return { ok: true, event: ev, data: { assetId } };
      }
      if (!before?.scene) return fail('STATE', 'No reference after image for this site. Upload a photo instead.');
      s.assets.push({
        id: assetId, kind: 'synthetic_scene', sourceId: 'src_demo_scene', assetClass: 'CODE_GENERATED_ILLUSTRATION',
        scene: { ...before.scene, debris: [] }, caption: 'Synthetic after scene (illustrative, demo only).', capturedAt: now, uploadedBy: user.id,
      });
    } else {
      return fail('VALIDATION', 'Attach a photo.');
    }
    task.afterAssetIds.push(assetId);
    const kase = byId(s.cases, task.caseId);
    const event = logEvent(s, now, user.id, 'AFTER_EVIDENCE_ADDED', kase.id,
      `${kase.ref}: after evidence added (${a.upload ? `uploaded photo, ${placeSummary(place)}` : 'synthetic demo scene'}).`);
    return { ok: true, event, data: { assetId } };
  },

  RECORD_QUANTITY(s, a, { now, user }) {
    const g = guard(user, 'ADD_FIELD_EVIDENCE', s);
    if (g) return g;
    const task = byId(s.tasks, a.taskId);
    if (!task) return fail('NOT_FOUND', 'Task not found.');
    if (user.crewId !== task.crewId) return fail('FORBIDDEN', 'This task belongs to another crew.');
    if (!['arrived', 'in_progress'].includes(task.status)) return fail('STATE', 'Quantities can be recorded once the crew has arrived.');
    const bags = Number(a.bags);
    if (!Number.isInteger(bags) || bags < 0 || bags > 500) return fail('VALIDATION', 'Bags must be a whole number from 0 to 500.');
    let weightKg = null;
    if (a.weightKg !== null && a.weightKg !== undefined && a.weightKg !== '') {
      weightKg = Number(a.weightKg);
      if (!Number.isFinite(weightKg) || weightKg < 0 || weightKg > 5000) return fail('VALIDATION', 'Weight must be between 0 and 5000 kg.');
    }
    if (!['counted', 'weighed', 'estimated'].includes(a.method)) return fail('VALIDATION', 'Say how the quantity was obtained.');
    if (a.method === 'weighed' && weightKg === null) return fail('VALIDATION', 'Enter the weighed amount in kg, or choose another method.');
    task.quantity = {
      bags,
      weightKg,
      method: a.method,
      mode: a.method === 'estimated' ? 'proposed' : 'measured',
      recordedAt: now,
      recordedBy: user.id,
    };
    const kase = byId(s.cases, task.caseId);
    const event = logEvent(s, now, user.id, 'QUANTITY_RECORDED', kase.id,
      `${kase.ref}: ${bags} bag${bags === 1 ? '' : 's'}${weightKg !== null ? `, ${weightKg} kg` : ''} (${a.method}).`);
    return { ok: true, event };
  },

  CANCEL_CASE(s, a, { now, user }) {
    const g = guard(user, 'CANCEL_CASE', s);
    if (g) return g;
    const kase = byId(s.cases, a.caseId);
    if (!kase) return fail('NOT_FOUND', 'Case not found.');
    if (!canTransitionCase(kase.status, 'CANCELLED')) return fail('STATE', `${kase.ref} cannot be cancelled once a crew is assigned.`, { suggestion: 'Put it on hold, or return the task first.' });
    const bad = requireText(a.reason, 5, 'Reason');
    if (bad) return bad;
    kase.status = 'CANCELLED';
    kase.cancelled = { by: user.id, at: now, reason: a.reason.trim() };
    const event = logEvent(s, now, user.id, 'CASE_CANCELLED', kase.id, `${kase.ref} cancelled: ${a.reason.trim()}.`);
    return { ok: true, event };
  },

  /** Reopen a closed case (litter came back, or the verification was wrong). The old closure stays on record. */
  REOPEN_CASE(s, a, { now, user }) {
    const g = guard(user, 'REOPEN_CASE', s);
    if (g) return g;
    const kase = byId(s.cases, a.caseId);
    if (!kase) return fail('NOT_FOUND', 'Case not found.');
    if (kase.status !== 'CLOSED') return fail('STATE', 'Only closed cases can be reopened.');
    const bad = requireText(a.reason, 5, 'Reason');
    if (bad) return bad;
    kase.previous = [...(kase.previous ?? []), { verification: kase.verification, outcome: kase.outcome, closedAt: kase.closedAt, taskId: kase.taskId, crewId: kase.crewId, reopenedAt: now, reopenedBy: user.id, reason: a.reason.trim() }];
    Object.assign(kase, { status: 'CONFIRMED', verification: null, outcome: null, closedAt: null, taskId: null, crewId: null, recheckAssetIds: [], dueAt: null, dueReason: null, approval: null });
    kase.priority = recomputePriority(s, kase, now);
    const event = logEvent(s, now, user.id, 'CASE_REOPENED', kase.id, `${kase.ref} reopened: ${a.reason.trim()}. Previous closure kept on record.`);
    return { ok: true, event };
  },

  /** A reviewer settles a wildlife sighting: confirm a species, mark it unknown, or reject it as not wildlife. */
  REVIEW_SIGHTING(s, a, { now, user }) {
    const g = guard(user, 'REVIEW_SIGHTING', s);
    if (g) return g;
    const sg = byId(s.sightings ?? [], a.sightingId);
    if (!sg) return fail('NOT_FOUND', 'Sighting not found.');
    if (sg.status !== 'NEW') return fail('STATE', 'This sighting was already reviewed.');
    if (!['confirm', 'unknown', 'not_wildlife'].includes(a.decision)) return fail('VALIDATION', 'Unknown review decision.');
    const sp = a.decision === 'confirm' ? byId(s.species ?? [], a.speciesId) : null;
    if (a.decision === 'confirm' && !sp) return fail('VALIDATION', 'Choose the species from the register.');
    if (a.decision !== 'confirm') {
      const bad = requireText(a.reason, 3, 'Reason');
      if (bad) return bad;
    }
    const count = a.count === undefined || a.count === '' ? null : Number(a.count);
    if (count !== null && (!Number.isInteger(count) || count < 0 || count > 5000)) return fail('VALIDATION', 'Count must be a whole number.');
    sg.review = { decision: a.decision, speciesId: sp?.id ?? null, count, countMethod: count === null ? null : 'counted_on_image', reason: (a.reason ?? '').trim() || null, by: user.id, at: now };
    sg.status = a.decision === 'not_wildlife' ? 'REJECTED' : 'RECORDED';
    const area = byId(s.protectedAreas ?? [], sg.areaId);
    const what = a.decision === 'confirm' ? `${sp.common}${count !== null ? ` x${count}` : ''}` : a.decision === 'unknown' ? 'unknown animal' : 'not wildlife';
    const event = logEvent(s, now, user.id, 'SIGHTING_REVIEWED', sg.id, `${sg.id}: recorded as ${what} in ${area?.name ?? 'a protected area'} (location kept at region level).`);
    return { ok: true, event };
  },

  /** Plan a drone mission. Over a protected area it is blocked until a permit is recorded. */
  PLAN_MISSION(s, a, { now, user }) {
    const g = guard(user, 'PLAN_MISSION', s);
    if (g) return g;
    const bad = requireText(a.title, 4, 'Mission title', 160);
    if (bad) return bad;
    const [kind, id] = String(a.target ?? '').split(':');
    const target = kind === 'zone' ? byId(s.zones, id) : kind === 'protected_area' ? byId(s.protectedAreas ?? [], id) : null;
    if (!target) return fail('VALIDATION', 'Choose where the drone will fly.');
    if (!/^UAV-\d{2}$/.test(a.uav ?? '')) return fail('VALIDATION', 'Choose a drone.');
    const fly = canFly(s.fleet, a.uav);
    if (!fly.ok) return fail('GROUNDED', fly.reason, { suggestion: 'Choose a ready drone, or log the repair first.' });
    const n = s.counters.mission ?? 1;
    const mid = nextId(s, 'mission', 'msn_', 3);
    const protectedArea = kind === 'protected_area';
    const m = { id: mid, ref: `MSN-${String(n).padStart(3, '0')}`, title: a.title.trim(), uav: a.uav, target: { kind, id }, purpose: a.purpose || 'Survey', status: protectedArea ? 'BLOCKED_PERMISSION' : 'APPROVED', permit: null, plannedAt: now, plannedBy: user.id, flownAt: null, completedAt: null, mode: null, outputs: [] };
    s.missions.push(m);
    const event = logEvent(s, now, user.id, 'MISSION_PLANNED', mid, `${m.ref} planned: ${m.title} (${a.uav}).${protectedArea ? ` Blocked until a permit is recorded: ${target.droneRule}` : ''}`);
    return { ok: true, event, data: { missionId: mid } };
  },

  RECORD_PERMIT(s, a, { now, user }) {
    const g = guard(user, 'RECORD_PERMIT', s);
    if (g) return g;
    const m = byId(s.missions ?? [], a.missionId);
    if (!m) return fail('NOT_FOUND', 'Mission not found.');
    if (m.status !== 'BLOCKED_PERMISSION') return fail('STATE', `${m.ref} does not need a permit.`);
    const bad = requireText(a.permitRef, 4, 'Permit reference', 60);
    if (bad) return bad;
    m.permit = { ref: a.permitRef.trim(), at: now, by: user.id };
    m.status = 'APPROVED';
    const event = logEvent(s, now, user.id, 'MISSION_PERMIT', m.id, `${m.ref}: permit ${m.permit.ref} recorded; mission approved.`);
    return { ok: true, event };
  },

  ADVANCE_MISSION(s, a, { now, user }) {
    const g = guard(user, 'PLAN_MISSION', s);
    if (g) return g;
    const m = byId(s.missions ?? [], a.missionId);
    if (!m) return fail('NOT_FOUND', 'Mission not found.');
    const next = { APPROVED: ['FLOWN', 'CANCELLED'], BLOCKED_PERMISSION: ['CANCELLED'], FLOWN: ['COMPLETE'] }[m.status] ?? [];
    if (!next.includes(a.to)) return fail('STATE', `${m.ref} cannot move from ${m.status.toLowerCase().replace('_', ' ')} to ${String(a.to).toLowerCase()}.`, m.status === 'BLOCKED_PERMISSION' ? { suggestion: 'Record the permit first.' } : {});
    m.status = a.to;
    if (a.to === 'FLOWN') { m.flownAt = now; m.mode = 'replayed'; }
    if (a.to === 'COMPLETE') m.completedAt = now;
    const event = logEvent(s, now, user.id, 'MISSION_PROGRESS', m.id, `${m.ref}: ${a.to === 'FLOWN' ? 'flight recorded (scenario replay)' : a.to.toLowerCase()}.`);
    return { ok: true, event };
  },

  /** Create a mission authorization draft (simulated lifecycle; see domain/missionauth.js). */
  // Dhafra Intelligence task record: what was asked, the steps run, the outcome and who confirmed.
  INTEL_TASK(s, a, { now, user }) {
    const g = guard(user, 'ASSIST', s);
    if (g) return g;
    const t = a.task;
    if (!t?.title || !['running', 'waiting', 'done', 'rejected', 'failed', 'undone'].includes(t.status)) return fail('VALIDATION', 'A task needs a title and a known status.');
    s.intel ??= { tasks: [], hidden: {} };
    s.intel.tasks ??= [];
    let rec = t.id ? s.intel.tasks.find((x) => x.id === t.id) : null;
    if (!rec) {
      rec = { id: `itk_${String(s.intel.tasks.length + 1).padStart(4, '0')}`, createdAt: now, by: user.id, kind: t.kind ?? 'assist', title: String(t.title).slice(0, 200), steps: [], refs: [] };
      s.intel.tasks.push(rec);
    }
    rec.status = t.status; rec.updatedAt = now;
    if (t.steps) rec.steps = t.steps.slice(0, 20).map((x) => ({ label: String(x.label).slice(0, 160), status: x.status ?? 'done', at: x.at ?? now }));
    if (t.refs) rec.refs = t.refs.slice(0, 10);
    if (t.note) rec.note = String(t.note).slice(0, 500);
    if (t.undo !== undefined) rec.undo = t.undo;
    // Only settled outcomes are audited; drafts in progress and drafts closed without saving are not record changes.
    const settled = ['done', 'failed', 'undone'].includes(rec.status) || (rec.status === 'rejected' && rec.note !== 'Closed without saving.');
    const event = settled ? logEvent(s, now, user.id, 'INTEL_TASK', rec.id, `Dhafra Intelligence: ${rec.title} (${({ done: 'done', failed: 'failed', undone: 'undone', rejected: 'rejected' })[rec.status]}).`) : null;
    return { ok: true, event, data: { taskId: rec.id } };
  },
  // Dismiss (until = null) or snooze (until = ISO time) a note; show = true brings it back.
  INTEL_HIDE(s, a, { now, user }) {
    const g = guard(user, 'ASSIST', s);
    if (g) return g;
    if (!a.key) return fail('VALIDATION', 'Which note?');
    s.intel ??= { tasks: [], hidden: {} };
    s.intel.hidden ??= {};
    if (a.show) delete s.intel.hidden[a.key];
    else s.intel.hidden[a.key] = { at: now, by: user.id, until: a.until ?? null };
    const event = logEvent(s, now, user.id, 'INTEL_HIDE', a.key, a.show ? 'Dhafra Intelligence note restored.' : a.until ? 'Dhafra Intelligence note snoozed.' : 'Dhafra Intelligence note dismissed.');
    return { ok: true, event };
  },
  AUTH_CREATE(s, a, { now, user }) {
    const g = guard(user, 'PLAN_MISSION', s);
    if (g) return g;
    const p = a.plan;
    if (!p || !/^UAV-\d{2}$/.test(p.uav ?? '') || !Array.isArray(p.path) || p.path.length < 2) return fail('VALIDATION', 'A plan needs an aircraft and a flight path.');
    s.authorizations ??= [];
    s.counters.auth ??= 1;
    const n = s.counters.auth;
    const id = nextId(s, 'auth', 'auth_', 3);
    const rec = { id, ref: `SIM-AUTH-${now.slice(0, 4)}-${String(n).padStart(4, '0')}`, uav: p.uav, status: 'DRAFT', simulated: true, plan: clone(p), screening: null, request: null, decision: null, flight: null,
      createdAt: now, createdBy: user.id, history: [{ at: now, status: 'DRAFT', note: 'Draft created.', by: user.id }] };
    s.authorizations.push(rec);
    const event = logEvent(s, now, user.id, 'AUTH_DRAFT', id, `${rec.ref}: draft for ${p.uav}, ${p.title}.`);
    return { ok: true, event, data: { authId: id } };
  },

  /** Move a mission authorization through its lifecycle. Every decision is simulated. */
  AUTH_STEP(s, a, { now, user }) {
    const g = guard(user, 'PLAN_MISSION', s);
    if (g) return g;
    const rec = byId(s.authorizations ?? [], a.authId);
    if (!rec) return fail('NOT_FOUND', 'Authorization not found.');
    const others = s.authorizations.filter((o) => o.id !== rec.id && ['APPROVED', 'ACTIVE'].includes(effectiveStatus(o, now))).map((o) => o.plan);
    const r = authTransition(rec, a.step, { patch: a.patch, reason: a.reason, flight: a.flight, ref: a.ref, by: user.id }, { now, others });
    if (!r.ok) return fail(r.code, r.error);
    Object.assign(rec, r.rec);
    // Keep the fleet's mission list in step: an approval plans the mission, completion closes it.
    if (a.step === 'DECIDE' && rec.status === 'APPROVED' && !rec.missionId) {
      const m = HANDLERS.PLAN_MISSION(s, { title: rec.plan.title, target: `zone:${a.zoneId ?? 'zn_mirfa_public_beach'}`, uav: rec.uav, purpose: `${rec.plan.purpose} (${rec.ref}, simulated)` }, { now, user });
      if (m.ok) rec.missionId = m.data.missionId;
    }
    if (a.step === 'COMPLETE' && rec.missionId) {
      HANDLERS.ADVANCE_MISSION(s, { missionId: rec.missionId, to: 'FLOWN' }, { now, user });
      HANDLERS.ADVANCE_MISSION(s, { missionId: rec.missionId, to: 'COMPLETE' }, { now, user });
    }
    const event = logEvent(s, now, user.id, `AUTH_${a.step}`, rec.id, `${rec.ref}: ${r.note}`);
    return { ok: true, event, data: { status: rec.status } };
  },

  /** A crew phone shares its position while navigating; geofence entries and exits are logged. */
  UPDATE_CREW_POSITION(s, a, { now, user }) {
    const g = guard(user, 'ADD_FIELD_EVIDENCE', s);
    if (g) return g;
    const crew = byId(s.crews, user.crewId);
    if (!crew) return fail('FORBIDDEN', 'You are not on a crew.');
    if (!isValidLonLat(a.coordinates)) return fail('VALIDATION', 'Position is not valid.');
    crew.live = { coordinates: a.coordinates, accuracyM: Number.isFinite(a.accuracyM) ? Math.round(a.accuracyM) : null, at: now, by: user.id, source: a.source === 'simulated' ? 'simulated' : 'gps', taskId: a.taskId ?? null };
    const task = a.taskId ? byId(s.tasks, a.taskId) : null;
    if (task && task.crewId === crew.id) {
      const kz = byId(s.cases, task.caseId);
      const so = byId(s.observations, kz?.observationIds[0]);
      if (so?.location) {
        const f = fenceStatus(a.coordinates, so.location.coordinates, so.location.uncertaintyM, a.accuracyM);
        crew.live.distanceM = f.distanceM;
        if (task.fence?.inside !== f.inside) {
          const entering = f.inside;
          task.fence = { inside: f.inside, at: now, distanceM: f.distanceM };
          if (task.fence && (entering || task.fenceSeen)) {
            const ev = logEvent(s, now, user.id, 'GEOFENCE', kz.id, `${kz.ref}: ${crew.name} ${entering ? 'entered' : 'left'} the site area (${f.distanceM} m from the pin${crew.live.source === 'simulated' ? ', simulated drive' : ''}).`);
            task.fenceSeen = true;
            return { ok: true, event: ev, data: f };
          }
          task.fenceSeen = true;
        }
      }
    }
    return { ok: true, event: null, data: null };
  },

  /** Fleet maintenance: service, fix an issue, ground or return to service, swap a battery pack out. */
  FLEET_MAINTENANCE(s, a, { now, user }) {
    const g = guard(user, 'RECORD_PERMIT', s);
    if (g) return g;
    const f = s.fleet;
    const ac = f?.aircraft.find((x) => x.id === a.uav);
    if (!ac) return fail('NOT_FOUND', 'Drone not found.');
    const note = (a.note ?? '').trim();
    let text;
    if (a.kind === 'service') {
      ac.lastServiceH = ac.flightHours; ac.lastServiceAt = now; ac.issues = ac.issues.filter((i) => i.severity === 'critical');
      if (ac.firmware !== f.latestFirmware) ac.firmware = f.latestFirmware;
      text = `Scheduled service done${note ? `: ${note}` : ''}. Firmware ${ac.firmware}.`;
    } else if (a.kind === 'fix') {
      const issue = ac.issues.find((i) => i.id === a.issueId);
      if (!issue) return fail('NOT_FOUND', 'Issue not found.');
      if (note.length < 4) return fail('VALIDATION', 'Say what was done.');
      ac.issues = ac.issues.filter((i) => i.id !== a.issueId);
      text = `Fixed: ${issue.text} Work: ${note}.`;
    } else if (a.kind === 'ground') {
      if (note.length < 4) return fail('VALIDATION', 'Give a reason for grounding.');
      ac.status = 'GROUNDED'; ac.issues.push({ id: `iss-${Date.parse(now)}`, severity: 'critical', text: note, at: now });
      text = `Grounded: ${note}.`;
    } else if (a.kind === 'return') {
      const h = healthOf(f, ac);
      if (h.state === 'grounded') return fail('STATE', `${ac.id} cannot return to service: ${h.reasons[0]}`);
      ac.status = 'READY';
      text = 'Returned to service after checks.';
    } else if (a.kind === 'retire_battery') {
      const b = f.batteries.find((x) => x.id === a.batteryId);
      if (!b || !ac.batteries.includes(b.id)) return fail('NOT_FOUND', 'Battery pack not on this drone.');
      ac.batteries = ac.batteries.filter((x) => x !== b.id);
      const nb = { id: `BAT-${ac.id.slice(-2)}${ac.batteries.length + 3}`, health: 100, cycles: 0 };
      f.batteries.push(nb); ac.batteries.push(nb.id);
      text = `Battery ${b.id} retired at ${b.health}% health after ${b.cycles} cycles; new pack ${nb.id} fitted.`;
    } else return fail('VALIDATION', 'Unknown maintenance action.');
    f.log.unshift({ at: now, uav: ac.id, text, by: user.id });
    const event = logEvent(s, now, user.id, 'FLEET', ac.id, `${ac.id}: ${text}`);
    return { ok: true, event };
  },

  /** Crew members add dated notes to a task (access, hazards, what was found). */
  /** A crew cannot finish: it raises a blocker for its supervisor, with a category and a note. */
  TASK_BLOCKED(s, a, { now, user }) {
    const g = guard(user, 'PROGRESS_TASK', s);
    if (g) return g;
    const task = byId(s.tasks, a.taskId);
    if (!task) return fail('NOT_FOUND', 'Task not found.');
    if (user.crewId !== task.crewId) return fail('FORBIDDEN', 'This task belongs to another crew.');
    if (task.status === 'completed') return fail('STATE', 'This task is already complete.');
    if (!BLOCKER_KINDS[a.kind]) return fail('VALIDATION', 'Choose what is stopping the work.');
    const bad = requireText(a.note, 5, 'What is happening');
    if (bad) return bad;
    task.blocker = { kind: a.kind, note: a.note.trim().slice(0, 400), at: now, by: user.id };
    const kase = byId(s.cases, task.caseId);
    const event = logEvent(s, now, user.id, 'TASK_BLOCKED', kase.id, `${kase.ref}: ${user.name} reports "${BLOCKER_KINDS[a.kind]}": ${task.blocker.note}`);
    return { ok: true, event };
  },
  /** The supervisor answers a blocker: what was decided. The crew sees the answer in the field app. */
  TASK_UNBLOCK(s, a, { now, user }) {
    const g = guard(user, 'ASSIGN_CREW', s);
    if (g) return g;
    const task = byId(s.tasks, a.taskId);
    if (!task?.blocker) return fail('NOT_FOUND', 'No open blocker on this task.');
    const bad = requireText(a.note, 3, 'Decision');
    if (bad) return bad;
    task.blocker = { ...task.blocker, answer: a.note.trim().slice(0, 400), answeredAt: now, answeredBy: user.id, open: false };
    task.blockers = [...(task.blockers ?? []), task.blocker];
    const kase = byId(s.cases, task.caseId);
    const event = logEvent(s, now, user.id, 'TASK_UNBLOCKED', kase.id, `${kase.ref}: ${user.name} answered the crew: ${task.blocker.answer}`);
    task.blocker = null;
    task.lastAnswer = task.blockers.at(-1);
    return { ok: true, event };
  },
  ADD_FIELD_NOTE(s, a, { now, user }) {
    const g = guard(user, 'ADD_FIELD_EVIDENCE', s);
    if (g) return g;
    const task = byId(s.tasks, a.taskId);
    if (!task) return fail('NOT_FOUND', 'Task not found.');
    if (user.crewId !== task.crewId) return fail('FORBIDDEN', 'This task belongs to another crew.');
    const bad = requireText(a.text, 3, 'Note');
    if (bad) return bad;
    const text = a.text.trim().slice(0, 600);
    task.notes = [...(task.notes ?? []), { at: now, by: user.id, text }];
    task.fieldNotes = text;
    const kase = byId(s.cases, task.caseId);
    const event = logEvent(s, now, user.id, 'FIELD_NOTE', kase.id, `${kase.ref}: field note from ${user.name}: ${text.length > 90 ? `${text.slice(0, 90)}…` : text}`);
    return { ok: true, event };
  },

  /** Sampling team records the water samples taken at a candidate sheen. */
  RECORD_SAMPLES(s, a, { now, user }) {
    const g = guard(user, 'ADD_FIELD_EVIDENCE', s);
    if (g) return g;
    const task = byId(s.tasks, a.taskId);
    if (!task) return fail('NOT_FOUND', 'Task not found.');
    if (task.kind !== 'sampling') return fail('STATE', 'This task is a clean-up, not a sampling task.');
    if (user.crewId !== task.crewId) return fail('FORBIDDEN', 'This task belongs to another crew.');
    if (!['arrived', 'in_progress'].includes(task.status)) return fail('STATE', 'Samples can be recorded once the team has arrived.');
    const bottles = Number(a.bottles);
    if (!Number.isInteger(bottles) || bottles < 1 || bottles > 50) return fail('VALIDATION', 'Bottles must be a whole number from 1 to 50.');
    const ids = String(a.sampleIds ?? '').split(/[,\s]+/).map((x) => x.trim()).filter(Boolean);
    if (!ids.length) return fail('VALIDATION', 'Enter the sample label numbers.');
    const kase = byId(s.cases, task.caseId);
    task.samples = { ids, bottles, lab: (a.lab ?? '').trim() || 'Accredited lab (to be confirmed)', notes: (a.notes ?? '').trim(), takenAt: now, takenBy: user.id, mode: 'measured' };
    const event = logEvent(s, now, user.id, 'SAMPLES_TAKEN', kase.id, `${kase.ref}: ${bottles} water sample bottle${bottles === 1 ? '' : 's'} taken (${ids.join(', ')}), sent to the lab.`);
    return { ok: true, event };
  },

  VERIFY_CLOSE(s, a, { now, user }) {
    const g = guard(user, 'VERIFY_CLOSE', s);
    if (g) return g;
    const kase = byId(s.cases, a.caseId);
    if (!kase) return fail('NOT_FOUND', 'Case not found.');
    if (kase.status !== 'AWAITING_VERIFICATION') return fail('STATE', `${kase.ref} is not awaiting verification.`);
    const sampling = kase.kind === 'sampling';
    if (!(sampling ? LAB_OUTCOMES : ['cleared', 'partially_cleared', 'not_cleared']).includes(a.outcome)) return fail('VALIDATION', sampling ? 'Choose the lab result.' : 'Choose an outcome.');
    const task = taskOfCase(s, kase.id);
    const hasAfter = sampling ? Boolean(task?.samples) : task && task.afterAssetIds.length > 0;
    const exception = (a.exceptionReason ?? '').trim();
    if (!hasAfter && exception.length < 5) {
      return fail('EVIDENCE', 'A case cannot close without after evidence or a written exception.', { suggestion: 'Return it to the field, or record an exception reason.' });
    }
    if (a.outcome === 'not_cleared' && (a.note ?? '').trim().length < 5) return fail('VALIDATION', 'Explain why the site was not cleared.');
    if (a.outcome === 'lab_confirmed_oil' && (a.note ?? '').trim().length < 5) return fail('VALIDATION', 'Record the lab reference and the response you are starting.');
    kase.verification = {
      by: user.id, at: now, outcome: a.outcome, note: (a.note ?? '').trim(),
      evidenceAssetIds: [...(task ? task.afterAssetIds : []), ...(kase.recheckAssetIds ?? [])], exceptionReason: hasAfter ? null : exception,
    };
    kase.outcome = a.outcome;
    kase.status = 'CLOSED';
    kase.closedAt = now;
    s.history.push({ id: `hist_${kase.id}`, zoneId: kase.zoneId, closedAt: now, caseId: kase.id });
    const event = logEvent(s, now, user.id, 'CASE_CLOSED', kase.id,
      `Verified and closed ${kase.ref}: ${a.outcome.replace('_', ' ')}${hasAfter ? '' : ` (exception: ${exception})`}.`);
    return { ok: true, event };
  },

  RETURN_TO_FIELD(s, a, { now, user }) {
    const g = guard(user, 'RETURN_TO_FIELD', s);
    if (g) return g;
    const kase = byId(s.cases, a.caseId);
    if (!kase) return fail('NOT_FOUND', 'Case not found.');
    if (!canTransitionCase(kase.status, 'IN_PROGRESS') || kase.status !== 'AWAITING_VERIFICATION') return fail('STATE', `${kase.ref} is not awaiting verification.`);
    const bad = requireText(a.reason, 5, 'Reason');
    if (bad) return bad;
    const task = taskOfCase(s, kase.id);
    task.status = 'in_progress';
    task.returnedReason = a.reason.trim();
    task.returnedAt = now;
    kase.status = 'IN_PROGRESS';
    const event = logEvent(s, now, user.id, 'RETURNED_TO_FIELD', kase.id, `${kase.ref} returned to the field: ${a.reason.trim()}.`);
    return { ok: true, event };
  },

  HOLD_CASE(s, a, { now, user }) {
    const g = guard(user, 'HOLD_CASE', s);
    if (g) return g;
    const kase = byId(s.cases, a.caseId);
    if (!kase) return fail('NOT_FOUND', 'Case not found.');
    if (a.resume) {
      if (kase.status !== 'ON_HOLD') return fail('STATE', `${kase.ref} is not on hold.`);
      kase.status = kase.holdFrom === 'PRIORITISED' ? 'PRIORITISED' : 'CONFIRMED';
      const event = logEvent(s, now, user.id, 'CASE_RESUMED', kase.id, `${kase.ref} resumed.`);
      return { ok: true, event };
    }
    if (!['CONFIRMED', 'PRIORITISED'].includes(kase.status)) return fail('STATE', 'Only cases not yet assigned can be put on hold.');
    const bad = requireText(a.reason, 5, 'Reason');
    if (bad) return bad;
    kase.holdFrom = kase.status;
    kase.holdReason = a.reason.trim();
    kase.status = 'ON_HOLD';
    const event = logEvent(s, now, user.id, 'CASE_ON_HOLD', kase.id, `${kase.ref} put on hold: ${kase.holdReason}.`);
    return { ok: true, event };
  },
};

export function validateUpload(u) {
  if (!u || typeof u.dataUrl !== 'string') return fail('VALIDATION', 'No image data.');
  if (!ALLOWED_UPLOAD_MIME.includes(u.mime)) return fail('VALIDATION', 'Only JPEG, PNG or WebP images are accepted.');
  const header = u.dataUrl.slice(0, 32);
  if (!header.startsWith(`data:${u.mime};base64,`)) return fail('VALIDATION', 'Image data does not match its declared type.');
  if (!Number.isFinite(u.bytes) || u.bytes <= 0 || u.bytes > MAX_UPLOAD_BYTES) return fail('VALIDATION', 'Image is too large after compression (limit 900 KB).');
  // The declared size is the client's word; the data itself must fit too.
  if (u.dataUrl.length > Math.ceil(MAX_UPLOAD_BYTES * 4 / 3) + 64) return fail('VALIDATION', 'Image is too large after compression (limit 900 KB).');
  // First bytes must match the declared type (PNG, JPEG or WebP signature).
  const body = u.dataUrl.slice(u.dataUrl.indexOf(',') + 1, u.dataUrl.indexOf(',') + 12);
  const sig = { 'image/png': 'iVBORw0KGgo', 'image/jpeg': '/9j/', 'image/webp': 'UklGR' }[u.mime];
  if (!body.startsWith(sig)) return fail('VALIDATION', 'Image data does not match its declared type.');
  return null;
}
