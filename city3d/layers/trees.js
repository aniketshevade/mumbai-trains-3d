// Trees of the whole region. Not built in cells by core: one set of instanced meshes that follows the camera.
//   near  (to ~350 m): branches and leaf cards, per species          -> picked tree by tree on the CPU
//   mid   (to ~1.5 km): lumpy low-poly crowns from the same lumps    -> the same
//   far   (to 8 km): camera-facing crowns, one mesh per tile; beyond 2.6 km a quarter of them, drawn larger
// A tree changes level at its own distance (jit), and both levels test the same number, so there is no double and no gap.
import * as THREE from 'three';
import { SPECIES, S } from './trees.species.js';
import { nearTree, midTree, leafAtlas } from './trees.models.js';

const NEAR_MAX = 560, MID_MAX = 6000, NEAR_R = 350, MID_R = 1500, FULL_R = 2600, FAR_R = 8000, CH = 8;
const TWO = new Set([S.rain, S.peepal, S.copper, S.mango, S.coconut, S.mixed]);
const workerURL = new URL('./trees.worker.js', import.meta.url);

/* ---------- materials ---------- */
// Street trees (the forest ones are drawn 28 % wider) keep a clear stem however small they are, and have a soil pit; some are painted.
const SHAPE = `
float sy_ = instanceMatrix[1][1], sx_ = length(instanceMatrix[0].xyz), st_ = step(sx_, sy_ * 1.14);
if (aLeaf < .5 && uv.x >= 12.0) { transformed.y /= sy_; transformed.xz /= sx_; transformed *= st_; }
else if (st_ > .5 && aPrune.x > 0.0 && sy_ < 1.0) { float f = aPrune.x, g = min(f / sy_, aPrune.y * .6); transformed.y = transformed.y < f ? transformed.y * g / f : g + (transformed.y - f) * (aPrune.y - g) / (aPrune.y - f); }
vH = transformed.y * sy_; vPaint = st_ * step(fract(sin(dot(instanceMatrix[3].xz, vec2(12.9898, 78.233))) * 43758.5453), .32);
`;
const WIND = `
float ph_ = instanceMatrix[3].x * .13 + instanceMatrix[3].z * .17, hi_ = max(transformed.y, 0.0);
transformed.xz += vec2(sin(uTime * 1.1 + ph_), cos(uTime * .83 + ph_ * 1.3)) * hi_ * hi_ * .0012;
if (aLeaf > .5 && aLeaf < 1.5) transformed += sin(uTime * 2.7 + ph_ * 3.0 + position.x * 2.1 + position.z * 1.7) * .045 * vec3(.6, 1.0, .6);
`;
function treeMaterial(ctx, atlas) {
  const head = `attribute vec3 aCol; attribute vec2 aPrune; attribute float aLeaf, aShade; attribute vec4 aTint; varying vec3 vCol; varying vec4 vTint; varying vec2 vUvT; varying float vLeaf, vShade, vH, vPaint;`;
  const m = ctx.material({
    key: 'tree-solid-street', params: { side: THREE.DoubleSide, roughness: .85 }, uniforms: { uLeaf: { value: atlas } },
    vertexHead: head,
    vertex: `vCol = aCol; vTint = aTint; vUvT = uv; vLeaf = aLeaf; vShade = aShade;\n${SHAPE}${WIND}`,
    fragmentHead: `uniform sampler2D uLeaf; varying vec3 vCol; varying vec4 vTint; varying vec2 vUvT; varying float vLeaf, vShade, vH, vPaint;
float n3_(vec3 p) { return vnoise(p.xz + p.y * vec2(.71, .53)); }`,
    color: `
// from the footpath the greens are dustier and darker; from the air nothing changes
float street = (1.0 - smoothstep(30.0, 140.0, uAlt)) * (1.0 - smoothstep(250.0, 900.0, distance(vWorld, cameraPosition)));
if (vLeaf < .5) {
  float style = floor(vUvT.x * .5), round_ = vUvT.x - 2.0 * style; vec3 c = vCol;
  vec2 q = vec2(vWorld.x + vWorld.z * .73, vWorld.y); float fine = 1.0 - smoothstep(.25, 1.0, length(fwidth(q)) * 12.0), n = vnoise(q * vec2(14.0, 9.0)), b = vnoise(q * 2.3);
  if (style < .5) c *= .7 + .6 * vnoise(vec2(round_ * 46.0, vWorld.y * 3.5));
  else if (style > 5.5) {
    float paving = step(.7 + .2 * vnoise(vWorld.xz * 7.0), round_);
    c = mix(vec3(.085, .055, .034) * (.6 + .8 * vnoise(vWorld.xz * 13.0)), vCol * (.8 + .4 * vnoise(vWorld.xz * 4.0)), paving);
  } else {
    if (style < 1.5) c *= 1.15 + (n - .5) * .5 * fine - .65 * fine * (1.0 - smoothstep(.02, .12, abs(vnoise(q * vec2(15.0, 3.2)) - .5)));       // dark and cracked
    else if (style < 2.5) c *= .95 + .2 * cos(round_ * 31.4 + b * 3.0) + (b - .5) * .35;                                                        // pale, fluted
    else if (style < 3.5) c *= 1.0 + (b - .5) * .4 + (n - .5) * .2 * fine;                                                                      // smooth grey
    else if (style < 4.5) c *= .95 + (vnoise(q * vec2(11.0, 1.1)) - .5) * .7 * fine + (b - .5) * .3;
    else c *= .95 + (vnoise(q * vec2(17.0, 5.0)) - .5) * .8 * fine + (b - .5) * .4;
    float h = vH + (n - .5) * .06;                                              // the municipal paint: geru below, lime above, geru edge
    if (vPaint > .5 && h < 1.3) c = mix(c, h < .72 || h > 1.2 ? vec3(.18, .062, .04) : vec3(.5, .48, .43), .8 + .3 * (b - .5));
  }
  diffuseColor.rgb = c * (.6 + .4 * vShade); ao = .75;
}
else {
  vec3 tint = pow(vTint.rgb, vec3(2.2)); float lum = 1.0;
  if (vLeaf < 1.5) {
    vec4 t = texture2D(uLeaf, vUvT); float a = t.a;
    if (vUvT.x < .75 || vUvT.y > .5) {                                          // a card seen edge-on would be a long blade: thin it away
      float e = abs(dot(normalize(cross(dFdx(vWorld), dFdy(vWorld))), normalize(cameraPosition - vWorld)));
      a *= mix(1.0, smoothstep(.08, .38, e), street);
    }
    if (a < .42) discard;
    lum = t.r * 1.9 + .12; tint *= mix(vec3(1.0), t.rgb / max(t.r, .05), .6);
  } else {
    vec3 q = vWorld * 1.35; float d = n3_(q), e = n3_(vWorld * 3.3);
    float facing = abs(dot(normalize(vNormal), normalize(vViewPosition)));
    if (facing < .75 && d * .5 + e * .5 > facing * .9 + .2) discard;           // a ragged, leafy edge
    lum = mix(1.0, .5 + d * .75 + e * .3, 1.0 - smoothstep(.5, 3.0, length(fwidth(q))));
  }
  diffuseColor.rgb = tint * vCol * lum * vShade * 1.12;
  if (vTint.a > .1) {
    bool red = vTint.a > .65;
    if (n3_(vWorld * .8) < (red ? vTint.a - .34 : vTint.a * .8 - .02)) diffuseColor.rgb = (red ? vec3(.55, .07, .012) : vec3(.72, .44, .02)) * lum * vShade;
  }
  vec3 dusty = mix(diffuseColor.rgb, dot(diffuseColor.rgb, vec3(.25, .65, .1)) * vec3(1.08, 1.0, .8), .3) * .8;
  diffuseColor.rgb = mix(diffuseColor.rgb, dusty, street);
  ao = clamp(vShade, .35, 1.0);
  float back = pow(max(dot(normalize(vWorld - cameraPosition), uSun), 0.0), 3.0);        // light through the leaves
  emis = diffuseColor.rgb * uSunCol * (mix(.1, .02, street) + back * mix(vec3(.7), vec3(.55, .62, .2), street)) * (1.0 - uDark) * smoothstep(-.02, .2, uSun.y);
}`,
    // both faces of a leaf card are lit from the crown's outside; a solid crown is broken into clumps of leaves
    normal: `normal = normalize(vNormal);
if (vLeaf > 1.5) { vec3 q = vWorld * 1.1; float f = 1.0 - smoothstep(.5, 2.5, length(fwidth(q))); normal = normalize(normal + (vec3(n3_(q), n3_(q + 31.0), n3_(q.zxy + 67.0)) - .5) * 2.0 * f); }`,
  });
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
  depth.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uLeaf: { value: atlas }, uTime: ctx.U.uTime });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\nuniform float uTime; attribute float aLeaf; attribute vec2 aPrune; varying vec2 vUvT; varying float vLeaf; float vH, vPaint;`)
      .replace('#include <begin_vertex>', `vec3 transformed = vec3(position); vUvT = uv; vLeaf = aLeaf;\n${SHAPE}${WIND}`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nuniform sampler2D uLeaf; varying vec2 vUvT; varying float vLeaf;`)
      .replace('void main() {', `void main() {\nif (vLeaf > .5 && vLeaf < 1.5 && texture2D(uLeaf, vUvT).a < .4) discard;`);
  };
  depth.customProgramCacheKey = () => 'tree-depth-street';
  return { m, depth };
}

function farMaterial(ctx, uEye, uBand) {
  const dims = SPECIES.map((s) => new THREE.Vector4(s.r, s.lo, s.hi, s.h));
  return ctx.material({
    key: 'tree-far', params: { roughness: .92 }, uniforms: { uDim: { value: dims }, uEye, uBand: { value: uBand } },
    vertexHead: `attribute vec4 aP, aTint, aMeta; uniform vec4 uDim[${SPECIES.length}]; uniform vec3 uEye; uniform vec3 uBand;
varying vec2 vQ; varying vec4 vTint; varying vec2 vKind;`,
    vertex: `
int sp = int(aMeta.x + .5); vec4 D = uDim[sp]; float s = aP.w / D.w, jit = .85 + .3 * aMeta.z / 255.0;
vec3 base = aP.xyz + modelMatrix[3].xyz; float dist = distance(uEye, base);
if (dist < uBand.x * jit || dist >= uBand.y * jit) transformed = vec3(0.0);
else {
  vec3 c = aP.xyz + vec3(0.0, (D.y + D.z) * .5 * s, 0.0), e = normalize(cameraPosition - c - modelMatrix[3].xyz);
  vec3 R = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]), Up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  float hw = D.x * s * mix(1.0, uBand.z, aMeta.w), hh = mix((D.z - D.y) * .55 * s, hw, abs(e.y));
  transformed = c + (R * position.x * hw + Up * position.y * hh) * 1.12;
}
vQ = position.xy * 1.12; vTint = aTint; vKind = vec2(aMeta.x, aMeta.y);
objectNormal = vec3(0.0, 1.0, 0.0);`,
    fragmentHead: `varying vec2 vQ; varying vec4 vTint; varying vec2 vKind;`,
    color: `
float r = length(vQ), seed = vKind.y * .37, ang = atan(vQ.y, vQ.x);
bool palm = vKind.x > 5.5 && vKind.x < 7.5;
float n = vnoise(vQ * 2.6 + seed), n2 = vnoise(vQ * 6.5 - seed);
if (palm) { if (r > .3 + .78 * pow(abs(cos(ang * 3.5 + seed)), 5.0) * (.8 + .4 * n2)) discard; }
else if (r > .76 + .34 * n + .14 * n2 - .12) discard;
float lum = .48 + .55 * n + .32 * (n2 - .5) + .16 * vQ.y;
lum = mix(.8, lum, 1.0 - smoothstep(.15, .7, length(fwidth(vQ))));
diffuseColor.rgb = pow(vTint.rgb, vec3(2.2)) * lum * (palm ? .95 : 1.05);
if (vTint.a > .65 && n > .5) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.55, .07, .012), .85);
ao = .8 + .2 * vQ.y;
emis = diffuseColor.rgb * uSunCol * .08 * (1.0 - uDark) * smoothstep(-.02, .2, uSun.y);`,
    normal: `vec2 q = vQ * .85 + (vec2(vnoise(vQ * 3.1 + vKind.y), vnoise(vQ * 3.1 - vKind.y)) - .5) * .7; normal = normalize(vec3(q, sqrt(max(.08, 1.0 - dot(q, q)))));`,
  });
}

/* ---------- the layer ---------- */
export default {
  id: 'trees',
  async init(ctx) {
    this.ctx = ctx; this.tiles = new Map(); this.loading = 0; this.dirty = true; this.last = new THREE.Vector3(1e9, 0, 0); this.lastB = 1e9; this.lastT = 0; this.tick = 0;
    ctx.pending++;
    const [idx, marks] = await Promise.all(['data/3d/trees/index.json', 'data/3d/landmarks.json'].map(async (f) => (await fetch(ctx.asset(f))).json())); ctx.pending--;
    this.open = marks.flatMap((l) => { const [x, z] = ctx.geo.toLocal(l.lon, l.lat); return (l.open || []).map(([a, b, r]) => [x + a, z + b, r]); });   // no trees in these circles
    this.have = new Set(idx.tiles);
    this.group = new THREE.Group(); this.group.name = 'trees'; ctx.scene.add(this.group);
    const atlas = leafAtlas(THREE), mats = treeMaterial(ctx, atlas);
    const inst = (geo, cap) => {
      const m = new THREE.InstancedMesh(geo, mats.m, cap);
      geo.setAttribute('aTint', new THREE.InstancedBufferAttribute(new Uint8Array(cap * 4), 4, true));
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); geo.attributes.aTint.setUsage(THREE.DynamicDrawUsage);
      m.count = 0; m.visible = false; m.frustumCulled = false; m.castShadow = m.receiveShadow = true; m.customDepthMaterial = mats.depth; m.userData.cast = 0; ctx.castFirst(m); this.group.add(m); return m;
    };
    this.near = SPECIES.map((s, sp) => (TWO.has(sp) ? [0, 1] : [0]).map((v) => inst(nearTree(THREE, sp, v), NEAR_MAX)));
    this.mid = SPECIES.map((s, sp) => inst(midTree(THREE, sp), MID_MAX));
    this.uEye = { value: new THREE.Vector3() }; this.band = [new THREE.Vector3(MID_R, FULL_R, 1.4), new THREE.Vector3(FULL_R, FAR_R, 2.2)];
    this.farMat = this.band.map((b) => farMaterial(ctx, this.uEye, b));
  },

  load(ctx, key, x, y) {
    const size = ctx.geo.cellSize(14), [ox, oz] = ctx.geo.cellOrigin(14, x, y), T = { key, x, y, ox, oz, size, data: null, far: [] };
    this.tiles.set(key, T); this.loading++;
    const grid = ctx.geo.heightGrid({ ox, oz, size }, 32), url = new URL(ctx.asset(`data/3d/trees/${key}.bin`), location.href).href;
    const open = this.open.filter(([a, b, r]) => a > ox - r && a < ox + size + r && b > oz - r && b < oz + size + r).map(([a, b, r]) => [a - ox, b - oz, r]);
    ctx.pool.run(workerURL, 'tile', [url, grid, size, x, y, open], [grid.buffer]).then((d) => {
      this.loading--; if (this.tiles.get(key) !== T) return;
      T.data = d.full; this.dirty = true;
      T.far = [d.full, d.sparse].map((l, i) => {
        if (!l.n) return null;
        const g = new THREE.InstancedBufferGeometry(); g.instanceCount = l.n;
        g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
        g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
        g.setIndex([0, 1, 2, 0, 2, 3]);
        g.setAttribute('aP', new THREE.InstancedBufferAttribute(l.p, 4));
        g.setAttribute('aTint', new THREE.InstancedBufferAttribute(l.tint, 4, true));
        g.setAttribute('aMeta', new THREE.InstancedBufferAttribute(l.meta, 4));
        g.boundingSphere = new THREE.Sphere(new THREE.Vector3(size / 2, (l.top + l.low) / 2, size / 2), Math.hypot(size * .72, (l.top - l.low) / 2 + 10));
        const m = new THREE.Mesh(g, this.farMat[i]); m.position.set(ox, 0, oz); m.matrixAutoUpdate = false; m.updateMatrix(); this.group.add(m); return m;
      });
    }, (e) => { this.loading--; console.error('trees tile', key, e); });
  },
  unload(T) { for (const m of T.far) if (m) { this.group.remove(m); m.geometry.dispose(); } this.tiles.delete(T.key); this.dirty = true; },

  stream(ctx) {
    const cam = ctx.camera.position, geo = ctx.geo, size = geo.cellSize(14), R = FAR_R * ctx.quality.far, n = 2 ** 14, up = Math.max(0, ctx.view.alt - 30);
    const cx = Math.floor((cam.x / geo.WORLD + geo.MX0) * n), cy = Math.floor((cam.z / geo.WORLD + geo.MY0) * n), r = Math.ceil(R / size) + 1, want = [];
    const dist = (ox, oz) => Math.hypot(Math.max(ox - cam.x, 0, cam.x - ox - size), Math.max(oz - cam.z, 0, cam.z - oz - size), up);
    for (let y = cy - r; y <= cy + r; y++) for (let x = cx - r; x <= cx + r; x++) {
      const key = `${x}_${y}`; if (!this.have.has(key) || this.tiles.has(key)) continue;
      const [ox, oz] = geo.cellOrigin(14, x, y), d = dist(ox, oz); if (d < R) want.push([d, key, x, y]);
    }
    want.sort((a, b) => a[0] - b[0]);
    for (const [, key, x, y] of want) { if (this.loading >= 4) break; this.load(ctx, key, x, y); }
    for (const T of this.tiles.values()) if (T.data && dist(T.ox, T.oz) > R * 1.25) this.unload(T);
  },

  // pick the trees for the two near levels round the camera
  rebuild(ctx) {
    const cam = ctx.camera.position, far = ctx.quality.far, eye = ctx.view.alt < 30;   // from the street the nearest trees and houses hide the rest
    const nearR = NEAR_R * far * (eye ? .6 : 1), midR = MID_R * far * (eye ? .45 : ctx.view.alt > 150 ? .7 : 1), BIN = 20, bins = new Int32Array(Math.ceil(midR * 1.2 / BIN) + 1);
    const frustum = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(ctx.camera.projectionMatrix, ctx.camera.matrixWorldInverse)), sph = new THREE.Sphere();
    const runs = [];
    for (const T of this.tiles.values()) {
      const d = T.data; if (!d || !d.n) continue;
      const cs = T.size / CH;
      for (let j = 0; j < CH; j++) for (let i = 0; i < CH; i++) {
        const k = j * CH + i, a = d.start[k], b = d.start[k + 1]; if (a === b) continue;
        const x = T.ox + (i + .5) * cs, z = T.oz + (j + .5) * cs, y = d.p[a * 4 + 1];
        if (Math.hypot(x - cam.x, z - cam.z) - cs * .71 > midR * 1.15) continue;
        sph.center.set(x, y + 6, z); sph.radius = cs * .71 + 20; if (!frustum.intersectsSphere(sph)) continue;
        runs.push([T, a, b]);
      }
    }
    // how far each level may reach without going over its count
    for (const [T, a, b] of runs) {
      const p = T.data.p, meta = T.data.meta;
      for (let i = a; i < b; i++) {
        const d = Math.hypot(T.ox + p[i * 4] - cam.x, p[i * 4 + 1] - cam.y, T.oz + p[i * 4 + 2] - cam.z) / (.85 + .3 * meta[i * 4 + 2] / 255);
        if (d < midR) bins[d / BIN | 0]++;
      }
    }
    let tn = 0, tm = 0, sum = 0;
    for (let i = 0; i < bins.length; i++) { sum += bins[i]; if (sum <= NEAR_MAX) tn = (i + 1) * BIN; if (sum <= MID_MAX + NEAR_MAX * .5) tm = (i + 1) * BIN; }
    tn = Math.min(tn, nearR); tm = Math.max(tn, Math.min(tm, midR));
    const near = this.near.map((v) => v.map(() => 0)), mid = this.mid.map(() => 0);
    for (const m of this.group.children) if (m.isInstancedMesh) m.userData.cast = 0;
    for (const [T, a, b] of runs) {
      const { p, meta, tint } = T.data;
      for (let i = a; i < b; i++) {
        const x = T.ox + p[i * 4], y = p[i * 4 + 1], z = T.oz + p[i * 4 + 2], d = Math.hypot(x - cam.x, y - cam.y, z - cam.z) / (.85 + .3 * meta[i * 4 + 2] / 255);
        if (d >= tm) continue;
        const sp = meta[i * 4], rot = meta[i * 4 + 1];
        let mesh, k;
        if (d < tn) { const v = this.near[sp].length > 1 ? rot & 1 : 0; mesh = this.near[sp][v]; k = near[sp][v]; if (k >= NEAR_MAX) continue; near[sp][v]++; }
        else { mesh = this.mid[sp]; k = mid[sp]; if (k >= MID_MAX) continue; mid[sp]++; }
        const t = mesh.geometry.attributes.aTint.array;
        if (ctx.casts(x, y, z, p[i * 4 + 3])) {                       // those that throw a shadow into view come first: the one in the way moves to the end
          const e = mesh.userData.cast++, I = mesh.instanceMatrix.array;
          if (e < k) { I.copyWithin(k * 16, e * 16, e * 16 + 16); t.copyWithin(k * 4, e * 4, e * 4 + 4); k = e; }
        }
        const s = p[i * 4 + 3] / SPECIES[sp].h, w = s * (.9 + (rot * 7 % 32) / 140) * (meta[i * 4 + 3] ? 1.28 : 1), th = rot / 255 * 6.2832, c = Math.cos(th) * w, sn = Math.sin(th) * w, m = mesh.instanceMatrix.array, o = k * 16;
        m[o] = c; m[o + 1] = 0; m[o + 2] = -sn; m[o + 3] = 0; m[o + 4] = 0; m[o + 5] = s; m[o + 6] = 0; m[o + 7] = 0;
        m[o + 8] = sn; m[o + 9] = 0; m[o + 10] = c; m[o + 11] = 0; m[o + 12] = x; m[o + 13] = y; m[o + 14] = z; m[o + 15] = 1;
        t[k * 4] = tint[i * 4]; t[k * 4 + 1] = tint[i * 4 + 1]; t[k * 4 + 2] = tint[i * 4 + 2]; t[k * 4 + 3] = tint[i * 4 + 3];
      }
    }
    const send = (mesh, n) => {
      mesh.count = n; mesh.visible = n > 0; mesh.castShadow = mesh.userData.cast > 0; if (!n) return;
      for (const [attr, k] of [[mesh.instanceMatrix, 16], [mesh.geometry.attributes.aTint, 4]]) { attr.clearUpdateRanges(); attr.addUpdateRange(0, n * k); attr.needsUpdate = true; }
    };
    this.half = ctx.shadowBox.half;
    this.near.forEach((v, sp) => v.forEach((mesh, i) => send(mesh, near[sp][i])));
    this.mid.forEach((mesh, sp) => send(mesh, mid[sp]));
    this.uEye.value.copy(cam); const full = FULL_R * far * (eye ? .6 : 1); this.band[0].set(tm, full, 1.4); this.band[1].set(Math.max(tm, full), FAR_R * far * (eye ? .65 : 1), 2.2);
    ctx.shadowsChanged();
  },

  update(ctx) {
    if (this.tick++ % 8 === 0) this.stream(ctx);
    const cam = ctx.camera.position, now = performance.now();
    const moved = cam.distanceTo(this.last) > Math.max(6, ctx.view.alt * .025) || Math.abs(ctx.view.bearing - this.lastB) > 4 || this.half !== ctx.shadowBox.half;
    if ((moved || this.dirty) && now - this.lastT > (this.dirty && !moved ? 350 : 130)) {
      this.rebuild(ctx); this.last.copy(cam); this.lastB = ctx.view.bearing; this.lastT = now; this.dirty = false;
    }
    // a tile's crowns are drawn only if part of it lies in that band
    const size = ctx.geo.cellSize(14), e = this.uEye.value;
    for (const T of this.tiles.values()) {
      if (!T.data) continue;
      const dx = Math.max(T.ox - e.x, 0, e.x - T.ox - size), dz = Math.max(T.oz - e.z, 0, e.z - T.oz - size), lo = Math.hypot(dx, dz);
      const hi = Math.hypot(Math.max(Math.abs(e.x - T.ox), Math.abs(e.x - T.ox - size)), Math.max(Math.abs(e.z - T.oz), Math.abs(e.z - T.oz - size)), e.y);
      T.far.forEach((m, i) => { if (m) m.visible = hi > this.band[i].x * .85 && Math.hypot(lo, Math.max(0, ctx.view.alt - 20)) < this.band[i].y * 1.15; });
    }
  },
};
