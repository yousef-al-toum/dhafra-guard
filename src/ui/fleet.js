// Drone fleet status and health: readiness, batteries, service hours, firmware, issues, log.

import { html, fmtAgo, fmtTime } from './dom.js';
import { byId } from '../domain/store.js';
import { can } from '../domain/permissions.js';
import { healthOf, STATUS_LABEL } from '../domain/fleet.js';

const STATE_LABEL = { ok: 'Healthy', caution: 'Needs attention', grounded: 'Grounded' };

export function viewFleet(s, user) {
  const f = s.fleet;
  if (!f) return html`<div class="empty"><strong>No fleet data.</strong></div>`;
  const canAct = can(user, 'RECORD_PERMIT', s.roles).ok;
  const rows = f.aircraft.map((a) => ({ a, h: healthOf(f, a) }));
  const ready = rows.filter(({ a, h }) => h.state !== 'grounded' && a.status === 'READY').length;
  const grounded = rows.filter(({ a, h }) => h.state === 'grounded' || a.status === 'GROUNDED' || a.status === 'MAINTENANCE').length;
  const worn = f.batteries.filter((b) => f.aircraft.some((a) => a.batteries.includes(b.id)) && b.health < 80).length;
  const fw = rows.filter(({ a }) => a.firmware !== f.latestFirmware).length;
  const active = s.missions.filter((m) => m.status === 'APPROVED' || m.status === 'FLOWN');
  const tile = (n, l, hint, attn) => html`<div class="card kpi ${attn ? 'attn' : ''}"><div class="label">${l}</div><div class="value">${n}</div><div class="hint">${hint}</div></div>`;

  return html`<div class="page-head"><div><div class="eyebrow">Operations</div><h1>Drone fleet</h1>
      <div class="sub">Readiness, batteries, service hours and firmware for every aircraft at the ${f.base}. A drone that is grounded cannot be planned on a mission.</div></div></div>
    <div class="kpis kpis-5">
      ${tile(`${ready}/${f.aircraft.length}`, 'Ready to fly', `${active.length} mission${active.length === 1 ? '' : 's'} approved or flying`)}
      ${tile(grounded, 'Grounded or in maintenance', grounded ? 'See the reasons below' : 'All flyable', grounded > 0)}
      ${tile(worn, 'Battery packs below 80%', 'Retire at 70% health', worn > 0)}
      ${tile(fw, 'Firmware updates pending', `Latest ${f.latestFirmware}`, fw > 0)}
      ${tile(`${Math.round(f.aircraft.reduce((n, a) => n + a.flightHours, 0))} h`, 'Fleet flight hours', 'Since entering service')}
    </div>
    <div class="fleet">${rows.map(({ a, h }) => {
      const used = a.flightHours - a.lastServiceH;
      const pct = Math.min(100, (used / a.serviceEveryH) * 100);
      return html`<article class="card ac st-${h.state}">
        <div class="ac-h"><div><b>${a.id}</b><span>${a.model}</span></div>${(() => { const st = h.state === 'grounded' && a.status === 'READY' ? 'GROUNDED' : a.status; return html`<span class="ac-status s-${st}">${STATUS_LABEL[st] ?? st}</span>`; })()}</div>
        <div class="ac-health"><span class="hdot"></span><b>${STATE_LABEL[h.state]}</b>${h.reasons.length ? html`<ul>${h.reasons.map((r) => html`<li>${r}</li>`)}</ul>` : html`<span class="small muted">No open findings.</span>`}</div>
        <dl class="ac-kv"><dt>Role</dt><dd>${a.role}</dd><dt>Serial</dt><dd class="mono">${a.serial}</dd><dt>Last flight</dt><dd>${fmtAgo(a.lastFlightAt)}</dd><dt>Firmware</dt><dd>${a.firmware}${a.firmware !== f.latestFirmware ? html` <span class="due due-soon">update</span>` : ''}</dd><dt>Registration</dt><dd>${a.registration}</dd></dl>
        <div class="ac-svc"><div class="small"><b>${used.toFixed(1)} h</b> of ${a.serviceEveryH} h to next service</div><div class="bar"><i style="width:${pct}%" class="${pct >= 100 ? 'over' : pct > 90 ? 'near' : ''}"></i></div></div>
        <div class="ac-bats">${h.packs.map((b) => html`<div class="bat ${b.health < 70 ? 'dead' : b.health < 80 ? 'worn' : ''}" title="${b.id}: ${b.health}% health, ${b.cycles} cycles">
            <span class="bat-body"><i style="width:${b.health}%"></i></span><span class="small"><b>${b.id}</b> ${b.health}% · ${b.cycles} cycles</span>
            ${canAct && b.health < 80 ? html`<button class="btn sm" data-action="fleet" data-kind="retire_battery" data-id="${a.id}" data-battery="${b.id}">Retire</button>` : ''}</div>`)}</div>
        ${a.issues.length ? html`<div class="ac-issues">${a.issues.map((i) => html`<div class="iss ${i.severity}"><span>${i.severity === 'critical' ? 'Critical' : 'Minor'}</span><p>${i.text}</p>${canAct ? html`<button class="btn sm" data-action="fleet" data-kind="fix" data-id="${a.id}" data-issue="${i.id}">Mark fixed…</button>` : ''}</div>`)}</div>` : ''}
        ${canAct ? html`<div class="btn-row">
          <button class="btn sm" data-action="fleet" data-kind="service" data-id="${a.id}">Log service</button>
          ${a.status === 'GROUNDED' || a.status === 'MAINTENANCE' ? html`<button class="btn sm primary" data-action="fleet" data-kind="return" data-id="${a.id}">Return to service</button>` : html`<button class="btn sm danger" data-action="fleet" data-kind="ground" data-id="${a.id}">Ground…</button>`}</div>` : ''}
      </article>`;
    })}</div>
    <div class="card" style="margin-top:18px"><div class="card-h"><h3>Maintenance log</h3><span class="meta">Newest first</span></div>
      <table class="grid"><thead><tr><th>When</th><th>Drone</th><th>Work</th><th>By</th></tr></thead><tbody>
      ${f.log.map((l) => html`<tr><td class="small num">${fmtTime(l.at)}</td><td class="mono">${l.uav}</td><td>${l.text}</td><td class="small">${byId(s.users, l.by)?.name ?? ''}</td></tr>`)}</tbody></table>
      <div class="why" style="margin:0 18px 16px">Scenario fleet with generic aircraft classes. Telemetry such as battery health would come from the aircraft logs in a real deployment.</div></div>`;
}
