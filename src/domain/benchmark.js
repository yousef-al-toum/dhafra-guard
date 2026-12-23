// Operations research benchmark: seeded, simulated scenarios that compare the
// Dhafra Guard decision rules with simple baselines.
//
// Everything here is SIMULATED. Incidents, sizes, arrival times, tide windows
// and crew shift hours are generated from a seed; speeds and clean-up times are
// stated assumptions. Zones, crews and the fleet come from the Al Mirfa
// scenario fixture. Results describe the rules on these assumptions, not field
// results in Al Dhafra.
//
// The rules under test are the product's own functions, imported, not copied:
//   computePriority (priority.js), dueFor (attention.js), crewSuggestions
//   (store.js), survey (agent.js), healthOf and canFly (fleet.js),
//   travelEstimateMin and distanceM (geo.js).

import { computePriority } from './priority.js';
import { dueFor } from './attention.js';
import { crewSuggestions, SKILL_FOR_KIND, crewSkills } from './store.js';
import { survey } from './agent.js';
import { healthOf, canFly } from './fleet.js';
import { AIRCRAFT_TYPES } from './aircraft.js';
import { distanceM, travelEstimateMin } from './geo.js';

const H = 3600e3;
const MIN = 60e3;
const DAY = 24 * H;

// ---------- assumptions (all stated, none measured) ----------

export const ASSUMPTIONS = {
  dayStart: '2026-12-14T00:00:00+04:00',
  arrivalsFromH: 6, // first incident can arrive at 06:00
  arrivalsToH: 22, // last incident can arrive at 22:00
  horizonH: 48, // simulation stops 48 h after midnight of day 1
  dayShift: [6, 18], // crews marked onShift in the fixture
  nightShift: [18, 26], // crews marked off shift in the fixture (the night crew): 18:00 to 02:00
  // Travel: travelEstimateMin in geo.js (straight line x 1.4 detour, 30 km/h). The boat uses the same estimate.
  detourFactor: 1.4,
  speedKmh: 30,
  // Minutes on site, by size. Nets take 1.5 times as long. Oil sampling is a fixed visit.
  workMin: { small: 30, medium: 60, large: 120 },
  netFactor: 1.5,
  samplingMin: 90,
  incidentMix: { litter: 0.5, campsite_waste: 0.2, nets: 0.2, possible_oil: 0.1 },
  sizeMix: { small: 0.5, medium: 0.35, large: 0.15 },
  sensitiveThreshold: 0.7, // same threshold the agent guardrail uses
  tideZones: ['zn_mirfa_east_flats', 'zn_mirfa_public_beach', 'zn_mirfa_corniche_west'],
  tideClosesH: [8, 40], // hours after midnight that the access window closes, drawn per seed
};

// ---------- seeded random numbers ----------

/** mulberry32: small, fast, seedable PRNG. Returns a function giving floats in [0, 1). */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function rand() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = (rand, weights) => {
  const entries = Object.entries(weights);
  let r = rand() * entries.reduce((s, [, w]) => s + w, 0);
  for (const [k, w] of entries) { r -= w; if (r < 0) return k; }
  return entries[entries.length - 1][0];
};
const pickOne = (rand, list) => list[Math.floor(rand() * list.length)];
const between = (rand, lo, hi) => lo + rand() * (hi - lo);

// Where each incident type tends to happen (zone ids from the fixture).
const ZONES_FOR = {
  litter: null, // any zone
  campsite_waste: ['zn_mirfa_public_beach', 'zn_mirfa_corniche_west', 'zn_mirfa_sabkha'],
  nets: ['zn_mirfa_pier', 'zn_mirfa_nearshore', 'zn_mirfa_east_flats', 'zn_mirfa_public_beach'],
  possible_oil: ['zn_mirfa_nearshore', 'zn_mirfa_pier', 'zn_mirfa_east_flats'],
};
const LABEL_FOR = { litter: 'possible_litter', campsite_waste: 'campsite_waste', nets: 'net_fragment', possible_oil: 'possible_surface_sheen' };
const SIZE_DETECTIONS = { small: [1, 1, 0.004], medium: [2, 3, 0.02], large: [4, 6, 0.05] };
const SOURCE_MIX = { measured: 0.2, human_annotation: 0.4, model_output: 0.3, synthetic: 0.1 };

// ---------- scenario generator ----------

/**
 * One simulated day at Al Mirfa. Pure: the same seed and fixture give the same scenario.
 * @param {number} seed
 * @param {object} fixture  the Al Mirfa fixture (zones, crews)
 * @param {object} [opts]   { incidents: number of incidents in the day (default 20) }
 */
export function generateScenario(seed, fixture, opts = {}) {
  const n = opts.incidents ?? 20;
  const rand = mulberry32(seed);
  const A = ASSUMPTIONS;
  const t0 = Date.parse(A.dayStart);
  const zones = fixture.zones.filter((z) => !z.satelliteOnly);

  // Tide windows for the tidal zones: closing time drawn per seed.
  const accessWindows = A.tideZones.map((zoneId) => ({ zoneId, closesInHours: Math.round(between(rand, ...A.tideClosesH) * 10) / 10, sourceId: 'benchmark' }));
  // Recurrence history: 0 to 3 closed cases per zone in the last 90 days.
  const history = [];
  for (const z of zones) {
    const k = Math.floor(rand() * 4);
    for (let i = 0; i < k; i++) history.push({ zoneId: z.id, closedAt: new Date(t0 - between(rand, 1, 89) * DAY).toISOString() });
  }
  const crews = fixture.crews.map((c) => ({
    id: c.id, name: c.name, base: c.base, capacity: c.capacity, skills: crewSkills(c),
    shift: c.onShift ? A.dayShift : A.nightShift,
  }));

  const ctx = { accessWindows, meta: { scenarioNow: new Date(t0).toISOString() } };
  const items = [];
  for (let i = 0; i < n; i++) {
    const type = pick(rand, A.incidentMix);
    const zoneId = ZONES_FOR[type] ? pickOne(rand, ZONES_FOR[type]) : pickOne(rand, zones).id;
    const zone = zones.find((z) => z.id === zoneId);
    const size = type === 'possible_oil' ? 'medium' : pick(rand, A.sizeMix);
    const arrivalMs = t0 + Math.round(between(rand, A.arrivalsFromH, A.arrivalsToH) * 60) * MIN;
    // Place the item up to about 400 m from the zone centre.
    const location = [zone.centre[0] + (rand() - 0.5) * 0.008, zone.centre[1] + (rand() - 0.5) * 0.007];
    const [lo, hi, area] = SIZE_DETECTIONS[size];
    const count = lo + Math.floor(rand() * (hi - lo + 1));
    const acceptedDetections = Array.from({ length: count }, () => ({ kind: 'illustrative_overlay', label: LABEL_FOR[type], areaFraction: area / count }));
    const sourceMode = pick(rand, SOURCE_MIX);
    const win = accessWindows.find((w) => w.zoneId === zoneId);
    const closesInHours = win ? (t0 + win.closesInHours * H - arrivalMs) / H : null;
    const now = new Date(arrivalMs).toISOString();
    const priority = computePriority({
      acceptedDetections, zone, sourceMode, history,
      accessWindow: closesInHours != null && closesInHours > 0 ? { closesInHours, sourceId: 'benchmark' } : null,
      now,
    });
    const kind = type === 'possible_oil' ? 'sampling' : 'cleanup';
    const due = dueFor(ctx, { priority, zoneId }, now);
    const workMin = kind === 'sampling' ? A.samplingMin : A.workMin[size] * (type === 'nets' ? A.netFactor : 1);
    items.push({
      id: '', type, kind, zoneId, size, location, arrivalMs, sourceMode,
      score: priority.score, band: priority.band, dueMs: Date.parse(due.dueAt), dueReason: due.dueReason, workMin,
      sensitive: (zone.habitatSensitivity ?? 0) >= A.sensitiveThreshold,
    });
  }
  items.sort((a, b) => a.arrivalMs - b.arrivalMs);
  items.forEach((it, i) => { it.id = `inc_${String(i + 1).padStart(3, '0')}`; });
  return { seed, t0, horizonMs: t0 + A.horizonH * H, zones, crews, items, accessWindows };
}

// ---------- shifts ----------

function shiftWindows(crew, t0) {
  const out = [];
  for (let d = -1; d <= 3; d++) out.push([t0 + (d * 24 + crew.shift[0]) * H, t0 + (d * 24 + crew.shift[1]) * H]);
  return out;
}
export const onShiftAt = (crew, t0, t) => shiftWindows(crew, t0).some(([a, b]) => t >= a && t < b);
const overlap = (a, b, c, d) => Math.max(0, Math.min(b, d) - Math.max(a, c));
const inShiftMs = (crew, t0, a, b) => shiftWindows(crew, t0).reduce((s, [c, d]) => s + overlap(a, b, c, d), 0);

// ---------- policies ----------
// A policy orders the waiting items and picks a crew from the eligible ones.
// Hard constraints apply to every policy alike: the crew has the skill (only the
// sampling team takes possible oil; it does no clean-ups), is on shift, and has a
// free slot (capacity from the fixture). No policy can break them.

const byArrival = (a, b) => a.arrivalMs - b.arrivalMs;

export const POLICIES = {
  FCFS: {
    label: 'First come, first served',
    describe: 'Items in arrival order; the free crew with the fewest active tasks (roster order on ties).',
    order: (waiting) => [...waiting].sort(byArrival),
    choose: (item, eligible) => [...eligible].sort((a, b) => a.active - b.active || a.rosterIndex - b.rosterIndex)[0],
  },
  NEAREST: {
    label: 'Nearest free crew',
    describe: 'Items in arrival order; the nearest free crew.',
    order: (waiting) => [...waiting].sort(byArrival),
    choose: (item, eligible) => [...eligible].sort((a, b) => distanceM(a.pos, item.location) - distanceM(b.pos, item.location) || a.rosterIndex - b.rosterIndex)[0],
  },
  RANDOM: {
    label: 'Random (seeded)',
    describe: 'Items in random order; a random free crew.',
    order: (waiting, rand) => { const a = [...waiting].sort(byArrival); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; },
    choose: (item, eligible, rand) => eligible[Math.floor(rand() * eligible.length)],
  },
  DHAFRA: {
    label: 'Dhafra Guard rules',
    describe: 'Items by priority index (computePriority), then earliest due time (dueFor), then arrival; crew from crewSuggestions (skill, shift and free slots as filters, then distance).',
    order: (waiting) => [...waiting].sort((a, b) => b.score - a.score || a.dueMs - b.dueMs || a.arrivalMs - b.arrivalMs),
    choose: (item, eligible, rand, sim) => {
      // Build the small state crewSuggestions reads, with the crew at its projected position.
      const s = {
        cases: [{ id: 'bench', zoneId: 'bench_zone', kind: item.kind }],
        zones: [{ id: 'bench_zone', centre: item.location }],
        crews: sim.crews.map((c) => ({ id: c.id, name: c.name, base: c.pos, capacity: c.capacity, skills: c.skills, onShift: onShiftAt(c, sim.t0, sim.t) })),
        tasks: sim.crews.flatMap((c) => Array.from({ length: c.active }, () => ({ crewId: c.id, status: 'assigned' }))),
      };
      const best = crewSuggestions(s, 'bench').find((x) => !x.blocked);
      return best ? eligible.find((c) => c.id === best.crew.id) : undefined;
    },
  },
};

// ---------- discrete-event simulator ----------

/**
 * Run one policy on one scenario. Pure: returns per-item outcomes and crew totals.
 * The random stream for RANDOM is seeded from the scenario seed.
 */
export function simulate(scn, policyName) {
  const policy = POLICIES[policyName];
  if (!policy) throw new Error(`Unknown policy ${policyName}`);
  const rand = mulberry32((scn.seed ^ 0x9e3779b9) >>> 0);
  const items = scn.items.map((it) => ({ ...it, crewId: null, assignedMs: null, onSiteMs: null, doneMs: null, km: 0 }));
  const crews = scn.crews.map((c, rosterIndex) => ({ ...c, rosterIndex, pos: c.base, queue: [], current: null, busyMs: 0, busyDay1Ms: 0, overtimeMs: 0, km: 0, maxActive: 0, get active() { return (this.current ? 1 : 0) + this.queue.length; } }));
  const sim = { crews, t0: scn.t0, t: scn.t0 };
  const waiting = [];
  const day1 = [scn.t0 + ASSUMPTIONS.dayShift[0] * H, scn.t0 + ASSUMPTIONS.dayShift[0] * H + DAY];

  const projected = (c) => (c.queue.length ? c.queue[c.queue.length - 1].location : c.current ? c.current.location : c.pos);
  const start = (c, it, t) => {
    const km = (distanceM(c.pos, it.location) * ASSUMPTIONS.detourFactor) / 1000;
    const travelMin = km < 0.01 ? 0 : travelEstimateMin(c.pos, it.location);
    it.onSiteMs = t + travelMin * MIN;
    it.endMs = it.onSiteMs + it.workMin * MIN;
    it.km = km;
    c.km += km;
    c.busyMs += it.endMs - t;
    c.busyDay1Ms += overlap(t, it.endMs, day1[0], day1[1]);
    c.overtimeMs += it.endMs - t - inShiftMs(c, scn.t0, t, it.endMs);
    c.current = it;
  };
  const finish = (c, t) => {
    const it = c.current;
    it.doneMs = t;
    c.pos = it.location;
    c.current = null;
    if (c.queue.length) start(c, c.queue.shift(), t);
  };
  const dispatchAt = (t) => {
    sim.t = t;
    for (const it of policy.order(waiting, rand)) {
      const eligible = crews.filter((c) => c.skills.includes(SKILL_FOR_KIND[it.kind]) && onShiftAt(c, scn.t0, t) && c.active < c.capacity);
      if (!eligible.length) continue;
      // Policies see the crew at its projected position (after its queued work).
      const view = eligible.map((c) => ({ id: c.id, rosterIndex: c.rosterIndex, active: c.active, pos: projected(c) }));
      sim.crews = crews.map((c) => ({ ...c, pos: projected(c), active: c.active }));
      const chosen = policy.choose(it, view, rand, sim);
      if (!chosen) continue;
      const c = crews.find((x) => x.id === chosen.id);
      it.crewId = c.id;
      it.assignedMs = t;
      waiting.splice(waiting.indexOf(it), 1);
      if (c.current) c.queue.push(it); else start(c, it, t);
      c.maxActive = Math.max(c.maxActive, c.active);
    }
  };

  const shiftStarts = [...new Set(crews.flatMap((c) => shiftWindows(c, scn.t0).map(([a]) => a)))].sort((a, b) => a - b);
  let next = 0;
  let t = scn.t0;
  for (;;) {
    const cands = [];
    if (next < items.length) cands.push(items[next].arrivalMs);
    for (const c of crews) if (c.current) cands.push(c.current.endMs);
    if (waiting.length) { const s = shiftStarts.find((x) => x > t); if (s != null) cands.push(s); }
    if (!cands.length) break;
    t = Math.min(...cands);
    if (t > scn.horizonMs) break;
    for (const c of crews) if (c.current && c.current.endMs === t) finish(c, t);
    while (next < items.length && items[next].arrivalMs === t) waiting.push(items[next++]);
    dispatchAt(t);
  }
  return {
    policy: policyName,
    items,
    crews: crews.map((c) => ({ id: c.id, capacity: c.capacity, maxActive: c.maxActive, km: c.km, busyMs: c.busyMs, busyDay1Ms: c.busyDay1Ms, overtimeMs: c.overtimeMs, shiftDay1Ms: inShiftMs(c, scn.t0, day1[0], day1[1]) })),
    horizonMs: scn.horizonMs,
  };
}

// ---------- metrics ----------

const mean = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);
/** Nearest-rank percentile. */
export function percentile(xs, p) {
  if (!xs.length) return null;
  const a = [...xs].sort((x, y) => x - y);
  return a[Math.min(a.length - 1, Math.max(0, Math.ceil((p / 100) * a.length) - 1))];
}

/** What each metric means and which direction is better. 'none' means no winner is declared. */
export const DISPATCH_METRICS = {
  meanResponseH: { label: 'Mean response time (h, report to crew on site)', better: 'lower' },
  p90ResponseH: { label: 'p90 response time (h)', better: 'lower' },
  meanResponseHighH: { label: 'Mean response, HIGH-priority items (h)', better: 'lower' },
  meanResponseSensitiveH: { label: 'Mean response, sensitive-habitat items (h)', better: 'lower' },
  missedDue: { label: 'Items missing their due time (count)', better: 'lower' },
  unhandled: { label: 'Items not finished within 48 h (count)', better: 'lower' },
  totalKm: { label: 'Total crew travel (km)', better: 'lower' },
  utilisation: { label: 'Crew utilisation, day 1 (busy share of shift)', better: 'none' },
  overtimeH: { label: 'Crew work outside shift hours (h)', better: 'lower' },
  sensitiveExposureH: { label: 'Sensitive-habitat exposure (item-hours)', better: 'lower' },
};

export function dispatchMetrics(run) {
  const done = run.items.filter((i) => i.doneMs != null && i.doneMs <= run.horizonMs);
  const reached = run.items.filter((i) => i.onSiteMs != null && i.onSiteMs <= run.horizonMs);
  const resp = (list) => list.map((i) => (i.onSiteMs - i.arrivalMs) / H);
  const shift = run.crews.reduce((s, c) => s + c.shiftDay1Ms, 0);
  return {
    meanResponseH: mean(resp(reached)),
    p90ResponseH: percentile(resp(reached), 90),
    meanResponseHighH: mean(resp(reached.filter((i) => i.band === 'HIGH'))),
    meanResponseSensitiveH: mean(resp(reached.filter((i) => i.sensitive))),
    missedDue: run.items.filter((i) => i.doneMs == null || i.doneMs > i.dueMs).length,
    unhandled: run.items.length - done.length,
    totalKm: run.crews.reduce((s, c) => s + c.km, 0),
    utilisation: shift ? run.crews.reduce((s, c) => s + c.busyDay1Ms, 0) / shift : null,
    overtimeH: run.crews.reduce((s, c) => s + c.overtimeMs, 0) / H,
    sensitiveExposureH: run.items.filter((i) => i.sensitive).reduce((s, i) => s + (Math.min(i.doneMs ?? run.horizonMs, run.horizonMs) - i.arrivalMs) / H, 0),
  };
}

// ---------- survey planning benchmark ----------

export const SURVEY_ASSUMPTIONS = {
  start: '2026-12-14T00:00:00+04:00',
  days: 14,
  slotsH: [7], // one planning round a day, at 07:00
  flightsPerSlot: 2, // flight budget per round, equal for both policies; the fleet agent also proposes at most two at a time
  reportedShare: 0.4, // share of new items that a member of the public reports (the rule can see these)
  packWearPerFlight: 0.1, // battery health points lost per flight on the pack used
  initialLastSurveyH: [0, 48], // hours since each zone's last survey at the start, drawn per seed
};

/** Items appear in each zone at a seeded rate that grows with public exposure. */
export function generateSurveyScenario(seed, fixture, opts = {}) {
  const A = { ...SURVEY_ASSUMPTIONS, ...opts };
  const rand = mulberry32((seed * 2654435761) >>> 0);
  const t0 = Date.parse(A.start);
  const end = t0 + A.days * DAY;
  const lastSurvey = Object.fromEntries(fixture.zones.filter((z) => !z.satelliteOnly).map((z) => [z.id, t0 - Math.round(between(rand, ...A.initialLastSurveyH) * 60) * MIN]));
  const items = [];
  for (const z of fixture.zones.filter((x) => !x.satelliteOnly)) {
    const perDay = (0.3 + 1.5 * (z.publicExposure ?? 0)) * between(rand, 0.7, 1.3);
    let t = t0;
    for (;;) {
      t += (-Math.log(1 - rand()) / perDay) * DAY; // Poisson arrivals
      if (t >= end) break;
      items.push({ zoneId: z.id, appearMs: Math.round(t), reported: rand() < A.reportedShare });
    }
  }
  items.sort((a, b) => a.appearMs - b.appearMs);
  items.forEach((it, i) => { it.id = `itm_${i + 1}`; });
  return { seed, t0, end, days: A.days, slotsH: A.slotsH, flightsPerSlot: A.flightsPerSlot, packWear: A.packWearPerFlight, zones: fixture.zones.filter((z) => !z.satelliteOnly), fleet: fixture.fleet, lastSurvey, items };
}

const clone = (x) => JSON.parse(JSON.stringify(x));

export const SURVEY_POLICIES = {
  ROUND_ROBIN: { label: 'Fixed round-robin', describe: 'Two zones a day in a fixed cycle through all six zones; drones in rotation among those allowed to fly (canFly).' },
  DHAFRA: { label: 'Dhafra Guard rule', describe: 'The fleet agent (survey in agent.js): zones not surveyed for 24 h; any zone at 72 h or more first, then busiest, then longest unsurveyed; the healthiest ready drone (healthOf). Takes at most the same two flights a day; flies fewer when fewer zones are stale.' },
};

/** Simulate N days of survey flights under one policy. */
export function simulateSurvey(scn, policyName) {
  if (!SURVEY_POLICIES[policyName]) throw new Error(`Unknown survey policy ${policyName}`);
  const fleet = clone(scn.fleet);
  for (const a of fleet.aircraft) if (a.status === 'CHARGING') a.status = 'READY'; // charged overnight
  const zones = scn.zones;
  const surveys = Object.fromEntries(zones.map((z) => [z.id, [scn.lastSurvey[z.id]]]));
  const found = new Map();
  const flights = [];
  const refused = [];
  let zonePtr = 0;
  let dronePtr = 0;
  const missions = zones.map((z) => ({ id: `init_${z.id}`, status: 'COMPLETED', target: { kind: 'zone', id: z.id }, completedAt: new Date(scn.lastSurvey[z.id]).toISOString() }));

  const fly = (zoneId, uav, t) => {
    const a = fleet.aircraft.find((x) => x.id === uav);
    const ok = canFly(fleet, uav);
    if (!ok.ok) { refused.push({ zoneId, uav, t, reason: ok.reason }); return; }
    const h = healthOf(fleet, a);
    flights.push({ zoneId, uav, t, batteryMin: h.batteryMin, hoursToService: h.hoursToService, state: h.state, risky: h.batteryMin < 70 || h.hoursToService <= 1 });
    a.flightHours = Math.round((a.flightHours + (AIRCRAFT_TYPES[a.type]?.sortieMin ?? 30) / 60) * 100) / 100;
    const pack = a.batteries.map((id) => fleet.batteries.find((b) => b.id === id)).filter(Boolean).sort((x, y) => y.health - x.health)[0];
    if (pack) pack.health = Math.round((pack.health - scn.packWear) * 100) / 100;
    surveys[zoneId].push(t);
    missions.push({ id: `m_${missions.length}`, status: 'COMPLETED', target: { kind: 'zone', id: zoneId }, completedAt: new Date(t).toISOString() });
    for (const it of scn.items) if (it.zoneId === zoneId && it.appearMs <= t && !found.has(it.id)) found.set(it.id, t);
  };

  for (let d = 0; d < scn.days; d++) {
    for (const hh of scn.slotsH) {
      const t = scn.t0 + d * DAY + hh * H;
      if (policyName === 'ROUND_ROBIN') {
        for (let k = 0; k < scn.flightsPerSlot; k++) {
          const flyable = fleet.aircraft.filter((a) => canFly(fleet, a.id).ok);
          if (!flyable.length) { refused.push({ zoneId: zones[zonePtr % zones.length].id, uav: null, t, reason: 'No drone can fly' }); zonePtr++; continue; }
          const a = flyable[dronePtr++ % flyable.length];
          fly(zones[zonePtr++ % zones.length].id, a.id, t);
        }
      } else {
        const open = scn.items.filter((it) => it.reported && it.appearMs <= t && !found.has(it.id));
        const s = { zones, fleet, missions, cases: [], observations: open.map((it) => ({ id: it.id, zoneId: it.zoneId, status: 'NEW', title: it.id })), detections: [] };
        const plans = survey(s, t).proposals.filter((p) => p.type === 'plan_survey');
        for (const p of plans.slice(0, scn.flightsPerSlot)) fly(p.zoneId, p.action.uav, t);
      }
    }
  }
  return { policy: policyName, surveys, found, flights, refused, fleet, end: scn.end, items: scn.items, t0: scn.t0 };
}

export const SURVEY_METRICS = {
  maxGapH: { label: 'Coverage gap: longest time any zone went unsurveyed (h)', better: 'lower' },
  meanGapBusiestH: { label: 'Mean gap between surveys, busiest zone (h)', better: 'lower' },
  meanDetectionDelayH: { label: 'Mean hours from an item appearing to a survey of its zone', better: 'lower' },
  flights: { label: 'Flights flown', better: 'none' },
  riskyFlights: { label: 'Flights on a pack under 70% health or within 1 h of service', better: 'lower' },
  meanBatteryAtTakeoff: { label: 'Mean weakest-pack health at take-off (%)', better: 'higher' },
  refusedFlights: { label: 'Planned flights refused (no drone allowed to fly)', better: 'lower' },
  topDroneShare: { label: 'Share of flights on the most-used drone', better: 'none' },
};

export function surveyMetrics(run) {
  const gaps = (times) => { const t = [...times, run.end].sort((a, b) => a - b); const g = []; for (let i = 1; i < t.length; i++) g.push((t[i] - t[i - 1]) / H); return g; };
  const all = Object.values(run.surveys).flatMap(gaps);
  const counts = {};
  for (const it of run.items) counts[it.zoneId] = (counts[it.zoneId] ?? 0) + 1;
  const busiest = Object.entries(counts).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0];
  const delays = run.items.map((it) => ((run.found.get(it.id) ?? run.end) - it.appearMs) / H);
  return {
    maxGapH: Math.max(...all),
    meanGapBusiestH: busiest ? mean(gaps(run.surveys[busiest])) : null,
    meanDetectionDelayH: mean(delays),
    flights: run.flights.length,
    riskyFlights: run.flights.filter((f) => f.risky).length,
    meanBatteryAtTakeoff: mean(run.flights.map((f) => f.batteryMin)),
    refusedFlights: run.refused.length,
    topDroneShare: run.flights.length ? Math.max(...Object.values(run.flights.reduce((m, f) => ({ ...m, [f.uav]: (m[f.uav] ?? 0) + 1 }), {}))) / run.flights.length : null,
  };
}

// ---------- statistics ----------

/** Mean, sample standard deviation and a normal-approximation 95% interval of the mean. Nulls are skipped. */
export function summarise(xs) {
  const v = xs.filter((x) => x != null && Number.isFinite(x));
  const n = v.length;
  if (!n) return { n: 0, mean: null, sd: null, ci95: [null, null] };
  const m = v.reduce((s, x) => s + x, 0) / n;
  const sd = n > 1 ? Math.sqrt(v.reduce((s, x) => s + (x - m) ** 2, 0) / (n - 1)) : 0;
  const half = 1.96 * (sd / Math.sqrt(n));
  return { n, mean: m, sd, ci95: [m - half, m + half] };
}

/**
 * Paired comparison of policy A against policy B over the same seeds.
 * wins = seeds where A is better, losses = where A is worse (ties within 1e-9).
 * The difference is A minus B; its interval is a normal approximation.
 */
export function compare(aVals, bVals, better) {
  let wins = 0, losses = 0, ties = 0;
  const diffs = [];
  for (let i = 0; i < aVals.length; i++) {
    const a = aVals[i], b = bVals[i];
    if (a == null || b == null) continue;
    diffs.push(a - b);
    if (Math.abs(a - b) < 1e-9) ties++;
    else if ((better === 'lower' && a < b) || (better === 'higher' && a > b)) wins++;
    else if (better !== 'none') losses++;
    else ties++;
  }
  return { wins, losses, ties, diff: summarise(diffs) };
}
