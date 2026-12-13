// Drone fleet: a fleet-operations console. Readiness at a glance, one device card per
// aircraft with gauges, a 24-hour flight timeline, a battery bay and the maintenance log.

import { html, raw, fmtAgo, fmtTime } from './dom.js';
import { byId } from '../domain/store.js';
import { can } from '../domain/permissions.js';
import { healthOf, STATUS_LABEL } from '../domain/fleet.js';

const STATE = {
  ok: { label: 'Healthy', color: '#3FBF7F' },
  caution: { label: 'Attention', color: '#E0A43A' },
  grounded: { label: 'Grounded', color: '#E5534B' },
};
const STATUS_COLOR = { READY: '#3FBF7F', IN_FLIGHT: '#8B7CF6', CHARGING: '#4BA3D9', MAINTENANCE: '#E5534B', GROUNDED: '#E5534B' };
const batColor = (h) => (h < 70 ? '#E5534B' : h < 80 ? '#E0A43A' : '#3FBF7F');

// Small line icons (24px grid).
const ICON = {
  battery: '<rect x="3" y="7" width="16" height="10" rx="2"/><path d="M21 10v4"/>',
  wrench: '<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L4 17l3 3 5.3-5.3a4 4 0 0 0 5.4-5.4l-2.6 2.6-2.4-.6-.6-2.4z"/>',
  chip: '<rect x="6" y="6" width="12" height="12" rx="2"/><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  route: '<circle cx="6" cy="18" r="2"/><circle cx="18" cy="6" r="2"/><path d="M8 18h6a4 4 0 0 0 0-8h-4a4 4 0 0 1 0-8h6"/>',
  alert: '<path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18v.01"/>',
  check: '<circle cx="12" cy="12" r="9"/><path d="M8 12l3 3 5-6"/>',
  ban: '<circle cx="12" cy="12" r="9"/><path d="M5.6 5.6l12.8 12.8"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/>',
};
const icon = (name, size = 16) => html`<svg class="fx-i" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${raw(ICON[name])}</svg>`;

/** Ring gauge: pct 0..100, centre value and a caption under it. */
function ring(pct, color, value, caption, size = 64) {
  const r = size / 2 - 6, c = 2 * Math.PI * r, p = Math.max(0, Math.min(100, pct));
  return html`<div class="fx-ring" style="width:${size}px">
    <svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" role="img" aria-label="${caption}: ${value}">
      <circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="rgba(255,255,255,.09)" stroke-width="5"/>
      <circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="${color}" stroke-width="5" stroke-linecap="round"
        stroke-dasharray="${(c * p) / 100} ${c}" transform="rotate(-90 ${size / 2} ${size / 2})"/>
    </svg><b>${value}</b><span>${caption}</span></div>`;
}

/** Top view of the airframe, tinted by status; rotors spin while flying. */
function airframe(a, color) {
  const spin = a.status === 'IN_FLIGHT' ? 'spin' : '';
  const rotor = (x, y, r = 11) => html`<g class="rotor ${spin}" style="transform-origin:${x}px ${y}px"><circle cx="${x}" cy="${y}" r="${r}" fill="none" stroke="${color}" stroke-opacity=".45" stroke-width="1.5"/><path d="M${x - r + 2} ${y}h${2 * r - 4}" stroke="${color}" stroke-width="2" stroke-linecap="round"/></g>`;
  if (/fixed-wing/i.test(a.model)) {
    return html`<svg viewBox="0 0 120 90" class="fx-frame" aria-hidden="true">
      <path d="M8 40 L112 40 L112 50 L8 50 Z" fill="${color}" fill-opacity=".22" stroke="${color}" stroke-width="1.5" rx="3"/>
      <path d="M57 14 h6 v66 h-6z" fill="${color}" fill-opacity=".35" stroke="${color}" stroke-width="1.5"/>
      <path d="M44 76 h32 v6 h-32z" fill="${color}" fill-opacity=".22" stroke="${color}" stroke-width="1.5"/>
      <path d="M32 26 v38 M88 26 v38" stroke="${color}" stroke-width="2"/>
      ${rotor(32, 24, 9)}${rotor(32, 66, 9)}${rotor(88, 24, 9)}${rotor(88, 66, 9)}
      <circle cx="60" cy="45" r="5" fill="${color}"/></svg>`;
  }
  return html`<svg viewBox="0 0 120 90" class="fx-frame" aria-hidden="true">
    <path d="M30 17 L90 73 M90 17 L30 73" stroke="${color}" stroke-width="4" stroke-linecap="round" stroke-opacity=".8"/>
    ${rotor(30, 17)}${rotor(90, 17)}${rotor(30, 73)}${rotor(90, 73)}
    <rect x="47" y="33" width="26" height="24" rx="7" fill="#0B1F18" stroke="${color}" stroke-width="2"/>
    <circle cx="60" cy="58" r="4" fill="${color}"/><path d="M55 36 h10" stroke="${color}" stroke-width="2" stroke-linecap="round"/></svg>`;
}

function statusPill(st) {
  return html`<span class="fx-pill" style="--c:${STATUS_COLOR[st] ?? '#9AA59F'}"><i></i>${STATUS_LABEL[st] ?? st}</span>`;
}

/** 12-hour flight timeline, one lane per aircraft. */
function timeline(s, f) {
  const now = Date.now(), from = now - 12 * 3600e3, span = now - from;
  const x = (t) => Math.max(0, Math.min(100, ((t - from) / span) * 100));
  const hours = [];
  for (let h = Math.ceil(from / 3600e3) * 3600e3; h <= now; h += 3600e3) if (new Date(h).getUTCHours() % 2 === 0) hours.push(h);
  const hourLabel = (t) => new Date(t).toLocaleTimeString('en-GB', { timeZone: 'Asia/Dubai', hour: '2-digit', minute: '2-digit' });
  const flights = s.missions.filter((m) => m.flownAt && Date.parse(m.completedAt ?? m.flownAt) > from);
  return html`<div class="fx-tl">
    <div class="fx-tl-axis"><span></span><div>${hours.map((h) => html`<em style="left:${x(h)}%">${hourLabel(h)}</em>`)}<em class="now" style="left:100%">Now</em></div></div>
    ${f.aircraft.map((a) => {
      const mine = flights.filter((m) => m.uav === a.id);
      const planned = s.missions.filter((m) => m.uav === a.id && !m.flownAt && m.plannedAt && Date.parse(m.plannedAt) > from);
      const events = f.log.filter((l) => l.uav === a.id && Date.parse(l.at) > from);
      return html`<div class="fx-tl-row"><span class="mono">${a.id}</span><div class="fx-tl-lane">
        ${hours.map((h) => html`<i class="tick" style="left:${x(h)}%"></i>`)}
        ${mine.map((m) => { const l = x(Date.parse(m.flownAt)), r = x(Date.parse(m.completedAt ?? new Date(now).toISOString())); return html`<a class="fx-fl" href="#/wildlife" style="left:${l}%;width:${Math.max(1.2, r - l)}%" title="${m.ref} ${m.title}, ${hourLabel(Date.parse(m.flownAt))} to ${m.completedAt ? hourLabel(Date.parse(m.completedAt)) : 'now'}"><span>${m.ref}</span></a>`; })}
        ${planned.map((m) => html`<span class="fx-plan ${m.status === 'BLOCKED_PERMISSION' ? 'blocked' : ''}" style="left:${x(Date.parse(m.plannedAt))}%" title="${m.ref} ${m.title}: ${m.status === 'BLOCKED_PERMISSION' ? 'blocked, no permit yet' : 'planned'}"></span>`)}
        ${events.map((l) => html`<span class="fx-ev" style="left:${x(Date.parse(l.at))}%" title="${hourLabel(Date.parse(l.at))} ${l.text}"></span>`)}
      </div></div>`;
    })}
    <div class="fx-legend"><span><i class="lg-fl"></i>Flight</span><span><i class="lg-plan"></i>Planned</span><span><i class="lg-blk"></i>Blocked (permit)</span><span><i class="lg-ev"></i>Maintenance event</span></div>
  </div>`;
}

export function viewFleet(s, user) {
  const f = s.fleet;
  if (!f) return html`<div class="empty"><strong>No fleet data.</strong></div>`;
  const canAct = can(user, 'RECORD_PERMIT', s.roles).ok;
  const rows = f.aircraft.map((a) => {
    const h = healthOf(f, a);
    const st = h.state === 'grounded' && a.status === 'READY' ? 'GROUNDED' : a.status;
    return { a, h, st };
  });
  const count = (k) => rows.filter((r) => r.h.state === k).length;
  const ready = rows.filter(({ h, st }) => h.state !== 'grounded' && st === 'READY').length;
  const inUse = f.batteries.filter((b) => f.aircraft.some((a) => a.batteries.includes(b.id)));
  const worn = inUse.filter((b) => b.health < 80).length;
  const fw = rows.filter(({ a }) => a.firmware !== f.latestFirmware).length;
  const hours = Math.round(f.aircraft.reduce((n, a) => n + a.flightHours, 0));
  const dayAgo = Date.now() - 24 * 3600e3;
  const flown24 = s.missions.filter((m) => m.flownAt && Date.parse(m.flownAt) > dayAgo);
  const flightMin = Math.round(flown24.reduce((n, m) => n + (Date.parse(m.completedAt ?? new Date().toISOString()) - Date.parse(m.flownAt)) / 60000, 0));
  const total = f.aircraft.length;
  const seg = (k) => html`<i style="flex:${count(k)};background:${STATE[k].color}" title="${count(k)} ${STATE[k].label}"></i>`;
  const stat = (ic, value, label, warn) => html`<div class="fx-stat ${warn ? 'warn' : ''}">${icon(ic, 18)}<b>${value}</b><span>${label}</span></div>`;

  return html`<div class="page-head"><div><div class="eyebrow">Operations</div><h1>Drone fleet</h1>
      <div class="sub">${f.base}. Grounded drones cannot be planned on a mission.</div></div></div>
  <div class="fx">
    <section class="fx-hero">
      ${ring((ready / total) * 100, '#3FBF7F', `${ready}/${total}`, 'Ready to fly', 120)}
      <div class="fx-hero-mid">
        <div class="fx-health"><div class="fx-seg">${seg('ok')}${seg('caution')}${seg('grounded')}</div>
          <div class="fx-seg-l">${['ok', 'caution', 'grounded'].map((k) => html`<span><i style="background:${STATE[k].color}"></i>${STATE[k].label} <b>${count(k)}</b></span>`)}</div></div>
        <div class="fx-stats">
          ${stat('route', flown24.length, 'Flights, 24 h')}
          ${stat('clock', `${flightMin} min`, 'Airtime, 24 h')}
          ${stat('battery', worn, 'Packs under 80%', worn > 0)}
          ${stat('chip', fw, `Firmware behind ${f.latestFirmware}`, fw > 0)}
          ${stat('wrench', `${hours} h`, 'Fleet hours')}
        </div>
      </div>
    </section>

    <section class="fx-grid">${rows.map(({ a, h, st }) => {
      const color = STATE[h.state].color;
      const used = a.flightHours - a.lastServiceH;
      const svcLeft = Math.max(0, 100 - (used / a.serviceEveryH) * 100);
      const best = h.packs.length ? Math.max(...h.packs.map((b) => b.health)) : 0;
      const fwOk = a.firmware === f.latestFirmware;
      return html`<article class="fx-card st-${h.state}" style="--c:${color}">
        <header><div><b>${a.id}</b><span>${a.role}</span></div>${statusPill(st)}</header>
        <div class="fx-body">
          ${airframe(a, color)}
          <div class="fx-gauges">
            ${ring(best, batColor(best), `${best}%`, 'Best pack', 58)}
            ${ring(svcLeft, h.hoursToService <= 0 ? '#E5534B' : h.hoursToService <= 10 ? '#E0A43A' : '#3FBF7F', h.hoursToService <= 0 ? 'Due' : `${Math.round(h.hoursToService)} h`, 'To service', 58)}
            ${ring(fwOk ? 100 : 70, fwOk ? '#3FBF7F' : '#E0A43A', a.firmware, fwOk ? 'Firmware' : 'Update', 58)}
          </div>
        </div>
        <div class="fx-cells">${h.packs.map((b) => html`<span class="fx-cell" title="${b.id}: ${b.health}% health, ${b.cycles} cycles" style="--b:${batColor(b.health)}">
            <span class="cap"></span><span class="tank"><i style="height:${b.health}%"></i></span><em>${b.health}</em>
            ${canAct && b.health < 80 ? html`<button class="fx-x" data-action="fleet" data-kind="retire_battery" data-id="${a.id}" data-battery="${b.id}" title="Retire ${b.id}" aria-label="Retire ${b.id}">×</button>` : ''}</span>`)}
          <span class="fx-meta">${icon('clock', 13)} ${fmtAgo(a.lastFlightAt)}<br><span class="mono">${a.serial}</span></span></div>
        <div class="fx-state" style="--c:${color}">${icon(h.state === 'ok' ? 'check' : h.state === 'grounded' ? 'ban' : 'alert', 15)}
          <span>${h.reasons[0] ?? 'All checks passed'}${h.reasons.length > 1 ? html` <em title="${h.reasons.slice(1).join(' ')}">+${h.reasons.length - 1}</em>` : ''}</span>
          ${canAct && a.issues[0] ? html`<button class="fx-btn" data-action="fleet" data-kind="fix" data-id="${a.id}" data-issue="${a.issues[0].id}">Fixed</button>` : ''}</div>
        ${canAct ? html`<footer>
          <button class="fx-btn" data-action="fleet" data-kind="service" data-id="${a.id}">${icon('wrench', 14)} Service</button>
          ${st === 'GROUNDED' || st === 'MAINTENANCE'
            ? html`<button class="fx-btn go" data-action="fleet" data-kind="return" data-id="${a.id}">${icon('undo', 14)} Return</button>`
            : html`<button class="fx-btn stop" data-action="fleet" data-kind="ground" data-id="${a.id}">${icon('ban', 14)} Ground</button>`}
          <span class="fx-model">${a.model}</span></footer>` : html`<footer><span class="fx-model">${a.model}</span></footer>`}
      </article>`;
    })}</section>

    <section class="fx-panel"><div class="fx-ph"><h3>Last 12 hours</h3><span>Hover a bar for details</span></div>${timeline(s, f)}</section>

    <div class="fx-two">
      <section class="fx-panel"><div class="fx-ph"><h3>Battery bay</h3><span>Retire at 70%</span></div>
        <div class="fx-bay">${f.batteries.map((b) => { const on = f.aircraft.find((a) => a.batteries.includes(b.id)); return html`<div class="fx-pack ${on ? '' : 'off'}" style="--b:${batColor(b.health)}" title="${b.id}: ${b.health}% health, ${b.cycles} cycles${on ? `, on ${on.id}` : ', retired'}">
          <span class="tank"><i style="height:${b.health}%"></i></span><b>${b.health}%</b><span class="mono">${b.id}</span><em>${b.cycles} cyc</em></div>`; })}</div></section>
      <section class="fx-panel"><div class="fx-ph"><h3>Maintenance log</h3><span>Newest first</span></div>
        <ol class="fx-log">${f.log.map((l) => html`<li><span class="dot ${/ground/i.test(l.text) ? 'bad' : ''}"></span><div><b class="mono">${l.uav}</b> ${l.text}<small>${fmtTime(l.at)} · ${byId(s.users, l.by)?.name ?? ''}</small></div></li>`)}</ol></section>
    </div>
    <p class="fx-note">Scenario fleet with generic aircraft classes. In a real deployment battery health and hours come from the aircraft flight logs.</p>
  </div>`;
}
