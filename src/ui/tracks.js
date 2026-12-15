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

let running = false;
/** Keeps every `.tracks[data-clip]` overlay in step with its sibling video. */
export function startTracks() {
  if (running) return;
  running = true;
  const frame = () => {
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
