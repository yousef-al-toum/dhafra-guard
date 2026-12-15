// Camera presets and a small eased tween between them.

import * as THREE from 'three';
import { toLocal } from './geo.js';

const at = (lonLat, y = 0) => {
  const { e, n } = toLocal(lonLat);
  return new THREE.Vector3(e, y, -n);
};

// Each view looks north toward the sea from the land side. Targets follow the
// zone centres in the live state (fallbacks are the fixture centres), nudged
// toward the real coastline when a zone sits well inland.
export function presets(state, shoreDistance) {
  const centre = (id, fallback) => state?.zones?.find((z) => z.id === id)?.centre ?? fallback;
  const toward = (lonLat, y, nudge) => {
    const v = at(lonLat, y);
    const s = shoreDistance ? shoreDistance(v.x, -v.z) : 0;
    if (s > 400) v.add(nudge.clone().multiplyScalar(Math.min(1, (s - 200) / 2000)));
    return v;
  };
  const beach = toward(centre('zn_mirfa_public_beach', [53.4433, 24.1006]), 10, new THREE.Vector3(0, 0, -750));
  const flats = toward(centre('zn_mirfa_east_flats', [53.4688, 24.0921]), 4, new THREE.Vector3(600, 0, -700));
  const corniche = toward(centre('zn_mirfa_corniche_west', [53.4302, 24.0968]), 20, new THREE.Vector3(0, 0, -750));
  return {
    overview: { label: 'Overview', target: new THREE.Vector3(1100, 0, -1500), offset: new THREE.Vector3(-560, 3000, 5100) },
    beach: { label: 'Public beach', target: beach, offset: new THREE.Vector3(380, 1150, 2150) },
    flats: { label: 'East flats', target: flats, offset: new THREE.Vector3(-520, 1100, 1700) },
    corniche: { label: 'Corniche', target: corniche, offset: new THREE.Vector3(700, 1150, 2150) },
  };
}

const easeInOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

export function createFlyer(camera, controls) {
  let tween = null;
  function flyTo(view, { instant = false, duration = 1.5 } = {}) {
    const toPos = view.target.clone().add(view.offset);
    const toTarget = view.target.clone();
    if (instant) {
      tween = null;
      camera.position.copy(toPos);
      controls.target.copy(toTarget);
      controls.update();
      return;
    }
    tween = {
      fromPos: camera.position.clone(),
      fromTarget: controls.target.clone(),
      toPos,
      toTarget,
      t: 0,
      duration,
    };
  }
  /** Advance; returns true while moving. */
  function step(dt) {
    if (!tween) return false;
    tween.t = Math.min(1, tween.t + dt / tween.duration);
    const k = easeInOutCubic(tween.t);
    camera.position.lerpVectors(tween.fromPos, tween.toPos, k);
    // Lift the arc a little so long moves feel like a gentle crane shot.
    camera.position.y += Math.sin(k * Math.PI) * tween.fromPos.distanceTo(tween.toPos) * 0.08;
    controls.target.lerpVectors(tween.fromTarget, tween.toTarget, k);
    controls.update();
    if (tween.t >= 1) tween = null;
    return true;
  }
  const cancel = () => (tween = null);
  return { flyTo, step, cancel, get busy() { return !!tween; } };
}
