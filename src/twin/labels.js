// HTML labels pinned to 3D anchors. We project each anchor ourselves each
// frame (no extra libraries) and hide lower-priority labels that collide.

import * as THREE from 'three';

// Drones win: their tag is the way into the live feed, so nothing may cover it.
const PRIORITY = { drone: 0, cases: 1, marine: 2, zones: 3, crews: 4, observations: 5 };

export function createLabels(layerEl) {
  const items = new Set();
  const v = new THREE.Vector3();

  function add({ el, anchor, layer, offsetY = 0, centred = false }) {
    const item = { el, anchor, layer, offsetY, centred, visible: true, w: 0, h: 0, x: 0, y: 0, z: 0 };
    el.classList.add('tw-label');
    layerEl.appendChild(el);
    items.add(item);
    return item;
  }

  function clear(layer) {
    for (const it of [...items]) {
      if (layer && it.layer !== layer) continue;
      it.el.remove();
      items.delete(it);
    }
  }

  function setShown(it, show) {
    if (show === it.visible) return;
    it.el.hidden = !show;
    it.visible = show;
  }

  function update(camera, width, height, layerOn, scaleFor) {
    const candidates = [];
    for (const it of items) {
      v.copy(it.anchor);
      if (scaleFor && it.offsetY) v.y += it.offsetY * scaleFor(it.anchor);
      v.project(camera);
      const inView = layerOn(it.layer) && v.z < 1 && v.z > -1 && Math.abs(v.x) < 1.15 && Math.abs(v.y) < 1.15;
      if (!inView) {
        setShown(it, false);
        continue;
      }
      it.x = (v.x * 0.5 + 0.5) * width;
      it.y = (-v.y * 0.5 + 0.5) * height;
      it.z = v.z;
      candidates.push(it);
    }
    // Greedy declutter: higher priority and nearer labels win.
    candidates.sort((a, b) => (PRIORITY[a.layer] ?? 9) - (PRIORITY[b.layer] ?? 9) || a.z - b.z);
    const placed = [];
    for (const it of candidates) {
      if (!it.w) {
        setShown(it, true);
        it.w = it.el.offsetWidth || 60;
        it.h = it.el.offsetHeight || 20;
      }
      const left = it.x - it.w / 2;
      const top = it.centred ? it.y - it.h / 2 : it.y - it.h;
      const r = { l: left - 3, t: top - 3, r: left + it.w + 3, b: top + it.h + 3 };
      const clash = placed.some((p) => r.l < p.r && r.r > p.l && r.t < p.b && r.b > p.t);
      setShown(it, !clash);
      if (clash) continue;
      placed.push(r);
      it.el.style.transform = `translate3d(${it.x.toFixed(1)}px, ${it.y.toFixed(1)}px, 0)`;
      it.el.style.zIndex = String(1000 - Math.round(it.z * 500));
    }
  }

  return { add, clear, update };
}
