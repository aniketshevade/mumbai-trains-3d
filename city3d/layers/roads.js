/* Mumbai's roads. Near cells: joined ribbons, junctions, footpaths, medians, lamps and signals (built in roads.worker.js
   from data/3d/roads). Further off, to 14 km: flat ribbons that widen with distance and carry the night's lamp glow. */
import * as THREE from 'three';
import { material } from '../mat.js';
import { toLocal, WORLD, MX0, MY0, cellSize, cellOrigin, heightGrid } from '../geo.js';

const WORKER = new URL('./roads.worker.js', import.meta.url);
const AMBER = 'vec3(1.0, 0.60, 0.28)', WHITE = 'vec3(0.66, 0.74, 0.86)';

/* ---------- the carriageway and everything flat ---------- */
function roadMaterial(ctx) {
  const t = (n) => ctx.tex(n), a = t('asphalt_02'), p = t('concrete_pavement');
  return material({
    key: 'roads-near', params: { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -3 },
    uniforms: { tAsph: { value: a.c }, tAsphN: { value: a.n }, tOld: { value: t('aerial_asphalt_01').c }, tCem: { value: t('asphalt_04').c }, tPave: { value: p.c }, tPaveN: { value: p.n }, tDirt: { value: t('gravel_floor').c } },
    vertexHead: 'attribute vec4 aR; attribute vec4 aK; varying vec4 vR; varying vec4 vK;',
    vertex: 'vR = aR; vK = aK;',
    fragmentHead: `uniform sampler2D tAsph, tAsphN, tOld, tCem, tPave, tPaveN, tDirt; varying vec4 vR; varying vec4 vK;
      float sq_(float x) { return x * x; }
      float cover_(float x, float w, float fw) { return clamp(min((w * .5 - abs(x)) / fw + .5, w / fw), 0.0, 1.0); }`,
    color: `
      int code = int(vK.x + .5), kind = code & 15, cls = int(vK.y + .5), fl = int(vK.z + .5); float warm = float(code >> 4), hash = vK.w / 255.;
      float hw = float(fl >> 3) * .5, t = vR.x, s = vR.y; bool oneway = (fl & 1) != 0;
      vec2 wp = vWorld.xz; float px = max(length(fwidth(wp)), 1e-4), near_ = 1. - smoothstep(.25, 1.2, px);
      vec3 col = vec3(.1); float rough = .93; vec2 nrm = vec2(0);
      float blot = fbm(wp / 13.), grain = vnoise(wp * 1.7);
      // lanes, across the whole carriageway
      float W = 2. * hw, n = W < 5.6 ? 1. : max(oneway ? 1. : 2., floor(W / 3.3 + .5)), lw = hw > 0. ? W / n : 3.3, u = t + hw;
      float lp = fract(u / lw), wear = exp(-sq_((lp - .27) / .1)) + exp(-sq_((lp - .73) / .1));
      wear *= hw > 0. ? 1. - smoothstep(.8, 2.5, px) : 0.;
      if (kind == 0) {
        vec3 x = texture2D(tAsph, wp / 7.).rgb, y = texture2D(tOld, mat2(.8, .6, -.6, .8) * wp / 31.).rgb;
        col = mix(x, y * .9, smoothstep(.35, .7, blot)) * vec3(1.3, 1.27, 1.22);
        col *= .72 + .62 * fbm(wp / 4.3 + 7.) * (.6 + .8 * blot);
        if (cls >= 5) col = mix(col, vec3(.16, .14, .115), .35 * smoothstep(.3, .8, blot));
        // dug-up and filled: every Mumbai road has patches
        vec2 q = vec2(s / 6.5, u / 2.4), c = floor(q), f = fract(q); float h = h21(c + hash * 91.);
        if (hw > 0. && h > .9 && f.x > .1 + .3 * fract(h * 37.) && f.y > .12 && f.y < .9) col *= h > .965 ? 1.5 : .55;
        col *= 1. - .2 * wear;
        nrm = (texture2D(tAsphN, wp / 7.).rg * 2. - 1.) * .7 * near_;
      } else if (kind == 1) {
        col = texture2D(tCem, wp / 8.).rgb * vec3(1.22, 1.17, 1.06) * (.82 + .32 * blot);
        vec2 panel = vec2(floor(s / 4.5), floor(u / lw)); if (hw > 0.) col *= .9 + .2 * h21(panel + hash * 53.);
        col *= 1. - .17 * wear - .07 * smoothstep(.65, .9, fbm(wp / 2.3)) ;
        if (hw > 0.) {
          float joint = max(cover_((fract(s / 4.5 + .5) - .5) * 4.5, .07, max(fwidth(s), 1e-4)), cover_((fract(u / lw + .5) - .5) * lw, .07, max(fwidth(u), 1e-4)) * step(.5, u / lw) * step(u / lw, n - .5));
          col *= 1. - .55 * joint;
        }
        rough = .88;
      } else if (kind == 2 || kind == 4) {
        float sc = kind == 4 ? 2.2 : 2.6; vec2 q = (hash > .5 ? wp.yx : wp) / sc;
        col = texture2D(tPave, q).rgb;
        col *= kind == 4 ? (hash < .3 ? vec3(1.45, 1.05, .85) : hash < .45 ? vec3(1.5, 1.35, .9) : vec3(1.35, 1.35, 1.32)) : (hash < .12 ? vec3(1.2, .72, .6) : vec3(.95, .93, .9));
        col *= .75 + .5 * blot;
        nrm = (texture2D(tPaveN, q).rg * 2. - 1.) * near_;
      } else if (kind == 3) {
        col = texture2D(tDirt, wp / 3.5).rgb * vec3(.66, .6, .52) * (.65 + .65 * blot) * (1. - .2 * wear); rough = 1.;
      } else if (kind == 5) {
        float y = cover_((fract(s / 1.2) - .5) * 1.2, .6, max(fwidth(s), 1e-4));
        col = cls <= 4 ? mix(vec3(.02, .019, .017), vec3(.62, .40, .025), y) : vec3(.27, .255, .23);
        col *= .65 + .6 * grain * near_ + .3 * (1. - near_); rough = .8;
      } else if (kind == 6) {
        float l = vnoise(wp * 2.6) * .6 + vnoise(wp * 7.) * .4;
        col = mix(vec3(.012, .035, .008), vec3(.09, .15, .035), mix(.45, l, near_)) * (.8 + .5 * blot);
      } else if (kind == 7) {
        col = vec3(.26, .24, .21) * (.45 + .75 * smoothstep(.1, .35, fract(s / .4))) * (.8 + .4 * blot);
      } else if (kind == 8) {
        col = vec3(.24, .22, .19) * (.7 + .5 * blot + .15 * grain * near_);
      } else { col = vec3(.34, .35, .36) * (.8 + .3 * grain); rough = .55; metalnessFactor = .4; }

      if (kind == 4 || kind == 8) {                            // the upright edge of a footpath or median: plain weathered concrete
        vec3 fn = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
        if (abs(fn.y) < .5) { col = vec3(.25, .235, .21) * (.72 + .4 * vnoise(vec2(s * .7, vWorld.y * 5.)) + .15 * vnoise(vec2(s * 9., vWorld.y * 14.)) * near_); nrm = vec2(0.); rough = .9; }
      }
      // red laterite dust and grit along the edges, litter of darker stains
      if (kind <= 2 && hw > 0.) {
        float edge = smoothstep(hw - 1.3, hw - .05, abs(t) + (vnoise(wp * .8) - .5) * .9);
        col = mix(col, vec3(.23, .175, .11) * (.7 + .5 * grain), edge * .65);
        col *= 1. - .3 * smoothstep(.72, .9, vnoise(vec2(s * .35, floor(u / lw) * 7.))) * exp(-sq_((lp - .5) / .09)) * near_;
      }

      // paint
      if (kind <= 1 && hw > 0. && W > 5.5 && cls <= 6) {
        float fw = max(fwidth(t), 1e-4), fs = max(fwidth(s), 1e-4), white = 0., yellow = 0.;
        float dA = vR.z, dB = vR.w, d = min(dA, dB); bool atA = dA < dB;
        bool arriving = oneway ? !atA : (atA ? t > 0. : t < 0.);
        float dash = mix(cover_((fract(s / 8.) - .5) * 8., 3., fs), .375, smoothstep(1.5, 4., fs));
        if (cls <= 4) {
          float k = floor(u / lw + .5), lx = u - k * lw;
          if (k > .5 && k < n - .5) {
            if (!oneway && n > 3.5 && abs(k - n * .5) < .1) yellow = cover_(abs(lx) - .16, .12, fw);
            else white = cover_(lx, .13, fw) * (d < 26. ? 1. : dash);
          }
          if (cls <= 3) white = max(white, cover_(abs(t) - (hw - .45), .14, fw));
          if (d < 30.) {                                     // approaching a big junction
            float along = fs;
            if (d < 4.3) { white = 0.; yellow = 0.; }
            float zebra = cover_(d - 2.2, 2.8, along) * mix(cover_((fract(u / 1.1) - .5) * 1.1, .55, fw), .5, smoothstep(.4, 1., fw)) * step(abs(t), hw - .5);
            white = max(white, zebra);
            if (arriving) {
              white = max(white, cover_(d - 4.7, .4, along) * step(abs(t), hw - .4));
              float ax = (fract(u / lw) - .5) * lw, ay = d - 9.;          // an arrow in the lane
              if (cls <= 3 && lw > 2.7 && ay > 0. && ay < 4.) white = max(white, ay < 1.3 ? cover_(ax, ay * .7, fw) : cover_(ax, .17, fw));
            }
          }
        } else if (hash < .22) white = .6 * cover_(t, .11, fw) * dash;
        float aged = .5 + .5 * smoothstep(.2, .65, fbm(wp * .9 + 3.)) - .25 * wear;
        col = mix(col, vec3(.58, .57, .52), white * aged); col = mix(col, vec3(.62, .42, .03), yellow * aged);
        rough = mix(rough, .7, max(white, yellow));
      }
      diffuseColor.rgb = col; roughnessFactor = rough;
      ao = kind == 5 ? .85 : 1.;
      vec2 bend = nrm;
      normal = normalize(normal + (viewMatrix * vec4(bend.x, 0., -bend.y, 0.)).xyz);

      // night: sodium or LED pools under each lamp
      if (uDark > .01 && cls <= 9) {
        vec3 lamp = mix(${WHITE}, ${AMBER}, warm); float glow = .1;
        if (hw > 0. && cls <= 7) {
          float gap = cls <= 4 ? 32. : 36., k = floor(s / gap), ds = (s / gap - k - .5) * gap;
          float side = (fl & 2) != 0 ? ((fl & 4) != 0 ? 1. : -1.) : cls >= 5 ? (hash < .4 ? 1. : -1.) : (mod(k, 2.) > .5 ? 1. : -1.);
          float lat = t - side * hw * .55, pool = exp(-ds * ds / 90.) * exp(-lat * lat / (2. * sq_(hw * .85 + 1.6)));
          glow += mix(pool * (cls <= 4 ? 1.7 : .8), cls <= 4 ? .6 : .3, smoothstep(2., 8., px));
        } else glow += cls <= 4 ? .7 : .3;
        emis = (col * .55 + .03) * lamp * glow * uDark * (kind == 6 ? .4 : 1.);
      }`,
  });
}

/* ---------- far ribbons ---------- */
function farMaterial(cover) {
  return material({
    key: 'roads-far', params: { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 }, uniforms: cover,
    vertexHead: 'attribute vec4 aW; attribute vec4 aI; varying vec4 vI; varying float vX; varying float vPx;',
    vertex: `vI = aI; vX = aW.w;
      vec3 rel = (modelMatrix * vec4(position, 1.0)).xyz - cameraPosition; float dist = length(rel), c = aI.y;
      float want = dist * (c < 2.5 ? .0010 : c < 4.5 ? .00072 : .0004), hw = max(aW.z, want);
      if (c > 4.5) hw *= 1. - smoothstep(4500., 6500., dist);
      transformed.xz += aW.xy * (hw - aW.z); transformed.y += dist * .00022;
      vPx = dist * .0005;`,
    fragmentHead: 'uniform sampler2D tCover; uniform vec4 uCover; varying vec4 vI; varying float vX; varying float vPx;',
    color: `
      if (texture2D(tCover, (vWorld.xz * uCover.x + uCover.yz) / vec2(textureSize(tCover, 0))).r > .5) discard;
      float c = vI.y, warm = vI.z; bool conc = vI.w > .5;
      vec3 col = conc ? vec3(.23, .215, .19) : c < 4.5 ? vec3(.088, .084, .081) : vec3(.135, .118, .1);
      col *= .85 + .3 * vnoise(vWorld.xz / 37.);
      col = mix(col, vec3(.2, .16, .11), smoothstep(.6, 1., abs(vX)) * .5);
      diffuseColor.rgb = col; roughnessFactor = .94;
      if (uDark > .01) {
        float fs = max(fwidth(vI.x), 1e-4), ds = (fract(vI.x / 32.) - .5) * 32.;
        float beads = mix(.25 + 2.4 * exp(-ds * ds / 26.), .85, smoothstep(5., 16., fs));
        emis = mix(${WHITE}, ${AMBER}, warm) * beads * uDark * (c < 2.5 ? .75 : c < 4.5 ? .48 : .12) * (1. - .4 * vX * vX);
      }`,
  });
}

/* ---------- street furniture ---------- */
function merge(parts) {                                        // [geometry, glow id] -> one geometry
  const pos = [], nor = [], glow = [];
  for (const [g0, id = 0] of parts) { const g = g0.toNonIndexed(); pos.push(...g.attributes.position.array); nor.push(...g.attributes.normal.array); for (let i = 0; i < g.attributes.position.count; i++) glow.push(id); g.dispose(); g0.dispose(); }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); out.setAttribute('aGlow', new THREE.Float32BufferAttribute(glow, 1));
  return out;
}
const box = (x, y, z, w, h, d) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
const pole = (x, z, h, r0, r1, n = 5) => new THREE.CylinderGeometry(r1, r0, h, n, 1, true).translate(x, h / 2, z);
function lampGeometry(double, H) {
  const parts = [[pole(0, 0, H, 0.13, 0.08)]];
  for (const d of double ? [1, -1] : [1]) parts.push([box(d * 0.95, H + 0.12, 0, 1.9, 0.09, 0.09)], [box(d * 2.05, H + 0.08, 0, 0.7, 0.17, 0.32)], [box(d * 2.07, H - 0.04, 0, 0.5, 0.08, 0.24), 1]);
  return merge(parts);
}
function signalGeometry() {
  return merge([[pole(0, 0, 3.4, 0.09, 0.07)], [box(0, 3.85, 0, 0.3, 1.0, 0.36)], [box(0.17, 4.17, 0, 0.05, 0.22, 0.22), 2], [box(0.17, 3.85, 0, 0.05, 0.22, 0.22), 3], [box(0.17, 3.53, 0, 0.05, 0.22, 0.22), 4]]);
}
function gantryGeometry() {                                    // across a carriageway of half width 6; a sign with no readable words
  const parts = [[pole(0, -6.8, 6.6, 0.16, 0.14)], [pole(0, 6.8, 6.6, 0.16, 0.14)], [box(0, 6.5, 0, 0.18, 0.18, 13.8)], [box(0, 7.6, 0, 0.14, 0.14, 13.8)]];
  for (const z of [-3, 3]) {
    parts.push([box(-0.14, 6.9, z, 0.06, 1.9, 4.6), 5]);
    for (const [dy, dz, w] of [[0.5, -0.3, 3.2], [0.05, 0.4, 2.4], [-0.4, -0.5, 2.8]]) parts.push([box(-0.18, 6.9 + dy, z + dz, 0.02, 0.2, w), 6]);
  }
  return merge(parts);
}
function furnitureMaterial() {
  return material({
    key: 'roads-furniture', params: { roughness: 0.6, metalness: 0.2 },
    vertexHead: 'attribute float aGlow; attribute vec2 aLight; varying float vG; varying vec2 vL;',
    vertex: 'vG = aGlow; vL = aLight;',
    fragmentHead: 'varying float vG; varying vec2 vL;',
    color: `
      int g = int(vG + .5); vec3 col = vec3(.2, .21, .21) * (.8 + .4 * vnoise(vWorld.xz * 3. + vWorld.y));
      if (g == 1) { col = vec3(.6); emis = mix(${WHITE}, ${AMBER}, vL.x) * uDark * 7.; }
      else if (g >= 2 && g <= 4) {
        float c = fract(uTime / 48. + vL.x); int on = c < .45 ? 4 : c < .52 ? 3 : 2;
        vec3 lit = g == 2 ? vec3(1., .03, .02) : g == 3 ? vec3(1., .45, .02) : vec3(.03, 1., .35);
        col = lit * .08; if (g == on) emis = lit * (1.1 + 1.5 * uDark);
      } else if (g == 5) { col = vec3(.008, .1, .06); emis = col * uDark * .5; }
      else if (g == 6) { col = vec3(.7); emis = col * uDark * .25; }
      diffuseColor.rgb = col;`,
  });
}

/* ---------- the layer ---------- */
const S = {};                                                  // shared geometry, materials, the far blocks
const COVER_Z = 15;
function setCover(cell, d) {
  const i = (cell.y - S.cy0) * S.cw + cell.x - S.cx0; if (i < 0 || i >= S.cover.length) return;
  S.count[i] += d; S.cover[i] = S.count[i] > 0 ? 255 : 0; S.coverTex.needsUpdate = true;
}
function instances(geo, rows, stride, lightOf) {
  const n = rows.length; if (!n) return null;
  const g = geo.clone(), light = new Float32Array(n * 2), mesh = new THREE.InstancedMesh(g, S.furniture, n), m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(1, 1, 1), up = new THREE.Vector3(0, 1, 0);
  rows.forEach((r, i) => { q.setFromAxisAngle(up, r[3]); p.set(r[0], r[1], r[2]); s.set(1, 1, stride === 5 && geo === S.gantry ? (r[4] + 0.8) / 6.8 : 1); mesh.setMatrixAt(i, m.compose(p, q, s)); light[2 * i] = lightOf(r); });
  g.setAttribute('aLight', new THREE.InstancedBufferAttribute(light, 2));
  mesh.computeBoundingSphere(); mesh.castShadow = false; mesh.receiveShadow = true;
  return mesh;
}
const rowsOf = (a, n, keep = () => true) => { const out = []; for (let i = 0; i < a.length; i += n) { const r = a.subarray(i, i + n); if (keep(r)) out.push(r); } return out; };

export default {
  id: 'roads', grid: 15, shadow: false,
  lods: [{ d: 650 }, { d: 2100 }],
  async init(ctx) {
    S.root = new URL(ctx.asset(''), location.href).href;
    S.near = roadMaterial(ctx); S.furniture = furnitureMaterial();
    S.lamp = lampGeometry(false, 8.6); S.lamp2 = lampGeometry(true, 9.6); S.lampS = lampGeometry(false, 6.2); S.signal = signalGeometry(); S.gantry = gantryGeometry();
    // which z15 cells have near roads: the far ribbons stand aside there
    const n = 2 ** COVER_Z, [ax, az] = toLocal(72.55, 19.75), [bx, bz] = toLocal(73.55, 18.55), unit = WORLD / n;
    S.cx0 = Math.floor(ax / unit + MX0 * n); S.cy0 = Math.floor(az / unit + MY0 * n);
    S.cw = Math.floor(bx / unit + MX0 * n) - S.cx0 + 1; const ch = Math.floor(bz / unit + MY0 * n) - S.cy0 + 1;
    S.cover = new Uint8Array(S.cw * ch); S.count = new Int16Array(S.cw * ch);
    S.coverTex = new THREE.DataTexture(S.cover, S.cw, ch, THREE.RedFormat); S.coverTex.unpackAlignment = 1; S.coverTex.needsUpdate = true;
    S.far = farMaterial({ tCover: { value: S.coverTex }, uCover: { value: new THREE.Vector4(1 / unit, MX0 * n - S.cx0, MY0 * n - S.cy0, 0) } });
    S.blocks = new Map(); S.frame = 0; S.busy = 0;
  },
  async build(cell, lod, ctx) {
    const d = await ctx.pool.run(WORKER, 'near', [S.root, { x: cell.x, y: cell.y, size: cell.size, ox: cell.ox, oz: cell.oz, pz: cell.pz }, heightGrid(cell, 16), lod]);
    const group = new THREE.Group(), own = [];
    if (d.pos.length) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(d.pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(d.nor, 3));
      g.setAttribute('aR', new THREE.BufferAttribute(d.a, 4)); g.setAttribute('aK', new THREE.BufferAttribute(d.k, 4));
      g.computeBoundingSphere();
      const mesh = new THREE.Mesh(g, S.near); mesh.receiveShadow = true; mesh.renderOrder = 10; group.add(mesh); own.push(g);
    }
    const lamps = rowsOf(d.lamps, 6);
    for (const [geo, type] of [[S.lamp, 0], [S.lamp2, 1], [S.lampS, 2]]) {
      const m = instances(geo, lamps.filter((r) => r[4] === type), 6, (r) => r[5]); if (m) { group.add(m); own.push(m.geometry, m); }
    }
    for (const [geo, rows, light] of [[S.signal, rowsOf(d.signals, 5), (r) => r[4]], [S.gantry, rowsOf(d.gantries, 5), () => 0]]) {
      const m = instances(geo, rows, 5, light); if (m) { group.add(m); own.push(m.geometry, m); }
    }
    group.userData.dispose = () => { own.forEach((o) => o.dispose()); if (group.userData.covered) setCover(cell, -1); };
    return group;
  },
  placed(cell) { cell.obj.userData.covered = true; setCover(cell, 1); },
  // the far ribbons are this layer's own: zoom 13 blocks, two levels, built in the background
  update(ctx) {
    if (S.frame++ % 12) return;
    const cam = ctx.camera.position, q = ctx.quality.far, R = 14500 * q, size = cellSize(13), n = 2 ** 13;
    const cx = Math.floor((cam.x / WORLD + MX0) * n), cy = Math.floor((cam.z / WORLD + MY0) * n), r = Math.ceil(R / size) + 1, jobs = [], seen = new Set();
    for (let y = cy - r; y <= cy + r; y++) for (let x = cx - r; x <= cx + r; x++) {
      const [ox, oz] = cellOrigin(13, x, y), dx = Math.max(ox - cam.x, 0, cam.x - ox - size), dz = Math.max(oz - cam.z, 0, cam.z - oz - size), d = Math.hypot(dx, dz, ctx.view.alt);
      const key = `${x}_${y}`; let b = S.blocks.get(key);
      if (d > R * (b ? 1.2 : 1)) continue;
      if (!b) { b = { key, x, y, size, ox, oz, level: -1, mesh: null, busy: false }; S.blocks.set(key, b); }
      seen.add(key);
      const want = d < 3600 * q * (b.level === 0 ? 1.15 : 1) ? 0 : 1;
      if (b.level !== want && !b.busy) jobs.push([d, b, want]);
    }
    for (const [key, b] of S.blocks) if (!seen.has(key) && !b.busy) { if (b.mesh) { ctx.scene.remove(b.mesh); b.mesh.geometry.dispose(); } S.blocks.delete(key); }
    jobs.sort((a, b) => a[0] - b[0]);
    for (const [, b, want] of jobs) {
      if (S.busy >= 2) break;
      S.busy++; b.busy = true; ctx.pending++;
      ctx.pool.run(WORKER, 'far', [S.root, { ox: b.ox, oz: b.oz, size: b.size }, heightGrid(b, 64), 64, want]).then((d) => {
        if (b.mesh) { ctx.scene.remove(b.mesh); b.mesh.geometry.dispose(); b.mesh = null; }
        b.level = want;
        if (!d.pos.length) return;
        const g = new THREE.BufferGeometry(), nor = new Int8Array(d.pos.length); for (let i = 1; i < nor.length; i += 3) nor[i] = 127;
        g.setAttribute('position', new THREE.BufferAttribute(d.pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3, true));
        g.setAttribute('aW', new THREE.BufferAttribute(d.wid, 4)); g.setAttribute('aI', new THREE.BufferAttribute(d.info, 4));
        g.computeBoundingSphere(); g.boundingSphere.radius += 30;
        const mesh = new THREE.Mesh(g, S.far); mesh.receiveShadow = true; mesh.renderOrder = 10; mesh.position.set(b.ox, 0, b.oz); mesh.matrixAutoUpdate = false; mesh.updateMatrix();
        b.mesh = mesh; ctx.scene.add(mesh);
      }, (err) => console.error('city3d roads far:', err)).finally(() => { S.busy--; b.busy = false; ctx.pending--; });
      S.frame = 1;
    }
  },
};

