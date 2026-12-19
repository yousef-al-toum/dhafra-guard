// Aircraft types in the Dhafra Guard fleet plan. Reference pilot (plan Rev 2, 19 Dec 2026):
// one Mavic 3E for mapping, one Mavic 3T for thermal and wildlife work, and 5 to 10 DJI Mini 3
// for routine RGB patrols. Mavic 3M and Mini 4 Pro stay as profiles for comparison only.
// Figures come from the manufacturer specification pages (see `source`), copied
// into the founder's drone reference pack on 15 Dec 2026. Planning costs are
// planning figures, not quotations. Sortie times are conservative planning
// values below the advertised maximum flight time.

export const OPERATING_MAX_C = 40; // manufacturer operating ceiling; it matters in Al Dhafra summers

export const AIRCRAFT_TYPES = {
  mavic3e: {
    name: 'DJI Mavic 3E', short: 'Mavic 3E', tag: 'Survey', role: 'Precision survey and mapping', klass: 'Enterprise',
    weightG: 915, maxFlightMin: 45, sortieMin: 35, maxWindMs: 12, rgbMp: 20, thermal: null, multispectral: null,
    rtk: 'optional module', costAed: 11800,
    link: 'cloud', control: 'DJI RC Pro Enterprise with DJI Pilot 2, connected to our server through DJI Cloud API',
    sensors: ['4/3 CMOS wide camera, mechanical shutter', '12 MP tele camera, 56x hybrid zoom', 'Omnidirectional obstacle sensing'],
    uses: ['Clean Coast verification and mapping', 'Re-checks after clean-up', 'Measured areas with RTK'],
    source: 'https://enterprise.dji.com/mavic-3-enterprise/specs',
  },
  mavic3t: {
    name: 'DJI Mavic 3T', short: 'Mavic 3T', tag: 'Thermal', role: 'Thermal screening', klass: 'Enterprise',
    weightG: 920, maxFlightMin: 45, sortieMin: 35, maxWindMs: 12, rgbMp: 48, thermal: '640 x 512', multispectral: null,
    rtk: 'optional module', costAed: null,
    link: 'cloud', control: 'DJI RC Pro Enterprise with DJI Pilot 2, connected to our server through DJI Cloud API',
    sensors: ['640 x 512 thermal camera', '48 MP wide camera', '12 MP tele camera'],
    uses: ['Wildlife counts at dawn and dusk', 'Night checks', 'Specialist review only'],
    source: 'https://enterprise.dji.com/mavic-3-enterprise/specs',
  },
  mavic3m: {
    name: 'DJI Mavic 3M', short: 'Mavic 3M', role: 'Multispectral (farms)', klass: 'Enterprise',
    weightG: 951, maxFlightMin: 43, sortieMin: 33, maxWindMs: 12, rgbMp: 20, thermal: null, multispectral: '4 x 5 MP (G, R, RE, NIR)',
    rtk: 'supported', costAed: null,
    link: 'cloud-verify', control: 'DJI RC Pro Enterprise with DJI Pilot 2; Cloud API support to be confirmed per firmware',
    sensors: ['4 x 5 MP multispectral cameras', '20 MP RGB camera', 'Sunlight sensor on top'],
    uses: ['Farm vegetation indices with soil sensor ground truth', 'Never confirms water chemistry'],
    source: 'https://enterprise.dji.com/mavic-3-m/specs',
  },
  mini3: {
    name: 'DJI Mini 3', short: 'Mini 3', tag: 'Scout', role: 'Routine RGB patrol', klass: 'Consumer',
    weightG: 248, maxFlightMin: 38, sortieMin: 28, maxWindMs: 10.7, rgbMp: 48, thermal: null, multispectral: null,
    rtk: null, costAed: 1600,
    link: 'msdk', control: 'DJI RC-N1 with an Android phone running our app on DJI Mobile SDK V5 (no DJI cloud API for this model)',
    sensors: ['1/1.3-inch 48 MP camera, 4K video', '3-axis gimbal', 'Downward vision only: no forward or side obstacle sensing'],
    uses: ['Routine beach patrols over open, approved areas', 'First look at reports and litter hot spots'],
    limits: ['No obstacle avoidance ahead or to the sides: open areas only, with a person supervising', 'No thermal, no RTK'],
    source: 'https://www.dji.com/mini-3/specs',
  },
  mini4pro: {
    name: 'DJI Mini 4 Pro', short: 'Mini 4 Pro', role: 'Scout', klass: 'Consumer',
    weightG: 249, maxFlightMin: 34, sortieMin: 25, maxWindMs: 10.7, rgbMp: 48, thermal: null, multispectral: null,
    rtk: null, costAed: 2700,
    link: 'msdk', control: 'DJI RC-N2 with an Android phone running our app on DJI Mobile SDK V5 (no DJI cloud API for this model)',
    sensors: ['1/1.3-inch 48 MP camera', 'Omnidirectional obstacle sensing'],
    uses: ['First look at reports and litter hot spots', 'Quick RGB screening'],
    source: 'https://www.dji.com/mini-4-pro/specs',
  },
};

/** What each connection path lets the command centre do. Operators always keep flight authority. */
export const LINKS = {
  cloud: { label: 'DJI Cloud API', live: ['Telemetry', 'Live video', 'Media upload', 'Health alerts', 'Flight-area sync'], remote: 'Remote control session through the pilot, who can take over at any time' },
  'cloud-verify': { label: 'DJI Cloud API (to confirm)', live: ['Telemetry', 'Media upload'], remote: 'To be confirmed for this model and firmware' },
  msdk: { label: 'DJI Mobile SDK V5', live: ['Telemetry and media through our phone app'], remote: 'Virtual sticks in our phone app only, with the RC-N2 in the pilot’s hands' },
};

export const typeOf = (aircraft) => AIRCRAFT_TYPES[aircraft?.type] ?? null;

/** Can the type fly in these conditions? Returns a list of plain reasons, empty when fine. */
export function weatherLimits(type, { windMs, gustMs, tempC } = {}) {
  const t = AIRCRAFT_TYPES[type];
  if (!t) return [];
  const out = [];
  const w = Math.max(windMs ?? 0, gustMs ?? 0);
  if (w > t.maxWindMs) out.push(`Wind ${w} m/s is above the ${t.short} limit of ${t.maxWindMs} m/s.`);
  if (tempC != null && tempC > OPERATING_MAX_C) out.push(`${tempC} °C is above the ${OPERATING_MAX_C} °C operating ceiling.`);
  return out;
}
