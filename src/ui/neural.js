// Smart Vision, neural layer: a pretrained object-detection network (COCO-SSD, MobileNet v2 backbone,
// TensorFlow.js, Apache 2.0) that runs in the browser on the device's GPU or CPU. No image leaves the device.
// It knows the 80 COCO classes; the ones that matter on a beach are mapped to coastal labels below.
// It is not fine-tuned on aerial litter yet, and its scores are not calibrated for this use,
// so everything it finds still goes to a person (the rules engine enforces that).

const TFJS = 'https://cdn.jsdelivr.net/npm/@tensorflow/tfjs@4.22.0/dist/tf.min.js';
const COCO = 'https://cdn.jsdelivr.net/npm/@tensorflow-models/coco-ssd@2.2.3/dist/coco-ssd.min.js';

export const NEURAL = {
  id: 'smart-vision-net',
  version: 'coco-ssd-mobilenet-v2',
  note: 'Pretrained neural object detector (COCO-SSD, MobileNet v2, TensorFlow.js, Apache 2.0) running in the browser. Not yet fine-tuned on aerial litter; scores are not calibrated for this use.',
};

// COCO class -> what it means on the coast. Classes not listed are ignored.
const COAST = {
  bottle: 'plastic bottle', cup: 'cup or can', 'wine glass': 'glass', bowl: 'container', handbag: 'plastic bag',
  backpack: 'bag', suitcase: 'large debris', 'sports ball': 'ball or float',
  // Not mapped (QA, 16 Dec): umbrella, bench and chair are fixed beach furniture; kite and frisbee were a
  // dugong and a seagrass patch seen from above. They still count as context that explains a scene box.
  'cell phone': 'small debris', book: 'paper debris', vase: 'container', 'teddy bear': 'toy debris',
  tie: 'rope or strap', skateboard: 'board debris', surfboard: 'board debris', boat: 'boat', bird: 'bird (wildlife)',
  dog: 'animal', cat: 'animal', horse: 'animal', person: 'person', car: 'vehicle', truck: 'vehicle',
};

let modelP = null;
const load = (src) => new Promise((ok, bad) => {
  if ([...document.scripts].some((s) => s.src === src)) return ok();
  const s = document.createElement('script');
  s.src = src; s.async = true; s.crossOrigin = 'anonymous';
  s.onload = () => ok(); s.onerror = () => bad(new Error('The neural detector could not load (offline?). Smart Vision Lite still runs.'));
  document.head.appendChild(s);
});

/** Load the network once (about 6 MB, cached by the browser afterwards). */
export function loadNeural() {
  modelP ??= (async () => {
    await load(TFJS);
    await load(COCO);
    return window.cocoSsd.load({ base: 'mobilenet_v2' });
  })().catch((e) => { modelP = null; throw e; });
  return modelP;
}

const imageOf = (source) => (typeof source !== 'string' ? Promise.resolve(source) : new Promise((ok, bad) => {
  const im = new Image();
  im.crossOrigin = 'anonymous';
  im.onload = () => ok(im); im.onerror = () => bad(new Error('Could not read the photo.'));
  im.src = source;
}));

/** Detect objects. Resolves [{ bbox:[x0,y0,x1,y1] normalised, score, label, cocoClass }]. */
// People, vehicles and animals need more evidence than litter-like classes: a wrong "person" on a
// rubbish pile is worse than a missed one.
const MIN_BY_CLASS = { person: 0.6, car: 0.5, truck: 0.5, boat: 0.5, bird: 0.6, dog: 0.5, cat: 0.5, horse: 0.5 };
export async function detectObjects(source, { minScore = 0.3, max = 12, withContext = false } = {}) {
  const [model, img] = await Promise.all([loadNeural(), imageOf(source)]);
  const W = img.naturalWidth || img.width, H = img.naturalHeight || img.height;
  const raw = await model.detect(img, 60, 0.2);
  const norm = (d) => { const [x, y, w, h] = d.bbox; return [x / W, y / H, (x + w) / W, (y + h) / H]; };
  const keep = raw
    .filter((d) => COAST[d.class] && d.score >= Math.max(minScore, MIN_BY_CLASS[d.class] ?? 0))
    .slice(0, max)
    .map((d) => {
      const [x, y, w, h] = d.bbox;
      return {
        bbox: [x / W, y / H, (x + w) / W, (y + h) / H].map((v) => Math.round(Math.min(1, Math.max(0, v)) * 1000) / 1000),
        score: Math.round(d.score * 100) / 100,
        label: COAST[d.class],
        cocoClass: d.class,
      };
    });
  if (!withContext) return keep;
  // Context: anything the network recognises at all (cars, benches, plants, umbrellas...), even weakly.
  // Used only to explain away scene-layer boxes, never shown as detections.
  return { detections: keep, context: raw.map((d) => ({ bbox: norm(d), cocoClass: d.class, score: d.score })) };
}
