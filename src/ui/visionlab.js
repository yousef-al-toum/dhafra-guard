// Smart Vision lab: run the litter detector live on any drone clip or picture, including your own
// files (they stay on this device). Shows what the model sees, how fast, and how it was measured.

import { html, raw, esc } from './dom.js';
import { detectLitter, loadLitterNet, Tracker, LITTERNET } from './litternet.js';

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

export function viewVisionLab() {
  return html`
  <div class="page-head"><div><div class="eyebrow">Smart Vision lab</div><h1>Our litter detector, live on any footage</h1>
    <p class="sub">${LITTERNET.note} Pick a drone clip from Al Dhafra or drop in your own video or photo. Your file never leaves this device.</p></div></div>
  <div class="vl-grid">
    <section class="card vl-stage"><div class="vl-bar">
        <label class="vl-src">Footage <select id="vl-clip">${CLIPS.map((c) => html`<option value="${c.id}">${c.label}</option>`)}<option value="__file">Your own file…</option></select></label>
        <label class="vl-file btn sm">Use your own video or photo<input id="vl-input" type="file" accept="video/*,image/*" hidden></label>
        <label class="vl-thr">Sensitivity <input id="vl-thr" type="range" min="0.2" max="0.7" step="0.05" value="0.4"><output id="vl-thr-o">0.40</output></label>
      </div>
      <div class="vl-view" id="vl-view">
        <video id="vl-video" muted loop playsinline crossorigin="anonymous"></video>
        <img id="vl-img" alt="" hidden>
        <div class="vl-layer" id="vl-layer" aria-hidden="true"></div>
        <div class="vl-hud"><span id="vl-state">Loading the model…</span><span id="vl-count"></span><span id="vl-speed"></span></div>
      </div>
      <p class="vl-fine">Boxes come from the model running now on this device, frame by frame, with a small tracker that keeps each item steady. Nothing is precomputed.</p>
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
  const token = ++loopToken;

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
    img.hidden = true; video.hidden = false; layer.innerHTML = ''; tracker = new Tracker();
    video.src = src; video.play().catch(() => {});
  };
  const pick = (id) => useVideo(`assets/media/video/${id}.mp4`);
  document.getElementById('vl-clip').addEventListener('change', (e) => { if (e.target.value === '__file') document.getElementById('vl-input').click(); else pick(e.target.value); });
  document.getElementById('vl-input').addEventListener('change', (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl = URL.createObjectURL(f);
    document.getElementById('vl-clip').value = '__file';
    if (f.type.startsWith('image/')) {
      video.pause(); video.hidden = true; img.hidden = false; layer.innerHTML = '';
      img.onload = still; img.src = objectUrl;
    } else useVideo(objectUrl);
  });
  window.addEventListener('resize', () => { if (!img.hidden) still(); });
  state.textContent = 'Loading the model…';
  loadLitterNet().then(() => { state.textContent = 'Model ready'; }).catch((e) => { state.textContent = e.message; });
  pick(CLIPS[0].id);
  loop();
}
