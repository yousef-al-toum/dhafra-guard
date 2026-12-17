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
export async function detectLitter(source, { width = 1024, threshold = null, max = 60 } = {}) {
  const { ort, session, meta } = await loadLitterNet();
  const { data, w, h } = pixels(source, width);
  const n = w * h;
  const chw = new Float32Array(3 * n);
  for (let i = 0, j = 0; i < n; i++, j += 4) { chw[i] = data[j]; chw[n + i] = data[j + 1]; chw[2 * n + i] = data[j + 2]; }
  const out = await session.run({ image: new ort.Tensor('float32', chw, [1, 3, h, w]) });
  const heat = out.heat.data, peak = out.peak.data, wh = out.wh.data, off = out.off.data;
  const [, , gh, gw] = out.heat.dims;
  const m = gh * gw;
  const thr = threshold ?? meta.threshold ?? 0.4;
  const found = [];
  for (let i = 0; i < m; i++) {
    const v = heat[i];
    if (v < thr || v < peak[i]) continue;
    const y = Math.floor(i / gw), x = i - y * gw;
    const bw = Math.exp(wh[i]) * STRIDE, bh = Math.exp(wh[m + i]) * STRIDE;
    const cx = (x + off[i]) * STRIDE, cy = (y + off[m + i]) * STRIDE;
    found.push({ box: [Math.max(0, (cx - bw / 2) / w), Math.max(0, (cy - bh / 2) / h), Math.min(1, (cx + bw / 2) / w), Math.min(1, (cy + bh / 2) / h)], score: v, label: 'litter' });
  }
  found.sort((a, b) => b.score - a.score);
  return found.slice(0, max);
}

/**
 * Keeps boxes steady across video frames: each new box joins the nearest track (IoU), scores are
 * smoothed, and a track needs two sightings before it shows and fades after a few misses.
 */
export class Tracker {
  constructor() { this.tracks = []; this.next = 1; }
  update(dets) {
    const iou = (a, b) => {
      const x1 = Math.max(a[0], b[0]), y1 = Math.max(a[1], b[1]), x2 = Math.min(a[2], b[2]), y2 = Math.min(a[3], b[3]);
      const i = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
      return i / ((a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - i || 1);
    };
    const used = new Set();
    for (const t of this.tracks) {
      let best = -1, bi = -1;
      dets.forEach((d, i) => { if (!used.has(i)) { const o = iou(t.box, d.box); if (o > best) { best = o; bi = i; } } });
      if (best > 0.15) {
        const d = dets[bi]; used.add(bi);
        t.box = t.box.map((v, j) => v * 0.4 + d.box[j] * 0.6); t.score = t.score * 0.5 + d.score * 0.5; t.hits++; t.miss = 0;
      } else t.miss++;
    }
    dets.forEach((d, i) => { if (!used.has(i)) this.tracks.push({ id: this.next++, box: d.box, score: d.score, hits: 1, miss: 0 }); });
    this.tracks = this.tracks.filter((t) => t.miss < 4);
    return this.tracks.filter((t) => t.hits >= 2);
  }
}
