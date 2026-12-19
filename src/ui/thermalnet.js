// Thermal detector: our own model for drone infrared frames, trained for this project on HIT-UAV
// (drone thermal frames at 60 to 130 m, day and night, CC BY 4.0). It finds people, vehicles and
// bicycles by their heat. Runs on this device with ONNX Runtime Web; no frame leaves the device.
//
// Input is a white-hot greyscale frame (hotter is brighter). A colour-palette frame (ironbow and
// similar) is turned into brightness first, which keeps the hot-to-cold order.

import { loadLitterNet } from './litternet.js';

const MODEL_URL = 'models/dhafra-thermal-v1.onnx';
const STRIDE = 4;
export const THERMAL_CLASSES = [
  { id: 'person', label: 'Person', tone: '#ffd166' },
  { id: 'vehicle', label: 'Vehicle', tone: '#4cc9f0' },
  { id: 'bicycle', label: 'Bicycle or motorbike', tone: '#b5e48c' },
];
export const THERMALNET = {
  id: 'dhafra-thermal-net',
  version: 'v1',
  note: 'Dhafra Guard thermal detector v1: the same centre-point network as our litter detector, trained for this project on drone infrared frames. Finds people, vehicles and bicycles by heat. Runs on this device.',
};

let ready = null;
export function loadThermalNet() {
  if (!ready) {
    ready = (async () => {
      const { ort } = await loadLitterNet(); // same runtime, loaded once
      const [session, meta] = await Promise.all([
        ort.InferenceSession.create(MODEL_URL, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' }),
        fetch('models/dhafra-thermal-v1.json').then((r) => r.json()).catch(() => ({ threshold: 0.35 })),
      ]);
      return { ort, session, meta };
    })();
    ready.catch(() => { ready = null; });
  }
  return ready;
}

const canvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;

/** People, vehicles and bicycles in a thermal picture or frame: [{ box (0..1), score, cls, label }]. */
export async function detectThermal(source, { width = 640, threshold = null, max = 80 } = {}) {
  const { ort, session, meta } = await loadThermalNet();
  const sw = source.videoWidth || source.naturalWidth || source.width;
  const sh = source.videoHeight || source.naturalHeight || source.height;
  const k = width / sw;
  const w = Math.max(32, Math.round((sw * k) / 32) * 32), h = Math.max(32, Math.round((sh * k) / 32) * 32);
  canvas.width = w; canvas.height = h;
  const g = canvas.getContext('2d', { willReadFrequently: true });
  g.drawImage(source, 0, 0, w, h);
  const px = g.getImageData(0, 0, w, h).data;
  const n = w * h, grey = new Float32Array(n);
  for (let i = 0, j = 0; i < n; i++, j += 4) grey[i] = 0.299 * px[j] + 0.587 * px[j + 1] + 0.114 * px[j + 2];
  const out = await session.run({ image: new ort.Tensor('float32', grey, [1, 1, h, w]) });
  const heat = out.heat.data, peak = out.peak.data, wh = out.wh.data, off = out.off.data;
  const [, C, gh, gw] = out.heat.dims;
  const m = gh * gw;
  const thr = threshold ?? meta.threshold ?? 0.35;
  const found = [];
  for (let c = 0; c < C; c++) {
    for (let i = 0; i < m; i++) {
      const v = heat[c * m + i];
      if (v < thr || v < peak[c * m + i]) continue;
      const y = Math.floor(i / gw), x = i - y * gw;
      const bw = Math.exp(wh[i]) * STRIDE, bh = Math.exp(wh[m + i]) * STRIDE;
      const cx = (x + off[i]) * STRIDE, cy = (y + off[m + i]) * STRIDE;
      found.push({ box: [Math.max(0, (cx - bw / 2) / w), Math.max(0, (cy - bh / 2) / h), Math.min(1, (cx + bw / 2) / w), Math.min(1, (cy + bh / 2) / h)], score: v, cls: c, label: THERMAL_CLASSES[c].label });
    }
  }
  found.sort((a, b) => b.score - a.score);
  return found.slice(0, max);
}
