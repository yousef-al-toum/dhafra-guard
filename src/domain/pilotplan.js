// Pilot plan, Revision 2 (19 Dec 2026): the thermal-enabled initial fleet.
// One Mavic 3E, one Mavic 3T and 5 to 10 DJI Mini 3 patrol aircraft (8 is the reference pilot).
// Pure functions, no I/O. Every input carries a basis so a reader can tell a listed price from an
// assumption, a calculated value or a missing quote. All results are planning scenarios: no field
// savings have been measured and nothing here is a quotation or an approval.
// The earlier three-level model (economics.js) is kept as the historical baseline.

export const REVISION = { id: 'Rev 2', date: '2026-12-19', title: 'Thermal-enabled initial fleet' };

/** basis: 'listed' (a public listing, see source), 'assumption' (planning value), 'calculated', 'missing' (quote needed). */
export const INPUTS = Object.freeze({
  mavic3e: { label: 'DJI Mavic 3E', aed: 13545, basis: 'listed', source: 'DJI UAE store listing incl. VAT (S7); stock to confirm' },
  mavic3t: { label: 'DJI Mavic 3T', aed: 18585, low: 15900, basis: 'listed', source: 'DJI UAE store 18,585 (S29); Aerosmart 15,900 (S28); quote unconfirmed' },
  mini3: { label: 'DJI Mini 3 (RC-N1)', aed: 1600, low: 1000, basis: 'assumption', source: 'Budget 1,600; DJI UAE from 1,559.25, out of stock (S31); used 1,000 (S30)' },
  mini4pro: { label: 'DJI Mini 4 Pro', aed: 2399.25, basis: 'listed', source: 'Earlier benchmark (S8), comparison only' },
  enterpriseSpares: { label: 'Enterprise batteries, chargers, cases and spares', aed: 10000, basis: 'assumption' },
  miniSpares: { label: 'Patrol spares and batteries per Mini 3', aed: 500, basis: 'assumption' },
  rtk: { label: 'M3E RTK module', aed: 2500, basis: 'listed', source: 'Dealer list about 2,499 (S33)' },
  fieldDevice: { label: 'Android field device', aed: 1000, basis: 'assumption', qty: 4 },
  operatorIssue: { label: 'Operator certificate issue', aed: 5000, basis: 'listed', source: 'Cabinet Resolution 58 of 2024 fee annex (S19); applicability to confirm' },
  pilotCert: { label: 'Pilot certificate (5 years)', aed: 100, basis: 'listed', source: 'S19' },
  registration: { label: 'Aircraft registration', aed: 250, basis: 'listed', source: 'S19, aircraft up to 5 kg' },
  training: { label: 'Commercial pilot training', aed: 8500, basis: 'listed', source: 'Dubai course benchmark (S13); Abu Dhabi recognition to confirm' },
  software: { label: 'Integration, security hardening, thermal pipeline, onboarding', aed: 75000, basis: 'assumption' },
  contingencyPct: { label: 'Contingency', value: 0.15, basis: 'assumption' },
  hosting: { label: 'Secure hosting, storage, retention, backup', aed: 30000, basis: 'assumption' },
  support: { label: 'Software support and maintenance', aed: 30000, basis: 'assumption' },
  insurance: { label: 'Insurance per aircraft per year', aed: 1500, basis: 'missing', source: 'Placeholder; quote needed' },
  maintenancePct: { label: 'Maintenance and spares reserve (share of aircraft cost)', value: 0.10, basis: 'assumption' },
  dataPlan: { label: 'Operator data plan per month', aed: 168, basis: 'listed', source: 'du business data SIM 10 GB (S14)', qty: 4 },
  operatorRenewal: { label: 'Annual operator fee (if applicable)', aed: 5000, basis: 'listed', source: 'S19' },
  rtkCorrections: { label: 'RTK corrections', aed: 3000, basis: 'assumption' },
  reserve: { label: 'General operational reserve', aed: 6000, basis: 'assumption' },
  transportPerMission: { label: 'Field transport per mission', aed: 60, basis: 'assumption' },
  permitPerSubmission: { label: 'Operating permit per paid submission', aed: 1000, basis: 'listed', source: 'S19; grouping per submission to confirm with the authority' },
  staffHourAed: { label: 'Value of a staff hour', aed: 100, basis: 'assumption' },
});

export const OPERATING = Object.freeze({ operators: 4, weeks: 46, missionsPerYear: 690, staffHoursPerYear: 3220, requestsPerSubmission: 10, pilotMissions90d: 173 });
export const FLEETS = Object.freeze({ initial: 5, reference: 6, expanded: 10 }); // Mini 3 count beside 1 M3E + 1 M3T
export const PATROL_COMPARATOR_AED = 900; // hypothetical manual patrol, not a local tender rate

const sum = (xs) => xs.reduce((a, x) => a + x.aed, 0);
const ceilAed = (x) => Math.ceil(x - 1e-9);

/** Bare aircraft acquisition for 1 M3E + 1 M3T + n Mini 3. low: listed low / used prices. */
export function aircraftCost(minis, { low = false, m3e = 1, m3t = 1 } = {}) {
  const t = low ? INPUTS.mavic3t.low : INPUTS.mavic3t.aed;
  const m = low ? INPUTS.mini3.low : INPUTS.mini3.aed;
  return INPUTS.mavic3e.aed * m3e + t * m3t + m * minis;
}

/** Full scenario for 1 M3E + 1 M3T + n Mini 3. Rounding is for display only; totals are exact. */
export function fleetScenario(minis = FLEETS.reference, { requestsPerSubmission = OPERATING.requestsPerSubmission, missionsPerYear = OPERATING.missionsPerYear, m3e = 1, m3t = 1 } = {}) {
  const I = INPUTS, aircraft = minis + m3e + m3t;
  const acq = aircraftCost(minis, { m3e, m3t });
  const setupItems = [
    { label: 'Aircraft and standard controller kits', aed: acq, basis: 'calculated' },
    { label: I.enterpriseSpares.label, aed: I.enterpriseSpares.aed * (m3e + m3t) / 2, basis: I.enterpriseSpares.basis },
    { label: 'Patrol spares and batteries', aed: I.miniSpares.aed * minis, basis: 'assumption' },
    { label: I.rtk.label, aed: I.rtk.aed, basis: I.rtk.basis },
    { label: '4 Android field devices', aed: I.fieldDevice.aed * 4, basis: 'assumption' },
    { label: 'Operator issue fee', aed: I.operatorIssue.aed, basis: 'listed' },
    { label: '4 pilot certificates', aed: I.pilotCert.aed * OPERATING.operators, basis: 'listed' },
    { label: `Registration (${aircraft} aircraft)`, aed: I.registration.aed * aircraft, basis: 'listed' },
    { label: '4 training courses', aed: I.training.aed * OPERATING.operators, basis: 'listed' },
    { label: I.software.label, aed: I.software.aed, basis: 'assumption' },
  ];
  const subtotal = sum(setupItems);
  const contingency = ceilAed(subtotal * I.contingencyPct.value);
  const setup = subtotal + contingency;
  const fixedItems = [
    { label: I.hosting.label, aed: I.hosting.aed, basis: 'assumption' },
    { label: I.support.label, aed: I.support.aed, basis: 'assumption' },
    { label: 'Insurance placeholder', aed: I.insurance.aed * aircraft, basis: 'missing' },
    { label: 'Maintenance and spares reserve', aed: acq * I.maintenancePct.value, basis: 'calculated' },
    { label: 'Four operator data plans', aed: I.dataPlan.aed * 12 * 4, basis: 'listed' },
    { label: I.operatorRenewal.label, aed: I.operatorRenewal.aed, basis: 'listed' },
    { label: I.rtkCorrections.label, aed: I.rtkCorrections.aed, basis: 'assumption' },
    { label: I.reserve.label, aed: I.reserve.aed, basis: 'assumption' },
  ];
  const fixed = sum(fixedItems);
  const transport = I.transportPerMission.aed * missionsPerYear;
  const permits = I.permitPerSubmission.aed * Math.ceil(missionsPerYear / requestsPerSubmission);
  const annualCash = fixed + transport + permits;
  const staff = OPERATING.staffHoursPerYear * I.staffHourAed.aed;
  const tco3 = setup + 3 * (annualCash + staff);
  const n90 = OPERATING.pilotMissions90d;
  return {
    minis, aircraft, acquisition: acq, equipment: setupItems.slice(0, 5).reduce((a, x) => a + x.aed, 0),
    setupItems, subtotal, contingency, setup, fixedItems, fixed, transport, permits, annualCash, staff,
    firstYearCash: setup + annualCash, cash3: setup + 3 * annualCash, tco3, annualised: tco3 / 3,
    missionsPerYear, perMission: tco3 / 3 / missionsPerYear,
    envelope90: setup + fixed / 4 + n90 * I.transportPerMission.aed + Math.ceil(n90 / 10) * I.permitPerSubmission.aed,
  };
}

/** Software-first discovery alternative (no aircraft; existing authorised data). */
export const SOFTWARE_FIRST = Object.freeze({ setup: 31000, annualCash: 38700, staff: 52900, cases: 230 });
export function softwareFirst() {
  const S = SOFTWARE_FIRST;
  const tco3 = S.setup + 3 * (S.annualCash + S.staff);
  return { ...S, firstYearCash: S.setup + S.annualCash, cash3: S.setup + 3 * S.annualCash, tco3, annualised: tco3 / 3, perMission: tco3 / 3 / S.cases, envelope90: S.setup + S.annualCash / 4 };
}

/** Simple 3-year ROI if a verified share of missions each replaces one manual patrol. Not a forecast. */
export function patrolRoi(tco3, missionsPerYear, share, comparator = PATROL_COMPARATOR_AED) {
  const benefit3 = 3 * share * missionsPerYear * comparator;
  return { roi: (benefit3 - tco3) / tco3, breakEvenShare: tco3 / (3 * missionsPerYear * comparator) };
}

/** Existing-asset software offer: an illustrative supplier price, not a quote. */
export const SOFTWARE_OFFER = Object.freeze({ setup: 45000, annual: 48000, reviewHoursPerCase: 0.25, cases: 690 });
export function softwareOffer(hoursSavedPerCase) {
  const O = SOFTWARE_OFFER, h = INPUTS.staffHourAed.aed;
  const review = O.cases * O.reviewHoursPerCase * h;
  const annualised = O.annual + review + O.setup / 3;
  const benefit = O.cases * hoursSavedPerCase * h;
  const full3 = O.setup + 3 * (O.annual + review);
  return {
    review, annualised, full3, breakEvenHours: annualised / (O.cases * h), benefit, net: benefit - annualised,
    roi: (3 * benefit - full3) / full3, paybackYears: benefit - O.annual - review > 0 ? O.setup / (benefit - O.annual - review) : null,
  };
}
