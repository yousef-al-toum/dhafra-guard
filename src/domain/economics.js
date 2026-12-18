// Deployment economics for Dhafra Guard: a pure cost model for three deployment levels.
//
// API (no side effects, no I/O, safe in the browser and in Node):
//
//   costModel(inputs)            -> result for one scenario (see "Result" below)
//   sensitivity(inputs, ranges)  -> grid of cost per mission over missions per week and staff hours
//   LEVELS                       -> { 1: {...}, 2: {...}, 3: {...} } names, fleets and default inputs
//   PRICES                       -> every price the model uses, each with its basis and source
//   BASIS                        -> the four allowed basis values
//
// Inputs (all optional except level; defaults come from LEVELS[level].defaults and DEFAULTS):
//   level                    1 software-first (no aircraft), 2 controlled pilot, 3 regional hybrid
//   missionsPerWeek          field missions per week (level 1: crew checks; levels 2 and 3: drone missions)
//   staffHoursPerMission     staff hours per mission, all people on it, travel included
//   adminHoursPerWeek        review, dispatch and reporting hours per week
//   staffHourlyCostAed       value of one staff hour (planning assumption, AED 100)
//   swMaintenanceHoursPerMonth  contracted software upkeep hours per month
//   hosting                  'cloud' or 'onprem'
//   equipmentLifeYears       years over which CAPEX is spread (default 3)
//   operatingWeeksPerYear    weeks with field work (default 46: summer heat and wind days removed)
//   miniCount                Mini 4 Pro scouts at level 3 (5 to 10, default 6)
//   fleet                    optional { mavic3e, mini4pro } override at levels 2 and 3, for comparisons
//   cleanupsPerMission       verified clean-ups per mission, for cost per verified clean-up
//   baselinePatrolCostAed    cost of one manual shoreline patrol, for break-even (the user should set this)
//   patrolsReplacedPerMission  manual patrols one mission replaces (default 1)
//
// Result:
//   lineItems[]   { id, label, kind: 'capex'|'opex', qty, unitAed, amountAed|null, cash, basis, source, note }
//                 capex amounts are one-off totals; opex amounts are per year. amountAed is null when the
//                 basis is 'unknown'; unknown items are left out of every total and listed in `unknowns`.
//   capexAed, annualisedCapexAed (capex / equipmentLifeYears)
//   annualOpexAed { cash, staffTime, total }   staffTime is the value of staff hours, not new spending
//   annualCostAed (annualised capex + all opex), annualCashCostAed (without staff time)
//   missionsPerYear, costPerMissionAed, cashCostPerMissionAed, costPerVerifiedCleanupAed
//   breakEven     { missionsPerWeek, ... } or { missionsPerWeek: null, reason }
//   unknowns[]    labels of costs that could not be priced
//
// Rules this model keeps:
//   - Every line item carries a basis: 'list price' (with source URL and retrieval date), 'quote'
//     (there are none yet, so none is used), 'planning assumption' (with the reasoning in `note`), or 'unknown'.
//   - Staff time is a cost, never a saving. It is flagged cash: false because existing staff are reassigned,
//     not hired. Break-even compares costs per patrol; it is cash only if manual patrols actually stop.
//   - Thermal (Mavic 3T) and multispectral (Mavic 3M) aircraft are later options and are not costed here.

export const BASIS = Object.freeze(['list price', 'quote', 'planning assumption', 'unknown']);

const RETRIEVED = '2026-12-18';
const USD_TO_AED = 3.6725; // UAE dirham peg
const UAE_VAT = 0.05;

/** Every price used by the model. Prices are AED including 5% VAT unless the note says otherwise. */
export const PRICES = Object.freeze({
  mavic3e: {
    label: 'DJI Mavic 3 Enterprise (Universal Edition)', aed: 13545, basis: 'list price',
    source: { url: 'https://djistores.ae/product/dji-mavic-3-enterprise-universal-edition/', retrieved: RETRIEVED },
    note: 'UAE retailer list price incl. VAT. The page does not list box contents. Other UAE listings seen on the same day ranged from about AED 11,800 to 14,900.',
  },
  mini4pro: {
    label: 'DJI Mini 4 Pro (base kit, RC-N2 controller)', aed: 2399.25, basis: 'list price',
    source: { url: 'https://djistores.ae/product/dji-mini-4-pro/', retrieved: RETRIEVED },
    note: 'UAE retailer list price incl. VAT for the base variant (shown out of stock). The RC 2 variant is AED 2,799.30 and the Fly More Combo (RC 2) AED 3,228.75 on the same page. Our app needs the RC-N2 with a phone (DJI Mobile SDK V5).',
  },
  mavic3eBatteryKit: {
    label: 'Mavic 3 Enterprise battery kit (3 batteries and 100 W charging hub)', aed: 2399, basis: 'planning assumption',
    note: 'A UAE listing at AED 2,399 (gnss.ae) appeared in search results on 2026-12-18 but the page refused automated access, so the price is not verified.',
  },
  mini4proBattery: {
    label: 'Mini 4 Pro Intelligent Flight Battery', aed: Math.round(99 * USD_TO_AED * (1 + UAE_VAT)), basis: 'planning assumption',
    source: { url: 'https://store.dji.com/product/dji-mini-4-pro-intelligent-flight-battery', retrieved: RETRIEVED },
    note: 'DJI store list price is USD 99 (US region). Converted at the AED peg of 3.6725 plus 5% UAE VAT. No UAE price was found.',
  },
  mini4proCharging: {
    label: 'Mini 4 Pro two-way charging hub and 65 W charger', aed: 350, basis: 'planning assumption',
    note: 'No verified UAE price found. Set from typical DJI accessory pricing; replace with a quote.',
  },
  rcProEnterprise: {
    label: 'DJI RC Pro Enterprise controller', aed: 0, basis: 'planning assumption',
    note: 'Assumed to come with the Mavic 3 Enterprise package. The retailer page does not confirm box contents; check before purchase.',
  },
  rcN2: {
    label: 'DJI RC-N2 controller', aed: 0, basis: 'planning assumption',
    note: 'Assumed included in the Mini 4 Pro base kit (the Virgin Megastore UAE listing names the RC-N2 kit at AED 2,399). Not confirmed on the retailer page.',
  },
  pilotPhone: {
    label: 'Android phone for the RC-N2 and our app', aed: 1200, basis: 'planning assumption',
    note: 'Mid-range Android phone that runs DJI Mobile SDK V5 apps. No quote.',
  },
  supervisorTablet: {
    label: 'Supervisor tablet', aed: 1500, basis: 'planning assumption',
    note: 'One tablet for the console and the field app in the vehicle. Crews use the phones they already carry.',
  },
  fieldKit: {
    label: 'Field kit per aircraft (hard case, landing pad, filters, sun shade)', aed: 600, basis: 'planning assumption',
    note: 'Small items needed for coastal work in heat and sand. No quote.',
  },
  signage: {
    label: 'QR posters and weatherproof signs for public reports', aed: 1500, basis: 'planning assumption',
    note: 'About 30 printed A3 weatherproof signs at about AED 50 each.',
  },
  satellite: {
    label: 'Public satellite data (Sentinel-2, Sentinel-1)', aed: 0, basis: 'list price',
    source: { url: 'https://dataspace.copernicus.eu/', retrieved: RETRIEVED },
    note: 'Copernicus data is free and open. Commercial high-resolution imagery is not included.',
  },
  cloudHostingMonth: {
    label: 'Cloud hosting per month (server, storage, backup)', aed: { 1: 250, 2: 450, 3: 900 }, basis: 'planning assumption',
    note: 'Small virtual server plus image storage that grows with drone footage. Must use a UAE-hosted region if the authority requires data residency. No quote.',
  },
  onpremServer: {
    label: 'On-premise server with backup disks', aed: { 1: 9000, 2: 9000, 3: 14000 }, basis: 'planning assumption',
    note: 'Small rack or tower server inside the authority network; larger disks at level 3. No quote.',
  },
  onpremUpkeepYear: {
    label: 'On-premise power, disks and backup per year', aed: 1200, basis: 'planning assumption',
    note: 'Electricity, replacement disks and off-site backup media. IT staff time is in software maintenance.',
  },
  dataSimMonth: {
    label: 'Mobile data SIM per device per month', aed: 100, basis: 'planning assumption',
    note: 'Business mobile data plan for uploads from the field. No quote.',
  },
  developerHour: {
    label: 'Contracted software maintenance per hour', aed: 150, basis: 'planning assumption',
    note: 'Updates, security patches, DJI SDK and firmware changes, backups. No quote.',
  },
  pilotTraining: {
    label: 'Remote pilot course at a GCAA-accredited centre, per pilot', aed: 3000, basis: 'planning assumption',
    note: 'GCAA requires training at an accredited centre. No course price was found published; replace with a quote.',
  },
  pilotRefresher: {
    label: 'Annual refresher and procedures drill per pilot', aed: 1000, basis: 'planning assumption',
    note: 'Yearly recurrent training, emergency drills and new-firmware familiarisation.',
  },
  gcaaPilotCertificate: {
    label: 'GCAA drone pilot certificate, per pilot', aed: 100, basis: 'list price',
    source: { url: 'https://gulftoday.ae/news/2024/08/10/up-to-dhs10000-fees-for-17-types-of-drone-services-for-civilian-use', retrieved: RETRIEVED },
    note: 'Fee under Cabinet Decision No. 58 of 2024 as reported by Gulf Today: AED 100, renewed every 5 years. Official fee table not checked.',
  },
  gcaaOperatorAccreditation: {
    label: 'GCAA drone operator accreditation (commercial, government)', aed: 5000, basis: 'list price',
    source: { url: 'https://gulftoday.ae/news/2024/08/10/up-to-dhs10000-fees-for-17-types-of-drone-services-for-civilian-use', retrieved: RETRIEVED },
    note: 'Fee under Cabinet Decision No. 58 of 2024 as reported by Gulf Today: AED 5,000 on issuance and AED 5,000 each year on renewal. A government operator may be treated differently; confirm with GCAA.',
  },
  gcaaAircraftRegistration: {
    label: 'GCAA aircraft registration, per aircraft', aed: 250, basis: 'planning assumption',
    note: 'Copies of the 2024 fee table seen in search results show AED 250 for commercial or government aircraft up to 5 kg, but the official table was not checked.',
  },
  maintenanceRate: {
    label: 'Maintenance and repairs, share of aircraft and battery value per year', rate: 0.10, basis: 'planning assumption',
    note: 'Propellers, gimbal and arm repairs, cleaning after salt and sand exposure. No DJI Care Enterprise price was checked.',
  },
  insuranceHullRate: {
    label: 'Insurance, hull cover as share of aircraft value per year', rate: 0.05, basis: 'planning assumption',
    note: 'No insurer quote. Placeholder until a broker quotes.',
  },
  insuranceLiabilityYear: {
    label: 'Third-party liability insurance per year (fleet policy)', aed: 2500, basis: 'planning assumption',
    note: 'No insurer quote. Placeholder until a broker quotes.',
  },
  attritionRate: {
    label: 'Aircraft lost or written off per year, share of fleet', rate: 0.15, basis: 'planning assumption',
    note: 'Coastal wind, salt and water landings. Small scouts are the most likely losses.',
  },
});

/** Defaults shared by all levels. */
export const DEFAULTS = Object.freeze({
  staffHourlyCostAed: 100, // planning assumption: fully loaded value of one field staff hour; real pay scales unknown
  hosting: 'cloud',
  equipmentLifeYears: 3,
  operatingWeeksPerYear: 46,
  baselinePatrolCostAed: 900, // planning assumption: 2 staff x 4 h x AED 100 plus AED 100 vehicle use
  patrolsReplacedPerMission: 1,
});

export const LEVELS = Object.freeze({
  1: {
    name: 'Software-first', summary: 'Phones, QR posters, public satellite data and existing clean-up crews. No aircraft.',
    fleet: { mavic3e: 0, mini4pro: 0 }, pilots: 0, simDevices: 1,
    defaults: { missionsPerWeek: 5, staffHoursPerMission: 1.5, adminHoursPerWeek: 4, swMaintenanceHoursPerMonth: 12, cleanupsPerMission: 0.6 },
  },
  2: {
    name: 'Controlled pilot', summary: 'One Mavic 3 Enterprise and two Mini 4 Pro scouts at Al Mirfa, two trained pilots.',
    fleet: { mavic3e: 1, mini4pro: 2 }, pilots: 2, simDevices: 4,
    defaults: { missionsPerWeek: 6, staffHoursPerMission: 4, adminHoursPerWeek: 6, swMaintenanceHoursPerMonth: 16, cleanupsPerMission: 0.5 },
  },
  3: {
    name: 'Regional hybrid', summary: 'Two Mavic 3 Enterprise and five to ten Mini 4 Pro scouts across the Al Dhafra coast, four pilots.',
    fleet: { mavic3e: 2, mini4pro: 6 }, pilots: 4, simDevices: 7,
    defaults: { missionsPerWeek: 15, staffHoursPerMission: 4, adminHoursPerWeek: 10, swMaintenanceHoursPerMonth: 24, cleanupsPerMission: 0.5, miniCount: 6 },
  },
});

const round = (n) => (n == null ? null : Math.round(n));

function resolve(inputs = {}) {
  const level = Number(inputs.level);
  if (!LEVELS[level]) throw new Error(`level must be 1, 2 or 3 (got ${inputs.level})`);
  const L = LEVELS[level];
  const v = { ...DEFAULTS, ...L.defaults, ...Object.fromEntries(Object.entries(inputs).filter(([, x]) => x !== undefined)) };
  v.level = level;
  if (!['cloud', 'onprem'].includes(v.hosting)) throw new Error(`hosting must be 'cloud' or 'onprem' (got ${v.hosting})`);
  for (const k of ['missionsPerWeek', 'equipmentLifeYears', 'operatingWeeksPerYear']) {
    if (!(Number(v[k]) > 0)) throw new Error(`${k} must be a positive number`);
  }
  for (const k of ['staffHoursPerMission', 'adminHoursPerWeek', 'staffHourlyCostAed', 'swMaintenanceHoursPerMonth', 'cleanupsPerMission']) {
    if (!(Number(v[k]) >= 0)) throw new Error(`${k} must be zero or more`);
  }
  let fleet = { ...L.fleet };
  if (level === 3) {
    const m = Math.round(Number(v.miniCount ?? 6));
    if (m < 5 || m > 10) throw new Error('miniCount must be between 5 and 10 at level 3');
    fleet.mini4pro = v.miniCount = m;
  }
  if (inputs.fleet) {
    // For comparisons only, for example an all-enterprise fleet at level 3.
    if (level === 1) throw new Error('level 1 has no aircraft; a fleet cannot be set');
    const f = { mavic3e: inputs.fleet.mavic3e ?? 0, mini4pro: inputs.fleet.mini4pro ?? 0 };
    if (![f.mavic3e, f.mini4pro].every((n) => Number.isInteger(n) && n >= 0 && n <= 20) || f.mavic3e + f.mini4pro === 0) {
      throw new Error('fleet must hold whole numbers from 0 to 20 and at least one aircraft');
    }
    fleet = f;
    delete v.miniCount;
  }
  // At level 3 one extra SIM per two scouts beyond six (more phones in the field).
  const simDevices = L.simDevices + (level === 3 ? Math.max(0, Math.ceil((fleet.mini4pro - 6) / 2)) : 0);
  return { v, L, fleet, simDevices };
}

function item(id, kind, price, qty, unitAed, extra = {}) {
  const unknown = price.basis === 'unknown';
  return {
    id, kind, label: extra.label ?? price.label, qty, unitAed: unknown ? null : round(unitAed),
    amountAed: unknown ? null : round(qty * unitAed), cash: extra.cash ?? true,
    basis: price.basis, source: price.source ?? null, note: extra.note ?? price.note,
  };
}

const UNKNOWN_EAD = { label: 'EAD permission for flights over protected areas (for example Marawah)', basis: 'unknown', note: 'Environment Agency Abu Dhabi permission is required for protected areas. No fee or timeline is published.' };
const UNKNOWN_GCAA_OPS = { label: 'GCAA operational permission and security clearance for camera use', basis: 'unknown', note: 'Required per operation area. No fee found published; earlier planning notes cite about 14 working days to issue.' };

/** Build every line item for a resolved scenario. */
function buildLineItems({ v, L, fleet, simDevices }) {
  const P = PRICES;
  const items = [];
  const nM = fleet.mavic3e, nS = fleet.mini4pro, aircraft = nM + nS, pilots = L.pilots;
  const weeks = v.operatingWeeksPerYear;
  const missionsPerYear = v.missionsPerWeek * weeks;

  // CAPEX: equipment
  if (nM) items.push(item('aircraft-mavic3e', 'capex', P.mavic3e, nM, P.mavic3e.aed));
  if (nS) items.push(item('aircraft-mini4pro', 'capex', P.mini4pro, nS, P.mini4pro.aed));
  if (nM) items.push(item('batteries-mavic3e', 'capex', P.mavic3eBatteryKit, nM, P.mavic3eBatteryKit.aed, { note: `${P.mavic3eBatteryKit.note} One kit per Mavic gives 4 packs in rotation and covers its charger.` }));
  if (nS) items.push(item('batteries-mini4pro', 'capex', P.mini4proBattery, nS * 2, P.mini4proBattery.aed, { label: 'Spare Mini 4 Pro batteries (2 per scout)' }));
  if (nS) items.push(item('chargers-mini4pro', 'capex', P.mini4proCharging, nS, P.mini4proCharging.aed));
  if (nM) items.push(item('controller-mavic3e', 'capex', P.rcProEnterprise, nM, P.rcProEnterprise.aed));
  if (nS) items.push(item('controller-mini4pro', 'capex', P.rcN2, nS, P.rcN2.aed));
  if (pilots) items.push(item('phones-pilots', 'capex', P.pilotPhone, pilots, P.pilotPhone.aed, { note: `${P.pilotPhone.note} One per pilot; a pilot pairs it with whichever RC-N2 is flying.` }));
  items.push(item('tablet-supervisor', 'capex', P.supervisorTablet, 1, P.supervisorTablet.aed));
  if (aircraft) items.push(item('field-kit', 'capex', P.fieldKit, aircraft, P.fieldKit.aed));
  items.push(item('signage', 'capex', P.signage, 1, P.signage.aed));
  if (v.hosting === 'onprem') items.push(item('hosting-server', 'capex', P.onpremServer, 1, P.onpremServer.aed[v.level]));

  // CAPEX: training and permits (one-off)
  if (pilots) items.push(item('training-initial', 'capex', P.pilotTraining, pilots, P.pilotTraining.aed));
  else items.push(item('training-initial', 'capex', { ...P.pilotTraining, label: 'Crew and reviewer training on the app', basis: 'planning assumption' }, 1, 0, { note: 'No cash cost: a 2 hour session run by the team. The hours are in the first weeks of admin time.' }));
  if (pilots) items.push(item('permit-pilot-cert', 'capex', P.gcaaPilotCertificate, pilots, P.gcaaPilotCertificate.aed));
  if (aircraft) {
    items.push(item('permit-operator-issue', 'capex', P.gcaaOperatorAccreditation, 1, P.gcaaOperatorAccreditation.aed, { label: 'GCAA operator accreditation, issuance' }));
    items.push(item('permit-registration', 'capex', P.gcaaAircraftRegistration, aircraft, P.gcaaAircraftRegistration.aed));
    items.push(item('permit-gcaa-ops', 'capex', UNKNOWN_GCAA_OPS, 1, 0));
    items.push(item('permit-ead', 'capex', UNKNOWN_EAD, 1, 0));
  }

  // OPEX: per year
  items.push(item('data-satellite', 'opex', P.satellite, 1, 0));
  if (v.hosting === 'cloud') items.push(item('hosting', 'opex', P.cloudHostingMonth, 12, P.cloudHostingMonth.aed[v.level], { label: 'Cloud hosting (12 months)' }));
  else items.push(item('hosting', 'opex', P.onpremUpkeepYear, 1, P.onpremUpkeepYear.aed));
  items.push(item('connectivity', 'opex', P.dataSimMonth, simDevices * 12, P.dataSimMonth.aed, { label: `Mobile data, ${simDevices} device(s) x 12 months` }));
  items.push(item('software-maintenance', 'opex', P.developerHour, v.swMaintenanceHoursPerMonth * 12, P.developerHour.aed, { label: `Software maintenance, ${v.swMaintenanceHoursPerMonth} h per month` }));

  const staffBasis = { basis: 'planning assumption', note: `Valued at AED ${v.staffHourlyCostAed} per staff hour (planning assumption). Existing staff are reassigned, so this is staff time, not new spending.` };
  items.push(item('operator-time', 'opex', staffBasis, round(missionsPerYear * v.staffHoursPerMission), v.staffHourlyCostAed,
    { label: `${v.level === 1 ? 'Crew' : 'Pilot and observer'} time: ${missionsPerYear} missions x ${v.staffHoursPerMission} h`, cash: false }));
  items.push(item('admin-time', 'opex', staffBasis, round(weeks * v.adminHoursPerWeek), v.staffHourlyCostAed,
    { label: `Review and dispatch time: ${v.adminHoursPerWeek} h x ${weeks} weeks`, cash: false }));

  if (pilots) items.push(item('training-refresher', 'opex', P.pilotRefresher, pilots, P.pilotRefresher.aed));
  if (pilots) items.push(item('permit-pilot-renewal', 'opex', P.gcaaPilotCertificate, pilots, P.gcaaPilotCertificate.aed / 5, { label: 'GCAA pilot certificate renewal (1/5 per year)' }));
  if (aircraft) {
    const aircraftValue = nM * P.mavic3e.aed + nS * P.mini4pro.aed;
    const batteryValue = nM * P.mavic3eBatteryKit.aed + nS * 2 * P.mini4proBattery.aed;
    items.push(item('maintenance', 'opex', P.maintenanceRate, 1, (aircraftValue + batteryValue) * P.maintenanceRate.rate,
      { label: `Maintenance and repairs (${P.maintenanceRate.rate * 100}% of aircraft and battery value)` }));
    items.push(item('insurance-hull', 'opex', P.insuranceHullRate, 1, aircraftValue * P.insuranceHullRate.rate,
      { label: `Hull insurance (${P.insuranceHullRate.rate * 100}% of aircraft value)` }));
    items.push(item('insurance-liability', 'opex', P.insuranceLiabilityYear, 1, P.insuranceLiabilityYear.aed));
    items.push(item('permit-operator-renewal', 'opex', P.gcaaOperatorAccreditation, 1, P.gcaaOperatorAccreditation.aed, { label: 'GCAA operator accreditation, annual renewal' }));
    if (nM) items.push(item('replacement-batteries-mavic3e', 'opex', P.mavic3eBatteryKit, nM, P.mavic3eBatteryKit.aed / 3,
      { label: 'Replacement Mavic 3E battery (1 per aircraft per year)', note: `Packs lose capacity in heat. Unit is one third of the kit price. ${P.mavic3eBatteryKit.note}` }));
    if (nS) items.push(item('replacement-batteries-mini4pro', 'opex', P.mini4proBattery, nS, P.mini4proBattery.aed,
      { label: 'Replacement Mini 4 Pro battery (1 per scout per year)' }));
    items.push(item('replacement-attrition', 'opex', P.attritionRate, 1, aircraftValue * P.attritionRate.rate,
      { label: `Aircraft loss reserve (${P.attritionRate.rate * 100}% of aircraft value per year)` }));
  }
  return { items, missionsPerYear };
}

const sum = (arr) => arr.reduce((s, x) => s + (x.amountAed ?? 0), 0);

/** Cost model for one scenario. See the header for inputs and outputs. */
export function costModel(inputs) {
  const r = resolve(inputs);
  const { v, L } = r;
  const { items, missionsPerYear } = buildLineItems(r);
  const capexItems = items.filter((i) => i.kind === 'capex');
  const opexItems = items.filter((i) => i.kind === 'opex');
  const capexAed = sum(capexItems);
  const annualisedCapexAed = round(capexAed / v.equipmentLifeYears);
  const cash = sum(opexItems.filter((i) => i.cash));
  const staffTime = sum(opexItems.filter((i) => !i.cash));
  const annualOpexAed = { cash, staffTime, total: cash + staffTime };
  const annualCostAed = annualisedCapexAed + annualOpexAed.total;
  const annualCashCostAed = annualisedCapexAed + cash;
  const cleanupsPerYear = missionsPerYear * v.cleanupsPerMission;

  // Break-even against manual patrols: missions per week at which our cost per mission equals the cost of
  // the manual patrols one mission replaces. Only the mission staff time varies with missions in this model.
  const variablePerMission = v.staffHoursPerMission * v.staffHourlyCostAed;
  const fixedAnnual = annualCostAed - missionsPerYear * variablePerMission;
  const baselinePerMission = (v.baselinePatrolCostAed ?? 0) * v.patrolsReplacedPerMission;
  let breakEven;
  if (!(v.baselinePatrolCostAed > 0)) breakEven = { missionsPerWeek: null, reason: 'No manual patrol baseline cost was given.' };
  else if (baselinePerMission <= variablePerMission) breakEven = { missionsPerWeek: null, reason: 'Staff time per mission already costs as much as the manual patrols it replaces, so no mission rate breaks even.' };
  else {
    const m = fixedAnnual / (v.operatingWeeksPerYear * (baselinePerMission - variablePerMission));
    breakEven = {
      missionsPerWeek: Math.round(m * 10) / 10,
      baselinePatrolCostAed: v.baselinePatrolCostAed, patrolsReplacedPerMission: v.patrolsReplacedPerMission,
      note: 'Compares full cost per patrol, staff time included. It becomes a cash saving only if manual patrols actually stop.',
    };
  }

  return {
    level: v.level, levelName: L.name, summary: L.summary, fleet: { ...r.fleet }, pilots: L.pilots,
    inputs: v, lineItems: items,
    capexAed, annualisedCapexAed, annualOpexAed, annualCostAed, annualCashCostAed,
    missionsPerYear,
    costPerMissionAed: round(annualCostAed / missionsPerYear),
    cashCostPerMissionAed: round(annualCashCostAed / missionsPerYear),
    costPerVerifiedCleanupAed: cleanupsPerYear > 0 ? round(annualCostAed / cleanupsPerYear) : null,
    breakEven,
    unknowns: items.filter((i) => i.basis === 'unknown').map((i) => i.label),
  };
}

/** Cost per mission across missions per week and staff hours per mission (other inputs held). */
export function sensitivity(inputs, ranges = {}) {
  const base = resolve(inputs).v;
  const mw = ranges.missionsPerWeek ?? [0.5, 1, 2].map((f) => Math.max(1, Math.round(base.missionsPerWeek * f)));
  const sh = ranges.staffHoursPerMission ?? [base.staffHoursPerMission / 2, base.staffHoursPerMission, base.staffHoursPerMission * 1.5];
  const rows = [];
  for (const missionsPerWeek of mw) {
    for (const staffHoursPerMission of sh) {
      const r = costModel({ ...inputs, missionsPerWeek, staffHoursPerMission });
      rows.push({ missionsPerWeek, staffHoursPerMission, costPerMissionAed: r.costPerMissionAed, cashCostPerMissionAed: r.cashCostPerMissionAed, annualCostAed: r.annualCostAed });
    }
  }
  return rows;
}
