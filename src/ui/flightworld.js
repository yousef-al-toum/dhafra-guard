// Flight console 3D view: the simulated aircraft over satellite imagery of Al Mirfa, with a
// chase camera, the flight trail, home pad and geofence. Units are metres: x east, z south, y up.
// Ground: detailed Esri World Imagery tiles loaded live (credited on screen), drawn over the
// local Sentinel-2 mosaic, which stays as the offline fallback.

const SAT = { url: 'assets/media/open/satellite-al-mirfa-s2cloudless-2016.jpg', bbox: [53.4, 24.06, 53.5, 24.13] };
export const FLIGHT_HOME = [53.4535, 24.1233]; // default launch point on the Al Mirfa shore
const SPAN = 5200; // metres of ground shown around home
const SCALE = 11; // the aircraft is drawn larger than life so it reads from the chase camera
const TILE = (z, x, y) => `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`;
export const IMAGERY_CREDIT = 'Imagery: Esri, Maxar, Earthstar Geographics · Buildings: OpenStreetMap, Microsoft (ODbL), heights estimated';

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

/** 3D buildings: open footprints (OpenStreetMap and Microsoft ML footprints, ODbL) extruded to their
 * tagged or estimated height, merged into one mesh. Placed with the same Web Mercator maths as the tiles. */
const BUILDINGS_URL = 'data/geo/al-mirfa-buildings.json';
async function buildingsLayer(THREE, home) {
  const doc = await fetch(BUILDINGS_URL).then((r) => (r.ok ? r.json() : null));
  if (!doc?.buildings?.length) return null;
  const r = (home[1] * Math.PI) / 180, k = 2 ** 17 * 256;
  const mpp = (156543.03392 * Math.cos(r)) / 2 ** 17;
  const mx = (lon) => ((lon + 180) / 360) * k;
  const my = (lat) => ((1 - Math.log(Math.tan((lat * Math.PI) / 180) + 1 / Math.cos((lat * Math.PI) / 180)) / Math.PI) / 2) * k;
  const hx = mx(home[0]), hy = my(home[1]);
  const [b0, b1] = doc.base, u = doc.unit;
  const pos = [], col = [];
  const wall = [0.56, 0.5, 0.42], roof = [0.74, 0.71, 0.64]; // linear values: they render lighter on screen
  for (const rec of doc.buildings) {
    const h = rec[0];
    const pts = [];
    for (let i = 1; i < rec.length; i += 2) pts.push(new THREE.Vector2((mx(b0 + rec[i] * u) - hx) * mpp, (my(b1 + rec[i + 1] * u) - hy) * mpp));
    if (pts.length < 3) continue;
    if (Math.hypot(pts[0].x, pts[0].y) > SPAN * 0.75) continue;
    if (THREE.ShapeUtils.isClockWise(pts)) pts.reverse();
    const shade = 0.92 + ((rec[1] * 13 + rec[2] * 7) % 9) / 100; // small, stable variation between buildings
    for (let i = 0; i < pts.length; i += 1) {
      const a = pts[i], c = pts[(i + 1) % pts.length];
      const lit = 0.78 + 0.22 * Math.abs(Math.cos(Math.atan2(c.y - a.y, c.x - a.x) - 0.6)); // fake sun on walls
      pos.push(a.x, 0, a.y, c.x, 0, c.y, c.x, h, c.y, a.x, 0, a.y, c.x, h, c.y, a.x, h, a.y);
      for (let j = 0; j < 6; j += 1) col.push(wall[0] * lit * shade, wall[1] * lit * shade, wall[2] * lit * shade);
    }
    for (const [i, j, l] of THREE.ShapeUtils.triangulateShape(pts, [])) {
      for (const q of [pts[i], pts[l], pts[j]]) { pos.push(q.x, h, q.y); col.push(roof[0] * shade, roof[1] * shade, roof[2] * shade); }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  mesh.renderOrder = 3;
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

/** The same simulated temperature model as the thermal shader, from an sRGB pixel (0..255). */
export function tempFromRgb(R, G, B) {
  const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const r = lin(R), g = lin(G), b = lin(B);
  const ss = (a, z, x) => { const t = Math.max(0, Math.min(1, (x - a) / (z - a))); return t * t * (3 - 2 * t); };
  if (r > 0.85 && g < 0.1) return 90 - 56 * b ** 0.4545;
  const l = 0.299 * r + 0.587 * g + 0.114 * b;
  const water = ss(0.02, 0.08, b - r) * ss(-0.06, 0, b - g);
  const veg = ss(0, 0.03, g - r) * ss(0, 0.03, g - b) * (1 - water);
  const dry = 19 + (0.45 - l) * 8;
  const land = dry + (20.5 - dry) * veg;
  return land + (23 + l * 2 - land) * water;
}

export async function createFlightWorld(el, { type = 'mavic3e', fenceM = 1500, ceilingM = 0, home = FLIGHT_HOME, pip = null, closeup = null, chase = null, heat = [] } = {}) {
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
  scene.add(tileLayer(THREE, home, 18, 9, 0.15, 3)); // about 1.2 km across, 0.55 m per pixel: the drone camera's close ground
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
  if (fenceM) flat(new THREE.RingGeometry(fenceM - 4, fenceM + 4, 160), '#ff6b5a', 0.6, 0.85); // aircraft geofence
  if (ceilingM && fenceM) flat(new THREE.RingGeometry(fenceM - 3, fenceM + 3, 160), '#ffcf4d', ceilingM, 0.55); // authorised ceiling, drawn at its height
  flat(new THREE.CircleGeometry(5, 40), '#155A43', 0.3); // home pad
  flat(new THREE.RingGeometry(5, 6.2, 40), '#ffffff', 0.35);
  const shadow = flat(new THREE.CircleGeometry(0.12 * SCALE, 28), '#000000', 0.45, 0.35);

  const drone = await models.loadDrone(THREE, type);
  drone.scale.setScalar(SCALE);
  drone.traverse((o) => o.layers.set(1));
  scene.add(drone);
  cam.layers.enable(1);
  const droneCam = pip ? createDroneCam(THREE, renderer, scene, el, pip, closeup) : null;
  // Simulated heat signatures, seen only by the thermal sensor (layer 2). Colour codes the temperature.
  const HEAT = {
    bird: [() => new THREE.SphereGeometry(0.32, 10, 8), '#ff00ff', 0.3],
    person: [() => new THREE.CylinderGeometry(0.26, 0.26, 1.7, 10), '#ff00ff', 0.85],
    animal: [() => new THREE.BoxGeometry(1.3, 0.9, 0.5), '#ff00ff', 0.9],
    engine: [() => new THREE.BoxGeometry(1.7, 0.9, 1.8), '#ff0060', 0.9],
    fire: [() => new THREE.CylinderGeometry(0.9, 0.9, 0.12, 16), '#ff0000', 0.1],
  };
  for (const h of heat) {
    const [geo, color, y] = HEAT[h.kind] ?? HEAT.person;
    const m = new THREE.Mesh(geo(), new THREE.MeshBasicMaterial({ color, fog: false }));
    m.position.set(h.e, y, -h.n);
    m.rotation.y = h.rot ?? 0;
    m.layers.set(2);
    scene.add(m);
  }

  const MAX = 4000, pts = new Float32Array(MAX * 3);
  const trailGeo = new THREE.BufferGeometry();
  trailGeo.setAttribute('position', new THREE.BufferAttribute(pts, 3));
  trailGeo.setDrawRange(0, 0);
  scene.add(new THREE.Line(trailGeo, new THREE.LineBasicMaterial({ color: '#ffcf4d' })));
  let n = 0, lastPt = null;

  const camPos = new THREE.Vector3(), want = new THREE.Vector3(), back = new THREE.Vector3();
  let first = true, gone = false, view = 'chase';
  // Buildings are for the chase view only: from the aircraft's camera the imagery already shows the real roofs.
  buildingsLayer(THREE, home).then((m) => { if (m && !gone) { m.layers.set(1); scene.add(m); } }).catch(() => {});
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

  // The approved 4D envelope from the mission authorization: area walls up to the approved ceiling,
  // the planned path, and scenario zones (red: restricted; amber: fly at or above its top). Chase view only.
  let envGroup = null;
  function setEnvelope(env) {
    if (envGroup) { scene.remove(envGroup); envGroup.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); }); envGroup = null; }
    if (!env) return;
    envGroup = new THREE.Group();
    const wall = (pts, h0, h1, color, op) => {
      const p = [];
      for (let i = 0; i < pts.length; i++) {
        const [e1, n1] = pts[i], [e2, n2] = pts[(i + 1) % pts.length];
        p.push(e1, h0, -n1, e2, h0, -n2, e2, h1, -n2, e1, h0, -n1, e2, h1, -n2, e1, h1, -n1);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
      envGroup.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: op, side: THREE.DoubleSide, depthWrite: false })));
    };
    const loop = (pts, h, color, op = 0.95, closed = true) => {
      const g = new THREE.BufferGeometry().setFromPoints(pts.map(([e, n]) => new THREE.Vector3(e, h, -n)));
      envGroup.add(new (closed ? THREE.LineLoop : THREE.Line)(g, new THREE.LineBasicMaterial({ color, transparent: true, opacity: op })));
    };
    wall(env.area, 0.5, env.ceilM, '#5EE0B5', 0.09);
    loop(env.area, 0.8, '#5EE0B5');
    loop(env.area, env.ceilM, '#5EE0B5');
    if (env.path) loop(env.path, Math.min(60, env.ceilM), '#ffffff', 0.7, false);
    for (const z of env.zones ?? []) {
      const c = z.kind === 'restricted' ? '#FF6B5A' : '#FFC24B';
      wall(z.pts, 0.5, z.ceilM, c, z.kind === 'restricted' ? 0.16 : 0.12);
      loop(z.pts, 0.9, c);
      loop(z.pts, z.ceilM, c, 0.7);
    }
    envGroup.traverse((o) => o.layers.set(1));
    scene.add(envGroup);
  }

  return {
    setEnvelope,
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
      // Camera first: the aircraft's camera fills the view and the chase view shrinks to an inset.
      if (view === 'cam' && droneCam && chase?.isConnected && pip.classList.contains('gl-cam')) {
        droneCam.render(sim, dt, x, sim.alt, z, yaw, tilt, true);
        const er = el.getBoundingClientRect(), cr = chase.getBoundingClientRect(), b = 2;
        const w = Math.round(cr.width - 2 * b), h = Math.round(cr.height - 2 * b);
        if (w > 20 && h > 20) {
          const auto = renderer.autoClear;
          renderer.autoClear = false;
          cam.aspect = w / h;
          cam.updateProjectionMatrix();
          renderer.setScissorTest(true);
          renderer.setViewport(cr.left - er.left + b, er.bottom - cr.bottom + b, w, h);
          renderer.setScissor(cr.left - er.left + b, er.bottom - cr.bottom + b, w, h);
          renderer.clear();
          renderer.render(scene, cam);
          renderer.setScissorTest(false);
          renderer.setViewport(0, 0, er.width, er.height);
          renderer.autoClear = auto;
          cam.aspect = er.width / er.height;
          cam.updateProjectionMatrix();
        }
      } else {
        renderer.render(scene, cam);
        droneCam?.render(sim, dt, x, sim.alt, z, yaw, tilt, false);
      }
    },
    /** 'cam' (the aircraft's camera fills the view) or 'chase'. */
    setView(v) { view = v; },
    /** The next drawn camera frame, as a canvas: what the camera shows, without the HUD. */
    capture() { return droneCam ? droneCam.capture() : Promise.resolve(null); },
    probe(u, v) { return droneCam ? droneCam.probe(u, v) : Promise.resolve(null); },
    heatGrid() { return droneCam ? droneCam.grid() : Promise.resolve(null); },
    thermal(o) { droneCam?.thermal(o); },
    dispose() {
      gone = true;
      droneCam?.dispose();
      ro.disconnect();
      renderer.dispose();
      renderer.domElement.remove();
      credit.remove();
    },
  };
}

/** The aircraft's own camera: the same 3D scene seen from the gimbal under the aircraft, drawn
 * into the camera inset's place on the WebGL canvas, then through a lens pass (wide-angle barrel,
 * colour fringe, vignette, sensor grain, rounded frame). Gimbal stabilised, with a little residual
 * shake that grows with speed. Thermal and NDVI are simulated looks. */
function createDroneCam(THREE, renderer, scene, el, pip, closeup) {
  const dcam = new THREE.PerspectiveCamera(64, 16 / 9, 0.05, 30000);
  dcam.rotation.order = 'YXZ';
  let rt = null, want_ = null;
  const probes = [], grids = [];
  const uni = {
    tSrc: { value: null }, uTime: { value: 0 }, uK: { value: 0.22 }, uMode: { value: 0 }, uDim: { value: 0 },
    uSize: { value: new THREE.Vector2(1, 1) }, uRadius: { value: 11 },
    uCam: { value: new THREE.Vector2() }, uYaw: { value: 0 }, uHalf: { value: new THREE.Vector2(1, 1) }, uDetail: { value: 0 }, uJit: { value: new THREE.Vector2() }, uFlick: { value: 0 },
    tClose: { value: null }, uMix: { value: 0 }, uCz: { value: 1 },
    uPal: { value: 2 }, uFuse: { value: 0.55 }, uSplit: { value: 0 }, uHot: { value: 1 }, uIso: { value: 45 }, uTmin: { value: 14 }, uTmax: { value: 38 },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms: uni, transparent: true, depthTest: false, depthWrite: false,
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `
      precision highp float;
      uniform sampler2D tSrc, tClose; uniform float uMix, uCz, uTime, uK, uMode, uDim, uRadius, uYaw, uDetail, uFlick, uPal, uFuse, uSplit, uHot, uIso, uTmin, uTmax; uniform vec2 uSize, uCam, uHalf, uJit;
      varying vec2 vUv;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      float vnoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
      float fbm(vec2 p) { float v = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { v += a * vnoise(p); p *= 2.07; a *= 0.5; } return v; }
      vec2 barrel(vec2 uv, float k) {
        vec2 p = uv - 0.5; p.x *= uSize.x / uSize.y;
        float r2 = dot(p, p);
        float rMax2 = 0.25 * (1.0 + pow(uSize.x / uSize.y, 2.0));
        p *= (1.0 - k * r2) / (1.0 - k * rMax2);
        p.x /= uSize.x / uSize.y;
        return p + 0.5;
      }
      // Simulated thermal scene. Not a measurement: a plausible surface temperature (deg C) for a
      // December dawn survey at Al Mirfa (land cooler than the sea), estimated from what the surface is. Heat signatures are scene
      // objects drawn in a reserved colour (pure red channel, blue encodes the temperature).
      float tempOf(vec3 c) {
        if (c.r > 0.85 && c.g < 0.1) return 90.0 - 56.0 * pow(c.b, 0.4545);
        float l = dot(c, vec3(0.299, 0.587, 0.114));
        float water = smoothstep(0.02, 0.08, c.b - c.r) * smoothstep(-0.06, 0.0, c.b - c.g);
        float veg = smoothstep(0.0, 0.03, c.g - c.r) * smoothstep(0.0, 0.03, c.g - c.b) * (1.0 - water);
        float dry = 19.0 + (0.45 - l) * 8.0; // darker, denser ground holds more of yesterday's heat
        return mix(mix(dry, 20.5, veg), 23.0 + l * 2.0, water);
      }
      vec3 palette(float t, float p) {
        if (p < 0.5) return vec3(t);
        if (p < 1.5) return vec3(1.0 - t);
        if (p < 2.5) {
          vec3 a = mix(vec3(0.0, 0.0, 0.05), vec3(0.32, 0.0, 0.55), smoothstep(0.0, 0.25, t));
          a = mix(a, vec3(0.78, 0.1, 0.45), smoothstep(0.2, 0.45, t));
          a = mix(a, vec3(0.98, 0.45, 0.05), smoothstep(0.42, 0.68, t));
          a = mix(a, vec3(1.0, 0.85, 0.2), smoothstep(0.65, 0.88, t));
          return mix(a, vec3(1.0, 1.0, 0.92), smoothstep(0.86, 1.0, t));
        }
        vec3 a = mix(vec3(0.05, 0.0, 0.35), vec3(0.0, 0.35, 1.0), smoothstep(0.0, 0.2, t));
        a = mix(a, vec3(0.0, 0.85, 0.85), smoothstep(0.18, 0.38, t));
        a = mix(a, vec3(0.2, 0.9, 0.2), smoothstep(0.36, 0.55, t));
        a = mix(a, vec3(1.0, 0.9, 0.0), smoothstep(0.53, 0.72, t));
        a = mix(a, vec3(1.0, 0.2, 0.0), smoothstep(0.7, 0.9, t));
        return mix(a, vec3(1.0, 0.92, 0.92), smoothstep(0.92, 1.0, t));
      }
      void main() {
        // rounded frame, matching the inset's corners
        vec2 px = vUv * uSize, q = abs(px - uSize * 0.5) - (uSize * 0.5 - uRadius);
        float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - uRadius;
        float a = 1.0 - smoothstep(-1.0, 0.5, d);
        if (a <= 0.0) discard;
        vec2 sv = (vUv - 0.5) * 0.97 + 0.5 + uJit;
        vec2 bu = barrel(sv, uK);
        vec3 c = vec3(texture2D(tSrc, barrel(sv, uK * 1.015)).r, texture2D(tSrc, bu).g, texture2D(tSrc, barrel(sv, uK * 0.985)).b);
        // unsharp mask: crisper edges from soft imagery
        vec2 o = 1.5 / uSize;
        vec3 blur = (texture2D(tSrc, bu + vec2(o.x, 0.0)).rgb + texture2D(tSrc, bu - vec2(o.x, 0.0)).rgb + texture2D(tSrc, bu + vec2(0.0, o.y)).rgb + texture2D(tSrc, bu - vec2(0.0, o.y)).rgb) * 0.25;
        c = clamp(c + (c - blur) * 0.9, 0.0, 1.0);
        // past the satellite's detail the tele view crossfades to a close-up of the site
        if (uMix > 0.001) {
          vec2 cu = (bu - 0.5) / uCz + 0.5;
          c = mix(c, texture2D(tClose, clamp(cu, 0.0, 1.0)).rgb, uMix);
        }
        // close to the ground the imagery is coarser than the lens: add sand grain fixed to the ground
        if (uDetail > 0.01) {
          vec2 fwd = vec2(sin(uYaw), -cos(uYaw)), right = vec2(cos(uYaw), sin(uYaw));
          vec2 gp = uCam + right * (bu.x - 0.5) * 2.0 * uHalf.x + fwd * (bu.y - 0.5) * 2.0 * uHalf.y;
          float grain = fbm(gp * 6.0) * 0.6 + fbm(gp * 1.3 + 7.0) * 0.4;
          float ripple = sin(gp.x * 2.1 + gp.y * 1.4 + fbm(gp * 0.7) * 5.0) * 0.5 + 0.5;
          c *= 1.0 + ((grain - 0.5) * 0.32 + (ripple - 0.5) * 0.08) * uDetail;
        }
        float l = dot(c, vec3(0.299, 0.587, 0.114));
        vec3 vis = (mix(vec3(l), c, 1.12) - 0.5) * 1.07 + 0.5; // a little more saturation, like a drone colour profile
        if (uMode > 1.5 && uMode < 2.5) { // NDVI look: greener ground reads green, bare ground red
          float v = clamp((c.g - c.r) * 4.0 + 0.45, 0.0, 1.0);
          c = mix(vec3(0.75, 0.15, 0.1), mix(vec3(0.95, 0.85, 0.25), vec3(0.1, 0.6, 0.2), smoothstep(0.4, 1.0, v)), smoothstep(0.0, 0.5, v));
        } else if (uMode > 0.5) { // simulated thermal: 640 x 512 class sensor, soft optics, sensor noise
          vec2 cell = vec2(1.0 / 640.0, uSize.x / uSize.y / 640.0);
          vec2 tu = (floor(bu / cell) + 0.5) * cell;
          float T = 0.0, ws = 0.0;
          for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) {
            float w = (i == 0 && j == 0) ? 4.0 : 0.5;
            T += tempOf(texture2D(tSrc, tu + vec2(float(i), float(j)) * cell * 1.3).rgb) * w; ws += w;
          }
          T /= ws;
          T += (vnoise(tu * vec2(90.0, 70.0)) - 0.5) * 0.5;
          T += (hash(floor(tu / cell) + fract(uTime * 17.0) * 31.0) - 0.5) * 0.12 * (uTmax - uTmin) / 8.0;
          T += (hash(vec2(floor(tu.x / cell.x), 3.0)) - 0.5) * 0.06 * (uTmax - uTmin) / 8.0;
          vec3 th = palette(clamp((T - uTmin) / (uTmax - uTmin), 0.0, 1.0), uPal);
          float e = clamp(length(vec2(dFdx(l), dFdy(l))) * 5.0, 0.0, 1.0); // edge detail from the visible camera
          th = clamp(th + ((uPal > 0.5 && uPal < 1.5) ? -1.0 : 1.0) * e * 0.14, 0.0, 1.0);
          if (uHot > 0.5 && T > uIso) th = mix(th, uPal < 1.5 ? vec3(1.0, 0.16, 0.1) : vec3(0.1, 1.0, 0.45), 0.8 + 0.2 * sin(uTime * 6.0));
          if (uMode > 2.5) th = mix(vis, th, uFuse);
          c = (uSplit > 0.5 && vUv.x < 0.5) ? vis : th;
          if (uSplit > 0.5 && abs(vUv.x - 0.5) * uSize.x < 1.5) c = vec3(1.0);
        } else {
          c = vis;
        }
        vec2 v2 = vUv - 0.5;
        c *= 1.0 - smoothstep(0.4, 0.85, length(v2 * vec2(1.0, 0.8))) * 0.4; // lens vignette
        // sensor noise: luminance grain, faint colour noise, stronger in the shadows; slight exposure flicker
        vec2 np = floor(vUv * uSize / 1.5) + fract(uTime * 23.0) * 97.0;
        float gn = hash(np) - 0.5;
        vec3 cn = vec3(hash(np + 3.1), hash(np + 5.7), hash(np + 9.3)) - 0.5;
        float shadow = 1.0 - dot(c, vec3(0.333));
        c += gn * (0.06 + 0.05 * shadow) + cn * 0.025;
        c *= 1.0 + uFlick;
        c *= 1.0 - uDim;
        gl_FragColor = vec4(c, a);
      }`,
  });
  if (closeup) new THREE.TextureLoader().load(closeup, (tx) => { tx.colorSpace = THREE.SRGBColorSpace; tx.flipY = true; uni.tClose.value = tx; });
  const quadScene = new THREE.Scene();
  quadScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat));
  const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const fog = new THREE.Fog('#c9d8dc', 250, 5200);
  let t = 0;
  const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 0 : 1; // no shake for reduced motion
  const shake = (f) => calm * ( Math.sin(t * f) * 0.6 + Math.sin(t * f * 2.31 + 1.3) * 0.3 + Math.sin(t * f * 5.7 + 0.4) * 0.1);

  return {
    render(sim, dt, x, alt, z, yaw, tilt, full = false) {
      if (!pip.isConnected || !pip.classList.contains('gl-cam')) return;
      const er = el.getBoundingClientRect(), pr = pip.getBoundingClientRect();
      const b = full ? 0 : 2; // the inset's border
      const w = Math.round(pr.width - 2 * b), h = Math.round(pr.height - 2 * b);
      if (w < 20 || h < 20) return;
      const left = pr.left - er.left + b, bottom = er.bottom - pr.bottom + b;
      const dpr = renderer.getPixelRatio();
      if (!rt || rt.width !== Math.round(w * dpr) || rt.height !== Math.round(h * dpr)) {
        rt?.dispose();
        rt = new THREE.WebGLRenderTarget(Math.round(w * dpr), Math.round(h * dpr));
        rt.texture.colorSpace = THREE.SRGBColorSpace;
      }
      t += dt;
      const flying = sim.phase !== 'ground';
      // gimbal: stabilised, with residual jitter from wind and speed, and motor buzz on the pad
      const amp = flying ? 0.004 + Math.min(0.006, sim.sp * 0.0006) : 0.0012; // radians; motor buzz on the pad
      const want = Math.max(1, sim.zoom || 1) * (sim.cam === 'tele' ? 7 : 1);
      // satellite imagery holds up to about 4x; beyond that a close-up of the site takes over
      const nadir = Math.max(0, Math.min(1, (-(sim.gim ?? -90) - 60) / 25));
      const hasClose = !!uni.tClose.value;
      const zoom = hasClose && nadir > 0 ? Math.min(want, 4) : want;
      uni.uMix.value = hasClose ? nadir * Math.max(0, Math.min(1, (want - 3) / 3)) : 0;
      uni.uCz.value = 1 + Math.max(0, want - 4) / 52 * 2.5;
      const pitch = ((sim.gim ?? -90) * Math.PI) / 180;
      dcam.position.set(x + shake(11) * amp * 2, Math.max(0.12, alt + 0.05), z + shake(9.3) * amp * 2);
      dcam.rotation.set(pitch + tilt.pitch * 0.02 + shake(13.7) * amp, Math.PI - yaw + Math.PI + shake(10.1) * amp, -tilt.roll * 0.02 + shake(8.3) * amp * 0.6);
      dcam.fov = (2 * Math.atan(Math.tan((64 * Math.PI) / 360) / zoom) * 180) / Math.PI;
      dcam.aspect = w / h;
      dcam.updateProjectionMatrix();
      uni.uK.value = zoom > 1.5 ? 0.06 : 0.22; // the tele lens is nearly rectilinear
      uni.uMode.value = sim.cam === 'ir' ? 1 : sim.cam === 'ndvi' ? 2 : sim.cam === 'fusion' ? 3 : 0;
      dcam.layers.set(0);
      if (uni.uMode.value === 1 || uni.uMode.value === 3) dcam.layers.enable(2); // heat signatures exist only for the thermal sensor
      uni.uDim.value = flying ? 0 : 0.18;
      uni.uTime.value = t;
      // the picture itself wobbles a little: slow drift plus fast gimbal micro-jitter
      const jit = flying ? 0.0035 + Math.min(0.004, sim.sp * 0.0004) : 0.0012;
      uni.uJit.value.set((shake(3.1) * 0.7 + shake(17.0) * 0.3) * jit, (shake(2.6) * 0.7 + shake(19.3) * 0.3) * jit);
      uni.uFlick.value = (Math.sin(t * 7.3) * 0.5 + Math.sin(t * 13.1 + 2.0) * 0.5) * 0.012;
      uni.uSize.value.set(w * dpr, h * dpr);
      uni.uRadius.value = (full ? 0 : 10) * dpr;
      // ground footprint for the sand grain; only meaningful when the camera looks nearly straight down
      const above = Math.max(0.12, alt + 0.05);
      const halfH = above * Math.tan((dcam.fov * Math.PI) / 360);
      uni.uHalf.value.set(halfH * dcam.aspect, halfH);
      uni.uCam.value.set(dcam.position.x, dcam.position.z);
      uni.uYaw.value = yaw;
      uni.uDetail.value = Math.max(0, Math.min(1, (45 - above) / 35)) * Math.max(0, Math.min(1, (-(sim.gim ?? -90) - 60) / 25)) * (1 - uni.uMix.value);
      // render the view, with a closer haze than the chase camera so distance reads as depth
      const keepFog = scene.fog;
      scene.fog = fog;
      renderer.setRenderTarget(rt);
      renderer.render(scene, dcam);
      scene.fog = keepFog;
      renderer.setRenderTarget(null);
      uni.tSrc.value = rt.texture;
      if (grids.length) {
        // The whole frame as a temperature grid, about 160 columns, for the anomaly detector.
        const W = rt.width, H = rt.height, px = new Uint8Array(W * H * 4);
        renderer.readRenderTargetPixels(rt, 0, 0, W, H, px);
        const step = Math.max(1, Math.round(W / 160)), gw = Math.floor(W / step), gh = Math.floor(H / step), T = new Float32Array(gw * gh);
        for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) {
          const i = ((H - 1 - gy * step) * W + gx * step) * 4; // render targets are bottom-up
          T[gy * gw + gx] = tempFromRgb(px[i], px[i + 1], px[i + 2]);
        }
        for (const g of grids.splice(0)) g({ w: gw, h: gh, T });
      }
      if (probes.length) {
        const buf = new Uint8Array(4 * 9);
        for (const p of probes.splice(0)) {
          const x = Math.max(1, Math.min(rt.width - 2, Math.round(p.u * rt.width))), y = Math.max(1, Math.min(rt.height - 2, Math.round((1 - p.v) * rt.height)));
          renderer.readRenderTargetPixels(rt, x - 1, y - 1, 3, 3, buf);
          let t = 0;
          for (let i = 0; i < 9; i++) t += tempFromRgb(buf[i * 4], buf[i * 4 + 1], buf[i * 4 + 2]) * (i === 4 ? 2 : 1);
          p.ok(t / 10);
        }
      }
      const auto = renderer.autoClear;
      renderer.autoClear = false;
      renderer.setScissorTest(true);
      renderer.setViewport(left, bottom, w, h);
      renderer.setScissor(left, bottom, w, h);
      renderer.render(quadScene, quadCam);
      renderer.setScissorTest(false);
      if (want_) {
        // read the frame back before the browser composites it (no preserved drawing buffer needed)
        const gl = renderer.getContext(), W = Math.round(w * dpr), H = Math.round(h * dpr);
        const px = new Uint8Array(W * H * 4);
        gl.readPixels(Math.round(left * dpr), Math.round(bottom * dpr), W, H, gl.RGBA, gl.UNSIGNED_BYTE, px);
        const cv = document.createElement('canvas');
        cv.width = W; cv.height = H;
        const img = cv.getContext('2d').createImageData(W, H);
        for (let row = 0; row < H; row++) img.data.set(px.subarray((H - 1 - row) * W * 4, (H - row) * W * 4), row * W * 4);
        cv.getContext('2d').putImageData(img, 0, 0);
        want_(cv);
        want_ = null;
      }
      renderer.setViewport(0, 0, er.width, er.height);
      renderer.autoClear = auto;
    },
    capture() { return new Promise((ok) => { want_ = ok; }); },
    /** Simulated surface temperature at a point of the camera picture (0..1, top-left origin). */
    grid() { return new Promise((ok) => { if (grids.length > 2) grids.shift()(null); grids.push(ok); }); },
    probe(u, v) { return new Promise((ok) => { probes.push({ u, v, ok }); if (probes.length > 24) probes.shift().ok(null); }); },
    thermal(o) {
      if (o.palette != null) uni.uPal.value = { white: 0, black: 1, ironbow: 2, rainbow: 3 }[o.palette] ?? 2;
      if (o.fuse != null) uni.uFuse.value = o.fuse;
      if (o.split != null) uni.uSplit.value = o.split ? 1 : 0;
      if (o.hot != null) uni.uHot.value = o.hot ? 1 : 0;
      if (o.range) { uni.uTmin.value = o.range[0]; uni.uTmax.value = o.range[1]; }
    },
    dispose() { rt?.dispose(); mat.dispose(); want_?.(null); for (const p of probes.splice(0)) p.ok(null); for (const g of grids.splice(0)) g(null); },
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
