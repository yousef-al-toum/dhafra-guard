// Shared UI pieces used by the desktop command centre and the field app.

import { html, raw, esc, humanise, setNames } from './dom.js';
import { dueStatus } from '../domain/attention.js';
import { renderScene } from './scene.js';
import { byId, detectionBox } from '../domain/store.js';
import { can } from '../domain/permissions.js';
import { markSvg } from '../brand/logo.js';

export const MODE_LABEL = {
  measured: 'Measured',
  published: 'Published',
  replayed: 'Replayed',
  synthetic: 'Training footage',
  reported: 'Reported',
  forecast: 'Forecast',
  proposed: 'Proposed',
  model_output: 'Model output',
  human_annotation: 'Human annotation',
  illustrative_overlay: 'Simulated AI',
  missing: 'Missing',
  unknown: 'Unknown',
};

export function modeChip(mode, title) {
  if (mode === 'synthetic') return ''; // the source name already says training footage
  return html`<span class="mode mode-${mode}" title="${title ?? `Data mode: ${MODE_LABEL[mode] ?? mode}`}">${MODE_LABEL[mode] ?? humanise(mode)}</span>`;
}

export function statusChip(status, label) {
  return html`<span class="chip st-${status}">${label ?? humanise(status).toLowerCase().replace(/^./, (c) => c.toUpperCase())}</span>`;
}

export function bandChip(priority) {
  if (!priority) return '';
  const band = priority.override?.band ?? priority.band;
  const label = { HIGH: 'High', MEDIUM: 'Medium', LOW: 'Low' }[band];
  return html`<span class="chip band-${band}" title="Priority index ${priority.score}/100${priority.override ? ' (overridden)' : ''}">${label}${priority.override ? ' *' : ''}</span>`;
}

export const ASSET_CLASS_LABEL = {
  CODE_GENERATED_ILLUSTRATION: 'Synthetic scene (illustrative, generated in code)',
  TEAM_CAPTURED: 'Photo taken in the field',
  AI_GENERATED_ILLUSTRATION: 'AI-generated illustration',
  CREW_PHONE_SCENARIO: 'Crew phone photo, ground level',
  DRONE_RECHECK: 'Drone re-check from above',
  AI_GENERATED_AERIAL: 'AI-generated aerial image',
  AUTHENTIC_PUBLIC_SOURCE: 'Public source media',
  SIMULATED: 'Drone camera frame from the simulator (test scenario)',
  SATELLITE_ANALYSIS: 'Sentinel-2 satellite image (Copernicus, public data), analysed by Dhafra Guard',
};

/** Media element for an asset. Scenes are SVG we generate; uploads are validated data URLs. */
export function assetMedia(asset, { withDebris = true } = {}) {
  if (!asset) return html`<div class="empty"><strong>No image</strong>This observation has no photo.</div>`;
  if (asset.kind === 'synthetic_scene') return raw(renderScene(asset.scene, { withDebris }));
  if (asset.kind === 'aerial_image' && /^assets\/[\w./-]+\.(jpe?g|png|webp)$/.test(asset.src)) {
    return html`<img src="${asset.src}" alt="${asset.caption ?? 'Aerial image'}" loading="lazy" decoding="async">`;
  }
  if (asset.kind === 'satellite_image' && /^data\/satellite\/[\w./-]+\.(jpe?g|png)$/.test(asset.src)) {
    return html`<img src="${asset.src}" alt="${asset.caption ?? 'Sentinel-2 image'}" loading="lazy" decoding="async" style="image-rendering:pixelated">`;
  }
  if (asset.kind === 'upload' && /^data:image\/(jpeg|png|webp);base64,/.test(asset.dataUrl)) {
    return html`<img src="${asset.dataUrl}" alt="${asset.caption ?? 'Uploaded photo'}">`;
  }
  return html`<div class="empty">Unsupported media.</div>`;
}

export function mediaBoxStyle(asset) {
  if ((asset?.kind === 'upload' || asset?.kind === 'aerial_image' || asset?.kind === 'satellite_image') && asset.width && asset.height) return `aspect-ratio:${asset.width} / ${asset.height}`;
  return '';
}

/** Evidence viewer with annotation overlay. */
export function evidenceViewer(s, obs, opts = {}) {
  const { overlay = true, side = false, focusId = null, drawing = false, showRejected = true, onlyAccepted = false } = opts;
  const asset = byId(s.assets, obs.evidenceAssetId);
  const dets = s.detections.filter((d) => d.observationId === obs.id && (!onlyAccepted || ['accepted', 'relabelled'].includes(d.reviewStatus)));
  const boxes = overlay
    ? dets
        .filter((d) => showRejected || d.reviewStatus !== 'rejected')
        .map((d) => {
          const b = detectionBox(s, d);
          if (!b) return '';
          const style = `left:${b[0] * 100}%;top:${b[1] * 100}%;width:${(b[2] - b[0]) * 100}%;height:${(b[3] - b[1]) * 100}%`;
          return html`<button type="button" class="box k-${d.kind} r-${d.reviewStatus} ${d.id === focusId ? 'is-focus' : ''}" style="${style}" data-det="${d.id}" aria-label="Annotation ${humanise(d.label)}, ${d.reviewStatus}"><span class="tag">${humanise(d.label)}</span></button>`;
        })
    : [];
  const cls = asset?.kind === 'synthetic_scene' ? 'scene' : '';
  const pane = (withBoxes, caption) => html`<div class="media ${cls}" style="${mediaBoxStyle(asset)}">${assetMedia(asset)}
      ${withBoxes ? html`<div class="ov ${drawing ? 'drawing' : ''}" data-ov="${obs.id}">${boxes}</div>` : ''}
      ${caption ? html`<span class="pane-cap">${caption}</span>` : ''}</div>`;
  return html`<div class="evidence">
    ${side ? html`<div class="side-by-side">${pane(false, 'Original')}${pane(true, 'Overlay')}</div>` : pane(overlay, null)}
    <div class="evidence-bar">
      ${provChip(asset)}${asset?.feed ? html`<span class="mono">${asset.feed}</span>` : ''}<button type="button" class="lb-btn" data-zoom-media title="Open full size" aria-label="Open full size"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7"/></svg></button>
      ${opts.controls ?? ''}
    </div>
  </div>`;
}

/** Quiet provenance tag: what the media is, in two or three words. */
export function provChip(asset) {
  if (!asset || asset.assetClass === 'AI_GENERATED_AERIAL') return ''; // disclosed once, in the footer and Sources
  const label = { AI_GENERATED_AERIAL: 'AI-generated aerial', CODE_GENERATED_ILLUSTRATION: 'Illustration', TEAM_CAPTURED: 'Field photo', AUTHENTIC_PUBLIC_SOURCE: 'Public source', SIMULATED: 'Simulated drone frame', SATELLITE_ANALYSIS: 'Satellite, Sentinel-2' }[asset.assetClass] ?? 'Media';
  return html`<span class="prov" title="${ASSET_CLASS_LABEL[asset.assetClass] ?? ''}">${label}</span>`;
}

/** A button that explains itself when the role or state does not allow it. */
export function actionButton(s, user, capability, { label, action, cls = '', extra = '', stateReason = null }) {
  const perm = can(user, capability, s.roles);
  if (!perm.ok || stateReason) {
    const why = stateReason ?? `${perm.reason} ${perm.suggestion ?? ''}`;
    return html`<span><button type="button" class="btn ${cls}" aria-disabled="true" data-why="${why}" ${raw(extra)}>${label}</button>
      <div class="why">${why}</div></span>`;
  }
  return html`<button type="button" class="btn ${cls}" data-action="${action}" ${raw(extra)}>${label}</button>`;
}

export function toastHost() {
  let host = document.querySelector('.toasts');
  if (!host) {
    host = document.createElement('div');
    host.className = 'toasts';
    host.setAttribute('role', 'status');
    host.setAttribute('aria-live', 'polite');
    document.body.appendChild(host);
  }
  return host;
}

/** Show a toast. `buttons`: [{label, onClick}] */
export function toast(message, { error = false, suggestion = null, buttons = [], ms = 4200 } = {}) {
  const host = toastHost();
  const el = document.createElement('div');
  el.className = `toast ${error ? 'err' : ''}`;
  el.innerHTML = `<div>${esc(message)}</div>${suggestion ? `<div class="sugg">${esc(suggestion)}</div>` : ''}`;
  for (const b of buttons) {
    const btn = document.createElement('button');
    btn.className = 'btn sm';
    btn.type = 'button';
    btn.textContent = b.label;
    btn.addEventListener('click', () => { el.remove(); b.onClick(); });
    el.appendChild(btn);
  }
  host.appendChild(el);
  // Keep at most three on screen; the oldest plain message goes first (they cover the page on a phone).
  const shown = [...host.children];
  if (shown.length > 3) shown.filter((t) => !t.querySelector('button')).slice(0, shown.length - 3).forEach((t) => t.remove());
  setTimeout(() => el.remove(), buttons.length ? ms * 2.5 : ms);
}

/**
 * Promise-based form dialog. fields: [{name, label, type:'text'|'textarea'|'select', options, min, hint, value, required, placeholder, showIf}]
 * Select options may carry `group` (rendered as optgroups). `showIf: {field, value}` shows a field only
 * while another field has that value; hidden fields are not validated.
 * Resolves with values or null when cancelled.
 */
export function formDialog({ title, intro = '', fields, submitLabel = 'Save', danger = false, check = null }) {
  return new Promise((resolve) => {
    const dlg = document.createElement('dialog');
    dlg.className = 'dlg';
    const f = fields
      .map((fd, i) => {
        const id = `f_${i}_${fd.name}`;
        let input;
        if (fd.type === 'textarea') input = `<textarea id="${id}" name="${esc(fd.name)}" maxlength="${fd.maxLength ?? 2000}">${esc(fd.value ?? '')}</textarea>`;
        else if (fd.type === 'select') {
          const opt = (o) => `<option value="${esc(o.value)}" ${o.value === fd.value ? 'selected' : ''}>${esc(o.label)}</option>`;
          const groups = [...new Set(fd.options.map((o) => o.group ?? ''))];
          const body = groups.map((g) => {
            const os = fd.options.filter((o) => (o.group ?? '') === g).map(opt).join('');
            return g ? `<optgroup label="${esc(g)}">${os}</optgroup>` : os;
          }).join('');
          input = `<select id="${id}" name="${esc(fd.name)}">${body}</select>`;
        } else input = `<input id="${id}" name="${esc(fd.name)}" type="${fd.type ?? 'text'}" value="${esc(fd.value ?? '')}" ${fd.placeholder ? `placeholder="${esc(fd.placeholder)}"` : ''} ${fd.step ? `step="${fd.step}"` : ''} ${fd.type === 'number' ? `inputmode="${fd.int ? 'numeric' : 'decimal'}"${fd.minValue !== undefined ? ` min="${fd.minValue}"` : ''}${fd.maxValue !== undefined ? ` max="${fd.maxValue}"` : ''}` : `maxlength="${fd.maxLength ?? 2000}"`} autocomplete="off">`;
        const show = fd.showIf ? `data-show-field="${esc(fd.showIf.field)}" data-show-value="${esc(fd.showIf.value)}"` : '';
        return `<div class="field" ${show}><label for="${id}">${esc(fd.label)}</label>${input}${fd.hint ? `<div class="hint">${esc(fd.hint)}</div>` : ''}<div class="err" data-err="${esc(fd.name)}"></div></div>`;
      })
      .join('');
    dlg.innerHTML = `<form method="dialog" novalidate><h2>${esc(title)}</h2>${intro ? `<div class="note">${esc(intro)}</div>` : ''}${f}
      <div class="btn-row"><button type="button" class="btn ghost" data-cancel>Cancel</button><button type="submit" class="btn ${danger ? 'danger' : 'primary'}">${esc(submitLabel)}</button></div></form>`;
    document.body.appendChild(dlg);
    const form = dlg.querySelector('form');
    const close = (v) => { dlg.close(); dlg.remove(); resolve(v); };
    // Conditional fields (for example a custom label box under "Other").
    const syncShown = () => {
      for (const el of form.querySelectorAll('[data-show-field]')) {
        const ctl = form.elements[el.dataset.showField];
        const on = ctl?.value === el.dataset.showValue;
        el.hidden = !on;
        el.querySelectorAll('input,textarea,select').forEach((i) => (i.disabled = !on));
      }
    };
    form.addEventListener('change', (e) => {
      syncShown();
      const shown = form.querySelector(`[data-show-field="${CSS.escape(e.target.name ?? '')}"]:not([hidden]) input`);
      shown?.focus();
    });
    syncShown();
    dlg.querySelector('[data-cancel]').addEventListener('click', () => close(null));
    dlg.addEventListener('cancel', (e) => { e.preventDefault(); close(null); });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const values = Object.fromEntries(new FormData(form).entries());
      let ok = true;
      for (const fd of fields) {
        if (form.querySelector(`[name="${CSS.escape(fd.name)}"]`)?.disabled) continue;
        const errEl = form.querySelector(`[data-err="${CSS.escape(fd.name)}"]`);
        errEl.textContent = '';
        const v = String(values[fd.name] ?? '').trim();
        if (fd.min && v.length < fd.min && (fd.required !== false || v.length > 0)) {
          errEl.textContent = `Please write at least ${fd.min} characters.`;
          ok = false;
        }
        if (fd.type === 'number' && (v !== '' || fd.required)) {
          const n = Number(v);
          const lo = fd.minValue ?? -Infinity;
          const hi = fd.maxValue ?? Infinity;
          if (v === '' || !Number.isFinite(n) || (fd.int && !Number.isInteger(n)) || n < lo || n > hi) {
            const range = Number.isFinite(lo) && Number.isFinite(hi) ? ` from ${lo} to ${hi}` : '';
            errEl.textContent = `Enter ${fd.int ? 'a whole number' : 'a number'}${range}.`;
            ok = false;
          }
        }
      }
      // Cross-field rules stay in the form, so a mistake never closes it and loses what was typed.
      const extra = ok && check ? check(values) : null;
      if (extra) {
        for (const [name, msg] of Object.entries(extra)) {
          const errEl = form.querySelector(`[data-err="${CSS.escape(name)}"]`);
          if (errEl) errEl.textContent = msg;
        }
        ok = false;
      }
      if (ok) close(values);
      else form.querySelector('.err:not(:empty)')?.previousElementSibling?.focus?.();
    });
    dlg.showModal();
    const first = form.querySelector('input,textarea,select');
    first?.focus();
  });
}

export function reportResult(r, okMessage, extras = {}) {
  if (r.ok) {
    if (okMessage) toast(okMessage);
  } else {
    toast(r.error, { error: true, suggestion: r.suggestion, buttons: extras.buttons ?? [] });
  }
  return r.ok;
}

/** Downscale an image file to JPEG within limits. Resolves {mime, bytes, width, height, dataUrl}. */
export async function compressImage(file, { maxSide = 1400, quality = 0.8 } = {}) {
  const allowed = ['image/jpeg', 'image/png', 'image/webp'];
  if (!allowed.includes(file.type)) throw new Error('Only JPEG, PNG or WebP photos can be attached.');
  if (file.size > 25 * 1024 * 1024) throw new Error('That photo is over 25 MB.');
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = () => rej(new Error('The file could not be read as an image.'));
      i.src = url;
    });
    const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.round(img.naturalWidth * scale);
    const h = Math.round(img.naturalHeight * scale);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    canvas.getContext('2d').drawImage(img, 0, 0, w, h);
    let q = quality;
    let dataUrl = canvas.toDataURL('image/jpeg', q);
    while (dataUrl.length * 0.75 > 850_000 && q > 0.4) {
      q -= 0.1;
      dataUrl = canvas.toDataURL('image/jpeg', q);
    }
    return { mime: 'image/jpeg', bytes: Math.round(dataUrl.length * 0.75), width: w, height: h, dataUrl };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export const LOGO = raw(markSvg({ size: 30 }));

/** Annotation labels offered in a dropdown, grouped. Values stay snake_case for the data model. */
export const ANNOTATION_LABELS = [
  { group: 'Litter', value: 'possible_litter', label: 'Mixed litter' },
  { group: 'Litter', value: 'bottles', label: 'Plastic bottles' },
  { group: 'Litter', value: 'plastic_bags', label: 'Plastic bags' },
  { group: 'Litter', value: 'cans', label: 'Drink cans' },
  { group: 'Litter', value: 'food_packaging', label: 'Food packaging' },
  { group: 'Litter', value: 'litter_cluster', label: 'Litter cluster (pile)' },
  { group: 'Litter', value: 'campsite_waste', label: 'Campsite waste' },
  { group: 'Fishing gear', value: 'net_fragment', label: 'Fishing net' },
  { group: 'Fishing gear', value: 'rope', label: 'Rope or line' },
  { group: 'Fishing gear', value: 'fish_trap', label: 'Fish trap (gargoor)' },
  { group: 'Hazard', value: 'plastic_drum', label: 'Drum or container' },
  { group: 'Hazard', value: 'possible_surface_sheen', label: 'Surface sheen (needs sampling)' },
  { group: 'Hazard', value: 'tar_ball', label: 'Tar balls' },
  { group: 'Hazard', value: 'sharp_object', label: 'Glass or sharp object' },
  { group: 'Hazard', value: 'construction_debris', label: 'Construction debris' },
  { group: 'Natural (not litter)', value: 'seaweed', label: 'Seaweed or wrack' },
  { group: 'Natural (not litter)', value: 'dead_wildlife', label: 'Dead animal (report to EAD)' },
  { group: 'Other', value: '__custom', label: 'Other: type a label' },
];
setNames(ANNOTATION_LABELS.map((l) => [l.value, l.label]));

/** Dropdown plus a custom box shown only for "Other". Pair with resolveLabel(). */
export function labelFields(current, label = 'What is it?') {
  // Map scenario labels such as "possible_bottles" onto the list where possible.
  const has = (v) => ANNOTATION_LABELS.some((o) => o.value === v && v !== '__custom');
  const bare = String(current ?? '').replace(/^possible_/, '');
  if (!has(current) && has(bare)) current = bare;
  if (current === 'possible_litter_cluster') current = 'litter_cluster';
  const known = has(current);
  return [
    { name: 'label', label, type: 'select', options: ANNOTATION_LABELS, value: known ? current : '__custom' },
    { name: 'customLabel', label: 'Custom label', maxLength: 60, value: known ? '' : String(current ?? '').replace(/_/g, ' '), min: 3, placeholder: 'For example: shopping trolley', hint: 'A short name for what you see.', showIf: { field: 'label', value: '__custom' } },
  ];
}

export function resolveLabel(v) {
  const raw = v.label === '__custom' ? v.customLabel : v.label;
  return String(raw ?? '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
}

/** Degrees, minutes, seconds for a latitude or longitude. */
export function toDms(v, pos, neg) {
  const a = Math.abs(v);
  const d = Math.floor(a);
  const m = Math.floor((a - d) * 60);
  const sec = ((a - d) * 60 - m) * 60;
  return `${d}°${String(m).padStart(2, '0')}'${sec.toFixed(1).padStart(4, '0')}" ${v >= 0 ? pos : neg}`;
}

/**
 * Where a capture is: a small map, coordinates (decimal and DMS), the uncertainty,
 * and buttons to copy, open in a maps app or get directions. `mapId` is mounted by
 * mountLocationMap() after render. Coordinates are [lon, lat].
 */
export function locationPanel({ icon = 'litter', coord, uncertaintyM, precision, zoneName, mapId = 'locMap', note = '' }) {
  if (!Array.isArray(coord)) return '';
  const [lon, lat] = coord;
  const dec = `${lat.toFixed(5)}, ${lon.toFixed(5)}`;
  const q = `${lat.toFixed(6)},${lon.toFixed(6)}`;
  return `<div class="loc">
    <div class="loc-map dgmap" id="${esc(mapId)}" data-lon="${lon}" data-lat="${lat}" data-unc="${Number(uncertaintyM) || 0}" data-icon="${esc(icon)}" role="img" aria-label="Map of the capture location"></div>
    <div class="loc-body">
      <div class="loc-coords"><span class="loc-dec mono">${esc(dec)}</span><span class="loc-dms mono">${esc(toDms(lat, 'N', 'S'))} · ${esc(toDms(lon, 'E', 'W'))}</span></div>
      <div class="loc-meta">${zoneName ? `${esc(zoneName)} · ` : ''}within about ${Number(uncertaintyM) || 0} m${precision ? ` · ${esc(String(precision).replace(/_/g, ' '))}` : ''}</div>
      <div class="loc-actions">
        <a class="btn sm primary" href="https://www.google.com/maps/dir/?api=1&amp;destination=${q}&amp;travelmode=driving" target="_blank" rel="noopener">Directions</a>
        <a class="btn sm" href="https://www.google.com/maps/search/?api=1&amp;query=${q}" target="_blank" rel="noopener">Open in maps</a>
        <button type="button" class="btn sm ghost" data-copy="${esc(dec)}">Copy coordinates</button>
      </div>
      ${note ? `<div class="loc-note">${esc(note)}</div>` : ''}
    </div>
  </div>`;
}

/** Copy handler for [data-copy] buttons. Call once per page. */
export function bindCopy() {
  document.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-copy]');
    if (!b) return;
    try {
      await navigator.clipboard.writeText(b.dataset.copy);
      toast(b.dataset.copyDone ?? 'Coordinates copied.');
    } catch {
      toast(`${b.dataset.copyName ?? 'Coordinates'}: ${b.dataset.copy}`);
    }
  });
}

/** Shows a calm placeholder when an image or video file cannot be loaded. Call once per page. */
export function bindMediaFallback(root = document) {
  root.addEventListener('error', (e) => {
    const el = e.target;
    if (!(el instanceof HTMLImageElement || el instanceof HTMLVideoElement || el instanceof HTMLSourceElement)) return;
    const media = el instanceof HTMLSourceElement ? el.parentElement : el;
    if (!media || media.dataset.missing) return;
    media.dataset.missing = '1';
    media.classList.add('media-missing');
    const box = media.parentElement;
    if (box && !box.querySelector('.missing-note')) {
      const note = document.createElement('div');
      note.className = 'missing-note';
      note.textContent = 'Media file not available';
      box.appendChild(note);
    }
  }, true);
}

/** One line on where a field photo was taken: { text, tone } with tone '', 'ok' or 'warn'. */
export function placeLine(asset) {
  const p = asset?.place;
  if (!p) return null;
  if (p.source === 'none') return { text: 'Location not shared by the phone', tone: 'warn' };
  const dist = p.distanceM >= 1000 ? `${(p.distanceM / 1000).toFixed(1)} km` : `${p.distanceM} m`;
  const acc = p.accuracyM ? ` · GPS ±${p.accuracyM} m` : '';
  if (p.farFromSite) return { text: `Taken ${dist} from the site${acc}. Check before closing.`, tone: 'warn' };
  return { text: `Taken ${dist} from the site${acc}`, tone: 'ok' };
}

/** Due chip for a case: "Due in 5 h", "Overdue by 2 h" (empty when there is no due time). */
export function dueChip(kase, { title = true } = {}) {
  const d = dueStatus(kase);
  if (d.state === 'none') return '';
  return html`<span class="due due-${d.state}" ${title && kase.dueReason ? raw(`title="${esc(`Due ${kase.dueReason}`)}"`) : ''}>${d.text}</span>`;
}

// Read marks for notifications: per person, per device (they are not shared).
const seenKey = (userId) => `dhafra-guard.seen.${userId}`;
export function seenIds(userId) {
  try { return new Set(JSON.parse(localStorage.getItem(seenKey(userId)) ?? '[]')); } catch { return new Set(); }
}
export function markSeen(userId, ids) {
  const set = seenIds(userId);
  for (const id of ids) set.add(id);
  localStorage.setItem(seenKey(userId), JSON.stringify([...set].slice(-400)));
}

/**
 * Fingerprint and capture time of an original photo, read before it is compressed:
 * { sha256, originalBytes, takenAt } (takenAt from the JPEG EXIF DateTimeOriginal when present).
 */
export async function fileMeta(file) {
  const buf = await file.arrayBuffer();
  let sha256 = null;
  try {
    const d = await crypto.subtle.digest('SHA-256', buf);
    sha256 = [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
  } catch { /* subtle crypto needs a secure context */ }
  return { sha256, originalBytes: file.size, takenAt: exifTakenAt(new DataView(buf)) };
}

function exifTakenAt(v) {
  try {
    if (v.getUint16(0) !== 0xffd8) return null;
    let off = 2;
    while (off + 4 < v.byteLength) {
      const marker = v.getUint16(off);
      const len = v.getUint16(off + 2);
      if (marker === 0xffe1 && v.getUint32(off + 4) === 0x45786966) {
        const tiff = off + 10;
        const le = v.getUint16(tiff) === 0x4949;
        const u16 = (p) => v.getUint16(p, le);
        const u32 = (p) => v.getUint32(p, le);
        const findTag = (ifd, tag) => {
          const n = u16(ifd);
          for (let i = 0; i < n; i++) {
            const e = ifd + 2 + i * 12;
            if (u16(e) === tag) return e;
          }
          return null;
        };
        const ifd0 = tiff + u32(tiff + 4);
        const exifPtr = findTag(ifd0, 0x8769);
        const exif = exifPtr ? tiff + u32(exifPtr + 8) : null;
        const e = (exif && findTag(exif, 0x9003)) || findTag(ifd0, 0x0132);
        if (!e) return null;
        const at = tiff + u32(e + 8);
        let str = '';
        for (let i = 0; i < 19; i++) str += String.fromCharCode(v.getUint8(at + i));
        const m = str.match(/^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/);
        return m ? `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}` : null;
      }
      if ((marker & 0xff00) !== 0xff00) break;
      off += 2 + len;
    }
  } catch { /* not a readable JPEG */ }
  return null;
}

/**
 * Lightbox for every picture on the page. Opens on a click on a picture (unless it is inside a
 * link or a button) or on an "Open full size" control [data-zoom-media]. Evidence images open with
 * their marked boxes. Arrow keys move between pictures, Esc closes, a click on the picture zooms.
 */
export function bindLightbox() {
  let box = null;
  let items = [];
  let index = 0;
  const zoomables = () => [...document.querySelectorAll('.media, img.zoomable, .real img, .sp-img img, .fx-hero img, .fx-after .media, .area img, figure.chain-shot img')]
    .filter((el, i, all) => !all.some((o) => o !== el && o.contains(el)) && el.offsetParent !== null);
  const captionOf = (el) => el.closest('figure')?.querySelector('figcaption')?.innerText?.trim()
    || el.closest('.card, .fx-card')?.querySelector('h2, h3')?.innerText?.trim()
    || el.getAttribute?.('alt') || el.querySelector?.('img')?.getAttribute('alt') || '';
  function show(i) {
    index = (i + items.length) % items.length;
    const el = items[index];
    const stage = box.querySelector('.lb-stage');
    stage.innerHTML = '';
    let node;
    if (el.classList.contains('media')) {
      node = el.cloneNode(true);
      node.removeAttribute('style');
      node.querySelectorAll('[data-det], button').forEach((b) => b.setAttribute('tabindex', '-1'));
      node.querySelectorAll('video').forEach((v) => { v.muted = true; v.autoplay = true; v.loop = true; v.play?.(); });
    } else {
      node = document.createElement('img');
      node.src = el.currentSrc || el.src;
      node.alt = el.alt || '';
    }
    node.classList.add('lb-media');
    stage.appendChild(node);
    const src = (el.querySelector?.('img') ?? el).currentSrc || (el.querySelector?.('img') ?? el).src || '';
    box.querySelector('.lb-cap').textContent = captionOf(el);
    box.querySelector('.lb-count').textContent = items.length > 1 ? `${index + 1} / ${items.length}` : '';
    const dl = box.querySelector('.lb-open');
    const safe = (() => { try { const u = new URL(src, location.href); return ['http:', 'https:'].includes(u.protocol) ? u.href : ''; } catch { return ''; } })();
    dl.hidden = !safe;
    dl.href = safe || '#';
    stage.classList.remove('zoomed');
  }
  function open(el) {
    items = zoomables();
    if (!items.includes(el)) items.unshift(el);
    if (!box) {
      box = document.createElement('div');
      box.className = 'lightbox';
      box.setAttribute('role', 'dialog');
      box.setAttribute('aria-modal', 'true');
      box.setAttribute('aria-label', 'Picture viewer');
      box.innerHTML = `<div class="lb-top"><span class="lb-count"></span><a class="lb-open" target="_blank" rel="noopener">Open original</a><button type="button" class="lb-close" aria-label="Close">×</button></div>
        <button type="button" class="lb-nav lb-prev" aria-label="Previous picture">‹</button><div class="lb-stage"></div><button type="button" class="lb-nav lb-next" aria-label="Next picture">›</button>
        <div class="lb-cap"></div>`;
      document.body.appendChild(box);
      box.addEventListener('click', (e) => {
        if (e.target.closest('.lb-close') || e.target === box) close();
        else if (e.target.closest('.lb-prev')) show(index - 1);
        else if (e.target.closest('.lb-next')) show(index + 1);
        else if (e.target.closest('.lb-stage .lb-media')) box.querySelector('.lb-stage').classList.toggle('zoomed');
      });
    }
    box.hidden = false;
    document.body.classList.add('lb-open-body');
    show(items.indexOf(el));
    box.querySelector('.lb-close').focus();
  }
  function close() {
    if (!box) return;
    box.hidden = true;
    box.querySelector('.lb-stage').innerHTML = '';
    document.body.classList.remove('lb-open-body');
  }
  document.addEventListener('click', (e) => {
    const trigger = e.target.closest('[data-zoom-media]');
    if (trigger) {
      e.preventDefault();
      const media = trigger.closest('.evidence, figure, .card, .fx-card')?.querySelector('.media, img');
      if (media) open(media.closest('.media') ?? media);
      return;
    }
    if (box && !box.hidden) return;
    const img = e.target.closest('img');
    if (!img || img.closest('a, button, .lightbox, .dgmap, .brand')) return;
    if (e.target.closest('.ov.drawing')) return;
    open(img.closest('.media') ?? img);
  });
  document.addEventListener('keydown', (e) => {
    if (!box || box.hidden) return;
    if (e.key === 'Escape') close();
    else if (e.key === 'ArrowRight') show(index + 1);
    else if (e.key === 'ArrowLeft') show(index - 1);
  });
}
