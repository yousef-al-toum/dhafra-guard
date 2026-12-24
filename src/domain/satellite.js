// Satellite intelligence: what to do about a candidate area found in Sentinel-2 imagery.
// Deterministic rules, no language model: every recommendation lists the facts it used.
// The candidate areas themselves come from tools/satellite/pipeline.py (real public data, cached in data/satellite/).

import { byId, activeTasksOfCrew } from './store.js';
import { rankAircraft } from './intel.js';
import { distanceM } from './geo.js';

/** How an institution can run Dhafra Guard, smallest first. Grow only when results justify it. */
export const DEPLOYMENTS = Object.freeze({
  zero: {
    label: 'Zero aircraft', short: 'Zero',
    summary: 'Satellite analysis, public QR reports, phones and the crews you already have. No drones to buy or fly.',
    aircraft: false,
  },
  shared: {
    label: 'Shared drone service', short: 'Shared',
    summary: 'Everything in Zero, plus single inspection flights booked from an approved drone operator when a site needs a look from above.',
    aircraft: 'booked',
  },
  fleet: {
    label: 'Own starter fleet', short: 'Fleet',
    summary: 'Everything in Zero, plus your own trained pilots with 1 Mavic 3E, 1 Mavic 3T and 5 to 10 Mini 3 scouts.',
    aircraft: 'own',
  },
  regional: {
    label: 'Regional network', short: 'Regional',
    summary: 'Several operating areas, docks and specialist sensors, added once the starter fleet shows measured results.',
    aircraft: 'own',
  },
});
export const deploymentOf = (s) => (DEPLOYMENTS[s?.deployment] ? s.deployment : 'fleet');
export const usesAircraft = (s) => Boolean(DEPLOYMENTS[deploymentOf(s)].aircraft);

// Planning assumptions in AED, stated so a judge can change them. Staff hour from the cost model (AED 100).
export const COSTS = Object.freeze({
  staffHour: 100,
  vehicleTrip: 100,
  groundCheck: { staff: 2, hours: 2.5 }, // two people, travel and a walk round the site
  ownFlight: { staff: 2, hours: 2, wear: 60 }, // pilot and observer, battery and maintenance wear
  bookedFlight: 2000, // a single inspection booked from an approved operator; quote needed
  specialistVisit: { staff: 1, hours: 4 },
  lab: 750, // planning assumption for one sampling run; depends on the lab and the test
});
const groundCost = () => COSTS.groundCheck.staff * COSTS.groundCheck.hours * COSTS.staffHour + COSTS.vehicleTrip;
const ownFlightCost = () => COSTS.ownFlight.staff * COSTS.ownFlight.hours * COSTS.staffHour + COSTS.ownFlight.wear + COSTS.vehicleTrip;
const specialistCost = () => COSTS.specialistVisit.staff * COSTS.specialistVisit.hours * COSTS.staffHour + COSTS.vehicleTrip;

export const RESPONSES = Object.freeze({
  monitor: { label: 'Keep monitoring', verb: 'Watch the next satellite passes' },
  evidence: { label: 'Get more evidence first', verb: 'Wait for a second clear pass or a public report' },
  ground: { label: 'Send a ground team', verb: 'Assign the nearest free crew to check and act' },
  drone: { label: 'Prepare a drone inspection', verb: 'Draft a mission for human approval' },
  specialist: { label: 'Ask a specialist', verb: 'Route to the environment specialist' },
  lab: { label: 'Sensor or lab check', verb: 'Arrange sampling or a sensor reading' },
});

const fmtAed = (n) => `AED ${Math.round(n).toLocaleString('en-US')}`;

/** Nearest crew with spare capacity, with distance from its base. */
export function nearestFreeCrew(s, point) {
  const crews = (s.crews ?? []).map((c) => ({
    crew: c, km: c.base ? distanceM(c.base, point) / 1000 : null,
    free: (c.capacity ?? 1) - activeTasksOfCrew(s, c.id).length,
  }));
  const free = crews.filter((c) => c.free > 0 && c.km != null).sort((a, b) => a.km - b.km);
  return { best: free[0] ?? null, all: crews };
}

/**
 * Recommend the lowest-cost response that is good enough for this candidate.
 * @param s     app state (crews, fleet, deployment)
 * @param a     anomaly properties from anomalies.geojson (kind, confidence, severity, area_ha, centre, ...)
 * @param ctx   { regionKind: 'coast'|'mangrove'|'farms', now }
 * Returns { action, label, why[], facts[], costAed, alternatives[], human }
 */
export function recommendResponse(s, a, { regionKind = 'coast', now = new Date().toISOString() } = {}) {
  const mode = deploymentOf(s);
  const facts = [
    `${a.label}: ${a.index.toUpperCase()} ${a.baseline} in the previous passes, ${a.recent} now (change ${a.change > 0 ? '+' : ''}${a.change}).`,
    `${a.area_ha} ha; ${Math.round(a.persistence * 100)}% of the newest clear passes show it; ${a.z} times the normal pass-to-pass spread.`,
    `Confidence ${Math.round(a.confidence * 100)}% (${a.confidence_band}); ${a.obs_baseline} previous and ${a.obs_recent} newest clear observations.`,
  ];
  const why = [];
  const crew = nearestFreeCrew(s, a.centre).best;
  const alt = [];
  const ground = () => ({ action: 'ground', costAed: groundCost(), crew });
  let pick;

  // Drone option: only where the deployment has aircraft; own fleet ranks real aircraft records.
  let droneOpt = null;
  if (mode === 'fleet' || mode === 'regional') {
    const want = regionKind === 'mangrove' || a.kind === 'water_change' ? 'mapping' : 'rgb';
    const ranked = rankAircraft(s, want, { now });
    const ok = ranked.find((r) => r.ok);
    droneOpt = ok ? { action: 'drone', costAed: ownFlightCost(), aircraft: ok, want } : null;
    if (!ok) why.push('No aircraft is ready for this job right now.');
  } else if (mode === 'shared') {
    droneOpt = { action: 'drone', costAed: COSTS.bookedFlight, aircraft: null, booked: true };
  }

  if (a.kind === 'vegetation_gain') {
    pick = { action: 'monitor', costAed: 0 };
    why.push('New green cover is not a harm signal on its own; it is kept for the record.');
  } else if (a.confidence < 0.45) {
    pick = { action: a.severity >= 0.6 ? 'evidence' : 'monitor', costAed: 0 };
    why.push(`Confidence is low (${Math.round(a.confidence * 100)}%): sending people now would likely be a wasted trip.`);
    why.push('Sentinel-2 passes every 2 to 5 days; the area is re-scored automatically on the next clear pass.');
  } else if (regionKind === 'farms' && (a.kind === 'moisture_stress' || a.kind === 'vegetation_loss')) {
    pick = { action: 'lab', costAed: specialistCost() };
    why.push('Farm stress has several causes (irrigation, salinity, heat). A soil moisture and salinity reading on site separates them; satellite cannot.');
    alt.push({ action: 'ground', costAed: groundCost(), note: 'Quick visual check only; cannot measure salinity.' });
  } else if (regionKind === 'mangrove' && (a.kind === 'vegetation_loss' || a.kind === 'water_change')) {
    pick = { action: 'specialist', costAed: specialistCost() };
    why.push('Mangrove and tidal habitat: a specialist decides, and the visit must match low tide.');
    if (droneOpt) alt.push({ ...droneOpt, note: 'A mapping flight at low tide measures the affected edge without walking on the flats.' });
  } else if (a.kind === 'water_change') {
    pick = droneOpt ?? ground();
    why.push('Shoreline changes are best measured from above; tide may explain part of it, so compare at the same tide.');
  } else {
    // Surface disturbance or vegetation loss on accessible land: cheapest capable responder first.
    const big = a.area_ha >= 3;
    if (crew && (!big || !droneOpt)) {
      pick = ground();
      why.push(`${crew.crew.name} is free and ${crew.km.toFixed(1)} km away: a ground check costs about ${fmtAed(groundCost())} and can act on the spot.`);
      if (droneOpt) alt.push({ ...droneOpt, note: big ? 'Covers the whole area quickly.' : 'Not needed for an area this small and reachable.' });
    } else if (droneOpt) {
      pick = droneOpt;
      why.push(big ? `The area is large (${a.area_ha} ha): a short flight maps it before people are sent.` : 'No ground crew is free right now.');
      if (crew) alt.push({ ...ground(), note: 'Slower over a large area, but no flight permission needed.' });
    } else {
      pick = { action: 'evidence', costAed: 0 };
      why.push('No free crew and no aircraft in this deployment: queue it for the next available crew.');
    }
  }
  if (mode === 'zero' && ['drone'].includes(pick.action)) pick = ground();
  if (mode === 'zero') why.push('Zero-aircraft deployment: responses use satellite passes, reports and ground teams only.');
  if (pick.action === 'drone') {
    if (pick.booked) why.push(`Shared service: one booked inspection, planning assumption ${fmtAed(COSTS.bookedFlight)} until a quote is in hand.`);
    else if (pick.aircraft) why.push(`${pick.aircraft.id} (${pick.aircraft.short}) fits: ${pick.aircraft.reasons[0]}`);
  }
  if (a.kind === 'surface_disturbance') why.push('Satellite cannot tell dumped waste from earthworks or new tracks: treat it as unverified until someone looks.');

  const human = pick.action === 'drone'
    ? 'A person approves the mission; the flight needs a valid permission from the competent authority (simulated in this prototype).'
    : pick.action === 'ground' ? 'A controller confirms the assignment; the crew closes the loop with photos.'
      : pick.action === 'specialist' || pick.action === 'lab' ? 'The specialist decides what is done; nothing is closed without their finding.'
        : 'Nothing to approve; the system keeps watching.';
  return {
    action: pick.action, ...RESPONSES[pick.action], costAed: pick.costAed ?? 0, cost: pick.costAed ? fmtAed(pick.costAed) : 'No cost',
    crew: pick.crew ?? crew ?? null, aircraft: pick.aircraft ?? null, booked: Boolean(pick.booked), mode,
    why, facts, human,
    alternatives: alt.map((x) => ({ ...x, ...RESPONSES[x.action], cost: fmtAed(x.costAed) })),
  };
}

/** Plain-language provenance line for a satellite candidate. */
export function provenanceLine(manifest) {
  if (!manifest) return '';
  const b = manifest.baseline?.scenes ?? [];
  const r = manifest.recent?.scenes ?? [];
  const prev = manifest.previous_pass ?? b[b.length - 1]?.date;
  return `Sentinel-2 L2A, ${manifest.grid.res_m} m. Latest clear pass ${manifest.latest_acquisition}, compared with ${b.length} clear passes up to ${prev}${manifest.days_between != null ? ` (${manifest.days_between} days earlier)` : ''}.`;
}

/** Days between the latest acquisition and now. */
export const ageDays = (dateStr, now = new Date().toISOString()) => Math.max(0, Math.floor((Date.parse(now) - Date.parse(`${dateStr}T07:00:00Z`)) / 86400e3));

/** Zone for a satellite candidate: the nearest scenario zone within 4 km, else the region's own zone. */
export function zoneFor(s, centre, regionId) {
  const own = byId(s.zones, `zn_${regionId}`);
  let best = null;
  for (const z of s.zones ?? []) {
    if (!z.centre) continue;
    const d = distanceM(z.centre, centre);
    if (!best || d < best.d) best = { z, d };
  }
  if (best && best.d <= 4000) return best.z;
  return own ?? best?.z ?? null;
}
