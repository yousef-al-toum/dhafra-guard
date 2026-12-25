// Smart Vision litter detector: our own model, trained for this project on real drone photos of litter
// and on copy-paste sheets over Al Dhafra coast frames (see docs/MODEL_CARD.md). It runs on this device
// with ONNX Runtime Web (MIT); no image leaves the device. Any picture or video frame works, including
// footage the model has never seen.
//
// The network outputs a litter heatmap on a 4-pixel grid; each local peak above the threshold is one
// item, with its box size and sub-cell offset. Scores are not calibrated for Al Dhafra flights yet, so
// every find still goes to a person (the rules engine enforces that).

const ORT = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/ort.wasm.min.js';
const MODEL_URL = 'models/dhafra-litter-v1.onnx';
const STRIDE = 4;

export const LITTERNET = {
  id: 'dhafra-litter-net',
  version: 'v1',
  note: 'Dhafra Guard litter detector v1: a centre-point network on a MobileNetV3 backbone, trained for this project. Runs on this device. Not yet calibrated on Al Dhafra flights, so a person confirms each find.',
};

let ready = null;
function loadScript(src) {
  return new Promise((ok, bad) => {
    if (window.ort) { ok(); return; }
    const s = document.createElement('script');
    s.src = src; s.async = true; s.crossOrigin = 'anonymous';
    s.onload = ok; s.onerror = () => bad(new Error('Could not load the on-device AI runtime. Check the connection and try again.'));
    document.head.appendChild(s);
  });
}

/** Load the runtime and the model once. Resolves to the session and its threshold. */
export function loadLitterNet() {
  if (!ready) {
    ready = (async () => {
      await loadScript(ORT);
      const ort = window.ort;
      ort.env.wasm.wasmPaths = ORT.slice(0, ORT.lastIndexOf('/') + 1);
      ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 2) : 1;
      const [session, meta] = await Promise.all([
        ort.InferenceSession.create(MODEL_URL, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' }),
        fetch('models/dhafra-litter-v1.json').then((r) => r.json()).catch(() => ({ threshold: 0.4 })),
      ]);
      return { ort, session, meta };
    })();
    ready.catch(() => { ready = null; });
  }
  return ready;
}

const canvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;

/** Pixels of an image, video or canvas at `width` (height keeps the aspect, both rounded to 32). */
function pixels(source, width) {
  const sw = source.videoWidth || source.naturalWidth || source.width;
  const sh = source.videoHeight || source.naturalHeight || source.height;
  const k = width / sw;
  const w = Math.max(32, Math.round((sw * k) / 32) * 32);
  const h = Math.max(32, Math.round((sh * k) / 32) * 32);
  canvas.width = w; canvas.height = h;
  const g = canvas.getContext('2d', { willReadFrequently: true });
  g.drawImage(source, 0, 0, w, h);
  return { data: g.getImageData(0, 0, w, h).data, w, h };
}

/**
 * Litter in one picture or video frame.
 * Returns [{ box: [x1, y1, x2, y2] normalised 0..1, score, label }], strongest first.
 * `width` is the working resolution: 1024 for photos, about 640 for live video.
 */
// Two-model mode for close-range footage and phone photos. The detector was trained mostly on survey
// height, so a bottle filling much of the frame scores lower. With a cascade it proposes candidates
// from a lower bar (`from`), and a candidate stays as litter when the detector alone is sure (its own
// threshold) or the second model, trained on close-range photos, agrees it is litter (`keep`).
// Anything the second model calls natural stays visible, set aside. Unsure candidates are dropped.
export const CASCADE = Object.freeze({ from: 0.2, keep: 0.5 });

const overlap = (a, b) => {
  const ix = Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])), iy = Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
  const i = ix * iy, A = (a[2] - a[0]) * (a[3] - a[1]), B = (b[2] - b[0]) * (b[3] - b[1]);
  return { iou: i / (A + B - i || 1), inside: i / (Math.min(A, B) || 1) };
};
/** One box per item: drop weaker boxes that mostly overlap, or sit inside, a stronger one. */
export function suppress(items, { iou = 0.4, inside = 0.7 } = {}) {
  const keep = [];
  for (const d of items) if (keep.every((k) => { const o = overlap(d.box, k.box); return o.iou < iou && o.inside < inside; })) keep.push(d);
  return keep;
}

export async function detectLitter(source, { width = 1024, threshold = null, max = 60, layered = true, cascade = null, scales = null } = {}) {
  const { ort, session, meta } = await loadLitterNet();
  const sure = meta.threshold ?? 0.4;
  const thr = cascade ? Math.min(cascade.from, threshold ?? cascade.from) : threshold ?? sure;
  // Photos can add a smaller pass (`scales`, for example [1024, 512]): close-up items shrink towards the
  // size the detector learned from survey height. Boxes from all passes are merged, one per item.
  let found = [];
  for (const sw of scales ?? [width]) found.push(...await rawPass(source, sw, thr, ort, session));
  found.sort((a, b) => b.score - a.score);
  const top = suppress(found).slice(0, cascade ? Math.max(max, 80) : max);
  const { w, h } = scales ? pixels(source, width) : lastSize; // the second layer crops from the full-size picture
  let filtered = false;
  if ((layered || cascade) && top.length) filtered = await naturalLayer(top, w, h).then(() => true, () => false); // the detector's boxes stand if the filter cannot load
  if (!cascade) return top;
  const kept = top.filter((d) => d.natural || d.score >= sure || (filtered && d.pLitter >= cascade.keep));
  return kept.slice(0, max);
}

let lastSize = { w: 0, h: 0 };
async function rawPass(source, width, thr, ort, session) {
  const { data, w, h } = pixels(source, width);
  lastSize = { w, h };
  const n = w * h;
  const chw = new Float32Array(3 * n);
  for (let i = 0, j = 0; i < n; i++, j += 4) { chw[i] = data[j]; chw[n + i] = data[j + 1]; chw[2 * n + i] = data[j + 2]; }
  const out = await session.run({ image: new ort.Tensor('float32', chw, [1, 3, h, w]) });
  const heat = out.heat.data, peak = out.peak.data, wh = out.wh.data, off = out.off.data;
  const [, , gh, gw] = out.heat.dims;
  const m = gh * gw;
  const found = [];
  for (let i = 0; i < m; i++) {
    const v = heat[i];
    if (v < thr || v < peak[i]) continue;
    const y = Math.floor(i / gw), x = i - y * gw;
    const bw = Math.exp(wh[i]) * STRIDE, bh = Math.exp(wh[m + i]) * STRIDE;
    const cx = (x + off[i]) * STRIDE, cy = (y + off[m + i]) * STRIDE;
    found.push({ box: [Math.max(0, (cx - bw / 2) / w), Math.max(0, (cy - bh / 2) / h), Math.min(1, (cx + bw / 2) / w), Math.min(1, (cy + bh / 2) / h)], score: v, label: 'litter' });
  }
  return found;
}

// Layer 2: the natural-object filter. Each box the detector proposes is cropped with some context and
// classified as litter or as something that belongs on a beach (shell, rock, seaweed, driftwood, coral,
// crab, mangrove, bare ground). Boxes it is confident are natural get `natural: { kind, p }` and are
// left out of the litter count; they stay visible, greyed, so a person can see what was set aside.
export const NATURAL_KINDS = { shell: 'Sea shell', rock: 'Rock', seaweed: 'Seaweed', wood: 'Driftwood', coral: 'Coral rubble', crab: 'Crab', mangrove: 'Mangrove root', ground: 'Bare ground' };
const NAT_CLASSES = ['litter', 'shell', 'rock', 'seaweed', 'wood', 'coral', 'crab', 'mangrove', 'ground'];
let natReady = null;
export function loadNaturalFilter() {
  if (!natReady) {
    natReady = (async () => {
      const { ort } = await loadLitterNet();
      const [session, meta] = await Promise.all([
        ort.InferenceSession.create('models/dhafra-natural-v1.onnx', { executionProviders: ['wasm'], graphOptimizationLevel: 'all' }),
        fetch('models/dhafra-natural-v1.json').then((r) => r.json()).catch(() => ({ threshold: 0.7 })),
      ]);
      return { ort, session, meta };
    })();
    natReady.catch(() => { natReady = null; });
  }
  return natReady;
}
const crop = typeof document !== 'undefined' ? document.createElement('canvas') : null;
async function naturalLayer(items, w, h) {
  const { ort, session, meta } = await loadNaturalFilter();
  const S = 96, M = 0.35;
  crop.width = S; crop.height = S;
  const g = crop.getContext('2d', { willReadFrequently: true });
  const n = S * S, chw = new Float32Array(items.length * 3 * n);
  items.forEach((d, k) => {
    const [x1, y1, x2, y2] = [d.box[0] * w, d.box[1] * h, d.box[2] * w, d.box[3] * h];
    const s = Math.max(x2 - x1, y2 - y1) * (1 + 2 * M), cx = (x1 + x2) / 2, cy = (y1 + y2) / 2;
    g.clearRect(0, 0, S, S);
    g.drawImage(canvas, cx - s / 2, cy - s / 2, s, s, 0, 0, S, S);
    const px = g.getImageData(0, 0, S, S).data, o = k * 3 * n;
    for (let i = 0, j = 0; i < n; i++, j += 4) { chw[o + i] = px[j]; chw[o + n + i] = px[j + 1]; chw[o + 2 * n + i] = px[j + 2]; }
  });
  const out = await session.run({ crops: new ort.Tensor('float32', chw, [items.length, 3, S, S]) });
  const P = out.probs.data, C = NAT_CLASSES.length, thr = meta.threshold ?? 0.7;
  items.forEach((d, k) => {
    const row = Array.from(P.slice(k * C, (k + 1) * C));
    const pNat = 1 - row[0];
    let best = 1; for (let c = 2; c < C; c++) if (row[c] > row[best]) best = c;
    d.pLitter = row[0];
    // Name the kind only when the model is fairly sure which one it is; otherwise say what matters: not litter.
    const named = row[best] >= 0.6;
    if (pNat >= thr) d.natural = { kind: named ? NAT_CLASSES[best] : 'natural', label: named ? NATURAL_KINDS[NAT_CLASSES[best]] : 'Natural object', p: pNat };
  });
}

/**
 * Keeps boxes steady across video frames: each new box joins the nearest track (IoU), scores are
 * smoothed, and a track needs two sightings before it shows and fades after a few misses.
 */
export class Tracker {
  constructor() { this.tracks = []; this.next = 1; }
  /**
   * `t` is the video time (seconds) of the frame the detections came from. With it, each track keeps a
   * velocity, so `at(time)` can place boxes where the items are now while the next frame is analysed.
   */
  update(dets, time = null) {
    const iou = (a, b) => {
      const x1 = Math.max(a[0], b[0]), y1 = Math.max(a[1], b[1]), x2 = Math.min(a[2], b[2]), y2 = Math.min(a[3], b[3]);
      const i = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
      return i / ((a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - i || 1);
    };
    const used = new Set();
    for (const t of this.tracks) {
      let best = -1, bi = -1;
      const dt0 = time != null && t.t != null ? time - t.t : 0;
      const guess = dt0 > 0 && dt0 < 2 ? t.box.map((v, j) => v + t.v[j] * dt0) : t.box;
      // Match by overlap, or by centre distance when the camera zooms or pans fast.
      const near = (a, b) => Math.hypot((a[0] + a[2] - b[0] - b[2]) / 2, (a[1] + a[3] - b[1] - b[3]) / 2) < 0.6 * Math.max(a[2] - a[0], a[3] - a[1], 0.02);
      dets.forEach((d, i) => { if (!used.has(i)) { const o = iou(guess, d.box) + (near(guess, d.box) ? 0.2 : 0); if (o > best) { best = o; bi = i; } } });
      if (best > 0.15) {
        const d = dets[bi]; used.add(bi);
        const dt = time != null && t.t != null ? time - t.t : 0;
        const prior = dt > 0 && dt < 2 ? t.box.map((v, j) => v + t.v[j] * dt) : t.box;
        if (dt > 0 && dt < 2) t.v = t.v.map((v, j) => v * 0.5 + ((d.box[j] - t.box[j]) / dt) * 0.5);
        else t.v = [0, 0, 0, 0];
        t.t = time;
        t.box = prior.map((v, j) => v * 0.25 + d.box[j] * 0.75); t.score = t.score * 0.5 + d.score * 0.5; t.hits++; t.miss = 0; t.pLitter = d.pLitter;
        // Litter or natural is decided over several frames, so a label does not flicker.
        t.nat = t.nat * 0.6 + (d.natural ? 0.4 : 0);
        if (d.natural) t.lastNatural = d.natural;
        t.natural = t.nat >= 0.5 ? t.lastNatural : undefined;
      } else t.miss++;
    }
    dets.forEach((d, i) => { if (!used.has(i)) this.tracks.push({ id: this.next++, box: d.box, v: [0, 0, 0, 0], t: time, score: d.score, natural: d.natural, lastNatural: d.natural, nat: d.natural ? 1 : 0, pLitter: d.pLitter, hits: 1, miss: 0 }); });
    this.tracks = this.tracks.filter((t) => t.miss < 4); // kept a moment to re-match, not drawn
    // Only boxes matched in this frame are drawn, so no box is left on empty sand when the camera moves.
    return this.tracks.filter((t) => t.miss === 0 && (t.hits >= 2 || t.score >= 0.3 || t.natural));
  }

  /** Shown tracks moved to video time `time` along their velocity (at most 1.5 s ahead). */
  at(time) {
    return this.tracks.filter((t) => t.miss === 0 && (t.hits >= 2 || t.score >= 0.3 || t.natural)).map((t) => {
      const dt = t.t != null ? time - t.t : 0;
      if (!(dt > 0 && dt < 1.5)) return t;
      const b = t.box.map((v, j) => v + t.v[j] * dt);
      return { ...t, box: [Math.max(0, b[0]), Math.max(0, b[1]), Math.min(1, b[2]), Math.min(1, b[3])] };
    });
  }
}
