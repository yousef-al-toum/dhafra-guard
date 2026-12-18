// Transparent priority index for clean-up cases.
//
// This is a weighted, rule-based index from 0 to 100. It is NOT a calibrated
// risk probability. Every factor reports its input, its normalised value
// (0 to 1), its weight, its contribution and where the input came from.

export const PRIORITY_WEIGHTS = {
  extent: 25,
  publicExposure: 20,
  habitatSensitivity: 20,
  evidenceQuality: 15,
  recurrence: 10,
  accessWindow: 10,
};

export const BANDS = [
  { min: 70, band: 'HIGH', label: 'High' },
  { min: 45, band: 'MEDIUM', label: 'Medium' },
  { min: 0, band: 'LOW', label: 'Low' },
];

// How much a source mode is trusted as evidence for triage.
const EVIDENCE_QUALITY_BY_MODE = {
  measured: 1,
  human_annotation: 0.9,
  replayed: 0.75,
  published: 0.7,
  model_output: 0.6,
  synthetic: 0.5,
  forecast: 0.4,
  proposed: 0.3,
};

const AMOUNT_TEXT = { unsure: 'not sure', few: 'a few items', '1-3': '1 to 3 bags', '3-10': '3 to 10 bags', '10+': 'more than 10 bags' };
const clamp01 = (n) => Math.max(0, Math.min(1, n));
const DAY_MS = 86400000;

/**
 * @param {object} input
 * @param {object[]} input.acceptedDetections   accepted detections across linked observations
 * @param {object[]} input.assetsById           map of asset id -> asset (for box area)
 * @param {object}   input.zone                 zone record
 * @param {string}   input.sourceMode           best (most trustworthy) source mode of linked observations
 * @param {object[]} input.history              closed historical cases
 * @param {object|null} input.accessWindow      { closesInHours, sourceId }, hours counted from `now` (negative once closed)
 * @param {string}   input.now                  ISO time
 */
export function computePriority(input) {
  const { acceptedDetections, zone, sourceMode, history, accessWindow, now } = input;

  // Extent: estimated from accepted annotation count and box area (image fraction).
  const count = acceptedDetections.length;
  const areaFraction = acceptedDetections.reduce((sum, d) => sum + (d.areaFraction ?? 0), 0);
  const extentValue = clamp01(0.6 * clamp01(count / 4) + 0.4 * clamp01(areaFraction / 0.06));

  const exposureValue = clamp01(zone?.publicExposure ?? 0);
  const sensitivityValue = clamp01(zone?.habitatSensitivity ?? 0);
  const evidenceValue = EVIDENCE_QUALITY_BY_MODE[sourceMode] ?? 0.3;

  const nowMs = Date.parse(now);
  const recent = history.filter(
    (h) => h.zoneId === zone?.id && nowMs - Date.parse(h.closedAt) <= 90 * DAY_MS && nowMs >= Date.parse(h.closedAt),
  ).length;
  const recurrenceValue = clamp01(recent / 3);

  let accessValue = 0;
  const windowOpen = accessWindow && Number.isFinite(accessWindow.closesInHours) && accessWindow.closesInHours > 0;
  if (windowOpen) {
    // Closing within 6h scores 1, 72h or more scores 0. A window that has already closed adds no urgency.
    accessValue = clamp01((72 - accessWindow.closesInHours) / (72 - 6));
  }

  const factors = [
    {
      key: 'extent',
      label: 'Estimated extent',
      input: acceptedDetections.some((d) => d.kind === 'report_confirmation')
        ? `Reporter's estimate: ${AMOUNT_TEXT[acceptedDetections.find((d) => d.kind === 'report_confirmation').reporterAmount] ?? 'not sure'}`
        : `${count} accepted annotation${count === 1 ? '' : 's'}, ${(areaFraction * 100).toFixed(1)}% of image`,
      value: extentValue,
      mode: 'human_annotation',
      note: 'Estimated from reviewed boxes, not a measured quantity.',
    },
    {
      key: 'publicExposure',
      label: 'Public exposure',
      input: zone ? `${zone.name}: ${exposureValue.toFixed(2)}` : 'Unknown zone',
      value: exposureValue,
      mode: 'proposed',
      note: 'Scenario assumption pending public GIS verification.',
    },
    {
      key: 'habitatSensitivity',
      label: 'Habitat sensitivity',
      input: zone ? `${zone.name}: ${sensitivityValue.toFixed(2)}` : 'Unknown zone',
      value: sensitivityValue,
      mode: 'proposed',
      note: 'Scenario assumption pending public GIS verification.',
    },
    {
      key: 'evidenceQuality',
      label: 'Evidence quality',
      input: `Best source mode: ${sourceMode ?? 'unknown'}`,
      value: evidenceValue,
      mode: sourceMode ?? 'unknown',
      note: 'Synthetic or forecast evidence lowers this factor on purpose.',
    },
    {
      key: 'recurrence',
      label: 'Recurrence (90 days)',
      input: `${recent} closed case${recent === 1 ? '' : 's'} in this zone`,
      value: recurrenceValue,
      mode: 'synthetic',
      note: 'From fictional scenario history.',
    },
    {
      key: 'accessWindow',
      label: 'Access window',
      input: !accessWindow ? 'No window data'
        : windowOpen ? `Scenario window: ${accessWindow.closesInHours} h left`
        : 'Scenario window already closed',
      value: accessValue,
      mode: accessWindow ? 'forecast' : 'missing',
      note: 'Illustrative access window, not an official tide prediction.',
    },
  ].map((f) => {
    const weight = PRIORITY_WEIGHTS[f.key];
    return { ...f, weight, contribution: Math.round(f.value * weight * 10) / 10 };
  });

  const score = Math.round(factors.reduce((s, f) => s + f.contribution, 0));
  const { band, label } = BANDS.find((b) => score >= b.min);
  const top = [...factors].sort((a, b) => b.contribution - a.contribution).slice(0, 2);
  const explanation = `${label} priority (${score}/100), driven mostly by ${top[0].label.toLowerCase()} and ${top[1].label.toLowerCase()}.`;

  return { score, band, bandLabel: label, factors, explanation, computedAt: now, method: 'weighted-index-v1' };
}
