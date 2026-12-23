// "Today's plan" on the Operations agent page: observations fused into incidents, scored, and the
// allocation layer's recommendation for each, with why, what was avoided, and what needs a person.
import { html } from './dom.js';
import { fuse, MODALITIES } from '../domain/incidents.js';
import { plan, naive } from '../domain/allocate.js';
import { can } from '../domain/permissions.js';
import { currentUser } from '../domain/store.js';

const pct = (x) => Math.round(x * 100);
const bar = (label, v, tone = '') => html`<span class="op-bar ${tone}" title="${label} ${pct(v)}%"><i style="width:${pct(v)}%"></i><b>${label}</b><em>${pct(v)}</em></span>`;
const ICON = { crew: '🧹', aircraft: '✈', monitor: '⏳', community: '📷' };

export function opsPlanSection(s, now = new Date().toISOString()) {
  const incs = fuse(s, { now });
  const p = plan(s, incs, { now });
  const nv = naive(s, incs, { now });
  const live = s.observations.filter((o) => o.status !== 'REJECTED').length;
  const merged = incs.filter((i) => i.observationIds.length > 1).length;
  const repeats = incs.reduce((t, i) => t + i.evidence.repeats, 0);
  const user = currentUser(s);
  const mayAssign = can(user, 'ASSIGN_CREW', s.roles).ok;
  const card = (a) => {
    const i = a.incident, o = a.option;
    const href = i.caseId ? `#/cases/${i.caseId}` : `#/observations/${i.observationIds[0]}`;
    return html`<li class="op-card">
      <div class="op-top"><a href="${href}"><b>${i.title}</b></a><span class="op-zone">${i.zoneName}</span></div>
      <div class="op-src">${i.modalities.map((m) => html`<span class="chip">${MODALITIES[m]?.label ?? m}</span>`)}
        ${i.observationIds.length > 1 ? html`<span class="chip tone-info">${i.observationIds.length} observations, one incident</span>` : ''}
        ${i.evidence.repeats ? html`<span class="chip tone-warn">${i.evidence.repeats} repeat upload${i.evidence.repeats > 1 ? 's' : ''}, counted once</span>` : ''}
        ${i.recurrenceOf ? html`<span class="chip tone-crit">Came back after ${i.recurrenceOf.ref}</span>` : ''}</div>
      <div class="op-bars">${bar('Severity', i.scores.severity, 'sev')}${bar('Sensitivity', i.scores.sensitivity)}${bar('Confidence', i.scores.confidence, 'conf')}${bar('Evidence', i.scores.evidenceQuality, 'conf')}${bar('Urgency', i.scores.urgency, 'sev')}</div>
      <div class="op-rec ${a.escalate ? 'esc' : ''}"><span class="op-ic" aria-hidden="true">${ICON[o?.kind] ?? '•'}</span><div>
        <b>${a.escalate ? 'Escalate to a person: no feasible response now' : o?.label ?? 'No option'}</b>${o?.costAed ? html` <span class="muted">· AED ${o.costAed.toLocaleString('en')}</span>` : ''}
        <div class="small">${i.verify.needed ? `Needs a closer look: ${i.verify.why}` : i.verify.why} ${o?.why?.[0] ?? ''}</div>
        ${a.approval ? html`<div class="small op-appr">Needs approval: ${a.approval}</div>` : ''}
      </div></div>
      <details class="small"><summary>Why not the others</summary><ul>${a.rejected.map((r) => html`<li><b>${r.label}</b>: ${r.why}</li>`)}</ul>
        ${i.links.length ? html`<p class="muted">Joined because: ${i.links.map((l) => l.why).join(' ')}</p>` : ''}</details>
    </li>`;
  };
  return html`<section class="ib-sec op-sec" id="opsPlan"><h2>Today's plan</h2>
    <p class="ib-muted">AI says what is there and how sure it is; the planner picks the best feasible use of crews and aircraft. Nothing is sent or flown until a person approves.</p>
    <div class="op-funnel">
      <div><b>${live}</b><span>observations</span></div><i aria-hidden="true">→</i>
      <div><b>${incs.length}</b><span>incidents${merged ? ` (${merged} merged)` : ''}</span></div><i aria-hidden="true">→</i>
      <div><b>${p.totals.incidents}</b><span>need a decision</span></div><i aria-hidden="true">→</i>
      <div><b>${p.totals.crewTrips} + ${p.totals.sorties}</b><span>crew trips + flights</span></div>
    </div>
    ${p.totals.incidents ? html`<ul class="op-list">${p.assignments.map(card)}</ul>` : html`<div class="ib-empty">No incident needs a decision right now.</div>`}
    <div class="op-cmp"><b>Against sending a drone and a crew to every observation</b> (same scenario, planning costs, simulated):
      <table class="tbl small"><thead><tr><th></th><th>Flights</th><th>Crew trips</th><th>Crew km</th><th>Cost, AED</th></tr></thead><tbody>
        <tr><td>This plan</td><td>${p.totals.sorties}</td><td>${p.totals.crewTrips}</td><td>${p.totals.travelKm}</td><td>${p.totals.costAed.toLocaleString('en')}</td></tr>
        <tr><td>Send everything</td><td>${nv.sorties}</td><td>${nv.crewTrips}</td><td>${nv.travelKm}</td><td>${nv.costAed.toLocaleString('en')}</td></tr>
      </tbody></table>
      <span class="muted">${p.exact ? `Exact search, ${p.explored.toLocaleString('en')} options checked.` : 'Search limit reached: best plan found so far.'} Scores are provisional rules, not calibrated probabilities.${repeats ? ` ${repeats} repeat upload${repeats > 1 ? 's' : ''} not counted as extra evidence.` : ''}${mayAssign ? '' : ' Sign in as a controller to act on it.'}</span></div>
  </section>`;
}
