// Smart Vision lab: run the litter detector live on any drone clip or picture, including your own
// files (they stay on this device). Shows what the model sees, how fast, and how it was measured.

import { html, raw, esc } from './dom.js';
import { detectLitter, loadLitterNet, Tracker, LITTERNET } from './litternet.js';
import { act } from './persist.js';
import { toast } from './components.js';
import { MAX_UPLOAD_BYTES } from '../domain/store.js';

const CLIPS = [
  { id: 'litter-shore-live', label: 'Shoreline, bottles and cans' },
  { id: 'litter-pile-live', label: 'Dumped pile on sand' },
  { id: 'litter-rocks-live', label: 'Litter on rocks' },
  { id: 'mangrove-nets-live', label: 'Mangrove edge, nets' },
  { id: 'oryx-herd-live', label: 'Oryx herd (no litter)' },
  { id: 'dugong-pair-live', label: 'Dugongs (no litter)' },
];

let metrics = null;
fetch('models/dhafra-litter-v1.json').then((r) => r.json()).then((m) => { metrics = m; const el = document.getElementById('vl-card'); if (el) el.outerHTML = cardHtml(); }).catch(() => {});

const pct = (v) => `${Math.round(v * 100)}%`;
function cardHtml() {
  const m = metrics;
  if (!m) return '<section class="card vl-card" id="vl-card"><div class="card-b">Loading the model card…</div></section>';
  const t = m.test, at = t.curve.find((c) => c.threshold === m.threshold) ?? t.curve[0];
  const w = m.wildlife_no_litter;
  return `<section class="card vl-card" id="vl-card"><div class="card-h"><h2>How well it works</h2><span class="meta">Measured on data it never trained on</span></div><div class="card-b">
    <div class="vl-metrics">
      <div><b>${pct(at.precision_centre)}</b><span>Precision</span><small>Of the items it flags on unseen drone photos, how many are real litter</small></div>
      <div><b>${pct(at.recall_centre)}</b><span>Recall</span><small>Of the real litter in those photos, how much it finds</small></div>
      <div><b>${t.ap50.toFixed(2)}</b><span>AP at IoU 0.5</span><small>Box accuracy over all thresholds, ${t.objects} items in ${t.images} photos</small></div>
      <div><b>${w.per_frame.toFixed(2)}</b><span>False alarms per frame</span><small>On ${w.frames} Al Dhafra wildlife frames with no litter (oryx, dugongs)</small></div>
    </div>
    <p class="vl-fine">Threshold ${m.threshold}. ${esc(m.threshold_note ?? '')} Precision and recall count a find as right when its centre lands on a labelled item. Test photos come from flights and places kept out of training. ${esc(m.limits ?? '')}</p>
    <a class="vl-link" href="${esc(m.card ?? 'docs/MODEL_CARD.md')}" target="_blank" rel="noopener">Model card, training plan and data sources ↗</a>
  </div></section>`;
}

export function viewVisionLab(s) {
  const zones = s?.zones ?? [];
  return html`
  <div class="page-head"><div><div class="eyebrow">Smart Vision lab</div><h1>Our litter detector, live on any footage</h1>
    <p class="sub">${LITTERNET.note} Pick a drone clip from Al Dhafra or drop in your own video or photo. Your file never leaves this device.</p></div></div>
  <div class="vl-grid">
    <section class="card vl-stage"><div class="vl-bar">
        <label class="vl-src">Footage <select id="vl-clip">${CLIPS.map((c) => html`<option value="${c.id}">${c.label}</option>`)}<option value="__cam">Live camera</option><option value="__file">Your own file…</option></select></label>
        <button class="btn sm" type="button" id="vl-cam">Use the camera</button>
        <label class="vl-file btn sm">Use your own video or photo<input id="vl-input" type="file" accept="video/*,image/*" hidden></label>
        <label class="vl-thr">Sensitivity <input id="vl-thr" type="range" min="0.2" max="0.7" step="0.05" value="0.4"><output id="vl-thr-o">0.40</output></label>
      </div>
      <div class="vl-view" id="vl-view">
        <video id="vl-video" muted loop playsinline crossorigin="anonymous"></video>
        <img id="vl-img" alt="" hidden>
        <div class="vl-layer" id="vl-layer" aria-hidden="true"></div>
        <div class="vl-hud"><span id="vl-state">Loading the model…</span><span id="vl-count"></span><span id="vl-speed"></span></div>
      </div>
      <div class="vl-log">
        <div><b>Turn what it sees into an observation</b><small>Saves this frame with the model's boxes. A reviewer confirms each box, then it can become a case and a crew task.</small></div>
        <label>Zone <select id="vl-zone">${zones.map((z) => html`<option value="${z.id}">${z.name}</option>`)}</select></label>
        <button class="btn primary sm" type="button" id="vl-log" disabled>Log as observation</button>
      </div>
      <p class="vl-fine">Boxes come from the model running now on this device, frame by frame, with a small tracker that keeps each item steady. Nothing is precomputed. The camera picture stays on this device until you log it.</p>
    </section>
    ${raw(cardHtml())}
  </div>`;
}

let loopToken = 0;
export function mountVisionLab() {
  const video = document.getElementById('vl-video');
  if (!video) return;
  const img = document.getElementById('vl-img');
  const layer = document.getElementById('vl-layer');
  const state = document.getElementById('vl-state');
  const count = document.getElementById('vl-count');
  const speed = document.getElementById('vl-speed');
  const thrEl = document.getElementById('vl-thr');
  const thrOut = document.getElementById('vl-thr-o');
  let thr = Number(thrEl.value);
  let tracker = new Tracker();
  let objectUrl = null;
  let stream = null;
  let last = [];
  const logBtn = document.getElementById('vl-log');
  const token = ++loopToken;
  const stopCam = () => { stream?.getTracks().forEach((t) => t.stop()); stream = null; video.srcObject = null; };

  thrEl.addEventListener('input', () => { thr = Number(thrEl.value); thrOut.textContent = thr.toFixed(2); if (!img.hidden) still(); });

  const draw = (items, el) => {
    const ew = el.clientWidth, eh = el.clientHeight;
    const sw = el.videoWidth || el.naturalWidth, sh = el.videoHeight || el.naturalHeight;
    if (!sw) return;
    const k = Math.min(ew / sw, eh / sh), ox = (ew - sw * k) / 2, oy = (eh - sh * k) / 2;
    layer.innerHTML = items.map((b) => {
      const [x1, y1, x2, y2] = b.box;
      return `<div class="vl-box" style="left:${ox + x1 * sw * k}px;top:${oy + y1 * sh * k}px;width:${(x2 - x1) * sw * k}px;height:${(y2 - y1) * sh * k}px"><span>${Math.round(b.score * 100)}%</span></div>`;
    }).join('');
    count.textContent = `${items.length} item${items.length === 1 ? '' : 's'} of possible litter`;
    last = items;
    logBtn.disabled = false;
  };

  const loop = async () => {
    while (token === loopToken && document.body.contains(video)) {
      if (video.hidden || video.paused || video.readyState < 2) { await new Promise((r) => setTimeout(r, 150)); continue; }
      const t0 = performance.now();
      try {
        const found = await detectLitter(video, { width: 640, threshold: thr });
        if (token !== loopToken) return;
        draw(tracker.update(found), video);
        speed.textContent = `${Math.round(performance.now() - t0)} ms per frame on this device`;
        state.textContent = 'Smart Vision · live';
      } catch (e) { state.textContent = e.message; await new Promise((r) => setTimeout(r, 1500)); }
      await new Promise((r) => setTimeout(r, 30));
    }
    stopCam();
  };

  async function still() {
    state.textContent = 'Scanning the photo…';
    const t0 = performance.now();
    try {
      const found = await detectLitter(img, { width: 1024, threshold: thr });
      draw(found, img);
      speed.textContent = `${Math.round(performance.now() - t0)} ms on this device`;
      state.textContent = 'Smart Vision · photo';
    } catch (e) { state.textContent = e.message; }
  }

  const useVideo = (src) => {
    stopCam();
    img.hidden = true; video.hidden = false; layer.innerHTML = ''; tracker = new Tracker();
    video.src = src; video.play().catch(() => {});
  };
  const useCamera = async () => {
    if (!navigator.mediaDevices?.getUserMedia) { toast('This browser cannot open a camera here. Use a photo instead.', { error: true }); return; }
    try {
      stopCam();
      state.textContent = 'Opening the camera…';
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
      img.hidden = true; video.hidden = false; layer.innerHTML = ''; tracker = new Tracker();
      video.removeAttribute('src'); video.srcObject = stream; await video.play();
      document.getElementById('vl-clip').value = '__cam';
    } catch (e) {
      state.textContent = 'Camera not available';
      toast(e.name === 'NotAllowedError' ? 'Camera permission was refused. Allow it in the browser to try live detection.' : 'No camera found. Use a clip or a photo instead.', { error: true });
    }
  };
  // Capture the shown frame as a JPEG under the upload limit.
  const capture = () => {
    const el = img.hidden ? video : img;
    const sw = el.videoWidth || el.naturalWidth, sh = el.videoHeight || el.naturalHeight;
    const k = Math.min(1, 1280 / sw);
    const c = document.createElement('canvas');
    c.width = Math.round(sw * k); c.height = Math.round(sh * k);
    c.getContext('2d').drawImage(el, 0, 0, c.width, c.height);
    for (const q of [0.85, 0.75, 0.6, 0.45]) {
      const dataUrl = c.toDataURL('image/jpeg', q);
      const bytes = Math.round((dataUrl.length - dataUrl.indexOf(',') - 1) * 3 / 4);
      if (bytes <= MAX_UPLOAD_BYTES) return { mime: 'image/jpeg', dataUrl, bytes, width: c.width, height: c.height };
    }
    return null;
  };
  logBtn.addEventListener('click', () => {
    const upload = capture();
    if (!upload) { toast('This frame is too large to save. Try a smaller photo.', { error: true }); return; }
    const zoneId = document.getElementById('vl-zone').value;
    const n = last.length;
    const src = document.getElementById('vl-clip').value === '__cam' ? 'camera' : document.getElementById('vl-clip').value === '__file' ? 'your file' : 'a drone clip';
    const r = act({ type: 'CREATE_OBSERVATION', title: n ? `Smart Vision: ${n} possible litter item${n === 1 ? '' : 's'} (${src})` : `Smart Vision check, nothing flagged (${src})`, zoneId, category: 'litter', consent: true, upload, note: `Logged from the Smart Vision lab at threshold ${thr.toFixed(2)}.` });
    if (!r.ok) { toast(r.error ?? 'Could not log the observation.', { error: true }); return; }
    const id = r.data.observationId;
    if (n) {
      const r2 = act({ type: 'ADD_MODEL_DETECTIONS', observationId: id, model: { id: LITTERNET.id, version: LITTERNET.version }, proposals: last.map((d) => ({ bbox: d.box.map((v) => Math.round(Math.max(0, Math.min(1, v)) * 1000) / 1000), score: d.score, label: 'litter' })) });
      if (!r2.ok) toast(r2.error ?? 'Saved the photo, but not the boxes.', { error: true });
    }
    toast(`Logged ${id}${n ? ` with ${n} model find${n === 1 ? '' : 's'} for review` : ''}.`, { buttons: [{ label: 'Open it', onClick: () => { location.hash = `#/observations/${id}`; } }], ms: 7000 });
  });
  const pick = (id) => useVideo(`assets/media/video/${id}.mp4`);
  document.getElementById('vl-clip').addEventListener('change', (e) => { if (e.target.value === '__file') document.getElementById('vl-input').click(); else if (e.target.value === '__cam') useCamera(); else pick(e.target.value); });
  document.getElementById('vl-cam').addEventListener('click', useCamera);
  document.getElementById('vl-input').addEventListener('change', (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl = URL.createObjectURL(f);
    document.getElementById('vl-clip').value = '__file';
    if (f.type.startsWith('image/')) {
      stopCam(); video.pause(); video.hidden = true; img.hidden = false; layer.innerHTML = '';
      img.onload = still; img.src = objectUrl;
    } else useVideo(objectUrl);
  });
  window.addEventListener('resize', () => { if (!img.hidden) still(); });
  state.textContent = 'Loading the model…';
  loadLitterNet().then(() => { state.textContent = 'Model ready'; }).catch((e) => { state.textContent = e.message; });
  pick(CLIPS[0].id);
  loop();
}
