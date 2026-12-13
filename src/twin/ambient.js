// Quiet ambient life: a few boats offshore and birds over the east flats.
// Decorative only; these are not tracked vessels or wildlife counts.

import * as THREE from 'three';

export function createAmbient() {
  const group = new THREE.Group();
  group.name = 'ambient';
  const owned = [];
  const track = (x) => (owned.push(x), x);

  // Boats: small hull plus cabin, drifting along slow straight lines.
  const hullGeo = track(new THREE.BoxGeometry(10, 3, 28));
  hullGeo.translate(0, 1.5, 0);
  const cabinGeo = track(new THREE.BoxGeometry(7, 5, 8));
  cabinGeo.translate(0, 5.5, -3);
  const hullMat = track(new THREE.MeshStandardMaterial({ color: '#F4F2EC', roughness: 0.6 }));
  const cabinMat = track(new THREE.MeshStandardMaterial({ color: '#1D7354', roughness: 0.6 }));
  const wakeGeo = track(new THREE.PlaneGeometry(9, 90).rotateX(-Math.PI / 2).translate(0, 0.4, 55));
  const wakeMat = track(new THREE.MeshBasicMaterial({ color: '#FFFFFF', transparent: true, opacity: 0.28, depthWrite: false }));
  const routes = [
    { from: [-5200, -1500], to: [4800, -2300], speed: 7, phase: 0.15 },
    { from: [3800, -3400], to: [-4200, -2600], speed: 5, phase: 0.55 },
    { from: [-1500, -5200], to: [2600, -900], speed: 6, phase: 0.8 },
  ];
  const boats = routes.map((r) => {
    const g = new THREE.Group();
    g.add(new THREE.Mesh(hullGeo, hullMat), new THREE.Mesh(cabinGeo, cabinMat), new THREE.Mesh(wakeGeo, wakeMat));
    g.scale.setScalar(1.6);
    group.add(g);
    const a = new THREE.Vector3(r.from[0], 0, r.from[1]);
    const b = new THREE.Vector3(r.to[0], 0, r.to[1]);
    g.rotation.y = Math.atan2(b.x - a.x, b.z - a.z) + Math.PI;
    return { g, a, b, len: a.distanceTo(b), ...r };
  });

  // Birds: thin chevrons circling over the flats.
  const wing = track(new THREE.BufferGeometry());
  wing.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, -9, 0, -3, -9, 0, -5, 0, 0, 2, 9, 0, -3, 9, 0, -5], 3));
  wing.setIndex([0, 1, 2, 0, 3, 1, 0, 4, 3, 0, 5, 4]);
  wing.computeVertexNormals();
  const birdMat = track(new THREE.MeshBasicMaterial({ color: '#2A3A33', side: THREE.DoubleSide }));
  const birds = Array.from({ length: 9 }, (_, i) => {
    const m = new THREE.Mesh(wing, birdMat);
    group.add(m);
    return { m, r: 180 + (i % 3) * 70, phase: i * 0.7, h: 140 + (i % 4) * 18, cx: 1950 + (i % 2) * 120, cz: 650 };
  });

  let level = 0;
  const setLevel = (y) => (level = y);

  function update(t) {
    for (const b of boats) {
      const u = ((t * b.speed) / b.len + b.phase) % 1;
      b.g.position.lerpVectors(b.a, b.b, u);
      b.g.position.y = level + Math.sin(t * 1.3 + b.phase * 9) * 0.6;
    }
    for (const b of birds) {
      const a = t * 0.12 + b.phase;
      b.m.position.set(b.cx + Math.cos(a) * b.r, b.h + Math.sin(t * 0.7 + b.phase) * 8, b.cz + Math.sin(a) * b.r);
      b.m.rotation.y = -a;
      b.m.scale.set(1.4, 1, 1.4 * (0.6 + 0.4 * Math.abs(Math.sin(t * 6 + b.phase * 3))));
    }
  }

  function dispose() {
    owned.forEach((o) => o.dispose?.());
  }

  return { group, update, setLevel, dispose };
}
