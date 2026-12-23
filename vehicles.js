/* Vehicles in 3D: one three.js layer draws every train car, bus and aircraft as an instanced model
   (assets/models/*.glb, built by scripts/make_models.py). app.js, bus.js and air.js describe their vehicles with
   MTL.v3d.define(variant, model, materials) once and MTL.v3d.put(group, items) each frame; this file owns the
   models, materials, ground shadows, drop lines and picking. */
(() => {
  'use strict';
  const MTL = window.MTL = window.MTL || { layers: [] };
  const me = document.currentScript && document.currentScript.src;
  const ver = me ? new URL(me).searchParams.get('v') : null;
  const asset = (p) => (ver ? `${p}?v=${ver}` : p);
  MTL.asset = asset;                                 // data files too: a deploy must not be read from a stale cache
  // material slots the models name; a variant overrides any of them
  const DEFAULT = {
    under: '#2a2d31', wheel: '#3a3d42', gangway: '#33373d', metal: '#4a4f56', insulator: '#8a5a32', unit: '#c9ced3',
    roof: '#c4c8cd', dark: '#22262b', glass: '#1c2733', sign: '#1a1d21', hub: '#9aa0a6', roofunit: '#d4d8dc',
    body: '#f4f5f7', wing: '#d9dde2', tail: '#f4f5f7', engine: '#c3c8ce', intake: '#2a2e33', gear: '#7a8088', tyre: '#1d1f22',
    prop: { color: '#2a2e33', opacity: 0.22 }, blade: '#2b2f35',
  };
  const SUN = [0.26, 0.26];                       // ground shadow shift per metre of height (east, south): light from the north-west
  const LIGHT = { dir: [-0.5, 1, -0.45], shadow: [0.26, 0.26], sun: [0xffffff, 1.9], sky: [0xffffff, 0x8c8a84, 2.1] };
  let hemi = null, sunLight = null, sunSet = null;  // sun.js may move the light (setSun)
  MTL.sunShadow = SUN;                              // air.js casts its flat aircraft shadows the same way
  const models = {}, defs = {}, lists = {}, batches = new Map(), shadows = new Map();
  let map = null, renderer = null, scene = null, camera = null, ready = false, lastMatrix = null, failed = !window.THREE;
  const V = MTL.v3d = { define, put, pick, project, addStatic, setSun, centre: () => centre(), ground: (lon, lat) => ground(lon, lat), layer: makeLayer, get ready() { return ready; }, get failed() { return failed; },
    lists, defs, models, DEFAULT, eye: null };       // read by the 3D city (city3d/layers/vehicles.js); eye: its own project(it) while it is on screen
  // static scenery (bridges.js): build(anchor, kx, ground) -> THREE.Object3D for the area around the anchor, rebuilt when
  // the anchor moves, the terrain frame shifts or ground tiles arrive (throttled); visible(zoom) says when to draw it
  const statics = [];
  let staticAt = 0, lastStatic = 0;           // ground tiles arriving: rebuild once they settle, at most every 4 s
  // light from sun.js: { dir: [east, up, south] towards the sun, shadow: [east, south] per metre, sun: [rgb, intensity],
  // sky: [rgb, ground rgb, intensity] }; null puts back the fixed north-west light
  function setSun(o) {
    sunSet = o || LIGHT;
    SUN[0] = sunSet.shadow[0]; SUN[1] = sunSet.shadow[1];
    if (!sunLight) return;
    sunLight.position.set(...sunSet.dir); sunLight.color.setHex(sunSet.sun[0]); sunLight.intensity = sunSet.sun[1];
    hemi.color.setHex(sunSet.sky[0]); hemi.groundColor.setHex(sunSet.sky[1]); hemi.intensity = sunSet.sky[2];
    dirty = true; if (map) map.triggerRepaint();
  }
  function addStatic(build, visible = () => true) { statics.push({ build, visible, obj: null }); staticAt = 1; if (map) map.triggerRepaint(); }

  /* ---------- models: a small reader for the glTF binaries make_models.py writes ---------- */
  function parseGlb(buf) {
    const dv = new DataView(buf);
    if (dv.getUint32(0, true) !== 0x46546C67) throw new Error('not a glb');
    let off = 12, json = null, bin = null;
    while (off < buf.byteLength) {
      const len = dv.getUint32(off, true), type = dv.getUint32(off + 4, true);
      if (type === 0x4E4F534A) json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, off + 8, len)));
      else if (type === 0x004E4942) bin = buf.slice(off + 8, off + 8 + len);
      off += 8 + len;
    }
    const acc = (i) => {
      const a = json.accessors[i], bv = json.bufferViews[a.bufferView];
      const C = a.componentType === 5126 ? Float32Array : a.componentType === 5123 ? Uint16Array : Uint32Array;
      return new C(bin, (bv.byteOffset || 0) + (a.byteOffset || 0), a.count * { SCALAR: 1, VEC2: 2, VEC3: 3 }[a.type]);
    };
    for (const node of json.nodes) {
      const prims = json.meshes[node.mesh].primitives.map((p) => ({ pos: acc(p.attributes.POSITION), nor: acc(p.attributes.NORMAL),
        uv: acc(p.attributes.TEXCOORD_0), idx: acc(p.indices), mat: json.materials[p.material].name }));
      const nv = prims.reduce((s, p) => s + p.pos.length / 3, 0), ni = prims.reduce((s, p) => s + p.idx.length, 0);
      const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), uv = new Float32Array(nv * 2);
      const idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni), geo = new THREE.BufferGeometry(), mats = [];
      let v0 = 0, i0 = 0;
      for (const p of prims) {
        pos.set(p.pos, v0 * 3); nor.set(p.nor, v0 * 3);
        for (let k = 0; k < p.uv.length; k += 2) { uv[v0 * 2 + k] = p.uv[k]; uv[v0 * 2 + k + 1] = 1 - p.uv[k + 1]; }   // back to bottom-up v
        for (let k = 0; k < p.idx.length; k++) idx[i0 + k] = p.idx[k] + v0;
        geo.addGroup(i0, p.idx.length, mats.length); mats.push(p.mat);
        v0 += p.pos.length / 3; i0 += p.idx.length;
      }
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
      geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      geo.setIndex(new THREE.BufferAttribute(idx, 1));
      geo.computeBoundingBox();
      models[node.name] = { geo, mats, box: geo.boundingBox, shadow: null };
    }
  }
  const loading = failed ? Promise.resolve() : Promise.all(['rail', 'road', 'air', 'sea', 'apron'].map((f) =>
    fetch(asset(`assets/models/${f}.glb`)).then((r) => { if (!r.ok) throw new Error(f); return r.arrayBuffer(); }).then(parseGlb)))
    .catch((err) => { console.warn('3D vehicle models unavailable:', err); failed = true; });

  /* ---------- materials ---------- */
  const texCache = new Map(), matCache = new Map();
  function texture(url, u) {                       // u: [offset, repeat] along the texture's width
    const key = `${url}|${u || ''}`;
    if (texCache.has(key)) return texCache.get(key);
    const t = new THREE.TextureLoader().load(asset(url), () => {   // the browser caches the file
      for (const m of t.userData.mats || []) { m.map = t; m.color.set('#ffffff'); m.visible = true; m.needsUpdate = true; }   // grey until the drawing arrives
      t.userData.ready = true;
      if (map) map.triggerRepaint();
    });
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = renderer ? renderer.capabilities.getMaxAnisotropy() : 1;
    if (u) { t.offset.x = u[0]; t.repeat.x = u[1]; }
    texCache.set(key, t);
    return t;
  }
  function material(spec) {
    const s = typeof spec === 'string' ? { color: spec } : spec;
    const key = JSON.stringify(s);
    if (matCache.has(key)) return matCache.get(key);
    const tex = s.map ? texture(s.map, s.u) : null;
    const o = { color: new THREE.Color(tex ? (tex.userData.ready ? '#ffffff' : '#b9bcc2') : s.color || '#b0b4b9') };
    if (tex && tex.userData.ready) o.map = tex;
    if (s.alpha) { o.alphaTest = 0.5; if (tex && !tex.userData.ready) o.visible = false; }   // cut-out views (boats, shelters): only the drawing shows
    if (s.opacity != null && s.opacity < 1) Object.assign(o, { transparent: true, opacity: s.opacity, depthWrite: false });
    if (s.xray) o.depthTest = false;                 // underground: seen through the terrain surface above it
    const m = new THREE.MeshLambertMaterial(o);
    if (tex && !tex.userData.ready) (tex.userData.mats = tex.userData.mats || []).push(m);
    matCache.set(key, m);
    return m;
  }
  function define(key, model, mats = {}, opacity = 1, xray = false) { defs[key] = { model, mats, opacity, xray }; }

  // With 3D terrain MapLibre draws custom layers relative to the ground height at the screen centre, and
  // queryTerrainElevation answers relative to it too. Items carry heights above the ground, except aircraft in flight
  // (abs: altitude above sea level). Ground heights are cached above sea level on a ~5 m grid, cleared as tiles load.
  const gCache = new Map();
  const terrainOn = () => !!(map && map.getTerrain && map.getTerrain());
  const centre = () => (terrainOn() && map.transform ? map.transform.elevation || 0 : 0);   // MapLibre 4.7 internals
  // `it`, when given, is a vehicle on the surface with k (0 road, 1 rail): a bridge of that kind under it heading the
  // same way (bridges.js, MTL.deckH) lifts it onto the deck
  // Interpolate samples at fixed grid points. Caching the first moving vehicle's
  // height for the whole cell made adjacent cars jump at each cell boundary.
  function terrainSample(x, y) {
    const k = x * 1000000 + y;
    let a = gCache.get(k);
    if (a === undefined) {
      a = (map.queryTerrainElevation([x / 2e4, y / 2e4]) || 0) + centre();
      if (gCache.size > 100000) gCache.clear();
      gCache.set(k, a);
    }
    return a;
  }
  function ground(lon, lat, it) {                   // ground under a point, in the frame the layer draws in
    const deck = it && it.k != null && !it.abs && !it.y && window.MTL.deckH ? window.MTL.deckH(lon, lat, it.yaw || 0, it.k) : 0;
    if (!terrainOn()) return deck;
    const x = lon * 2e4, y = lat * 2e4, i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j;
    const row = (j) => terrainSample(i, j) * (1 - fx) + terrainSample(i + 1, j) * fx;
    return row(j) * (1 - fy) + row(j + 1) * fy - centre() + deck;
  }
  // Two wheel contact points per coach or bus. Reverse-facing cabs inherit
  // the opposite pitch. Ignore discontinuities where a different deck crosses.
  function grade(it, kx) {
    const dx = Math.cos(it.yaw) * it.span * 0.36 / kx;
    const dy = Math.sin(it.yaw) * it.span * 0.36 / 111195;
    const rise = ground(it.lon + dx, it.lat + dy, it) - ground(it.lon - dx, it.lat - dy, it);
    const slope = rise / (it.span * 0.72);
    return Math.abs(slope) <= 0.15 ? Math.atan(slope) : 0;
  }

  /* ---------- instances ---------- */
  // instance matrices are rebuilt only when a module hands over new positions or the view drifts far from the anchor
  let dirty = true, anchor = null, lastCentre = 0;
  function put(group, items) { lists[group] = items; V.changed = (V.changed || 0) + 1; dirty = true; if (map) map.triggerRepaint(); }
  function batch(key) {
    let b = batches.get(key);
    if (b) return b;
    const d = defs[key], m = d && models[d.model];
    if (!m || !scene) return null;
    const spec = (name) => {
      const sp = d.mats[name] ?? DEFAULT[name] ?? '#b0b4b9';
      return d.opacity < 1 ? { ...(typeof sp === 'string' ? { color: sp } : sp), opacity: d.opacity, ...(d.xray ? { xray: true } : {}) } : sp;
    };
    b = { mesh: null, cap: 0, model: m, mats: m.geo.groups.map((g, k) => material(spec(m.mats[k]))) };
    batches.set(key, b);
    return b;
  }
  function grow(b, n, geo, mats) {                 // (re)allocate an instanced mesh for at least n instances
    if (b.cap >= n) return;
    if (b.mesh) { scene.remove(b.mesh); b.mesh.dispose(); }
    b.cap = Math.max(64, 1 << Math.ceil(Math.log2(n)));
    b.mesh = new THREE.InstancedMesh(geo, mats, b.cap);
    b.mesh.frustumCulled = false; b.mesh.count = 0;
    b.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    if (b.order != null) b.mesh.renderOrder = b.order;
    scene.add(b.mesh);
  }
  // a model's ground shadow: its triangles seen from above, softened, on a flat quad
  function shadowTexture(m) {
    if (m.shadow) return m.shadow;
    const bx = m.box, W = 256, H = Math.max(24, Math.min(256, Math.round(256 * (bx.max.z - bx.min.z) / (bx.max.x - bx.min.x))));
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d'), p = m.geo.attributes.position.array, ix = m.geo.index.array;
    const X = (k) => (p[k * 3] - bx.min.x) / (bx.max.x - bx.min.x) * (W - 8) + 4, Z = (k) => (p[k * 3 + 2] - bx.min.z) / (bx.max.z - bx.min.z) * (H - 8) + 4;
    g.filter = 'blur(2px)'; g.fillStyle = '#fff'; g.beginPath();
    for (let k = 0; k < ix.length; k += 3) { g.moveTo(X(ix[k]), Z(ix[k])); g.lineTo(X(ix[k + 1]), Z(ix[k + 1])); g.lineTo(X(ix[k + 2]), Z(ix[k + 2])); g.closePath(); }
    g.fill();
    m.shadow = new THREE.CanvasTexture(c);
    return m.shadow;
  }
  const plane = () => { const q = new THREE.PlaneGeometry(1, 1); q.rotateX(-Math.PI / 2); return q; };
  let quad = null;
  function shadowBatch(m, level) {
    const key = `${m.geo.uuid}|${level}`;
    let b = shadows.get(key);
    if (!b) {
      b = { mesh: null, cap: 0, order: -1, mat: new THREE.MeshBasicMaterial({ color: 0x1b2026, transparent: true, opacity: level, alphaMap: shadowTexture(m), depthWrite: false }) };
      shadows.set(key, b);
    }
    return b;
  }

  /* ---------- screen positions for picking ---------- */
  const v4 = window.THREE ? new THREE.Vector4() : null, pm = window.THREE ? new THREE.Matrix4() : null;
  function project(lon, lat, alt = 0) {
    if (!lastMatrix || !map) return null;
    const m = maplibregl.MercatorCoordinate.fromLngLat([lon, lat], alt);
    v4.set(m.x, m.y, m.z, 1).applyMatrix4(pm.fromArray(lastMatrix));
    if (v4.w <= 0) return null;
    const cv = map.getCanvas();
    return { x: (v4.x / v4.w + 1) / 2 * cv.clientWidth, y: (1 - v4.y / v4.w) / 2 * cv.clientHeight };
  }
  function pick(pt, group, radius = 20) {
    let best = null, bd = radius;
    for (const it of lists[group] || []) {
      if (it.ref == null) continue;
      const p = V.eye ? V.eye(it) : project(it.lon, it.lat, (it.y || 0) + (it.abs ? -centre() : ground(it.lon, it.lat, it)) + (it.hh || 2) * (it.sy || 1));
      if (!p) continue;
      const d = Math.hypot(p.x - pt.x, p.y - pt.y);
      if (d < bd) { bd = d; best = it; }
    }
    return best;
  }

  /* ---------- the map layer ---------- */
  function makeLayer() {
    let drops = null;
    const MAXDROP = 256;
    return {
      id: 'vehicles-3d', type: 'custom', renderingMode: '3d',
      onAdd(m, gl) {
        m.on('terrain', () => { gCache.clear(); dirty = true; staticAt = 1; });
        m.on('sourcedata', (e) => { if (e.sourceId === 'dem' && e.tile) { gCache.clear(); dirty = true; if (statics.length) staticAt = Math.max(performance.now() + 1500, lastStatic + 4000); } });
        map = m;
        camera = new THREE.Camera();
        scene = new THREE.Scene();
        hemi = new THREE.HemisphereLight(0xffffff, 0x8c8a84, 2.1); scene.add(hemi);
        sunLight = new THREE.DirectionalLight(0xffffff, 1.9); sunLight.position.set(-0.5, 1, -0.45); scene.add(sunLight);
        if (sunSet) setSun(sunSet);
        renderer = new THREE.WebGLRenderer({ canvas: m.getCanvas(), context: gl, antialias: true });
        renderer.autoClear = false;
        quad = plane();
        const dg = new THREE.BufferGeometry();
        dg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAXDROP * 6), 3).setUsage(THREE.DynamicDrawUsage));
        drops = new THREE.LineSegments(dg, new THREE.LineBasicMaterial({ color: 0x16191d, transparent: true, opacity: 0.35, depthWrite: false }));
        drops.frustumCulled = false; scene.add(drops);
        loading.then(() => { ready = !failed; m.triggerRepaint(); });
      },
      render(gl, matrix) {
        if (!ready) return;
        lastMatrix = matrix.slice ? matrix.slice() : Array.from(matrix);
        const mc = map.getCenter();
        if (!anchor || Math.abs(mc.lng - anchor.lng) > 0.009 || Math.abs(mc.lat - anchor.lat) > 0.009) { anchor = { lng: mc.lng, lat: mc.lat }; dirty = true; staticAt = 1; }
        const c = anchor, origin = maplibregl.MercatorCoordinate.fromLngLat(c, 0), s = origin.meterInMercatorCoordinateUnits();
        // Use the map's projection for both the moving vehicles and static bridge meshes.
        // A fixed metres-per-degree approximation drifts several metres when panning.
        if (!c.z) {
          c.kx = 1 / (360 * s);
          c.z = (lat) => (maplibregl.MercatorCoordinate.fromLngLat([c.lng, lat]).y - origin.y) / s;
        }
        const ce = centre(); if (Math.abs(ce - lastCentre) > 0.5) { lastCentre = ce; dirty = true; staticAt = 1; }   // terrain frame moved
        if (dirty) { dirty = false; rebuild(c); }
        const z = map.getZoom();
        const needsMesh = statics.some((st) => st.visible(z));
        if (needsMesh && staticAt && performance.now() >= staticAt) {
          staticAt = 0; lastStatic = performance.now();
          const kx = c.kx;
          for (const st of statics) {
            if (st.obj) { scene.remove(st.obj); st.obj.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); }); st.obj = null; }
            try { st.obj = st.build(c, kx, (lon, lat) => ground(lon, lat)); } catch (err) { console.warn('static scenery:', err); }
            if (st.obj) scene.add(st.obj);
          }
        } else if (needsMesh && staticAt) map.triggerRepaint();
        for (const st of statics) if (st.obj) st.obj.visible = st.visible(z);
        const model = new THREE.Matrix4().makeTranslation(origin.x, origin.y, origin.z)
          .scale(new THREE.Vector3(s, -s, s)).multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2));
        camera.projectionMatrix = new THREE.Matrix4().fromArray(matrix).multiply(model);
        renderer.resetState();
        // the 3D city (city.js) places its tiles in this frame
        if (V.world) try { V.world({ anchor: c, origin, s, ce, terrain: terrainOn(), scene, renderer, camera, light: sunSet || LIGHT, shadow: SUN }); } catch (err) { console.warn('city:', err); V.world = null; }
        renderer.setViewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
        renderer.render(scene, camera);
      },
    };
    function rebuild(c) {
        const kx = c.kx;
        const M = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), up = new THREE.Vector3(0, 1, 0);
        const pos = new THREE.Vector3(), sc = new THREE.Vector3();
        // count instances first so every mesh is big enough
        const need = new Map(), needS = new Map();
        for (const g in lists) for (const it of lists[g]) {
          const b = batch(it.v); if (!b) continue;
          need.set(b, (need.get(b) || 0) + 1);
          if (it.sh) { const sb = shadowBatch(b.model, it.sh); needS.set(sb, [b.model, (needS.get(sb)?.[1] || 0) + 1]); }
        }
        for (const b of batches.values()) { if (need.has(b)) grow(b, need.get(b), b.model.geo, b.mats); if (b.mesh) b.mesh.count = 0; }
        for (const [sb, [mdl, n]] of needS) grow(sb, n, quad, sb.mat);
        for (const sb of shadows.values()) if (sb.mesh) sb.mesh.count = 0;
        const dp = drops.geometry.attributes.position.array;
        let nd = 0;
        for (const g in lists) for (const it of lists[g]) {
          const b = batches.get(it.v); if (!b || !b.mesh) continue;
          const gnd = ground(it.lon, it.lat, it), g = it.abs ? -centre() : gnd;
          const x = (it.lon - c.lng) * kx, z = c.z(it.lat), y = it.abs ? Math.max((it.y || 0) + g, gnd) : (it.y || 0) + g, yaw = it.yaw || 0;
          const sx = it.sx || 1, sy = it.sy || 1, sz = it.sz || 1;
          pos.set(x, y, z); e.set(it.roll || 0, yaw, it.span ? grade(it, kx) : it.pitch || 0, 'YZX'); q.setFromEuler(e); sc.set(sx, sy, sz);
          b.mesh.setMatrixAt(b.mesh.count++, M.compose(pos, q, sc));
          if (it.sh) {
            const sb = shadows.get(`${b.model.geo.uuid}|${it.sh}`), bx = b.model.box;
            const cx = (bx.min.x + bx.max.x) / 2 * sx, cz = (bx.min.z + bx.max.z) / 2 * sz, cs = Math.cos(yaw), sn = Math.sin(yaw);
            const lift = Math.min(y - gnd, 900) + (bx.max.y * sy) / 2;
            pos.set(x + cx * cs + cz * sn + SUN[0] * lift, gnd + 0.05, z - cx * sn + cz * cs + SUN[1] * lift);
            q.setFromAxisAngle(up, yaw); sc.set((bx.max.x - bx.min.x) * sx, 1, (bx.max.z - bx.min.z) * sz);
            sb.mesh.setMatrixAt(sb.mesh.count++, M.compose(pos, q, sc));
          }
          if (it.drop && y - gnd > 15 && nd < MAXDROP) { dp.set([x, y, z, x, gnd, z], nd * 6); nd++; }
        }
        for (const b of batches.values()) if (b.mesh) { b.mesh.visible = b.mesh.count > 0; b.mesh.instanceMatrix.needsUpdate = true; }
        for (const b of shadows.values()) if (b.mesh) { b.mesh.visible = b.mesh.count > 0; b.mesh.instanceMatrix.needsUpdate = true; }
        drops.geometry.setDrawRange(0, nd * 2); drops.geometry.attributes.position.needsUpdate = true; drops.visible = nd > 0;
    }
  }
})();
