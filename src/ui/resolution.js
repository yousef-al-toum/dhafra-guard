// Resolution demonstration: one top-down beach frame, averaged down to the ground sampling distance
// of common sensors. It shows what each sensor could physically resolve. It is NOT satellite data,
// and resolution is not detection accuracy.
import { html } from './dom.js';

const SRC = 'assets/media/stills/beach-tideline-a.jpg';
// The frame is about 6 m across: drink bottles in it (about 25 cm long) span about 80 px of 1920.
const FRAME_W_M = 6.0;

// Published sensor figures (sources in docs/RESOLUTION_FACTS.md).
export const SENSORS = [
  { id: 'frame', label: 'Source frame', gsd: FRAME_W_M / 1920, kind: 'Illustrative drone frame', note: 'About 3 mm per pixel. The starting point for this demonstration.' },
  { id: 'drone', label: 'Drone, 5 cm', gsd: 0.05, kind: 'RGB, on demand', note: 'A mapping drone such as the Mavic 3E is about 2.7 cm at 100 m (DJI). 5 cm is a conservative figure.' },
  { id: 'vhr', label: 'Premium satellite, 30 cm', gsd: 0.30, kind: 'Commercial optical, tasked', note: 'Selected commercial products. Paid per image, needs clear sky and tasking.' },
  { id: 's2', label: 'Sentinel-2, 10 m', gsd: 10, kind: 'Free, every 2 to 5 days', note: '10 m for visible and near-infrared bands, 20 m and 60 m for others (ESA). What our pipeline uses.' },
  { id: 'landsat', label: 'Landsat, 30 m', gsd: 30, kind: 'Free, every 8 days (8 and 9 together)', note: '30 m optical; thermal is 100 m native, resampled to 30 m in products (USGS).' },
  { id: 'viirs', label: 'VIIRS, 375 m', gsd: 375, kind: 'Free, daily', note: '375 m imagery bands, 750 m moderate bands (NASA/NOAA). Successor to MODIS.' },
];

export function resolutionCard() {
  return html`<details class="card sat-more" id="resBox"><summary class="card-h"><h3>Why we send a drone: resolution, side by side</h3></summary><div class="card-b">
    <p class="small"><b>Resolution demonstration, not satellite data.</b> One illustrative top-down beach frame (AI-generated, about 6 m wide) is averaged down to each sensor's pixel size. It shows what each sensor could physically record. Resolution is not detection accuracy.</p>
    <div class="seg res-tabs">${SENSORS.map((x, i) => html`<button type="button" aria-pressed="${i === 1}" data-res="${x.id}">${x.label}</button>`)}</div>
    <div class="res-stage"><canvas id="resCanvas" width="960" height="543" aria-label="The frame at the chosen pixel size"></canvas><div class="res-scale" id="resScale"></div></div>
    <p class="small" id="resNote"></p>
    <div class="res-facts">
      <div><b>200×</b><span>finer linear sampling: 5 cm against Sentinel-2's 10 m</span></div>
      <div><b>40,000</b><span>drone samples inside the ground area of one Sentinel-2 pixel (200 × 200)</span></div>
      <div><b>0.34</b><span>of one Sentinel-2 pixel: this whole 6 × 3.4 m frame</span></div>
    </div>
    <p class="small muted">Sharpening, digital zoom or AI upscaling cannot bring back detail the sensor never recorded: they can only guess it. So the satellite says <i>where to look</i>, and a drone or a crew says <i>what is there</i>.</p>
  </div></details>`;
}

let img = null;
export function mountResolution() {
  const box = document.getElementById('resBox');
  if (!box || box.dataset.ready) return;
  box.dataset.ready = '1';
  const draw = (id) => {
    const sen = SENSORS.find((x) => x.id === id) ?? SENSORS[1];
    box.querySelectorAll('[data-res]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.res === sen.id)));
    const cv = document.getElementById('resCanvas'); const ctx = cv.getContext('2d');
    const go = () => {
      const W = img.naturalWidth, H = img.naturalHeight;
      const frameHm = FRAME_W_M * H / W;
      const pxW = FRAME_W_M / sen.gsd;
      ctx.imageSmoothingEnabled = false;
      ctx.clearRect(0, 0, cv.width, cv.height);
      if (pxW >= 1) {
        // Average into pxW x pxH cells with the browser's area filter, then blow back up without smoothing.
        const w = Math.max(1, Math.round(pxW)), h = Math.max(1, Math.round(pxW * H / W));
        const t = document.createElement('canvas'); t.width = w; t.height = h;
        const tc = t.getContext('2d'); tc.imageSmoothingEnabled = true; tc.imageSmoothingQuality = 'high';
        // Step down in halves so the result is a true average, not a sample.
        let src = img, sw = W, sh = H;
        while (sw / 2 > w) { const s = document.createElement('canvas'); s.width = Math.round(sw / 2); s.height = Math.round(sh / 2); const c = s.getContext('2d'); c.imageSmoothingQuality = 'high'; c.drawImage(src, 0, 0, s.width, s.height); src = s; sw = s.width; sh = s.height; }
        tc.drawImage(src, 0, 0, w, h);
        ctx.drawImage(t, 0, 0, cv.width, cv.height);
      } else {
        // The frame is smaller than one pixel: draw that pixel to scale, filled with the frame's mean colour.
        const t = document.createElement('canvas'); t.width = 1; t.height = 1;
        const tc = t.getContext('2d'); tc.imageSmoothingQuality = 'high'; tc.drawImage(img, 0, 0, 1, 1);
        const [r, g, b] = tc.getImageData(0, 0, 1, 1).data;
        ctx.fillStyle = '#0d1b2a'; ctx.fillRect(0, 0, cv.width, cv.height);
        const side = Math.min(cv.width, cv.height) - 30;
        const x0 = (cv.width - side) / 2, y0 = 15;
        ctx.fillStyle = `rgb(${r},${g},${b})`; ctx.fillRect(x0, y0, side, side);
        const fw = side * FRAME_W_M / sen.gsd, fh = side * frameHm / sen.gsd;
        ctx.globalAlpha = 0.9; ctx.drawImage(img, x0 + 4, y0 + 4, Math.max(fw, 2), Math.max(fh, 1)); ctx.globalAlpha = 1;
        ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.strokeRect(x0, y0, side, side);
        ctx.fillStyle = '#fff'; ctx.font = '600 15px Poppins, sans-serif';
        ctx.fillText(`One ${sen.label.split(',')[0]} pixel: ${sen.gsd} × ${sen.gsd} m, one colour`, x0 + 10, y0 + side - 14);
        if (fw > 40) ctx.fillText('the whole frame, to scale', x0 + 8, y0 + fh + 24);
      }
      const px = pxW >= 1 ? `${Math.round(pxW)} × ${Math.round(pxW * H / W)} pixels for this frame` : `this frame is ${((FRAME_W_M * frameHm) / (sen.gsd * sen.gsd)).toPrecision(2)} of one pixel`;
      document.getElementById('resScale').textContent = `${sen.label} · ${px}`;
      document.getElementById('resNote').textContent = `${sen.kind}. ${sen.note}`;
    };
    if (img?.complete && img.naturalWidth) go();
    else { img = new Image(); img.onload = go; img.src = SRC; }
  };
  box.addEventListener('click', (e) => { const b = e.target.closest('[data-res]'); if (b) draw(b.dataset.res); });
  box.addEventListener('toggle', () => { if (box.open) draw(box.querySelector('[data-res][aria-pressed="true"]')?.dataset.res ?? 'drone'); }, { once: true });
}
