// Operations wall map: a fixed, fit-to-content view of the Al Mirfa zones.
// Online it draws OpenStreetMap tiles (darkened in CSS) under an SVG overlay.
// If tiles cannot load, it keeps a plain grid and says so in one quiet line;
// marker positions stay correct because both layers use Web Mercator.

const TILE = 256;
const TILE_URL = (z, x, y) => `https://tile.openstreetmap.org/${z}/${x}/${y}.png`;
const SVG_NS = 'http://www.w3.org/2000/svg';

/** Web Mercator pixel position at zoom 0 (multiply by 2^z for other zooms). */
function world([lon, lat]) {
  const s = Math.sin((lat * Math.PI) / 180);
  return {
    x: ((lon + 180) / 360) * TILE,
    y: (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * TILE,
  };
}

const metresPerPixel = (lat, z) => (156543.03392 * Math.cos((lat * Math.PI) / 180)) / 2 ** z;

export function createWallMap(container) {
  container.classList.add('wmap');
  container.innerHTML = `
    <div class="wmap-tiles" aria-hidden="true"><div class="wmap-tile-layer"></div></div>
    <div class="wmap-tint" aria-hidden="true"></div>
    <svg class="wmap-overlay" role="img" aria-label="Map of Al Mirfa zones, open cases, crew bases and observations"></svg>
    <div class="wmap-status" role="status"></div>
    <div class="wmap-attrib">Map data © OpenStreetMap contributors · Positions are scenario-approximate</div>`;
  const tileHost = container.querySelector('.wmap-tile-layer');
  const svg = container.querySelector('.wmap-overlay');
  const statusEl = container.querySelector('.wmap-status');

  let model = { points: [], zones: [], crews: [], observations: [], cases: [], focusId: null };
  let view = null; // { cx, cy, z, w, h } in zoom-0 world pixels
  let tileKey = '';
  let loads = 0;
  let errors = 0;

  function updateStatus() {
    const offline = errors > 0 && loads === 0;
    container.classList.toggle('is-offline', offline);
    statusEl.textContent = offline ? 'Basemap offline. Positions are drawn on a plain grid.' : '';
  }

  function fit() {
    const w = container.clientWidth || 800;
    const h = container.clientHeight || 450;
    const pts = model.points.map(world);
    if (!pts.length) return null;
    const xs = pts.map((p) => p.x);
    const ys = pts.map((p) => p.y);
    const minX = Math.min(...xs), maxX = Math.max(...xs);
    const minY = Math.min(...ys), maxY = Math.max(...ys);
    // Fit the content into the part of the map not covered by the focus card
    // (bottom-left) and the header strip, leaving room for labels.
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    const left = 26 * rem;
    const right = 5 * rem;
    const top = 6 * rem;
    const bottom = 3.5 * rem;
    const dx = Math.max(maxX - minX, 1e-6);
    const dy = Math.max(maxY - minY, 1e-6);
    let z = Math.min(Math.log2((w - left - right) / dx), Math.log2((h - top - bottom) / dy));
    z = Math.max(10, Math.min(16.2, z));
    const k = 2 ** z;
    // Centre of the free box, expressed back in world pixels.
    const cx = (minX + maxX) / 2 - ((left - right) / 2) / k;
    const cy = (minY + maxY) / 2 - ((top - bottom) / 2) / k;
    return { cx, cy, z, w, h };
  }

  function drawTiles() {
    const { cx, cy, z, w, h } = view;
    const tz = Math.floor(z);
    const scale = 2 ** (z - tz);
    const key = `${tz}|${w}|${h}|${cx.toFixed(6)}|${cy.toFixed(6)}`;
    if (key === tileKey) return;
    tileKey = key;
    const n = 2 ** tz;
    // Top-left of the viewport in tile-zoom pixels.
    const x0 = cx * n - w / 2 / scale;
    const y0 = cy * n - h / 2 / scale;
    const x1 = x0 + w / scale;
    const y1 = y0 + h / scale;
    let out = '';
    for (let tx = Math.floor(x0 / TILE); tx <= Math.floor(x1 / TILE); tx++) {
      for (let ty = Math.floor(y0 / TILE); ty <= Math.floor(y1 / TILE); ty++) {
        if (ty < 0 || ty >= n) continue;
        const wx = ((tx % n) + n) % n;
        out += `<img alt="" draggable="false" src="${TILE_URL(tz, wx, ty)}" style="left:${Math.round(tx * TILE - x0)}px;top:${Math.round(ty * TILE - y0)}px">`;
      }
    }
    tileHost.style.transform = `scale(${scale})`;
    tileHost.innerHTML = out;
    for (const img of tileHost.querySelectorAll('img')) {
      img.addEventListener('load', () => { loads++; img.classList.add('is-in'); updateStatus(); }, { once: true });
      img.addEventListener('error', () => { errors++; img.remove(); updateStatus(); }, { once: true });
    }
  }

  function px(coord) {
    const p = world(coord);
    const k = 2 ** view.z;
    return { x: (p.x - view.cx) * k + view.w / 2, y: (p.y - view.cy) * k + view.h / 2 };
  }

  function el(name, attrs = {}, parent = svg) {
    const node = document.createElementNS(SVG_NS, name);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    parent.appendChild(node);
    return node;
  }

  function text(parent, x, y, str, cls) {
    const t = el('text', { x, y, class: cls }, parent);
    t.textContent = str;
    return t;
  }

  function drawOverlay() {
    const { w, h, z } = view;
    svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    svg.replaceChildren();
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;

    // Zones: a soft halo (scenario radius about 450 m) and a name.
    const gz = el('g', { class: 'z-layer' });
    for (const zone of model.zones) {
      const p = px(zone.centre);
      const r = Math.max(2.2 * rem, 450 / metresPerPixel(zone.centre[1], z));
      el('circle', { cx: p.x, cy: p.y, r, class: 'z-halo' }, gz);
      text(gz, p.x, p.y - r - 0.55 * rem, zone.name, 'z-label');
    }

    // Observations that are not part of a case yet.
    const go = el('g', { class: 'o-layer' });
    for (const o of model.observations) {
      const p = px(o.coord);
      el('circle', { cx: p.x, cy: p.y, r: 0.42 * rem, class: `o-dot ${o.rejected ? 'is-rejected' : ''}` }, go);
    }

    // Crew bases (crews that share a base are drawn once).
    const gc = el('g', { class: 'c-layer' });
    for (const base of model.crews) {
      const p = px(base.coord);
      const s = 1.5 * rem;
      el('rect', { x: p.x - s / 2, y: p.y - s / 2, width: s, height: s, rx: 0.32 * rem, class: `c-base ${base.onShift ? '' : 'is-off'}` }, gc);
      text(gc, p.x, p.y + 0.36 * rem, base.letters, 'c-letter');
    }

    // Case pins coloured by priority band.
    const gk = el('g', { class: 'k-layer' });
    const sorted = [...model.cases].sort((a, b) => (a.id === model.focusId) - (b.id === model.focusId));
    for (const k of sorted) {
      const p = px(k.coord);
      const g = el('g', { class: `k-pin band-${k.band} ${k.closed ? 'is-closed' : ''} ${k.id === model.focusId ? 'is-focus' : ''}` }, gk);
      if (k.id === model.focusId) {
        el('circle', { cx: p.x, cy: p.y, r: 1.6 * rem, class: 'k-ring' }, g);
        el('circle', { cx: p.x, cy: p.y, r: 1.6 * rem, class: 'k-ring k-ring-2' }, g);
      }
      el('circle', { cx: p.x, cy: p.y, r: 0.78 * rem, class: 'k-dot' }, g);
      el('circle', { cx: p.x, cy: p.y, r: 0.28 * rem, class: 'k-core' }, g);
      const lx = p.x + 1.15 * rem;
      text(g, lx, p.y + 0.38 * rem, k.ref, 'k-label');
    }
  }

  function render() {
    view = fit();
    if (!view) return;
    drawTiles();
    drawOverlay();
  }

  const ro = new ResizeObserver(() => render());
  ro.observe(container);

  return {
    /** Replace everything the map draws. Coordinates are [lon, lat]. */
    update(next) {
      model = { ...model, ...next };
      render();
    },
    destroy() {
      ro.disconnect();
      container.innerHTML = '';
    },
  };
}
