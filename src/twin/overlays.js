// Live overlays drawn from app state: zone footprints, case pins, observation
// points and crew bases. Rebuilt whenever the state changes.

import * as THREE from 'three';
import { toLocal, VEX } from './geo.js';
import { ZONE_SHAPES, RINGS, SEGS, footprintPoint, floodShare, floodWords } from './zones.js';

export { ZONE_SHAPES, footprintPoint, floodShare, floodWords };

const OUTLINE_M = 7;

export const BAND = {
  HIGH: { label: 'High', colour: '#B93A2A' },
  MEDIUM: { label: 'Medium', colour: '#C49A4A' },
  LOW: { label: 'Low', colour: '#75817A' },
};

export const CASE_STATUS = {
  CONFIRMED: 'Confirmed', PRIORITISED: 'Prioritised', ASSIGNED: 'Assigned', IN_PROGRESS: 'In progress',
  AWAITING_VERIFICATION: 'Awaiting verification', CLOSED: 'Closed', ON_HOLD: 'On hold', CANCELLED: 'Cancelled',
};

const OBS_COLOUR = { NEW: '#0F4433', IN_REVIEW: '#1D7354', REVIEWED: '#0F6E7E', REJECTED: '#9AA39D' };

export function humanStatus(s) {
  return CASE_STATUS[s] ?? String(s || '').toLowerCase().replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
}

export function caseBand(k) {
  return k?.priority?.override?.band ?? k?.priority?.band ?? null;
}

export function createOverlays({ field, labels, onPick }) {
  const root = new THREE.Group();
  root.name = 'overlays';
  const groups = {
    zones: new THREE.Group(),
    cases: new THREE.Group(),
    observations: new THREE.Group(),
    crews: new THREE.Group(),
  };
  Object.values(groups).forEach((g) => root.add(g));
  const pickables = [];
  const scaled = []; // objects that keep a steady on-screen size
  const zoneMeshes = []; // { zone, fill, outline }
  const owned = []; // geometries and materials to dispose on rebuild
  let levelY = 0;

  const groundY = (e, n) => Math.max(field.at(e, n) * VEX, levelY) + 3;

  function track(...things) {
    owned.push(...things);
    return things[0];
  }

  function clearAll() {
    for (const g of Object.values(groups)) g.clear();
    pickables.length = 0;
    scaled.length = 0;
    zoneMeshes.length = 0;
    for (const o of owned) o.dispose?.();
    owned.length = 0;
    labels.clear('zones');
    labels.clear('cases');
    labels.clear('observations');
    labels.clear('crews');
  }

  function labelButton(text, cls, aria, pick) {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = `tw-tag ${cls}`;
    el.textContent = text;
    el.setAttribute('aria-label', aria);
    el.addEventListener('click', (ev) => {
      ev.stopPropagation();
      onPick(pick);
    });
    return el;
  }

  // ---------- zones ----------
  function buildZone(zone) {
    const pos = new Float32Array((RINGS * SEGS + 1) * 3);
    const idx = [];
    // Vertex 0 is the centre; ring i (1..RINGS) has SEGS vertices.
    for (let i = 1; i <= RINGS; i++) {
      for (let j = 0; j < SEGS; j++) {
        const a = 1 + (i - 1) * SEGS + j;
        const b = 1 + (i - 1) * SEGS + ((j + 1) % SEGS);
        if (i === 1) idx.push(0, b, a);
        else {
          const pa = 1 + (i - 2) * SEGS + j;
          const pb = 1 + (i - 2) * SEGS + ((j + 1) % SEGS);
          idx.push(pa, pb, a, pb, b, a);
        }
      }
    }
    const fillGeo = track(new THREE.BufferGeometry());
    fillGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    fillGeo.setIndex(idx);
    const fillMat = track(new THREE.MeshBasicMaterial({ color: '#C49A4A', transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide }));
    const fill = new THREE.Mesh(fillGeo, fillMat);
    fill.renderOrder = 3;

    const opos = new Float32Array(SEGS * 2 * 3);
    const oidx = [];
    for (let j = 0; j < SEGS; j++) {
      const a = j * 2;
      const b = ((j + 1) % SEGS) * 2;
      oidx.push(a, b, a + 1, b, b + 1, a + 1);
    }
    const outGeo = track(new THREE.BufferGeometry());
    outGeo.setAttribute('position', new THREE.BufferAttribute(opos, 3));
    outGeo.setIndex(oidx);
    const outMat = track(new THREE.MeshBasicMaterial({ color: '#0F4433', transparent: true, opacity: 0.7, depthWrite: false, side: THREE.DoubleSide }));
    const outline = new THREE.Mesh(outGeo, outMat);
    outline.renderOrder = 4;
    groups.zones.add(fill, outline);

    const { e, n } = toLocal(zone.centre);
    const anchor = new THREE.Vector3(e, 0, -n);
    const el = document.createElement('div');
    el.className = 'tw-zone';
    el.innerHTML = `<span class="tw-zone-name"></span><span class="tw-zone-state"></span>`;
    el.querySelector('.tw-zone-name').textContent = zone.name;
    const item = labels.add({ el, anchor, layer: 'zones', centred: true });
    zoneMeshes.push({ zone, fill, outline, anchor, el, item });
  }

  function drapeZones() {
    for (const z of zoneMeshes) {
      const pos = z.fill.geometry.attributes.position;
      const c = toLocal(z.zone.centre);
      pos.setXYZ(0, c.e, groundY(c.e, c.n), -c.n);
      for (let i = 1; i <= RINGS; i++) {
        for (let j = 0; j < SEGS; j++) {
          const p = footprintPoint(z.zone, i / RINGS, (j / SEGS) * Math.PI * 2);
          pos.setXYZ(1 + (i - 1) * SEGS + j, p.e, groundY(p.e, p.n), -p.n);
        }
      }
      pos.needsUpdate = true;
      z.fill.geometry.computeBoundingSphere();
      const op = z.outline.geometry.attributes.position;
      for (let j = 0; j < SEGS; j++) {
        const t = (j / SEGS) * Math.PI * 2;
        const o = footprintPoint(z.zone, 1, t);
        const a = footprintPoint(z.zone, 1, t - 0.01);
        const b = footprintPoint(z.zone, 1, t + 0.01);
        // Inward normal from the tangent (the footprint runs anticlockwise in e / n).
        const tx = b.e - a.e;
        const ty = b.n - a.n;
        const len = Math.hypot(tx, ty) || 1;
        const qe = o.e - (ty / len) * OUTLINE_M;
        const qn = o.n + (tx / len) * OUTLINE_M;
        op.setXYZ(j * 2, o.e, groundY(o.e, o.n) + 1, -o.n);
        op.setXYZ(j * 2 + 1, qe, groundY(qe, qn) + 1, -qn);
      }
      op.needsUpdate = true;
      z.outline.geometry.computeBoundingSphere();
      z.anchor.y = groundY(c.e, c.n) + 40;
    }
  }

  // ---------- markers ----------
  function pinMesh(colour, kind, id, dim) {
    const g = new THREE.Group();
    const stemGeo = track(new THREE.CylinderGeometry(1.6, 1.6, 64, 8));
    stemGeo.translate(0, 32, 0);
    const stemMat = track(new THREE.MeshStandardMaterial({ color: '#06140F', roughness: 0.6, transparent: dim, opacity: dim ? 0.45 : 1 }));
    const headGeo = track(new THREE.SphereGeometry(11, 24, 16));
    headGeo.translate(0, 72, 0);
    const headMat = track(new THREE.MeshStandardMaterial({ color: colour, roughness: 0.35, metalness: 0.05, emissive: colour, emissiveIntensity: 0.18, transparent: dim, opacity: dim ? 0.5 : 1 }));
    const ringGeo = track(new THREE.RingGeometry(7, 12, 32));
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = track(new THREE.MeshBasicMaterial({ color: colour, transparent: true, opacity: 0.7, depthWrite: false }));
    const head = new THREE.Mesh(headGeo, headMat);
    const hitGeo = track(new THREE.SphereGeometry(22, 8, 6));
    hitGeo.translate(0, 70, 0);
    const hitMat = track(new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, colorWrite: false }));
    const hit = new THREE.Mesh(hitGeo, hitMat);
    hit.userData = { kind, id };
    g.add(new THREE.Mesh(stemGeo, stemMat), head, new THREE.Mesh(ringGeo, ringMat), hit);
    pickables.push(hit);
    return g;
  }

  function place(obj, e, n, group) {
    obj.position.set(e, field.at(e, n) * VEX + 1, -n);
    obj.userData.e = e;
    obj.userData.n = n;
    group.add(obj);
    scaled.push(obj);
  }

  function build(state) {
    clearAll();
    const zones = state?.zones ?? [];
    zones.forEach(buildZone);
    const zoneById = new Map(zones.map((z) => [z.id, z]));
    const obsById = new Map((state?.observations ?? []).map((o) => [o.id, o]));

    // Cases: anchored at their first observation, or the zone centre.
    const usedSpots = new Map();
    for (const k of state?.cases ?? []) {
      const obs = k.observationIds?.map((id) => obsById.get(id)).find((o) => o?.location?.coordinates);
      const ll = obs?.location?.coordinates ?? zoneById.get(k.zoneId)?.centre;
      if (!ll) continue;
      let { e, n } = toLocal(ll);
      const key = `${Math.round(e / 30)}:${Math.round(n / 30)}`;
      const seen = usedSpots.get(key) ?? 0;
      usedSpots.set(key, seen + 1);
      if (seen) {
        e += Math.cos(seen * 2.1) * 45;
        n += Math.sin(seen * 2.1) * 45;
      }
      const band = caseBand(k);
      const closed = ['CLOSED', 'CANCELLED'].includes(k.status);
      const pin = pinMesh(BAND[band]?.colour ?? '#75817A', 'case', k.id, closed);
      place(pin, e, n, groups.cases);
      const anchor = pin.position.clone();
      const el = labelButton(k.ref, `case band-${(band || 'none').toLowerCase()}${closed ? ' closed' : ''}`,
        `Case ${k.ref}, ${BAND[band]?.label ?? 'no'} priority, ${humanStatus(k.status)}. Show details`, { kind: 'case', id: k.id });
      labels.add({ el, anchor, layer: 'cases', offsetY: 96 });
    }

    // Observations: small diamonds on short stems.
    for (const o of state?.observations ?? []) {
      const ll = o.location?.coordinates;
      if (!ll) continue;
      const { e, n } = toLocal(ll);
      const colour = OBS_COLOUR[o.status] ?? '#75817A';
      const g = new THREE.Group();
      const geo = track(new THREE.OctahedronGeometry(7, 0));
      geo.translate(0, 30, 0);
      const mat = track(new THREE.MeshStandardMaterial({ color: colour, roughness: 0.4, transparent: o.status === 'REJECTED', opacity: o.status === 'REJECTED' ? 0.55 : 1 }));
      const stemGeo = track(new THREE.CylinderGeometry(0.9, 0.9, 24, 6));
      stemGeo.translate(0, 12, 0);
      const stemMat = track(new THREE.MeshBasicMaterial({ color: colour, transparent: true, opacity: 0.55 }));
      const hitGeo = track(new THREE.SphereGeometry(15, 8, 6));
      hitGeo.translate(0, 28, 0);
      const hitMat = track(new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, colorWrite: false }));
      const hit = new THREE.Mesh(hitGeo, hitMat);
      hit.userData = { kind: 'observation', id: o.id };
      pickables.push(hit);
      g.add(new THREE.Mesh(geo, mat), new THREE.Mesh(stemGeo, stemMat), hit);
      place(g, e, n, groups.observations);
      const el = labelButton(o.id.replace('obs_', 'Obs '), `obs st-${o.status.toLowerCase()}`,
        `Observation ${o.id}, ${humanStatus(o.status)}. Show details`, { kind: 'observation', id: o.id });
      labels.add({ el, anchor: g.position.clone(), layer: 'observations', offsetY: 44 });
    }

    // Crew bases: hexagonal pads. Crews sharing a base fan out slightly.
    const baseSeen = new Map();
    for (const c of state?.crews ?? []) {
      if (!c.base) continue;
      let { e, n } = toLocal(c.base);
      const key = c.base.join(',');
      const seen = baseSeen.get(key) ?? 0;
      baseSeen.set(key, seen + 1);
      e += seen * 80;
      const g = new THREE.Group();
      const padGeo = track(new THREE.CylinderGeometry(15, 15, 8, 6));
      padGeo.translate(0, 4, 0);
      const padMat = track(new THREE.MeshStandardMaterial({ color: c.onShift ? '#F6F3EC' : '#CFC9BC', roughness: 0.7, transparent: !c.onShift, opacity: c.onShift ? 1 : 0.7 }));
      const capGeo = track(new THREE.CylinderGeometry(9, 9, 3, 6));
      capGeo.translate(0, 9.5, 0);
      const capMat = track(new THREE.MeshStandardMaterial({ color: c.onShift ? '#0F4433' : '#9AA39D', roughness: 0.5 }));
      const hitGeo = track(new THREE.CylinderGeometry(22, 22, 20, 6));
      hitGeo.translate(0, 10, 0);
      const hitMat = track(new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, colorWrite: false }));
      const hit = new THREE.Mesh(hitGeo, hitMat);
      hit.userData = { kind: 'crew', id: c.id };
      pickables.push(hit);
      g.add(new THREE.Mesh(padGeo, padMat), new THREE.Mesh(capGeo, capMat), hit);
      place(g, e, n, groups.crews);
      const short = c.name.replace(/\s*\(.*\)\s*/, '');
      const el = labelButton(short, `crew${c.onShift ? '' : ' off'}`, `${c.name}, ${c.onShift ? 'on shift' : 'off shift'}. Show details`, { kind: 'crew', id: c.id });
      labels.add({ el, anchor: g.position.clone(), layer: 'crews', offsetY: 30 });
    }

    drapeZones();
  }

  /** Water level in scene units; re-drapes zone overlays so they sit on the water. */
  function setLevel(y) {
    levelY = y;
    drapeZones();
  }

  /** Flood state for each zone at a level in modelled metres. */
  function floodReport(levelM) {
    return zoneMeshes.map(({ zone, el, outline, fill, item }) => {
      const share = floodShare(zone, field, levelM);
      const w = floodWords(share);
      el.querySelector('.tw-zone-state').textContent = w.text;
      el.dataset.flood = w.key;
      item.w = 0;
      outline.material.color.set(w.key === 'wet' ? '#0F6E7E' : '#0F4433');
      fill.material.color.set(w.key === 'wet' ? '#3FA7B5' : '#C49A4A');
      return { zone, share, ...w };
    });
  }

  function setScale(camera) {
    for (const o of scaled) {
      const d = camera.position.distanceTo(o.position);
      const s = THREE.MathUtils.clamp(d / 1500, 0.5, 3.6);
      o.scale.setScalar(s);
    }
  }

  const scaleAt = (camera) => (p) => THREE.MathUtils.clamp(camera.position.distanceTo(p) / 1500, 0.5, 3.6);

  function dispose() {
    clearAll();
  }

  return { root, groups, pickables, build, setLevel, floodReport, setScale, scaleAt, dispose };
}
