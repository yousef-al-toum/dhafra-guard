// Field app for crew leads and field workers (phone-first). Shares the same
// canonical state and domain rules as the desktop command centre.

import { load, getState, act, reset, subscribe, takeNotice } from '../ui/persist.js';
import { html, raw, mount, $, fmtTime, fmtAgo, humanise } from '../ui/dom.js';
import { modeChip, statusChip, bandChip, evidenceViewer, assetMedia, mediaBoxStyle, ASSET_CLASS_LABEL, toast, formDialog, reportResult, compressImage, LOGO } from '../ui/components.js';
import { byId, currentUser, taskOfCase } from '../domain/store.js';
import { can } from '../domain/permissions.js';
import { TASK_STATUSES, TASK_STATUS_LABEL, nextTaskStatus } from '../domain/lifecycle.js';
import { travelEstimateMin } from '../domain/geo.js';

const FIELD_ROLES = ['FIELD_CREW_LEAD', 'FIELD_WORKER'];
const NEXT_LABEL = { accepted: 'Accept task', en_route: 'Leave for site', arrived: 'Arrived on site', in_progress: 'Start cleaning', completed: 'Mark work complete' };
let busy = false;

function route() {
  const [, view = 'tasks', id = null] = (location.hash || '#/tasks').split('/');
  return { view, id };
}

function ensureFieldIdentity() {
  const s = getState();
  const u = currentUser(s);
  if (!u || !FIELD_ROLES.includes(u.role)) act({ type: 'SET_IDENTITY', userId: 'usr_lead_a' });
}

function header(s, title, back) {
  const user = currentUser(s);
  const crew = byId(s.crews, user.crewId);
  return html`<header class="f-top">
    <div class="f-row">${back ? html`<a class="f-back" href="${back}" aria-label="Back">‹</a>` : html`<span class="brand-mark sm">${LOGO}</span>`}
      <div class="f-title"><b>${title}</b><span>${crew?.name ?? 'No crew'} · ${user.name}</span></div>
      <span class="demo-badge">DEMO</span></div>
    <label class="f-who">Acting as <select id="who">${s.users.filter((u) => FIELD_ROLES.includes(u.role)).map((u) => html`<option value="${u.id}" ${raw(u.id === user.id ? 'selected' : '')}>${u.name} · ${s.roles[u.role].short}</option>`)}</select></label>
  </header>`;
}

function syncNote() {
  return html`<div class="f-sync" role="status"><span class="dot ${navigator.onLine ? 'on' : 'off'}"></span>${navigator.onLine ? 'Online' : 'Offline'} · Saved on this device. This prototype has no server sync.</div>`;
}

function viewTasks(s) {
  const user = currentUser(s);
  const mine = s.tasks.filter((t) => t.crewId === user.crewId);
  const active = mine.filter((t) => t.status !== 'completed');
  const done = mine.filter((t) => t.status === 'completed');
  const card = (t) => {
    const k = byId(s.cases, t.caseId);
    const zone = byId(s.zones, k.zoneId);
    const crew = byId(s.crews, t.crewId);
    return html`<a class="f-card" href="#/task/${t.id}">
      <div class="f-row"><b>${k.ref}</b>${bandChip(k.priority)}<span style="margin-left:auto">${statusChip(t.status, TASK_STATUS_LABEL[t.status])}</span></div>
      <div class="f-zone">${zone.name}</div>
      <div class="f-meta">Assigned ${fmtAgo(t.assignedAt)} · ~${travelEstimateMin(crew.base, zone.centre)} min from base</div></a>`;
  };
  return html`${header(s, 'My tasks')}
    <main class="f-main">${syncNote()}
      <h2 class="f-h">Active <span>${active.length}</span></h2>
      ${active.length ? active.map(card) : html`<div class="f-empty"><b>No active tasks.</b>New assignments from the command centre appear here.</div>`}
      <a class="f-btn secondary" href="#/report">+ Report litter</a>
      ${done.length ? html`<h2 class="f-h">Completed <span>${done.length}</span></h2>${done.map(card)}` : ''}
      <button type="button" class="f-link" id="resetBtn">Reset demo scenario</button>
    </main>`;
}

function viewTask(s, id) {
  const t = byId(s.tasks, id);
  if (!t) return html`${header(s, 'Task', '#/tasks')}<main class="f-main"><div class="f-empty"><b>Task not found.</b><a href="#/tasks">Back to my tasks</a></div></main>`;
  const user = currentUser(s);
  const k = byId(s.cases, t.caseId);
  const zone = byId(s.zones, k.zoneId);
  const obs = byId(s.observations, k.observationIds[0]);
  const mineCrew = user.crewId === t.crewId;
  const next = nextTaskStatus(t.status);
  const progress = can(user, 'PROGRESS_TASK', s.roles);
  const canEvidence = mineCrew && can(user, 'ADD_FIELD_EVIDENCE', s.roles).ok && ['arrived', 'in_progress'].includes(t.status);
  const after = t.afterAssetIds.map((aid) => byId(s.assets, aid));
  const idx = TASK_STATUSES.indexOf(t.status);

  let primary = '';
  if (!mineCrew) primary = html`<div class="f-why">This task belongs to another crew.</div>`;
  else if (next && progress.ok) primary = html`<button type="button" class="f-btn" data-next="${next}">${NEXT_LABEL[next]}</button>
      ${next === 'completed' && !after.length ? html`<div class="f-why">Add an after photo first, or you will be asked why it is not possible.</div>` : ''}`;
  else if (next) primary = html`<div class="f-why">${progress.reason} Your crew lead moves the task forward; you can still add photos and quantities on site.</div>`;
  else primary = html`<div class="f-done">✓ Work completed ${fmtTime(t.completedAt)}. ${k.status === 'CLOSED' ? `Verified: ${humanise(k.outcome)}.` : 'Waiting for the reviewer to verify.'}</div>`;

  return html`${header(s, k.ref, '#/tasks')}
    <main class="f-main">${syncNote()}
      ${t.returnedReason && t.status === 'in_progress' ? html`<div class="note warn">Returned by reviewer: ${t.returnedReason}</div>` : ''}
      <section class="f-sec"><div class="f-row"><b>${zone.name}</b>${bandChip(k.priority)}</div>
        <div class="f-meta">${obs.location.coordinates[1].toFixed(4)}, ${obs.location.coordinates[0].toFixed(4)} ± ${obs.location.uncertaintyM} m (scenario-approximate)</div>
        <ol class="f-steps">${TASK_STATUSES.map((st, i) => html`<li class="${i < idx ? 'done' : i === idx ? 'now' : ''}">${TASK_STATUS_LABEL[st]}</li>`)}</ol>
        ${primary}</section>

      <section class="f-sec"><h3>What was reported</h3>${evidenceViewer(s, obs, { overlay: true, onlyAccepted: true })}
        <div class="f-meta">Boxes show reviewed litter. ${modeChip(obs.sourceMode)}</div></section>

      <section class="f-sec"><h3>After evidence</h3>
        ${after.length ? html`<div class="f-thumbs">${after.map((a) => html`<figure><div class="evidence"><div class="media ${a.kind === 'synthetic_scene' ? 'scene' : ''}" style="${mediaBoxStyle(a)}">${assetMedia(a)}</div></div>
          <figcaption>${ASSET_CLASS_LABEL[a.assetClass]} · ${fmtTime(a.capturedAt)}</figcaption></figure>`)}</div>` : html`<div class="f-meta">No after photo yet.</div>`}
        ${canEvidence ? html`<label class="f-btn secondary" for="photo">📷 Take or attach after photo</label>
          <input id="photo" type="file" accept="image/jpeg,image/png,image/webp" capture="environment" class="sr-only" data-task="${t.id}">
          <button type="button" class="f-link" data-demo-after="${t.id}">No camera? Use the synthetic demo after image</button>`
          : html`<div class="f-why">${mineCrew ? 'You can add after evidence once the crew has arrived on site.' : ''}</div>`}
      </section>

      <section class="f-sec"><h3>Quantity removed</h3>
        ${t.quantity ? html`<div class="f-q">${t.quantity.bags} bag${t.quantity.bags === 1 ? '' : 's'}${t.quantity.weightKg !== null ? ` · ${t.quantity.weightKg} kg` : ''} <span class="f-meta">(${t.quantity.method === 'estimated' ? 'estimate, not measured' : t.quantity.method})</span> ${modeChip(t.quantity.mode)}</div>` : html`<div class="f-meta">Not recorded.</div>`}
        ${canEvidence ? html`<button type="button" class="f-btn secondary" data-qty="${t.id}">${t.quantity ? 'Update quantity' : 'Record quantity'}</button>` : ''}
      </section>
    </main>`;
}

function viewReport(s) {
  return html`${header(s, 'Report litter', '#/tasks')}
    <main class="f-main">${syncNote()}
      <form id="reportForm" class="f-sec f-form" novalidate>
        <label>What did you see?<input name="title" required minlength="4" placeholder="e.g. Bottles and bags by the beach path"></label>
        <label>Zone<select name="zoneId">${s.zones.map((z) => html`<option value="${z.id}">${z.name}</option>`)}</select></label>
        <label>Photo<input name="photo" type="file" accept="image/jpeg,image/png,image/webp" capture="environment"></label>
        <label class="f-check"><input type="checkbox" name="useGps"> Use this device's location</label>
        <label>Notes<textarea name="note" rows="3"></textarea></label>
        <div class="f-meta">Your report goes to the coastal reviewer's queue. Photos stay on this device in the prototype. Avoid photographing people's faces or car plates.</div>
        <button class="f-btn" type="submit">Send report</button>
      </form>
    </main>`;
}

function render() {
  const s = getState();
  const { view, id } = route();
  const app = $('#app');
  if (view === 'task') mount(app, viewTask(s, id));
  else if (view === 'report') mount(app, viewReport(s));
  else mount(app, viewTasks(s));
  document.title = `Dhafra Guard Field · ${view}`;
}

function getPosition() {
  return new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(null);
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ coordinates: [p.coords.longitude, p.coords.latitude], uncertaintyM: Math.round(p.coords.accuracy) }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: 8000 },
    );
  });
}

async function onClick(e) {
  const t = e.target;
  if (busy) return;
  const nextBtn = t.closest('[data-next]');
  if (nextBtn) {
    const { id } = route();
    const to = nextBtn.dataset.next;
    let r = act({ type: 'TASK_PROGRESS', taskId: id, to });
    if (!r.ok && r.code === 'EVIDENCE') {
      const v = await formDialog({ title: 'Complete without an after photo?', intro: 'The reviewer will see this reason and may send the task back.', fields: [{ name: 'reason', label: 'Why is there no after photo?', type: 'textarea', min: 5 }], submitLabel: 'Complete anyway' });
      if (!v) return;
      r = act({ type: 'TASK_PROGRESS', taskId: id, to, exceptionReason: v.reason });
    }
    reportResult(r, `${TASK_STATUS_LABEL[to]}.`);
    return;
  }
  const demo = t.closest('[data-demo-after]');
  if (demo) {
    reportResult(act({ type: 'ADD_FIELD_EVIDENCE', taskId: demo.dataset.demoAfter, syntheticAfterOf: true }), 'Synthetic demo after image added (labelled as synthetic).');
    return;
  }
  const qty = t.closest('[data-qty]');
  if (qty) {
    const v = await formDialog({ title: 'Quantity removed', fields: [
      { name: 'bags', label: 'Bags filled', type: 'number', value: '0' },
      { name: 'method', label: 'How do you know?', type: 'select', value: 'counted', options: [{ value: 'counted', label: 'Counted the bags' }, { value: 'weighed', label: 'Weighed (enter kg)' }, { value: 'estimated', label: 'Estimate only' }] },
      { name: 'weightKg', label: 'Weight in kg (only if weighed)', type: 'number', step: '0.1', value: '' }], submitLabel: 'Save quantity' });
    if (v) reportResult(act({ type: 'RECORD_QUANTITY', taskId: qty.dataset.qty, bags: Number(v.bags), method: v.method, weightKg: v.weightKg === '' ? null : Number(v.weightKg) }), 'Quantity saved.');
    return;
  }
  if (t.id === 'resetBtn') {
    const v = await formDialog({ title: 'Reset the demo?', intro: 'Restores the starting scenario on this device, in every open tab.', fields: [], submitLabel: 'Reset', danger: true });
    if (v) { reset(); toast('Demo scenario reset.'); location.hash = '#/tasks'; }
  }
}

async function onChange(e) {
  const t = e.target;
  if (t.id === 'who') {
    act({ type: 'SET_IDENTITY', userId: t.value });
    toast(`Now acting as ${currentUser(getState()).name}.`);
  } else if (t.id === 'photo' && t.files?.[0]) {
    busy = true;
    toast('Compressing photo…', { ms: 1500 });
    try {
      const upload = await compressImage(t.files[0]);
      reportResult(act({ type: 'ADD_FIELD_EVIDENCE', taskId: t.dataset.task, upload }), 'After photo added.');
    } catch (err) {
      toast(err.message, { error: true });
    } finally {
      busy = false;
    }
  }
}

async function onSubmit(e) {
  if (e.target.id !== 'reportForm') return;
  e.preventDefault();
  if (busy) return;
  const f = new FormData(e.target);
  const action = { type: 'CREATE_OBSERVATION', title: String(f.get('title') ?? ''), zoneId: f.get('zoneId'), note: String(f.get('note') ?? '') };
  busy = true;
  try {
    const file = f.get('photo');
    if (file && file.size) action.upload = await compressImage(file);
    if (f.get('useGps')) {
      const pos = await getPosition();
      if (pos) Object.assign(action, pos, { precision: 'device_reported' });
      else toast('Location unavailable; the zone centre will be used.', { error: true });
    }
    const r = act(action);
    if (reportResult(r, `Report ${r.data?.observationId} sent to the review queue.`)) location.hash = '#/tasks';
  } catch (err) {
    toast(err.message, { error: true });
  } finally {
    busy = false;
  }
}

load();
ensureFieldIdentity();
document.addEventListener('click', onClick);
document.addEventListener('change', onChange);
document.addEventListener('submit', onSubmit);
window.addEventListener('hashchange', () => { render(); window.scrollTo(0, 0); });
window.addEventListener('online', render);
window.addEventListener('offline', render);
subscribe(render);
render();
const n = takeNotice();
if (n) toast(n, { error: true });
