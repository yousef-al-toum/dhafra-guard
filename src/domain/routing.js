// Responsible authority: which existing organisation would own an incident in a pilot, and why.
// This is a proposed routing for discussion, built from each organisation's published remit.
// None of these organisations is a partner, customer or endorser of Dhafra Guard, and nothing is sent to them.

import { byId, detectionsOf } from './store.js';

export const AUTHORITIES = {
  muni: { id: 'muni', name: 'Al Dhafra Region Municipality', remit: 'Public cleanliness of beaches, campsites and public land; inspection of illegal dumping.' },
  ead: { id: 'ead', name: 'Environment Agency – Abu Dhabi (EAD)', remit: 'Marine pollution, protected areas and wildlife; environmental inspection.' },
  waste: { id: 'waste', name: 'Waste collection services (Tadweer Group)', remit: 'Collection and disposal of waste; Tajmee\'e is rolling out collection across Al Dhafra.' },
};

export const ROUTING_NOTE = 'Proposed routing for a pilot. No agreement exists with any of these organisations and nothing is sent to them.';

const has = (labels, ...words) => labels.some((l) => words.some((w) => l.includes(w)));

/**
 * { lead, support: [...], why, note } for a case or an observation.
 * Rules, in order: pollution and wildlife go to EAD; sensitive habitat adds EAD; everything else is municipal cleanliness,
 * with collection by waste services.
 */
export function responsibleAuthority(s, { caseId = null, observationId = null } = {}) {
  const k = caseId ? byId(s.cases, caseId) : null;
  const obsIds = k ? k.observationIds : observationId ? [observationId] : [];
  const obs = obsIds.map((id) => byId(s.observations, id)).filter(Boolean);
  if (!obs.length) return null;
  const labels = obs.flatMap((o) => detectionsOf(s, o.id).filter((d) => d.reviewStatus !== 'rejected').map((d) => String(d.label ?? '')))
    .concat(obs.map((o) => String(o.observationType ?? '')));
  const zone = byId(s.zones, (k ?? obs[0]).zoneId);
  const sensitive = /mangrove|flats|reserve|protected/i.test(zone?.name ?? '') || (zone?.habitatSensitivity ?? 0) >= 0.7;

  let lead, support = [], why;
  if (has(labels, 'sheen', 'tar', 'oil')) {
    lead = 'ead'; support = ['muni'];
    why = 'Possible oil or tar is marine pollution: it needs sampling and an environmental assessment before any clean-up claim. The municipality clears the shore if it lands.';
  } else if (has(labels, 'dugong', 'oryx', 'turtle', 'bird')) {
    lead = 'ead'; support = [];
    why = 'Wildlife records and protected species are an environmental matter.';
  } else if (has(labels, 'construction', 'dump')) {
    lead = 'muni'; support = ['waste'];
    why = 'Construction debris points to illegal dumping: a municipal inspection, then removal.';
  } else {
    lead = 'muni'; support = ['waste'];
    why = 'Litter on a beach, campsite or public shore is public cleanliness. Waste services collect it.';
  }
  if (has(labels, 'net', 'drum') && lead !== 'ead' && !support.includes('ead')) {
    support.push('ead');
    why += has(labels, 'net') ? ' Lost nets trap marine animals, so EAD is informed.' : ' A drum may hold chemicals, so EAD is informed before handling.';
  }
  if (sensitive && lead !== 'ead' && !support.includes('ead')) {
    support.push('ead');
    why += ` ${zone.name} is sensitive habitat, so EAD is informed.`;
  }
  return { lead: AUTHORITIES[lead], support: support.map((x) => AUTHORITIES[x]), why, note: ROUTING_NOTE };
}
