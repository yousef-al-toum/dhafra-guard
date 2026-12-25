// Satellite intelligence: real Sentinel-2 analysis (cached by tools/satellite/pipeline.py) turned
// into candidate areas, a recommended response and one click into the review queue.

import { html, raw, esc, $, $$, pageHead } from './dom.js';
import { getState, act } from './persist.js';
import { toast } from './components.js';
import { can } from '../domain/permissions.js';
import { recommendResponse, provenanceLine, ageDays, zoneFor, DEPLOYMENTS, deploymentOf } from '../domain/satellite.js';
import { currentUser } from '../domain/store.js';
import { resolutionCard, mountResolution } from './resolution.js';

const BASE = 'data/satellite';
const cache = { index: null, regions: {}, runs: [], error: null };
const ui = { region: 'mirfa_coast', layer: 'rgb', sel: null, split: 50, showAll: false };

const LAYERS = [
  ['rgb', 'True colour', null],
  ['ndvi', 'Green cover (NDVI)', 'ndvi_recent.png'],
  ['change', 'Change in green cover', 'ndvi_change.png'],
  ['ndmi', 'Moisture (NDMI)', 'ndmi_recent.png'],
  ['mndwi', 'Water (MNDWI)', 'mndwi_recent.png'],
];
const LEGEND = {
  ndvi: ['Bare', 'Dense green'], change: ['Less green', 'More green'], ndmi: ['Dry', 'Moist'], mndwi: ['Land', 'Water'],
};
const KIND_TONE = { vegetation_loss: 'crit', moisture_stress: 'warn', water_change: 'info', surface_disturbance: 'warn', vegetation_gain: 'ok' };

async function getJson(url) {
  const r = await fetch(url, { cache: 'no-cache' });
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  return r.json();
}

async function loadRegion(key) {
  if (cache.regions[key]) return cache.regions[key];
  const [manifest, anomalies, series] = await Promise.all([
    getJson(`${BASE}/${key}/manifest.json`), getJson(`${BASE}/${key}/anomalies.geojson`), getJson(`${BASE}/${key}/timeseries.json`).catch(() => []),
  ]);
  cache.regions[key] = { manifest, features: anomalies.features ?? [], series };
  return cache.regions[key];
}

export function viewSatellite() {
  return html`${pageHead({
    title: 'Satellite intelligence',
    actions: html`<button type="button" class="btn sm primary" data-sat-tour>Guided demo</button>`,
    sub: 'Real Sentinel-2 images of Al Dhafra. Each new pass, every 2 to 5 days, is compared with the passes before it. It shows where to look, not what is there.',
    about: html`<p>Each candidate area is computed from public Copernicus Sentinel-2 Level-2A images (10 to 20 m pixels) by <code>tools/satellite/pipeline.py</code>: cloud masking, spectral indices, the newest pass compared with the clear passes of the previous weeks, and a test for change that is both large and unusual against normal pass-to-pass variation. Results are cached in this app, so the page works offline. Passes come every 2 to 5 days at about 11:00 UAE time and are ready about 3 hours later. It is not a live feed: hours-scale checks come from public reports and drones.</p>
      <p>Satellite cannot see a bottle, a net or an animal, and cannot tell dumped waste from earthworks. Every candidate goes to a person before anyone is sent.</p>`,
  })}
  <div id="satRoot" class="sat"><div class="card"><div class="card-b sat-loading">Loading the cached satellite analysis…</div></div></div>`;
}

export async function mountSatellite() {
  const root = $('#satRoot');
  if (!root) return;
  try {
    cache.index ??= await getJson(`${BASE}/index.json`);
    cache.runs = await getJson(`${BASE}/runs.json`).catch(() => []);
    const keys = Object.keys(cache.index.regions ?? {});
    if (!keys.length) throw new Error('no regions in the index');
    if (!keys.includes(ui.region)) ui.region = keys[0];
    await loadRegion(ui.region);
    paint();
  } catch (e) {
    root.innerHTML = html`<div class="card"><div class="card-b"><strong>Satellite analysis not available.</strong>
      <p class="small muted">The cached results could not be read (${e.message}). Nothing is shown in their place. Run <code>python tools/satellite/pipeline.py</code> with internet access to rebuild them.</p></div></div>`.value;
  }
}

const pxOf = (m, [lon, lat]) => [((lon - m.bbox[0]) / (m.bbox[2] - m.bbox[0])) * m.grid.width, ((m.bbox[3] - lat) / (m.bbox[3] - m.bbox[1])) * m.grid.height];

function paint() {
  const root = $('#satRoot');
  if (!root) return;
  const s = getState();
  const user = currentUser(s);
  const R = cache.regions[ui.region];
  const m = R.manifest;
  const feats = R.features;
  const listed = ui.showAll ? feats : feats.filter((f) => f.properties.kind !== 'vegetation_gain').slice(0, 8);
  const sel = feats.find((f) => f.properties.id === ui.sel) ?? listed[0] ?? null;
  ui.sel = sel?.properties.id ?? null;
  const age = ageDays(m.latest_acquisition);
  const layer = LAYERS.find(([k]) => k === ui.layer) ?? LAYERS[0];
  const top = layer[2] ? `${BASE}/${ui.region}/${layer[2]}` : `${BASE}/${ui.region}/latest_rgb.jpg`;
  const W = m.grid.width; const H = m.grid.height;
  const logged = new Map(s.observations.filter((o) => o.satelliteRef).map((o) => [o.satelliteRef, o]));

  const polys = feats.map((f) => {
    const p = f.properties;
    const pts = f.geometry.coordinates[0].map((c) => pxOf(m, c).map((v) => v.toFixed(1)).join(',')).join(' ');
    return `<polygon points="${pts}" class="sat-poly k-${p.kind} ${p.id === ui.sel ? 'is-sel' : ''} ${logged.has(p.id) ? 'is-logged' : ''}" data-sat="${p.id}"><title>${esc(p.id)}: ${esc(p.label)}, ${p.area_ha} ha</title></polygon>`;
  }).join('');
  const selRing = sel ? (() => {
    const [x, y] = pxOf(m, sel.properties.centre);
    const r = Math.max(14, Math.sqrt(sel.properties.pixels) * 1.6);
    return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r.toFixed(1)}" class="sat-ring"/>`;
  })() : '';

  const regionTabs = Object.entries(cache.index.regions).map(([k, r]) => html`<button type="button" class="seg-b" data-sat-region="${k}" aria-pressed="${k === ui.region}">${r.name}</button>`);
  const layerTabs = LAYERS.map(([k, l]) => html`<button type="button" class="seg-b" data-sat-layer="${k}" aria-pressed="${k === ui.layer}">${l}</button>`);
  const conf = (p) => html`<span class="chip tone-${p.confidence_band === 'high' ? 'ok' : p.confidence_band === 'medium' ? 'warn' : 'muted'}" title="Rule-based score from persistence, size and data quality. Not a probability.">${p.confidence_band} · score ${Number(p.confidence).toFixed(2)}</span>`;

  const list = listed.length ? listed.map((f) => {
    const p = f.properties;
    const o = logged.get(p.id);
    return html`<button type="button" class="sat-item ${p.id === ui.sel ? 'is-sel' : ''}" data-sat="${p.id}">
      <span class="sat-dot k-${p.kind}"></span><span class="sat-it"><b>${p.label}</b><small>${p.area_ha} ha · ${p.id}${o ? ` · logged ${o.id}` : ''}</small></span>${conf(p)}</button>`;
  }) : html`<p class="small muted">No change stood out since the previous passes in this region. That is a result too: nothing to send people to.</p>`;

  let detail = '';
  if (sel) {
    const p = sel.properties;
    const rec = recommendResponse(s, p, { regionKind: m.kind });
    const o = logged.get(p.id);
    const allowed = can(user, 'SATELLITE_INTAKE', s.roles).ok;
    const canLog = Boolean(p.crop) && !o && allowed;
    detail = html`<div class="sat-detail">
      <div class="sat-d-h"><span class="sat-dot k-${p.kind}"></span><div><h3>${p.label}</h3><div class="small muted">${p.id} · ${p.centre[1].toFixed(4)}, ${p.centre[0].toFixed(4)} · ${p.area_ha} ha</div></div></div>
      ${p.crop ? html`<div class="sat-pair"><figure><img src="${p.crop.before}" alt="Previous clear passes"><figcaption>Before (median of ${m.baseline.scenes.length} passes to ${m.previous_pass ?? m.baseline.window[1]})</figcaption></figure><figure><img src="${p.crop.after}" alt="Latest clear pass"><figcaption>Now (${m.recent.scenes.length > 1 ? `${m.recent.scenes.length} newest passes` : `pass of ${m.latest_acquisition}`})</figcaption></figure></div>` : ''}${p.crop ? html`<p class="small muted">Grey: cloud or shadow in every pass, masked out.</p>` : ''}
      <p class="small">${p.explanation} <span class="muted">Could be: ${p.could_be}</span></p>
      <dl class="sat-facts">
        <dt>Measured change</dt><dd>${p.index.toUpperCase()} ${p.baseline} → ${p.recent} (${p.change > 0 ? '+' : ''}${p.change}), ${p.z}× normal spread</dd>
        <dt>Confidence</dt><dd>${conf(p)} <span class="muted small">seen in ${Math.round(p.persistence * 100)}% of the newest passes; ${p.obs_baseline} + ${p.obs_recent} clear looks</span></dd>
        <dt>Severity</dt><dd>${Math.round(p.severity * 100)} / 100 <span class="muted small">size, strength and how sensitive the place is</span></dd>
      </dl>
      <div class="sat-rec tone-${rec.action}">
        <div class="sat-rec-h"><span class="small">Recommended</span><b>${rec.label}</b><span class="sat-cost">${rec.cost}</span></div>
        <ul>${rec.why.map((w) => html`<li>${w}</li>`)}</ul>
        ${rec.alternatives.length ? html`<div class="small muted">Also possible: ${rec.alternatives.map((a) => html`<span>${a.label} (${a.cost}): ${a.note}</span> `)}</div>` : ''}
        <div class="small sat-human">${rec.human}</div>
      </div>
      <div class="btn-row">
        ${o ? html`<a class="btn primary sm" href="#/observations/${o.id}">Open ${o.id} in review</a>`
          : html`<button type="button" class="btn primary sm" data-sat-log="${p.id}" ${raw(canLog ? '' : 'aria-disabled="true"')} title="${!p.crop ? 'Only the strongest candidates carry an image crop.' : !allowed ? 'Your role cannot log satellite candidates.' : ''}">Send to review queue</button>`}
      </div>
    </div>`;
  }

  const series = R.series ?? [];
  const trend = series.length > 3 ? trendSvg(series, m.kind) : '';
  root.innerHTML = html`
    <div class="sat-bar">
      <div class="seg" role="group" aria-label="Region">${regionTabs}</div>
      <span class="sat-age" title="${provenanceLine(m)}"><b>Latest clear pass ${m.latest_acquisition}</b> · ${age === 0 ? 'today' : `${age} day${age === 1 ? '' : 's'} ago`} · not a live feed</span>
      <span class="sat-mode small muted">Deployment: <b>${DEPLOYMENTS[deploymentOf(s)].label}</b> <a href="#/overview" data-goto-deploy>change</a></span>
    </div>
    <div class="sat-grid">
      <div class="card sat-stage-card">
        <div class="sat-tools"><div class="seg sm" role="group" aria-label="Layer">${layerTabs}</div>
          ${LEGEND[ui.layer] ? html`<span class="sat-legend l-${ui.layer}"><span>${LEGEND[ui.layer][0]}</span><i></i><span>${LEGEND[ui.layer][1]}</span></span>` : html`<span class="small muted">Drag the line: previous passes on the left, latest pass on the right</span>`}</div>
        <div class="sat-stage" id="satStage" style="aspect-ratio:${W} / ${H}">
          <img class="sat-under" src="${BASE}/${ui.region}/baseline_rgb.jpg" alt="Previous clear passes, true colour" draggable="false">
          <div class="sat-top" style="clip-path:inset(0 0 0 ${ui.layer === 'rgb' ? ui.split : 0}%)">
            ${ui.layer !== 'rgb' ? html`<img src="${BASE}/${ui.region}/latest_rgb.jpg" alt="" draggable="false" class="sat-dim">` : ''}
            <img src="${top}" alt="${layer[1]}, latest" draggable="false"></div>
          ${raw(`<svg class="sat-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">${polys}${selRing}</svg>`)}
          ${ui.layer === 'rgb' ? html`<div class="sat-split" style="left:${ui.split}%" id="satSplit" role="slider" tabindex="0" aria-label="Compare previous passes and latest pass" aria-valuenow="${Math.round(ui.split)}" aria-valuemin="0" aria-valuemax="100"><span></span></div>
            <span class="sat-tag l">Before · to ${m.previous_pass ?? m.baseline.window[1]}</span><span class="sat-tag r">Latest · ${m.latest_acquisition}</span>` : ''}
        </div>
        <div class="sat-src small muted">${provenanceLine(m)} Contains modified Copernicus Sentinel data ${m.latest_acquisition.slice(0, 4)}.</div>
      </div>
      <div class="card sat-side">
        <div class="card-h"><h3>Candidate areas</h3><span class="meta">${feats.length} change area${feats.length === 1 ? '' : 's'} found${feats.length > listed.length ? html` · top ${listed.length} shown · <button type="button" class="linkish" data-sat-all>${ui.showAll ? 'show top' : 'show all'}</button>` : ''}</span></div>
        <div class="card-b"><div class="sat-list">${list}</div>${detail}</div>
      </div>
    </div>
    ${resolutionCard()}
    <details class="card sat-more"><summary class="card-h"><h3>Trend since 2024, method and limits</h3></summary><div class="card-b">
      ${trend}
      <div class="sat-cols"><div><h4>Method</h4><ol class="small">${m.method.map((x) => html`<li>${x}</li>`)}</ol></div>
      <div><h4>Limits</h4><ul class="small">${m.limits.map((x) => html`<li>${x}</li>`)}</ul>
      <h4>Pipeline runs</h4>${cache.runs.length ? html`<table class="tbl small sat-runs"><thead><tr><th>Run (UTC)</th><th>Regions</th><th>Scenes</th><th>Candidates</th><th>Newest image</th></tr></thead><tbody>${cache.runs.slice(-6).reverse().map((r) => html`<tr><td>${r.started_utc.slice(0, 16).replace('T', ' ')}</td><td>${r.regions.length}</td><td>${r.scenes_read}</td><td>${r.candidates}</td><td>${r.latest_acquisition}</td></tr>`)}</tbody></table>` : html`<p class="small muted">No run history recorded.</p>`}
      <h4>Scenes used</h4><p class="small mono">${m.recent.scenes.map((x) => x.id).join(', ')}</p>
      <p class="small muted">Before: ${m.baseline.scenes.length} clear passes, ${m.baseline.window.join(' to ')}. Generated ${m.generated_utc.slice(0, 16).replace('T', ' ')} UTC.</p></div></div>
    </div></details>`.value;
  wire(root);
}

function trendSvg(rows, kind) {
  const key = kind === 'coast' ? 'water_pct' : 'ndvi_veg';
  const pts = rows.filter((r) => r[key] != null);
  if (pts.length < 4) return '';
  const W = 640; const H = 120; const P = 26;
  const t0 = Date.parse(pts[0].date); const t1 = Date.parse(pts.at(-1).date);
  const vs = pts.map((r) => r[key]); const lo = Math.min(...vs); const hi = Math.max(...vs);
  const x = (d) => P + ((Date.parse(d) - t0) / (t1 - t0 || 1)) * (W - 2 * P);
  const y = (v) => H - P - ((v - lo) / (hi - lo || 1)) * (H - 2 * P);
  const line = pts.map((r) => `${x(r.date).toFixed(1)},${y(r[key]).toFixed(1)}`).join(' ');
  const years = [...new Set(pts.map((r) => r.date.slice(0, 4)))].map((yr) => `<text x="${x(`${yr}-01-01` < pts[0].date ? pts[0].date : `${yr}-01-01`).toFixed(0)}" y="${H - 6}" class="ax">${yr}</text>`).join('');
  const label = key === 'water_pct' ? 'Share of the region that is water (%)' : 'Mean green cover (NDVI) of vegetated pixels';
  return raw(`<figure class="sat-trend"><figcaption class="small"><b>${label}</b>, ${pts.length} clear passes · range ${lo} to ${hi}</figcaption>
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${label} over time"><polyline points="${line}" class="ln"/>${pts.map((r) => `<circle cx="${x(r.date).toFixed(1)}" cy="${y(r[key]).toFixed(1)}" r="2.2" class="pt"><title>${r.date}: ${r[key]}</title></circle>`).join('')}${years}</svg></figure>`);
}

function wire(root) {
  mountResolution();
  $$('[data-sat-region]', root).forEach((b) => b.addEventListener('click', async () => {
    ui.region = b.dataset.satRegion; ui.sel = null;
    try { await loadRegion(ui.region); } catch (e) { toast(`Could not read the cached analysis: ${e.message}`, { error: true }); return; }
    paint();
  }));
  $$('[data-sat-layer]', root).forEach((b) => b.addEventListener('click', () => { ui.layer = b.dataset.satLayer; paint(); }));
  $$('[data-sat]', root).forEach((el) => el.addEventListener('click', () => { ui.sel = el.dataset.sat; paint(); }));
  $('[data-sat-tour]')?.addEventListener('click', () => window.dispatchEvent(new CustomEvent('dg:tour', { detail: { open: true, journey: 'satellite' } })));
  $('[data-sat-all]', root)?.addEventListener('click', () => { ui.showAll = !ui.showAll; paint(); });
  $('[data-sat-log]', root)?.addEventListener('click', (e) => logCandidate(e.currentTarget));
  const stage = $('#satStage', root); const split = $('#satSplit', root);
  if (stage && split) {
    const setFrom = (clientX) => {
      const r = stage.getBoundingClientRect();
      ui.split = Math.max(0, Math.min(100, ((clientX - r.left) / r.width) * 100));
      $('.sat-top', stage).style.clipPath = `inset(0 0 0 ${ui.split}%)`;
      split.style.left = `${ui.split}%`; split.setAttribute('aria-valuenow', String(Math.round(ui.split)));
    };
    let drag = false;
    split.addEventListener('pointerdown', (e) => { drag = true; split.setPointerCapture(e.pointerId); });
    split.addEventListener('pointermove', (e) => { if (drag) setFrom(e.clientX); });
    split.addEventListener('pointerup', () => { drag = false; });
    split.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      const r = stage.getBoundingClientRect();
      setFrom(r.left + ((ui.split + (e.key === 'ArrowLeft' ? -5 : 5)) / 100) * r.width);
    });
  }
}

function logCandidate(btn) {
  if (btn.getAttribute('aria-disabled') === 'true') { toast(btn.title || 'Not available.', { error: true }); return; }
  const R = cache.regions[ui.region];
  const f = R.features.find((x) => x.properties.id === btn.dataset.satLog);
  if (!f) return;
  const r = logFeature(f, R);
  if (!r.ok) { toast(r.error ?? 'Could not log it.', { error: true, suggestion: r.suggestion }); return; }
  toast(`Logged ${r.data.observationId} for review: confirm the satellite change, then a case opens.`, { buttons: [{ label: 'Open it', onClick: () => { location.hash = `#/observations/${r.data.observationId}`; } }], ms: 8000 });
  paint();
}

/** The demo candidate: the strongest unverified change at Al Mirfa that carries an image crop. Deterministic for a given analysis. */
export async function demoCandidate(region = 'mirfa_coast') {
  cache.index ??= await getJson(`${BASE}/index.json`);
  const R = await loadRegion(region);
  const f = R.features.find((x) => x.properties.crop && x.properties.kind !== 'vegetation_gain' && x.properties.confidence >= 0.45)
    ?? R.features.find((x) => x.properties.crop) ?? null;
  return f ? { f, R, region } : null;
}

/** Open the page on a region and candidate (used by the guided demo). */
export function selectCandidate(region, id) { ui.region = region; ui.sel = id; ui.layer = 'rgb'; if ($('#satRoot .sat-bar')) paint(); }

export function logFeature(f, R) {
  const s = getState();
  const zone = zoneFor(s, f.properties.centre, ui.region);
  const rec = recommendResponse(s, f.properties, { regionKind: R.manifest.kind });
  const r = act({
    type: 'LOG_SATELLITE_CANDIDATE', candidate: f.properties, polygon: f.geometry.coordinates[0], zoneId: zone?.id,
    recommendation: { action: rec.action, label: rec.label, cost: rec.cost },
    manifest: { region: R.manifest.region, kind: R.manifest.kind, latest_acquisition: R.manifest.latest_acquisition, latest_scene: R.manifest.latest_scene, grid: R.manifest.grid, baseline: { window: R.manifest.baseline.window, scenes: R.manifest.baseline.scenes.map((x) => ({ id: x.id })) }, recent: { scenes: R.manifest.recent.scenes.map((x) => ({ id: x.id })) } },
  });
  return r;
}

/** Re-render on state changes (another tab logged a candidate). */
export function satelliteLive() { if ($('#satRoot .sat-bar')) paint(); }
