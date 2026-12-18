// Review assistant: grounded, rule-based insights for one observation. Every item says why.
// No language model; each rule reads the shared state and cites what it found.

import { byId, detectionsOf, caseOfObservation, caseKindOf, DUPLICATE_RADIUS_M } from './store.js';
import { distanceM } from './geo.js';

/** [{ tone: 'info'|'warn'|'good', title, why, action? }] for an observation. */
export function insightsFor(s, obs) {
  const out = [];
  if (!obs) return out;
  const dets = detectionsOf(s, obs.id);
  const asset = byId(s.assets, obs.evidenceAssetId);
  const kase = caseOfObservation(s, obs.id);
  const pending = dets.filter((d) => d.reviewStatus === 'unreviewed');

  // 1. Nearby reports of the same spot.
  const near = s.observations.filter((o) => o.id !== obs.id && o.zoneId === obs.zoneId && o.status !== 'REJECTED' && distanceM(o.location.coordinates, obs.location.coordinates) <= DUPLICATE_RADIUS_M);
  if (near.length) {
    const inCase = near.map((o) => caseOfObservation(s, o.id)).find(Boolean);
    out.push({ tone: 'warn', title: `${near.length} other report${near.length === 1 ? '' : 's'} within ${DUPLICATE_RADIUS_M} m`, why: `${near.map((o) => o.id).join(', ')} ${near.length === 1 ? 'is' : 'are'} in the same zone${inCase ? `; ${inCase.ref} is already open there` : ''}. Linking avoids sending two crews.`, action: inCase && !kase ? { label: `Link to ${inCase.ref}`, act: 'link', caseId: inCase.id } : null });
  }

  // 2. Location quality.
  if (obs.location.precision === 'zone_centre' || obs.location.uncertaintyM >= 300) {
    out.push({ tone: 'warn', title: 'Location is rough', why: `Only known to about ${obs.location.uncertaintyM} m (${String(obs.location.precision).replace(/_/g, ' ')}). Ask the crew to search the whole circle, or request a drone pass to pin it down.` });
  }

  // 3. Photo time against the reported time.
  if (asset?.takenAt) {
    const gapH = Math.abs(Date.parse(asset.takenAt) - Date.parse(obs.eventTime)) / 3600e3;
    if (gapH > 6) out.push({ tone: 'warn', title: 'Photo time does not match the report', why: `The photo says it was taken ${Math.round(gapH)} h away from the reported time. It may be an old photo.` });
    else out.push({ tone: 'good', title: 'Photo time matches the report', why: 'The capture time stored in the photo is close to the reported time.' });
  }
  if (!asset) out.push({ tone: 'warn', title: 'No photo', why: 'A report without a photo can still be real; check it with a drone pass or a crew visit before planning a clean-up.' });

  // 4. What the on-device detector and people have said.
  const model = dets.filter((d) => d.kind === 'model_output');
  if (asset && !model.length && obs.observationType !== 'surface_sheen' && !kase) {
    out.push({ tone: 'info', title: 'Not scanned by the detector yet', why: 'Run "Find objects" to get suggested regions. A person still decides on each one.', action: { label: 'Find objects', act: 'detect' } });
  }
  const modelPending = model.filter((d) => d.reviewStatus === 'unreviewed');
  if (modelPending.length) out.push({ tone: 'info', title: `${modelPending.length} detector suggestion${modelPending.length === 1 ? '' : 's'} to check`, why: `Strongest: ${modelPending.slice().sort((a, b) => b.score - a.score)[0].label.replace(/_/g, ' ')} (score ${modelPending.slice().sort((a, b) => b.score - a.score)[0].score}). Scores are not calibrated probabilities.` });

  // 5. Recommended next step.
  if (kase) out.push({ tone: 'good', title: `Already in ${kase.ref}`, why: 'Follow progress on the case page.', action: { label: 'Open case', act: 'go', href: `#/cases/${kase.id}` } });
  else if (obs.status === 'REJECTED') out.push({ tone: 'info', title: 'Rejected', why: obs.rejectReason ?? 'No action needed.' });
  else if (pending.length) out.push({ tone: 'info', title: `Next: review ${pending.length} region${pending.length === 1 ? '' : 's'}`, why: 'Keys: A accept, R reject, L relabel, J and K move between regions.' });
  else if (dets.length) {
    const kind = caseKindOf(obs);
    const kept = dets.filter((d) => ['accepted', 'relabelled', ...(kind === 'sampling' ? ['uncertain'] : [])].includes(d.reviewStatus)).length;
    out.push(kept
      ? { tone: 'good', title: kind === 'sampling' ? 'Ready for a water sampling case' : 'Ready to become a case', why: `${kept} region${kept === 1 ? '' : 's'} kept after review.`, action: { label: kind === 'sampling' ? 'Create sampling case' : 'Create case', act: 'create-case' } }
      : { tone: 'info', title: 'Nothing was kept', why: 'Every region was rejected. Reject the observation to close it.' });
  } else out.push({ tone: 'info', title: 'Next: mark what you see', why: 'Draw a box around the litter, or run the detector.' });
  return out;
}
