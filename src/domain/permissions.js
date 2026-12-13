// Role capabilities. Every action handler in store.js checks these; the UI
// only reads them to explain why a control is unavailable.

export const CAPABILITIES = {
  REVIEW_DETECTION: ['COASTAL_REVIEWER', 'ENVIRONMENT_CONTROLLER', 'DOMAIN_SPECIALIST'],
  REJECT_OBSERVATION: ['COASTAL_REVIEWER', 'ENVIRONMENT_CONTROLLER'],
  CREATE_OBSERVATION: ['COASTAL_REVIEWER', 'ENVIRONMENT_CONTROLLER', 'FIELD_CREW_LEAD', 'FIELD_WORKER', 'PUBLIC_REPORTER'],
  CREATE_CASE: ['COASTAL_REVIEWER', 'ENVIRONMENT_CONTROLLER'],
  LINK_DUPLICATE: ['COASTAL_REVIEWER', 'ENVIRONMENT_CONTROLLER'],
  CONFIRM_PRIORITY: ['COASTAL_REVIEWER', 'ENVIRONMENT_CONTROLLER'],
  ASSIGN_CREW: ['ENVIRONMENT_CONTROLLER'],
  PROGRESS_TASK: ['FIELD_CREW_LEAD', 'FIELD_WORKER'],
  ADD_FIELD_EVIDENCE: ['FIELD_CREW_LEAD', 'FIELD_WORKER'],
  VERIFY_CLOSE: ['COASTAL_REVIEWER', 'ENVIRONMENT_CONTROLLER'],
  REQUEST_DRONE_RECHECK: ['COASTAL_REVIEWER', 'ENVIRONMENT_CONTROLLER'],
  REVIEW_SIGHTING: ['COASTAL_REVIEWER', 'ENVIRONMENT_CONTROLLER', 'DOMAIN_SPECIALIST'],
  EXPORT_DATA: ['COASTAL_REVIEWER', 'ENVIRONMENT_CONTROLLER', 'AUDITOR_READONLY', 'GIS_DATA_ADMIN'],
  PLAN_MISSION: ['COASTAL_REVIEWER', 'ENVIRONMENT_CONTROLLER'],
  RECORD_PERMIT: ['ENVIRONMENT_CONTROLLER'],
  CANCEL_CASE: ['ENVIRONMENT_CONTROLLER'],
  REOPEN_CASE: ['COASTAL_REVIEWER', 'ENVIRONMENT_CONTROLLER'],
  RETURN_TO_FIELD: ['COASTAL_REVIEWER', 'ENVIRONMENT_CONTROLLER'],
  HOLD_CASE: ['ENVIRONMENT_CONTROLLER'],
};

const ACTION_LABEL = {
  REVIEW_DETECTION: 'review annotations',
  REJECT_OBSERVATION: 'reject observations',
  CREATE_OBSERVATION: 'log observations',
  CREATE_CASE: 'create cases',
  LINK_DUPLICATE: 'link duplicates',
  CONFIRM_PRIORITY: 'confirm priority',
  ASSIGN_CREW: 'assign crews',
  PROGRESS_TASK: 'progress field tasks',
  ADD_FIELD_EVIDENCE: 'add field evidence',
  VERIFY_CLOSE: 'verify and close cases',
  REQUEST_DRONE_RECHECK: 'request drone re-checks',
  REVIEW_SIGHTING: 'review wildlife sightings',
  EXPORT_DATA: 'export data',
  PLAN_MISSION: 'plan drone missions',
  RECORD_PERMIT: 'record flight permits',
  CANCEL_CASE: 'cancel cases',
  REOPEN_CASE: 'reopen cases',
  RETURN_TO_FIELD: 'return cases to the field',
  HOLD_CASE: 'put cases on hold',
};

/** Returns { ok: true } or { ok: false, reason, suggestion }. */
export function can(user, capability, roles) {
  if (!user) return { ok: false, reason: 'No demo identity selected.', suggestion: 'Choose an identity in the top bar.' };
  const allowed = CAPABILITIES[capability];
  if (!allowed) return { ok: false, reason: `Unknown capability ${capability}.` };
  if (allowed.includes(user.role)) return { ok: true };
  const who = allowed.map((r) => roles?.[r]?.short ?? r).join(' or ');
  return {
    ok: false,
    reason: `Your role cannot ${ACTION_LABEL[capability] ?? capability}.`,
    suggestion: `Switch to a ${who} identity.`,
  };
}
