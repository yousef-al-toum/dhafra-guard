// Boxes that follow the drone video. Each long clip was built (build script kept outside the repo,
// method recorded in docs/DATA_PROVENANCE.md) from a short seed clip plus eased zoom-and-pan moves over
// stills; the second segment flies over the capture's own evidence still. The crop window of that
// move is known exactly for every frame, so reviewed regions are projected onto the video with no
// guessing. Outside that window the boxes hide rather than drift.
import { esc } from './dom.js';

const FPS = 30;
const MOVES = { push: [1.10, 1.38, 0.06, -0.03], pullrise: [1.42, 1.08, -0.04, 0.08], orbitpan: [1.22, 1.28, -0.12, 0.02], descend: [1.08, 1.34, 0.02, 0.06] };
// Segment over the evidence still: starts after the 7.47 s seed minus the 1 s cross-fade.
export const TRACKED = {
  'beach-survey-long': { t0: 6.47, dur: 7, move: 'push' },
  'corniche-orbit-long': { t0: 6.47, dur: 7, move: 'orbitpan' },
  'mangrove-pushin-long': { t0: 6.47, dur: 7, move: 'descend' },
};

/** Crop window of the still at clip time t, in normalised still coordinates, plus a fade 0..1. */
export function cropAt(seg, t) {
  const local = t - seg.t0;
  if (local < 0 || local > seg.dur) return null;
  const d = seg.dur * FPS;
  const on = Math.min(local * FPS, d);
  const e = (1 - Math.cos(Math.PI * Math.min(on / d, 1))) / 2;
  const [z0, z1, dx, dy] = MOVES[seg.move];
  const z = z0 + (z1 - z0) * e;
  const w = 1 / z;
  const x0 = 0.5 - w / 2 + (dx / 2) * (e - 0.5);
  const y0 = 0.5 - w / 2 + (dy / 2) * (e - 0.5);
  const fade = Math.min(1, local / 0.8, (seg.dur - local) / 0.8);
  return { x0, y0, w, h: w, fade: Math.max(0, fade) };
}

/** Project a still box [x0,y0,x1,y1] through the crop into video-normalised coordinates. */
export function project(box, crop) {
  return [(box[0] - crop.x0) / crop.w, (box[1] - crop.y0) / crop.h, (box[2] - crop.x0) / crop.w, (box[3] - crop.y0) / crop.h];
}

// Live-detection replays: Smart Vision run on sampled frames of a clip, linked into tracks.
// data/tracks/<clip>.json = { fps, frames: [{ t, boxes: [{ id, label, score, box:[x0,y0,x1,y1] }], regions?: [{ label, area, poly:[[x,y]...] }] }] }.
// Boxes are interpolated between samples, so they glide with the footage. Regions (a film
// on the water has no box shape) cross-fade between samples as shaded outlines.
export const LIVE = new Set(['litter-shore-live', 'litter-pile-live', 'litter-rocks-live', 'sheen-film-live', 'oryx-herd-live', 'dugong-pair-live', 'mangrove-nets-live']);
const ANIMAL = /animal|oryx|gazelle|dugong|turtle|bird|cow|sheep|horse|dog|elephant|bear|zebra|giraffe/i;

/** The two region samples around t and the blend between them. */
function regionsAt(data, t) {
  const fr = data?.frames;
  if (!fr?.length || !fr.some((f) => f.regions?.length)) return null;
  let i = fr.findIndex((f) => f.t > t);
  if (i <= 0) { const f = i === 0 ? fr[0] : fr[fr.length - 1]; return { a: f.regions ?? [], b: [], k: 0 }; }
  const a = fr[i - 1], b = fr[i];
  return { a: a.regions ?? [], b: b.regions ?? [], k: (t - a.t) / (b.t - a.t || 1) };
}
const liveData = new Map();
function loadLive(clip) {
  if (!liveData.has(clip)) {
    liveData.set(clip, null);
    fetch(`data/tracks/${clip}.json`).then((r) => (r.ok ? r.json() : null)).then((j) => liveData.set(clip, j)).catch(() => {});
  }
  return liveData.get(clip);
}
/** Boxes at time t: each track interpolated between the samples around t. */
export function liveAt(data, t) {
  const fr = data?.frames;
  if (!fr?.length) return [];
  const dur = fr[fr.length - 1].t;
  t = Math.min(Math.max(t, 0), dur);
  let i = fr.findIndex((f) => f.t > t);
  if (i < 0) return fr[fr.length - 1].boxes;
  if (i === 0) return fr[0].boxes;
  const a = fr[i - 1], b = fr[i], k = (t - a.t) / (b.t - a.t || 1);
  return a.boxes.flatMap((x) => {
    const y = b.boxes.find((q) => q.id === x.id);
    if (!y) return k < 0.5 ? [x] : [];
    return [{ ...x, score: x.score == null || y.score == null ? null : x.score + (y.score - x.score) * k, box: x.box.map((v, j) => v + (y.box[j] - v) * k) }];
  }).concat(b.boxes.filter((y) => k >= 0.5 && !a.boxes.some((x) => x.id === y.id)));
}

function drawLive(layer, video) {
  const data = loadLive(layer.dataset.live);
  const boxes = liveAt(data, video.currentTime);
  const ew = video.clientWidth, eh = video.clientHeight, vw = video.videoWidth || 1920, vh = video.videoHeight || 1080;
  const k = Math.max(ew / vw, eh / vh), ox = (ew - vw * k) / 2, oy = (eh - vh * k) / 2;
  const els = layer.getElementsByClassName('trk');
  while (els.length < boxes.length) { const d = document.createElement('div'); d.className = 'trk live'; d.innerHTML = '<span></span>'; layer.appendChild(d); }
  const reg = regionsAt(data, video.currentTime);
  if (reg) {
    let svg = layer.querySelector('svg.trk-mask');
    if (!svg) { svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('class', 'trk-mask'); svg.setAttribute('aria-hidden', 'true'); layer.prepend(svg); }
    svg.setAttribute('viewBox', `0 0 ${ew} ${eh}`);
    const pts = (r) => r.poly.map(([x, y]) => `${(ox + x * vw * k).toFixed(1)},${(oy + y * vh * k).toFixed(1)}`).join(' ');
    svg.innerHTML = [...reg.a.map((r) => [r, 1 - reg.k]), ...reg.b.map((r) => [r, reg.k])]
      .filter(([, o]) => o > 0.02).map(([r, o]) => `<polygon class="${r.label === 'possible_fishing_net' ? 'net' : 'sheen'}" points="${pts(r)}" style="opacity:${o.toFixed(2)}"/>`).join('');
  }
  [...els].forEach((el, i) => {
    const b = boxes[i];
    if (!b) { el.style.opacity = '0'; return; }
    el.style.opacity = '1';
    el.style.left = `${ox + b.box[0] * vw * k}px`; el.style.top = `${oy + b.box[1] * vh * k}px`;
    el.style.width = `${(b.box[2] - b.box[0]) * vw * k}px`; el.style.height = `${(b.box[3] - b.box[1]) * vh * k}px`;
    el.firstChild.textContent = b.score == null ? b.label : `${b.label} ${Math.round(b.score * 100)}%`;
  });
  const stamp = layer.parentElement.parentElement?.querySelector('.trk-time');
  if (!stamp) return;
  if (!data) { stamp.textContent = ''; return; }
  if (reg) {
    const now = reg.k < 0.5 ? reg.a : reg.b;
    const area = now.reduce((t, r) => t + (r.area ?? 0), 0);
    const what = now[0]?.label === 'possible_fishing_net' ? 'possible net' : 'possible sheen';
    stamp.textContent = now.length ? `Smart Vision · ${what} · ${(area * 100).toFixed(1)}% of frame` : 'Smart Vision · scanning';
    return;
  }
  const herd = boxes.filter((b) => ANIMAL.test(b.label)).length;
  stamp.textContent = herd && herd === boxes.length ? `Smart Vision · herd · ${herd} counted` : `Smart Vision · ${boxes.length} object${boxes.length === 1 ? '' : 's'}`;
}

let running = false;
/** Keeps every `.tracks[data-clip]` overlay in step with its sibling video. */
export function startTracks() {
  if (running) return;
  running = true;
  const frame = () => {
    for (const layer of document.querySelectorAll('.tracks[data-live]')) {
      const video = layer.parentElement?.querySelector('video');
      if (video) drawLive(layer, video);
    }
    for (const layer of document.querySelectorAll('.tracks[data-clip]')) {
      const video = layer.parentElement?.querySelector('video');
      const seg = TRACKED[layer.dataset.clip];
      if (!video || !seg) continue;
      let boxes = layer._boxes;
      if (!boxes) {
        try { boxes = layer._boxes = JSON.parse(layer.dataset.boxes || '[]'); } catch { boxes = layer._boxes = []; }
        layer.innerHTML = boxes.map((b) => `<div class="trk ${/^[a-z_-]+$/i.test(b.state ?? '') ? b.state : ''}"><span>${esc(b.track)} · ${esc(b.label)}</span></div>`).join('');
      }
      const crop = cropAt(seg, video.currentTime);
      // Cover-fit mapping from the 16:9 frame to the element.
      const ew = video.clientWidth;
      const eh = video.clientHeight;
      const vw = video.videoWidth || 1280;
      const vh = video.videoHeight || 720;
      const k = Math.max(ew / vw, eh / vh);
      const ox = (ew - vw * k) / 2;
      const oy = (eh - vh * k) / 2;
      layer.querySelectorAll('.trk').forEach((el, i) => {
        if (!crop) { el.style.opacity = '0'; return; }
        const p = project(boxes[i].box, crop);
        const inside = p[2] > 0.02 && p[0] < 0.98 && p[3] > 0.02 && p[1] < 0.98;
        el.style.opacity = inside ? String(crop.fade) : '0';
        el.style.left = `${ox + p[0] * vw * k}px`;
        el.style.top = `${oy + p[1] * vh * k}px`;
        el.style.width = `${(p[2] - p[0]) * vw * k}px`;
        el.style.height = `${(p[3] - p[1]) * vh * k}px`;
      });
      const stamp = layer.parentElement.parentElement?.querySelector('.trk-time');
      if (stamp) stamp.textContent = crop ? `Tracking ${boxes.length} region${boxes.length === 1 ? '' : 's'} · t ${video.currentTime.toFixed(1)} s` : '';
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
