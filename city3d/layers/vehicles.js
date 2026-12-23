/* Live trains, buses, ferries, aircraft and airside vehicles in the city: the same lists app.js, bus.js, ferry.js, air.js and
   airside.js give the map (vehicles.js, MTL.v3d.put), drawn with the city's light. Trains further off are dots in their
   line's colour. In dev.html, without the live map, there is nothing to show. */
let V = null, seen = -1, wait = 0, near = 0, cast = 0, dots = null, group = null, shown = [];
const batches = new Map(), geos = new Map(), mats = new Map();

// how a painted side lights up after dark: the drawings' dark panes glow, everything else stays paint
const WINDOWS = `
  vec3 px = diffuseColor.rgb; float lum = dot(px, vec3(.3, .6, .1));
  float pane = smoothstep(.10, .035, lum) * smoothstep(.40, .48, vUv2.y) * (1.0 - smoothstep(.80, .86, vUv2.y));
  roughnessFactor = mix(.42, .12, pane); metalnessFactor = .15;
  emis = mix(vec3(1.0, .86, .62), vec3(.85, .93, 1.0), uCool) * pane * uDark * uGlow;`;

function material(ctx, spec, slot) {
  const s = typeof spec === 'string' ? { color: spec } : spec, side = /^side/.test(slot), key = JSON.stringify([s, side]);
  if (mats.has(key)) return mats.get(key);
  const { THREE } = ctx, p = { side: s.alpha ? THREE.DoubleSide : THREE.FrontSide };
  if (s.map) {
    const base = ctx.loadTexture(s.map, { srgb: true, repeat: false }); p.map = base;
    if (s.u) { p.map = base.clone(); p.map.wrapS = THREE.RepeatWrapping; p.map.offset.x = s.u[0]; p.map.repeat.x = s.u[1]; const t = p.map; const copy = () => { if (base.image && base.image.width) { t.image = base.image; t.needsUpdate = true; } else setTimeout(copy, 200); }; copy(); }
  } else p.color = new THREE.Color(s.color || '#b0b4b9');
  if (s.alpha) p.alphaTest = 0.5;
  if (s.opacity != null && s.opacity < 1) Object.assign(p, { transparent: true, opacity: s.opacity, depthWrite: false });
  const glass = slot === 'glass', lamp = /lamp|light/.test(slot);
  const m = ctx.material({
    params: p, uniforms: { uGlow: { value: 1.6 }, uCool: { value: s.map && /metro|ac_|ld_vb/.test(s.map) ? 1 : 0 } },
    vertexHead: 'varying vec2 vUv2;', vertex: 'vUv2 = uv;', depthVertex: '',
    fragmentHead: 'uniform float uGlow, uCool; varying vec2 vUv2;',
    color: s.map && side ? WINDOWS : glass ? 'roughnessFactor = .08; metalnessFactor = .3; emis = vec3(1.0, .85, .6) * uDark * .35;' : lamp ? 'emis = diffuseColor.rgb * (.4 + 3.0 * uDark);'
      : /wheel|metal|under|engine/.test(slot) ? 'roughnessFactor = .5; metalnessFactor = .5;' : 'roughnessFactor = .55; metalnessFactor = .1;',
  });
  mats.set(key, m); return m;
}
function geometry(ctx, name) {              // the live map's models, their arrays shared with this renderer
  if (geos.has(name)) return geos.get(name);
  const src = V.models[name]; if (!src) return null;
  const { THREE } = ctx, g = new THREE.BufferGeometry(), a = src.geo.attributes;
  for (const k of ['position', 'normal', 'uv']) g.setAttribute(k, new THREE.BufferAttribute(a[k].array, a[k].itemSize));
  g.setIndex(new THREE.BufferAttribute(src.geo.index.array, 1)); for (const q of src.geo.groups) g.addGroup(q.start, q.count, q.materialIndex);
  g.userData.shared = true; const o = { g, slots: src.mats }; geos.set(name, o); return o;
}
function batch(ctx, v, n) {
  let b = batches.get(v);
  if (!b) {
    const d = V.defs[v], m = d && geometry(ctx, d.model); if (!m) return null;
    b = { mesh: null, cap: 0, n: 0, g: m.g, mats: m.slots.map((s) => { const sp = d.mats[s] ?? V.DEFAULT[s] ?? '#b0b4b9'; return material(ctx, d.opacity < 1 ? { ...(typeof sp === 'string' ? { color: sp } : sp), opacity: d.opacity } : sp, s); }) };
    batches.set(v, b);
  }
  if (b.cap < n) {
    if (b.mesh) { group.remove(b.mesh); b.mesh.dispose(); }
    b.cap = Math.max(16, 1 << Math.ceil(Math.log2(n))); b.mesh = new ctx.THREE.InstancedMesh(b.g, b.mats, b.cap);
    b.mesh.frustumCulled = false; b.mesh.castShadow = b.mesh.receiveShadow = true; b.mesh.instanceMatrix.setUsage(ctx.THREE.DynamicDrawUsage); b.mesh.userData.cast = 0; ctx.castFirst(b.mesh); group.add(b.mesh);
  }
  return b;
}

let M, Q, E, P, S, wide, frustum, ball; const at = { x: 0, z: 0, b: 0, p: 0 };
// where an item stands: [x, y, z] of its origin
export function spot(ctx, it) {
  const [x, z] = ctx.geo.toLocal(it.lon, it.lat), g = ctx.groundHeight(x, z);
  if (it.abs) return [x, Math.max(it.y || 0, g), z];
  let deck = 0;
  if (it.k != null && !it.y) { const R = ctx.layers.rail; deck = R && R.deckHeight ? R.deckHeight(it.lon, it.lat, it.yaw || 0, it.k) || 0 : window.MTL && window.MTL.deckH ? window.MTL.deckH(it.lon, it.lat, it.yaw || 0, it.k) : 0; if (it.k === 1 && R) deck += R.railTop || 0; }   // wheels on the rail, not in the ballast
  return [x, g + (it.y || 0) + deck, z];
}
function rebuild(ctx) {
  const need = new Map(), list = [];
  for (const g in V.lists) for (const it of V.lists[g]) {
    if (/:u$/.test(it.v) || (it.y || 0) < 0) continue;            // Line 3 runs under the city
    list.push(it); need.set(it.v, (need.get(it.v) || 0) + 1);
  }
  for (const b of batches.values()) b.n = 0;
  for (const [v, n] of need) batch(ctx, v, n);
  // those that throw a shadow into view first, then the others in view (a little wider: this list may be a few frames old)
  wide.copy(ctx.camera.projectionMatrix); wide.elements[0] *= .75; wide.elements[5] *= .75; frustum.setFromProjectionMatrix(wide.multiply(ctx.camera.matrixWorldInverse)); ball.radius = 45;   // half an airliner
  at.x = ctx.camera.position.x; at.z = ctx.camera.position.z; at.b = ctx.view.bearing; at.p = ctx.view.pitch;
  const first = [], rest = [];
  for (const it of list) {
    const [x, z] = ctx.geo.toLocal(it.lon, it.lat), g = ctx.groundHeight(x, z);
    if (ctx.casts(x, g, z, 30 + Math.max(0, it.y || 0))) first.push(it); else { ball.center.set(x, it.abs ? Math.max(it.y || 0, g) : g + (it.y || 0) + 4, z); if (frustum.intersectsSphere(ball)) rest.push(it); }
  }
  for (const it of [...first, null, ...rest]) {
    if (!it) { for (const b of batches.values()) if (b.mesh) { b.mesh.userData.cast = b.n; b.mesh.castShadow = b.n > 0; } continue; }   // only these reach the shadow map
    const b = batches.get(it.v); if (!b) continue;
    const p = spot(ctx, it), yaw = it.yaw || 0; let pitch = it.pitch || 0;
    if (it.span) {                                                 // both ends on the ground or deck
      const h = it.span * 0.36, dx = Math.cos(yaw) * h, dz = -Math.sin(yaw) * h, at = (s) => { const [lon, lat] = ctx.geo.toLonLat(p[0] + dx * s, p[2] + dz * s); return spot(ctx, { ...it, lon, lat })[1]; };
      const a = at(1), c = at(-1), slope = (a - c) / (2 * h); if (Math.abs(slope) <= 0.15) { pitch = Math.atan(slope); p[1] = (a + c) / 2; }
    }
    P.set(p[0], p[1], p[2]); E.set(it.roll || 0, yaw, pitch, 'YZX'); Q.setFromEuler(E); S.set(it.sx || 1, it.sy || 1, it.sz || 1);
    b.mesh.setMatrixAt(b.n++, M.compose(P, Q, S));
  }
  for (const b of batches.values()) if (b.mesh) { b.mesh.count = b.n; b.mesh.visible = b.n > 0; b.mesh.instanceMatrix.needsUpdate = true; }
  shown = list;
  const c = ctx.camera.position; let every = 0; near = 0;       // redraw the shadows every so many frames; 0: nothing that casts one here has moved
  const street = ctx.view.alt < 30;
  for (const it of first) {
    const [x, z] = ctx.geo.toLocal(it.lon, it.lat), d = Math.hypot(x - c.x, z - c.z); if (d > 2500) continue;
    near += x + z * 1.7; const n = street ? (d < 40 ? 2 : d < 90 ? 4 : 8) : d < 60 ? 1 : d < 150 ? 2 : 6; every = every ? Math.min(every, n) : n;
  }
  return Math.abs(near - cast) < .05 ? 0 : every || 6;
}

/* ---------- far off: a bead for every running train ---------- */
function beads(ctx) {
  const heads = (window.MTL.heads || []), g = dots.geometry, n = Math.min(heads.length, 1200), pos = g.attributes.position, col = g.attributes.color, c = beads.c || (beads.c = new ctx.THREE.Color());
  for (let i = 0; i < n; i++) {
    const [lon, lat] = heads[i].geometry.coordinates, [x, z] = ctx.geo.toLocal(lon, lat);
    pos.setXYZ(i, x, ctx.groundHeight(x, z) + 14, z); c.set(heads[i].properties.color); col.setXYZ(i, c.r, c.g, c.b);
  }
  g.setDrawRange(0, n); pos.needsUpdate = col.needsUpdate = true;
}

export default {
  id: 'vehicles',
  init(ctx) {
    V = window.MTL && window.MTL.v3d; const { THREE } = ctx; if (!V) return;
    M = new THREE.Matrix4(); Q = new THREE.Quaternion(); E = new THREE.Euler(); P = new THREE.Vector3(); S = new THREE.Vector3(); wide = new THREE.Matrix4(); frustum = new THREE.Frustum(); ball = new THREE.Sphere();
    group = new THREE.Group(); ctx.scene.add(group);
    const g = new THREE.BufferGeometry(); for (const k of ['position', 'color']) g.setAttribute(k, new THREE.BufferAttribute(new Float32Array(3600), 3).setUsage(THREE.DynamicDrawUsage));
    dots = new THREE.Points(g, new THREE.ShaderMaterial({ transparent: true, depthTest: false, depthWrite: false, uniforms: { uSize: { value: 12 }, uShow: { value: 0 } },
      vertexShader: 'attribute vec3 color; varying vec3 c; uniform float uSize; void main() { c = color; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_PointSize = uSize; }',
      fragmentShader: 'varying vec3 c; uniform float uShow; void main() { float r = length(gl_PointCoord - .5) * 2.0, w = fwidth(r); float a = 1.0 - smoothstep(1.0 - w, 1.0, r); if (a <= 0.0) discard; gl_FragColor = vec4(mix(vec3(1.0), c, smoothstep(.50 - w, .50 + w, r)), a * uShow); }' }));
    dots.frustumCulled = false; dots.renderOrder = 50; ctx.scene.add(dots);
  },
  update(ctx) {
    if (!V || !V.ready) return;
    const show = Math.max(0, Math.min(1, (14.35 - ctx.view.zoom) / 0.5));
    dots.visible = show > 0; if (show) { dots.material.uniforms.uShow.value = show; dots.material.uniforms.uSize.value = (7 + 1.6 * Math.max(0, ctx.view.zoom - 10)) * ctx.renderer.getPixelRatio(); beads(ctx); }
    const c = ctx.camera.position, turned = Math.abs(ctx.view.bearing - at.b) > 3 || Math.abs(ctx.view.pitch - at.p) > 3 || Math.hypot(c.x - at.x, c.z - at.z) > Math.max(6, ctx.view.dist * .03);
    if (V.changed !== seen || turned) { seen = V.changed; const n = rebuild(ctx); if (ctx.view.dist < 1800 && n && ++wait >= n) { wait = 0; cast = near; ctx.shadowsChanged(); } }   // far off, a shadow may lag a few frames
  },
  height: (ctx, it) => spot(ctx, it),
};
