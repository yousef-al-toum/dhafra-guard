// Tiny safe templating. Every interpolated value is HTML-escaped unless it is
// wrapped with raw() (used only for markup produced by our own templates).

const RAW = Symbol('raw');

export function raw(s) {
  return { [RAW]: true, value: String(s) };
}

export function esc(v) {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function piece(v) {
  if (v === null || v === undefined || v === false) return '';
  if (Array.isArray(v)) return v.map(piece).join('');
  if (typeof v === 'object' && v[RAW]) return v.value;
  return esc(v);
}

/** Tagged template: html`<p>${userText}</p>` -> raw() fragment with escaped values. */
export function html(strings, ...values) {
  let out = strings[0];
  for (let i = 0; i < values.length; i++) out += piece(values[i]) + strings[i + 1];
  return raw(out);
}

export function mount(el, fragment) {
  el.innerHTML = fragment[RAW] ? fragment.value : esc(fragment);
}

/** Standard page header: title, at most one short line of context, the page's actions on
 * the right, and optional longer notes behind an "About this page" toggle. */
export function pageHead({ title, sub = '', actions = '', about = '', pre = '' }) {
  return html`<div class="page-head"><div class="ph-t">${pre}<h1>${title}</h1>${sub ? html`<div class="sub">${sub}</div>` : ''}</div>
    ${actions || about ? html`<div class="actions">${about ? html`<details class="about"><summary class="btn sm ghost">About this page</summary><div class="about-b">${about}</div></details>` : ''}${actions}</div>` : ''}</div>`;
}

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function fmtTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  return d.toLocaleString('en-GB', { timeZone: 'Asia/Dubai', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}

export function fmtAgo(iso, nowMs = Date.now()) {
  const mins = Math.round((nowMs - Date.parse(iso)) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const h = Math.round(mins / 60);
  if (h < 48) return `${h} h ago`;
  return `${Math.round(h / 24)} d ago`;
}

// Readable names for data keys (annotation labels), registered by components.js.
const NAMES = new Map();
export const setNames = (pairs) => { for (const [k, v] of pairs) NAMES.set(k, v); };

export function humanise(key) {
  const k = String(key ?? '');
  return NAMES.get(k) ?? k.replace(/_/g, ' ');
}
