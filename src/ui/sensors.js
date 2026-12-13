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
    <title>Last 24 h: min ${Math.min(...vs).toFixed(1)}, max ${Math.max(...vs).toFixed(1)} ${unit}</title>${t}<polyline points="${line}"/><circle cx="${x(pts.length - 1).toFixed(1)}" cy="${y(last[1]).toFixed(1)}" r="3"/></svg>`);
}

export function viewSensors() {
  const now = Date.now();
  const alerts = sensorAlerts(now);
  return html`<div class="page-head"><div><div class="eyebrow">Sensors</div><h1>Sensor network</h1>
      <div class="sub">Live weather for Al Dhafra on top; below, the scenario sensor network (water quality, tide, smart bins, a farm soil probe), each reading with its source, quality and calibration.</div></div></div>
    ${weatherDeskShell()}
    <div class="card" style="margin-bottom:14px"><div class="card-h"><h3>What the readings change</h3><span class="meta">Rules, not predictions</span></div><div class="card-b sens-alerts">
      ${alerts.map((a) => html`<div class="ins ${a.tone}"><b>${a.title} <span class="mono small">${a.sensor}</span></b><span>${a.value}. ${a.rule}</span></div>`)}</div></div>
    <div class="sensors">${SENSORS.map((sn) => html`<article class="card sens">
      <div class="sens-h"><div><b>${sn.name}</b><span class="mono">${sn.id} · ${KIND[sn.kind]}</span></div><span class="src src-${sn.source}">${sn.source === 'replayed' ? 'Replayed' : 'Simulated'}</span></div>
      ${sn.metrics.map(([m, label, unit]) => { const r = seriesFor(sn, m, now); const th = THRESH[m]; return html`<div class="metric">
        <div class="metric-t"><span>${label}</span><b class="num">${r.latest.value}<small> ${unit}</small></b></div>
        ${spark(r.pts, th, unit)}
        <div class="metric-m"><span class="q q-${r.latest.quality}">${r.latest.quality === 'ok' ? 'Quality OK' : r.latest.quality === 'stale' ? `Stale, last ${fmtAgo(r.latest.at)}` : 'Out of range'}</span>${th !== undefined ? html`<span>limit ${th} ${unit}</span>` : ''}${CAVEAT[m] ? html`<span class="cav">${CAVEAT[m]}</span>` : ''}</div></div>`; })}
      <div class="sens-f mono">calibration ${sn.calibration}</div></article>`)}</div>
    <div class="why" style="margin-top:12px">Contract per reading: sensorId, metric, value, unit, time, source_type (measured, replayed or simulated), quality (ok, stale, out of range) and calibration_id. A live sensor would post the same shape.</div>`;
}
