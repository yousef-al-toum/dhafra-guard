// Case and task state machines. Transitions not listed here are refused.

export const CASE_STATUSES = [
  'CONFIRMED',
  'PRIORITISED',
  'ASSIGNED',
  'IN_PROGRESS',
  'AWAITING_VERIFICATION',
  'CLOSED',
  'ON_HOLD',
  'CANCELLED',
];

export const CASE_STATUS_LABEL = {
  CONFIRMED: 'Confirmed',
  PRIORITISED: 'Prioritised',
  ASSIGNED: 'Assigned',
  IN_PROGRESS: 'In progress',
  AWAITING_VERIFICATION: 'Awaiting verification',
  CLOSED: 'Closed',
  ON_HOLD: 'On hold',
  CANCELLED: 'Cancelled',
};

const CASE_TRANSITIONS = {
  CONFIRMED: ['PRIORITISED', 'ON_HOLD', 'CANCELLED'],
  PRIORITISED: ['ASSIGNED', 'ON_HOLD', 'CANCELLED'],
  ASSIGNED: ['IN_PROGRESS', 'ON_HOLD'],
  IN_PROGRESS: ['AWAITING_VERIFICATION'],
  AWAITING_VERIFICATION: ['CLOSED', 'IN_PROGRESS'],
  ON_HOLD: ['CONFIRMED', 'PRIORITISED', 'CANCELLED'],
  CLOSED: ['CONFIRMED'],
  CANCELLED: [],
};

export function canTransitionCase(from, to) {
  return (CASE_TRANSITIONS[from] ?? []).includes(to);
}

export const TASK_STATUSES = ['assigned', 'accepted', 'en_route', 'arrived', 'in_progress', 'completed'];

export const TASK_STATUS_LABEL = {
  assigned: 'Assigned',
  accepted: 'Accepted',
  en_route: 'En route',
  arrived: 'Arrived',
  in_progress: 'Cleaning',
  completed: 'Completed',
};

/** Next forward step for a task, or null when complete. */
export function nextTaskStatus(status) {
  const i = TASK_STATUSES.indexOf(status);
  if (i < 0 || i === TASK_STATUSES.length - 1) return null;
  return TASK_STATUSES[i + 1];
}

export function canTransitionTask(from, to) {
  return nextTaskStatus(from) === to;
}

/** Task statuses that count against crew capacity. */
export const ACTIVE_TASK_STATUSES = ['assigned', 'accepted', 'en_route', 'arrived', 'in_progress'];
