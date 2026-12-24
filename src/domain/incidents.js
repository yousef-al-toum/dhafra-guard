// Incident fusion: many observations, one environmental incident.
//
// Observations come from satellites, drones, phones and sensors at very different resolutions.
// This module groups the ones that describe the same thing, so a second report strengthens the
// incident instead of starting another mission. Pure functions over the shared state.
//
// Rules (all stated, all tested):
// - Each source has a modality and a location uncertainty. Two point observations join when they are
//   closer than their combined uncertainty (at least 50 m), of a compatible kind, and within the time window.
// - A satellite candidate is a polygon. A point joins it only if the point falls inside that polygon
//   (grown by the point's own uncertainty). Being "nearby" a coarse 10 m-pixel area is not enough.
// - The same photo uploaded twice (same SHA-256, or near-identical average hash) is one piece of evidence.
// - Observations already in one case belong to one incident.
// - A new incident near a closed case of the same kind (180 days) is flagged as a recurrence.
// Scores are provisional indicators on stated rules, not calibrated probabilities: we do not yet have
// enough labelled real outcomes to calibrate them.

import { byId, caseOfObservation, detectionsOf } from './store.js';
import { distanceM } from './geo.js';

const DAY = 864e5;

/** What each source is, physically. gsdM is the pixel size where it applies. */
export const MODALITIES = {
  satellite_multispectral: { label: 'Satellite, multispectral', gsdM: 10, quality: 0.45, method: 'Spectral change since the previous clear passes, every 2 to 5 days (Sentinel-2 pipeline)' },
  drone_rgb: { label: 'Drone, RGB', gsdM: 0.05, quality: 0.8, method: 'Object detector on drone frames, reviewed by a person' },
  drone_thermal: { label: 'Drone, thermal', gsdM: 0.2, quality: 0.7, method: 'Thermal hotspot detector, reviewed by a person' },
  phone_photo: { label: 'Phone photo', gsdM: null, quality: 0.65, method: 'Report with photo; region proposals on the phone' },
  phone_report: { label: 'Report, no photo', gsdM: null, quality: 0.4, method: 'Written report; a person checks it' },
  sensor: { label: 'Fixed sensor or camera', gsdM: null, quality: 0.6, method: 'Threshold on a sensor reading' },
};

export function modalityOf(s, o) {
  const a = byId(s.assets, o.evidenceAssetId);
  if (o.sourceId === 'src_sentinel2' || a?.kind === 'satellite_image') return 'satellite_multispectral';
  if (o.observationType === 'thermal_anomaly' || a?.kind === 'thermal') return 'drone_thermal';
  if (o.sourceId === 'src_aerial_ai' || a?.capture === 'drone') return 'drone_rgb';
  if (/sensor|camera_fixed/.test(o.sourceId ?? '')) return 'sensor';
  return a && (a.kind === 'upload' || a.dataUrl || a.src) ? 'phone_photo' : 'phone_report';
}

/** Broad kind of problem. Satellite candidates map from their spectral kind. */
export function familyOf(s, o) {
  if (o.observationType === 'satellite_anomaly') {
    const k = byId(s.assets, o.evidenceAssetId)?.satellite?.props?.kind;
    return k === 'surface_disturbance' ? 'disturbance' : k === 'water_change' ? 'water' : k ? 'vegetation' : 'disturbance';
  }
  if (o.observationType === 'surface_sheen') return 'oil';
  if (o.observationType === 'wildlife_concern') return 'wildlife';
  if (o.observationType === 'thermal_anomaly') return 'thermal';
  return o.category === 'hazard' ? 'hazard' : 'litter';
}
// Which kinds can describe the same thing on the ground.
const COMPATIBLE = {
  litter: ['litter', 'hazard', 'disturbance'], hazard: ['hazard', 'litter', 'disturbance'], disturbance: ['disturbance', 'litter', 'hazard'],
  oil: ['oil', 'water'], water: ['water', 'oil'], wildlife: ['wildlife', 'thermal'], thermal: ['thermal', 'wildlife'], vegetation: ['vegetation'],
};
export const compatible = (a, b) => (COMPATIBLE[a] ?? [a]).includes(b);

const timeOf = (o) => Date.parse(o.eventTime ?? o.ingestedAt ?? 0) || 0;
const windowDays = (ma, mb) => (ma.startsWith('satellite') || mb.startsWith('satellite') ? 45 : 7);

/** Ray-casting point-in-polygon on lon/lat (fine at these distances). */
function inside([x, y], ring) {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
const ringOf = (s, o) => byId(s.assets, o.evidenceAssetId)?.satellite?.polygon ?? null;
function distToRing(p, ring) {
  if (inside(p, ring)) return 0;
  return Math.min(...ring.map((q) => distanceM(p, q)));
}

/** Evidence identity: the same picture twice is one piece of evidence. */
export function evidenceKey(s, o) {
  const a = byId(s.assets, o.evidenceAssetId);
  if (!a) return `obs:${o.id}`;
  if (a.photo?.sha256) return `sha:${a.photo.sha256}`;
  if (a.sha256) return `sha:${a.sha256}`;
  if (a.photo?.ahash || a.ahash) return `ah:${a.photo?.ahash ?? a.ahash}`;
  return `asset:${a.id}`;
}
const hamming = (a, b) => { let d = 0; for (let i = 0; i < Math.min(a.length, b.length); i++) d += ((parseInt(a[i], 16) ^ parseInt(b[i], 16)).toString(2).match(/1/g) ?? []).length; return d; };
const sameImage = (s, a, b) => {
  const ka = evidenceKey(s, a), kb = evidenceKey(s, b);
  if (ka === kb && !ka.startsWith('obs:') && !ka.startsWith('asset:')) return true;
  const ha = byId(s.assets, a.evidenceAssetId)?.photo?.ahash, hb = byId(s.assets, b.evidenceAssetId)?.photo?.ahash;
  return Boolean(ha && hb && hamming(ha, hb) <= 4);
};

/** Should these two observations be one incident? Returns { join, why }. */
export function relate(s, a, b) {
  const ma = modalityOf(s, a), mb = modalityOf(s, b);
  const fa = familyOf(s, a), fb = familyOf(s, b);
  if (sameImage(s, a, b)) return { join: true, why: 'Same photo uploaded twice: counted once.' };
  if (!compatible(fa, fb)) return { join: false, why: `Different kinds (${fa}, ${fb}).` };
  const dt = Math.abs(timeOf(a) - timeOf(b)) / DAY;
  if (dt > windowDays(ma, mb)) return { join: false, why: `${Math.round(dt)} days apart.` };
  const ra = ringOf(s, a), rb = ringOf(s, b);
  if (ra || rb) {
    // Satellite area: the other observation must fall inside it (or overlap, for two satellite areas).
    const [ring, other] = ra ? [ra, b] : [rb, a];
    const tol = Math.min(other.location?.uncertaintyM ?? 50, 60);
    const d = distToRing(other.location.coordinates, ring);
    return d <= tol ? { join: true, why: `Inside the satellite area${d ? ` (within ${Math.round(d)} m)` : ''}.` } : { join: false, why: `Outside the satellite area by ${Math.round(d)} m.` };
  }
  const ua = a.location?.uncertaintyM ?? 50, ub = b.location?.uncertaintyM ?? 50;
  // A zone-level location (hundreds of metres) cannot pin two reports together on its own.
  if (Math.max(ua, ub) >= 300) return { join: false, why: 'Location too coarse to match on its own.' };
  const d = distanceM(a.location.coordinates, b.location.coordinates);
  const lim = Math.max(50, Math.hypot(ua, ub));
  return d <= lim ? { join: true, why: `${Math.round(d)} m apart, within the combined location uncertainty (${Math.round(lim)} m).` } : { join: false, why: `${Math.round(d)} m apart, more than ${Math.round(lim)} m.` };
}

/**
 * Group live observations into incidents. Returns [{ id, observationIds, caseId, centre, family, zoneId,
 * modalities, evidence: { independent, repeats }, links: [{a,b,why}], recurrenceOf, scores, verify }].
 */
export function fuse(s, { now = new Date().toISOString() } = {}) {
  const live = s.observations.filter((o) => o.status !== 'REJECTED' && o.location?.coordinates);
  const parent = new Map(live.map((o) => [o.id, o.id]));
  const find = (x) => { while (parent.get(x) !== x) { parent.set(x, parent.get(parent.get(x))); x = parent.get(x); } return x; };
  const union = (a, b) => { const ra = find(a), rb = find(b); if (ra !== rb) parent.set(rb, ra); };
  const links = [];
  // Same case: already one incident by a person's decision.
  for (const k of s.cases) for (let i = 1; i < (k.observationIds ?? []).length; i++) if (parent.has(k.observationIds[0]) && parent.has(k.observationIds[i])) union(k.observationIds[0], k.observationIds[i]);
  for (let i = 0; i < live.length; i++) for (let j = i + 1; j < live.length; j++) {
    const a = live[i], b = live[j];
    // Two different open cases stay separate: a person split them on purpose.
    const ka = caseOfObservation(s, a.id), kb = caseOfObservation(s, b.id);
    if (ka && kb && ka.id !== kb.id) continue;
    const r = relate(s, a, b);
    if (r.join) { union(a.id, b.id); links.push({ a: a.id, b: b.id, why: r.why }); }
  }
  const groups = new Map();
  for (const o of live) { const r = find(o.id); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(o); }
  return [...groups.values()].map((obs, n) => incidentOf(s, obs, links, now, n)).sort((x, y) => y.scores.urgency - x.scores.urgency);
}

function incidentOf(s, obs, links, now, n) {
  const ids = new Set(obs.map((o) => o.id));
  const kase = obs.map((o) => caseOfObservation(s, o.id)).find(Boolean) ?? null;
  // Centre: the most precise observation (smallest uncertainty) is the best estimate.
  const best = [...obs].sort((a, b) => (a.location.uncertaintyM ?? 50) - (b.location.uncertaintyM ?? 50))[0];
  const families = [...new Set(obs.map((o) => familyOf(s, o)))];
  const family = ['hazard', 'oil', 'wildlife', 'litter', 'disturbance', 'water', 'thermal', 'vegetation'].find((f) => families.includes(f));
  const modalities = [...new Set(obs.map((o) => modalityOf(s, o)))];
  const keys = obs.map((o) => evidenceKey(s, o));
  const independent = new Set(keys).size;
  const zone = byId(s.zones, best.zoneId);
  const recurrenceOf = s.cases.find((k) => k.status === 'CLOSED' && !obs.some((o) => k.observationIds.includes(o.id)) && Date.parse(now) - Date.parse(k.closedAt ?? 0) <= 180 * DAY
    && k.observationIds.some((oid) => { const o = byId(s.observations, oid); return o && compatible(familyOf(s, o), family) && distanceM(o.location.coordinates, best.location.coordinates) <= Math.max(100, best.location.uncertaintyM ?? 50); })) ?? null;
  const inc = {
    id: kase ? `INC-${kase.ref}` : `INC-${best.id}`,
    observationIds: obs.map((o) => o.id), caseId: kase?.id ?? null, caseStatus: kase?.status ?? null,
    centre: best.location.coordinates, uncertaintyM: best.location.uncertaintyM ?? 50, zoneId: best.zoneId, zoneName: zone?.name ?? best.zoneId,
    family, modalities, title: best.title,
    evidence: { observations: obs.length, independent, repeats: obs.length - independent },
    links: links.filter((l) => ids.has(l.a) && ids.has(l.b)),
    recurrenceOf: recurrenceOf ? { caseId: recurrenceOf.id, ref: recurrenceOf.ref, closedAt: recurrenceOf.closedAt } : null,
  };
  inc.scores = assess(s, inc, obs);
  inc.verify = verification(inc);
  return inc;
}

const clamp = (x) => Math.max(0, Math.min(1, x));
const SEVERITY_BASE = { hazard: 0.8, oil: 0.85, wildlife: 0.75, litter: 0.45, disturbance: 0.5, water: 0.4, thermal: 0.6, vegetation: 0.45 };

/**
 * Seven separate scores, 0 to 1. Confidence is not severity: an uncertain oil sighting can be severe.
 * Provisional: stated rules, not calibrated on labelled outcomes.
 */
export function assess(s, inc, obs) {
  const zone = byId(s.zones, inc.zoneId);
  const dets = obs.flatMap((o) => detectionsOf(s, o.id));
  const sat = obs.map((o) => byId(s.assets, o.evidenceAssetId)?.satellite?.props).find(Boolean);
  const confirmed = dets.some((d) => d.reviewStatus === 'accepted' || d.reviewStatus === 'relabelled') || ['IN_CASE', 'REVIEWED'].includes(obs[0]?.status) || !!inc.caseId;
  const items = dets.filter((d) => d.reviewStatus !== 'rejected').length;
  const extent = clamp(sat ? sat.area_ha / 5 : items / 12);
  const severity = clamp((SEVERITY_BASE[inc.family] ?? 0.5) + 0.25 * extent + (inc.recurrenceOf ? 0.1 : 0));
  const sensitivity = clamp(zone?.habitatSensitivity ?? 0.4);
  const exposure = clamp(zone?.publicExposure ?? 0.3);
  const modelConf = Math.max(0, ...dets.filter((d) => typeof d.score === 'number').map((d) => d.score), sat?.confidence ?? 0);
  const confidence = confirmed ? 0.95 : clamp(modelConf || 0.4);
  const qBest = Math.max(...inc.modalities.map((m) => MODALITIES[m]?.quality ?? 0.4));
  const evidenceQuality = clamp(qBest + 0.1 * (inc.modalities.length - 1) + 0.05 * Math.max(0, inc.evidence.independent - 1));
  const urgency = clamp(0.45 * severity + 0.3 * sensitivity + 0.25 * exposure);
  const needVerification = clamp((severity * 0.5 + sensitivity * 0.5) * (1 - Math.min(confidence, evidenceQuality)) * 2);
  return { severity, sensitivity, extent, urgency, evidenceQuality, confidence, needVerification, confirmedByPerson: confirmed, provisional: true };
}

/** Is more evidence needed before people go, and what kind? */
function verification(inc) {
  const sc = inc.scores;
  if (sc.confirmedByPerson && sc.evidenceQuality >= 0.6) return { needed: false, why: 'A person confirmed it on usable evidence.' };
  if (sc.needVerification >= 0.5) return { needed: true, why: `High stakes (severity ${pct(sc.severity)}, sensitivity ${pct(sc.sensitivity)}) and evidence not yet strong (${pct(Math.min(sc.confidence, sc.evidenceQuality))}).` };
  if (inc.modalities.every((m) => m.startsWith('satellite'))) return { needed: true, why: 'Satellite only: 10 m pixels cannot show what is there.' };
  return { needed: false, why: 'Evidence is enough to act on, at this risk.' };
}
const pct = (x) => `${Math.round(x * 100)}%`;
