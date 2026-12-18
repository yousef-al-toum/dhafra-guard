// Sensors screen: telemetry contract, 24 h trends, quality states and the rules the readings feed.

import { html, raw, fmtAgo } from './dom.js';
import { SENSORS, seriesFor, sensorAlerts } from '../domain/sensors.js';
import { weatherDeskShell } from './weather.js';

const KIND = { weather: 'Weather', water: 'Water quality', tide: 'Tide', bin: 'Smart bin', soil: 'Soil (agro pilot)' };
const THRESH = { wind: 10, gust: 12, oil: 4, fill: 80 };
const CAVEAT = {
  vwc: 'Calibrated to this soil; a raw probe count is not moisture.',
  ec: 'Soil salinity, not drinking-water quality.',
  oil: 'Fluorescence screening: supports sampling, never confirms oil alone.',
};

function spark(pts, thr, unit) {
  const W = 220; const H = 46;
  const vs = pts.map((p) => p[1]);
  const lo = Math.min(...vs, thr ?? Infinity) - 0.5;
  const hi = Math.max(...vs, thr ?? -Infinity) + 0.5;
  const x = (i) => (i / (pts.length - 1)) * W;
  const y = (v) => H - ((v - lo) / (hi - lo || 1)) * H;
  const line = pts.map((p, i) => `${x(i).toFixed(1)},${y(p[1]).toFixed(1)}`).join(' ');
  const t = thr !== undefined ? `<line x1="0" x2="${W}" y1="${y(thr).toFixed(1)}" y2="${y(thr).toFixed(1)}" class="thr"/>` : '';
  const last = pts[pts.length - 1];
  return raw(`<svg class="spark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Last 24 hours, latest ${last[1].toFixed(1)} ${unit}${thr !== undefined ? `, limit ${thr}` : ''}">
    <title>Last 24 h: min ${Math.min(...vs).toFixed(1)}, max ${Math.max(...vs).toFixed(1)} ${unit}</title><polygon class="area" points="0,${H} ${line} ${W},${H}"/>${t}<polyline points="${line}"/><circle cx="${x(pts.length - 1).toFixed(1)}" cy="${y(last[1]).toFixed(1)}" r="3"/></svg>`);
}

const ICON = {
  weather: '<path d="M7 17a4 4 0 0 1 .5-8A5.5 5.5 0 0 1 18 10a3.5 3.5 0 0 1-.5 7z"/>',
  water: '<path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z"/>',
  tide: '<path d="M3 9c3-2.5 6 2.5 9 0s6 2.5 9 0M3 15c3-2.5 6 2.5 9 0s6 2.5 9 0"/>',
  bin: '<path d="M5 7h14M9 7V4h6v3M6.5 7l1 13h9l1-13"/>',
  soil: '<path d="M12 20v-7M12 13c0-4 3-6 7-6 0 4-3 6-7 6zM12 15c0-3-2.5-5-6-5 0 3 2.5 5 6 5zM4 20h16"/>',
};
const icon = (k) => raw(`<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICON[k]}</svg>`);

export function viewSensors() {
  const now = Date.now();
  const alerts = sensorAlerts(now);
  const reads = SENSORS.flatMap((sn) => sn.metrics.map(([m]) => seriesFor(sn, m, now).latest));
  const q = (k) => reads.filter((r) => r.quality === k).length;
  const stateOf = (sn) => { const qs = sn.metrics.map(([m]) => seriesFor(sn, m, now).latest.quality); return qs.includes('out_of_range') ? 'bad' : qs.includes('stale') ? 'stale' : 'ok'; };
  return html`<div class="page-head"><div><div class="eyebrow">Sensors</div><h1>Sensor network</h1>
      <div class="sub">Live weather for Al Dhafra on top; below, the scenario sensor network (water quality, tide, smart bins, a farm soil probe), each reading with its source, quality and calibration.</div></div></div>
    ${weatherDeskShell()}
    <section class="snet card">
      <div class="snet-h"><div><h2>Sensor network</h2><span>${SENSORS.length} stations · ${reads.length} readings every 30 minutes</span></div>
        <div class="snet-q"><span class="ok"><b>${q('ok')}</b>Quality OK</span><span class="st"><b>${q('stale')}</b>Stale</span><span class="bad"><b>${reads.length - q('ok') - q('stale')}</b>Out of range</span></div></div>
      <div class="rules">${alerts.map((a) => html`<div class="rule ${a.tone}"><span class="rdot">${raw(a.tone === 'info' ? '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 11v6M12 7h.01"/></svg>' : a.tone === 'good' ? '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 12.5l4 4 8-9"/></svg>' : '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 7v6M12 17h.01"/></svg>')}</span>
        <div><b>${a.title}</b><span class="rv">${a.value}</span><p>${a.rule}</p></div><span class="mono rs">${a.sensor}</span></div>`)}</div>
      <div class="snet-f">What the readings change: rules, not predictions.</div>
    </section>
    <div class="sensors">${SENSORS.map((sn) => html`<article class="card sens k-${sn.kind}">
      <div class="sens-h"><span class="sico">${icon(sn.kind)}<i class="sdot ${stateOf(sn)}"></i></span><div><b>${sn.name}</b><span class="mono">${sn.id} · ${KIND[sn.kind]}</span></div><span class="src src-${sn.source}">${sn.source === 'replayed' ? 'Replayed' : 'Simulated'}</span></div>
      ${sn.metrics.map(([m, label, unit]) => { const r = seriesFor(sn, m, now); const th = THRESH[m]; return html`<div class="metric">
        <div class="metric-t"><span>${label}</span><b class="num">${r.latest.value}<small> ${unit}</small></b></div>
        ${spark(r.pts, th, unit)}
        <div class="metric-m"><span class="q q-${r.latest.quality}">${r.latest.quality === 'ok' ? 'Quality OK' : r.latest.quality === 'stale' ? `Stale, last ${fmtAgo(r.latest.at)}` : 'Out of range'}</span>${th !== undefined ? html`<span>limit ${th} ${unit}</span>` : ''}${CAVEAT[m] ? html`<span class="cav">${CAVEAT[m]}</span>` : ''}</div></div>`; })}
      <div class="sens-f mono">calibration ${sn.calibration}</div></article>`)}</div>
    <div class="why" style="margin-top:12px">Contract per reading: sensorId, metric, value, unit, time, source_type (measured, replayed or simulated), quality (ok, stale, out of range) and calibration_id. A live sensor would post the same shape.</div>`;
}
