// Operations agent: grounded, rule-based. It reads the shared state and proposes the next step for
// each piece of work. It never acts on its own authority: a proposal runs as a normal action of the
// signed-in person, through the same permission checks and the same audit log as a click.
// No language model. Every proposal cites the records and numbers it rests on.

import { byId, caseOfObservation, detectionsOf, crewSuggestions, taskOfCase } from './store.js';
import { can } from './permissions.js';
import { healthOf } from './fleet.js';
import { AIRCRAFT_TYPES } from './aircraft.js';
import { dueStatus } from './attention.js';
import { REGISTRY } from './missionauth.js';

/** The agents and what each watches. */
export const AGENTS = [
  { id: 'vision', name: 'Vision agent', watches: 'Drone captures and Smart Vision finds waiting for a person' },
  { id: 'triage', name: 'Triage agent', watches: 'Reviewed captures with no case, and cases waiting for a priority' },
  { id: 'dispatch', name: 'Dispatch agent', watches: 'Prioritised cases with no crew' },
  { id: 'verify', name: 'Verify agent', watches: 'Finished field work waiting for a drone re-check' },
  { id: 'fleet', name: 'Fleet agent', watches: 'Drone health, service hours and blocked missions' },
  { id: 'sla', name: 'Deadline agent', watches: 'Cases close to or past their due time' },
];

/** Action types the agent may run, with what it costs to get one wrong. */
export const POLICY_TYPES = {
  open_case: { label: 'Open a case', risk: 'low', undo: 'A controller can cancel the case.' },
  confirm_priority: { label: 'Confirm priority', risk: 'low', undo: 'The priority can be overridden with a reason.' },
  assign_crew: { label: 'Send a crew', risk: 'medium', undo: 'People travel, so a person approves this by default.' },
  drone_recheck: { label: 'Drone re-check', risk: 'low', undo: 'Adds a picture only. Closing still needs a person.' },
  plan_survey: { label: 'Plan a survey flight', risk: 'low', undo: 'A planned flight can be cancelled before take-off.' },
};

/** Autonomy levels, lowest first. 'auto' still waits out a countdown that a person can stop. */
export const LEVELS = ['off', 'ask', 'auto'];
export const LEVEL_LABEL = { off: 'Off', ask: 'Ask me', auto: 'Auto' };
export const DEFAULT_POLICY = { open_case: 'auto', confirm_priority: 'auto', assign_crew: 'ask', drone_recheck: 'auto', plan_survey: 'ask' };

const ACTIVE = ['CONFIRMED', 'PRIORITISED', 'ASSIGNED', 'IN_PROGRESS', 'AWAITING_VERIFICATION'];

function zoneName(s, id) { return byId(s.zones, id)?.name ?? id; }

/** Guardrails the dial cannot lower: some work always goes to a person. */
export function guardrail(s, p) {
  const zone = byId(s.zones, p.zoneId);
  if (p.type === 'assign_crew' && p.band === 'HIGH') return 'High priority: a person picks the crew.';
  if (p.type === 'assign_crew' && (zone?.habitatSensitivity ?? 0) >= 0.7) return 'Sensitive habitat: a person approves crews here.';
  if (p.type === 'assign_crew' && p.kind === 'sampling') return 'Possible oil: a person starts the sampling response.';
  // Satellite candidates are suspected change, never a confirmed incident: a person opens and prioritises the case.
  const fromSat = (oid) => byId(s.observations, oid)?.sourceId === 'src_sentinel2';
  if (p.type === 'open_case' && fromSat(p.action?.observationId)) return 'Satellite candidate: a person decides whether it becomes a case.';
  if (p.type === 'confirm_priority' && (byId(s.cases, p.action?.caseId)?.observationIds ?? []).some(fromSat)) return 'Satellite candidate: a person confirms the priority.';
  if (p.type === 'plan_survey' && (zone?.habitatSensitivity ?? 0) >= 0.7) return 'Sensitive habitat: a person approves flights here, to limit disturbance to wildlife.';
  return null;
}

/**
 * Everything the agents see right now. Returns { proposals, notes, counts }.
 * A proposal: { id, agent, type, title, ref, zoneId, evidence[], action, options[], baseline, band, kind }.
 * A note is information only (the agent cannot act on it): { id, agent, tone, title, evidence[], href }.
 */
export function survey(s, nowMs = Date.now()) {
  const proposals = [];
  const notes = [];

  // Vision: finds waiting for a person. Uncalibrated scores never confirm themselves.
  const waiting = s.observations.filter((o) => o.status === 'NEW' && detectionsOf(s, o.id).some((d) => d.reviewStatus === 'unreviewed'));
  if (waiting.length) {
    const regions = waiting.reduce((n, o) => n + detectionsOf(s, o.id).filter((d) => d.reviewStatus === 'unreviewed').length, 0);
    notes.push({
      id: 'vision:review', agent: 'vision', tone: 'person', title: `${waiting.length} capture${waiting.length === 1 ? '' : 's'} with ${regions} region${regions === 1 ? '' : 's'} wait for a reviewer`,
      evidence: [
        `Captures: ${waiting.slice(0, 3).map((o) => o.title).join('; ')}${waiting.length > 3 ? `; and ${waiting.length - 3} more` : ''}.`,
        'The detector is not calibrated for this coast yet, so a person confirms each region. This rule cannot be switched off.',
      ],
      href: `#/observations/${waiting[0].id}`,
    });
  }

  // Triage: reviewed captures with something accepted and no case.
  for (const o of s.observations) {
    if (o.status === 'REJECTED' || caseOfObservation(s, o.id)) continue;
    const dets = detectionsOf(s, o.id);
    if (!dets.length || dets.some((d) => d.reviewStatus === 'unreviewed')) continue;
    const kept = dets.filter((d) => ['accepted', 'corrected'].includes(d.reviewStatus));
    if (!kept.length) continue;
    proposals.push({
      id: `open_case:${o.id}`, agent: 'triage', type: 'open_case', ref: o.title, zoneId: o.zoneId,
      title: `Open a case: ${o.title}`,
      evidence: [`${kept.length} of ${dets.length} region${dets.length === 1 ? '' : 's'} accepted by a reviewer.`, 'No open case covers this capture.'],
      action: { type: 'CREATE_CASE', observationId: o.id },
      options: [{ id: 'run', label: 'Open the case', recommended: true }],
      baseline: 'No action: the find stays in the review list and no crew can be sent.',
    });
  }

  for (const k of s.cases) {
    if (!ACTIVE.includes(k.status)) continue;
    const band = k.priority?.override?.band ?? k.priority?.band ?? null;
    // Triage: confirm the computed priority so the case can be dispatched.
    if (k.status === 'CONFIRMED') {
      proposals.push({
        id: `confirm_priority:${k.id}`, agent: 'triage', type: 'confirm_priority', ref: k.ref, zoneId: k.zoneId, band, kind: k.kind,
        title: `Confirm ${k.ref} priority${band ? ` as ${band.toLowerCase()}` : ''}`,
        evidence: [k.priority ? `Priority index ${k.priority.score} from the explained rules (size, place, wildlife, tide).` : 'Priority will be computed from the accepted regions.', `Zone: ${zoneName(s, k.zoneId)}.`],
        action: { type: 'CONFIRM_PRIORITY', caseId: k.id },
        options: [{ id: 'run', label: 'Confirm the priority', recommended: true }],
        baseline: 'No action: the case cannot be dispatched until a priority is set.',
      });
    }
    // Dispatch: best crew by skill, shift, capacity and distance.
    if (k.status === 'PRIORITISED' && !k.taskId) {
      const sugg = crewSuggestions(s, k.id);
      const ok = sugg.filter((x) => !x.blocked);
      const due = dueStatus(k, nowMs);
      if (ok.length) {
        const best = ok[0];
        proposals.push({
          id: `assign_crew:${k.id}`, agent: 'dispatch', type: 'assign_crew', ref: k.ref, zoneId: k.zoneId, band, kind: k.kind,
          title: `Send ${best.crew.name} to ${k.ref}`,
          evidence: [
            `${best.crew.name}: ${best.free} of ${best.crew.capacity} slots free, ${(best.metres / 1000).toFixed(1)} km from ${zoneName(s, k.zoneId)}.`,
            `${band ? band[0] + band.slice(1).toLowerCase() : 'Unset'} priority. ${due.text}${k.dueReason ? ` (${k.dueReason})` : ''}.`,
            ...sugg.filter((x) => x.crew.id !== best.crew.id).slice(0, 2).map((x) => `${x.crew.name}: ${x.blocked ?? `${(x.metres / 1000).toFixed(1)} km away`}.`),
          ],
          action: { type: 'ASSIGN_CREW', caseId: k.id, crewId: best.crew.id },
          options: ok.slice(0, 3).map((x, i) => ({ id: x.crew.id, label: x.crew.name, recommended: i === 0, detail: `${(x.metres / 1000).toFixed(1)} km, ${x.free} free`, action: { type: 'ASSIGN_CREW', caseId: k.id, crewId: x.crew.id } })),
          baseline: `No action: ${k.ref} waits. ${due.state === 'overdue' ? 'It is already overdue.' : `It is ${due.text.toLowerCase()}.`}`,
        });
      } else {
        notes.push({ id: `dispatch:none:${k.id}`, agent: 'dispatch', tone: 'warn', title: `No crew free for ${k.ref}`, evidence: sugg.map((x) => `${x.crew.name}: ${x.blocked}.`), href: `#/cases/${k.id}` });
      }
    }
    // Verify: field work done, ask the drone for a picture from the same angle.
    if (k.status === 'AWAITING_VERIFICATION' && !(k.recheckAssetIds ?? []).length && s.deployment !== 'zero') {
      const obs = byId(s.observations, k.observationIds[0]);
      const before = byId(s.assets, obs?.evidenceAssetId);
      const task = taskOfCase(s, k.id);
      if (before?.afterSrc) {
        proposals.push({
          id: `drone_recheck:${k.id}`, agent: 'verify', type: 'drone_recheck', ref: k.ref, zoneId: k.zoneId, band, kind: k.kind,
          title: `Fly a drone re-check over ${k.ref}`,
          evidence: [`The crew finished${task?.afterAssetIds?.length ? ` and attached ${task.afterAssetIds.length} photo${task.afterAssetIds.length === 1 ? '' : 's'}` : ''}.`, `Same feed and angle as the first capture (${before.feed ?? 'aerial'}).`],
          action: { type: 'REQUEST_DRONE_RECHECK', caseId: k.id },
          options: [{ id: 'run', label: 'Fly the re-check', recommended: true }],
          baseline: 'No action: a reviewer verifies from the crew photo alone.',
        });
      }
      notes.push({ id: `verify:close:${k.id}`, agent: 'verify', tone: 'person', title: `${k.ref} is ready for a person to verify and close`, evidence: ['Closing a case always needs a reviewer or controller.'], href: `#/cases/${k.id}` });
    }
    // Deadlines.
    const d = dueStatus(k, nowMs);
    if (d.state === 'overdue' || d.state === 'soon') {
      notes.push({ id: `sla:${k.id}`, agent: 'sla', tone: d.state === 'overdue' ? 'bad' : 'warn', title: `${k.ref} ${d.text.toLowerCase()}`, evidence: [`Status: ${k.status.toLowerCase().replace('_', ' ')}.${k.dueReason ? ` Due because ${k.dueReason}.` : ''}`], href: `#/cases/${k.id}` });
    }
  }

  // Fleet: grounded drones and blocked missions are for people to fix.
  for (const a of s.fleet?.aircraft ?? []) {
    const h = healthOf(s.fleet, a);
    if (h.state === 'grounded') notes.push({ id: `fleet:${a.id}`, agent: 'fleet', tone: 'bad', title: `${a.id} is grounded`, evidence: h.reasons.slice(0, 2), href: `#/fleet/${a.id}` });
    else if (h.state === 'caution' && h.hoursToService <= 10) notes.push({ id: `fleet:svc:${a.id}`, agent: 'fleet', tone: 'warn', title: `${a.id} needs a service soon`, evidence: h.reasons.slice(0, 2), href: `#/fleet/${a.id}` });
  }
  // Fleet: keep every zone surveyed at least daily, starting where work is open, with the healthiest ready drone.
  const DAY = 24 * 3600 * 1000;
  // Only aircraft that could pass preflight screening: registered and broadcasting Remote ID.
  const scoutFirst = (a) => ({ Scout: 0, Survey: 1, Thermal: 2 })[AIRCRAFT_TYPES[a.type]?.tag] ?? 1;
  const flyable = (id) => { const r = REGISTRY.aircraft?.[id]; return !r || (!!r.registration && r.rid === 'broadcasting'); };
  const fit = (s.fleet?.aircraft ?? [])
    .map((a) => ({ a, h: healthOf(s.fleet, a) }))
    .filter(({ a, h }) => a.status === 'READY' && h.state !== 'grounded' && h.hoursToService > 1 && h.batteryMin >= 70 && flyable(a.id))
    // Routine surveys go to Scout aircraft first; Survey (mapping) and Thermal aircraft are kept for the work only they can do.
    .sort((x, y) => scoutFirst(x.a) - scoutFirst(y.a) || (x.h.state === 'ok' ? 0 : 1) - (y.h.state === 'ok' ? 0 : 1) || y.h.batteryMin - x.h.batteryMin);
  const planned = new Set((s.missions ?? []).filter((m) => m.status === 'APPROVED').map((m) => `${m.target.kind}:${m.target.id}`));
  const last = (zid) => Math.max(0, ...(s.missions ?? []).filter((m) => m.target.kind === 'zone' && m.target.id === zid && m.completedAt).map((m) => Date.parse(m.completedAt)));
  const busy = (zid) => s.cases.filter((k) => k.zoneId === zid && ACTIVE.includes(k.status)).length + s.observations.filter((o) => o.zoneId === zid && o.status === 'NEW').length;
  // Coverage ceiling: a zone left 72 h or more goes first, so quiet zones are not starved by busy ones.
  const overdue = (zid) => (nowMs - last(zid) >= 3 * DAY ? 1 : 0);
  const stale = s.zones.filter((z) => !z.satelliteOnly && !planned.has(`zone:${z.id}`) && nowMs - last(z.id) > DAY)
    .sort((x, y) => overdue(y.id) - overdue(x.id) || busy(y.id) - busy(x.id) || last(x.id) - last(y.id));
  stale.slice(0, fit.length && s.deployment !== 'zero' ? 2 : 0).forEach((z, i) => {
    const { a, h } = fit[i % fit.length];
    const why = AIRCRAFT_TYPES[a.type]?.tag === 'Scout' ? 'A Scout aircraft is enough for a routine RGB survey; the Mavic 3T stays free for thermal work.' : `No other Scout aircraft passes the readiness checks, so ${a.id} covers it.`;
    const ago = last(z.id) ? `${Math.round((nowMs - last(z.id)) / 3600000)} h ago` : 'never in this scenario';
    proposals.push({
      id: `plan_survey:${z.id}`, agent: 'fleet', type: 'plan_survey', ref: z.name, zoneId: z.id,
      title: `Survey ${z.name} with ${a.id}`,
      evidence: [`Last survey here: ${ago}.${overdue(z.id) ? ' Over the 72 h coverage limit.' : ''} ${busy(z.id)} open item${busy(z.id) === 1 ? '' : 's'} in this zone.`, `${a.id} (${AIRCRAFT_TYPES[a.type]?.name ?? a.type}, ${AIRCRAFT_TYPES[a.type]?.tag ?? 'aircraft'}) is ready: battery health ${h.batteryMin}%, ${h.hoursToService} flight hours to its next service.`, why],
      action: { type: 'PLAN_MISSION', title: `Clean Coast survey: ${z.name}`, target: `zone:${z.id}`, uav: a.id, purpose: 'Clean Coast survey' },
      options: [{ id: 'run', label: 'Plan the flight', recommended: true }],
      baseline: `No action: new litter in ${z.name} waits for a public report.`,
    });
  });

  for (const m of s.missions ?? []) {
    if (m.status === 'BLOCKED_PERMISSION') notes.push({ id: `fleet:msn:${m.id}`, agent: 'fleet', tone: 'person', title: `${m.ref} waits for a permit`, evidence: [`${m.title} (${m.uav}). A controller records the permit; the agent will not fly without one.`], href: '#/wildlife' });
  }

  const counts = {
    capture: s.observations.filter((o) => o.status === 'NEW').length,
    review: waiting.length,
    case: s.cases.filter((k) => ['CONFIRMED', 'PRIORITISED'].includes(k.status)).length,
    crew: s.cases.filter((k) => ['ASSIGNED', 'IN_PROGRESS'].includes(k.status)).length,
    recheck: s.cases.filter((k) => k.status === 'AWAITING_VERIFICATION').length,
    closed: s.cases.filter((k) => k.status === 'CLOSED').length,
  };
  return { proposals, notes, counts };
}

/**
 * What happens to a proposal under a policy, for this person.
 * 'auto' | 'ask' | 'blocked' (the person may not do it) | 'off'.
 */
export function decide(s, user, p, policy = DEFAULT_POLICY) {
  const cap = { CREATE_CASE: 'CREATE_CASE', CONFIRM_PRIORITY: 'CONFIRM_PRIORITY', ASSIGN_CREW: 'ASSIGN_CREW', REQUEST_DRONE_RECHECK: 'REQUEST_DRONE_RECHECK', PLAN_MISSION: 'PLAN_MISSION' }[p.action.type];
  const r = can(user, cap, s.roles);
  if (!r.ok) return { mode: 'blocked', why: r.reason };
  const level = policy[p.type] ?? 'ask';
  if (level === 'off') return { mode: 'off', why: 'Switched off in the agent policy.' };
  const rail = guardrail(s, p);
  if (level === 'auto' && rail) return { mode: 'ask', why: rail };
  return { mode: level, why: level === 'auto' ? 'Runs on its own after a short countdown.' : 'Waits for your approval.' };
}
