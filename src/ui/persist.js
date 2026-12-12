// Browser persistence for the canonical state. One versioned localStorage key,
// shared by the desktop command centre and the field app (same origin), kept
// in sync across tabs with the `storage` event.

import { fixture, FIXTURE_VERSION } from '../../data/fixtures/al-mirfa.js';
import { createInitialState, dispatch } from '../domain/store.js';

const KEY = 'dhafra-guard.state.v1';
let state = null;
let notice = null;
const listeners = new Set();

function isUsable(s) {
  return (
    s && s.meta?.fixtureVersion === FIXTURE_VERSION && Array.isArray(s.cases) && Array.isArray(s.observations) &&
    Array.isArray(s.activity) && s.session && s.counters
  );
}

const ID_KEY = 'dhafra-guard.identity';

function applyTabIdentity() {
  const mine = sessionStorage.getItem(ID_KEY);
  if (mine && state.users.some((u) => u.id === mine)) state.session.userId = mine;
}

export function load() {
  state = readStored();
  applyTabIdentity();
  return state;
}

function readStored() {
  const rawText = localStorage.getItem(KEY);
  if (rawText) {
    try {
      const parsed = JSON.parse(rawText);
      if (isUsable(parsed)) return parsed;
      notice = 'Saved demo data was from an older version, so the scenario was reset.';
    } catch {
      notice = 'Saved demo data was unreadable, so the scenario was reset.';
    }
  }
  state = createInitialState(fixture, new Date().toISOString());
  save();
  return state;
}

function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
    return true;
  } catch (e) {
    notice = 'Browser storage is full. Recent photos may not be saved; reset the demo to free space.';
    return false;
  }
}

export const getState = () => state;

/** Takes and clears any one-off load/storage notice. */
export function takeNotice() {
  const n = notice;
  notice = null;
  return n;
}

export function act(action) {
  const result = dispatch(state, action, { now: new Date().toISOString() });
  if (result.ok) {
    const previous = state;
    state = result.state;
    if (action.type === 'SET_IDENTITY') sessionStorage.setItem(ID_KEY, action.userId);
    if (!save()) {
      state = previous;
      return { ok: false, code: 'STORAGE', error: takeNotice() };
    }
    emit();
  }
  return result;
}

export function reset() {
  const userId = state?.session?.userId;
  state = createInitialState(fixture, new Date().toISOString());
  if (userId && state.users.some((u) => u.id === userId)) state.session.userId = userId;
  save();
  emit();
}

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function emit() {
  for (const fn of listeners) fn(state);
}

// Another tab (desktop or field) changed the state.
window.addEventListener('storage', (e) => {
  if (e.key !== KEY || !e.newValue) return;
  try {
    const parsed = JSON.parse(e.newValue);
    if (isUsable(parsed)) {
      // Keep this tab's own identity; identity is per-window.
      const mine = state?.session?.userId;
      state = parsed;
      if (mine) state.session.userId = mine;
      emit();
    }
  } catch {
    /* ignore partial writes */
  }
});
