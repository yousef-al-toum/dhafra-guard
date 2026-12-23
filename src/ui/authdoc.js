// Printable documents for a mission: the simulated authorization and the post-flight report.
// Both are DEMONSTRATION documents: they say so on every page and have no legal effect.

import { esc } from './dom.js';
import { byId } from '../domain/store.js';
import { REGISTRY, LIMITS, ZONES, STATUS_LABEL, endOf, gstTime, gstDate, boundaryOf, reachM, pathLengthM, effectiveStatus } from '../domain/missionauth.js';
import { staticMapSvg } from './planmap.js';

const ft = (m) => Math.round(m / 0.3048);
const when = (iso) => (iso ? `${gstDate(iso)}, ${gstTime(iso)} GST` : '—');
const utc = (iso) => (iso ? `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC` : '');
function shortHash(str) { let h = 2166136261; for (const c of str) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return (h >>> 0).toString(16).toUpperCase().padStart(8, '0'); }

function frame(title, sub, body, rec) {
  return `<div class="adoc-ban">Demonstration document · Not a government permit · No legal effect</div>
    <div class="adoc-wm" aria-hidden="true">SIMULATION</div>
    <header class="adoc-h"><div class="adoc-brand"><img src="assets/brand/kit/emblem-transparent.png" alt="" width="40" height="40" onerror="this.remove()"><div><b>Dhafra Guard</b><span>Clean Coast · Al Dhafra</span></div></div>
      <div class="adoc-ttl"><span>${esc(sub)}</span><h1>${esc(title)}</h1></div>
      <dl class="adoc-id"><dt>Reference</dt><dd class="mono">${esc(rec.ref)}</dd><dt>Status</dt><dd>${esc(STATUS_LABEL[effectiveStatus(rec, new Date().toISOString())])}</dd><dt>Printed</dt><dd>${when(new Date().toISOString())}</dd></dl></header>
    ${body}
    <footer class="adoc-f"><p><b>About this document.</b> Produced by the Dhafra Guard hackathon prototype from scenario data. The "authority" is a simulation and no government system is connected. Registration, licence and Remote ID references are invented. Real flights in the UAE need the permissions required by the GCAA and the competent emirate authority, obtained through an authorised service.</p>
      <p class="mono">Plan fingerprint ${shortHash(JSON.stringify(rec.plan))} · Generated ${utc(new Date().toISOString())}</p></footer>`;
}

function open(html, name) {
  document.querySelector('.adoc-dlg')?.remove();
  const dlg = document.createElement('dialog');
  dlg.className = 'adoc-dlg';
  dlg.innerHTML = `<div class="adoc-bar"><b>${esc(name)}</b><span class="sim-flag">Simulation</span><span class="grow"></span><button type="button" class="btn sm" data-d="print">Print or save as PDF</button><button type="button" class="btn sm primary" data-d="close">Close</button></div><article class="adoc">${html}</article>`;
  document.body.appendChild(dlg);
  dlg.addEventListener('click', (e) => {
    const b = e.target.closest('[data-d]');
    if (!b) return;
    if (b.dataset.d === 'close') { dlg.close(); dlg.remove(); return; }
    document.documentElement.classList.add('printing-adoc');
    window.print();
    setTimeout(() => document.documentElement.classList.remove('printing-adoc'), 500);
  });
  dlg.addEventListener('close', () => dlg.remove());
  dlg.showModal();
}

export function authDocHtml(s, rec) {
  const p = rec.plan, d = rec.decision ?? {};
  const ac = REGISTRY.aircraft[p.uav] ?? {};
  const pilot = REGISTRY.pilots.find((x) => x.id === p.pilotId);
  const area = boundaryOf(p);
  const lat = area.map((q) => q[1]), lon = area.map((q) => q[0]);
  const name = (id) => byId(s.users, id)?.name ?? 'System';
  const body = `
    <section class="adoc-grid">
      <div class="adoc-card"><h2>1. Mission</h2><dl><dt>Title</dt><dd>${esc(p.title)}</dd><dt>Purpose</dt><dd>${esc(p.purpose)}</dd><dt>Objective</dt><dd>${esc(p.objective)}</dd><dt>Location</dt><dd>${esc(p.location ?? 'Al Mirfa Public Beach, Al Dhafra Region, Abu Dhabi')}</dd></dl></div>
      <div class="adoc-card"><h2>2. Aircraft and operator</h2><dl><dt>Aircraft</dt><dd>${esc(p.uav)} · ${esc(ac.model ?? '')}</dd><dt>Registration</dt><dd class="mono">${esc(ac.registration ?? '—')}</dd><dt>Remote ID</dt><dd class="mono">${esc(ac.remoteId ?? 'not reporting')}</dd>
        <dt>Operator</dt><dd>${esc(REGISTRY.operator.name)} · <span class="mono">${esc(REGISTRY.operator.ref)}</span></dd><dt>Pilot in command</dt><dd>${esc(pilot?.name ?? '—')} · <span class="mono">${esc(pilot?.licence ?? 'no licence')}</span></dd></dl></div>
    </section>
    <section class="adoc-card adoc-map"><h2>3. Approved operating area and route</h2>${staticMapSvg(p, { w: 720, h: 330 })}
      <p class="adoc-cap">Green: operating area (path buffered by ${p.bufferM ?? LIMITS.bufferM} m). White: route with ${p.path.length - 2} waypoints, ${(pathLengthM(p.path) / 1000).toFixed(2)} km. H: launch and recovery at ${p.launch[1].toFixed(5)} N, ${p.launch[0].toFixed(5)} E (WGS-84). Area bounds ${Math.min(...lat).toFixed(4)}–${Math.max(...lat).toFixed(4)} N, ${Math.min(...lon).toFixed(4)}–${Math.max(...lon).toFixed(4)} E. Hatched: scenario zones.</p></section>
    <section class="adoc-grid">
      <div class="adoc-card"><h2>4. Operating conditions</h2><table class="adoc-t">
        <tr><th>Operation</th><td>${esc(p.classification)}, furthest point ${Math.round(reachM(p))} m from the pilot</td></tr>
        <tr><th>Altitude</th><td>${p.minAltM} to ${p.maxAltM} m ${p.datum} (0 to ${ft(p.maxAltM)} ft) · scenario ceiling ${LIMITS.ceilingM} m</td></tr>
        <tr><th>Window</th><td>${when(p.startUtc)} to ${gstTime(endOf(p))} GST<br><span class="muted">${utc(p.startUtc)} to ${utc(endOf(p)).slice(11)}</span></td></tr>
        <tr><th>Validity</th><td>${d.validFrom ? `${when(d.validFrom)} to ${when(d.validTo)}` : 'Not yet approved'}</td></tr>
        <tr><th>Camera</th><td>${p.camera.use ? esc(p.camera.kind) : 'Not in use'}</td></tr></table></div>
      <div class="adoc-card"><h2>5. Conditions and restrictions</h2><ol class="adoc-ol">${(d.conditions ?? ['Pending decision']).map((c) => `<li>${esc(c)}</li>`).join('')}</ol>
        <h3>Scenario zones near the area</h3><ul class="adoc-ul">${ZONES.map((z) => `<li><b>${esc(z.name)}.</b> ${esc(z.rule)}</li>`).join('')}</ul></div>
    </section>
    <section class="adoc-grid">
      <div class="adoc-card"><h2>6. Emergency procedures</h2><dl><dt>Lost link</dt><dd>${esc(p.contingency.lostLink)}</dd><dt>Low battery</dt><dd>${esc(p.contingency.lowBattery)}</dd><dt>Fly-away</dt><dd>${esc(p.contingency.flyaway)}</dd><dt>Emergency</dt><dd>${esc(p.contingency.emergency)}</dd><dt>Termination</dt><dd>Acknowledge any provider notice, land as soon as safe and log it.</dd></dl></div>
      <div class="adoc-card"><h2>7. Decision</h2><dl><dt>Outcome</dt><dd>${d.outcome === 'APPROVED' ? 'Approved with conditions (simulated)' : d.outcome === 'REJECTED' ? 'Rejected (simulated)' : 'Pending'}</dd><dt>Decided</dt><dd>${when(d.at)}</dd><dt>Decided by</dt><dd>${esc(d.authority ?? 'Simulated authority')}</dd><dt>Request</dt><dd class="mono">${esc(rec.request?.ref ?? '—')} via ${esc(rec.request?.provider ?? '—')}</dd></dl></div>
    </section>
    <section class="adoc-card"><h2>8. Audit history</h2><table class="adoc-t adoc-hist"><thead><tr><th>When (GST)</th><th>Status</th><th>Note</th><th>By</th></tr></thead><tbody>
      ${rec.history.map((h) => `<tr><td>${gstDate(h.at)} ${gstTime(h.at)}</td><td>${esc(STATUS_LABEL[h.status] ?? h.status)}</td><td>${esc(h.note)}</td><td>${esc(name(h.by))}</td></tr>`).join('')}</tbody></table></section>`;
  return frame('Mission authorization', 'Simulated authorization · demonstration', body, rec);
}

export function flightReportHtml(s, rec) {
  const p = rec.plan, f = rec.flight ?? {}, d = rec.decision ?? {};
  const name = (id) => byId(s.users, id)?.name ?? 'System';
  const dur = f.start && f.end ? Math.max(1, Math.round((Date.parse(f.end) - Date.parse(f.start)) / 60000)) : 0;
  const has = (code) => (f.breaches ?? []).some((b) => b.code === code);
  const row = (label, ok, detail) => `<tr><th>${label}</th><td class="${ok ? 'ok' : 'bad'}">${ok ? 'Inside' : 'Alert'}</td><td>${detail}</td></tr>`;
  const obs = (f.scans ?? []).map((id) => byId(s.observations, id)).filter(Boolean);
  const cases = obs.map((o) => s.cases.find((k) => k.observationIds.includes(o.id))).filter(Boolean);
  const body = `
    <section class="adoc-kpis"><div><b>${dur}</b><span>min flown</span></div><div><b>${Math.round(f.maxAlt ?? 0)} m</b><span>max altitude (approved ${p.maxAltM})</span></div><div><b>${Math.round(f.maxDist ?? 0)} m</b><span>furthest from launch</span></div><div><b>${(f.breaches ?? []).length}</b><span>envelope alerts</span></div><div><b>${obs.length}</b><span>detections logged</span></div></section>
    <section class="adoc-card adoc-map"><h2>1. Flown track against the approved area</h2>${staticMapSvg(p, { w: 720, h: 330, track: f.track })}<p class="adoc-cap">Orange: simulated flown track. Green: approved operating area. ${f.track?.length ? '' : 'No track was recorded.'}</p></section>
    <section class="adoc-grid">
      <div class="adoc-card"><h2>2. Compliance with the authorization</h2><table class="adoc-t adoc-comp">
        ${row('Altitude', !has('ALTITUDE'), `Max ${Math.round(f.maxAlt ?? 0)} m against ${p.maxAltM} m AGL approved`)}
        ${row('Area', !has('BOUNDARY') && !has('RESTRICTED'), 'Operating area and scenario restricted area')}
        ${row('Time', !has('TIME'), `Flown ${f.start ? `${gstTime(f.start)} to ${gstTime(f.end ?? f.start)}` : '—'} within ${d.validFrom ? `${gstTime(d.validFrom)} to ${gstTime(d.validTo)}` : '—'} GST`)}
        ${row('Wildlife buffer', !has('ENV'), 'At or above 60 m over the roost buffer')}
        <tr><th>Battery</th><td class="ok">${f.battery ? `${f.battery[0]}% → ${f.battery[1]}%` : '—'}</td><td>Landed above the ${LIMITS.reservePct}% reserve: ${f.battery && f.battery[1] >= LIMITS.reservePct ? 'yes' : 'check'}</td></tr></table></div>
      <div class="adoc-card"><h2>3. Alerts and acknowledgements</h2>${(f.breaches ?? []).length ? `<ul class="adoc-ul">${f.breaches.map((b) => `<li><b>${gstTime(b.at)}</b> ${esc(b.msg)} ${b.ackAt ? `<span class="muted">acknowledged ${gstTime(b.ackAt)}</span>` : '<span class="bad">not acknowledged</span>'}</li>`).join('')}</ul>` : '<p>No envelope alerts. The flight stayed inside the approved altitude, area and time.</p>'}</div>
    </section>
    <section class="adoc-card"><h2>4. Environmental evidence</h2>${obs.length ? `<table class="adoc-t"><thead><tr><th>Record</th><th>What</th><th>Logged</th><th>Follow-up</th></tr></thead><tbody>${obs.map((o) => { const k = cases.find((c) => c.observationIds.includes(o.id)); return `<tr><td class="mono">${esc(o.id)}</td><td>${esc(o.title ?? 'Detection')}</td><td>${o.createdAt ? `${gstTime(o.createdAt)} GST` : ''}</td><td>${k ? `${esc(k.ref)} · ${esc(k.status.toLowerCase())}` : 'Waiting for review'}</td></tr>`; }).join('')}</tbody></table>` : '<p>No detections were logged on this flight.</p>'}</section>
    <section class="adoc-card"><h2>5. Mission history</h2><table class="adoc-t adoc-hist"><tbody>${rec.history.map((h) => `<tr><td>${gstTime(h.at)}</td><td>${esc(STATUS_LABEL[h.status] ?? h.status)}</td><td>${esc(h.note)}</td><td>${esc(name(h.by))}</td></tr>`).join('')}</tbody></table></section>`;
  return frame('Post-flight mission report', 'Simulated flight · demonstration', body, rec);
}

export const openAuthDoc = (s, rec) => open(authDocHtml(s, rec), `Authorization ${rec.ref}`);
export const openFlightReport = (s, rec) => open(flightReportHtml(s, rec), `Post-flight report ${rec.ref}`);
