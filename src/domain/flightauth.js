// Flight governance for one mission: the request a pilot would send to an authorised UTM service,
// the checks we run before and during a (simulated) flight, and the Go / No-Go line.
//
// Everything here is a simulation aid. Our checks never make a real flight legal: only a permission
// issued by the competent authority through an authorised service does. A real aircraft stays
// unavailable without verified authorisation, an approved integration and current clearance.
//
// Times are kept in UTC (ISO strings) and shown in Gulf Standard Time (UTC+4).
// Positions are metres east and north of the mission's home point.

export const GST_OFFSET_MIN = 240;
/** HH:MM in Gulf Standard Time for a UTC ISO time. */
export function gst(iso) {
  const d = new Date(Date.parse(iso) + GST_OFFSET_MIN * 60000);
  return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')} GST`;
}

/** The scenario's simulated permission for one aircraft: what an authority might have granted.
 * Limits are scenario values, not general UAE rules: real limits depend on the operating category,
 * the airspace and the permission actually issued. */
export function scenarioPermission(uav, home) {
  return {
    simulated: true,
    ref: `SIM-PERMIT-${uav}`,
    operatorRef: 'SIM-OPERATOR-0001',
    registration: `SIM-REG-${uav}`,
    remoteId: `SIM-RID-${uav}`,
    pilot: 'Scenario pilot (licence on file, simulated)',
    classification: 'VLOS',
    area: { type: 'circle', center: [0, 0], radiusM: 600, home },
    ceilingM: 90,
    datum: 'AGL',
    maxWindowMin: 120,
    camera: 'Survey imagery of the shoreline, no people in focus (simulated clearance)',
    protectedArea: null,
  };
}

/** A new mission request, starting now, inside the scenario limits. */
export function draftMission({ uav, pilot, purpose = 'Clean Coast patrol', zoneId, home, now, durationMin = 40, maxAltM = 60, route = [] }) {
  return {
    id: null,
    purpose,
    uav,
    pilot,
    zoneId,
    home,
    area: { type: 'circle', center: [0, 0], radiusM: 600 },
    minAltM: 0,
    maxAltM,
    datum: 'AGL',
    classification: 'VLOS',
    startUtc: new Date(now).toISOString(),
    endUtc: new Date(Date.parse(now) + durationMin * 60000).toISOString(),
    durationMin,
    batteryMin: 25,
    camera: 'RGB survey, shoreline',
    route,
  };
}

/** A stable fingerprint of the fields an authorisation covers: editing any of them needs revalidation. */
export function fingerprint(m) {
  return JSON.stringify([m.uav, m.area, m.minAltM, m.maxAltM, m.datum, m.classification, m.startUtc, m.endUtc, m.route]);
}

const dist = ([e, n], [ce, cn] = [0, 0]) => Math.hypot(e - ce, n - cn);
function inside(area, p) {
  if (area.type === 'circle') return dist(p, area.center) <= area.radiusM;
  // polygon: ray casting
  let ok = false;
  const pts = area.points;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) ok = !ok;
  }
  return ok;
}

/**
 * Pre-flight checks of a mission against a permission and the other missions.
 * Returns issues: [{ code, msg }]; an empty list means nothing blocks the request.
 */
export function validateMission(m, perm, { now, others = [], airspace = null, maxAgeMin = 15 } = {}) {
  const out = [];
  const add = (code, msg) => out.push({ code, msg });
  if (!perm) { add('NO_PERMISSION', 'No permission on record for this aircraft.'); return out; }
  if (m.datum !== perm.datum) add('DATUM', `Altitudes must be given in ${perm.datum}.`);
  if (!(m.maxAltM > m.minAltM)) add('ALTITUDE', 'Maximum altitude must be above the minimum.');
  if (m.maxAltM > perm.ceilingM) add('ALTITUDE', `Planned ${m.maxAltM} m ${m.datum} is above the authorised ceiling of ${perm.ceilingM} m ${perm.datum}.`);
  const s = Date.parse(m.startUtc), e = Date.parse(m.endUtc), t = Date.parse(now);
  if (!(e > s)) add('TIME', 'The window must end after it starts.');
  else {
    if (e <= t) add('TIME', `The window ended at ${gst(m.endUtc)}.`);
    if (s < t - 5 * 60000) add('TIME', `The window starts in the past (${gst(m.startUtc)}).`);
    if ((e - s) / 60000 > perm.maxWindowMin) add('TIME', `The window is ${Math.round((e - s) / 60000)} min; the permission allows at most ${perm.maxWindowMin} min.`);
    if (m.durationMin > (e - s) / 60000) add('TIME', 'The planned flight is longer than the window.');
  }
  const far = (m.route ?? []).find((p) => !inside(perm.area, p));
  if (far) add('BOUNDARY', `The route leaves the authorised area (${Math.round(dist(far))} m from home; limit ${perm.area.radiusM} m).`);
  if (m.classification !== perm.classification) add('CLASSIFICATION', `This permission covers ${perm.classification} only.`);
  for (const o of others) {
    if (o.uav !== m.uav || o.id === m.id || !['PENDING', 'APPROVED', 'AMENDED'].includes(o.status)) continue;
    if (Date.parse(o.startUtc) < e && Date.parse(o.endUtc) > s) add('CONFLICT', `${m.uav} is already booked ${gst(o.startUtc)} to ${gst(o.endUtc)} (${o.ref}).`);
  }
  if (perm.protectedArea && !perm.protectedArea.permitRef) add('ENV_PERMIT', `Over ${perm.protectedArea.name}: an environmental permit is needed first.`);
  if (airspace) {
    if (!airspace.ok) add('AIRSPACE', airspace.reason || 'Airspace information is unavailable, so the request stays closed.');
    else if ((t - Date.parse(airspace.fetchedAt)) / 60000 > maxAgeMin) add('STALE', `Airspace information is ${Math.round((t - Date.parse(airspace.fetchedAt)) / 60000)} min old; refresh it.`);
    for (const r of airspace.restrictions ?? []) if (r.active && (m.route ?? []).some((p) => dist(p, r.center) <= r.radiusM)) add('RESTRICTION', `The route crosses ${r.name}.`);
  }
  return out;
}

/** Can the aircraft launch now? Needs an approved (simulated) clearance for exactly this plan. */
export function launchCheck(m, clearance, { now }) {
  if (!clearance) return { go: false, why: 'No clearance. Request one first.' };
  if (clearance.status === 'SUSPENDED') return { go: false, why: 'Clearance suspended by the provider. Hold on the ground.' };
  if (clearance.status === 'REVOKED') return { go: false, why: 'Clearance revoked.' };
  if (clearance.status === 'TERMINATED') return { go: false, why: 'Flight terminated by the provider. A new request is needed.' };
  if (clearance.status === 'COMPLETED') return { go: false, why: 'Mission complete. Request a new clearance for another flight.' };
  if (clearance.status === 'SUPERSEDED') return { go: false, why: 'Replaced by a newer request.' };
  if (clearance.status === 'REJECTED') return { go: false, why: 'Request rejected. Fix the plan and request again.' };
  if (clearance.status === 'PENDING') return { go: false, why: 'Waiting for a decision.' };
  if (clearance.fingerprint !== fingerprint(m)) return { go: false, why: 'The plan changed after clearance. Request again.' };
  const t = Date.parse(now);
  if (t < Date.parse(m.startUtc) - 5 * 60000) return { go: false, why: `The window opens at ${gst(m.startUtc)}.` };
  if (t >= Date.parse(m.endUtc)) return { go: false, why: 'The window has ended (clearance expired).' };
  return { go: true, why: 'Simulated clearance valid for this plan.' };
}

/** Checks during flight. pos: { e, n, alt }. Returns envelope breaches (warnings for the pilot). */
export function envelopeCheck(m, perm, pos, { now }) {
  const out = [];
  if (pos.alt > Math.min(m.maxAltM, perm.ceilingM) + 2) out.push({ code: 'ALTITUDE', msg: `Above the planned ceiling: ${Math.round(pos.alt)} m ${m.datum}, limit ${Math.min(m.maxAltM, perm.ceilingM)} m.` });
  if (!inside(perm.area, [pos.e, pos.n])) out.push({ code: 'BOUNDARY', msg: `Outside the authorised area: ${Math.round(dist([pos.e, pos.n]))} m from home, limit ${perm.area.radiusM} m.` });
  if (Date.parse(now) > Date.parse(m.endUtc)) out.push({ code: 'TIME', msg: `Past the end of the window (${gst(m.endUtc)}).` });
  return out;
}
