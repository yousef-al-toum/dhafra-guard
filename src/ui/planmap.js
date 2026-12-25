// Satellite planning map for mission authorization: operating area, flight path, launch point,
// VLOS ring and scenario airspace and environmental zones. Waypoints can be added by clicking and
// moved by dragging. `staticMapSvg` draws the same picture for printable documents.
// Imagery: Esri World Imagery (the same source as the flight console).

import { boundaryOf, ZONES, LIMITS, fromLocal } from '../domain/missionauth.js';

const TILE = 256;
const IMG = (z, x, y) => `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`;
export const PLAN_CREDIT = 'Imagery: Esri, Maxar, Earthstar Geographics · Zones are illustrative scenario shapes, not real airspace data';

const project = ([lon, lat], z) => {
  const sc = TILE * 2 ** z, s = Math.sin((lat * Math.PI) / 180);
  return { x: ((lon + 180) / 360) * sc, y: (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * sc };
};
const unproject = ({ x, y }, z) => {
  const sc = TILE * 2 ** z, n = Math.PI - (2 * Math.PI * y) / sc;
  return [(x / sc) * 360 - 180, (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)))];
};
const mpp = (lat, z) => (156543.03392 * Math.cos((lat * Math.PI) / 180)) / 2 ** z;

const DEFS = `<defs>
  <pattern id="pmHatchR" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="8" height="8" fill="rgba(255,92,77,.16)"/><line x1="0" y1="0" x2="0" y2="8" stroke="rgba(255,110,95,.75)" stroke-width="2"/></pattern>
  <pattern id="pmHatchE" width="7" height="7" patternUnits="userSpaceOnUse"><rect width="7" height="7" fill="rgba(255,200,87,.14)"/><circle cx="3.5" cy="3.5" r="1.2" fill="rgba(255,206,99,.9)"/></pattern>
  <marker id="pmArrow" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M2 2 L8 5 L2 8" fill="none" stroke="#fff" stroke-width="1.6" stroke-linecap="round"/></marker>
  <filter id="pmShadow" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="1" stdDeviation="1.4" flood-color="#000" flood-opacity=".55"/></filter>
</defs>`;

/** SVG for the plan's overlays, given a projector `pt([lon,lat]) -> [x,y]` and metres per pixel. */
function overlaySvg(plan, pt, m, { layers = {}, hot = [], editing = false, label = true } = {}) {
  const P = (c) => pt(c).map((v) => v.toFixed(1)).join(',');
  const poly = (coords) => coords.map(P).join(' ');
  const area = boundaryOf(plan);
  let s = '';
  if (layers.airspace !== false) for (const z of ZONES) {
    const on = hot.includes(z.id);
    const [cx, cy] = z.poly.map(pt).reduce((a, b) => [a[0] + b[0] / z.poly.length, a[1] + b[1] / z.poly.length], [0, 0]);
    if (z.kind === 'restricted' || layers.environment !== false) {
      s += `<g class="pm-zone pm-${z.kind}${on ? ' is-hot' : ''}"><polygon points="${poly(z.poly)}" fill="url(#${z.kind === 'restricted' ? 'pmHatchR' : 'pmHatchE'})"/><polygon class="edge" points="${poly(z.poly)}" fill="none"/>`
        + (label ? `<text x="${cx.toFixed(0)}" y="${cy.toFixed(0)}" class="pm-zlabel">${z.kind === 'restricted' ? 'Restricted area (demo)' : 'Roost buffer (demo)'}</text>` : '') + '</g>';
    }
  }
  if (layers.vlos !== false) {
    const [lx, ly] = pt(plan.launch);
    const r = LIMITS.vlosM / m;
    s += `<circle class="pm-vlos" cx="${lx.toFixed(1)}" cy="${ly.toFixed(1)}" r="${r.toFixed(1)}"/>`;
    if (label) s += `<text class="pm-vlabel" x="${(lx + r * 0.71).toFixed(0)}" y="${(ly - r * 0.71 - 4).toFixed(0)}">VLOS ${LIMITS.vlosM} m</text>`;
  }
  s += `<polygon class="pm-area${hot.includes('area') ? ' is-hot' : ''}" points="${poly(area)}"/>`;
  s += `<polyline class="pm-path-shadow" points="${poly(plan.path)}"/><polyline class="pm-path" points="${poly(plan.path)}" marker-mid="url(#pmArrow)"/>`;
  plan.path.forEach((c, i) => {
    if (i === 0 || i === plan.path.length - 1) return;
    const [x, y] = pt(c);
    s += `<g class="pm-wp${editing ? ' is-edit' : ''}" data-wp="${i}" transform="translate(${x.toFixed(1)},${y.toFixed(1)})"><circle r="9"/><text y="3.5">${i}</text></g>`;
  });
  const [hx, hy] = pt(plan.launch);
  s += `<g class="pm-home" data-wp="home" transform="translate(${hx.toFixed(1)},${hy.toFixed(1)})"><circle class="halo" r="17"/><rect x="-11" y="-11" width="22" height="22" rx="6"/><text y="4.5">H</text></g>`;
  return s;
}

export function createPlanMap(el, { plan, onChange = () => {}, layers = {} } = {}) {
  let cur = plan, view = { center: plan.launch, zoom: 16 }, opts = { layers, hot: [], editing: false };
  el.classList.add('pm');
  el.innerHTML = `<div class="pm-tiles" aria-hidden="true"></div><svg class="pm-svg" role="img" aria-label="Mission map: operating area, flight path, launch point and scenario zones"></svg>
    <div class="pm-zoom"><button type="button" data-z="1" aria-label="Zoom in">+</button><button type="button" data-z="-1" aria-label="Zoom out">−</button></div>
    <div class="pm-scale"><i></i><span></span></div><div class="pm-credit">${PLAN_CREDIT}</div>`;
  const tilesEl = el.querySelector('.pm-tiles'), svg = el.querySelector('.pm-svg');
  const geom = () => {
    const w = el.clientWidth || 800, h = el.clientHeight || 520, z = view.zoom, c = project(view.center, z);
    return { w, h, z, x0: c.x - w / 2, y0: c.y - h / 2 };
  };
  function render() {
    const { w, h, z, x0, y0 } = geom();
    let t = '';
    for (let tx = Math.floor(x0 / TILE); tx <= Math.floor((x0 + w) / TILE); tx++)
      for (let ty = Math.floor(y0 / TILE); ty <= Math.floor((y0 + h) / TILE); ty++)
        t += `<img alt="" draggable="false" src="${IMG(z, tx, ty)}" style="left:${Math.round(tx * TILE - x0)}px;top:${Math.round(ty * TILE - y0)}px">`;
    tilesEl.innerHTML = t;
    const m = mpp(view.center[1], z);
    svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    svg.innerHTML = DEFS + overlaySvg(cur, (c) => { const p = project(c, z); return [p.x - x0, p.y - y0]; }, m, opts);
    // scale bar: a round distance about 90 px long
    const target = m * 90, nice = [20, 50, 100, 200, 500, 1000, 2000].find((v) => v >= target * 0.6) ?? 2000;
    el.querySelector('.pm-scale i').style.width = `${Math.round(nice / m)}px`;
    el.querySelector('.pm-scale span').textContent = nice >= 1000 ? `${nice / 1000} km` : `${nice} m`;
  }
  const toLonLat = (e) => { const r = el.getBoundingClientRect(), { z, x0, y0 } = geom(); return unproject({ x: x0 + e.clientX - r.left, y: y0 + e.clientY - r.top }, z); };
  let drag = null;
  el.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button')) return;
    const wp = e.target.closest('[data-wp]');
    drag = { x: e.clientX, y: e.clientY, c: project(view.center, view.zoom), wp: opts.editing && wp ? wp.dataset.wp : null, moved: false };
    el.setPointerCapture(e.pointerId);
  });
  el.addEventListener('pointermove', (e) => {
    if (!drag) return;
    if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 4) drag.moved = true;
    if (!drag.moved) return;
    if (drag.wp) {
      const ll = toLonLat(e).map((v) => +v.toFixed(6));
      const path = cur.path.map((p) => [...p]);
      if (drag.wp === 'home') { path[0] = ll; path[path.length - 1] = ll; cur = { ...cur, launch: ll, path }; } else { path[+drag.wp] = ll; cur = { ...cur, path }; }
      render();
      return;
    }
    view.center = unproject({ x: drag.c.x - (e.clientX - drag.x), y: drag.c.y - (e.clientY - drag.y) }, view.zoom);
    render();
  });
  el.addEventListener('pointerup', (e) => {
    const d = drag;
    drag = null;
    if (!d) return;
    if (d.wp && d.moved) { onChange({ path: cur.path, launch: cur.launch }); return; }
    if (!d.moved && opts.editing && !e.target.closest('[data-wp],button')) {
      const path = cur.path.map((p) => [...p]);
      path.splice(path.length - 1, 0, toLonLat(e).map((v) => +v.toFixed(6)));
      cur = { ...cur, path };
      render();
      onChange({ path });
    }
  });
  el.addEventListener('pointercancel', () => { drag = null; });
  el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-z]');
    if (b) { view.zoom = Math.max(12, Math.min(18, view.zoom + Number(b.dataset.z))); render(); }
  });
  el.addEventListener('wheel', (e) => { e.preventDefault(); const nz = Math.max(12, Math.min(18, view.zoom + (e.deltaY < 0 ? 1 : -1))); if (nz !== view.zoom) { view.zoom = nz; render(); } }, { passive: false });
  const ro = new ResizeObserver(render);
  ro.observe(el);
  function fit(pad = 60) {
    const coords = [...boundaryOf(cur), ...ZONES.flatMap((z) => z.poly)];
    const { w, h } = geom();
    let z = 18;
    for (; z > 12; z--) {
      const ps = coords.map((c) => project(c, z));
      if (Math.max(...ps.map((p) => p.x)) - Math.min(...ps.map((p) => p.x)) <= w - 2 * pad && Math.max(...ps.map((p) => p.y)) - Math.min(...ps.map((p) => p.y)) <= h - 2 * pad - 150) break;
    }
    const lons = coords.map((c) => c[0]), lats = coords.map((c) => c[1]);
    const c = project([(Math.min(...lons) + Math.max(...lons)) / 2, (Math.min(...lats) + Math.max(...lats)) / 2], z);
    view = { center: unproject({ x: c.x, y: c.y + 70 }, z), zoom: z };
    render();
  }
  fit();
  return {
    update(next, o = {}) { cur = next; Object.assign(opts, o); render(); },
    fit,
    getView: () => ({ ...view }),
    setView(v) { view = { ...v }; render(); },
    destroy() { ro.disconnect(); el.innerHTML = ''; },
  };
}

/** A self-contained SVG of the plan over imagery, for documents (print). */
export function staticMapSvg(plan, { w = 640, h = 360, track = null } = {}) {
  const coords = [...boundaryOf(plan), ...ZONES.flatMap((z) => z.poly)];
  let z = 18;
  for (; z > 12; z--) {
    const ps = coords.map((c) => project(c, z));
    if (Math.max(...ps.map((p) => p.x)) - Math.min(...ps.map((p) => p.x)) <= w - 60 && Math.max(...ps.map((p) => p.y)) - Math.min(...ps.map((p) => p.y)) <= h - 60) break;
  }
  const lons = coords.map((c) => c[0]), lats = coords.map((c) => c[1]);
  const c = project([(Math.min(...lons) + Math.max(...lons)) / 2, (Math.min(...lats) + Math.max(...lats)) / 2], z);
  const x0 = c.x - w / 2, y0 = c.y - h / 2;
  let t = '';
  for (let tx = Math.floor(x0 / TILE); tx <= Math.floor((x0 + w) / TILE); tx++)
    for (let ty = Math.floor(y0 / TILE); ty <= Math.floor((y0 + h) / TILE); ty++)
      t += `<image href="${IMG(z, tx, ty)}" x="${Math.round(tx * TILE - x0)}" y="${Math.round(ty * TILE - y0)}" width="256" height="256"/>`;
  const pt = (q) => { const p = project(q, z); return [p.x - x0, p.y - y0]; };
  const tr = track?.length > 1 ? `<polyline class="pm-track" points="${track.map((q) => pt(q).map((v) => v.toFixed(1)).join(',')).join(' ')}"/>` : '';
  return `<svg class="pm-static" viewBox="0 0 ${w} ${h}" width="100%" role="img" aria-label="Approved operating area and route">${DEFS}<g class="pm-imgs">${t}</g><rect width="${w}" height="${h}" fill="rgba(6,22,18,.18)"/>${overlaySvg(plan, pt, mpp(plan.launch[1], z), { layers: {} })}${tr}</svg>`;
}

/** Metres east/north from launch to lon/lat, for the flight console's simulated position. */
export const enToLonLat = (plan, e, n) => fromLocal([e, n], plan.launch);
