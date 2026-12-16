// Aerial feed tiles for the operations wall.
//
// Each tile loops an AI-generated drone-style clip, with its matching still as
// poster and fallback. When an observation's evidence asset is one of these
// stills and has annotation boxes, the tile cross-fades every so often to that
// exact still and draws the boxes on it. Boxes are never drawn over moving
// video, because they were made on the still and would not line up.

import { byId, detectionsOf, detectionBox, caseOfObservation } from '../domain/store.js';
import { esc } from '../ui/dom.js';

const STILLS = 'assets/media/stills/';
const VIDEOS = 'assets/media/video/';

export const DEFAULT_FEEDS = [
  { id: 'UAV-01', place: 'Public beach north', zoneId: 'zn_mirfa_public_beach', family: 'beach-tideline', still: 'beach-tideline-a.jpg', video: 'litter-shore-live.mp4' },
  { id: 'UAV-02', place: 'Mirfa Corniche west', zoneId: 'zn_mirfa_corniche_west', family: 'corniche', still: 'corniche-a.jpg', video: 'litter-pile-live.mp4' },
  { id: 'UAV-03', place: 'East tidal flats', zoneId: 'zn_mirfa_east_flats', family: 'mangrove-edge', still: 'mangrove-edge-a.jpg', video: 'mangrove-pushin-long.mp4' },
  { id: 'UAV-04', place: 'Marine Watch, nearshore', zoneId: 'zn_mirfa_nearshore', family: 'sheen', still: 'sheen-nadir.jpg', video: 'sheen-drift-long.mp4' },
];

const EVIDENCE_EVERY_MS = 16000;
const EVIDENCE_HOLD_MS = 7000;

const fileOf = (path) => String(path ?? '').split(/[\\/]/).pop();
const familyOf = (file) => fileOf(file).replace(/\.[a-z0-9]+$/i, '').replace(/-[a-z]$/i, '');
const human = (label) => String(label ?? '').replace(/_/g, ' ');

/** Photo-like asset of an observation (the new `src` shape), or null for older synthetic scenes. */
function photoAssetOf(s, obs) {
  const asset = obs?.evidenceAssetId ? byId(s.assets, obs.evidenceAssetId) : null;
  if (!asset || typeof asset.src !== 'string' || !asset.src) return null;
  return asset;
}

/** Finds the observation whose evidence still belongs to this feed (by the asset's `feed` id, else by still family). */
function evidenceFor(s, feed) {
  const candidates = s.observations
    .map((o) => ({ o, a: photoAssetOf(s, o) }))
    .filter(({ o, a }) => a && o.status !== 'REJECTED' && (a.feed ? a.feed === feed.id : familyOf(a.src) === feed.family));
  // Newest observation first, preferring one in the feed's own zone.
  candidates.sort((x, y) => (y.o.zoneId === feed.zoneId) - (x.o.zoneId === feed.zoneId) || Date.parse(y.o.eventTime) - Date.parse(x.o.eventTime));
  for (const { o, a } of candidates) {
    const boxes = detectionsOf(s, o.id)
      .filter((d) => d.reviewStatus !== 'rejected')
      .map((d) => ({ d, b: detectionBox(s, d) }))
      .filter(({ b }) => Array.isArray(b) && b.length === 4 && b.every(Number.isFinite));
    if (boxes.length) return { obs: o, asset: a, boxes };
  }
  return null;
}

function detClass(d) {
  const l = String(d.label ?? '');
  if (/sheen|oil|tar/i.test(l)) return 'sheen';
  if (/net|rope|hazard/i.test(l)) return 'net';
  if (/seaweed|organic|wrack/i.test(l)) return 'organic';
  if (d.kind === 'human_annotation') return 'human';
  return '';
}

const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

import { startTracks, TRACKED, LIVE } from '../ui/tracks.js';

export function createFeeds(host) {
  host.innerHTML = DEFAULT_FEEDS.map(
    (f) => `
    <figure class="feed" data-feed="${f.id}">
      <div class="feed-media">
        <img class="feed-still" alt="" src="${STILLS}${f.still}">
        <video class="feed-video" muted loop playsinline preload="auto" poster="${STILLS}${f.still}" aria-hidden="true"></video>
        <div class="feed-boxes" aria-hidden="true"></div>
        <div class="tracks" aria-hidden="true"></div>
      </div>
      <i class="cb tl"></i><i class="cb tr"></i><i class="cb bl"></i><i class="cb bR"></i>
      <figcaption class="feed-cap"><span class="feed-id">${f.id}</span><span class="feed-place">${esc(f.place)}</span></figcaption>
      <div class="feed-note" aria-live="off"></div>
    </figure>`,
  ).join('');

  const tiles = DEFAULT_FEEDS.map((feed) => {
    const root = host.querySelector(`[data-feed="${feed.id}"]`);
    const tile = {
      feed,
      root,
      media: root.querySelector('.feed-media'),
      img: root.querySelector('.feed-still'),
      video: root.querySelector('.feed-video'),
      boxes: root.querySelector('.feed-boxes'),
      note: root.querySelector('.feed-note'),
      stillSrc: STILLS + feed.still,
      videoSrc: null,
      videoOk: false,
      evidence: null,
      showing: false,
    };
    tile.img.addEventListener('load', () => layoutBoxes(tile));
    tile.video.addEventListener('error', () => videoFailed(tile));
    tile.video.addEventListener('loadeddata', () => {
      tile.videoOk = true;
      root.classList.add('has-video');
    });
    return tile;
  });

  function videoFailed(tile) {
    tile.videoOk = false;
    tile.root.classList.remove('has-video');
    tile.video.removeAttribute('src');
    tile.video.load();
  }

  function setVideo(tile, src) {
    if (tile.videoSrc === src) return;
    tile.videoSrc = src;
    tile.videoOk = false;
    tile.root.classList.remove('has-video');
    if (reduceMotion()) return; // stills only when the viewer asked for less motion
    tile.video.src = src;
    tile.video.play().catch(() => { /* autoplay refused or file missing: the still stays */ });
  }

  /** Positions the box layer over the visible part of an object-fit: cover image. */
  function layoutBoxes(tile) {
    const W = tile.media.clientWidth;
    const H = tile.media.clientHeight;
    const nw = tile.img.naturalWidth || 16;
    const nh = tile.img.naturalHeight || 9;
    const k = Math.max(W / nw, H / nh);
    const dw = nw * k;
    const dh = nh * k;
    Object.assign(tile.boxes.style, { width: `${dw}px`, height: `${dh}px`, left: `${(W - dw) / 2}px`, top: `${(H - dh) / 2}px` });
  }

  function drawBoxes(tile) {
    const ev = tile.evidence;
    if (!ev) {
      tile.boxes.innerHTML = '';
      tile.note.textContent = '';
      return;
    }
    tile.boxes.innerHTML = ev.boxes
      .map(({ d, b }) => {
        const [x0, y0, x1, y1] = b;
        const cls = `${detClass(d)} ${d.reviewStatus === 'unreviewed' ? 'is-pending' : ''}`;
        return `<div class="det ${cls}" style="left:${x0 * 100}%;top:${y0 * 100}%;width:${(x1 - x0) * 100}%;height:${(y1 - y0) * 100}%">
          <span class="bx"></span><i class="k tl"></i><i class="k tr"></i><i class="k bl"></i><i class="k br"></i>
          <span class="lab">${esc(human(d.label))}</span></div>`;
      })
      .join('');
    const reviewed = ev.boxes.filter(({ d }) => d.reviewStatus !== 'unreviewed').length;
    const n = ev.boxes.length;
    tile.note.textContent = `Evidence still · ${ev.obs.id} · ${reviewed}/${n} reviewed`;
    layoutBoxes(tile);
  }

  function applyMode(tile) {
    const evidenceVisible = Boolean(tile.evidence) && (tile.showing || !tile.videoOk || reduceMotion());
    tile.root.classList.toggle('show-evidence', evidenceVisible);
  }

  /** Re-reads evidence from state without touching playing video unless its source changes. */
  function update(s) {
    for (const tile of tiles) {
      const ev = evidenceFor(s, tile.feed);
      tile.evidence = ev;
      const still = ev ? ev.asset.src : STILLS + tile.feed.still;
      if (tile.stillSrc !== still) {
        tile.stillSrc = still;
        tile.img.src = still;
        tile.video.poster = still;
      }
      // A feed with recorded Smart Vision tracks keeps its own clip; others show the evidence clip.
      const own = LIVE.has(tile.feed.video.replace('.mp4', ''));
      const vid = ev?.asset.video && !own ? ev.asset.video : VIDEOS + tile.feed.video;
      setVideo(tile, vid);
      tile.root.classList.toggle('has-evidence', Boolean(ev));
      const kase = ev ? caseOfObservation(s, ev.obs.id) : null;
      tile.root.dataset.caseRef = kase?.ref ?? '';
      drawBoxes(tile);
      applyMode(tile);
      // Boxes that follow the video (see src/ui/tracks.js); hidden while the evidence still shows.
      const layer = tile.root.querySelector('.tracks');
      const clip = vid.split('/').pop().replace('.mp4', '');
      const boxes = ev && TRACKED[clip] ? ev.boxes.map(({ d, b }, i) => ({ track: `T${i + 1}`, label: human(String(d.label).replace(/^possible_/, '')), state: d.reviewStatus === 'unreviewed' ? 'pending' : 'ok', box: b })) : [];
      const json = JSON.stringify(boxes);
      if (layer.dataset.boxes !== json) { layer.dataset.boxes = json; layer._boxes = null; }
      if (boxes.length) layer.dataset.clip = clip; else delete layer.dataset.clip;
      // Clips with recorded Smart Vision tracks play them back while the video runs.
      if (LIVE.has(clip)) layer.dataset.live = clip; else delete layer.dataset.live;
    }
    startTracks();
  }

  // Cross-fade to the evidence still now and then, staggered across tiles.
  let tick = 0;
  setInterval(() => {
    tick++;
    tiles.forEach((tile, i) => {
      if (!tile.evidence) return;
      const phase = (tick + i * 3) % Math.round(EVIDENCE_EVERY_MS / 1000);
      tile.showing = phase < Math.round(EVIDENCE_HOLD_MS / 1000);
      applyMode(tile);
    });
  }, 1000);

  const ro = new ResizeObserver(() => tiles.forEach(layoutBoxes));
  ro.observe(host);

  return { update };
}
