// A small slippy map written for this project (no third-party map library).
// Online it draws OpenStreetMap standard tiles with attribution. If tiles
// cannot load (offline, blocked), it shows a plain grid and says so: marker
// positions stay correct because they use the same Web Mercator projection.

import { esc } from './dom.js';

const TILE = 256;
const MIN_Z = 9;
const MAX_Z = 17;
const TILE_URL = (z, x, y) => `https://tile.openstreetmap.org/${z}/${x}/${y}.png`;

function project([lon, lat], z) {
  const scale = TILE * 2 ** z;
  const s = Math.sin((lat * Math.PI) / 180);
  return {
    x: ((lon + 180) / 360) * scale,
    y: (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * scale,
  };
}

function unproject({ x, y }, z) {
  const scale = TILE * 2 ** z;
  const lon = (x / scale) * 360 - 180;
  const n = Math.PI - (2 * Math.PI * y) / scale;
  const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
  return [lon, lat];
}

const metresPerPixel = (lat, z) => (156543.03392 * Math.cos((lat * Math.PI) / 180)) / 2 ** z;

export function createMap(container, { center, zoom = 14, markers = [], onSelect = () => {}, selectedId = null }) {
  let view = { center, zoom };
  let items = markers;
  let selected = selectedId;
  let tileErrors = 0;
  let tileLoads = 0;

  container.classList.add('dgmap');
  container.innerHTML = `
    <div class="dgmap-tiles" aria-hidden="true"></div>
    <div class="dgmap-markers"></div>
    <div class="dgmap-controls">
      <button type="button" class="dgmap-btn" data-zoom="1" aria-label="Zoom in">+</button>
      <button type="button" class="dgmap-btn" data-zoom="-1" aria-label="Zoom out">−</button>
    </div>
    <div class="dgmap-status" role="status"></div>
    <div class="dgmap-attrib">Map data © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a> · Locations are scenario-approximate</div>`;
  const tilesEl = container.querySelector('.dgmap-tiles');
  const markersEl = container.querySelector('.dgmap-markers');
  const statusEl = container.querySelector('.dgmap-status');

  function updateStatus() {
    const offline = tileErrors > 0 && tileLoads === 0;
    container.classList.toggle('is-offline', offline);
    statusEl.textContent = offline ? 'Basemap unavailable (offline). Positions are shown on a plain grid.' : '';
  }

  function render() {
    const w = container.clientWidth || 600;
    const h = container.clientHeight || 400;
    const z = view.zoom;
    const c = project(view.center, z);
    const x0 = c.x - w / 2;
    const y0 = c.y - h / 2;
    const n = 2 ** z;
    let tiles = '';
    for (let tx = Math.floor(x0 / TILE); tx <= Math.floor((x0 + w) / TILE); tx++) {
      for (let ty = Math.floor(y0 / TILE); ty <= Math.floor((y0 + h) / TILE); ty++) {
        if (ty < 0 || ty >= n) continue;
        const wx = ((tx % n) + n) % n;
        tiles += `<img alt="" draggable="false" src="${TILE_URL(z, wx, ty)}" style="left:${Math.round(tx * TILE - x0)}px;top:${Math.round(ty * TILE - y0)}px">`;
      }
    }
    tilesEl.innerHTML = tiles;
    for (const img of tilesEl.querySelectorAll('img')) {
      img.addEventListener('load', () => { tileLoads++; updateStatus(); }, { once: true });
      img.addEventListener('error', () => { tileErrors++; img.remove(); updateStatus(); }, { once: true });
    }
    const mpp = metresPerPixel(view.center[1], z);
    markersEl.innerHTML = items
      .map((m) => {
        const p = project(m.coord, z);
        const left = Math.round(p.x - x0);
        const top = Math.round(p.y - y0);
        if (left < -40 || top < -40 || left > w + 40 || top > h + 40) return '';
        const r = Math.max(6, Math.round((m.uncertaintyM ?? 0) / mpp));
        return `<div class="dgmap-unc" style="left:${left}px;top:${top}px;width:${r * 2}px;height:${r * 2}px"></div>
          <button type="button" class="dgmap-pin pin-${esc(m.kind)} ${m.band ? `band-${esc(m.band)}` : ''} ${m.id === selected ? 'is-selected' : ''}"
            style="left:${left}px;top:${top}px" data-id="${esc(m.id)}" aria-label="${esc(m.label)}" title="${esc(m.label)}">
            <span>${esc(m.glyph ?? '')}</span></button>`;
      })
      .join('');
  }

  container.addEventListener('click', (e) => {
    const z = e.target.closest('[data-zoom]');
    if (z) {
      view.zoom = Math.max(MIN_Z, Math.min(MAX_Z, view.zoom + Number(z.dataset.zoom)));
      render();
      return;
    }
    const pin = e.target.closest('.dgmap-pin');
    if (pin) onSelect(pin.dataset.id);
  });

  let drag = null;
  container.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button,a')) return;
    drag = { x: e.clientX, y: e.clientY, c: project(view.center, view.zoom) };
    container.setPointerCapture(e.pointerId);
  });
  container.addEventListener('pointermove', (e) => {
    if (!drag) return;
    view.center = unproject({ x: drag.c.x - (e.clientX - drag.x), y: drag.c.y - (e.clientY - drag.y) }, view.zoom);
    render();
  });
  const end = () => { drag = null; };
  container.addEventListener('pointerup', end);
  container.addEventListener('pointercancel', end);
  container.addEventListener('wheel', (e) => {
    e.preventDefault();
    const nz = Math.max(MIN_Z, Math.min(MAX_Z, view.zoom + (e.deltaY < 0 ? 1 : -1)));
    if (nz !== view.zoom) { view.zoom = nz; render(); }
  }, { passive: false });

  const ro = new ResizeObserver(() => render());
  ro.observe(container);
  render();

  return {
    setMarkers(next, sel = selected) { items = next; selected = sel; render(); },
    setView(c, z = view.zoom) { view = { center: c, zoom: z }; render(); },
    destroy() { ro.disconnect(); container.innerHTML = ''; },
  };
}
