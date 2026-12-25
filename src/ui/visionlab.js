// Smart Vision lab: run the litter detector live on any drone clip or picture, including your own
// files (they stay on this device). Shows what the model sees, how fast, and how it was measured.

import { html, raw, esc } from './dom.js';
import { detectLitter, loadLitterNet, loadNaturalFilter, Tracker, LITTERNET, CASCADE, NATURAL_KINDS } from './litternet.js';
import { detectThermal, loadThermalNet, THERMALNET, THERMAL_CLASSES } from './thermalnet.js';
import { act } from './persist.js';
import { toast } from './components.js';
import { MAX_UPLOAD_BYTES } from '../domain/store.js';

const CLIPS = [
  { id: 'litter-shore-live', label: 'Shoreline, bottles and cans' },
  { id: 'litter-pile-live', label: 'Dumped pile on sand' },
  { id: 'litter-rocks-live', label: 'Litter on rocks' },
  { id: 'mangrove-nets-live', label: 'Mangrove edge, nets' },
  { id: 'dugong-pair-live', label: 'Dugongs (no litter)' },
  { id: 'oryx-herd-live', label: 'Oryx herd (no litter; hard case, white oryx can still trigger it)' },
];

// Real drone thermal frames from the HIT-UAV test split (CC BY 4.0, Suo et al. 2023). The thermal
// model never trained on these.
const THERMAL = [
  { id: 'hituav-test-1', label: 'Night, people on a sports field' },
  { id: 'hituav-test-7', label: 'Night, group of people' },
  { id: 'hituav-test-3', label: 'Night, footpath and car park edge' },
  { id: 'hituav-test-2', label: 'Day, road with cars' },
  { id: 'hituav-test-4', label: 'Day, bicycles and people' },
  { id: 'hituav-test-5', label: 'Night, bicycle racks' },
  { id: 'hituav-test-6', label: 'Day, people walking' },
];
let vlMode = 'visible';
let thMetrics = null;
fetch('models/dhafra-thermal-v1.json').then((r) => r.json()).then((m) => { thMetrics = m; }).catch(() => {});
let natMetrics = null;
fetch('models/dhafra-natural-v1.json').then((r) => r.json()).then((m) => { natMetrics = m; }).catch(() => {});

let metrics = null;
fetch('models/dhafra-litter-v1.json').then((r) => r.json()).then((m) => { metrics = m; const el = document.getElementById('vl-card'); if (el) el.outerHTML = cardHtml(); }).catch(() => {});

const pct = (v) => `${Math.round(v * 100)}%`;
const p1 = (v) => `${(v * 100).toFixed(1)}%`;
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
    ${natHtml()}
    <a class="vl-link" href="${esc(m.card ?? 'docs/MODEL_CARD.md')}" target="_blank" rel="noopener">Model card, training plan and data sources ↗</a>
  </div></section>`;
}
function natHtml() {
  const n = natMetrics;
  if (!n) return '';
  return `<div class="vl-l2"><h3>Second layer: natural or litter?</h3>
    <div class="vl-metrics">
      <div><b>${n.natural.after_filter} of ${n.natural.detector_flagged}</b><span>Natural objects left</span><small>Shells, rocks, seaweed and driftwood the detector alone called litter, after the second layer (${n.natural.objects} held-out objects at drone scale)</small></div>
      <div><b>${pct(n.control.kept / n.control.detector_flagged)}</b><span>Litter kept</span><small>Litter shown the same way stays litter: the check that it judges the object, not the picture</small></div>
    </div>
    <p class="vl-fine">On real held-out drone photos: precision ${p1(n.photos.precision_before)} to ${p1(n.photos.precision_after)}, recall ${p1(n.photos.recall_before)} to ${p1(n.photos.recall_after)} (${n.photos.real_litter_dropped} of ${n.photos.litter_items} items set aside). Set-aside boxes stay on screen, greyed, for the reviewer. Threshold ${n.threshold}.</p></div>`;
}

function thermalCardHtml() {
  const m = thMetrics;
  if (!m) return '<section class="card vl-card" id="vl-card"><div class="card-b">Loading the thermal model card…</div></section>';
  const at = m.curve.find((c) => c.threshold === m.threshold) ?? m.curve[0];
  return `<section class="card vl-card" id="vl-card"><div class="card-h"><h2>How well it works</h2><span class="meta">Measured on ${m.images} drone thermal frames it never trained on</span></div><div class="card-b">
    <div class="vl-metrics">
      <div><b>${pct(at.precision)}</b><span>Precision</span><small>Of the boxes it draws, how many are a real person, vehicle or bicycle (right class, IoU 0.5)</small></div>
      <div><b>${pct(at.recall)}</b><span>Recall</span><small>Of the labelled people, vehicles and bicycles, how many it finds</small></div>
      ${m.map50 != null ? `<div><b>${m.map50.toFixed(2)}</b><span>mAP50, all classes</span><small>Box accuracy averaged over people, vehicles and bicycles</small></div>` : ''}
      ${Object.entries(m.classes).map(([k, v]) => `<div><b>${v.ap50.toFixed(2)}</b><span>AP50, ${k}</span><small>${v.objects} labelled in the test frames</small></div>`).join('')}
    </div>
    <p class="vl-fine">Threshold ${m.threshold}. ${esc(m.note ?? '')}</p>
    <a class="vl-link" href="docs/MODEL_CARD.md" target="_blank" rel="noopener">Model card, training and data sources ↗</a>
  </div></section>`;
}

export function viewVisionLab(s) {
  const zones = s?.zones ?? [];
  return html`
  <div class="page-head"><div><div class="eyebrow">Smart Vision lab</div><h1>Our detection models, live on any footage</h1>
    <p class="sub">Three models we trained, working in layers: a litter detector finds candidates, a second model sets aside shells, rocks, seaweed and other things that belong on a beach, and a thermal model finds people and vehicles by heat. All run on this device; your file never leaves it.</p></div>
    <div class="vl-modes" role="tablist" aria-label="Camera"><button type="button" role="tab" data-vlmode="visible" aria-selected="true">Visible: litter</button><button type="button" role="tab" data-vlmode="thermal" aria-selected="false">Thermal: people and vehicles</button></div></div>
  <div class="vl-grid">
    <section class="card vl-stage"><div class="vl-bar">
        <label class="vl-src">Footage <select id="vl-clip">${CLIPS.map((c) => html`<option value="${c.id}">${c.label}</option>`)}<option value="__cam">Live camera</option><option value="__file">Your own file…</option></select></label>
        <label class="vl-src" hidden>Thermal frame <select id="vl-tclip">${THERMAL.map((c) => html`<option value="${c.id}">${c.label}</option>`)}<option value="__file">Your own thermal file…</option></select></label>
        <button class="btn sm" type="button" id="vl-cam">Use the camera</button>
        <label class="vl-file btn sm">Use your own video or photo<input id="vl-input" type="file" accept="video/*,image/*" hidden></label>
        <label class="vl-thr">Sensitivity <input id="vl-thr" type="range" min="0.15" max="0.6" step="0.05" value="${CASCADE.from}"><output id="vl-thr-o">${CASCADE.from.toFixed(2)}</output></label>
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
      <div class="vl-legend" id="vl-legend"></div>
      <p class="vl-fine" id="vl-fine">Boxes come from the models running now on this device, frame by frame, with a small tracker that keeps each item steady. Nothing is precomputed. The camera picture stays on this device until you log it.</p>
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
    const th = vlMode === 'thermal';
    layer.innerHTML = items.map((b) => {
      const [x1, y1, x2, y2] = b.box;
      const cls = th ? THERMAL_CLASSES[b.cls] : null;
      const tag = b.natural ? `${b.natural.label} · not litter, left alone` : cls ? `${cls.label} ${Math.round(b.score * 100)}%` : `Litter ${Math.round(b.score * 100)}%`;
      return `<div class="vl-box${b.natural ? ' nat' : ''}${cls ? ' th' : ''}" style="left:${ox + x1 * sw * k}px;top:${oy + y1 * sh * k}px;width:${(x2 - x1) * sw * k}px;height:${(y2 - y1) * sh * k}px${cls ? `;--bc:${cls.tone}` : ''}"><span>${esc(tag)}</span></div>`;
    }).join('');
    const keep = items.filter((b) => !b.natural);
    if (th) {
      const by = THERMAL_CLASSES.map((c, i) => [c, keep.filter((b) => b.cls === i).length]).filter(([, n]) => n);
      count.textContent = by.length ? by.map(([c, n]) => `${n} ${c.id === 'person' ? (n === 1 ? 'person' : 'people') : c.id === 'vehicle' ? `vehicle${n === 1 ? '' : 's'}` : `bicycle${n === 1 ? '' : 's'}`}`).join(', ') : 'No people or vehicles';
    } else {
      const nat = items.filter((b) => b.natural);
      const kinds = Object.entries(nat.reduce((a, b) => ({ ...a, [b.natural.kind]: (a[b.natural.kind] ?? 0) + 1 }), {}))
        .map(([k, n]) => `${n} ${(NATURAL_KINDS[k] ?? 'natural object').toLowerCase()}${n === 1 ? '' : 's'}`.replace('bare grounds', 'bare ground').replace('seaweeds', 'seaweed').replace('coral rubbles', 'coral rubble'));
      count.textContent = `${keep.length} item${keep.length === 1 ? '' : 's'} of litter${nat.length ? ` · left alone, not litter: ${kinds.join(', ')}` : ''}`;
    }
    last = keep;
    logBtn.disabled = false;
  };

  // Between model runs, boxes follow their items along each track's velocity, once per screen refresh.
  let painting = false;
  const paint = () => {
    if (token !== loopToken || video.hidden || !document.body.contains(video)) { painting = false; return; }
    draw(tracker.at(video.currentTime), video);
    requestAnimationFrame(paint);
  };
  const loop = async () => {
    while (token === loopToken && document.body.contains(video)) {
      if (video.hidden || video.paused || video.readyState < 2) { await new Promise((r) => setTimeout(r, 150)); continue; }
      const t0 = performance.now();
      try {
        const tc = video.currentTime;
        const found = vlMode === 'thermal' ? await detectThermal(video, { width: 640, threshold: thr }) : await detectLitter(video, { width: 640, threshold: thr, cascade: CASCADE });
        if (token !== loopToken) return;
        if (video.currentTime < tc) tracker = new Tracker(); // the clip looped while this frame was analysed
        tracker.update(found, tc);
        if (!painting) { painting = true; requestAnimationFrame(paint); }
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
      const found = vlMode === 'thermal' ? await detectThermal(img, { width: 640, threshold: thr }) : await detectLitter(img, { width: Math.min(1024, img.naturalWidth || 1024), scales: [Math.min(1024, img.naturalWidth || 1024), 512], threshold: thr, cascade: CASCADE });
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
    const th = vlMode === 'thermal';
    const r = act({ type: 'CREATE_OBSERVATION', title: th ? (n ? `Thermal: ${count.textContent} (${src})` : `Thermal check, nothing found (${src})`) : n ? `Smart Vision: ${n} possible litter item${n === 1 ? '' : 's'} (${src})` : `Smart Vision check, nothing flagged (${src})`, zoneId, category: th ? 'thermal' : 'litter', consent: true, upload, note: `Logged from the Smart Vision lab at threshold ${thr.toFixed(2)}.` });
    if (!r.ok) { toast(r.error ?? 'Could not log the observation.', { error: true }); return; }
    const id = r.data.observationId;
    if (n) {
      const r2 = act({ type: 'ADD_MODEL_DETECTIONS', observationId: id, model: th ? { id: THERMALNET.id, version: THERMALNET.version } : { id: LITTERNET.id, version: LITTERNET.version }, proposals: last.map((d) => ({ bbox: d.box.map((v) => Math.round(Math.max(0, Math.min(1, v)) * 1000) / 1000), score: d.score, label: th ? THERMAL_CLASSES[d.cls].id : 'litter' })) });
      if (!r2.ok) toast(r2.error ?? 'Saved the photo, but not the boxes.', { error: true });
    }
    toast(`Logged ${id}${n ? ` with ${n} model find${n === 1 ? '' : 's'} for review` : ''}.`, { buttons: [{ label: 'Open it', onClick: () => { location.hash = `#/observations/${id}`; } }], ms: 7000 });
  });
  const pick = (id) => useVideo(`assets/media/video/${id}.mp4`);
  const tclip = document.getElementById('vl-tclip');
  const showFrame = (src) => { stopCam(); video.pause(); video.hidden = true; img.hidden = false; layer.innerHTML = ''; img.onload = still; img.src = src; };
  const legend = document.getElementById('vl-legend');
  const setMode = (m) => {
    vlMode = m;
    document.querySelectorAll('[data-vlmode]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.vlmode === m)));
    document.getElementById('vl-clip').closest('label').hidden = m === 'thermal';
    tclip.closest('label').hidden = m !== 'thermal';
    document.getElementById('vl-cam').hidden = m === 'thermal';
    tracker = new Tracker(); last = []; count.textContent = '';
    legend.innerHTML = m === 'thermal'
      ? `${THERMAL_CLASSES.map((c) => `<span><i style="--bc:${c.tone}"></i>${c.label}</span>`).join('')}<small>Frames: HIT-UAV test split (CC BY 4.0, Suo et al. 2023), never used in training.</small>`
      : `<span><i class="lit"></i>Litter: found by the detector, confirmed by the second model</span><span><i class="nat"></i>Not litter, left alone: shells, rocks, seaweed, driftwood, coral, crabs, mangrove roots</span><small>Both models were also trained on what is not litter: the second on photos of ${Object.values(NATURAL_KINDS).length} natural kinds, the detector on Al Dhafra frames with wildlife and no litter. Lab setting: candidates from ${CASCADE.from.toFixed(2)}, kept when the detector alone is sure (0.40) or the second model agrees it is litter. The scores in the card are for the detector alone at 0.40.</small>`;
    const card = document.getElementById('vl-card');
    if (card) card.outerHTML = m === 'thermal' ? thermalCardHtml() : cardHtml();
    state.textContent = 'Loading the model…';
    (m === 'thermal' ? loadThermalNet() : Promise.all([loadLitterNet(), loadNaturalFilter().catch(() => null)])).then(() => { state.textContent = 'Model ready'; }).catch((e) => { state.textContent = e.message; });
    if (m === 'thermal') showFrame(`assets/media/thermal/${tclip.value}.jpg`);
    else { const v = document.getElementById('vl-clip').value; pick(CLIPS.some((c) => c.id === v) ? v : CLIPS[0].id); }
  };
  document.querySelectorAll('[data-vlmode]').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.vlmode)));
  tclip.addEventListener('change', (e) => { if (e.target.value === '__file') document.getElementById('vl-input').click(); else showFrame(`assets/media/thermal/${e.target.value}.jpg`); });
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
  setMode(vlMode);
  loop();
}
