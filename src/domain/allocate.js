// Operations research layer: who or what should handle each incident.
//
// AI (detectors, the satellite pipeline, fusion scores) says what is there and how sure we are.
// This module decides, deterministically, the best feasible use of crews and aircraft under hard
// constraints. It is an exact search (branch and bound) over a small assignment problem, written in
// plain JavaScript so it runs in the browser and offline. It proposes; a person approves every
// assignment and every flight. It never overrides a safety, regulation or approval gate: infeasible
// options are removed before the search, with the reason kept for the operator.
//
// Objective (stated, not measured): maximise sum over incidents of value x effect - cost/20,
//   value  = 100 x urgency (from incidents.js, provisional)
//   effect = how much of the job the option does (clean-up 1.0, ground check when unverified 0.75,
//            drone look 0.9, only offered when verification is needed; watch 0.05, ask the public 0.15)
//   cost   = planning costs in AED (satellite.js COSTS), travel by straight line x 1.4 at 30 km/h.
// Hard constraints: crew on shift, skill, capacity left; aircraft capability, readiness, registration,
// Remote ID, bookings (intel.js rankAircraft); a licensed pilot free; wind and temperature limits;
// deployment mode allows aircraft; UAE midday outdoor-work break (15 Jun to 15 Sep, 12:30 to 15:00);
// one deployment per aircraft: at most 3 sites within 3 km of the first, each flown on its own healthy
// battery (health 80% or more), with at least 20% of the rated flight time left at the end of each flight.

import { byId, crewSkills } from './store.js';
import { distanceM, travelEstimateMin } from './geo.js';
import { rankAircraft } from './intel.js';
import { REGISTRY, LAUNCH, WEATHER } from './missionauth.js';
import { AIRCRAFT_TYPES, OPERATING_MAX_C } from './aircraft.js';
import { COSTS, usesAircraft } from './satellite.js';

export const SORTIE = { maxSites: 3, clusterM: 3000, reservePct: 20, minBatteryHealth: 80 };
/** Healthy batteries an aircraft can use today. */
export function batteriesOf(s, uavId) {
  const a = s.fleet?.aircraft.find((x) => x.id === uavId);
  const packs = (a?.batteries ?? []).map((id) => (s.fleet.batteries ?? []).find((b) => b.id === id)).filter(Boolean);
  return packs.filter((b) => (b.health ?? 0) >= SORTIE.minBatteryHealth).map((b) => b.id);
}
const reserveOk = (t) => Boolean(t) && t.sortieMin <= t.maxFlightMin * (1 - SORTIE.reservePct / 100);
const crewCost = (min) => COSTS.groundCheck.staff * (COSTS.groundCheck.hours + (2 * min) / 60) * COSTS.staffHour + COSTS.vehicleTrip;
const flightBase = () => COSTS.ownFlight.staff * COSTS.ownFlight.hours * COSTS.staffHour + COSTS.ownFlight.wear + COSTS.vehicleTrip;
const SKILL = { litter: 'shoreline_cleanup', hazard: 'shoreline_cleanup', disturbance: 'shoreline_cleanup', oil: 'water_sampling' };
const WANT = (inc) => (['wildlife', 'thermal'].includes(inc.family) ? 'thermal' : inc.scores.extent >= 0.4 || inc.modalities.every((m) => m.startsWith('satellite')) ? 'mapping' : 'rgb');
const OPEN = ['CONFIRMED', 'PRIORITISED'];
const BUSY = ['ASSIGNED', 'IN_PROGRESS'];

/** UAE midday break for outdoor work (Ministerial resolution, 15 June to 15 September, 12:30 to 15:00). */
export function middayBreak(iso) {
  const d = new Date(Date.parse(iso) + 4 * 3600e3); // UAE time
  const md = (d.getUTCMonth() + 1) * 100 + d.getUTCDate();
  const hm = d.getUTCHours() * 60 + d.getUTCMinutes();
  return md >= 615 && md <= 915 && hm >= 750 && hm < 900;
}

/** Incidents that still need a decision: no case yet, or a case not yet assigned. */
export const actionable = (incs) => incs.filter((i) => !i.caseStatus || OPEN.includes(i.caseStatus));

/** Every option for one incident, feasible or not, with reasons. */
export function optionsFor(s, inc, { now, weather = WEATHER } = {}) {
  const V = 100 * inc.scores.urgency;
  const verifyNeeded = inc.verify?.needed;
  const out = [];
  const add = (o) => out.push({ ...o, score: o.feasible ? V * o.effect - o.costAed / 20 : -Infinity });
  const confirmed = inc.scores.confirmedByPerson;
  const enough = confirmed || !verifyNeeded;
  add({ kind: 'monitor', label: enough ? 'Queue for the next free crew' : 'Keep watching (next satellite pass or patrol)', effect: 0.05, costAed: 0, feasible: true,
    why: [enough ? 'Evidence is enough; it waits for a crew rather than a flight that adds nothing.' : 'No cost; the next pass shows whether it persists.'] });
  const zone = byId(s.zones, inc.zoneId);
  const askOk = !enough && (zone?.publicExposure ?? 0) >= 0.3 && inc.scores.urgency < 0.7;
  add({ kind: 'community', label: 'Ask the public for a photo', effect: 0.15, costAed: 0, feasible: askOk,
    why: [enough ? 'Evidence is already enough.' : askOk ? 'Busy public place: a visitor photo is likely and free.' : 'Too remote or too urgent to wait for a visitor photo.'] });
  // Crews.
  const skill = SKILL[inc.family];
  for (const c of s.crews ?? []) {
    const load = (s.tasks ?? []).filter((t) => t.crewId === c.id && !['completed'].includes(t.status)).length;
    const blockers = [];
    if (!c.onShift) blockers.push('Off shift.');
    if (load >= (c.capacity ?? 1)) blockers.push(`At capacity (${load}/${c.capacity ?? 1}).`);
    if (!skill) blockers.push(`No crew skill covers ${inc.family}; a specialist is needed.`);
    else if (!crewSkills(c).includes(skill)) blockers.push(`Skill needed: ${skill.replace('_', ' ')}.`);
    if (now && middayBreak(now)) blockers.push('UAE midday outdoor-work break (12:30 to 15:00, summer).');
    const min = travelEstimateMin(c.base, inc.centre);
    const effect = verifyNeeded ? 0.75 : 1;
    add({ kind: 'crew', resource: c.id, label: `${verifyNeeded ? 'Ground check' : 'Clean-up'} by ${c.name}`, effect, costAed: Math.round(crewCost(min)), travelMin: min, travelKm: (distanceM(c.base, inc.centre) * 1.4) / 1000,
      feasible: !blockers.length, blockers, why: [`About ${min} min each way.`, verifyNeeded ? 'Checks and acts in one visit.' : 'Evidence is enough to clean up directly.'] });
  }
  // Aircraft.
  if (usesAircraft(s)) {
    const want = WANT(inc);
    const ranked = rankAircraft(s, want, { now });
    const pilots = REGISTRY.pilots.filter((p) => p.licence && Date.parse(p.validTo) > Date.parse(now ?? Date.now()));
    for (const r of ranked) {
      const t = AIRCRAFT_TYPES[r.type];
      const launch = LAUNCH[r.id] ?? s.fleet?.base;
      const km = launch ? distanceM(launch, inc.centre) / 1000 : 0;
      const blockers = [...r.blockers];
      // A flight is for seeing what people cannot yet see. When the evidence is already enough, it adds nothing.
      if (!verifyNeeded) blockers.push('Evidence is already enough to act on: a flight adds nothing now.');
      if (!reserveOk(t)) blockers.push(`A ${t?.sortieMin} min flight leaves less than ${SORTIE.reservePct}% battery reserve.`);
      if (!batteriesOf(s, r.id).length) blockers.push(`No battery at ${SORTIE.minBatteryHealth}% health or more.`);
      if (!pilots.length) blockers.push('No licensed pilot with a valid licence.');
      if (weather.windKmh > (REGISTRY.aircraft[r.id]?.maxWindKmh ?? 40) * 0.7) blockers.push(`Wind ${weather.windKmh} km/h is above 70% of the limit.`);
      if (weather.tempC > OPERATING_MAX_C) blockers.push(`${weather.tempC} °C is above the ${OPERATING_MAX_C} °C operating limit.`);
      const effect = 0.9;
      const drive = km > 2 ? COSTS.vehicleTrip + (2 * travelEstimateMin(launch, inc.centre) / 60) * COSTS.ownFlight.staff * COSTS.staffHour : 0;
      add({ kind: 'aircraft', resource: r.id, want, label: `${want === 'thermal' ? 'Thermal look' : want === 'mapping' ? 'Mapping flight' : 'Scout look'} with ${r.id} (${t?.short ?? r.type})`, effect,
        costAed: Math.round(flightBase() + drive), siteKm: km, feasible: !blockers.length, blockers,
        why: [r.reasons[0], inc.verify.why, km > 2 ? `Launch site ${km.toFixed(1)} km away: the team drives the aircraft there.` : 'Launches from its usual site.'],
        approval: 'A person approves the mission; a real flight also needs a valid permission (simulated here).' });
    }
  }
  return out;
}

/**
 * Plan: exact best feasible assignment for the actionable incidents.
 * Returns { assignments[], sorties[], deferred[], totals, exact, explored }.
 */
export function plan(s, incidents, { now = new Date().toISOString(), weather = WEATHER, nodeLimit = 200000 } = {}) {
  const incs = actionable(incidents);
  const opts = incs.map((i) => optionsFor(s, i, { now, weather }).filter((o) => o.feasible));
  const pilotsFree = Math.max(0, REGISTRY.pilots.filter((p) => p.licence && Date.parse(p.validTo) > Date.parse(now)).length
    - (s.authorizations ?? []).filter((a) => a.status === 'ACTIVE').length);
  const crewLeft = new Map((s.crews ?? []).map((c) => [c.id, (c.capacity ?? 1) - (s.tasks ?? []).filter((t) => t.crewId === c.id && t.status !== 'completed').length]));
  // Search order: most urgent first; options best first, so good plans are found early and bound well.
  const order = incs.map((_, i) => i).sort((a, b) => incs[b].scores.urgency - incs[a].scores.urgency);
  for (const o of opts) o.sort((a, b) => b.score - a.score);
  const bestOf = order.map((i) => Math.max(...opts[i].map((o) => o.score), 0));
  const suffix = order.map((_, k) => bestOf.slice(k).reduce((a, b) => a + b, 0));
  let best = { value: -Infinity, pick: null }, explored = 0, exact = true;
  const pick = new Array(incs.length);
  const sortieGain = () => {
    // Several sites on one aircraft share one sortie: refund the base cost for each extra site.
    const by = new Map();
    pick.forEach((o, i) => { if (o?.kind === 'aircraft') { if (!by.has(o.resource)) by.set(o.resource, []); by.get(o.resource).push(i); } });
    let gain = 0;
    for (const idx of by.values()) gain += (idx.length - 1) * ((flightBase() - COSTS.ownFlight.wear) / 20);
    return gain;
  };
  const ok = (o, i) => {
    if (o.kind === 'crew') return crewLeft.get(o.resource) > 0;
    if (o.kind === 'aircraft') {
      const same = pick.map((p, j) => (p?.kind === 'aircraft' && p.resource === o.resource ? j : -1)).filter((j) => j >= 0);
      if (same.length) return same.length < Math.min(SORTIE.maxSites, batteriesOf(s, o.resource).length) && same.every((j) => distanceM(incs[j].centre, incs[i].centre) <= SORTIE.clusterM);
      const sorties = new Set(pick.filter((p) => p?.kind === 'aircraft').map((p) => p.resource));
      return sorties.size < pilotsFree;
    }
    return true;
  };
  const take = (o, d) => { if (o.kind === 'crew') crewLeft.set(o.resource, crewLeft.get(o.resource) + d); };
  (function dfs(k, value) {
    if (++explored > nodeLimit) { exact = false; return; }
    if (k === order.length) { const v = value + sortieGain(); if (v > best.value) best = { value: v, pick: [...pick] }; return; }
    // Bound: even the best remaining choices (plus the most consolidation possible) cannot beat the best plan.
    if (value + suffix[k] + order.length * 25 < best.value) return;
    const i = order[k];
    for (const o of opts[i]) {
      if (!ok(o, i)) continue;
      pick[i] = o; take(o, -1);
      dfs(k + 1, value + o.score);
      take(o, +1); pick[i] = undefined;
    }
  })(0, 0);
  const chosen = best.pick ?? incs.map(() => null);
  const assignments0 = chosen;
  const assignments = incs.map((inc, i) => {
    const o = chosen[i];
    const all = optionsFor(s, inc, { now, weather });
    const usedBy = (x) => assignments0.find((a, j) => j !== i && a?.kind === x.kind && a?.resource === x.resource && x.resource);
    const rejected = all.filter((x) => !o || x.label !== o.label).map((x) => ({ label: x.label,
      why: !x.feasible ? (x.blockers?.[0] ?? x.why[0]) : x.score > (o?.score ?? -Infinity) && usedBy(x) ? `${byId(s.crews ?? [], x.resource)?.name ?? x.resource} is used for a more urgent incident in this plan.` : x.score > (o?.score ?? -Infinity) ? 'Would exceed a limit in this plan (pilots, sortie size or capacity).' : `Lower value (${Math.round(x.score)} vs ${Math.round(o?.score ?? 0)}).` }))
      .sort((a, b) => (a.why.startsWith('Lower') ? 1 : 0) - (b.why.startsWith('Lower') ? 1 : 0));
    const escalate = (!o || o.kind === 'monitor') && inc.scores.urgency >= 0.7;
    return { incidentId: inc.id, incident: inc, option: o, escalate, rejected: rejected.slice(0, 5), approval: o?.kind === 'aircraft' ? o.approval : o?.kind === 'crew' ? 'A supervisor confirms the crew.' : null };
  });
  const sorties = [...new Set(assignments.filter((a) => a.option?.kind === 'aircraft').map((a) => a.option.resource))].map((uav) => {
    const legs = assignments.filter((a) => a.option?.kind === 'aircraft' && a.option.resource === uav);
    const t = AIRCRAFT_TYPES[s.fleet?.aircraft.find((x) => x.id === uav)?.type];
    const packs = batteriesOf(s, uav).slice(0, legs.length);
    return { uav, incidents: legs.map((l) => l.incidentId), flights: legs.length, minutesEach: t?.sortieMin ?? null, batteries: packs, batteryOk: reserveOk(t) && packs.length >= legs.length, costAed: Math.round(flightBase() + (legs.length - 1) * COSTS.ownFlight.wear) };
  });
  const deferred = assignments.filter((a) => !a.option || a.option.kind === 'monitor' || a.option.kind === 'community' || a.escalate);
  const totals = {
    incidents: incs.length,
    crewTrips: assignments.filter((a) => a.option?.kind === 'crew').length,
    sorties: sorties.length,
    costAed: Math.round(assignments.reduce((t, a) => t + (a.option?.kind === 'crew' ? a.option.costAed : 0), 0) + sorties.reduce((t, x) => t + x.costAed, 0)),
    travelKm: Math.round(assignments.reduce((t, a) => t + (a.option?.kind === 'crew' ? 2 * a.option.travelKm : 0), 0) * 10) / 10,
  };
  return { assignments, sorties, deferred, totals, exact, explored };
}

/**
 * The naive baseline under the same assumptions: every observation gets its own drone sortie from the
 * nearest ready aircraft, then its own crew trip from the nearest on-shift crew. No fusion, no
 * consolidation, no judgement about whether the flight adds anything.
 */
export function naive(s, incidents, { now = new Date().toISOString() } = {}) {
  const obs = actionable(incidents).flatMap((i) => i.observationIds.map((id) => byId(s.observations, id)).filter(Boolean));
  const ready = (s.fleet?.aircraft ?? []).filter((a) => a.status === 'READY');
  const crews = (s.crews ?? []).filter((c) => c.onShift);
  let cost = 0, km = 0, sorties = 0, trips = 0;
  for (const o of obs) {
    const c = o.location.coordinates;
    if (ready.length && usesAircraft(s)) {
      const a = ready.map((x) => ({ x, d: distanceM(LAUNCH[x.id] ?? c, c) })).sort((p, q) => p.d - q.d)[0];
      sorties++; cost += flightBase() + (a.d > 2000 ? COSTS.vehicleTrip + (2 * travelEstimateMin(LAUNCH[a.x.id], c) / 60) * COSTS.ownFlight.staff * COSTS.staffHour : 0);
    }
    if (crews.length) {
      const cr = crews.map((x) => ({ x, d: distanceM(x.base, c) })).sort((p, q) => p.d - q.d)[0];
      const min = travelEstimateMin(cr.x.base, c);
      trips++; cost += crewCost(min); km += (2 * cr.d * 1.4) / 1000;
    }
  }
  return { observations: obs.length, sorties, crewTrips: trips, costAed: Math.round(cost), travelKm: Math.round(km * 10) / 10 };
}
