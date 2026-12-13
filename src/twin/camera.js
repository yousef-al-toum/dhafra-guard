// Camera presets and a small eased tween between them.

import * as THREE from 'three';
import { toLocal } from './geo.js';

const at = (lonLat, y = 0) => {
  const { e, n } = toLocal(lonLat);
  return new THREE.Vector3(e, y, -n);
};

export function presets() {
  const beach = at([53.4433, 24.1006], 10);
  const flats = at([53.4688, 24.0921], 4);
  const corniche = at([53.4302, 24.0968], 20);
  return {
    overview: { label: 'Overview', target: new THREE.Vector3(0, 0, 120), offset: new THREE.Vector3(-800, 2500, 6300) },
    beach: { label: 'Public beach', target: beach, offset: new THREE.Vector3(420, 820, 1350) },
    flats: { label: 'East flats', target: flats, offset: new THREE.Vector3(-650, 1150, 1500) },
    corniche: { label: 'Corniche', target: corniche, offset: new THREE.Vector3(820, 700, 1050) },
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
