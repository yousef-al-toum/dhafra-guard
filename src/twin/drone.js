// Planned drone surveys. Each drone flies a planned pattern over a zone or an
// observation: a lawnmower over a beach footprint, or widening orbits over a
// point at sea. These are planned paths for illustration, not live telemetry.

import * as THREE from 'three';
import { ZONE_SHAPES } from './zones.js';
import { toLocal, VEX } from './geo.js';
import { loadDrone, spinProps } from '../ui/dronemodels.js';

const SPAN = 38; // rotor-to-rotor span in scene units
const SPEED = 55; // scene units per second along the path

const FOV_FILL = '#E5484D';
const FOV_EDGE = '#FF5A5F';
const PATH_COLOUR = '#F2B84B';

/** Lawnmower waypoints (local metres) covering a zone footprint. */
export function lawnmower(zone, spacing = 60) {
  const sh = ZONE_SHAPES[zone.id] ?? { a: 300, b: 180, rot: 0 };
  const { e: ce, n: cn } = toLocal(zone.centre);
  const a = (sh.rot * Math.PI) / 180;
  const inset = 0.86;
  const pts = [];
  const lanes = Math.max(2, Math.floor((sh.b * 2 * inset) / spacing) + 1);
  for (let i = 0; i < lanes; i++) {
    const v = -sh.b * inset + (i * (sh.b * 2 * inset)) / (lanes - 1);
    const u0 = -sh.a * inset;
    const u1 = sh.a * inset;
    const ends = i % 2 === 0 ? [u0, u1] : [u1, u0];
    for (const u of ends) pts.push({ e: ce + u * Math.cos(a) - v * Math.sin(a), n: cn + u * Math.sin(a) + v * Math.cos(a) });
  }
  pts.push(pts[0]); // return to start to close the loop
  return pts;
}

/** Widening orbits (local metres) around a point; `loops` circles from r0 to r1. */
export function orbits(centreLonLat, { loops = 4, r0 = 110, r1 = 290, steps = 48 } = {}) {
  const { e: ce, n: cn } = toLocal(centreLonLat);
  const pts = [];
  for (let k = 0; k < loops; k++) {
    const r = r0 + ((r1 - r0) * k) / Math.max(1, loops - 1);
    for (let s = 0; s < steps; s++) {
      const a = (s / steps) * Math.PI * 2;
      pts.push({ e: ce + Math.cos(a) * r, n: cn + Math.sin(a) * r, loop: k });
    }
  }
  pts.push({ ...pts[0], loop: loops - 1 });
  return pts;
}

/** DJI model of the aircraft type (Mavic 3 airframe by default); see src/ui/dronemodels.js. */
export function loadDroneModel(type = 'mavic3e') {
  return loadDrone(THREE, type);
}

/**
 * One drone. `spec`: { id, name, zone, centre, clip, poster, obsId, task, pattern: 'lawnmower' | 'orbit', alt }.
 */
export function createDrone({ field, labels, spec, onPick }) {
  const group = new THREE.Group();
  group.name = `drone-${spec.id}`;
  const owned = [];
  const track = (x) => (owned.push(x), x);
  const ALT = spec.alt ?? 150;
  let path = [];
  let lengths = [];
  let total = 0;
  let line = null;
  let pathLabel = null;
  let lanes = 0;
  let progress = '';
  let reducedMotion = false;

  const body = new THREE.Group();
  const hull = new THREE.Mesh(track(new THREE.BoxGeometry(14, 4, 14)), track(new THREE.MeshStandardMaterial({ color: '#F6F3EC', roughness: 0.4 })));
  body.add(hull);
  const armGeo = track(new THREE.BoxGeometry(34, 1.6, 2.4));
  const armMat = track(new THREE.MeshStandardMaterial({ color: '#0F4433', roughness: 0.5 }));
  const a1 = new THREE.Mesh(armGeo, armMat);
  a1.rotation.y = Math.PI / 4;
  const a2 = new THREE.Mesh(armGeo, armMat);
  a2.rotation.y = -Math.PI / 4;
  body.add(a1, a2);
  const rotorGeo = track(new THREE.CylinderGeometry(6.5, 6.5, 0.8, 20));
  const rotorMat = track(new THREE.MeshStandardMaterial({ color: '#06140F', transparent: true, opacity: 0.55 }));
  for (const [x, z] of [[12, 12], [-12, 12], [12, -12], [-12, -12]]) {
    const r = new THREE.Mesh(rotorGeo, rotorMat);
    r.position.set(x, 2.4, z);
    body.add(r);
  }
  const lamp = new THREE.Mesh(track(new THREE.SphereGeometry(2.4, 12, 8)), track(new THREE.MeshBasicMaterial({ color: '#FF5A5F' })));
  lamp.position.set(0, -2.6, 7);
  body.add(lamp);
  // Generous invisible hit sphere: the drone is small on screen.
  const hit = new THREE.Mesh(track(new THREE.SphereGeometry(SPAN * 1.3, 10, 8)), track(new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, colorWrite: false })));
  hit.userData = { kind: 'drone', id: spec.id };
  body.add(hit);
  group.add(body);

  // Swap the placeholder for the textured model once it has loaded.
  const placeholder = [hull, a1, a2, ...body.children.filter((c) => c.geometry === rotorGeo)];
  let disposed = false;
  let pivotRef = null;
  let lastSpin = null;
  loadDroneModel(spec.type).then((src) => {
    if (disposed || !src) return;
    const model = src.clone(true);
    const box = new THREE.Box3().setFromObject(model);
    const size = box.getSize(new THREE.Vector3());
    const centre = box.getCenter(new THREE.Vector3());
    const k = SPAN / Math.max(size.x, size.z);
    model.position.set(-centre.x * k, -centre.y * k, -centre.z * k);
    model.scale.setScalar(k);
    model.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = false;
      const m = o.material;
      if (m && 'envMapIntensity' in m) { m.roughness = Math.min(m.roughness ?? 1, 0.7); m.metalness = Math.min(m.metalness ?? 0, 0.3); }
    });
    const pivot = new THREE.Group();
    pivot.add(model);
    placeholder.forEach((c) => (c.visible = false));
    body.add(pivot);
    pivotRef = pivot;
  });

  // Field of view: coral cone with bright frustum edges, a ground ring and a faint disc.
  const coneGeo = track(new THREE.ConeGeometry(1, 1, 40, 1, true));
  coneGeo.translate(0, -0.5, 0); // apex at the origin, base one unit below
  const cone = new THREE.Mesh(coneGeo, track(new THREE.MeshBasicMaterial({ color: FOV_FILL, transparent: true, opacity: 0.2, depthWrite: false, side: THREE.DoubleSide })));
  cone.renderOrder = 7;
  group.add(cone);
  const edgePts = [];
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i * Math.PI) / 2;
    edgePts.push(0, 0, 0, Math.cos(a), -1, Math.sin(a));
  }
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i * Math.PI) / 2;
    const b = Math.PI / 4 + ((i + 1) * Math.PI) / 2;
    edgePts.push(Math.cos(a), -1, Math.sin(a), Math.cos(b), -1, Math.sin(b));
  }
  const edgeGeo = track(new THREE.BufferGeometry());
  edgeGeo.setAttribute('position', new THREE.Float32BufferAttribute(edgePts, 3));
  const edges = new THREE.LineSegments(edgeGeo, track(new THREE.LineBasicMaterial({ color: FOV_EDGE, transparent: true, opacity: 0.9, depthWrite: false })));
  edges.renderOrder = 8;
  group.add(edges);
  const ring = new THREE.Mesh(track(new THREE.RingGeometry(0.9, 1, 64).rotateX(-Math.PI / 2)), track(new THREE.MeshBasicMaterial({ color: FOV_EDGE, transparent: true, opacity: 0.75, depthWrite: false, depthTest: false })));
  ring.renderOrder = 8;
  group.add(ring);
  const disc = new THREE.Mesh(track(new THREE.CircleGeometry(1, 48).rotateX(-Math.PI / 2)), track(new THREE.MeshBasicMaterial({ color: FOV_EDGE, transparent: true, opacity: 0.12, depthWrite: false, depthTest: false })));
  disc.renderOrder = 7;
  group.add(disc);

  const label = document.createElement('button');
  label.type = 'button';
  label.className = 'tw-tag drone';
  label.textContent = `Drone ${spec.id}`;
  label.setAttribute('aria-label', `Drone ${spec.id}, ${spec.task}. Show camera feed`);
  label.addEventListener('click', (ev) => {
    ev.stopPropagation();
    onPick?.({ kind: 'drone', id: spec.id });
  });
  const labelAnchor = new THREE.Vector3();
  labels.add({ el: label, anchor: labelAnchor, layer: 'drone', offsetY: 0 });

  function clearPath() {
    if (line) {
      group.remove(line);
      line.geometry.dispose();
      line.material.dispose();
      line = null;
    }
    if (pathLabel) {
      pathLabel.el.remove();
      pathLabel = null;
    }
  }

  function setTarget(target) {
    clearPath();
    if (!target) {
      path = [];
      total = 0;
      group.visible = false;
      return;
    }
    const raw = spec.pattern === 'orbit' ? orbits(target.centre) : lawnmower(target);
    lanes = spec.pattern === 'orbit' ? 4 : Math.floor((raw.length - 1) / 2);
    path = raw.map((p) => Object.assign(new THREE.Vector3(p.e, ALT, -p.n), { loop: p.loop }));
    lengths = [0];
    for (let i = 1; i < path.length; i++) lengths.push(lengths[i - 1] + path[i].distanceTo(path[i - 1]));
    total = lengths[lengths.length - 1];
    const geo = new THREE.BufferGeometry().setFromPoints(path);
    line = new THREE.Line(geo, new THREE.LineDashedMaterial({ color: PATH_COLOUR, dashSize: 18, gapSize: 12, transparent: true, opacity: 0.9, depthWrite: false }));
    line.computeLineDistances();
    line.renderOrder = 9;
    group.add(line);
    group.visible = true;
  }

  const p = new THREE.Vector3();
  const dir = new THREE.Vector3();
  let segIndex = 1;
  let pulseT = 0;

  /** Place the drone at a distance along the loop (scene units). */
  function at(dist, camera) {
    if (!total) return;
    const d = ((dist % total) + total) % total;
    let i = 1;
    while (i < lengths.length - 1 && lengths[i] < d) i++;
    segIndex = i;
    const t = (d - lengths[i - 1]) / Math.max(1e-6, lengths[i] - lengths[i - 1]);
    p.lerpVectors(path[i - 1], path[i], t);
    dir.subVectors(path[i], path[i - 1]).normalize();
    body.position.copy(p);
    body.position.y += Math.sin(d * 0.05) * 1.2;
    body.rotation.y = Math.atan2(dir.x, dir.z);
    const ground = Math.max(field.at(p.x, -p.z) * VEX, levelY);
    const h = Math.max(10, p.y - ground);
    const r = h * 0.42;
    cone.position.copy(p);
    cone.scale.set(r, h, r);
    edges.position.copy(p);
    edges.scale.set(r * 0.98, h, r * 0.98);
    edges.rotation.y = body.rotation.y;
    const pulse = reducedMotion ? 1 : 1 + 0.06 * Math.sin(pulseT * 2.4);
    ring.position.set(p.x, ground + 2.5, p.z);
    ring.scale.setScalar(r * pulse);
    ring.material.opacity = reducedMotion ? 0.75 : 0.62 + 0.18 * (0.5 + 0.5 * Math.sin(pulseT * 2.4));
    disc.position.set(p.x, ground + 2.2, p.z);
    disc.scale.setScalar(r);
    const k = camera ? THREE.MathUtils.clamp(camera.position.distanceTo(p) / 1100, 0.8, 4.5) : 1;
    body.scale.setScalar(k);
    labelAnchor.copy(body.position).add(new THREE.Vector3(0, 18 + 16 * k, 0));
    // Progress along the plan, from the real position on the path.
    if (spec.pattern === 'orbit') progress = `Orbit ${(path[i].loop ?? 0) + 1} of ${lanes}`;
    else progress = `Lane ${Math.min(lanes, Math.floor((i - 1) / 2) + 1)} of ${lanes}`;
  }

  let levelY = 0;
  const setLevel = (y) => (levelY = y);

  function update(seconds, camera, reduced = false) {
    reducedMotion = reduced;
    pulseT = seconds;
    at(seconds * SPEED * (spec.speed ?? 1) + (spec.phase ?? 0) * total, camera);
    if (pivotRef && !reduced) { spinProps(pivotRef, Math.max(0, seconds - (lastSpin ?? seconds))); }
    lastSpin = seconds;
  }

  function dispose() {
    disposed = true;
    clearPath();
    owned.forEach((o) => o.dispose?.());
  }

  return {
    group,
    spec,
    hit,
    label,
    setTarget,
    update,
    at,
    setLevel,
    dispose,
    get total() { return total; },
    get progress() { return progress; },
    get position() { return body.position; },
    get heading() { return dir; },
    get segment() { return segIndex; },
  };
}
