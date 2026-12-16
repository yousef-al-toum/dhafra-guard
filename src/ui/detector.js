// Smart Vision Lite: the in-browser preview of the Smart Vision detector (scene model + region proposals).
// Runs in the browser on any photo, with no download and no external service.
// 1. Learn the scene's background colours (sand, wet sand, water, seaweed) with k-means in Lab.
// 2. Score each pixel by how far it is from every background colour, boosted for saturated colours.
// 3. Keep the unusual pixels, join them into blobs, and box the blobs.
// 4. Guess a label from colour and shape. The score is an anomaly strength (0 to 1), not a probability.
// A person accepts, relabels or rejects every proposal, like any other annotation.

export const DETECTOR = { id: 'smart-vision-lite', version: 'v1', note: 'In-browser preview of the Smart Vision detector: learns the scene background, proposes regions by colour and shape and suggests a label. Not yet trained on litter; scores are anomaly strength, not probability.' };

const W = 224;

function toLab(r, g, b) {
  const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const R = lin(r); const G = lin(g); const B = lin(b);
  const x = (0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047;
  const y = 0.2126 * R + 0.7152 * G + 0.0722 * B;
  const z = (0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883;
  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const fx = f(x); const fy = f(y); const fz = f(z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

function kmeans(px, k, iters = 8) {
  const n = px.length / 3;
  const cent = [];
  for (let i = 0; i < k; i++) { const j = Math.floor(((i + 0.5) / k) * n) * 3; cent.push([px[j], px[j + 1], px[j + 2]]); }
  const assign = new Uint8Array(n);
  for (let it = 0; it < iters; it++) {
    const sum = cent.map(() => [0, 0, 0, 0]);
    for (let i = 0; i < n; i++) {
      let best = 0; let bd = Infinity;
      for (let c = 0; c < k; c++) {
        const d = (px[i * 3] - cent[c][0]) ** 2 + (px[i * 3 + 1] - cent[c][1]) ** 2 + (px[i * 3 + 2] - cent[c][2]) ** 2;
        if (d < bd) { bd = d; best = c; }
      }
      assign[i] = best;
      const s = sum[best]; s[0] += px[i * 3]; s[1] += px[i * 3 + 1]; s[2] += px[i * 3 + 2]; s[3]++;
    }
    sum.forEach((s, c) => { if (s[3]) cent[c] = [s[0] / s[3], s[1] / s[3], s[2] / s[3]]; });
  }
  const share = cent.map((_, c) => { let m = 0; for (let i = 0; i < n; i++) if (assign[i] === c) m++; return m / n; });
  return { cent, share };
}

function guessLabel(blob) {
  const { a, b, L, w, h, area } = blob;
  const chroma = Math.hypot(a, b);
  const hue = (Math.atan2(b, a) * 180) / Math.PI;
  const elong = Math.max(w, h) / Math.max(1, Math.min(w, h));
  const fill = area / (w * h);
  if (L < 30 && chroma < 14) return 'possible_tar_or_dark_object';
  if (chroma > 22 && hue > -130 && hue < -60 && area > 160 && fill > 0.5) return 'possible_drum';
  if ((hue > 140 || hue < -100) && chroma > 10 && (elong > 2.2 || fill < 0.35)) return 'possible_net_fragment';
  if (L > 80 && chroma < 14) return 'possible_bottles';
  if (chroma > 18) return 'possible_litter';
  return 'possible_object';
}

/** Propose regions on an image element or URL. Resolves [{ bbox:[x0,y0,x1,y1] normalised, score, label }]. */
export async function proposeRegions(source, { max = 8 } = {}) {
  const img = typeof source === 'string' ? await loadImage(source) : source;
  const h = Math.max(8, Math.round((img.naturalHeight || img.height) * (W / (img.naturalWidth || img.width))));
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = h;
  const cx = cv.getContext('2d', { willReadFrequently: true });
  cx.drawImage(img, 0, 0, W, h);
  const { data } = cx.getImageData(0, 0, W, h);
  const n = W * h;
  const lab = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { const [L, A, B] = toLab(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]); lab[i * 3] = L; lab[i * 3 + 1] = A; lab[i * 3 + 2] = B; }
  const { cent, share } = kmeans(lab, 5);
  const bg = cent.filter((_, c) => share[c] > 0.1);
  const score = new Float32Array(n);
  let mean = 0;
  for (let i = 0; i < n; i++) {
    let d = Infinity;
    for (const c of bg) d = Math.min(d, Math.hypot(lab[i * 3] - c[0], lab[i * 3 + 1] - c[1], lab[i * 3 + 2] - c[2]));
    const chroma = Math.hypot(lab[i * 3 + 1], lab[i * 3 + 2]);
    score[i] = d + Math.max(0, chroma - 25) * 0.6;
    mean += score[i];
  }
  mean /= n;
  let sd = 0;
  for (let i = 0; i < n; i++) sd += (score[i] - mean) ** 2;
  sd = Math.sqrt(sd / n);
  const thr = Math.max(20, mean + 2.2 * sd);
  // Mask, then a 3x3 dilation to join speckles.
  const mask = new Uint8Array(n);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < W - 1; x++) {
    let on = 0;
    for (let dy = -1; dy <= 1 && !on; dy++) for (let dx = -1; dx <= 1; dx++) if (score[(y + dy) * W + x + dx] > thr) { on = 1; break; }
    mask[y * W + x] = on;
  }
  // Connected components (4-neighbour flood fill).
  const seen = new Uint8Array(n);
  const blobs = [];
  for (let i = 0; i < n; i++) {
    if (!mask[i] || seen[i]) continue;
    const stack = [i]; seen[i] = 1;
    let x0 = W; let y0 = h; let x1 = 0; let y1 = 0; let area = 0; let s = 0; let La = 0; let Aa = 0; let Ba = 0;
    while (stack.length) {
      const p = stack.pop();
      const x = p % W; const y = (p / W) | 0;
      area++; s += score[p]; La += lab[p * 3]; Aa += lab[p * 3 + 1]; Ba += lab[p * 3 + 2];
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (const q of [p - 1, p + 1, p - W, p + W]) if (q >= 0 && q < n && mask[q] && !seen[q]) { seen[q] = 1; stack.push(q); }
    }
    const frac = area / n;
    if (frac < 0.0006 || frac > 0.06) continue;
    // Frame edges are usually horizon, surf or vegetation cut by the frame, not objects.
    if (x0 <= 1 || y0 <= 1 || x1 >= W - 2 || y1 >= h - 2) continue;
    if ((y1 - y0 + 1) / h > 0.45 || (x1 - x0 + 1) / W > 0.4) continue;
    blobs.push({ x0, y0, x1, y1, area, w: x1 - x0 + 1, h: y1 - y0 + 1, mean: s / area, L: La / area, a: Aa / area, b: Ba / area });
  }
  const top = blobs.map((b) => ({ ...b, strength: Math.max(0, Math.min(1, (b.mean - thr) / (2.5 * sd + 1) + 0.35 + Math.min(0.2, b.area / (n * 0.02)))), label: guessLabel(b) }))
    .filter((b) => b.strength >= (b.label === 'possible_object' ? 0.4 : 0.25))
    .sort((p, q) => q.strength - p.strength).slice(0, max);
  const pad = 2;
  return top.map((b) => ({
    bbox: [Math.max(0, (b.x0 - pad) / W), Math.max(0, (b.y0 - pad) / h), Math.min(1, (b.x1 + pad + 1) / W), Math.min(1, (b.y1 + pad + 1) / h)].map((v) => Math.round(v * 1000) / 1000),
    score: Math.round(b.strength * 100) / 100,
    label: b.label,
  }));
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const im = new Image();
    im.onload = () => resolve(im);
    im.onerror = () => reject(new Error('Image could not be read'));
    im.src = src;
  });
}

const area = (b) => Math.max(0, b[2] - b[0]) * Math.max(0, b[3] - b[1]);
const inter = (a, b) => area([Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])]);
/** Share of box a that lies inside box b. */
export const insideShare = (a, b) => (area(a) ? inter(a, b) / area(a) : 0);
const LITTERISH = /litter|debris|bag|bottle|net|tar|drum|tyre|sheen|packaging|cluster|object|container|cup|float|lid|sheet/i;

/**
 * Fuse the two Smart Vision layers with what is already marked on the photo.
 * - A person or vehicle box that sits inside a marked litter pile is a misread of the pile (unless very sure).
 * - A scene-layer box is dropped when the network already explains it (a car, bench, umbrella, person...)
 *   or when it falls inside a region that is already marked.
 * - A person, vehicle or animal box larger than 10% of the frame is dropped (implausible from the air).
 * - A person box on debris the scene layer also sees is dropped (score under 0.8): the debris wins.
 * - A scene-layer box needs a score of at least liteMin, and on an oblique shot must sit below farLimit.
 * Boxes are normalised [x0, y0, x1, y1]. Existing regions: [{ bbox, label }].
 */
export function fuseDetections({ net = [], lite = [], context = [], existing = [], farLimit = 0, liteMin = 0.4 }) {
  const piles = existing.filter((r) => LITTERISH.test(r.label ?? ''));
  const netKept = net.filter((d) => {
    const living = /person|vehicle|animal|bird/.test(d.label);
    // From survey height a person or animal is small; a huge "animal" is a bag or a shadow.
    if (living && area(d.bbox) > 0.1) return false;
    if (living && d.score < 0.75 && piles.some((p) => insideShare(d.bbox, p.bbox) > 0.5)) return false;
    return !existing.some((r) => insideShare(d.bbox, r.bbox) > 0.8 && !living);
  });
  // From the air a heap of litter often reads as a "person". When the colour layer sees debris in the same
  // place, the debris wins, unless the network is very sure.
  const onDebris = (d) => d.label === 'person' && d.score < 0.8 && lite.some((l) => l.score >= liteMin && LITTERISH.test(l.label) && (insideShare(l.bbox, d.bbox) > 0.3 || insideShare(d.bbox, l.bbox) > 0.3));
  const netFinal = netKept.filter((d) => !onDebris(d));
  const explainers = [...netFinal.map((d) => d.bbox), ...context.filter((c) => c.score >= 0.25 && !(c.cocoClass === 'person' && c.score < 0.8)).map((c) => c.bbox)];
  // On an oblique shot the far field (upper part of the frame) is too small and busy for the colour layer.
  const liteKept = lite.filter((d) => d.score >= liteMin && (d.bbox[1] + d.bbox[3]) / 2 >= farLimit &&
    !explainers.some((b) => insideShare(d.bbox, b) > 0.5 || insideShare(b, d.bbox) > 0.6) &&
    !existing.some((r) => insideShare(d.bbox, r.bbox) > 0.5));
  return { net: netFinal, lite: liteKept };
}
