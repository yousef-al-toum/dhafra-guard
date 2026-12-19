// Service levels and notifications, derived from the canonical state.
// Nothing here is stored: due times live on the case (set when priority is
// confirmed) and the inbox is recomputed from state for each person.

const byId = (list, id) => list.find((x) => x.id === id);

/** Hours from priority confirmation to the work being done, per band. */
export const SLA_HOURS = { HIGH: 6, MEDIUM: 24, LOW: 72 };
const H = 3600e3;
const OPEN = ['CONFIRMED', 'PRIORITISED', 'ASSIGNED', 'IN_PROGRESS', 'AWAITING_VERIFICATION', 'ON_HOLD'];

/**
 * Absolute close time (ms) of a scenario access window. Windows are written as "closes N hours
 * after the scenario starts"; createInitialState pins that to `closesAt`. Older saved states
 * without `closesAt` fall back to scenarioNow + closesInHours. Null when it cannot be placed.
 */
export function windowClosesAtMs(s, win) {
  if (!win) return null;
  if (win.closesAt) return Date.parse(win.closesAt);
  const start = Date.parse(s?.meta?.scenarioNow ?? '');
  return Number.isFinite(start) && Number.isFinite(win.closesInHours) ? start + win.closesInHours * H : null;
}

/**
 * The access window for a zone, measured from `nowMs` on the same clock as due times.
 * Returns { closesAt, closesInHours (negative once closed), closed, sourceId } or null.
 */
export function accessWindowAt(s, zoneId, nowMs = Date.now()) {
  const win = (s.accessWindows ?? []).find((w) => w.zoneId === zoneId);
  const closes = windowClosesAtMs(s, win);
  if (closes === null) return null;
  const hoursLeft = Math.round(((closes - nowMs) / H) * 10) / 10;
  return { closesAt: new Date(closes).toISOString(), closesInHours: hoursLeft, closed: closes <= nowMs, sourceId: win.sourceId };
}

/** Plain text for an access window, always relative to now and always marked as scenario data. */
export function accessWindowText(w) {
  if (!w) return 'No access window data';
  const h = Math.abs(w.closesInHours);
  const span = h >= 1 ? `${Math.round(h)} h` : `${Math.max(1, Math.round(h * 60))} min`;
  return w.closed ? `Scenario tide window closed ${span} ago` : `Scenario tide window closes in ${span}`;
}

/** Due time for a case whose priority is confirmed at `from`. A tide window that closes sooner wins. */
export function dueFor(s, kase, from) {
  const band = kase.priority?.override?.band ?? kase.priority?.band ?? 'MEDIUM';
  const hours = SLA_HOURS[band] ?? 24;
  let due = Date.parse(from) + hours * H;
  let reason = `${hours} h service level for ${band.toLowerCase()} priority`;
  const win = (s.accessWindows ?? []).find((w) => w.zoneId === kase.zoneId);
  const closes = windowClosesAtMs(s, win);
  if (closes !== null) {
    if (closes < due && closes > Date.parse(from)) {
      due = closes;
      reason = 'before the tide closes access to the site';
    }
  }
  return { dueAt: new Date(due).toISOString(), dueReason: reason, slaHours: hours };
}

/** { state: 'none'|'done'|'ok'|'soon'|'overdue', ms, text } for display. */
export function dueStatus(kase, nowMs = Date.now()) {
  if (!kase?.dueAt) return { state: 'none', ms: null, text: 'No due time yet' };
  if (!OPEN.includes(kase.status) || kase.status === 'AWAITING_VERIFICATION') {
    const late = kase.status === 'CLOSED' && Date.parse(kase.closedAt ?? 0) > Date.parse(kase.dueAt);
    return { state: 'done', ms: null, text: kase.status === 'CLOSED' ? (late ? 'Closed after the due time' : 'Closed on time') : 'Field work done' };
  }
  const ms = Date.parse(kase.dueAt) - nowMs;
  const span = (Math.abs(ms) / H >= 1) ? `${Math.round(Math.abs(ms) / H)} h` : `${Math.max(1, Math.round(Math.abs(ms) / 60000))} min`;
  if (ms < 0) return { state: 'overdue', ms, text: `Overdue by ${span}` };
  const soon = ms < Math.min(3 * H, (kase.slaHours ?? 24) * H * 0.25);
  return { state: soon ? 'soon' : 'ok', ms, text: `Due in ${span}` };
}

/** Inbox items for one person. Ids are stable so read marks survive re-renders. */
export function notificationsFor(s, user, nowMs = Date.now()) {
  if (!user) return [];
  const out = [];
  const push = (id, at, tone, title, body, href) => out.push({ id, at, tone, title, body, href });
  const role = user.role;
  const ago = (iso) => iso ?? s.meta?.scenarioNow;

  if (role === 'FIELD_CREW_LEAD' || role === 'FIELD_WORKER') {
    for (const t of s.tasks.filter((x) => x.crewId === user.crewId)) {
      const k = byId(s.cases, t.caseId);
      if (!k) continue;
      const field = `field.html#/task/${t.id}`;
      if (t.status === 'assigned') push(`new:${t.id}`, ago(t.assignedAt), 'info', `New task ${k.ref}`, `${t.kind === 'sampling' ? 'Water sampling' : 'Clean-up'} at ${byId(s.zones, k.zoneId)?.name ?? 'the site'}.`, field);
      if (t.lastAnswer) push(`ans:${t.id}:${t.lastAnswer.answeredAt}`, t.lastAnswer.answeredAt, 'info', `${k.ref}: answer from the supervisor`, t.lastAnswer.answer, field);
      if (t.returnedReason && t.status === 'in_progress') push(`ret:${t.id}:${t.returnedAt ?? ''}`, ago(t.returnedAt), 'warn', `${k.ref} returned by the reviewer`, t.returnedReason, field);
      const d = dueStatus(k, nowMs);
      if (d.state === 'overdue') push(`late:${t.id}`, k.dueAt, 'crit', `${k.ref} is overdue`, `${d.text}. ${k.dueReason ?? ''}`, field);
      else if (d.state === 'soon') push(`soon:${t.id}`, k.dueAt, 'warn', `${k.ref} is due soon`, `${d.text}, ${k.dueReason ?? ''}.`, field);
    }
  }

  if (role === 'PUBLIC_REPORTER') {
    // A visitor hears back on their own reports: case opened, crew sent, cleaned, or not taken further.
    for (const o of s.observations.filter((x) => x.reportedById === user.id)) {
      const k = s.cases.find((c) => c.observationIds.includes(o.id));
      const ref = `R-${o.id.replace(/^obs_/, '')}`;
      const href = `field.html#/receipt/${o.id}`;
      if (o.status === 'REJECTED') push(`pub-no:${o.id}`, ago(o.reviewedAt), 'info', `${ref} checked`, 'The coastal team looked at it and did not open a case. Thank you for reporting.', href);
      if (!k) continue;
      push(`pub-case:${k.id}`, ago(k.createdAt), 'info', `${ref} is now case ${k.ref}`, 'The coastal team opened a case from your report.', href);
      const t = s.tasks.find((x) => x.id === k.taskId);
      if (t?.assignedAt) push(`pub-crew:${t.id}`, t.assignedAt, 'info', `A crew is on ${k.ref}`, 'A crew has been sent to the place you reported.', href);
      if (k.status === 'CLOSED' && k.closedAt) push(`pub-done:${k.id}`, k.closedAt, 'ok', `${k.ref} is resolved`, 'The team checked the site after the work. Thank you.', href);
    }
  }

  if (role === 'COASTAL_REVIEWER' || role === 'ENVIRONMENT_CONTROLLER') {
    const waiting = s.observations.filter((o) => o.status === 'NEW' || o.status === 'IN_REVIEW');
    if (waiting.length) {
      const newest = waiting.map((o) => o.ingestedAt ?? o.eventTime).sort().at(-1);
      push(`review:${waiting.map((o) => o.id).join(',')}`, newest, 'info', `${waiting.length} detection${waiting.length === 1 ? '' : 's'} to review`, waiting.map((o) => o.title).slice(0, 2).join('; '), '#/observations');
    }
    for (const k of s.cases.filter((x) => x.status === 'AWAITING_VERIFICATION')) {
      const t = byId(s.tasks, k.taskId);
      const far = (t?.afterAssetIds ?? []).map((id) => byId(s.assets, id)).some((a) => a?.place?.farFromSite);
      push(`verify:${k.id}:${t?.completedAt ?? ''}`, ago(t?.completedAt), far ? 'warn' : 'info', `${k.ref} ready to ${k.kind === 'sampling' ? 'record the lab result' : 'verify'}`, far ? 'A crew photo was taken far from the site. Check it before closing.' : 'Field work is complete.', `#/cases/${k.id}`);
    }
  }

  if (role === 'ENVIRONMENT_CONTROLLER') {
    for (const t of s.tasks.filter((x) => x.blocker)) {
      const k = byId(s.cases, t.caseId);
      if (k) push(`blk:${t.id}:${t.blocker.at}`, t.blocker.at, 'crit', `${k.ref}: crew needs a decision`, t.blocker.note, `#/cases/${k.id}`);
    }
  }
  if (role === 'ENVIRONMENT_CONTROLLER') {
    for (const k of s.cases.filter((x) => x.status === 'PRIORITISED')) push(`assign:${k.id}`, ago(k.priorityConfirmedAt), 'info', `${k.ref} needs a crew`, `Priority confirmed. ${dueStatus(k, nowMs).text}.`, `#/cases/${k.id}`);
  }

  if (role === 'ENVIRONMENT_CONTROLLER' || role === 'COASTAL_REVIEWER') {
    for (const k of s.cases) {
      const d = dueStatus(k, nowMs);
      if (d.state === 'overdue') push(`late:${k.id}`, k.dueAt, 'crit', `${k.ref} is overdue`, `${d.text}. ${k.dueReason ?? ''}`, `#/cases/${k.id}`);
    }
  }

  return out.sort((a, b) => Date.parse(b.at ?? 0) - Date.parse(a.at ?? 0));
}
