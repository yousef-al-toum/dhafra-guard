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
  // Dhafra Intelligence: keep task records and hide or snooze its notes. Drafting only; record changes use their own capability.
  ASSIST: ['COASTAL_REVIEWER', 'ENVIRONMENT_CONTROLLER', 'DOMAIN_SPECIALIST', 'FIELD_CREW_LEAD', 'GIS_DATA_ADMIN'],
};

/** Which capability each audit entry type needs. The local server (scripts/auth.py)
 * reads this table to check that every new audit entry fits its author's role. */
export const EVENT_CAPABILITY = {
  INTEL_TASK: 'ASSIST',
  INTEL_HIDE: 'ASSIST',
  OBSERVATION_CREATED: 'CREATE_OBSERVATION',
  MODEL_PROPOSALS: 'CREATE_OBSERVATION',
  ANNOTATION_ADDED: 'REVIEW_DETECTION',
  REPORT_CONFIRMED: 'REVIEW_DETECTION',
  ANNOTATION_REVIEWED: 'REVIEW_DETECTION',
  OBSERVATION_REJECTED: 'REJECT_OBSERVATION',
  CASE_CREATED: 'CREATE_CASE',
  DUPLICATE_LINKED: 'LINK_DUPLICATE',
  PRIORITY_CONFIRMED: 'CONFIRM_PRIORITY',
  CREW_ASSIGNED: 'ASSIGN_CREW',
  TASK_PROGRESS: 'PROGRESS_TASK',
  DRONE_RECHECK: 'REQUEST_DRONE_RECHECK',
  AFTER_EVIDENCE_ADDED: 'ADD_FIELD_EVIDENCE',
  QUANTITY_RECORDED: 'ADD_FIELD_EVIDENCE',
  GEOFENCE: 'ADD_FIELD_EVIDENCE',
  FIELD_NOTE: 'ADD_FIELD_EVIDENCE',
  SAMPLES_TAKEN: 'ADD_FIELD_EVIDENCE',
  CASE_CANCELLED: 'CANCEL_CASE',
  CASE_REOPENED: 'REOPEN_CASE',
  SIGHTING_REVIEWED: 'REVIEW_SIGHTING',
  MISSION_PLANNED: 'PLAN_MISSION',
  MISSION_PROGRESS: 'PLAN_MISSION',
  MISSION_PERMIT: 'RECORD_PERMIT',
  AUTH_DRAFT: 'PLAN_MISSION',
  AUTH_UPDATE: 'PLAN_MISSION',
  AUTH_SCREEN: 'PLAN_MISSION',
  AUTH_SUBMIT: 'PLAN_MISSION',
  AUTH_REVIEW: 'PLAN_MISSION',
  AUTH_DECIDE: 'PLAN_MISSION',
  AUTH_ACTIVATE: 'PLAN_MISSION',
  AUTH_SUSPEND: 'PLAN_MISSION',
  AUTH_RESUME: 'PLAN_MISSION',
  AUTH_REVOKE: 'PLAN_MISSION',
  AUTH_EXPIRE: 'PLAN_MISSION',
  AUTH_COMPLETE: 'PLAN_MISSION',
  AUTH_ARCHIVE: 'PLAN_MISSION',
  AUTH_CANCEL: 'PLAN_MISSION',
  FLEET: 'RECORD_PERMIT',
  CASE_CLOSED: 'VERIFY_CLOSE',
  RETURNED_TO_FIELD: 'RETURN_TO_FIELD',
  CASE_ON_HOLD: 'HOLD_CASE',
  CASE_RESUMED: 'HOLD_CASE',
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
