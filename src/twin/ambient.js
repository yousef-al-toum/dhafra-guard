// Quiet ambient life: a few boats offshore, boats in the marinas and birds
// over the wetland.
// Decorative only; these are not tracked vessels or wildlife counts.

import * as THREE from 'three';
import { MODEL_DIR, loadModelParts, modelMaterial } from './props.js';

const BOAT_URL = `${MODEL_DIR}boat.glb`; // "Boat" by Pixel, CC BY 3.0, via Poly Pizza
const BOAT_LENGTH = 8; // metres, bow to stern
const BOAT_BOW = -1; // the model's bow (the narrower end) points along -z, as the code boats do; 1 would turn it round

/** Boat hull: pointed bow at -z, square stern at +z, with a gentle sheer. */
function boatHull() {
  const L = 26;
  const W = 8;
  const shape = [];
  const steps = 10;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps; // 0 at the stern, 1 at the bow
    const half = W / 2 * (t < 0.55 ? 1 : Math.cos(((t - 0.55) / 0.45) * Math.PI / 2) ** 0.8);
    shape.push([L / 2 - t * L, Math.max(0.2, half)]);
  }
  const pos = [];
  const deck = 2.6;
  const keel = 0;
  for (let i = 0; i < steps; i++) {
    const [z0, w0] = shape[i];
    const [z1, w1] = shape[i + 1];
    const rise0 = deck + (i / steps) ** 2 * 1.2;
    const rise1 = deck + ((i + 1) / steps) ** 2 * 1.2;
    for (const s of [-1, 1]) {
      // Side panel, from the chine down to the keel line.
      pos.push(s * w0, rise0, z0, s * w1, rise1, z1, s * w0 * 0.55, keel, z0);
      pos.push(s * w1, rise1, z1, s * w1 * 0.55, keel, z1, s * w0 * 0.55, keel, z0);
      // Bottom.
      pos.push(s * w0 * 0.55, keel, z0, s * w1 * 0.55, keel, z1, 0, keel - 0.6, z0);
      pos.push(s * w1 * 0.55, keel, z1, 0, keel - 0.6, z1, 0, keel - 0.6, z0);
      // Deck.
      pos.push(0, rise0 - 0.2, z0, s * w1, rise1, z1, s * w0, rise0, z0);
      pos.push(0, rise0 - 0.2, z0, 0, rise1 - 0.2, z1, s * w1, rise1, z1);
    }
  }
  // Transom.
  const [zs, ws] = shape[0];
  pos.push(-ws, deck, zs, ws, deck, zs, -ws * 0.55, keel, zs, ws, deck, zs, ws * 0.55, keel, zs, -ws * 0.55, keel, zs);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

/**
 * seaAt(e, n): true where the point is open water (used to keep boats at sea).
 * moorings: [{ e, n, yaw }] for boats tied up in the marinas.
 */
export function createAmbient({ seaAt = null, moorings = [], birdCentre = [2400, 450] } = {}) {
  const group = new THREE.Group();
  group.name = 'ambient';
  const owned = [];
  const track = (x) => (owned.push(x), x);

  // Boats: a shaped hull (pointed bow, square stern), cabin and a soft wake.
  const hullGeo = track(boatHull());
  const cabinGeo = track(new THREE.BoxGeometry(5.6, 3.6, 7));
  cabinGeo.translate(0, 4.6, -1.5);
  const hullMat = track(new THREE.MeshStandardMaterial({ color: '#F4F2EC', roughness: 0.45, envMapIntensity: 0.8 }));
  const trimMat = track(new THREE.MeshStandardMaterial({ color: '#1D6F86', roughness: 0.5 }));
  const cabinMat = track(new THREE.MeshStandardMaterial({ color: '#EDEBE4', roughness: 0.4 }));
  const wakeGeo = track(new THREE.PlaneGeometry(10, 110).rotateX(-Math.PI / 2).translate(0, 0.4, 66));
  const wakeMat = track(new THREE.MeshBasicMaterial({ color: '#FFFFFF', transparent: true, opacity: 0.22, depthWrite: false }));
  const stripeGeo = track(new THREE.BoxGeometry(6.4, 0.5, 20).translate(0, 2.3, 1));
  // Candidate routes at sea (local metres east / north). A route is used only
  // if every point along it is clear of the real coastline.
  const candidates = [
    { from: [-5200, 3600], to: [5200, 4600], speed: 7, phase: 0.15 },
    { from: [4200, 3000], to: [-4600, 4200], speed: 5, phase: 0.55 },
    { from: [-2600, 6800], to: [1800, 3500], speed: 6, phase: 0.8 },
    { from: [3600, 1700], to: [6200, 5200], speed: 4, phase: 0.3 },
    { from: [-6200, 2400], to: [-1800, 5600], speed: 5, phase: 0.6 },
  ];
  const routes = candidates.filter((r) => {
    if (!seaAt) return true;
    for (let t = 0; t <= 1; t += 0.05) if (!seaAt(r.from[0] + (r.to[0] - r.from[0]) * t, r.from[1] + (r.to[1] - r.from[1]) * t)) return false;
    return true;
  }).slice(0, 4);
  const boats = routes.map((r) => {
    const g = new THREE.Group();
    const wake = new THREE.Mesh(wakeGeo, wakeMat);
    g.add(new THREE.Mesh(hullGeo, hullMat), new THREE.Mesh(stripeGeo, trimMat), new THREE.Mesh(cabinGeo, cabinMat), wake);
    g.scale.setScalar(1.6);
    group.add(g);
    const a = new THREE.Vector3(r.from[0], 0, -r.from[1]);
    const b = new THREE.Vector3(r.to[0], 0, -r.to[1]);
    g.rotation.y = Math.atan2(b.x - a.x, b.z - a.z) + Math.PI;
    return { g, wake, a, b, len: a.distanceTo(b), ...r };
  });

  // Moored boats in the OSM marinas.
  for (const m of moorings) {
    const g = new THREE.Group();
    g.add(new THREE.Mesh(hullGeo, hullMat), new THREE.Mesh(stripeGeo, trimMat), new THREE.Mesh(cabinGeo, cabinMat));
    g.scale.setScalar(1.3);
    g.position.set(m.e, 0, -m.n);
    g.rotation.y = m.yaw;
    group.add(g);
    boats.push({ g, moored: true, phase: m.e * 0.01 });
  }

  // Model boats: one InstancedMesh per material, driven from the boat groups
  // above (which keep their routes and bobbing). The code meshes stay as the
  // fallback until the model has loaded, or if it fails to.
  let modelMeshes = [];
  let disposed = false;
  const m4 = new THREE.Matrix4();
  const one = new THREE.Vector3(1, 1, 1);
  const ready = boats.length ? loadModelParts(BOAT_URL).then((parts) => {
    if (disposed || !parts) return false;
    const box = new THREE.Box3();
    parts.forEach((pt) => box.union(new THREE.Box3().setFromBufferAttribute(pt.geometry.attributes.position)));
    const size = box.getSize(new THREE.Vector3());
    const centre = box.getCenter(new THREE.Vector3());
    const k = BOAT_LENGTH / size.z;
    // Waterline: about a third of the hull below the surface. The groups sit
    // 0.4 below the water level, so lift by that much.
    const lift = 0.4 - size.y * k * 0.35;
    modelMeshes = parts.map((pt) => {
      const geo = track(pt.geometry.clone());
      geo.translate(-centre.x, -box.min.y, -centre.z);
      if (BOAT_BOW > 0) geo.rotateY(Math.PI);
      geo.scale(k, k, k);
      geo.translate(0, lift, 0);
      const mat = track(modelMaterial(pt.material, { saturation: 0.85, envMapIntensity: 0.7, roughness: 0.6 }));
      const mesh = new THREE.InstancedMesh(geo, mat, boats.length);
      mesh.frustumCulled = false; // instances move across the whole tile
      mesh.name = 'boats-model';
      group.add(mesh);
      return mesh;
    });
    for (const b of boats) {
      b.g.children.forEach((c) => { if (c !== b.wake) c.visible = false; });
      // Shorter, narrower wake for the smaller hull.
      if (b.wake) b.wake.scale.set(0.35, 1, 0.35);
    }
    syncModels();
    return true;
  }) : Promise.resolve(false);

  function syncModels() {
    if (!modelMeshes.length) return;
    boats.forEach((b, i) => {
      m4.compose(b.g.position, b.g.quaternion, one);
      for (const mesh of modelMeshes) mesh.setMatrixAt(i, m4);
    });
    for (const mesh of modelMeshes) mesh.instanceMatrix.needsUpdate = true;
  }

  // Birds: thin chevrons circling over the flats.
  const wing = track(new THREE.BufferGeometry());
  wing.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, -9, 0, -3, -9, 0, -5, 0, 0, 2, 9, 0, -3, 9, 0, -5], 3));
  wing.setIndex([0, 1, 2, 0, 3, 1, 0, 4, 3, 0, 5, 4]);
  wing.computeVertexNormals();
  const birdMat = track(new THREE.MeshBasicMaterial({ color: '#2A3A33', side: THREE.DoubleSide }));
  const birds = Array.from({ length: 9 }, (_, i) => {
    const m = new THREE.Mesh(wing, birdMat);
    group.add(m);
    return { m, r: 180 + (i % 3) * 70, phase: i * 0.7, h: 140 + (i % 4) * 18, cx: birdCentre[0] + (i % 2) * 120, cz: -birdCentre[1] };
  });

  let level = 0;
  const setLevel = (y) => (level = y);

  function update(t) {
    for (const b of boats) {
      if (b.moored) {
        b.g.position.y = level - 0.4 + Math.sin(t * 1.1 + b.phase) * 0.25;
        continue;
      }
      const u = ((t * b.speed) / b.len + b.phase) % 1;
      b.g.position.lerpVectors(b.a, b.b, u);
      b.g.position.y = level - 0.4 + Math.sin(t * 1.3 + b.phase * 9) * 0.6;
    }
    syncModels();
    for (const b of birds) {
      const a = t * 0.12 + b.phase;
      b.m.position.set(b.cx + Math.cos(a) * b.r, b.h + Math.sin(t * 0.7 + b.phase) * 8, b.cz + Math.sin(a) * b.r);
      b.m.rotation.y = -a;
      b.m.scale.set(1.4, 1, 1.4 * (0.6 + 0.4 * Math.abs(Math.sin(t * 6 + b.phase * 3))));
    }
  }

  function dispose() {
    disposed = true;
    owned.forEach((o) => o.dispose?.());
  }

  return { group, update, setLevel, dispose, ready };
}
