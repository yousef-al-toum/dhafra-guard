// Sign-in for every screen (command centre, field app, wall, twin).
//
// Three modes, set by the server (scripts/serve.py):
// - 'demo' (default): the sign-in screen offers demo roles, one click each, and
//   an account sign-in. Signing in with an account locks this browser to that
//   account's role; demo roles can still be switched in the app.
// - 'secure' (serve.py --secure): only accounts. The server refuses to read or
//   change the state without a session and checks every change against the role.
// - 'local' (no server, e.g. a static host): demo roles only, this device only.
//
// The session itself is an HttpOnly cookie the page cannot read; this module
// only learns who is signed in from /api/session.

import { fixture } from '../../data/fixtures/al-mirfa.js';
import { lockupHtml } from '../brand/logo.js';
import { esc } from './dom.js';

export const ID_KEY = 'dhafra-guard.identity';
const ENTERED_KEY = 'dhafra-guard.entered';
const STATE_KEY = 'dhafra-guard.state.v1';
export const AUTH_HEADERS = { 'X-Dhafra': '1' };

export const FIELD_ROLES = ['FIELD_CREW_LEAD', 'FIELD_WORKER', 'PUBLIC_REPORTER'];
const APP_URL = { console: './', field: 'field.html' };
const ROLE_NOTE = {
  ENVIRONMENT_CONTROLLER: 'Assigns crews, holds and cancels cases.',
  COASTAL_REVIEWER: 'Reviews detections, confirms priority, closes cases.',
  DOMAIN_SPECIALIST: 'Reviews wildlife sightings and marine detections.',
  GIS_DATA_ADMIN: 'Looks after maps and data sources. Read only here.',
  AUDITOR_READONLY: 'Reads and exports the audit log. Changes nothing.',
  FIELD_CREW_LEAD: 'Runs the crew’s tasks on site.',
  FIELD_WORKER: 'Helps on site and adds evidence.',
  PUBLIC_REPORTER: 'Reports litter and wildlife from the beach.',
};

const info = { mode: 'local', accounts: false, user: null };
let resolveReady;
/** Resolves once the person may use the screen. persist.js waits for it before syncing. */
export const authReady = new Promise((r) => { resolveReady = r; });

export const getAuth = () => ({ ...info });
/** The signed-in account's user id, which the app must act as, or null in demo use. */
export const lockedUserId = () => info.user?.userId ?? null;

/** True when this role belongs on this screen. */
export function allowedOn(app, role) {
  if (app === 'field') return FIELD_ROLES.includes(role);
  return role !== 'PUBLIC_REPORTER';
}
export const homeFor = (role) => (FIELD_ROLES.includes(role) ? 'field' : 'console');

async function readSession() {
  if (!location.protocol.startsWith('http')) return;
  try {
    const res = await fetch('api/session', { cache: 'no-store' });
    if (!res.ok || !(res.headers.get('content-type') ?? '').includes('json')) return;
    const s = await res.json();
    info.mode = s.mode === 'secure' ? 'secure' : 'demo';
    info.accounts = !!s.accounts;
    info.user = s.user && fixture.users.some((u) => u.id === s.user.userId) ? s.user : null;
  } catch { /* no server: local mode */ }
}

/** Shows the sign-in screen when needed; resolves when the screen may start. */
export async function startAuth(app) {
  await readSession();
  const display = app === 'wall' || app === 'twin';
  if (info.user) {
    if (allowedOn(app, info.user.role)) return done();
    return gate(app, 'elsewhere');
  }
  if (info.mode === 'secure') return gate(app, 'signin');
  if (display) return done();
  if (sessionStorage.getItem(ENTERED_KEY) || sessionStorage.getItem(ID_KEY)) return done();
  return gate(app, 'signin');
}

function done() {
  document.body.classList.remove('dg-gated');
  document.querySelector('.dg-gate')?.remove();
  resolveReady(getAuth());
  return authReady;
}

/** Ends the session (or the demo choice) and shows the sign-in screen again. */
export async function signOut() {
  if (info.user) {
    try { await fetch('api/logout', { method: 'POST', headers: AUTH_HEADERS }); } catch { /* the cookie expires anyway */ }
    if (info.mode === 'secure') localStorage.removeItem(STATE_KEY); // nothing left behind on a shared computer
  }
  sessionStorage.removeItem(ENTERED_KEY);
  sessionStorage.removeItem(ID_KEY);
  location.replace(location.pathname + location.search);
}

let expiring = false;
/** The server says the session is gone: show the sign-in screen. */
export function authExpired() {
  if (expiring) return;
  expiring = true;
  location.reload();
}

// ---------- the sign-in screen ----------

const roleLabel = (role) => fixture.roles[role]?.label ?? role;

function gate(app, view) {
  const forField = app === 'field';
  const demoUsers = info.mode === 'secure' ? [] : fixture.users.filter((u) => FIELD_ROLES.includes(u.role) === forField);
  const showForm = info.mode !== 'local';
  const title = { console: 'Command centre', field: 'Field app', wall: 'Operations wall', twin: 'Coastal twin' }[app];

  let body;
  if (view === 'elsewhere') {
    const home = homeFor(info.user.role);
    body = `
      <div class="dg-gate-col">
        <h1>This screen isn’t for your role</h1>
        <p class="dg-gate-lead">You’re signed in as <b>${esc(info.user.name)}</b>, ${esc(roleLabel(info.user.role))}. Your work happens in the ${home === 'field' ? 'field app' : 'command centre'}.</p>
        <div class="dg-gate-actions">
          <a class="dg-gate-btn" href="${APP_URL[home]}">Open the ${home === 'field' ? 'field app' : 'command centre'}</a>
          <button type="button" class="dg-gate-link" data-signout>Sign out</button>
        </div>
      </div>`;
  } else {
    const form = showForm ? `
      <form class="dg-gate-form" novalidate>
        <h2>${info.mode === 'secure' ? 'Sign in' : 'Have an account? Sign in'}</h2>
        <label>Sign-in name<input name="login" autocomplete="username" autocapitalize="none" spellcheck="false" maxlength="40" required></label>
        <label>Password<input name="password" type="password" autocomplete="current-password" maxlength="200" required></label>
        <p class="dg-gate-error" role="alert" hidden></p>
        <button type="submit" class="dg-gate-btn">Sign in</button>
        ${info.mode === 'demo' && !info.accounts ? '<p class="dg-gate-fine">No accounts on this server yet. An administrator adds them with <code>scripts/accounts.py</code>.</p>' : ''}
        ${info.mode === 'secure' ? '<p class="dg-gate-fine">Accounts are set up by your administrator. Your role decides what you can see and change.</p>' : ''}
      </form>` : '';
    const demo = demoUsers.length ? `
      <section class="dg-gate-demo" aria-labelledby="dgDemo">
        <h2 id="dgDemo">Try the demo</h2>
        <p class="dg-gate-fine">Pick a role. Scenario data only, nothing real is changed.</p>
        <ul>${demoUsers.map((u) => `
          <li><button type="button" data-demo="${esc(u.id)}"><b>${esc(u.name)}</b><span>${esc(roleLabel(u.role))}</span><small>${esc(ROLE_NOTE[u.role] ?? '')}</small></button></li>`).join('')}
        </ul>
      </section>` : '';
    const cols = [form && `<div class="dg-gate-col">${form}</div>`, demo && `<div class="dg-gate-col">${demo}</div>`].filter(Boolean);
    if (info.mode === 'demo' && demo) cols.reverse(); // demo first: most people here are trying it out
    body = cols.join('');
  }

  const el = document.createElement('div');
  el.className = `dg-gate ${forField ? 'is-field' : ''}`;
  el.setAttribute('role', 'main');
  el.innerHTML = `
    <div class="dg-gate-card">
      <header class="dg-gate-head">${lockupHtml({ size: 36, sub: title })}${info.mode === 'demo' ? '<span class="dg-gate-badge">Demo mode</span>' : ''}</header>
      <div class="dg-gate-body">${body}</div>
      <footer class="dg-gate-foot">Dhafra Guard prototype. Scenario data on real Al Mirfa coordinates.</footer>
    </div>`;
  document.body.classList.add('dg-gated');
  document.body.prepend(el);

  el.querySelector('[data-signout]')?.addEventListener('click', signOut);
  el.querySelectorAll('[data-demo]').forEach((b) => b.addEventListener('click', () => {
    sessionStorage.setItem(ID_KEY, b.dataset.demo);
    sessionStorage.setItem(ENTERED_KEY, '1');
    done();
  }));
  const form = el.querySelector('form');
  if (form) {
    form.addEventListener('submit', (e) => onSignIn(e, form));
    form.elements.login.focus();
  } else {
    el.querySelector('[data-demo], .dg-gate-btn')?.focus();
  }
  if (form && info.mode === 'demo' && demoUsers.length) {
    el.querySelector('[data-demo]')?.focus();
  }
  return authReady;
}

async function onSignIn(e, form) {
  e.preventDefault();
  const err = form.querySelector('.dg-gate-error');
  const btn = form.querySelector('[type=submit]');
  const login = form.elements.login.value.trim().toLowerCase();
  const password = form.elements.password.value;
  const show = (msg) => { err.textContent = msg; err.hidden = false; };
  if (!login || !password) return show('Enter your sign-in name and password.');
  btn.disabled = true;
  btn.textContent = 'Signing in…';
  try {
    const res = await fetch('api/login', { method: 'POST', headers: { ...AUTH_HEADERS, 'Content-Type': 'application/json' }, body: JSON.stringify({ login, password }) });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok) {
      form.elements.password.value = '';
      form.elements.password.focus();
      return show(payload.error ?? 'Sign-in failed. Try again.');
    }
    sessionStorage.removeItem(ID_KEY);
    sessionStorage.setItem(ENTERED_KEY, '1');
    const role = payload.user?.role;
    const app = document.body.classList.contains('field') ? 'field' : null;
    if (role && app === null && !allowedOn('console', role)) return location.assign(APP_URL.field);
    if (role && app === 'field' && !allowedOn('field', role)) return location.assign(APP_URL.console);
    location.reload();
  } catch {
    show('The server could not be reached. Check that it is running.');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Sign in';
  }
}
