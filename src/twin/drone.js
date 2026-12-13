// Planned drone survey: a lawnmower pattern over the public beach footprint.
// This is a planned path for illustration, not live telemetry.

import * as THREE from 'three';
import { ZONE_SHAPES } from './zones.js';
import { toLocal, VEX } from './geo.js';
import { GLTFLoader } from '../../vendor/three/loaders/GLTFLoader.js';

const MODEL_URL = 'assets/models/drone.glb'; // quadcopter model, see docs/DATA_PROVENANCE.md
const SPAN = 38; // rotor-to-rotor span in scene units

const ALT = 150; // scene units above the datum
const SPEED = 55; // scene units per second along the path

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

export function createDrone({ field, labels }) {
  const group = new THREE.Group();
  group.name = 'drone';
  const owned = [];
  const track = (x) => (owned.push(x), x);
  let path = [];
  let lengths = [];
  let total = 0;
  let line = null;
  let pathLabel = null;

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
  const lamp = new THREE.Mesh(track(new THREE.SphereGeometry(2.4, 12, 8)), track(new THREE.MeshBasicMaterial({ color: '#C49A4A' })));
  lamp.position.set(0, -2.6, 7);
  body.add(lamp);
  group.add(body);

  // Swap the simple placeholder for the textured model once it has loaded.
  // If loading fails the placeholder stays, so the twin still works.
  const placeholder = [...body.children];
  let disposed = false;
  new GLTFLoader().load(MODEL_URL, (gltf) => {
    if (disposed) return;
    const model = gltf.scene;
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
      owned.push(o.geometry, m, ...Object.values(m ?? {}).filter((v) => v?.isTexture));
    });
    const pivot = new THREE.Group();
    pivot.add(model);
    const fill = new THREE.PointLight('#ffffff', 2.2, SPAN * 6, 1.4);
    fill.position.set(0, SPAN, SPAN * 0.6);
    pivot.add(fill);
    placeholder.forEach((c) => (c.visible = false));
    lamp.visible = true; // keep the small status light under the nose
    body.add(pivot);
  }, undefined, () => { /* keep the placeholder */ });

  // Scan footprint cone (apex at the drone) and a soft ring on the ground.
  const coneGeo = track(new THREE.ConeGeometry(1, 1, 40, 1, true));
  coneGeo.translate(0, -0.5, 0); // apex at the origin, base one unit below
  const cone = new THREE.Mesh(coneGeo, track(new THREE.MeshBasicMaterial({ color: '#3FA7B5', transparent: true, opacity: 0.11, depthWrite: false, side: THREE.DoubleSide })));
  cone.renderOrder = 5;
  group.add(cone);
  const ring = new THREE.Mesh(track(new THREE.RingGeometry(0.82, 1, 48).rotateX(-Math.PI / 2)), track(new THREE.MeshBasicMaterial({ color: '#0F6E7E', transparent: true, opacity: 0.4, depthWrite: false })));
  ring.renderOrder = 5;
  group.add(ring);

  function setZone(zone) {
    if (line) {
      group.remove(line);
      line.geometry.dispose();
      line.material.dispose();
      line = null;
    }
    if (pathLabel) {
      labels.clear('drone');
      pathLabel = null;
    }
    if (!zone) {
      path = [];
      total = 0;
      group.visible = false;
      return;
    }
    path = lawnmower(zone).map((p) => new THREE.Vector3(p.e, ALT, -p.n));
    lengths = [0];
    for (let i = 1; i < path.length; i++) lengths.push(lengths[i - 1] + path[i].distanceTo(path[i - 1]));
    total = lengths[lengths.length - 1];
    const geo = new THREE.BufferGeometry().setFromPoints(path);
    line = new THREE.Line(geo, new THREE.LineDashedMaterial({ color: '#0F4433', dashSize: 18, gapSize: 12, transparent: true, opacity: 0.7 }));
    line.computeLineDistances();
    line.renderOrder = 6;
    group.add(line);
    const el = document.createElement('div');
    el.className = 'tw-plan';
    el.textContent = 'Planned survey path';
    pathLabel = labels.add({ el, anchor: path[path.length - 2].clone().setY(ALT + 10), layer: 'drone' });
  }

  const p = new THREE.Vector3();
  const dir = new THREE.Vector3();

  /** Place the drone at a distance along the loop (scene units). */
  function at(dist, camera) {
    if (!total) return;
    const d = ((dist % total) + total) % total;
    let i = 1;
    while (i < lengths.length - 1 && lengths[i] < d) i++;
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
    ring.position.set(p.x, ground + 2, p.z);
    ring.scale.setScalar(r);
    if (camera) body.scale.setScalar(THREE.MathUtils.clamp(camera.position.distanceTo(p) / 1600, 0.6, 3));
  }

  let levelY = 0;
  const setLevel = (y) => (levelY = y);

  function update(seconds, camera) {
    at(seconds * SPEED, camera);
  }

  function dispose() {
    disposed = true;
    setZone(null);
    owned.forEach((o) => o.dispose?.());
  }

  return { group, setZone, update, at, setLevel, dispose, get total() { return total; } };
}
