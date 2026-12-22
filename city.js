/* The 3D city: every building and tree of the region from data/city (scripts/build_city.py), drawn in the same three.js
   scene as the trains. Close up each building has floors, windows, shops and a water tank from a shader; from far away the
   taller ones make a skyline. At night (sun.js) windows light up. Registers with app.js via window.MTL. */
(() => {
  'use strict';
  const MTL = window.MTL;
  if (!MTL || !MTL.v3d || !window.THREE || !window.Worker) return;
  const V = MTL.v3d, Z = 14, T = 8192, phone = () => matchMedia('(max-width: 700px)').matches || (navigator.deviceMemory || 8) <= 4;
  const SKY_Z = 11.2, FULL_Z = 14, TREE_Z = 14.6, SHADOW_Z = 14.8;
  let map = null, index = null, on = true, scene = null, frame = null, worker = null, sky = {}, lastView = '', lastTick = 0;
  const tiles = new Map(), waiting = new Map(); let seq = 0, busy = 0;

  /* ---------- the look ---------- */
  const U = {
    uCentre: { value: 0 }, uTerrain: { value: 1 }, uK: { value: 0.282 }, uSun: { value: new THREE.Vector3(-0.42, 0.84, -0.38) },
    uSunC: { value: new THREE.Color(1, 1, 1) }, uSky: { value: new THREE.Color(1, 1, 1) }, uDark: { value: 0 }, uGta: { value: 1 },
    uEye: { value: new THREE.Vector3() }, uAim: { value: new THREE.Vector3() }, uCut: { value: 0 }, uHaze: { value: new THREE.Color('#dfe6ee') },
    uShadow: { value: new THREE.Vector2(0.26, 0.26) }, uFar: { value: 9000 },
  };
  const HEAD = `
    uniform float uCentre, uTerrain, uK, uDark, uGta, uCut, uFar; uniform vec3 uSun, uSunC, uSky, uEye, uAim, uHaze; uniform vec2 uShadow;`;
  const COMMON = `${HEAD}
    float h1(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
    float h2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    // a followed train stays in sight: buildings between it and the camera are thinned out
    void window_() {
      if (uCut < 0.5) return;
      vec3 d = uAim - uEye; float t = dot(vWorld - uEye, d) / dot(d, d);
      if (t <= 0.0 || t >= 0.97) return;
      float r = distance(vWorld, uEye + d * t), R = 10.0 + 26.0 * t;
      if (r < R && h2(floor(gl_FragCoord.xy)) > smoothstep(R * 0.55, R, r)) discard;
    }
    vec3 lit(vec3 c, vec3 n) {
      float day = 1.0 - uDark, d = max(dot(n, uSun), 0.0);
      vec3 l = uSky * (0.74 + 0.10 * n.y + 0.06 * n.x) + uSunC * d * 0.42;
      return c * l * mix(1.0, 0.52, uDark);
    }
    vec3 haze(vec3 c) { float d = distance(vWorld, uEye); return mix(c, uHaze, 0.72 * smoothstep(uFar * 0.25, uFar, d)); }
    vec3 wallColour(float seed, float kind, vec3 roof) {
      float r = h1(seed), s = h1(seed + 3.7);
      vec3 c = r < .16 ? vec3(.93,.87,.76) : r < .30 ? vec3(.87,.84,.79) : r < .42 ? vec3(.91,.79,.68) : r < .54 ? vec3(.80,.84,.88) : r < .64 ? vec3(.95,.93,.89)
        : r < .74 ? vec3(.88,.73,.62) : r < .82 ? vec3(.78,.85,.77) : r < .91 ? vec3(.96,.89,.72) : vec3(.86,.78,.84);
      if (kind == 1.0) c = r < .5 ? vec3(.47,.62,.73) : r < .8 ? vec3(.55,.67,.71) : vec3(.68,.70,.75);
      if (kind == 2.0) c = r < .5 ? vec3(.80,.82,.84) : r < .75 ? vec3(.62,.70,.77) : vec3(.84,.79,.71);
      if (kind == 3.0) c = r < .2 ? vec3(.45,.65,.78) : r < .38 ? vec3(.88,.75,.60) : r < .54 ? vec3(.62,.76,.68) : r < .7 ? vec3(.86,.60,.55) : r < .85 ? vec3(.80,.78,.75) : vec3(.94,.83,.52);
      if (kind == 4.0) c = vec3(.96,.92,.84);
      if (kind == 5.0) c = r < .35 ? vec3(.92,.91,.90) : r < .55 ? vec3(.84,.80,.75) : r < .75 ? vec3(.76,.80,.85) : r < .9 ? vec3(.93,.86,.78) : vec3(.62,.66,.72);
      if (kind == 6.0) return roof;
      return c * (0.9 + 0.16 * s);
    }`;
  const wallV = `${HEAD}
    attribute vec4 a, b; attribute vec4 col; varying vec3 vWorld; varying vec4 vF; varying float vH; varying vec3 vC; varying float vKind; varying vec3 vN;
    void main() {
      vec2 p = mix(a.xy, a.zw, position.x); float y0 = b.w * 0.1, H = b.x * 0.1, foot = y0 > 0.0 ? y0 : -3.0 * uTerrain;
      float y = mix(foot, H, position.y); vec2 d = (a.zw - a.xy) * uK; float L = max(length(d), 0.01);
      vN = vec3(d.y, 0.0, -d.x) / L; vF = vec4(position.x * L, y, L, b.z); vH = H; vC = col.rgb / 255.0; vKind = col.a * 255.0 > 200.0 ? 0.0 : col.a;
      vec4 w = modelMatrix * vec4(p.x, y + b.y * 0.1 * uTerrain - uCentre, p.y, 1.0); vWorld = w.xyz;
      gl_Position = projectionMatrix * viewMatrix * w;
    }`;
  const wallF = `${COMMON.replace('float h1', 'varying vec3 vWorld; varying vec4 vF; varying float vH; varying vec3 vC; varying float vKind; varying vec3 vN;\n    float h1')}
    void main() {
      window_();
      float seed = vF.w, kind = floor(vKind + .5), y = vF.y; vec3 n = normalize(vN), c = wallColour(seed, kind, vC), glow = vec3(0.0);
      float ao = mix(.80, 1.0, smoothstep(-1.0, 10.0, y));
      if (kind != 6.0) {
        float fh = kind == 1.0 ? 3.8 : kind == 3.0 ? 2.7 : kind == 2.0 ? 4.6 : 3.1, nf = max(1.0, floor(vH / fh + .35)), bw = kind == 1.0 ? 1.6 : kind == 2.0 ? 5.5 : kind == 3.0 ? 2.8 : 2.9;
        float nb = max(1.0, floor(vF.z / bw)); vec2 g = vec2(vF.x / vF.z * nb, y / vH * nf), f = fract(g), id = floor(g);
        float blur = clamp(max(fwidth(g.x), fwidth(g.y)) * 1.6 - .25, 0.0, 1.0), r = h2(id + seed * .017), ground = step(y, vH / nf);
        vec4 w = kind == 1.0 ? vec4(.05, .95, .10, .90) : kind == 5.0 ? vec4(.12, .88, .22, .84) : kind == 3.0 ? vec4(.34, .68, .36, .74) : vec4(.24, .76, .32, .80);
        vec2 e = fwidth(g) * .7 + .001;
        float win = smoothstep(w.x - e.x, w.x + e.x, f.x) * (1.0 - smoothstep(w.y - e.x, w.y + e.x, f.x)) * smoothstep(w.z - e.y, w.z + e.y, f.y) * (1.0 - smoothstep(w.w - e.y, w.w + e.y, f.y));
        if (kind == 2.0) win *= step(.72, r) * .7;
        if (kind == 3.0) win *= step(.35, r);
        if (vF.z < 1.6) win = 0.0;
        vec3 glass = mix(vec3(.36,.43,.52), vec3(.62,.74,.84), .55 * r + .35 * max(n.z * -.5 + .5, 0.0)); if (kind == 1.0) glass = mix(c * .75, vec3(.62,.76,.86), .25 + .35 * r);
        float mean = kind == 1.0 ? .7 : kind == 5.0 ? .46 : kind == 2.0 ? .07 : kind == 3.0 ? .09 : .25;
        // balcony slabs and the stain under each floor
        if (kind == 0.0 || kind == 5.0) { float slab = (1.0 - smoothstep(.0, .10, f.y)) * (1.0 - blur); c *= 1.0 - .16 * slab; if (h1(seed + id.x * 7.0) < .4 && f.y < .30) c *= 1.0 - .13 * (1.0 - blur); }
        if (kind == 2.0) c *= 1.0 - .07 * step(.5, fract(vF.x * 1.4)) * (1.0 - clamp(fwidth(vF.x) * 2.0, 0.0, 1.0));
        float shop = ground * step(6.5, vH) * step(4.0, vF.z) * step(h1(seed + 9.0), kind == 0.0 ? .62 : .25) * step(kind, 0.5);
        c = mix(c, glass, mix(win, mean, blur) * (1.0 - shop));
        if (shop > .5) {                                          // shop fronts: shutters below, painted boards above
          vec3 board = .5 + .45 * cos(6.283 * (h2(vec2(id.x, seed)) + vec3(0.0, .33, .67)));
          c = mix(f.y > .66 ? board : mix(vec3(.30,.31,.33), vec3(.52,.53,.55), step(.5, r)), c, blur * .5); glow += f.y > .66 ? board * .55 * uDark : vec3(1.0, .80, .5) * .5 * uDark * step(.45, r);
        }
        float hour = kind == 1.0 ? .30 : kind == 3.0 ? .55 : .38, on = step(h2(id * 1.7 + seed * .031), hour);
        vec3 warm = mix(vec3(1.0,.74,.40), vec3(.86,.93,1.0), step(.62, h2(id + seed * .07)));
        glow += warm * uDark * (1.0 - shop) * mix(win * on * (.75 + .5 * r), mean * hour * (1.4 + 2.6 * step(.62, h2(floor(id / 2.0) + seed * .013))), blur);
        glow += vec3(1.0, .62, .28) * uDark * .30 * (1.0 - smoothstep(0.0, 9.0, y));   // street light on the lowest floors
      }
      c = lit(mix(c, c * vec3(.985,.96,1.02), uGta) * ao, n) + glow;
      gl_FragColor = vec4(haze(c), 1.0);
    }`;
  const roofV = `${HEAD}
    attribute vec4 b; attribute vec4 col; varying vec3 vWorld; varying vec3 vC; varying float vKind;
    void main() {
      vec4 w = modelMatrix * vec4(position.x, b.x * 0.1 + b.y * 0.1 * uTerrain - uCentre, position.y, 1.0); vWorld = w.xyz; vC = col.rgb / 255.0; vKind = col.a;
      gl_Position = projectionMatrix * viewMatrix * w;
    }`;
  const roofF = `${COMMON.replace('float h1', 'varying vec3 vWorld; varying vec3 vC; varying float vKind;\n    float h1')}
    void main() {
      window_();
      float g = dot(vC, vec3(.33)), k = floor(vKind + .5); vec3 c = mix(vec3(g), vC, .8); c = pow(clamp(c, 0.0, 1.0), vec3(.72));
      c = k == 6.0 ? vC : k == 3.0 ? mix(mix(c, vec3(.62,.68,.76), .3), h1(floor(vC.r * 97.0 + vC.b * 31.0)) < .3 ? vec3(.35,.55,.78) : vec3(.74,.66,.60), .3) : mix(c, vec3(.88,.86,.84), .5);
      c = mix(c, c * vec3(1.0,.985,1.05) + .02, uGta);
      gl_FragColor = vec4(haze(lit(clamp(c, 0.0, 1.0), vec3(0.0, 1.0, 0.0))), 1.0);
    }`;
  // shadows on the ground: every wall and roof slid along the light, painted once per pixel through the stencil
  const shWall = `${HEAD}
    attribute vec4 a, b; void main() { vec2 p = mix(a.xy, a.zw, position.x);
      vec4 w = modelMatrix * vec4(p.x, b.y * 0.1 * uTerrain - uCentre + 0.12, p.y, 1.0); w.xz += uShadow * b.x * 0.1 * position.y; gl_Position = projectionMatrix * viewMatrix * w; }`;
  const shRoof = `${HEAD}
    attribute vec4 b; void main() { vec4 w = modelMatrix * vec4(position.x, b.y * 0.1 * uTerrain - uCentre + 0.12, position.y, 1.0); w.xz += uShadow * b.x * 0.1; gl_Position = projectionMatrix * viewMatrix * w; }`;
  const shF = 'uniform float uDark; void main() { gl_FragColor = vec4(0.10, 0.09, 0.17, 0.30 * (1.0 - 0.7 * uDark)); }';
  const treeV = `${HEAD}
    attribute vec4 a; attribute vec3 tint; varying vec3 vWorld; varying vec3 vC; varying vec3 vN2;
    void main() {
      float H = a.z * 0.1, s = fract(a.x * 0.137 + a.y * 0.371), an = s * 6.283; mat2 R = mat2(cos(an), -sin(an), sin(an), cos(an));
      vec3 p = position; p.xz = R * p.xz; vec4 w = modelMatrix * vec4(a.x, a.w * 0.1 * uTerrain - uCentre, a.y, 1.0);
      w.xyz += p * H * vec3(0.85 + 0.3 * s, 1.0, 0.85 + 0.3 * s); vWorld = w.xyz; vC = tint * (0.82 + 0.36 * s); vN2 = vec3(R * normal.xz, normal.y).xzy;
      gl_Position = projectionMatrix * viewMatrix * w;
    }`;
  const treeF = `${COMMON.replace('float h1', 'varying vec3 vWorld; varying vec3 vC; varying vec3 vN2;\n    float h1')}
    void main() { window_(); gl_FragColor = vec4(haze(lit(vC, normalize(vN2))), 1.0); }`;
  const mat = (v, f, o = {}) => new THREE.ShaderMaterial({ uniforms: U, vertexShader: v, fragmentShader: f, side: THREE.DoubleSide, extensions: { derivatives: true }, ...o });
  const once = { transparent: true, depthWrite: false, stencilWrite: true, stencilRef: 0, stencilFunc: THREE.EqualStencilFunc, stencilZPass: THREE.IncrementStencilOp };
  const M = { wall: mat(wallV, wallF), roof: mat(roofV, roofF), shWall: mat(shWall, shF, once), shRoof: mat(shRoof, shF, once), tree: mat(treeV, treeF) };

  /* ---------- geometry ---------- */
  const QUAD = new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]);
  const BOX = new THREE.Sphere(new THREE.Vector3(T / 2, 0, T / 2), 1e9);
  function meshes(p, x0, y0, size) {                              // walls and roofs of one packed set
    if (!p.idx.length) return null;
    const w = new THREE.InstancedBufferGeometry();
    w.setAttribute('position', new THREE.BufferAttribute(QUAD, 3)); w.setIndex([0, 1, 2, 0, 2, 3]);
    w.setAttribute('a', new THREE.InstancedBufferAttribute(p.a, 4)); w.setAttribute('b', new THREE.InstancedBufferAttribute(p.b, 4)); w.setAttribute('col', new THREE.InstancedBufferAttribute(p.wc, 4));
    const r = new THREE.BufferGeometry(), pos = new Float32Array(p.rp.length / 4 * 3);
    for (let i = 0, j = 0; i < p.rp.length; i += 4, j += 3) { pos[j] = p.rp[i]; pos[j + 1] = p.rp[i + 1]; }
    r.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const hb = new Uint16Array(p.rp.length); for (let i = 0; i < hb.length; i += 4) { hb[i] = p.rp[i + 2]; hb[i + 1] = p.rp[i + 3]; }
    r.setAttribute('b', new THREE.BufferAttribute(hb, 4)); r.setAttribute('col', new THREE.BufferAttribute(p.rc, 4)); r.setIndex(new THREE.BufferAttribute(p.idx, 1));
    const g = new THREE.Group(); g.userData = { cuts: p.cuts, w, r, top: p.top, x0, y0, size };
    const add = (geo, m, order) => { const o = new THREE.Mesh(geo, m); o.frustumCulled = false; o.renderOrder = order; o.matrixAutoUpdate = true; g.add(o); return o; };
    g.userData.shadow = [add(w, M.shWall, -3), add(r, M.shRoof, -3)]; add(w, M.wall, 0); add(r, M.roof, 0);
    return g;
  }
  function lod(g, k) {                                            // 0 far, 1 middle, 2 all
    const [n, i] = g.userData.cuts[k]; g.userData.w.instanceCount = n; g.userData.r.setDrawRange(0, i);
  }
  const TREE = (() => {                                           // unit-height trees: broad crown, palm, mangrove clump
    const merge = (parts) => {
      const pos = [], nor = [], tint = [];
      for (const [g0, c] of parts) { const g = g0.index ? g0.toNonIndexed() : g0; g.computeVertexNormals(); const p = g.attributes.position.array, n = g.attributes.normal.array, C = new THREE.Color(c);
        C.convertLinearToSRGB(); for (let i = 0; i < p.length; i++) { pos.push(p[i]); nor.push(n[i]); } for (let i = 0; i < p.length / 3; i++) tint.push(C.r, C.g, C.b); }
      return { pos: new Float32Array(pos), nor: new Float32Array(nor), tint: new Float32Array(tint) };
    };
    const ball = (r, x, y, z, sy = 1) => new THREE.IcosahedronGeometry(r, 0).scale(1, sy, 1).translate(x, y, z), stem = (r, h) => new THREE.CylinderGeometry(r * .7, r, h, 4, 1, true).translate(0, h / 2, 0);
    const fronds = []; for (let i = 0; i < 7; i++) { const a = i * Math.PI * 2 / 7, g = new THREE.BufferGeometry(), c = Math.cos(a), s = Math.sin(a), w = .05;
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-s * w, .97, c * w, s * w, .97, -c * w, c * .2, 1.04, s * .2, s * w, .97, -c * w, c * .36, .86, s * .36, c * .2, 1.04, s * .2, -s * w, .97, c * w, c * .2, 1.04, s * .2, c * .36, .86, s * .36]), 3)); fronds.push([g, i % 2 ? '#5d9a4a' : '#4b8740']); }
    return [merge([[stem(.045, .5), '#7a5f48'], [ball(.36, 0, .62, 0, .95), '#4f8f4b'], [ball(.26, .2, .5, .12, .85), '#437f45'], [ball(.24, -.17, .52, -.14, .9), '#5b9b52']]),
      merge([[stem(.022, .98), '#8b765c'], ...fronds]), merge([[ball(.62, 0, .45, 0, .8), '#3f7a50'], [ball(.45, .5, .35, .3, .8), '#4a8757']])];
  })();
  function treeMesh(data, k) {
    if (!data.length) return null;
    const g = new THREE.InstancedBufferGeometry(), t = TREE[k];
    g.setAttribute('position', new THREE.BufferAttribute(t.pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(t.nor, 3)); g.setAttribute('tint', new THREE.BufferAttribute(t.tint, 3));
    g.setAttribute('a', new THREE.InstancedBufferAttribute(data, 4)); g.instanceCount = data.length / 4;
    const m = new THREE.Mesh(g, M.tree); m.frustumCulled = false; return m;
  }

  /* ---------- tiles ---------- */
  const ask = (kind, url) => new Promise((ok, no) => { const id = ++seq; waiting.set(id, [ok, no]); worker.postMessage({ id, kind, url: new URL(MTL.asset(url), location.href).href }); });
  function load(key, x, y) {
    const t = { key, x, y, at: performance.now(), obj: null, state: 'loading' }; tiles.set(key, t); busy++;
    ask('tile', `data/city/${key}.bin`).then((r) => {
      if (!tiles.has(key)) return;
      t.obj = new THREE.Group(); t.quarters = []; t.kits = []; t.trees = [];
      r.quarters.forEach((q, i) => {
        const x0 = x + (i & 1) / 2, y0 = y + (i >> 1) / 2, m = meshes(q, x0, y0, .5), k = meshes(q.kit, x0, y0, .5);
        if (m) { t.quarters.push(m); t.obj.add(m); } if (k) { for (const s of k.userData.shadow) k.remove(s); lod(k, 2); t.kits.push(k); t.obj.add(k); }
      });
      r.trees.forEach((d, k) => { const m = treeMesh(d, k); if (m) { t.trees.push(m); t.obj.add(m); } });
      t.n = r.n; t.state = 'ready'; t.obj.scale.set(1, 1, 1); scene.add(t.obj); frame = null; map.triggerRepaint();
    }).catch((err) => { t.state = 'failed'; console.warn('city tile:', err); }).finally(() => { busy--; lastView = ''; if (map) map.triggerRepaint(); });
  }
  function drop(t) { if (t.obj) { scene.remove(t.obj); t.obj.traverse((o) => o.geometry && o.geometry.dispose()); } tiles.delete(t.key); }
  // tiles in view, nearest to the camera's target first
  function wanted() {
    const tr = map.transform, c = map.getCenter(), n = 2 ** Z, cx = (c.lng + 180) / 360 * n, cy = maplibregl.MercatorCoordinate.fromLngLat(c).y * n;
    const near = map.getZoom() >= 16.2 ? 2.2 : 3.4, keep = phone() ? 5 : 14;
    let list; try { list = tr.coveringTiles({ tileSize: 512, minzoom: Z, maxzoom: Z, roundZoom: true, renderWorldCopies: false }).map((t) => t.canonical); } catch (e) { list = []; }
    const seen = new Set(list.map((t) => `${t.x}_${t.y}`)); const x0 = Math.floor(cx), y0 = Math.floor(cy);
    if (!seen.has(`${x0}_${y0}`)) list.push({ x: x0, y: y0 });
    return list.map((t) => ({ key: `${t.x}_${t.y}`, x: t.x, y: t.y, d: Math.hypot(t.x + .5 - cx, t.y + .5 - cy) })).filter((t) => index.tiles[t.key] && t.d < near).sort((a, b) => a.d - b.d).slice(0, keep);
  }
  const _m = new THREE.Matrix4(), _f = new THREE.Frustum(), _b = new THREE.Box3();
  function place(o, x, y, size, f) {                              // tile units -> metres round the anchor
    const n = 2 ** Z, k = 1 / (n * T * f.s); o.position.set((x / n - f.origin.x) / f.s, 0, (y / n - f.origin.y) / f.s); o.scale.set(k, 1, k); return k;
  }
  // called by vehicles.js before each frame, in its frame: metres round the anchor, y up from the ground at the centre
  function world(f) {
    if (!index || !worker) return;
    scene = f.scene; const z = map.getZoom(), show = on && z >= SKY_Z, full = show && z >= FULL_Z;
    if (sky.root) sky.root.visible = show;
    if (!show) { for (const t of tiles.values()) if (t.obj) t.obj.visible = false; return; }
    const now = performance.now(), b = map.getBounds(), view = `${Math.round(z * 8)}|${map.getCenter().lng.toFixed(3)}|${map.getCenter().lat.toFixed(3)}|${Math.round(map.getBearing() / 8)}|${Math.round(map.getPitch() / 6)}`;
    if (full && view !== lastView && now - lastTick > 120) {
      lastView = view; lastTick = now;
      const want = wanted(), keys = new Set(want.map((t) => t.key));
      for (const t of want) { const h = tiles.get(t.key); if (h) h.at = now; else if (busy < 3) load(t.key, t.x, t.y); else lastView = ''; }
      const old = [...tiles.values()].filter((t) => !keys.has(t.key) && t.state !== 'loading').sort((a, b) => a.at - b.at);
      while (tiles.size > (phone() ? 8 : 24) && old.length) drop(old.shift());
    }
    const moved = !frame || frame.c !== f.anchor; if (moved) frame = { c: f.anchor };
    // light, camera, look
    U.uCentre.value = f.ce; U.uTerrain.value = f.terrain ? 1 : 0; U.uDark.value = MTL.dark || 0; U.uGta.value = document.body.classList.contains('gta') ? 1 : 0;
    U.uSun.value.set(...f.light.dir).normalize(); U.uShadow.value.set(f.shadow[0], f.shadow[1]); const si = f.light.sun[1] / 1.9;
    U.uSunC.value.setHex(f.light.sun[0], THREE.LinearSRGBColorSpace).multiplyScalar(si); U.uSky.value.setHex(f.light.sky[0], THREE.LinearSRGBColorSpace);
    U.uHaze.value.set('#dfe6ee').convertLinearToSRGB().lerp(new THREE.Color('#1a2244').convertLinearToSRGB(), U.uDark.value);
    const cam = map.transform.getCameraPosition ? map.transform.getCameraPosition() : null;
    if (cam) { const m = maplibregl.MercatorCoordinate.fromLngLat(cam.lngLat); U.uEye.value.set((m.x - f.origin.x) / f.s, cam.altitude - f.ce, (m.y - f.origin.y) / f.s); }
    const aim = MTL.followed && MTL.followed(); U.uCut.value = aim && z > 14.5 ? 1 : 0;
    if (aim) { const m = maplibregl.MercatorCoordinate.fromLngLat(aim); U.uAim.value.set((m.x - f.origin.x) / f.s, V.ground(aim[0], aim[1]) + 2, (m.y - f.origin.y) / f.s); }
    U.uFar.value = Math.max(5000, U.uEye.value.length() * 4);
    _f.setFromProjectionMatrix(_m.copy(f.camera.projectionMatrix));
    const seen = (g, k) => { const u = g.userData, m = g.position; _b.min.set(m.x, -400, m.z); _b.max.set(m.x + T * u.size * k, u.top + 60, m.z + T * u.size * k);
      // the mirrored projection keeps the frustum planes valid: it is built from the full matrix
      return _f.intersectsBox(_b); };
    const n = 2 ** Z, done = new Set(); let drawn = 0;
    for (const t of tiles.values()) {
      if (t.state !== 'ready') continue;
      t.obj.visible = full && Math.hypot(t.x + .5 - (map.getCenter().lng + 180) / 360 * n, t.y + .5 - maplibregl.MercatorCoordinate.fromLngLat(map.getCenter()).y * n) < 4.2;
      if (!t.obj.visible) continue; done.add(t.key);
      let k = 1; for (const g of [...t.quarters, ...t.kits]) { g.position.y = 0; k = place(g, t.x, t.y, 1, f); } for (const m of t.trees) place(m, t.x, t.y, 1, f);
      const half = T / 2 * k, part = (g) => { const u = g.userData, X = g.position.x + (u.x0 - t.x) * 2 * half, Y = g.position.z + (u.y0 - t.y) * 2 * half;
        _b.min.set(X, -400, Y); _b.max.set(X + half, u.top + 60, Y + half); return { hit: _f.intersectsBox(_b), d: Math.hypot(X + half / 2 - U.uEye.value.x, Y + half / 2 - U.uEye.value.z) }; };
      for (const g of t.quarters) {
        const { hit, d } = part(g); g.visible = hit; if (!hit) continue;
        lod(g, d > 4200 ? 0 : d > 2400 && z < 15.5 ? 1 : 2); for (const s of g.userData.shadow) s.visible = z >= SHADOW_Z && d < 2600 && U.uDark.value < .95; drawn += g.userData.w.instanceCount;
      }
      for (const g of t.kits) { const { hit, d } = part(g); g.visible = hit && d < 1500; }
      for (const m of t.trees) m.visible = z >= TREE_Z;
    }
    if (sky.root) for (const g of sky.root.children) {
      const k = place(g, g.userData.x0, g.userData.y0, 1, f); g.visible = !done.has(g.userData.key) && seen(g, k); if (g.visible) drawn += g.userData.w.instanceCount;
    }
    U.uK.value = 1 / (2 ** Z * T * f.s); MTL.city.walls = drawn;
    f.renderer.clearStencil();
    if (busy || lastView === '') map.triggerRepaint();
  }
  function setOn(v) {
    on = v; for (const id of ['buildings-3d', 'bld-keep']) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', on ? 'none' : 'visible'); map.triggerRepaint();
  }
  async function init(m) {
    map = m;
    const r = await fetch(MTL.asset('data/city/index.json')); if (!r.ok) throw new Error('city index');   // app.js keeps the base map's own buildings
    index = await r.json();
    worker = new Worker(MTL.asset('city-worker.js'));
    worker.onmessage = ({ data }) => { const w = waiting.get(data.id); waiting.delete(data.id); if (w) data.err ? w[1](new Error(data.err)) : w[0](data.r); };
    MTL.city.index = index; V.world = world; setOn(true);
    const s = await ask('sky', 'data/city/skyline.bin'), root = new THREE.Group();
    for (const [key, p] of Object.entries(s)) {
      const [x, y] = key.split('_').map(Number), g = meshes(p, x, y, 1); if (!g) continue;
      for (const q of g.userData.shadow) g.remove(q); lod(g, 2); g.userData.key = key; root.add(g);
    }
    sky.root = root; const add = () => { if (scene) scene.add(root); else requestAnimationFrame(add); }; add(); map.triggerRepaint();
  }
  MTL.city = { setOn, get on() { return on; }, tiles, U, walls: 0 };
  MTL.layers.push({ id: 'city', init });
})();
