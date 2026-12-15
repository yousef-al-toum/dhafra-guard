// Persistence and sharing for the canonical state.
// - Always: one versioned localStorage key, so a page works offline and after reloads.
// - When served by scripts/serve.py: the shared state service at /api/state keeps
//   every device (desktop, phone, wall, twin) on one copy. Actions are applied
//   locally first, then sent; if another device changed the state in between,
//   the unsent actions are re-applied on the newer state (dispatch is pure).
// - Without the service (a static host): this device only, synced across its
//   tabs with the `storage` event.

import { fixture, FIXTURE_VERSION } from '../../data/fixtures/al-mirfa.js';
import { createInitialState, dispatch } from '../domain/store.js';
import { ID_KEY, AUTH_HEADERS, authReady, authExpired, lockedUserId } from './auth.js';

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

function applyTabIdentity() {
  const locked = lockedUserId();
  if (locked && state.users.some((u) => u.id === locked)) { state.session.userId = locked; return; }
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
  if (action?.type === 'SET_IDENTITY' && lockedUserId() && action.userId !== lockedUserId()) {
    return { ok: false, code: 'FORBIDDEN', error: 'You are signed in with an account. Sign out to use another role.' };
  }
  const now = new Date().toISOString();
  const result = dispatch(state, action, { now });
  if (result.ok) {
    const previous = state;
    state = result.state;
    if (action.type === 'SET_IDENTITY') {
      // Identity is per window and never shared with other devices.
      sessionStorage.setItem(ID_KEY, action.userId);
      save();
      emit();
      return result;
    }
    if (!save()) {
      state = previous;
      return { ok: false, code: 'STORAGE', error: takeNotice() };
    }
    emit();
    if (sync.mode !== 'local') {
      outbox.push({ action, now });
      flush();
    }
  }
  return result;
}

export function reset() {
  const userId = state?.session?.userId;
  state = createInitialState(fixture, new Date().toISOString());
  if (userId && state.users.some((u) => u.id === userId)) state.session.userId = userId;
  save();
  emit();
  outbox.length = 0;
  if (sync.mode !== 'local') {
    forceNext = true; // the reset goes out first, through the same queue as later actions
    flush();
  }
}

// ---------------- shared state service ----------------

const API = 'api/state';
const sync = { mode: 'connecting', rev: 0, lastOk: null };
const outbox = [];
const syncListeners = new Set();
let flushing = null;
let forceNext = false;

/** 'connecting' | 'shared' (all devices on one copy) | 'offline' (service lost, retrying) | 'local' (no service). */
export const getSync = () => ({ ...sync, pending: outbox.length });
export function subscribeSync(fn) {
  syncListeners.add(fn);
  return () => syncListeners.delete(fn);
}
function setSync(patch) {
  Object.assign(sync, patch);
  for (const fn of syncListeners) fn(getSync());
}

function adopt(remote) {
  const mine = state?.session?.userId;
  state = remote;
  if (mine && state.users.some((u) => u.id === mine)) state.session.userId = mine;
  applyTabIdentity();
  save();
  emit();
}

async function put(force = false) {
  const body = JSON.stringify({ ...state, session: { ...state.session, userId: null } });
  const res = await fetch(`${API}?base=${sync.rev}${force ? '&force=1' : ''}`, { method: 'PUT', headers: { ...AUTH_HEADERS, 'Content-Type': 'application/json' }, body });
  if (res.status === 401) authExpired();
  const payload = await res.json();
  return { status: res.status, payload };
}

/** Sends unsent actions; on a conflict, replays them on the newer shared state. */
function flush() {
  if (flushing) return flushing;
  flushing = (async () => {
    try {
      for (let attempt = 0; (outbox.length || forceNext) && attempt < 5; attempt++) {
        const sent = outbox.length;
        const { status, payload } = await put(forceNext);
        if (status === 200) {
          // Actions taken while this request was in flight stay queued for the next round.
          outbox.splice(0, sent);
          forceNext = false;
          setSync({ mode: 'shared', rev: payload.rev, lastOk: Date.now() });
          if (!outbox.length) break;
          continue;
        }
        if (status === 403) {
          // The server refused the change for this role: drop it and take the shared copy back.
          outbox.length = 0;
          forceNext = false;
          notice = `The server refused this change: ${payload.error ?? 'not allowed'}`;
          const fresh = await fetch(API, { cache: 'no-store' }).then((r) => r.json());
          sync.rev = fresh.rev;
          if (isUsable(fresh.state)) adopt(fresh.state);
          else emit();
          setSync({ mode: 'shared', lastOk: Date.now() });
          break;
        }
        if (status !== 409 || !isUsable(payload.state)) throw new Error(`sync ${status}`);
        // Someone else changed the state first: rebase our actions on theirs.
        let next = payload.state;
        const dropped = [];
        for (const item of outbox) {
          const r = dispatch(next, item.action, { now: item.now });
          if (r.ok) next = r.state;
          else dropped.push(r.error);
        }
        sync.rev = payload.rev;
        adopt(next);
        if (dropped.length) notice = `Another device changed this first, so your last change was not applied: ${dropped[0]}`;
        if (dropped.length === outbox.length) {
          outbox.length = 0;
          emit();
          break;
        }
      }
    } catch {
      setSync({ mode: 'offline' });
      setTimeout(() => { flushing = null; if (outbox.length || forceNext) flush(); }, 3000);
      return;
    }
    flushing = null;
    if (outbox.length || forceNext) flush();
  })();
  return flushing;
}

async function poll() {
  for (;;) {
    try {
      const res = await fetch(`${API}?since=${sync.rev}`);
      if (res.status === 401) { authExpired(); return; }
      if (!res.ok) throw new Error(String(res.status));
      const { rev, state: remote } = await res.json();
      if (sync.mode === 'offline') setSync({ mode: 'shared' });
      if (!remote || rev < sync.rev) {
        // The service restarted and lost its copy: this device re-seeds it.
        const r = await put(true);
        if (r.status === 200) sync.rev = r.payload.rev;
        continue;
      }
      if (rev <= sync.rev || outbox.length || forceNext) {
        await new Promise((r) => setTimeout(r, 1000)); // nothing new; never spin
        continue;
      }
      if (rev > sync.rev && !outbox.length && isUsable(remote)) {
        sync.rev = rev;
        adopt(remote);
        setSync({ lastOk: Date.now() });
      } else if (rev > sync.rev && !outbox.length) {
        sync.rev = rev; // older fixture on the server: ours wins on the next write
      }
    } catch {
      setSync({ mode: 'offline' });
      await new Promise((r) => setTimeout(r, 4000));
    }
  }
}

async function connect() {
  await authReady;
  try {
    const res = await fetch(API, { cache: 'no-store' });
    if (res.status === 401) { authExpired(); return; }
    if (!res.ok || !(res.headers.get('content-type') ?? '').includes('json')) throw new Error('no service');
    const { rev, state: remote } = await res.json();
    sync.rev = rev;
    if (isUsable(remote)) adopt(remote);
    else {
      const r = await put(true); // first device, or the server holds an older version
      if (r.status === 200) sync.rev = r.payload.rev;
    }
    setSync({ mode: 'shared', lastOk: Date.now() });
    poll();
  } catch {
    setSync({ mode: 'local' });
  }
}
if (typeof window !== 'undefined' && typeof fetch === 'function' && location.protocol.startsWith('http')) connect();
else sync.mode = 'local';

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function emit() {
  for (const fn of listeners) fn(state);
}

// Another tab (desktop or field) changed the state.
window.addEventListener('storage', (e) => {
  if (e.key !== KEY || !e.newValue || sync.mode === 'shared') return;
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
