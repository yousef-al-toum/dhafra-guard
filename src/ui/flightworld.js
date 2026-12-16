// Flight console 3D view: the simulated aircraft over satellite imagery of Al Mirfa, with a
// chase camera, the flight trail, home pad and geofence. Units are metres: x east, z south, y up.
// Ground: detailed Esri World Imagery tiles loaded live (credited on screen), drawn over the
// local Sentinel-2 mosaic, which stays as the offline fallback.

const SAT = { url: 'assets/media/open/satellite-al-mirfa-s2cloudless-2016.jpg', bbox: [53.4, 24.06, 53.5, 24.13] };
export const FLIGHT_HOME = [53.4535, 24.1233]; // default launch point on the Al Mirfa shore
const SPAN = 5200; // metres of ground shown around home
const SCALE = 11; // the aircraft is drawn larger than life so it reads from the chase camera
const TILE = (z, x, y) => `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`;
export const IMAGERY_CREDIT = 'Imagery: Esri, Maxar, Earthstar Geographics';

/** A ground plane of n x n web-mercator tiles at zoom z around home; tiles paint in as they arrive. */
function tileLayer(THREE, home, z, n, y, order) {
  const [lon, lat] = home;
  const k = 2 ** z, r = (lat * Math.PI) / 180;
  const fx = ((lon + 180) / 360) * k, fy = ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * k;
  const half = Math.floor(n / 2), x0 = Math.floor(fx) - half, y0 = Math.floor(fy) - half;
  const mpp = (156543.03392 * Math.cos(r)) / k, px = n * 256;
  const c = document.createElement('canvas');
  c.width = c.height = px;
  const g = c.getContext('2d');
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0, polygonOffset: true, polygonOffsetFactor: -order, polygonOffsetUnits: -order });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(px * mpp, px * mpp), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set((px / 2 - (fx - x0) * 256) * mpp, y, (px / 2 - (fy - y0) * 256) * mpp);
  mesh.renderOrder = order;
  let got = 0, pending = false;
  for (let i = 0; i < n; i += 1) for (let j = 0; j < n; j += 1) {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      g.drawImage(img, i * 256, j * 256);
      got += 1;
      mat.opacity = 1;
      mat.transparent = got < n * n;
      if (!pending) { pending = true; setTimeout(() => { tex.needsUpdate = true; pending = false; }, 250); }
    };
    img.src = TILE(z, x0 + i, y0 + j);
  }
  return mesh;
}

async function groundTexture(THREE, home) {
  const img = new Image();
  img.src = SAT.url;
  await img.decode();
  const [w0, s0, e0, n0] = SAT.bbox;
  const mLon = 111320 * Math.cos((home[1] * Math.PI) / 180), mLat = 110574;
  const pxX = img.width / ((e0 - w0) * mLon), pxY = img.height / ((n0 - s0) * mLat);
  const cx = ((home[0] - w0) / (e0 - w0)) * img.width, cy = ((n0 - home[1]) / (n0 - s0)) * img.height;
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

export async function createFlightWorld(el, { type = 'mavic3e', fenceM = 1500, home = FLIGHT_HOME } = {}) {
  const [THREE, models] = await Promise.all([import('three'), import('./dronemodels.js')]);
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  el.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#a9cfe0');
  scene.fog = new THREE.Fog('#bcd7e3', 1800, 8000);
  const cam = new THREE.PerspectiveCamera(55, 1, 0.5, 30000);
  scene.add(new THREE.HemisphereLight('#ffffff', '#8a7b5c', 1.5));
  const sun = new THREE.DirectionalLight('#fff4dc', 1.8);
  sun.position.set(300, 700, 200);
  scene.add(sun);

  const ground = new THREE.Mesh(new THREE.PlaneGeometry(SPAN, SPAN, 48, 48), new THREE.MeshBasicMaterial({ map: await groundTexture(THREE, home) }));
  ground.rotation.x = -Math.PI / 2;
  scene.add(ground);
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(40000, 40000), new THREE.MeshBasicMaterial({ color: '#2f5b60' }));
  sea.rotation.x = -Math.PI / 2;
  sea.position.y = -1;
  scene.add(sea);
  scene.add(tileLayer(THREE, home, 15, 9, 0.05, 1)); // about 10 km across
  scene.add(tileLayer(THREE, home, 17, 11, 0.1, 2)); // about 3 km across, 1 m per pixel
  const credit = document.createElement('small');
  credit.className = 'fc-credit';
  credit.textContent = IMAGERY_CREDIT;
  el.appendChild(credit);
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
  const shadow = flat(new THREE.CircleGeometry(0.12 * SCALE, 28), '#000000', 0.45, 0.35);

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
      shadow.material.opacity = Math.max(0.06, 0.22 - sim.alt / 300);
      if (sim.phase !== 'ground' && (!lastPt || Math.hypot(x - lastPt[0], z - lastPt[2], y - lastPt[1]) > 2.5) && n < MAX) {
        pts.set([x, y, z], n * 3);
        n += 1;
        trailGeo.setDrawRange(0, n);
        trailGeo.attributes.position.needsUpdate = true;
        lastPt = [x, y, z];
      }
      back.set(-Math.sin(yaw), 0, Math.cos(yaw));
      want.set(x, y, z).addScaledVector(back, 7.5 + sim.alt * 0.07).add({ x: 0, y: 2.4 + sim.alt * 0.05, z: 0 });
      want.y = Math.max(want.y, 2);
      if (first) { camPos.copy(want); first = false; } else camPos.lerp(want, Math.min(1, dt * 2.4));
      cam.position.copy(camPos);
      cam.lookAt(x + Math.sin(yaw) * 14, y - 1.2 - sim.alt * 0.05, z - Math.cos(yaw) * 14); // the aircraft sits low in frame, the ground ahead fills the rest
      renderer.render(scene, cam);
    },
    dispose() {
      gone = true;
      ro.disconnect();
      renderer.dispose();
      renderer.domElement.remove();
      credit.remove();
    },
  };
}

/** Street minimap (OpenStreetMap) for the flight console: north up, aircraft centred, with home and trail. */
export function createMiniMap(el, home = FLIGHT_HOME) {
  const W = 360, H = 280, z = 16, k = 2 ** z, r = (home[1] * Math.PI) / 180;
  const hx = ((home[0] + 180) / 360) * k * 256, hy = ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * k * 256;
  const mpp = (156543.03392 * Math.cos(r)) / k;
  const cv = document.createElement('canvas');
  cv.className = 'fc-mini';
  cv.width = W;
  cv.height = H;
  cv.setAttribute('role', 'img');
  cv.setAttribute('aria-label', 'Street map around the aircraft');
  el.appendChild(cv);
  const g = cv.getContext('2d');
  const tiles = new Map();
  const tile = (x, y) => {
    const key = `${x}/${y}`;
    if (!tiles.has(key)) { const img = new Image(); img.src = `https://tile.openstreetmap.org/${z}/${x}/${y}.png`; tiles.set(key, img); }
    return tiles.get(key);
  };
  let t = 1;
  return {
    update(sim, dt) {
      t += dt;
      if (t < 0.2) return;
      t = 0;
      const gx = hx + sim.e / mpp, gy = hy - sim.n / mpp, left = gx - W / 2, top = gy - H / 2;
      g.fillStyle = '#f2efe9';
      g.fillRect(0, 0, W, H);
      for (let x = Math.floor(left / 256); x <= Math.floor((left + W) / 256); x += 1) {
        for (let y = Math.floor(top / 256); y <= Math.floor((top + H) / 256); y += 1) {
          const img = tile(x, y);
          if (img.complete && img.naturalWidth) g.drawImage(img, x * 256 - left, y * 256 - top);
        }
      }
      const P = ([e, n]) => [hx + e / mpp - left, hy - n / mpp - top];
      if (sim.trail?.length > 1) {
        g.beginPath();
        sim.trail.forEach((p, i) => { const [x, y] = P(p); if (i) g.lineTo(x, y); else g.moveTo(x, y); });
        g.strokeStyle = '#E0A100';
        g.lineWidth = 3;
        g.stroke();
      }
      const [px, py] = P([0, 0]);
      g.fillStyle = '#155A43';
      g.beginPath(); g.arc(px, py, 8, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#fff'; g.font = '700 10px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('H', px, py + 0.5);
      g.save();
      g.translate(W / 2, H / 2);
      g.rotate((sim.yaw * Math.PI) / 180);
      g.beginPath(); g.moveTo(0, -15); g.lineTo(10, 11); g.lineTo(0, 5); g.lineTo(-10, 11); g.closePath();
      g.fillStyle = '#006588'; g.strokeStyle = '#fff'; g.lineWidth = 2.5; g.fill(); g.stroke();
      g.restore();
      g.fillStyle = 'rgba(255,255,255,.8)'; g.fillRect(W - 128, H - 18, 128, 18);
      g.fillStyle = '#333'; g.font = '500 11px sans-serif'; g.textAlign = 'right'; g.fillText('© OpenStreetMap', W - 6, H - 9);
      g.fillStyle = 'rgba(255,255,255,.85)'; g.fillRect(6, 6, 20, 20);
      g.fillStyle = '#155A43'; g.font = '700 12px sans-serif'; g.textAlign = 'center'; g.fillText('N', 16, 16.5);
    },
    dispose() { cv.remove(); },
  };
}
