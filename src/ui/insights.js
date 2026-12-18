// Desktop depth: analytics, option comparison, per-case evidence report and CSV export.
// All figures are computed from the shared scenario state at the moment of viewing.

import { html, raw, esc, fmtTime, humanise } from './dom.js';
import { byId, taskOfCase, detectionsOf, crewSuggestions, activeTasksOfCrew } from '../domain/store.js';
import { dueStatus, accessWindowAt, accessWindowText } from '../domain/attention.js';
import { travelEstimateMin } from '../domain/geo.js';
import { CASE_STATUS_LABEL } from '../domain/lifecycle.js';

const MIN = 60e3;
const OPEN = ['CONFIRMED', 'PRIORITISED', 'ASSIGNED', 'IN_PROGRESS', 'AWAITING_VERIFICATION', 'ON_HOLD'];
const median = (xs) => {
  const v = xs.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return null;
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
};
const dur = (ms) => (ms === null ? 'n/a' : ms < 90 * MIN ? `${Math.round(ms / MIN)} min` : `${(ms / 3600e3).toFixed(1)} h`);
const firstEvent = (s, caseId, type) => s.activity.find((e) => e.entity === caseId && e.type === type)?.at;

/** Per-case timings in ms, from the audit log. */
function timings(s, k) {
  const obs = byId(s.observations, k.observationIds[0]);
  const t = taskOfCase(s, k.id);
  const at = (iso) => (iso ? Date.parse(iso) : null);
  const created = at(k.createdAt);
  const assigned = at(firstEvent(s, k.id, 'CREW_ASSIGNED') ?? t?.assignedAt);
  return {
    review: created && obs ? created - at(obs.ingestedAt ?? obs.eventTime) : null,
    assign: assigned && created ? assigned - created : null,
    field: t?.completedAt && assigned ? at(t.completedAt) - assigned : null,
    verify: k.closedAt && t?.completedAt ? at(k.closedAt) - at(t.completedAt) : null,
  };
}

function bars(rows, { unit = '', max = null, label = 'Value' } = {}) {
  const top = max ?? Math.max(1, ...rows.map((r) => r.value));
  return html`<div class="hbars" role="table" aria-label="${label}">${rows.map((r) => html`<div class="hbar" role="row" title="${r.label}: ${r.value}${unit}">
      <span class="hbar-l" role="rowheader">${r.label}</span>
      <span class="hbar-t" role="cell"><i style="width:${Math.max(r.value ? 2 : 0, (r.value / top) * 100)}%"></i></span>
      <span class="hbar-v num" role="cell">${r.value}${unit}</span></div>`)}</div>`;
}

export function viewAnalytics(s) {
  const closed = s.cases.filter((k) => k.status === 'CLOSED');
  const open = s.cases.filter((k) => OPEN.includes(k.status));
  const tim = s.cases.map((k) => timings(s, k));
  const overdue = open.filter((k) => dueStatus(k).state === 'overdue');
  const withEvidence = closed.filter((k) => (k.verification?.evidenceAssetIds ?? []).length > 0);
  const onTime = closed.filter((k) => k.dueAt && Date.parse(k.closedAt) <= Date.parse(k.dueAt));
  const tasks = s.tasks.filter((t) => t.quantity);
  const bagsMeasured = tasks.filter((t) => t.quantity.mode === 'measured').reduce((a, t) => a + t.quantity.bags, 0);
  const bagsEstimated = tasks.filter((t) => t.quantity.mode !== 'measured').reduce((a, t) => a + t.quantity.bags, 0);
  const kg = tasks.filter((t) => t.quantity.method === 'weighed').reduce((a, t) => a + (t.quantity.weightKg ?? 0), 0);
  const samples = s.tasks.filter((t) => t.samples).reduce((a, t) => a + t.samples.bottles, 0);
  const byZone = s.zones.map((z) => ({ label: z.name, value: s.cases.filter((k) => k.zoneId === z.id).length + s.history.filter((h) => h.zoneId === z.id && !h.caseId).length }));
  const byCrew = s.crews.map((c) => ({ label: c.name, value: s.tasks.filter((t) => t.crewId === c.id).length }));
  const byBand = ['HIGH', 'MEDIUM', 'LOW'].map((b) => ({ label: humanise(b.toLowerCase()), value: open.filter((k) => (k.priority?.override?.band ?? k.priority?.band) === b).length }));
  const stage = [['review', 'Report to case'], ['assign', 'Case to crew assigned'], ['field', 'Assigned to field work done'], ['verify', 'Field work to verified']];
  const tile = (n, l, sub, tone = '') => html`<div class="card kpi ${tone === 'warn' ? 'attn' : ''}"><div class="label">${l}</div><div class="value">${n}</div>${sub ? html`<div class="hint">${sub}</div>` : ''}</div>`;

  return html`<div class="page-head"><div><div class="eyebrow">Performance</div><h1>Analytics</h1>
      <div class="sub">Computed live from the shared scenario and its audit log. ${s.cases.length} cases, ${closed.length} closed; small numbers, so read them as a demonstration of the measures, not as results.</div></div>
      <div class="actions"><button class="btn" data-action="export-csv">Export cases (CSV)</button></div></div>
    <div class="kpis kpis-5">
      ${tile(open.length, 'Open cases', `${overdue.length} overdue`, overdue.length ? 'warn' : '')}
      ${tile(closed.length ? `${Math.round((withEvidence.length / closed.length) * 100)}%` : 'n/a', 'Closed with evidence', `${withEvidence.length} of ${closed.length} closed`)}
      ${tile(closed.filter((k) => k.dueAt).length ? `${Math.round((onTime.length / closed.filter((k) => k.dueAt).length) * 100)}%` : 'n/a', 'Closed on time', 'Against the due time set at priority')}
      ${tile(bagsMeasured, 'Bags removed, counted', `${bagsEstimated} more estimated${kg ? ` · ${kg} kg weighed` : ''}`)}
      ${tile(samples, 'Water samples taken', 'Marine Watch')}
    </div>
    <div class="grid-2">
      <div class="card"><div class="card-h"><h3>Time at each step (median)</h3><span class="meta">From the audit log</span></div><div class="card-b">
        <table class="grid"><thead><tr><th>Step</th><th class="num">Median</th><th class="num">Cases measured</th></tr></thead><tbody>
          ${stage.map(([key, label]) => { const v = tim.map((x) => x[key]); return html`<tr><td>${label}</td><td class="num">${dur(median(v))}</td><td class="num">${v.filter((x) => Number.isFinite(x)).length}</td></tr>`; })}
        </tbody></table>
        <div class="why">Each step starts when the previous one ends. A step with no measured cases shows n/a.</div></div></div>
      <div class="card"><div class="card-h"><h3>Open cases by priority</h3><span class="meta">${open.length} open</span></div><div class="card-b">${bars(byBand, { label: 'Open cases by priority' })}</div></div>
      <div class="card"><div class="card-h"><h3>Cases by zone</h3><span class="meta">Including earlier closed history</span></div><div class="card-b">${bars(byZone, { label: 'Cases by zone' })}
        <div class="why">Zones that keep coming back are candidates for prevention (bins, signs, patrol timing), not only clean-ups.</div></div></div>
      <div class="card"><div class="card-h"><h3>Tasks by crew</h3><span class="meta">All time in this scenario</span></div><div class="card-b">${bars(byCrew, { label: 'Tasks by crew' })}
        <div class="small muted" style="margin-top:8px">${s.crews.map((c) => `${c.name}: ${activeTasksOfCrew(s, c.id).length}/${c.capacity} active`).join(' · ')}</div></div></div>
    </div>`;
}

/** Options for a prioritised case: do nothing vs each available crew, with estimated finish against the due time. */
export function optionsPanel(s, k) {
  const zone = byId(s.zones, k.zoneId);
  const dets = k.observationIds.flatMap((oid) => detectionsOf(s, oid)).filter((d) => ['accepted', 'relabelled', 'uncertain'].includes(d.reviewStatus));
  const onSite = k.kind === 'sampling' ? 45 : 30 + 12 * dets.length;
  const now = Date.now();
  const due = k.dueAt ? Date.parse(k.dueAt) : null;
  const opts = crewSuggestions(s, k.id).map((o) => {
    const queue = o.active * 60;
    const travel = travelEstimateMin(o.crew.base, zone.centre);
    const finish = now + (queue + travel + onSite) * MIN;
    return { ...o, travel, queue, finish, meets: due ? finish <= due : true };
  });
  const usable = opts.filter((o) => !o.blocked);
  const best = usable.filter((o) => o.meets).sort((a, b) => a.finish - b.finish)[0] ?? usable.sort((a, b) => a.finish - b.finish)[0];
  const clock = (ms) => new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Dubai' }).format(new Date(ms));
  return html`<div class="options">
    <table class="grid compact"><thead><tr><th>Option</th><th class="num">Travel</th><th class="num">On site</th><th class="num">Done by</th><th>Due</th><th></th></tr></thead><tbody>
      <tr class="opt-base"><td><b>Do nothing</b><div class="small muted">${k.kind === 'sampling' ? 'The candidate sheen is not checked; if it is oil it spreads with the tide.' : 'Litter stays and spreads with the next high tide.'}</div></td><td class="num">-</td><td class="num">-</td><td class="num">-</td><td>${due ? html`<span class="due due-overdue">Misses</span>` : '-'}</td><td></td></tr>
      ${opts.map((o) => html`<tr class="${o === best ? 'opt-best' : ''} ${o.blocked ? 'opt-blocked' : ''}"><td><b>${o.crew.name}</b>${o === best ? html` <span class="chip plain opt-tag">Recommended</span>` : ''}<div class="small muted">${o.blocked ?? `${o.free} of ${o.crew.capacity} slots free${o.queue ? `, after ${o.active} current task${o.active === 1 ? '' : 's'}` : ''}`}</div></td>
        <td class="num">${o.blocked ? '-' : `~${o.travel} min`}</td><td class="num">${o.blocked ? '-' : `~${onSite} min`}</td><td class="num">${o.blocked ? '-' : clock(o.finish)}</td>
        <td>${o.blocked ? '' : due ? html`<span class="due ${o.meets ? 'due-ok' : 'due-overdue'}">${o.meets ? 'Meets' : 'Misses'}</span>` : ''}</td>
        <td>${o.blocked ? '' : html`<button class="btn sm ${o === best ? 'primary' : ''}" data-action="assign" data-id="${k.id}" data-crew="${o.crew.id}">Assign</button>`}</td></tr>`)}
    </tbody></table>
    <div class="why">Estimates: travel from crew base by straight-line distance, ${onSite} min on site (${k.kind === 'sampling' ? 'sampling' : `${dets.length} marked regions`}), 60 min per task already queued. Not routed times.</div>
  </div>`;
}

/** Self-contained printable evidence report for one case (opens in a new window). */
export function caseReportHtml(s, k) {
  const zone = byId(s.zones, k.zoneId);
  const t = taskOfCase(s, k.id);
  const obs = k.observationIds.map((id) => byId(s.observations, id));
  const dets = obs.flatMap((o) => detectionsOf(s, o.id));
  const assets = [...(t?.afterAssetIds ?? []), ...(k.recheckAssetIds ?? [])].map((id) => byId(s.assets, id)).filter(Boolean);
  const before = obs.map((o) => byId(s.assets, o.evidenceAssetId)).filter(Boolean);
  const imgSrc = (a) => a.src ?? a.dataUrl ?? '';
  const events = s.activity.filter((e) => e.entity === k.id || k.observationIds.includes(e.entity));
  const p = k.priority;
  const row = (a, b) => `<tr><th>${esc(a)}</th><td>${b}</td></tr>`;
  const n = (v) => esc(v === null || v === undefined ? '-' : Number(v));
  const base = location.href.replace(/[#?].*$/, '').replace(/[^/]*$/, '');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><base href="${esc(base)}"><title>${esc(k.ref)} evidence report</title>
<style>body{font:13px/1.5 system-ui,Segoe UI,sans-serif;color:#16241E;margin:32px;max-width:900px}h1{font-size:22px;margin:0}h2{font-size:15px;margin:24px 0 8px;border-bottom:1px solid #ddd;padding-bottom:4px}
table{border-collapse:collapse;width:100%}th,td{text-align:left;vertical-align:top;padding:5px 8px;border-bottom:1px solid #eee}th{width:180px;color:#44524B;font-weight:600}
.imgs{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}.imgs figure{margin:0}.imgs img{width:100%;border-radius:6px}.imgs figcaption{font-size:11px;color:#555}
.mode{display:inline-block;font-size:10px;font-weight:700;border:1px solid #ccc;border-radius:4px;padding:0 4px;text-transform:uppercase;color:#555}.foot{margin-top:28px;font-size:11px;color:#666}
@media print{body{margin:12mm}button{display:none}}</style></head><body>
<button onclick="print()" style="float:right">Print or save as PDF</button>
<h1>${esc(k.ref)} · ${esc(zone?.name ?? '')}</h1><div>${esc(CASE_STATUS_LABEL[k.status] ?? k.status)}${k.kind === 'sampling' ? ' · Water sampling' : ''} · generated ${esc(fmtTime(new Date().toISOString()))}</div>
<h2>Summary</h2><table>
${row('Created', `${esc(fmtTime(k.createdAt))} by ${esc(byId(s.users, k.createdBy)?.name ?? '')}`)}
${row('Priority', `${esc(p?.bandLabel ?? '')} (index ${n(p?.score)} / 100, ${esc(p?.method ?? '')})${p?.override ? `, overridden to ${esc(p.override.band.toLowerCase())}: ${esc(p.override.reason)}` : ''}`)}
${row('Due', k.dueAt ? `${esc(fmtTime(k.dueAt))}, ${esc(k.dueReason ?? '')}. ${esc(dueStatus(k).text)}` : 'Not set')}
${row('Crew', `${esc(byId(s.crews, k.crewId)?.name ?? 'Unassigned')}${t ? `, task ${esc(t.status)}` : ''}`)}
${t?.quantity ? row('Quantity', `${n(t.quantity.bags)} bags${t.quantity.weightKg !== null ? `, ${n(t.quantity.weightKg)} kg` : ''} <span class="mode">${esc(t.quantity.mode)}</span> (${esc(t.quantity.method)})`) : ''}
${t?.samples ? row('Samples', `${n(t.samples.bottles)} bottles: ${esc(t.samples.ids.join(', '))}, ${esc(t.samples.lab)}`) : ''}
${k.verification ? row('Outcome', `${esc(humanise(k.outcome))} by ${esc(byId(s.users, k.verification.by)?.name ?? '')}, ${esc(fmtTime(k.verification.at))}${k.verification.note ? `: ${esc(k.verification.note)}` : ''}`) : ''}
</table>
<h2>Observations</h2><table>${obs.map((o) => row(o.id, `${esc(o.title)} <span class="mode">${esc(o.sourceMode)}</span><br>${n(Number(o.location.coordinates[1]).toFixed(5))}, ${n(Number(o.location.coordinates[0]).toFixed(5))} (within ${n(o.location.uncertaintyM)} m) · ${esc(fmtTime(o.eventTime))} · ${esc(o.reportedBy)}`)).join('')}</table>
<h2>Annotations</h2><table>${dets.map((d) => row(humanise(d.label), `<span class="mode">${esc(d.kind)}</span> ${esc(d.reviewStatus)}${d.reviewReason ? `: ${esc(d.reviewReason)}` : ''}${d.score === null ? ' · no confidence score' : ` · score ${n(d.score)}`}`)).join('')}</table>
<h2>Priority factors</h2><table>${(p?.factors ?? []).map((f) => row(f.label, `${n(f.contribution)} / ${n(f.weight)} <span class="mode">${esc(f.mode)}</span> · ${esc(f.input)}${f.key === 'accessWindow' && accessWindowAt(s, k.zoneId) ? ` (when scored, ${esc(fmtTime(p.computedAt))}; now: ${esc(accessWindowText(accessWindowAt(s, k.zoneId)))})` : ''} · ${esc(f.note)}`)).join('')}</table>
<h2>Evidence</h2><div class="imgs">${[...before.map((a) => [a, 'Before']), ...assets.map((a) => [a, a.assetClass === 'DRONE_RECHECK' ? 'Drone re-check' : 'After'])].filter(([a]) => imgSrc(a)).map(([a, l]) => `<figure><img src="${esc(imgSrc(a))}" alt=""><figcaption>${esc(l)} · ${esc(fmtTime(a.capturedAt ?? ''))}${a.place?.distanceM != null ? ` · ${n(a.place.distanceM)} m from the site` : ''}${a.sha256 ? ` · sha256 ${esc(a.sha256.slice(0, 12))}` : ''}</figcaption></figure>`).join('')}</div>
<h2>Audit trail</h2><table>${events.map((e) => row(fmtTime(e.at), `${esc(e.summary)} <span style="color:#777">(${esc(byId(s.users, e.actorId)?.name ?? e.actorId)})</span>`)).join('')}</table>
<div class="foot">Dhafra Guard prototype, Tatweer Edition 2. Scenario data: people and cases are fictional; aerial imagery is AI-generated. Data modes are printed beside each value.</div>
</body></html>`;
}

/** CSV of all cases (no personal data beyond first names already shown in the app). */
export function casesCsv(s) {
  const cols = ['ref', 'zone', 'kind', 'status', 'priority_band', 'priority_index', 'created', 'due', 'due_state', 'crew', 'task_status', 'bags', 'quantity_mode', 'samples', 'outcome', 'closed'];
  // Quote every cell; a leading = + - @ would run as a formula in a spreadsheet, so prefix it.
  const q = (v) => { let t = String(v ?? ''); if (/^[=+\-@\t\r]/.test(t) && !/^-?\d/.test(t)) t = `'${t}`; return `"${t.replace(/"/g, '""')}"`; };
  const rows = s.cases.map((k) => {
    const t = taskOfCase(s, k.id);
    return [k.ref, byId(s.zones, k.zoneId)?.name, k.kind ?? 'cleanup', k.status, k.priority?.override?.band ?? k.priority?.band, k.priority?.score, k.createdAt, k.dueAt, dueStatus(k).state, byId(s.crews, k.crewId)?.name, t?.status, t?.quantity?.bags, t?.quantity?.mode, t?.samples?.bottles, k.outcome, k.closedAt].map(q).join(',');
  });
  return [cols.join(','), ...rows].join('\r\n');
}
