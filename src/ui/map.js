// A small slippy map written for this project (no third-party map library).
// Online it draws OpenStreetMap standard tiles with attribution. If tiles
// cannot load (offline, blocked), it shows a plain grid and says so: marker
// positions stay correct because they use the same Web Mercator projection.

import { esc } from './dom.js';

const TILE = 256;
const MIN_Z = 9;
const MAX_Z = 17;
const TILE_URL = (z, x, y) => `https://tile.openstreetmap.org/${z}/${x}/${y}.png`;
// Real satellite land-surface temperature from NASA GIBS (live tiles, about 1 km, max native zoom 7).
// Shown stretched at closer zooms: each coloured block is one satellite pixel, not drone detail.
export const LST_LAYERS = {
  viirs: { id: 'VIIRS_NOAA20_Land_Surface_Temp_Day', label: 'Daily, VIIRS NOAA-20 (750 m)', daysBack: 1 },
  modis8: { id: 'MODIS_Aqua_L3_Land_Surface_Temp_8Day_Day', label: '8-day, MODIS Aqua (1 km)', eightDay: true, legend: 'https://gibs.earthdata.nasa.gov/legends/MODIS_Land_Surface_Temp_H.png' },
};
/** Newest 8-day composite start (periods start on day 1, 9, 17... of the year; allow 4 days after its end). */
export function eightDayStart(nowMs = Date.now()) {
  const t = new Date(nowMs - 12 * 86400e3), y = t.getUTCFullYear();
  const doy = Math.floor((t - Date.UTC(y, 0, 1)) / 86400e3) + 1;
  return new Date(Date.UTC(y, 0, 1 + Math.floor((doy - 1) / 8) * 8)).toISOString().slice(0, 10);
}
export const lstDate = (k) => (LST_LAYERS[k]?.eightDay ? eightDayStart() : LST_LAYERS[k]?.date ?? new Date(Date.now() - (LST_LAYERS[k]?.daysBack ?? 1) * 86400e3).toISOString().slice(0, 10));
const LST_URL = (k, z, x, y) => `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/${LST_LAYERS[k].id}/default/${lstDate(k)}/GoogleMapsCompatible_Level7/${z}/${y}/${x}.png`;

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

/** White line icons drawn inside map pins (24 x 24). */
export const PIN_ICONS = {
  oil: '<path d="M12 3.5c-2.6 3.6-5 6.3-5 9.2a5 5 0 0 0 10 0c0-2.9-2.4-5.6-5-9.2z" fill="rgba(255,255,255,.25)"/><path d="M9.6 13.6c.3 1.2 1.2 2 2.4 2.2"/><path d="M3.5 20.5c1.3-.9 2.6-.9 3.9 0s2.6.9 3.9 0 2.6-.9 3.9 0 2.6.9 3.9 0"/>',
  litter: '<path d="M10 3h4"/><path d="M10.5 3v2.4c0 .7-.4 1.2-.9 1.6C8.6 7.7 8 8.8 8 10v9a2 2 0 0 0 2 2h4a2 2 0 0 0 2-2v-9c0-1.2-.6-2.3-1.6-3-.5-.4-.9-.9-.9-1.6V3"/><path d="M8 12.5h8"/>',
  net: '<path d="M4 5c5 2 11 2 16 0"/><path d="M4 5v13c5 2 11 2 16 0V5"/><path d="M8 5.8v13.6M12 6.2v13.9M16 5.8v13.6M4 9.5c5 2 11 2 16 0M4 14c5 2 11 2 16 0"/>',
  drum: '<ellipse cx="12" cy="5.5" rx="6" ry="2.2"/><path d="M6 5.5v13c0 1.2 2.7 2.2 6 2.2s6-1 6-2.2v-13"/><path d="M6 10.5c0 1.2 2.7 2.2 6 2.2s6-1 6-2.2M6 15c0 1.2 2.7 2.2 6 2.2s6-1 6-2.2"/>',
  mangrove: '<path d="M12 21v-8"/><path d="M12 13c-3.5 0-6-2.3-6-5.3C6 5.4 8.7 3.5 12 3.5s6 1.9 6 4.2c0 3-2.5 5.3-6 5.3z" fill="rgba(255,255,255,.2)"/><path d="M12 16l-3.5 5M12 16l3.5 5M12 17.5l-6 3.5M12 17.5l6 3.5"/>',
  truck: '<path d="M3 6.5h10v9H3z"/><path d="M13 9.5h4l3 3.2v2.8h-7"/><circle cx="7" cy="17.3" r="1.7"/><circle cx="16.5" cy="17.3" r="1.7"/>',
  case: '<path d="M8 4.5h8v3H8z"/><path d="M16 5.5h2a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-13a1 1 0 0 1 1-1h2"/><path d="M8.5 13l2.2 2.2 4.8-4.7"/>',
  dot: '<circle cx="12" cy="12" r="4" fill="#fff"/>',
};

export function createMap(container, { center, zoom = 14, markers = [], onSelect = () => {}, selectedId = null, overlays = null, lst = null }) {
  let view = { center, zoom };
  let extra = overlays ?? { lines: [], circles: [] };
  let items = markers;
  let selected = selectedId;
  let tileErrors = 0;
  let tileLoads = 0;

  container.classList.add('dgmap');
  container.innerHTML = `
    <div class="dgmap-tiles" aria-hidden="true"></div>
    <div class="dgmap-lst" aria-hidden="true"></div>
    <svg class="dgmap-svg" aria-hidden="true"></svg>
    <div class="dgmap-markers"></div>
    <div class="dgmap-controls">
      <button type="button" class="dgmap-btn" data-zoom="1" aria-label="Zoom in">+</button>
      <button type="button" class="dgmap-btn" data-zoom="-1" aria-label="Zoom out">−</button>
    </div>
    <div class="dgmap-status" role="status"></div>
    <div class="dgmap-attrib">Map data © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a> · Locations are scenario-approximate</div>`;
  const tilesEl = container.querySelector('.dgmap-tiles');
  const markersEl = container.querySelector('.dgmap-markers');
  const svgEl = container.querySelector('.dgmap-svg');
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
    const lstEl = container.querySelector('.dgmap-lst');
    if (lst && LST_LAYERS[lst]) {
      const lz = Math.min(z, 7), k = 2 ** (z - lz), T = TILE * k, nl = 2 ** lz;
      let out = '';
      for (let tx = Math.floor(x0 / T); tx <= Math.floor((x0 + w) / T); tx++) {
        for (let ty = Math.floor(y0 / T); ty <= Math.floor((y0 + h) / T); ty++) {
          if (ty < 0 || ty >= nl) continue;
          out += `<img alt="" draggable="false" src="${LST_URL(lst, lz, ((tx % nl) + nl) % nl, ty)}" style="left:${Math.round(tx * T - x0)}px;top:${Math.round(ty * T - y0)}px;width:${T}px;height:${T}px">`;
        }
      }
      lstEl.innerHTML = out;
    } else lstEl.innerHTML = '';
    for (const img of tilesEl.querySelectorAll('img')) {
      img.addEventListener('load', () => { tileLoads++; updateStatus(); }, { once: true });
      img.addEventListener('error', () => { tileErrors++; img.remove(); updateStatus(); }, { once: true });
    }
    const mpp = metresPerPixel(view.center[1], z);
    // Route lines and geofence circles.
    const pt = (c) => { const p = project(c, z); return `${(p.x - x0).toFixed(1)},${(p.y - y0).toFixed(1)}`; };
    svgEl.setAttribute('viewBox', `0 0 ${w} ${h}`);
    svgEl.innerHTML = (extra.polygons ?? []).map((pg) => `<polygon points="${pg.coords.map(pt).join(' ')}" class="${esc(pg.cls ?? 'area')}"><title>${esc(pg.title ?? '')}</title></polygon>`).join('')
      + (extra.circles ?? []).map((c) => { const p = project(c.coord, z); return `<circle cx="${(p.x - x0).toFixed(1)}" cy="${(p.y - y0).toFixed(1)}" r="${Math.max(4, c.radiusM / mpp).toFixed(1)}" class="${esc(c.cls ?? 'fence')}"/>`; }).join('')
      + (extra.lines ?? []).map((l) => `<polyline points="${l.coords.map(pt).join(' ')}" class="${esc(l.cls ?? 'route')}"/>`).join('');
    markersEl.innerHTML = items
      .map((m) => {
        const p = project(m.coord, z);
        const left = Math.round(p.x - x0);
        const top = Math.round(p.y - y0);
        if (left < -40 || top < -40 || left > w + 40 || top > h + 40) return '';
        const r = Math.max(6, Math.round((m.uncertaintyM ?? 0) / mpp));
        const ic = PIN_ICONS[m.icon] ?? PIN_ICONS.dot;
        return `<div class="dgmap-unc" style="left:${left}px;top:${top}px;width:${r * 2}px;height:${r * 2}px"></div>
          <button type="button" class="dgmap-pin pin-${esc(m.kind)} ${m.band ? `band-${esc(m.band)}` : ''} ${m.id === selected ? 'is-selected' : ''}"
            style="left:${left}px;top:${top}px" data-id="${esc(m.id)}" data-icon="${esc(m.icon ?? '')}" aria-label="${esc(m.label)}" title="${esc(m.label)}">
            <span><svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="#fff" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ic}</svg></span>
            ${m.tag ? `<em class="dgmap-tag">${esc(m.tag)}</em>` : ''}</button>`;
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
    setOverlays(next) { extra = next ?? { lines: [], circles: [] }; render(); },
    getView() { return { ...view }; },
    /** Centre and zoom so every coordinate fits, with padding in pixels.
        `bottom` keeps that many pixels at the foot clear, for a sheet drawn over the map. */
    fitBounds(coords, pad = 40, { bottom = 0 } = {}) {
      if (!coords?.length) return;
      const w = container.clientWidth || 600;
      const h = Math.max(120, (container.clientHeight || 400) - bottom);
      let z = MAX_Z;
      for (; z > MIN_Z; z--) {
        const ps = coords.map((c) => project(c, z));
        const dx = Math.max(...ps.map((p) => p.x)) - Math.min(...ps.map((p) => p.x));
        const dy = Math.max(...ps.map((p) => p.y)) - Math.min(...ps.map((p) => p.y));
        if (dx <= w - 2 * pad && dy <= h - 2 * pad) break;
      }
      const lons = coords.map((c) => c[0]);
      const lats = coords.map((c) => c[1]);
      let center = [(Math.min(...lons) + Math.max(...lons)) / 2, (Math.min(...lats) + Math.max(...lats)) / 2];
      if (bottom) { const p = project(center, z); center = unproject({ x: p.x, y: p.y + bottom / 2 }, z); }
      view = { center, zoom: z };
      render();
    },
    destroy() { ro.disconnect(); container.innerHTML = ''; },
  };
}
