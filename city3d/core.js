/* The three.js city: one scene, layers that fill it cell by cell round the camera, a camera that copies a map view.
   Layers live in layers/*.js; CONTRACT.md says what a layer is. boot.js runs this inside the live map, dev.html alone. */
import * as THREE from 'three';
import * as geo from './geo.js';
import { U, material } from './mat.js';

const RAD = Math.PI / 180;
export const QUALITY = {                     // far: how much further detail reaches; ratio: device pixels at most
  low: { level: 0, far: 0.55, ratio: 1, shadow: 1024, post: false },
  medium: { level: 1, far: 0.8, ratio: 1.25, shadow: 2048, post: true },
  high: { level: 2, far: 1, ratio: 1.5, shadow: 4096, post: true },
  ultra: { level: 3, far: 1.4, ratio: 2, shadow: 4096, post: true },
};

/* ---------- workers ---------- */
function makePool(n, ver) {
  const all = [], wait = new Map(), queue = []; let id = 0;
  const next = (w) => { const j = queue.shift(); if (!j) { w.idle = true; return; } w.idle = false; wait.set(j.id, j); w.postMessage(j.msg, j.transfer); };
  for (let i = 0; i < n; i++) {
    const w = new Worker(new URL(`./worker.js${ver}`, import.meta.url), { type: 'module' }); w.idle = true; all.push(w);
    w.onmessage = ({ data }) => { const j = wait.get(data.id); wait.delete(data.id); if (data.err) j.no(new Error(data.err)); else j.yes(data.value); next(w); };
    w.onerror = (e) => console.error('city3d worker:', e.message);
  }
  // run(new URL('./x.worker.js', import.meta.url), 'fn', [args], [transfer]) -> promise of what fn returned
  return { run: (url, fn, args = [], transfer = []) => new Promise((yes, no) => {
    const u = new URL(url); if (ver && !u.search) u.search = ver;
    queue.push({ id: ++id, yes, no, transfer, msg: { id, url: u.href, fn, args } }); const w = all.find((x) => x.idle); if (w) next(w);
  }), get busy() { return wait.size + queue.length; } };
}

export async function start({ canvas, view, now, asset = (p) => p, layers, quality = 'auto', shadows = true, reduceMotion = false }) {
  const ver = new URL(import.meta.url).search;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
  renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.AgXToneMapping; renderer.info.autoReset = false;
  renderer.shadowMap.enabled = shadows; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.shadowMap.autoUpdate = false;
  const FOV = 36.87;                         // the map camera's field of view
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(FOV, 1, 1, 90000);
  const auto = quality === 'auto'; let qName = auto ? 'high' : quality;

  const texCache = new Map(), loader = new THREE.TextureLoader();
  const loadTexture = (path, { srgb = false, repeat = true, onload } = {}) => {
    if (texCache.has(path)) return texCache.get(path);
    ctx.pending++;
    const t = loader.load(asset(path), () => { ctx.pending--; ctx.wake(); onload && onload(t); }, undefined, () => { ctx.pending--; console.error('texture missing:', path); });
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy()); texCache.set(path, t); return t;
  };

  const ctx = {
    THREE, geo, U, material, scene, camera, renderer, asset, loadTexture, reduceMotion,
    // a surface from data/3d/tex: { c: colour map (sRGB), n: normal x,y in rg and roughness in b }
    tex: (name) => ({ c: loadTexture(`data/3d/tex/${name}_c.webp`, { srgb: true }), n: loadTexture(`data/3d/tex/${name}_n.webp`) }),
    pool: makePool(Math.max(2, Math.min(4, (navigator.hardwareConcurrency || 4) - 2)), ver),
    groundHeight: geo.groundHeight,
    get quality() { return { name: qName, ...QUALITY[qName] }; },
    time: { ms: 0, sec: 0, el: 1, dark: 0, warm: 0, dt: 0 },
    view: { target: new THREE.Vector3(), dist: 1000, alt: 800, bearing: 0, pitch: 0, zoom: 14, moving: true },
    layers: {}, asked: layers, pending: 0,           // asked: ids of the layers this page loads, known before they are ready
    wake() { shadowDirty = true; }, get shadowDirty() { return shadowDirty; },
    render: null,                            // the sky layer may put its own render(dt) here (post-processing)
    shadowsChanged() { shadowDirty = true; },
    // the shadow map as the light sees it (set by the sky): its middle, its two axes and half its width
    shadowBox: { c: new THREE.Vector3(), right: new THREE.Vector3(1, 0, 0), up: new THREE.Vector3(0, 0, 1), half: 1e6 },
    // does something h metres tall, standing here, fall on it? With room for how far the box moves before things are sorted again
    casts(x, y, z, h) {
      const { c, right: r, up: u, half } = ctx.shadowBox, dx = x - c.x, dy = y - c.y, dz = z - c.z, room = half * 1.15 + 6 + h * .6, b = dx * u.x + dy * u.y + dz * u.z;
      return Math.abs(dx * r.x + dy * r.y + dz * r.z) < room && b < room && b + h * u.y > -room;
    },
    // an instanced mesh whose first userData.cast instances are the ones that throw shadows
    castFirst(m) { m.onBeforeShadow = () => { m.userData.all = m.count; m.count = m.userData.cast; }; m.onAfterShadow = () => { m.count = m.userData.all; }; },
  };
  let shadowDirty = true;

  /* ---------- camera from a map view { lng, lat, zoom, pitch, bearing, sx, sy } (MapLibre: 512 px tiles, 1.5 screen heights away) ---------- */
  let ground = null; const last = new Float64Array(5);
  function aim(dt) {
    const v = view(), h = canvas.clientHeight || 1, w = canvas.clientWidth || 1;
    if (v.eye) return stand(v.eye, w / h, dt);
    if (camera.fov !== FOV) camera.fov = FOV;
    const [x, z] = geo.toLocal(v.lng, v.lat), dist = geo.WORLD / (512 * 2 ** v.zoom) * h * 0.5 / Math.tan(36.87 / 2 * RAD);
    const p = v.pitch * RAD, b = v.bearing * RAD, g = geo.groundHeight(x, z), V = ctx.view;
    ground = ground === null || Math.abs(g - ground) > 400 ? g : ground + (g - ground) * Math.min(1, dt * 6);   // no bumps when crossing hills
    V.target.set(x, ground, z);
    camera.position.set(x - Math.sin(b) * Math.sin(p) * dist, ground + Math.cos(p) * dist, z + Math.cos(b) * Math.sin(p) * dist);
    const under = geo.groundHeight(camera.position.x, camera.position.z);
    camera.position.y = Math.max(camera.position.y, under + 1.6);
    camera.up.set(Math.sin(b) * Math.cos(p) + 1e-9, Math.sin(p), -Math.cos(b) * Math.cos(p)); camera.lookAt(V.target);
    V.dist = dist; V.alt = camera.position.y - under; V.bearing = v.bearing; V.pitch = v.pitch; V.zoom = v.zoom;
    camera.near = Math.max(0.25, Math.min(60, V.alt * 0.06)); camera.far = 90000;
    const aspect = w / h; if (camera.aspect !== aspect) camera.aspect = aspect;
    // sx, sy: the map's padding moves the point looked at off the middle (clear of the side panel)
    if (v.sx || v.sy) camera.setViewOffset(w, h, -v.sx || 0, -v.sy || 0, w, h); else if (camera.view) camera.clearViewOffset();
    camera.updateProjectionMatrix(); camera.updateMatrixWorld();
    const s = [x, z, dist, v.pitch, v.bearing]; V.moving = s.some((q, i) => Math.abs(q - last[i]) > (i < 3 ? dist * 1e-4 : 0.02)); s.forEach((q, i) => { last[i] = q; });
    U.uAlt.value = V.alt;
  }

  /* standing in the street instead: { x, z, h: metres above the ground, yaw: heading, tilt: degrees up, y: optional floor height } */
  function stand(e, aspect, dt) {
    if (e.free) return hang(e, aspect);
    const V = ctx.view, g = e.y ?? geo.groundHeight(e.x, e.z), h = e.h || 1.65, b = e.yaw * RAD, t = (e.tilt || 0) * RAD, d = 25;
    ground = ground === null || Math.abs(g - ground) > 30 ? g : ground + (g - ground) * Math.min(1, dt * 10);
    camera.position.set(e.x, ground + h, e.z); camera.up.set(0, 1, 0);
    V.target.set(e.x + Math.sin(b) * d, ground, e.z - Math.cos(b) * d);
    camera.lookAt(e.x + Math.sin(b) * Math.cos(t), ground + h + Math.sin(t), e.z - Math.cos(b) * Math.cos(t));
    V.dist = d; V.alt = h; V.bearing = e.yaw; V.pitch = 90 + (e.tilt || 0); V.zoom = 21.5;
    camera.fov = 58; camera.near = 0.12; camera.far = 90000; camera.aspect = aspect; if (camera.view) camera.clearViewOffset();
    camera.updateProjectionMatrix(); camera.updateMatrixWorld();
    const s = [e.x, e.z, h, e.tilt || 0, e.yaw]; V.moving = s.some((q, i) => Math.abs(q - last[i]) > 0.01); s.forEach((q, i) => { last[i] = q; });
    U.uAlt.value = h;
  }

  /* the game's camera: anywhere, already smoothed. { free, x, y, z, yaw, tilt, roll (degrees), fov, at: [x, y, z] what it follows } */
  function hang(e, aspect) {
    const V = ctx.view, b = e.yaw * RAD, t = (e.tilt || 0) * RAD, alt = Math.max(.3, e.y - Math.max(0, geo.groundHeight(e.x, e.z))), at = e.at || [e.x, e.y - alt, e.z];
    camera.position.set(e.x, e.y, e.z); camera.up.set(0, 1, 0);
    camera.lookAt(e.x + Math.sin(b) * Math.cos(t), e.y + Math.sin(t), e.z - Math.cos(b) * Math.cos(t)); if (e.roll) camera.rotateZ(-e.roll * RAD);
    V.target.set(at[0], at[1], at[2]); V.alt = alt; V.dist = Math.max(25, alt * 1.6); V.bearing = e.yaw; V.pitch = Math.max(0, Math.min(90, 90 + (e.tilt || 0))); ground = null;
    V.zoom = alt < 30 ? 21.5 : Math.max(12, 21.5 - Math.log2(alt / 30));
    camera.fov = e.fov || 58; camera.near = e.near ?? Math.max(.12, Math.min(4, alt * .012)); camera.far = 90000; camera.aspect = aspect; if (camera.view) camera.clearViewOffset();
    if (e.sx || e.sy) camera.setViewOffset(canvas.clientWidth, canvas.clientHeight, -e.sx || 0, -e.sy || 0, canvas.clientWidth, canvas.clientHeight);
    camera.updateProjectionMatrix(); camera.updateMatrixWorld();
    const s = [e.x, e.z, e.y, e.tilt || 0, e.yaw]; V.moving = s.some((q, i) => Math.abs(q - last[i]) > 0.01); s.forEach((q, i) => { last[i] = q; });
    U.uAlt.value = alt;
  }

  /* ---------- clock and sun ---------- */
  function clock(dt) {
    const ms = now(), s = geo.sunAt(ms), el = s.el / RAD, T = ctx.time;
    T.ms = ms; T.sec = ((ms / 1000 + 19800) % 86400 + 86400) % 86400; T.dt = dt; T.el = el;
    T.dark = Math.max(0, Math.min(1, (3 - el) / 11)); T.warm = Math.max(0, Math.min(1, 1 - Math.abs(el - 4) / 12));
    U.uSun.value.fromArray(s.dir); U.uDark.value = T.dark; U.uWarm.value = T.warm;
    if (el > 1.5) U.uLight.value.copy(U.uSun.value); else U.uLight.value.set(-0.45, 0.75, -0.48).normalize();
    if (!reduceMotion) U.uTime.value += dt;
  }

  /* ---------- streaming: every layer with `lods` is built in square cells round the camera ---------- */
  const frustum = new THREE.Frustum(), pm = new THREE.Matrix4(), box = new THREE.Box3(), cells = new Map(); let inflight = 0, scan = 0, queued = 0;
  const ready = [];
  const drop = (o) => { if (!o) return; scene.remove(o); if (o.userData.dispose) o.userData.dispose(); else o.traverse((c) => { if (c.geometry && !c.geometry.userData.shared) c.geometry.dispose(); if (c.isInstancedMesh) c.dispose(); }); };
  function stream() {
    const cam = camera.position, q = QUALITY[qName], jobs = [];
    frustum.setFromProjectionMatrix(pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    for (const L of Object.values(ctx.layers)) {
      if (!L.lods || L.hidden) continue;
      const map = cells.get(L.id), z = L.grid || 14, size = geo.cellSize(z), n = 2 ** z, D = L.lods.map((l) => l.d * q.far), R = Math.max(...D);
      const cx = (cam.x / geo.WORLD + geo.MX0) * n, cy = (cam.z / geo.WORLD + geo.MY0) * n, r = Math.ceil(R / size) + 1, seen = new Set();
      for (let y = Math.floor(cy) - r; y <= cy + r; y++) for (let x = Math.floor(cx) - r; x <= cx + r; x++) {
        const [ox, oz] = geo.cellOrigin(z, x, y), dx = Math.max(ox - cam.x, 0, cam.x - ox - size), dz = Math.max(oz - cam.z, 0, cam.z - oz - size), d = Math.hypot(dx, dz, Math.max(0, ctx.view.alt - 60));
        const key = `${x}_${y}`; let c = map.get(key); const have = c && c.lod >= 0 ? c.lod : -1;
        let want = D.findIndex((m, i) => d < m * (i === have ? 1.12 : 1));         // a little slack, so an edge does not flicker
        if (want < 0) continue;
        if (!c) { if (L.has && !L.has(z, x, y)) continue; c = { z, x, y, key, size, ox, oz, lod: -1, obj: null, busy: false, pz: [x >> z - 14, y >> z - 14] }; map.set(key, c); }
        seen.add(key); c.d = d; c.seen = scan;
        if (c.obj && c.lod === want || c.busy) continue;
        box.min.set(ox, -20, oz); box.max.set(ox + size, 500, oz + size);
        jobs.push([d + (frustum.intersectsBox(box) ? 0 : 6000) + (c.obj ? 1500 : 0) + (L.priority || 0), L, c, want]);
      }
      for (const [key, c] of map) if (!seen.has(key) && !c.busy) { drop(c.obj); map.delete(key); if (c.obj && L.shadow !== false) shadowDirty = true; }
    }
    queued = jobs.length; jobs.sort((a, b) => a[0] - b[0]);
    for (const [, L, c, want] of jobs) {
      if (inflight >= 10) break;
      inflight++; c.busy = true;
      Promise.resolve().then(() => L.build(c, want, ctx)).then((obj) => ready.push([L, c, want, obj]), (err) => { console.error(`city3d ${L.id} ${c.key} lod ${want}:`, err); ready.push([L, c, want, null]); }).finally(() => { inflight--; });
    }
  }
  function place() {                          // hand finished cells to the scene, a few a frame so nothing stutters
    const t0 = performance.now();
    while (ready.length && performance.now() - t0 < 4) {
      const [L, c, lod, obj] = ready.shift(); drop(c.obj); c.obj = obj || new THREE.Group(); c.lod = lod; c.busy = false;
      c.obj.position.set(c.ox, 0, c.oz); c.obj.matrixAutoUpdate = false; c.obj.updateMatrix(); c.obj.userData.cell = c; scene.add(c.obj);
      if (L.placed) L.placed(c, ctx); if (L.shadow !== false) shadowDirty = true;
    }
  }

  /* ---------- frames ---------- */
  let born = performance.now(), settled = false;
  const nothingLeft = () => scan > 30 && !queued && !inflight && !ready.length && !ctx.pending && !ctx.pool.busy;
  let prev = performance.now(), running = true, raf = 0, size = '', slow = 0, fast = 0; const times = [];
  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight, r = Math.min(devicePixelRatio || 1, QUALITY[qName].ratio) * sharp, k = `${w}x${h}x${r}`;
    if (k === size || !w || !h) return; size = k;
    renderer.setPixelRatio(r); renderer.setSize(w, h, false); for (const L of Object.values(ctx.layers)) if (L.resize) L.resize(ctx, w, h, r);
  }
  function setQuality(name) { if (!QUALITY[name] || name === qName) return; qName = name; sharp = 1; tried = null; size = ''; shadowDirty = true; for (const L of Object.values(ctx.layers)) if (L.quality) L.quality(ctx); }
  const fails = {};
  /* When frames come late the picture is drawn a little smaller, before anything is left out. If that does not help (the
     browser holds a steady 30, or the processor is the slow one) it goes back to full and stays there for five minutes. */
  let sharp = 1, late = 0, early = 0, tried = null, holdUntil = 0;
  function sharpen(a, now) {
    if (tried && now - tried.at > 1800) { if (a > tried.was * .93) { sharp = tried.from; holdUntil = now + 300000; } tried = null; late = early = 0; return; }
    if (tried) return;
    late = a > 19.5 ? late + 1 : 0; early = a < 17.2 ? early + 1 : 0;
    if (late > 40 && sharp > .72 && now > holdUntil) { tried = { at: now, was: a, from: sharp }; sharp = sharp > .9 ? .85 : .7; late = 0; times.length = 0; }
    else if (early > 600 && sharp < 1) { sharp = sharp < .8 ? .85 : 1; holdUntil = now + 20000; early = 0; times.length = 0; }
  }
  function tune(ms) {                         // auto quality: two seconds of slow frames step down, ten of fast ones step up, unless that level has failed twice
    times.push(ms); if (times.length > 90) times.shift();
    if (!auto || document.hidden || ms > 400) return;
    if (!settled) { settled = performance.now() - born > 45000 || nothingLeft(); times.length = slow = fast = 0; return; }   // the first load is slow for everyone and says nothing about this computer
    const a = times.reduce((s, v) => s + v, 0) / times.length, names = ['low', 'medium', 'high']; const i = names.indexOf(qName);
    if (times.length > 60) sharpen(a, performance.now());
    slow = a > 36 ? slow + 1 : 0;                // browsers hold a laptop on battery saver to a steady 30: that is not slow
    fast = a < 17.5 && queued === 0 ? fast + 1 : 0;
    if (slow > 120 && i > 0) { fails[qName] = (fails[qName] || 0) + 1; setQuality(names[i - 1]); slow = fast = 0; times.length = 0; } else if (fast > 600 && i < 2 && (fails[names[i + 1]] || 0) < 2) { setQuality(names[i + 1]); slow = fast = 0; times.length = 0; }
  }
  function frame(t) {
    if (!running) return; raf = requestAnimationFrame(frame);
    if (document.hidden) { prev = t; return; }
    const ms = t - prev, dt = Math.min(0.1, ms / 1000); prev = t; tune(ms);
    resize(); clock(dt); aim(dt);
    if (scan++ % 6 === 0) stream(); place();
    for (const L of Object.values(ctx.layers)) if (L.update && !L.hidden) try { L.update(ctx, dt); } catch (err) { if (!L.told) console.error(`city3d ${L.id} update:`, err); L.told = true; }
    if (shadowDirty && renderer.shadowMap.enabled) { renderer.shadowMap.needsUpdate = true; shadowDirty = false; }
    renderer.info.reset();
    if (ctx.render) ctx.render(dt); else renderer.render(scene, camera);
  }

  await geo.loadHeight(asset);
  const mods = await Promise.all(layers.map((id) => import(`./layers/${id}.js${ver}`).then((m) => m.default, (err) => { console.error(`city3d layer ${id}:`, err); return null; })));
  // the sky brings the light and the way a frame is drawn; every other layer joins as soon as it is ready
  const boot = async (L) => {
    const t0 = performance.now(); cells.set(L.id, new Map()); ctx.pending++;
    try { if (L.init) await L.init(ctx); ctx.layers[L.id] = L; shadowDirty = true; performance.measure(`city3d init ${L.id}`, { start: t0 }); }
    catch (err) { console.error(`city3d ${L.id} init:`, err); } finally { ctx.pending--; }
  };
  const all = mods.filter(Boolean), first = all.find((L) => L.id === 'sky'); if (first) await boot(first);
  const others = Promise.all(all.filter((L) => L !== first).map(boot));
  if (!ctx.layers.sky) {                      // plain light, for testing a layer without the sky layer
    scene.background = new THREE.Color('#a9c4dd'); scene.add(new THREE.HemisphereLight('#dcebff', '#8a8272', 1.6));
    const sun = new THREE.DirectionalLight('#fff1dc', 3.2); sun.position.set(-3000, 5000, 2500); scene.add(sun, sun.target);
  }
  raf = requestAnimationFrame(frame);

  return {
    ctx, setQuality, loaded: others,
    pause() { running = false; cancelAnimationFrame(raf); }, resume() { if (!running) { running = true; settled = false; prev = born = performance.now(); raf = requestAnimationFrame(frame); } },
    // nothing left to load at this view
    get idle() { return nothingLeft(); },
    stats() { const i = renderer.info, a = times.reduce((s, v) => s + v, 0) / (times.length || 1); return { fps: Math.round(1000 / a), calls: i.render.calls, tris: i.render.triangles, geometries: i.memory.geometries, textures: i.memory.textures, quality: qName, sharp, queued, inflight, cells: Object.fromEntries([...cells].map(([k, m]) => [k, m.size])) }; },
    // screen position of a local point, or null behind the camera
    project(x, y, z) { const v = new THREE.Vector3(x, y, z).project(camera); return v.z > 1 ? null : { x: (v.x + 1) / 2 * canvas.clientWidth, y: (1 - v.y) / 2 * canvas.clientHeight }; },
  };
}
