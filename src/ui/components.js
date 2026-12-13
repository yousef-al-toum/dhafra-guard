// Shared UI pieces used by the desktop command centre and the field app.

import { html, raw, esc, humanise } from './dom.js';
import { renderScene } from './scene.js';
import { byId, detectionBox } from '../domain/store.js';
import { can } from '../domain/permissions.js';
import { markSvg } from '../brand/logo.js';

export const MODE_LABEL = {
  measured: 'Measured',
  published: 'Published',
  replayed: 'Replayed',
  synthetic: 'Synthetic',
  forecast: 'Forecast',
  proposed: 'Proposed',
  model_output: 'Model output',
  human_annotation: 'Human annotation',
  illustrative_overlay: 'Illustrative',
  missing: 'Missing',
  unknown: 'Unknown',
};

export function modeChip(mode, title) {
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
  TEAM_CAPTURED: 'Photo captured in this app',
  AI_GENERATED_ILLUSTRATION: 'AI-generated illustration',
  AI_GENERATED_AERIAL: 'AI-generated aerial image',
  AUTHENTIC_PUBLIC_SOURCE: 'Public source media',
};

/** Media element for an asset. Scenes are SVG we generate; uploads are validated data URLs. */
export function assetMedia(asset, { withDebris = true } = {}) {
  if (!asset) return html`<div class="empty"><strong>No image</strong>This observation has no photo.</div>`;
  if (asset.kind === 'synthetic_scene') return raw(renderScene(asset.scene, { withDebris }));
  if (asset.kind === 'aerial_image' && /^assets\/[\w./-]+\.(jpe?g|png|webp)$/.test(asset.src)) {
    return html`<img src="${asset.src}" alt="${asset.caption ?? 'Aerial image'}" loading="lazy" decoding="async">`;
  }
  if (asset.kind === 'upload' && /^data:image\/(jpeg|png|webp);base64,/.test(asset.dataUrl)) {
    return html`<img src="${asset.dataUrl}" alt="${asset.caption ?? 'Uploaded photo'}">`;
  }
  return html`<div class="empty">Unsupported media.</div>`;
}

export function mediaBoxStyle(asset) {
  if ((asset?.kind === 'upload' || asset?.kind === 'aerial_image') && asset.width && asset.height) return `aspect-ratio:${asset.width} / ${asset.height}`;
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
      ${provChip(asset)}${asset?.feed ? html`<span class="mono">${asset.feed}</span>` : ''}
      ${opts.controls ?? ''}
    </div>
  </div>`;
}

/** Quiet provenance tag (CANON 32): what the media is, in two or three words. */
export function provChip(asset) {
  if (!asset || asset.assetClass === 'AI_GENERATED_AERIAL') return ''; // disclosed once, in the footer and Sources (CANON 50)
  const label = { AI_GENERATED_AERIAL: 'AI-generated aerial', CODE_GENERATED_ILLUSTRATION: 'Illustration', TEAM_CAPTURED: 'Field photo', AUTHENTIC_PUBLIC_SOURCE: 'Public source' }[asset.assetClass] ?? 'Media';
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
  setTimeout(() => el.remove(), buttons.length ? ms * 2.5 : ms);
}

/**
 * Promise-based form dialog. fields: [{name, label, type:'text'|'textarea'|'select', options, min, hint, value, required}]
 * Resolves with values or null when cancelled.
 */
export function formDialog({ title, intro = '', fields, submitLabel = 'Save', danger = false }) {
  return new Promise((resolve) => {
    const dlg = document.createElement('dialog');
    dlg.className = 'dlg';
    const f = fields
      .map((fd, i) => {
        const id = `f_${i}_${fd.name}`;
        let input;
        if (fd.type === 'textarea') input = `<textarea id="${id}" name="${esc(fd.name)}">${esc(fd.value ?? '')}</textarea>`;
        else if (fd.type === 'select')
          input = `<select id="${id}" name="${esc(fd.name)}">${fd.options.map((o) => `<option value="${esc(o.value)}" ${o.value === fd.value ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}</select>`;
        else input = `<input id="${id}" name="${esc(fd.name)}" type="${fd.type ?? 'text'}" value="${esc(fd.value ?? '')}" ${fd.step ? `step="${fd.step}"` : ''}>`;
        return `<div class="field"><label for="${id}">${esc(fd.label)}</label>${input}${fd.hint ? `<div class="hint">${esc(fd.hint)}</div>` : ''}<div class="err" data-err="${esc(fd.name)}"></div></div>`;
      })
      .join('');
    dlg.innerHTML = `<form method="dialog" novalidate><h2>${esc(title)}</h2>${intro ? `<div class="note">${esc(intro)}</div>` : ''}${f}
      <div class="btn-row"><button type="button" class="btn ghost" data-cancel>Cancel</button><button type="submit" class="btn ${danger ? 'danger' : 'primary'}">${esc(submitLabel)}</button></div></form>`;
    document.body.appendChild(dlg);
    const form = dlg.querySelector('form');
    const close = (v) => { dlg.close(); dlg.remove(); resolve(v); };
    dlg.querySelector('[data-cancel]').addEventListener('click', () => close(null));
    dlg.addEventListener('cancel', (e) => { e.preventDefault(); close(null); });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const values = Object.fromEntries(new FormData(form).entries());
      let ok = true;
      for (const fd of fields) {
        const errEl = form.querySelector(`[data-err="${CSS.escape(fd.name)}"]`);
        errEl.textContent = '';
        const v = String(values[fd.name] ?? '').trim();
        if (fd.min && v.length < fd.min && (fd.required !== false || v.length > 0)) {
          errEl.textContent = `Please write at least ${fd.min} characters.`;
          ok = false;
        }
      }
      if (ok) close(values);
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
