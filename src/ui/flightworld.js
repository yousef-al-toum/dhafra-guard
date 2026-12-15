// Flight console 3D view: the simulated aircraft over Sentinel-2 imagery of Al Mirfa, with a
// chase camera, the flight trail, home pad and geofence. Units are metres: x east, z south, y up.

const SAT = { url: 'assets/media/open/satellite-al-mirfa-s2cloudless-2016.jpg', bbox: [53.4, 24.06, 53.5, 24.13] };
export const FLIGHT_HOME = [53.452, 24.1235]; // launch point on the Al Mirfa shore, sea to the north
const SPAN = 5200; // metres of ground shown around home
const SCALE = 22; // the aircraft is drawn larger than life so it reads from the chase camera

async function groundTexture(THREE) {
  const img = new Image();
  img.src = SAT.url;
  await img.decode();
  const [w0, s0, e0, n0] = SAT.bbox;
  const mLon = 111320 * Math.cos((FLIGHT_HOME[1] * Math.PI) / 180), mLat = 110574;
  const pxX = img.width / ((e0 - w0) * mLon), pxY = img.height / ((n0 - s0) * mLat);
  const cx = ((FLIGHT_HOME[0] - w0) / (e0 - w0)) * img.width, cy = ((n0 - FLIGHT_HOME[1]) / (n0 - s0)) * img.height;
  const sw = SPAN * pxX, sh = SPAN * pxY;
  const c = document.createElement('canvas');
  c.width = c.height = 2048;
  const g = c.getContext('2d');
  g.fillStyle = '#2f5b60'; // open water beyond the image edge
  g.fillRect(0, 0, 2048, 2048);
  g.filter = 'contrast(1.3) saturate(1.05) brightness(.9)'; // the 2016 mosaic is pale over sand
  g.drawImage(img, cx - sw / 2, cy - sh / 2, sw, sh, 0, 0, 2048, 2048);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export async function createFlightWorld(el, { type = 'mavic3e', fenceM = 1500 } = {}) {
  const [THREE, models] = await Promise.all([import('three'), import('./dronemodels.js')]);
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  el.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#a9cfe0');
  scene.fog = new THREE.Fog('#bcd7e3', 2600, 9000);
  const cam = new THREE.PerspectiveCamera(55, 1, 0.5, 30000);
  scene.add(new THREE.HemisphereLight('#ffffff', '#8a7b5c', 1.5));
  const sun = new THREE.DirectionalLight('#fff4dc', 1.8);
  sun.position.set(300, 700, 200);
  scene.add(sun);

  const ground = new THREE.Mesh(new THREE.PlaneGeometry(SPAN, SPAN, 48, 48), new THREE.MeshBasicMaterial({ map: await groundTexture(THREE) }));
  ground.rotation.x = -Math.PI / 2;
  scene.add(ground);
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(40000, 40000), new THREE.MeshBasicMaterial({ color: '#2f5b60' }));
  sea.rotation.x = -Math.PI / 2;
  sea.position.y = -1;
  scene.add(sea);
  const flat = (geo, color, y, opacity = 1) => {
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, transparent: opacity < 1, opacity, side: THREE.DoubleSide, depthWrite: false }));
    m.rotation.x = -Math.PI / 2;
    m.position.y = y;
    scene.add(m);
    return m;
  };
  flat(new THREE.RingGeometry(fenceM - 4, fenceM + 4, 160), '#ff6b5a', 0.6, 0.85); // geofence
  flat(new THREE.CircleGeometry(5, 40), '#155A43', 0.3); // home pad
  flat(new THREE.RingGeometry(5, 6.2, 40), '#ffffff', 0.35);
  const shadow = flat(new THREE.CircleGeometry(4, 28), '#000000', 0.45, 0.35);

  const drone = await models.loadDrone(THREE, type);
  drone.scale.setScalar(SCALE);
  scene.add(drone);

  const MAX = 4000, pts = new Float32Array(MAX * 3);
  const trailGeo = new THREE.BufferGeometry();
  trailGeo.setAttribute('position', new THREE.BufferAttribute(pts, 3));
  trailGeo.setDrawRange(0, 0);
  scene.add(new THREE.Line(trailGeo, new THREE.LineBasicMaterial({ color: '#ffcf4d' })));
  let n = 0, lastPt = null;

  const camPos = new THREE.Vector3(), want = new THREE.Vector3(), back = new THREE.Vector3();
  let first = true, gone = false;
  const resize = () => {
    const w = el.clientWidth, h = el.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    cam.aspect = w / h;
    cam.updateProjectionMatrix();
  };
  const ro = new ResizeObserver(resize);
  ro.observe(el);
  resize();

  return {
    /** sim: { e, n, alt, yaw (deg, compass), phase }; tilt: { pitch, roll } in -1..1 from the sticks. */
    update(sim, dt, tilt = { pitch: 0, roll: 0 }) {
      if (gone) return;
      const x = sim.e, z = -sim.n, y = sim.alt + 0.18 * SCALE;
      const yaw = (sim.yaw * Math.PI) / 180;
      drone.position.set(x, y, z);
      drone.rotation.set(0, Math.PI - yaw, 0);
      drone.rotateX(tilt.pitch * 0.22);
      drone.rotateZ(-tilt.roll * 0.22);
      models.spinProps(drone, dt, sim.phase === 'ground' ? 0 : 70);
      shadow.position.set(x, 0.45, z);
      shadow.material.opacity = Math.max(0.08, 0.35 - sim.alt / 260);
      if (sim.phase !== 'ground' && (!lastPt || Math.hypot(x - lastPt[0], z - lastPt[2], y - lastPt[1]) > 2.5) && n < MAX) {
        pts.set([x, y, z], n * 3);
        n += 1;
        trailGeo.setDrawRange(0, n);
        trailGeo.attributes.position.needsUpdate = true;
        lastPt = [x, y, z];
      }
      back.set(-Math.sin(yaw), 0, Math.cos(yaw));
      want.set(x, y, z).addScaledVector(back, 70 + sim.alt * 0.5).add({ x: 0, y: 34 + sim.alt * 0.45, z: 0 });
      want.y = Math.max(want.y, 4);
      if (first) { camPos.copy(want); first = false; } else camPos.lerp(want, Math.min(1, dt * 2.4));
      cam.position.copy(camPos);
      cam.lookAt(x + Math.sin(yaw) * 90, y * 0.75, z - Math.cos(yaw) * 90); // look a little ahead of the aircraft
      renderer.render(scene, cam);
    },
    dispose() {
      gone = true;
      ro.disconnect();
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
