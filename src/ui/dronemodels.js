// Code-built 3D models of the fleet's aircraft: DJI Mini 4 Pro and the Mavic 3
// Enterprise family (3E, 3T, 3M). Our own geometry, modelled on public product
// dimensions; no DJI files are used, so the repo stays free of third-party assets.
// Units are metres, +z is the nose, +y is up. Spinning props carry userData.prop.

/** Public dimensions (mm, unfolded, without props) and the parts that tell the models apart. */
export const MODEL_SHAPES = {
  mini4pro: { body: [94, 64, 148], span: [373, 298], shell: '#D9DCDA', trim: '#2A2E2D', arms: 'mini', cams: ['rgb'], prop: 0.152 },
  mini3: { body: [94, 64, 148], span: [373, 298], shell: '#D9DCDA', trim: '#2A2E2D', arms: 'mini', cams: ['rgb'], prop: 0.152 },
  mavic3e: { body: [100, 92, 222], span: [283, 347], shell: '#3A3E40', trim: '#16191A', arms: 'mavic', cams: ['wide', 'tele'], rtk: true, prop: 0.239 },
  mavic3t: { body: [100, 92, 222], span: [283, 347], shell: '#3A3E40', trim: '#16191A', arms: 'mavic', cams: ['wide', 'tele', 'thermal'], prop: 0.239 },
  mavic3m: { body: [100, 92, 222], span: [283, 347], shell: '#3A3E40', trim: '#16191A', arms: 'mavic', cams: ['rgb', 'ms', 'ms', 'ms', 'ms'], sunSensor: true, rtk: true, prop: 0.239 },
};

const mm = (v) => v / 1000;

/** Returns a THREE.Group of the aircraft, centred, about 0.3 to 0.38 m across. */
export function buildDrone(THREE, key = 'mavic3e') {
  const s = MODEL_SHAPES[key] ?? MODEL_SHAPES.mavic3e;
  const g = new THREE.Group();
  g.name = `drone-${key}`;
  const mat = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.15, ...o });
  const shell = mat(s.shell, { roughness: 0.45 });
  const trim = mat(s.trim, { roughness: 0.6 });
  const glass = mat('#0B1016', { roughness: 0.08, metalness: 0.6 });
  const metal = mat('#8C9196', { roughness: 0.3, metalness: 0.8 });
  const add = (geo, m, x = 0, y = 0, z = 0, parent = g) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); parent.add(o); return o; };

  const [bw, bh, bl] = s.body.map(mm);
  // Body: a long rounded hull, a lighter top shell and a darker belly.
  const hull = add(new THREE.CapsuleGeometry(0.5, 1, 8, 24), shell);
  hull.rotation.x = Math.PI / 2;
  hull.scale.set(bw, bl / 2, bh);
  const belly = add(new THREE.CapsuleGeometry(0.5, 1, 6, 20), trim, 0, -bh * 0.18, -bl * 0.02);
  belly.rotation.x = Math.PI / 2;
  belly.scale.set(bw * 0.9, bl * 0.44, bh * 0.7);
  const ridge = add(new THREE.BoxGeometry(bw * 0.42, bh * 0.08, bl * 0.5), trim, 0, bh * 0.47, -bl * 0.08);
  ridge.rotation.x = -0.05;
  // Forward vision sensors (pair of dark eyes on the nose) and rear pair.
  for (const sx of [-1, 1]) {
    const eye = add(new THREE.CircleGeometry(mm(6), 16), glass, sx * bw * 0.22, bh * 0.12, bl * 0.5 + mm(1));
    eye.rotation.y = 0;
    const back = add(new THREE.CircleGeometry(mm(5), 16), glass, sx * bw * 0.2, bh * 0.1, -bl * 0.5 - mm(1));
    back.rotation.y = Math.PI;
  }
  // Battery seam and status lights on the tail.
  add(new THREE.BoxGeometry(bw * 0.86, mm(2), bl * 0.36), trim, 0, bh * 0.36, -bl * 0.2);
  for (const sx of [-1, 1]) add(new THREE.BoxGeometry(mm(4), mm(3), mm(6)), mat('#7CE3A2', { emissive: '#2FBF71', emissiveIntensity: 0.6 }), sx * mm(10), bh * 0.3, -bl * 0.5);

  // Gimbal and cameras under the nose.
  const gim = new THREE.Group();
  gim.position.set(0, -bh * 0.18, bl * 0.5 + mm(s.arms === 'mini' ? 10 : 18));
  g.add(gim);
  const camW = mm(s.arms === 'mini' ? 30 : s.cams.length > 2 ? 62 : 52);
  const camH = mm(s.arms === 'mini' ? 26 : 40);
  add(new THREE.BoxGeometry(mm(8), camH * 0.7, mm(14)), metal, -camW / 2 - mm(4), 0, -mm(6), gim);
  const head = add(new THREE.BoxGeometry(camW, camH, mm(s.arms === 'mini' ? 26 : 40)), trim, 0, 0, 0, gim);
  head.geometry.translate(0, 0, 0);
  const face = camH * 0.5;
  const lens = (r, x, y, colour = '#0B1016', ring = '#5A6066') => {
    add(new THREE.CylinderGeometry(r * 1.25, r * 1.25, mm(3), 24), mat(ring, { metalness: 0.7, roughness: 0.3 }), x, y, mm(s.arms === 'mini' ? 13 : 20) + mm(1.5), gim).rotation.x = Math.PI / 2;
    add(new THREE.CircleGeometry(r, 24), mat(colour, { roughness: 0.05, metalness: 0.7 }), x, y, mm(s.arms === 'mini' ? 13 : 20) + mm(3.2), gim);
  };
  if (s.cams.length === 1) lens(mm(9), 0, 0);
  else if (s.cams.includes('ms')) { lens(mm(8), 0, mm(6)); [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([x, y], i) => lens(mm(4), x * mm(20), (y < 0 ? -1 : 1) * mm(10) - (y < 0 ? mm(2) : -mm(2)), i % 2 ? '#1D2A3A' : '#2A1D3A', '#4C5157')); }
  else s.cams.forEach((c, i, all) => lens(mm(c === 'wide' ? 10 : 7), (i - (all.length - 1) / 2) * mm(19), 0, c === 'thermal' ? '#2B2416' : '#0B1016'));
  void face;

  // Arms, motors and props. Mavic arms fold to sit lower at the rear; the Mini's arms are slim.
  const [spanW, spanL] = s.span.map(mm);
  const corners = [[1, 1], [-1, 1], [1, -1], [-1, -1]];
  for (const [sx, sz] of corners) {
    const mx = sx * spanW / 2, mz = sz * spanL / 2;
    const my = sz > 0 ? bh * 0.12 : (s.arms === 'mavic' ? -bh * 0.02 : bh * 0.06);
    const from = new THREE.Vector3(sx * bw * 0.32, sz > 0 ? bh * 0.05 : 0, sz * bl * 0.28);
    const to = new THREE.Vector3(mx, my, mz);
    const len = from.distanceTo(to);
    const armGeo = s.arms === 'mini' ? new THREE.BoxGeometry(mm(12), mm(9), len) : new THREE.BoxGeometry(mm(17), mm(13), len);
    const arm = add(armGeo, sz > 0 || s.arms === 'mini' ? shell : trim);
    arm.position.copy(from).lerp(to, 0.5);
    arm.lookAt(to);
    // Motor can and hub.
    const motorR = mm(s.arms === 'mini' ? 11 : 15);
    add(new THREE.CylinderGeometry(motorR, motorR * 1.08, mm(s.arms === 'mini' ? 14 : 20), 24), trim, mx, my + mm(4), mz);
    add(new THREE.CylinderGeometry(motorR * 0.55, motorR * 0.55, mm(4), 16), metal, mx, my + mm(13), mz);
    // Front arms carry landing legs with antennas; the Mavic has rear legs too.
    if (sz > 0 || s.arms === 'mavic') {
      const leg = add(new THREE.BoxGeometry(mm(6), mm(s.arms === 'mini' ? 26 : 38), mm(10)), trim, mx * 0.96, my - mm(s.arms === 'mini' ? 16 : 22), mz * 0.97);
      leg.rotation.z = sx * 0.12;
    }
    // Navigation lights: green on the right front, red on the left front.
    if (sz > 0) add(new THREE.SphereGeometry(mm(3.5), 10, 8), mat(sx > 0 ? '#3FE08A' : '#FF4A4A', { emissive: sx > 0 ? '#1FAF5F' : '#C21F1F', emissiveIntensity: 0.9 }), mx, my - mm(4), mz + motorR);
    // Two-blade prop, swept, spinning about y.
    const prop = new THREE.Group();
    prop.position.set(mx, my + mm(16), mz);
    prop.userData.prop = sx * sz > 0 ? 1 : -1;
    const bladeMat = mat('#22272A', { roughness: 0.4, transparent: true, opacity: 0.92 });
    for (const k of [0, 1]) {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(s.prop / 2, mm(1.6), mm(s.arms === 'mini' ? 13 : 17)), bladeMat);
      blade.geometry.translate(s.prop / 4, 0, 0);
      blade.rotation.y = k * Math.PI;
      blade.rotation.x = (k ? -1 : 1) * 0.12;
      prop.add(blade);
    }
    g.add(prop);
  }
  // Enterprise top modules: RTK puck (3E, 3M) and the 3M's sunlight sensor.
  if (s.rtk) {
    add(new THREE.CylinderGeometry(mm(26), mm(28), mm(14), 28), mat('#E9ECEB', { roughness: 0.35 }), 0, bh * 0.56, -bl * 0.02);
    add(new THREE.CylinderGeometry(mm(8), mm(8), mm(10), 12), trim, 0, bh * 0.47, -bl * 0.02);
  }
  if (s.sunSensor) add(new THREE.CylinderGeometry(mm(14), mm(14), mm(5), 24), mat('#F4F1E6', { roughness: 0.2, emissive: '#CFC7A6', emissiveIntensity: 0.15 }), 0, bh * 0.56 + mm(14), -bl * 0.25);
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  const decal = emblemDecal(THREE, bw, bh, bl);
  if (decal) g.add(decal);
  return g;
}

// Digital livery only: a small Dhafra Guard emblem on the upper shell, ahead of the
// GPS/RTK module, clear of sensors, lights and props (docs/VISUAL_IDENTITY.md).
// The decal is a thin mesh that follows the curve of the hull, so it never floats.
let emblemTex = null;
function emblemDecal(THREE, bw, bh, bl) {
  if (typeof document === 'undefined') return null; // no textures outside a browser (tests)
  if (!emblemTex) {
    // White-backed sticker (the guide's option for dark shells): rounded white patch, emblem inside.
    const c = document.createElement('canvas');
    c.width = 300; c.height = 335;
    emblemTex = new THREE.CanvasTexture(c);
    emblemTex.colorSpace = THREE.SRGBColorSpace;
    emblemTex.anisotropy = 4;
    const img = new Image();
    img.onload = () => {
      const x = c.getContext('2d');
      x.fillStyle = '#fff';
      x.beginPath(); x.roundRect(0, 0, c.width, c.height, 46); x.fill();
      x.drawImage(img, 30, 30, c.width - 60, c.height - 60);
      emblemTex.needsUpdate = true;
    };
    img.src = 'assets/brand/kit/emblem-transparent.png';
  }
  const w = Math.min(bw * 0.4, 0.042), h = w * (670 / 600), zc = bl * 0.27;
  const geo = new THREE.PlaneGeometry(w, h, 12, 12);
  geo.rotateX(-Math.PI / 2);
  geo.rotateY(Math.PI); // top of the emblem points to the nose
  const pos = geo.attributes.position;
  const cap = bl / 4;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i) + zc;
    const k = 1 - (2 * x / bw) ** 2 - (Math.max(0, Math.abs(z) - cap) / cap) ** 2;
    pos.setXYZ(i, x, (bh / 2) * Math.sqrt(Math.max(0, k)) + 0.0004, z);
  }
  geo.computeVertexNormals();
  const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: emblemTex, transparent: true, alphaTest: 0.05, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, roughness: 0.5 }));
  m.name = 'dg-emblem-decal';
  m.renderOrder = 2;
  return m;
}

/** Spins props marked by buildDrone; call each frame with elapsed seconds. */
export function spinProps(group, dt, rate = 60) {
  group.traverse((o) => { if (o.userData?.prop) o.rotation.y += o.userData.prop * rate * dt; });
}

// Real aircraft models: DJI's own product-page GLBs (see docs/DATA_PROVENANCE.md and
// assets/models/dji/NOTICE.md). The Mavic 3E, 3T and 3M share the Mavic 3 airframe, so they
// use the Mavic 3 model. buildDrone stays as the fallback when a file can't load.
const GLB = { mavic3e: 'mavic-3', mavic3t: 'mavic-3', mavic3m: 'mavic-3', mini4pro: 'mini-4-pro', mini3: 'mini-3' };
const FIT = { 'mavic-3': { span: 0.40, yaw: 0 }, 'mini-4-pro': { span: 0.32, yaw: Math.PI }, 'mini-3': { span: 0.30, yaw: Math.PI } };
const scenes = new Map();
let loader = null;

/** Loads the real model for an aircraft type, in metres with the nose on +z. Falls back to buildDrone. */
export async function loadDrone(THREE, key = 'mavic3e') {
  const file = GLB[key];
  if (!file || typeof document === 'undefined') return buildDrone(THREE, key);
  try {
    if (!loader) {
      const [{ GLTFLoader }, { DRACOLoader }] = await Promise.all([import('../../vendor/three/loaders/GLTFLoader.js'), import('../../vendor/three/loaders/DRACOLoader.js')]);
      loader = new GLTFLoader().setDRACOLoader(new DRACOLoader().setDecoderPath('vendor/three/libs/draco/'));
    }
    if (!scenes.has(file)) scenes.set(file, loader.loadAsync(`assets/models/dji/${file}.glb`).then((g) => g.scene));
    const src = (await scenes.get(file)).clone(true);
    const fit = FIT[file];
    const box = new THREE.Box3().setFromObject(src);
    const size = box.getSize(new THREE.Vector3()), centre = box.getCenter(new THREE.Vector3());
    const k = fit.span / Math.max(size.x, size.z);
    src.scale.multiplyScalar(k);
    src.position.sub(centre.multiplyScalar(k));
    const g = new THREE.Group();
    g.name = `drone-${key}`;
    const yaw = new THREE.Group();
    yaw.rotation.y = fit.yaw;
    yaw.add(src);
    g.add(yaw);
    g.userData.real = true;
    g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    return g;
  } catch (e) {
    console.warn('Drone model fallback', key, e);
    return buildDrone(THREE, key);
  }
}
