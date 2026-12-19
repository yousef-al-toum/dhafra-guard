// Dhafra Intelligence: the operational assistant's rules layer.
//
// What it does: reads a staff request, picks an aircraft by its real sensors and status, drafts a
// mission with the source and status of every field, runs the same deterministic checks as the
// planner, and proposes next steps. What it never does: grant or claim an authorization, submit to a
// government system, activate a flight, or invent a value it does not have (a missing value stays
// missing and is shown as missing).
//
// Engine: fixed patterns on this device. No language model is connected. If one is added later it may
// only fill `interpret()`'s structured output; the checks below stay deterministic and decide safety.

import { responsibleAuthority } from './routing.js';
import { AIRCRAFT_TYPES } from './aircraft.js';
import { healthOf } from './fleet.js';
import { byId, crewSuggestions, detectionsOf, caseOfObservation } from './store.js';
import { dueStatus } from './attention.js';
import { distanceM } from './geo.js';
import { REGISTRY, LAUNCH, TEMPLATES, WEATHER, LIMITS, newPlan, loopPath, screen, blocking, risks, endOf, gstTime, gstDate, effectiveStatus } from './missionauth.js';

export const ENGINE = Object.freeze({
  id: 'rules', label: 'Rules on this device',
  note: 'No language model is connected. Requests are read with fixed patterns and every safety check is a fixed rule.',
});

/** Field provenance states shown on every drafted value. */
export const STATUS = Object.freeze({
  request: { label: 'From you', tone: 'ok' },
  record: { label: 'From app records', tone: 'ok' },
  simulated: { label: 'Simulated', tone: 'info' },
  confirm: { label: 'Needs confirmation', tone: 'warn' },
  missing: { label: 'Missing', tone: 'bad' },
});

/** The three behaviours. */
export const MODES = Object.freeze({
  monitor: { label: 'Monitor', note: 'Watches the records and prepares notes. Changes nothing.' },
  recommend: { label: 'Recommend', note: 'Proposes a next step when something meaningful happens.' },
  assist: { label: 'Assist', note: 'Drafts and prepares internal records. A person confirms anything that changes a record.' },
});

/**
 * Typed actions the assistant may prepare, and what each needs.
 * kind: 'draft' (no record changes), 'record' (changes an internal record, a person confirms),
 * 'external' (outside Dhafra Guard: never executed by the assistant).
 */
export const ACTIONS = Object.freeze({
  'mission.draft': { kind: 'draft', label: 'Draft a mission', cap: 'PLAN_MISSION' },
  'mission.save': { kind: 'record', label: 'Save the draft as a mission record', cap: 'PLAN_MISSION' },
  'mission.screen': { kind: 'record', label: 'Run preflight checks', cap: 'PLAN_MISSION' },
  'mission.fix': { kind: 'record', label: 'Apply a readiness correction', cap: 'PLAN_MISSION', undo: true },
  'auth.submit.sim': { kind: 'record', label: 'Send to the simulated provider', cap: 'PLAN_MISSION' },
  'incident.case': { kind: 'record', label: 'Open a case from reviewed regions', cap: 'CREATE_CASE' },
  'incident.duplicate': { kind: 'record', label: 'Link a duplicate report', cap: 'LINK_DUPLICATE' },
  'response.assign': { kind: 'record', label: 'Send a crew', cap: 'ASSIGN_CREW' },
  'report.closure': { kind: 'draft', label: 'Draft a closure report', cap: null },
  'report.escalation': { kind: 'draft', label: 'Draft an escalation note', cap: null },
  'gov.submit': { kind: 'external', label: 'Submit to a government authority' },
  'auth.grant': { kind: 'external', label: 'Grant an aviation authorization' },
  'flight.activate': { kind: 'external', label: 'Activate a real flight' },
});

/** Policy: may the assistant run this, and how? Returns { allowed, confirm, reason }. */
export function policy(actionId) {
  const a = ACTIONS[actionId];
  if (!a) return { allowed: false, confirm: false, reason: 'Unknown action.' };
  if (a.kind === 'external') return { allowed: false, confirm: false, reason: `${a.label} is for authorised people and authorities. Dhafra Intelligence cannot do it.` };
  if (a.kind === 'record') return { allowed: true, confirm: true, reason: 'Changes a record, so a person confirms first.' };
  return { allowed: true, confirm: false, reason: 'Drafting only. Nothing is saved until a person chooses to.' };
}

// ---------------------------------------------------------------- reading a request

const PLACES = [
  { re: /public beach|mirfa beach/i, kind: 'zone', id: 'zn_mirfa_public_beach' },
  { re: /corniche/i, kind: 'zone', id: 'zn_mirfa_corniche_west' },
  { re: /nearshore|near-shore|offshore/i, kind: 'zone', id: 'zn_mirfa_nearshore' },
  { re: /east flats|tidal flats|mangrove/i, kind: 'zone', id: 'zn_mirfa_east_flats' },
  { re: /\bpier\b|jetty|harbou?r/i, kind: 'zone', id: 'zn_mirfa_pier' },
  { re: /sabkha/i, kind: 'zone', id: 'zn_mirfa_sabkha' },
  { re: /marawah/i, kind: 'protected_area', id: 'pa_marawah' },
  { re: /qasr al sarab|sarab/i, kind: 'protected_area', id: 'pa_qasr_al_sarab' },
  { re: /houbara/i, kind: 'protected_area', id: 'pa_al_houbara' },
  { re: /\b(al )?mirfa\b/i, kind: 'zone', id: 'zn_mirfa_public_beach', broad: true },
];
const TIMES = [
  { re: /\b(dawn|sunrise|first light)\b/i, hm: '06:55', word: 'dawn' },
  { re: /\bmorning\b/i, hm: '07:30', word: 'morning' },
  { re: /\b(noon|midday)\b/i, hm: '12:00', word: 'midday' },
  { re: /\bafternoon\b/i, hm: '15:00', word: 'afternoon' },
  { re: /\b(evening|dusk|sunset)\b/i, hm: '16:45', word: 'evening' },
  { re: /\bnight\b/i, hm: '20:00', word: 'night' },
];
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

const gstParts = (iso) => { const d = new Date(Date.parse(iso) + 4 * 3600000); return { y: d.getUTCFullYear(), m: d.getUTCMonth(), d: d.getUTCDate(), dow: d.getUTCDay(), hm: d.toISOString().slice(11, 16) }; };
const gstToUtc = (y, m, d, hm) => new Date(Date.UTC(y, m, d, Number(hm.slice(0, 2)) - 4, Number(hm.slice(3, 5)))).toISOString();

/**
 * Read a request into structured fields. Each field: { value, said } where `said` is the words that
 * produced it, or null when the request did not say. Nothing is guessed here; defaults come later and
 * are marked "needs confirmation".
 */
export function interpret(text = '', s = null, now = new Date().toISOString()) {
  const t = String(text).trim();
  const out = { text: t, engine: ENGINE.id };
  const m = (re) => t.match(re);
  let x;
  // Task and sensor.
  if ((x = m(/\b(thermal|heat signature|infra-?red|night count)\b/i))) out.sensor = { value: 'thermal', said: x[0] };
  if ((x = m(/\b(wildlife|turtles?|dugongs?|birds?|seabirds?|flamingos?|oryx|nest(?:ing)?|roost)\b/i))) out.task = { value: 'wildlife', said: x[0] };
  else if ((x = m(/\b(oil|sheen|slick)\b/i))) out.task = { value: 'sheen', said: x[0] };
  else if ((x = m(/\b(re-?check|verify|verification|after (?:the )?clean-?up)\b/i))) out.task = { value: 'recheck', said: x[0] };
  else if ((x = m(/\b(map|mapping|orthomosaic|measure|survey grid)\b/i))) out.task = { value: 'mapping', said: x[0] };
  else if ((x = m(/\b(litter|rubbish|debris|trash|waste|plastics?|clean coast|clean-?up)\b/i))) out.task = { value: 'litter', said: x[0] };
  if (!out.sensor && (x = m(/\b(map|mapping|orthomosaic|measure)\b/i))) out.sensor = { value: 'mapping', said: x[0] };
  // Explicit aircraft.
  if ((x = m(/\bUAV-?0?(\d)\b/i))) out.uav = { value: `UAV-0${x[1]}`, said: x[0] };
  // Place.
  for (const p of PLACES) { if ((x = m(p.re))) { out.place = { value: { kind: p.kind, id: p.id }, said: x[0], broad: !!p.broad }; break; } }
  // Day.
  const base = gstParts(now);
  const dayOffset = (n) => { const d = new Date(Date.UTC(base.y, base.m, base.d + n)); return { y: d.getUTCFullYear(), m: d.getUTCMonth(), d: d.getUTCDate() }; };
  if ((x = m(/\bday after tomorrow\b/i))) out.day = { value: dayOffset(2), said: x[0] };
  else if ((x = m(/\btomorrow\b/i))) out.day = { value: dayOffset(1), said: x[0] };
  else if ((x = m(/\b(today|this (?:morning|afternoon|evening)|tonight|now)\b/i))) out.day = { value: dayOffset(0), said: x[0] };
  else if ((x = m(new RegExp(`\\b(${DAYS.join('|')})\\b`, 'i')))) { const k = DAYS.indexOf(x[1].toLowerCase()); out.day = { value: dayOffset(((k - base.dow + 7) % 7) || 7), said: x[0] }; }
  // Time.
  if ((x = m(/\bat (\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/i))) {
    let h = Number(x[1]); if (x[3]?.toLowerCase() === 'pm' && h < 12) h += 12; if (x[3]?.toLowerCase() === 'am' && h === 12) h = 0;
    if (h < 24) out.time = { value: `${String(h).padStart(2, '0')}:${x[2] ?? '00'}`, said: x[0] };
  }
  if (!out.time) for (const tm of TIMES) if ((x = m(tm.re))) { out.time = { value: tm.hm, said: x[0], word: tm.word }; break; }
  // Altitude and duration.
  if ((x = m(/\b(\d{2,3})\s*(?:m|metres|meters)\b(?!\s*(?:away|from))/i))) out.altM = { value: Number(x[1]), said: x[0] };
  if ((x = m(/\b(\d{1,3})\s*(?:min|mins|minutes)\b/i))) out.durationMin = { value: Number(x[1]), said: x[0] };
  else if ((x = m(/\b(\d(?:\.\d)?)\s*(?:h|hr|hrs|hours?)\b/i))) out.durationMin = { value: Math.round(Number(x[1]) * 60), said: x[0] };
  out.understood = !!(out.task || out.sensor || out.place);
  return out;
}

// ---------------------------------------------------------------- choosing an aircraft

const need = (req) => req.sensor?.value === 'thermal' || req.task?.value === 'wildlife' ? 'thermal' : req.sensor?.value === 'mapping' || req.task?.value === 'mapping' ? 'mapping' : 'rgb';
export const NEED_LABEL = { thermal: 'thermal camera', mapping: 'mapping camera (mechanical shutter, RTK option)', rgb: 'RGB camera for routine patrol' };

/** Does this type have what the job needs? Returns { fit: 'best'|'ok'|'no', why }. */
export function capabilityFit(type, want) {
  const t = AIRCRAFT_TYPES[type];
  if (!t) return { fit: 'no', why: 'Unknown aircraft type.' };
  if (want === 'thermal') return t.thermal ? { fit: 'best', why: `${t.short} has a ${t.thermal} thermal camera.` } : { fit: 'no', why: `${t.short} has no thermal camera.` };
  if (want === 'mapping') return type === 'mavic3e' ? { fit: 'best', why: 'Mavic 3E: mechanical shutter and RTK option for repeatable maps.' } : t.klass === 'Enterprise' ? { fit: 'ok', why: `${t.short} can map, without the 3E's mapping camera.` } : { fit: 'no', why: `${t.short} is a patrol aircraft without RTK; not for measured maps.` };
  // Routine RGB patrol: the low-cost Mini 3 is the intended aircraft; enterprise aircraft also work.
  return type === 'mini3' || type === 'mini4pro' ? { fit: 'best', why: `${t.short}: low-cost RGB patrol aircraft, kept free of specialist work.` } : { fit: 'ok', why: `${t.short} can patrol, but it is the fleet's specialist aircraft.` };
}

/**
 * Rank the fleet for a job. Every reason comes from the fleet records, the registry or the schedule.
 * Returns [{ id, type, model, fit, ok, score, reasons[], blockers[] }], best first.
 */
export function rankAircraft(s, want, { startUtc = null, durationMin = 40, now } = {}) {
  const fleet = s.fleet?.aircraft ?? [];
  const others = (s.authorizations ?? []).filter((r) => ['APPROVED', 'ACTIVE', 'SUBMITTED', 'UNDER_REVIEW'].includes(r.status));
  return fleet.map((a) => {
    const t = AIRCRAFT_TYPES[a.type];
    const h = healthOf(s.fleet, a);
    const reg = REGISTRY.aircraft[a.id];
    const c = capabilityFit(a.type, want);
    const reasons = [c.why];
    const blockers = [];
    if (c.fit === 'no') blockers.push(c.why);
    if (h.state === 'grounded') blockers.push(`Grounded: ${h.reasons[0] ?? 'see the fleet record'}.`);
    else if (a.status === 'MAINTENANCE') blockers.push('In maintenance.');
    if (a.status === 'CHARGING') reasons.push('Charging now.');
    if (h.hoursToService != null) reasons.push(`${Math.max(0, Math.round(h.hoursToService * 10) / 10)} flight hours to its next service.`);
    if (h.batteryMin != null) reasons.push(`Weakest battery pack ${h.batteryMin}% health.`);
    if (!reg?.registration) blockers.push('No aircraft registration on file.');
    if (reg && reg.rid !== 'broadcasting') blockers.push('Remote ID not reporting.');
    if (startUtc) {
      const end = Date.parse(startUtc) + durationMin * 60000;
      const clash = others.find((o) => o.uav === a.id && Date.parse(o.plan.startUtc) < end && Date.parse(endOf(o.plan)) > Date.parse(startUtc));
      if (clash) blockers.push(`Already booked by ${clash.ref} at that time.`);
    }
    const score = (c.fit === 'best' ? 100 : c.fit === 'ok' ? 60 : 0) - blockers.length * 200 - (a.status === 'CHARGING' ? 15 : 0) + Math.min(20, (h.hoursToService ?? 0) / 5) + (h.batteryMin ?? 0) / 10;
    return { id: a.id, type: a.type, model: t?.name ?? a.model, short: t?.short ?? a.model, fit: c.fit, ok: !blockers.length, score, reasons, blockers };
  }).sort((x, y) => y.score - x.score);
}

// ---------------------------------------------------------------- drafting a mission

const placeOf = (s, v) => v && (v.kind === 'zone' ? byId(s.zones, v.id) : byId(s.protectedAreas ?? [], v.id));
const field = (key, label, value, status, source, extra = {}) => ({ key, label, value, status, source, ...extra });

/**
 * Turn a request into a reviewable mission draft. Pure: returns { request, plan, fields[], aircraft[],
 * checks[], readiness, documents[], risk[], external, steps[] }. Nothing is saved.
 */
export function draftMission(s, text, { now = new Date().toISOString(), overrides = {} } = {}) {
  const req = interpret(text, s, now);
  const steps = [];
  const fields = [];
  const want = overrides.need ?? need(req);
  steps.push({ label: 'Reading the request', done: true, note: req.understood ? `Understood: ${[req.task?.said, req.sensor?.said, req.place?.said, req.day?.said, req.time?.said].filter(Boolean).join(', ')}.` : 'No task or place recognised.' });

  // Place.
  const placeRef = overrides.place ?? req.place?.value ?? null;
  const place = placeOf(s, placeRef);
  if (place) fields.push(field('place', 'Location', place.name, req.place?.broad && !overrides.place ? 'confirm' : 'request', req.place?.broad && !overrides.place ? `"${req.place.said}" matched to the main survey zone. Confirm the area.` : `Zone record matched to "${overrides.place ? 'your choice' : req.place.said}".`));
  else fields.push(field('place', 'Location', null, 'missing', 'The request names no known zone or protected area.'));

  // Time: the request's words, otherwise a stated default that needs confirmation.
  const base = gstParts(now);
  const dayV = overrides.day ?? req.day?.value ?? null;
  const hm = overrides.time ?? req.time?.value ?? null;
  const day = dayV ?? { y: base.y, m: base.m, d: base.d };
  const startHm = hm ?? (want === 'thermal' ? '06:55' : '07:30');
  let startUtc = gstToUtc(day.y, day.m, day.d, startHm);
  if (Date.parse(startUtc) < Date.parse(now) - 60000 && !dayV) { const d = new Date(Date.UTC(day.y, day.m, day.d + 1)); startUtc = gstToUtc(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), startHm); }
  fields.push(field('date', 'Date', gstDate(startUtc), dayV ? 'request' : 'confirm', dayV ? (overrides.day ? 'Set by you.' : `From the request: "${req.day.said}".`) : 'The request gave no day. Proposed the next possible one.'));
  fields.push(field('start', 'Start', `${gstTime(startUtc)} GST`, (hm && !req.time?.word) || overrides.time ? 'request' : 'confirm', overrides.time ? 'Set by you.' : hm ? (req.time?.word ? `"${req.time.said}" read as ${startHm} GST, after sunrise ${WEATHER.sunrise} (scenario). Confirm.` : `From the request: "${req.time?.said ?? startHm}".`) : `No time given. ${want === 'thermal' ? 'Thermal work is best soon after sunrise' : 'Morning, before the heat'}: ${startHm} GST. Confirm.`));
  const durationMin = overrides.durationMin ?? req.durationMin?.value ?? 40;
  fields.push(field('duration', 'Duration', `${durationMin} min`, req.durationMin || overrides.durationMin ? 'request' : 'confirm', overrides.durationMin ? 'Set by you.' : req.durationMin ? `From the request: "${req.durationMin.said}".` : 'Default survey window of 40 min. Confirm.'));

  // Aircraft.
  steps.push({ label: 'Checking aircraft availability', done: true });
  const ranked = rankAircraft(s, want, { startUtc, durationMin, now });
  const asked = overrides.uav ?? req.uav?.value ?? null;
  const pick = asked ? ranked.find((r) => r.id === asked) : ranked.find((r) => r.ok) ?? null;
  const sensorNote = want === 'thermal' ? 'The job needs a thermal camera' : want === 'mapping' ? 'The job needs a mapping camera' : 'Routine RGB patrol';
  if (pick) fields.push(field('aircraft', 'Aircraft', `${pick.id} · ${pick.model}`, pick.ok ? 'record' : 'confirm', `${sensorNote}. ${pick.reasons[0]}${pick.ok ? '' : ` Not ready: ${pick.blockers.join(' ')}`}`, { options: ranked.map((r) => ({ id: r.id, label: `${r.id} · ${r.short}`, ok: r.ok, why: r.fit === 'no' ? ({ thermal: 'no thermal camera', mapping: 'no mapping camera' }[want] ?? 'wrong sensor') : r.blockers[0]?.replace(/[.:].*$/, '').toLowerCase() })) }));
  else fields.push(field('aircraft', 'Aircraft', null, 'missing', `${sensorNote}, and no ready aircraft has it. ${ranked.filter((r) => r.fit !== 'no').map((r) => `${r.id}: ${r.blockers.join(' ')}`).join(' ') || 'None in the fleet.'}`, { options: ranked.map((r) => ({ id: r.id, label: `${r.id} · ${r.short}`, ok: r.ok, why: r.fit === 'no' ? ({ thermal: 'no thermal camera', mapping: 'no mapping camera' }[want] ?? 'wrong sensor') : r.blockers[0]?.replace(/[.:].*$/, '').toLowerCase() })) }));

  // Pilot: first licensed pilot with a licence valid past the window.
  steps.push({ label: 'Checking operator and pilot records', done: true });
  const end = Date.parse(startUtc) + durationMin * 60000;
  const pilots = REGISTRY.pilots.map((p) => ({ ...p, ok: !!p.licence && Date.parse(p.validTo ?? 0) > end }));
  const pilot = overrides.pilotId ? pilots.find((p) => p.id === overrides.pilotId) : pilots.find((p) => p.ok);
  fields.push(pilot
    ? field('pilot', 'Pilot in command', `${pilot.name}${pilot.licence ? ` · ${pilot.licence}` : ''}`, pilot.ok ? 'simulated' : 'confirm', pilot.ok ? `Licence valid to ${gstDate(pilot.validTo)} (scenario record).` : 'No valid licence for this window.', { options: pilots.map((p) => ({ id: p.id, label: p.name, ok: p.ok })) })
    : field('pilot', 'Pilot in command', null, 'missing', 'No licensed pilot on file for this window.'));
  fields.push(field('operator', 'Operator', `${REGISTRY.operator.name} · ${REGISTRY.operator.ref}`, 'simulated', `Operator record valid to ${gstDate(REGISTRY.operator.validTo)} (scenario record).`));

  // Altitude.
  const altM = overrides.altM ?? req.altM?.value ?? 60;
  fields.push(field('altitude', 'Altitude', `0 to ${altM} m AGL`, req.altM || overrides.altM ? 'request' : 'confirm', overrides.altM ? 'Set by you.' : req.altM ? `From the request: "${req.altM.said}".` : `Proposed 60 m: under the ${LIMITS.ceilingM} m scenario ceiling and at the 60 m roost buffer minimum. Confirm.`));

  // Route.
  let path = null, launch = null, routeNote = '';
  if (place && pick) {
    if (place.id === 'zn_mirfa_public_beach') { path = TEMPLATES.survey.path.map((p) => [...p]); launch = [...LAUNCH['UAV-01']]; routeNote = 'Shoreline route over the tide line, from the saved Al Mirfa survey template.'; }
    else if (place.centre) { launch = [...place.centre]; path = loopPath(launch); routeNote = 'A 320 by 210 m loop around the zone centre. The launch point is the zone centre: confirm a safe take-off spot.'; }
  }
  fields.push(path ? field('route', 'Route and boundary', `${path.length - 2} waypoints`, 'confirm', routeNote) : field('route', 'Route and boundary', null, 'missing', place ? 'No aircraft to plan for yet.' : 'No location, so no route.'));

  // Purpose and sensor.
  const purpose = req.task?.value === 'wildlife' ? 'Wildlife survey (thermal)' : req.task?.value === 'sheen' ? 'Marine Watch: possible sheen' : req.task?.value === 'recheck' ? 'Clean-up verification re-check' : req.task?.value === 'mapping' ? 'Mapping survey' : 'Environmental survey: coastal litter';
  fields.push(field('purpose', 'Purpose', purpose, req.task ? 'request' : 'confirm', req.task ? `From the request: "${req.task.said}".` : 'No task named; assumed a litter survey. Confirm.'));
  if (req.task?.value === 'sheen') fields.push(field('sensorNote', 'Sensor note', 'RGB first, sample before any oil claim', 'record', 'Thin sheens can look like water in thermal. Imagery flags; only sampling confirms.'));

  // Weather snapshot.
  steps.push({ label: 'Reviewing weather', done: true });
  fields.push(field('weather', 'Weather', `Wind ${WEATHER.windKmh} km/h, gusts ${WEATHER.gustKmh}, visibility ${WEATHER.visKm} km`, 'simulated', `${WEATHER.source}. No live forecast is connected; check the official forecast before flight.`));

  // Plan and checks.
  let plan = null, checks = [];
  if (pick && path) {
    plan = newPlan({ uav: pick.id, now, pilotId: pilot?.id ?? 'plt_01', maxAltM: altM });
    Object.assign(plan, { title: `${purpose.split(':')[0].replace(' (thermal)', '')}, ${place.name}`, purpose, objective: `${purpose}, ${place.name}.`, path, launch, startUtc, durationMin });
    if (want === 'thermal') plan.camera = { ...plan.camera, kind: 'Thermal and RGB, wildlife at distance', privacy: 'No hovering over animals; sighting locations kept at protected-area level' };
    steps.push({ label: 'Checking known constraints', done: true });
    checks = screen(plan, { now, others: (s.authorizations ?? []).filter((r) => ['APPROVED', 'ACTIVE'].includes(effectiveStatus(r, now))).map((r) => r.plan) });
  }
  // Fleet checks the planner does not do: health and sensor fit.
  if (pick) {
    const a = s.fleet.aircraft.find((x) => x.id === pick.id);
    const h = healthOf(s.fleet, a);
    checks.push({ id: 'fleet', group: 'Aircraft', label: 'Aircraft health and maintenance', status: pick.blockers.some((b) => /Grounded|maintenance/.test(b)) ? 'fail' : h.state === 'caution' ? 'warn' : 'pass', detail: [h.state === 'ok' ? 'No open issues.' : h.reasons.join(' '), `Weakest battery pack ${h.batteryMin}% health.`].join(' '), fix: 'Choose another aircraft.' });
    checks.push({ id: 'sensor', group: 'Aircraft', label: 'Sensor fits the job', status: pick.fit === 'no' ? 'fail' : 'pass', detail: capabilityFit(pick.type, want).why, fix: pick.fit === 'no' ? `Choose an aircraft with a ${NEED_LABEL[want]}.` : null });
  }

  // Documents an authorization request needs. Status is what the app actually holds.
  const protectedArea = place && placeRef?.kind === 'protected_area';
  const reg = pick ? REGISTRY.aircraft[pick.id] : null;
  const documents = [
    { label: 'Operator certificate', status: 'simulated', note: `${REGISTRY.operator.ref} (scenario record)` },
    { label: 'Pilot licence', status: pilot?.ok ? 'simulated' : 'missing', note: pilot?.ok ? `${pilot.licence} (scenario record)` : 'No valid licence for this window' },
    { label: 'Aircraft registration', status: reg?.registration ? 'simulated' : 'missing', note: reg?.registration ?? 'Not on file' },
    { label: 'Remote ID', status: reg?.rid === 'broadcasting' ? 'simulated' : 'missing', note: reg?.rid === 'broadcasting' ? reg.remoteId : 'Not reporting' },
    { label: 'Risk assessment', status: 'confirm', note: 'Draft prepared below; a person reviews and signs it' },
    { label: 'Aerial imaging approval', status: 'missing', note: 'External: the competent authority. Not held.' },
    { label: 'Insurance certificate', status: 'missing', note: 'Not held in the app' },
    ...(protectedArea ? [{ label: 'Protected-area access', status: 'missing', note: `External: ${place.authority ?? 'EAD'}. Not held.` }] : []),
  ];

  // Risk draft.
  const risk = plan ? risks(plan) : [];
  if (pick?.type === 'mini3') risk.push({ level: 'medium', hazard: 'No forward or side obstacle sensing (Mini 3)', mitigation: 'Open beach only, away from the pier and masts; a person watches the aircraft throughout.' });
  if (want === 'thermal') risk.push({ level: 'medium', hazard: 'Disturbance to wildlife', mitigation: 'Stay at or above 60 m, no hovering over animals, keep exact sighting locations off public screens.' });

  // Readiness summary: internal readiness only.
  const missing = fields.filter((f) => f.status === 'missing');
  const confirm = fields.filter((f) => f.status === 'confirm');
  const fails = blocking(checks);
  const warns = checks.filter((c) => c.status === 'warn');
  const readiness = {
    ready: [...checks.filter((c) => c.status === 'pass').map((c) => c.label)],
    blocking: [...missing.map((f) => `${f.label} is missing`), ...fails.map((c) => `${c.label}: ${c.detail}`)],
    confirm: confirm.map((f) => f.label),
    conditions: warns.map((c) => c.label),
    next: [
      ...missing.map((f) => f.key === 'place' ? 'Name the location' : f.key === 'aircraft' ? 'Free up or choose an aircraft' : `Provide the ${f.label.toLowerCase()}`),
      ...fails.map((c) => c.fix).filter(Boolean),
      ...(confirm.length ? [`Confirm ${confirm.length} proposed value${confirm.length === 1 ? '' : 's'}`] : []),
    ],
    internal: !missing.length && !fails.length ? 'ready' : 'blocked',
  };
  readiness.next = [...new Set(readiness.next)].slice(0, 4);
  const external = {
    status: 'not_requested',
    text: 'External authorization: not requested. Dhafra Intelligence cannot submit to or approve on behalf of any authority. The planner\'s provider is a simulation.',
  };
  steps.push({ label: readiness.internal === 'ready' ? 'Draft ready for review' : 'Waiting for operator confirmation', done: true });
  return { request: req, want, plan, fields, aircraft: ranked, pick: pick?.id ?? null, checks, readiness, documents, risk, external, steps, preparedAt: now };
}

// ---------------------------------------------------------------- insights (monitor and recommend)

const H = 3600000;
const zoneName = (s, id) => byId(s.zones, id)?.name ?? id;

/** Possible duplicate reports: open observations within 150 m of each other inside 48 h. */
export function duplicatePairs(s, { metres = 150, hours = 48 } = {}) {
  const open = s.observations.filter((o) => ['NEW', 'REVIEWED', 'CONFIRMED'].includes(o.status) && o.location?.coordinates);
  const pairs = [];
  for (let i = 0; i < open.length; i++) for (let j = i + 1; j < open.length; j++) {
    const a = open[i], b = open[j];
    const d = distanceM(a.location.coordinates, b.location.coordinates);
    const dt = Math.abs(Date.parse(a.eventTime) - Date.parse(b.eventTime)) / H;
    if (d <= metres && dt <= hours && a.observationType === b.observationType) pairs.push({ a, b, metres: Math.round(d), hours: Math.round(dt * 10) / 10 });
  }
  return pairs;
}

/**
 * Everything the assistant would mention now, deduplicated by key and filtered by dismissals and
 * snoozes. Insight: { key, mode, tone, title, detail, evidence[], scope[], actions[] }.
 * scope lists the views where it is relevant ('*' for the overview brief).
 */
export function insights(s, { now = new Date().toISOString(), user = null } = {}) {
  const nowMs = Date.parse(now);
  const out = [];
  const add = (x) => { if (!out.some((y) => y.key === x.key)) out.push(x); };

  // Fleet: an aircraft is unavailable; suggest a replacement with the same capability.
  for (const a of s.fleet?.aircraft ?? []) {
    const h = healthOf(s.fleet, a);
    if (h.state !== 'grounded' && a.status !== 'MAINTENANCE') continue;
    const want = AIRCRAFT_TYPES[a.type]?.thermal ? 'thermal' : a.type === 'mavic3e' ? 'mapping' : 'rgb';
    const alt = rankAircraft(s, want, { now }).find((r) => r.ok && r.id !== a.id);
    add({ key: `fleet:replace:${a.id}`, mode: 'recommend', tone: 'warn', scope: ['fleet', 'plan', 'overview'],
      title: `${a.id} is unavailable${alt ? `; ${alt.id} can cover its work` : ''}`,
      detail: alt ? `${alt.id} (${alt.short}) has the same kind of camera and is ready.` : `No ready aircraft has a ${NEED_LABEL[want]}.`,
      evidence: [h.reasons[0] ?? `Status: ${a.status.toLowerCase()}.`, ...(alt ? alt.reasons.slice(0, 2) : [])],
      actions: [{ id: 'open', label: `Open ${a.id}`, href: `#/fleet/${a.id}` }, ...(alt ? [{ id: 'ask', label: `Plan with ${alt.id}`, ask: `Prepare a ${want === 'thermal' ? 'thermal wildlife survey' : 'coastal litter survey'} with ${alt.id} tomorrow morning at ${a.role?.includes('East flats') ? 'East flats' : 'Al Mirfa public beach'}` }] : [])] });
  }

  // Missions: drafts whose aircraft lacks the sensor; screening failures; approvals near expiry.
  for (const r of s.authorizations ?? []) {
    const st = effectiveStatus(r, now);
    const a = s.fleet?.aircraft.find((x) => x.id === r.uav);
    if (/thermal|wildlife/i.test(r.plan.purpose ?? '') && a && !AIRCRAFT_TYPES[a.type]?.thermal && ['DRAFT', 'SCREENED', 'SCREEN_FAILED'].includes(st)) {
      const alt = rankAircraft(s, 'thermal', { now }).find((x) => x.ok);
      add({ key: `auth:sensor:${r.id}`, mode: 'recommend', tone: 'warn', scope: ['plan', 'fleet'], title: `${r.ref} asks for thermal work on an RGB aircraft`, detail: alt ? `${alt.id} (${alt.short}) has a thermal camera and is ready.` : 'No ready thermal aircraft.', evidence: [`${r.uav}: ${AIRCRAFT_TYPES[a.type]?.short} has no thermal camera.`], actions: [{ id: 'open', label: 'Open the plan', href: `#/plan/${r.id}` }] });
    }
    if (st === 'SCREEN_FAILED') add({ key: `auth:fail:${r.id}`, mode: 'recommend', tone: 'bad', scope: ['plan', 'overview'], title: `${r.ref} is blocked by ${(r.screening?.checks ?? []).filter((c) => c.status === 'fail').length} check${(r.screening?.checks ?? []).filter((c) => c.status === 'fail').length === 1 ? '' : 's'}`, detail: (r.screening?.checks ?? []).filter((c) => c.status === 'fail').map((c) => c.label).join(', '), evidence: [], actions: [{ id: 'open', label: 'Review the fixes', href: `#/plan/${r.id}` }] });
    if (st === 'REASSESS') add({ key: `auth:reassess:${r.id}`, mode: 'recommend', tone: 'warn', scope: ['plan', 'fleet', 'overview'], title: `${r.ref} changed after approval`, detail: 'The approval no longer matches the plan. Screen and send it again before flying.', evidence: [], actions: [{ id: 'open', label: 'Open the plan', href: `#/plan/${r.id}` }] });
    if (st === 'APPROVED' && r.decision?.validTo && Date.parse(r.decision.validTo) - nowMs < 2 * H) add({ key: `auth:expiring:${r.id}`, mode: 'monitor', tone: 'warn', scope: ['plan', 'fleet', 'overview'], title: `${r.ref} expires at ${gstTime(r.decision.validTo)} GST`, detail: 'After that the console will not activate it.', evidence: [], actions: [{ id: 'open', label: 'Open the plan', href: `#/plan/${r.id}` }] });
  }

  // Crews: a blocker reported from the field waits for a supervisor's decision.
  for (const t of (s.tasks ?? []).filter((x) => x.blocker)) {
    const k = byId(s.cases, t.caseId);
    if (!k) continue;
    add({ key: `blocked:${t.id}:${t.blocker.at}`, mode: 'monitor', tone: 'bad', scope: ['cases', 'crews', 'overview'], title: `${k.ref}: the crew needs a decision`, detail: t.blocker.note, evidence: [`Reported ${gstTime(t.blocker.at)} GST by ${byId(s.users, t.blocker.by)?.name ?? 'the crew'}.`], actions: [{ id: 'open', label: 'Answer the crew', href: `#/cases/${k.id}` }] });
  }

  // Detections: possible duplicates.
  for (const p of duplicatePairs(s)) {
    const kase = caseOfObservation(s, p.a.id) ?? caseOfObservation(s, p.b.id);
    add({ key: `dup:${p.a.id}:${p.b.id}`, mode: 'recommend', tone: 'info', scope: ['observations', 'cases', 'overview'],
      title: 'Possible duplicate reports', detail: `“${p.a.title}” and “${p.b.title}” are ${p.metres} m and ${p.hours} h apart.`,
      evidence: [`Same type (${p.a.observationType.replace(/_/g, ' ')}), ${zoneName(s, p.a.zoneId)}.`, 'A reviewer decides; nothing is merged automatically.'],
      actions: [{ id: 'open', label: 'Review the first', href: `#/observations/${p.a.id}` }, { id: 'open2', label: 'Review the second', href: `#/observations/${p.b.id}` }, ...(kase ? [{ id: 'link', label: `Link to ${kase.ref}`, action: { type: 'LINK_DUPLICATE', observationId: caseOfObservation(s, p.a.id) ? p.b.id : p.a.id, caseId: kase.id }, actionId: 'incident.duplicate' }] : [])] });
  }

  // Detections ready to become an incident: reviewed regions, no case yet.
  for (const o of s.observations) {
    if (o.status === 'REJECTED' || caseOfObservation(s, o.id)) continue;
    const dets = detectionsOf(s, o.id);
    if (!dets.length || dets.some((d) => d.reviewStatus === 'unreviewed')) continue;
    const kept = dets.filter((d) => ['accepted', 'corrected'].includes(d.reviewStatus));
    if (!kept.length) continue;
    add({ key: `incident:${o.id}`, mode: 'assist', tone: 'info', scope: ['observations', 'cases', 'overview'], title: `Incident draft ready: ${o.title}`, detail: `${kept.length} reviewed region${kept.length === 1 ? '' : 's'}, ${zoneName(s, o.zoneId)}. Opening a case computes its priority.`, evidence: [...kept.slice(0, 3).map((d) => `${(d.label ?? d.kind ?? 'item').replace(/_/g, ' ')}: ${d.reviewStatus}`), (() => { const ra = responsibleAuthority(s, { observationId: o.id }); return ra ? `Proposed lead authority: ${ra.lead.name} (proposed routing, no agreement).` : null; })()].filter(Boolean), actions: [{ id: 'case', label: 'Open the case', action: { type: 'CREATE_CASE', observationId: o.id }, actionId: 'incident.case' }, { id: 'open', label: 'See the capture', href: `#/observations/${o.id}` }] });
  }

  for (const k of s.cases ?? []) {
    const d = dueStatus(k, nowMs);
    // Response: a prioritised case with no crew.
    if (k.status === 'PRIORITISED' && !k.taskId) {
      const best = crewSuggestions(s, k.id).find((x) => !x.blocked);
      if (best) add({ key: `assign:${k.id}`, mode: 'recommend', tone: 'info', scope: ['cases', 'crews', 'overview'], title: `Send ${best.crew.name} to ${k.ref}`, detail: `${(best.metres / 1000).toFixed(1)} km away, ${best.free} of ${best.crew.capacity} slots free. ${d.text}.`, evidence: ['Ranked by skill, shift, capacity and distance from the crews table.'], actions: [{ id: 'assign', label: `Send ${best.crew.name}`, action: { type: 'ASSIGN_CREW', caseId: k.id, crewId: best.crew.id }, actionId: 'response.assign' }, { id: 'open', label: 'Open the case', href: `#/cases/${k.id}` }] });
    }
    // Unresolved: overdue open cases get an escalation draft.
    if (d.state === 'overdue') add({ key: `escalate:${k.id}`, mode: 'recommend', tone: 'bad', scope: ['cases', 'crews', 'overview'], title: `${k.ref} is ${d.text.toLowerCase()}`, detail: `Status ${k.status.toLowerCase().replace(/_/g, ' ')}. An escalation note is ready to review.`, evidence: [`Due ${new Date(k.dueAt).toISOString().slice(0, 16).replace('T', ' ')} UTC.`, k.crewId ? `Crew: ${byId(s.crews, k.crewId)?.name ?? k.crewId}.` : 'No crew assigned.'], actions: [{ id: 'escalation', label: 'Review the escalation note', draft: 'escalation', caseId: k.id }, { id: 'open', label: 'Open the case', href: `#/cases/${k.id}` }] });
    // Completion: field work done, closure pack ready to assemble.
    if (k.status === 'AWAITING_VERIFICATION' || (k.status === 'CLOSED' && nowMs - Date.parse(k.closedAt ?? 0) < 48 * H)) add({ key: `closure:${k.id}`, mode: 'assist', tone: 'ok', scope: ['cases', 'overview', 'analytics'], title: `Closure report for ${k.ref}`, detail: k.status === 'CLOSED' ? 'Closed. Before and after evidence assembled for the report.' : 'Field work done. Before and after evidence assembled; a reviewer still verifies and closes.', evidence: [], actions: [{ id: 'closure', label: 'Review the closure report', draft: 'closure', caseId: k.id }, { id: 'open', label: 'Open the case', href: `#/cases/${k.id}` }] });
  }

  const hidden = s.intel?.hidden ?? {};
  return out.filter((x) => { const h = hidden[x.key]; return !h || (h.until && Date.parse(h.until) <= nowMs); });
}

/** The manager's short brief: counts that need attention today, each from a record. */
export function brief(s, { now = new Date().toISOString() } = {}) {
  const nowMs = Date.parse(now);
  const fleet = s.fleet?.aircraft ?? [];
  const ready = fleet.filter((a) => a.status === 'READY' && healthOf(s.fleet, a).state !== 'grounded').length;
  const review = s.observations.filter((o) => o.status === 'NEW').length;
  const overdue = (s.cases ?? []).filter((k) => dueStatus(k, nowMs).state === 'overdue').length;
  const verify = (s.cases ?? []).filter((k) => k.status === 'AWAITING_VERIFICATION').length;
  const blocked = (s.authorizations ?? []).filter((r) => ['SCREEN_FAILED', 'REASSESS', 'REJECTED'].includes(effectiveStatus(r, now))).length;
  const lines = [
    review && { n: review, text: `capture${review === 1 ? '' : 's'} to review`, href: '#/observations' },
    overdue && { n: overdue, text: `case${overdue === 1 ? '' : 's'} overdue`, href: '#/cases', tone: 'bad' },
    verify && { n: verify, text: `clean-up${verify === 1 ? '' : 's'} to verify`, href: '#/cases' },
    blocked && { n: blocked, text: `mission plan${blocked === 1 ? '' : 's'} blocked`, href: '#/plan', tone: 'warn' },
    { n: ready, text: `of ${fleet.length} aircraft ready`, href: '#/fleet' },
  ].filter(Boolean);
  return { lines, at: now };
}

// ---------------------------------------------------------------- drafted documents

/** Escalation note for an overdue case. Plain text a person edits before sending anywhere. */
export function escalationDraft(s, caseId, now = new Date().toISOString()) {
  const k = byId(s.cases, caseId);
  if (!k) return null;
  const d = dueStatus(k, Date.parse(now));
  const crew = byId(s.crews, k.crewId);
  return {
    title: `Escalation: ${k.ref}`,
    body: [
      `${k.ref} in ${zoneName(s, k.zoneId)} is ${d.text.toLowerCase()} (status: ${k.status.toLowerCase().replace(/_/g, ' ')}).`,
      crew ? `Assigned crew: ${crew.name}.` : 'No crew is assigned.',
      `Priority: ${k.priority?.override?.band ?? k.priority?.band ?? 'not set'}.`,
      (() => { const ra = responsibleAuthority(s, { caseId }); return ra ? `Proposed lead: ${ra.lead.name}${ra.support.length ? `; also ${ra.support.map((x) => x.name).join(', ')}` : ''}. (Proposed routing; no agreement exists.)` : null; })(),
      'Requested: confirm a new completion time or reassign. Draft prepared by Dhafra Intelligence from the case record; review before sending.',
    ].filter(Boolean).join('\n'),
    sources: [`Case ${k.ref}`, 'Due time from the case record', crew ? `Crew ${crew.name}` : null].filter(Boolean),
  };
}

/** Closure report content for a case: before and after evidence and the history. */
export function closureDraft(s, caseId) {
  const k = byId(s.cases, caseId);
  if (!k) return null;
  const obs = k.observationIds.map((id) => byId(s.observations, id)).filter(Boolean);
  const before = obs.map((o) => byId(s.assets, o.evidenceAssetId)).filter(Boolean);
  const task = byId(s.tasks ?? [], k.taskId);
  const after = (task?.afterAssetIds ?? []).map((id) => byId(s.assets, id)).filter(Boolean);
  const recheck = (k.recheckAssetIds ?? []).map((id) => byId(s.assets, id)).filter(Boolean);
  const events = (s.activity ?? []).filter((e) => e.entity === k.id).slice(-8);
  return {
    title: `Closure report: ${k.ref}`, ref: k.ref, zone: zoneName(s, k.zoneId), status: k.status,
    before, after, recheck, events, quantity: k.quantity ?? task?.quantity ?? null,
    missing: [!after.length && 'No after photo from the crew', !recheck.length && 'No drone re-check image', k.status !== 'CLOSED' && 'Not yet verified and closed by a reviewer'].filter(Boolean),
  };
}
