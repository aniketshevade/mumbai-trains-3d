/* Rail layer: tracks, trackside, stations, metro viaducts, and every bridge and flyover (road and rail), Sea Link and
   Atal Setu included. Geometry is built in rail.worker.js: structures once, in 9 km chunks (so the city's skyline of
   decks is there from any height); ballast, rails, sleepers, masts and wires in streamed cells near the camera.
   Exports deckHeight(lon, lat, yaw, kind), the same meaning as MTL.deckH in ../../bridges.js, and railTop. */
import * as THREE from 'three';
import { deckIndex } from './rail.deck.js';

const WORKER = new URL('./rail.worker.js', import.meta.url);
const RAIL_TOP = 0.35;

/* ---------- one material for every surface; aK says which ---------- */
const VERTEX_HEAD = `attribute vec3 aUv, aFat; attribute float aK; varying vec3 vUvr; varying float vK;`;
// cables and the far track band are widened to at least a set angle, so they never break into shimmering dots
const VERTEX = `vUvr = aUv; vK = aK;
  { float r_ = length(aFat); if (r_ > 1e-4) transformed += aFat * max(1.0, distance(cameraPosition, (modelMatrix * vec4(position, 1.0)).xyz) * aUv.z / r_); }`;
const FRAGMENT_HEAD = `varying vec3 vUvr; varying float vK; uniform sampler2D tGravel, tGravelN, tConc, tAsph, tIron, tPave;
float lum_(sampler2D t, vec2 p) { return dot(texture2D(t, p).rgb, vec3(.3333)); }
// coverage of a line of half width h at distance d, anti-aliased; thinner than a pixel it fades instead of sparkling
float line_(float d, float h, float w) { return clamp((h + w * .5 - abs(d)) / w, 0., 1.) * min(1., 2. * h / w + .15); }
// share of a repeating mark (duty 0..1) that falls in this pixel
float rep_(float x, float duty, float w) { float a = smoothstep(duty - w, duty + w, fract(x)); float s = (1. - a) * smoothstep(0., w * 2., fract(x)); return mix(s, duty, clamp(w * 2.5, 0., 1.)); }
`;
const COLOR = `
  float k = floor(vK + .5), dist = distance(cameraPosition, vWorld), flat_ = step(.6, abs(vWorldN.y));
  vec2 wp = vWorld.xz, side = flat_ > .5 ? wp : vec2(vWorld.x + vWorld.z, vWorld.y);
  vec3 base = diffuseColor.rgb;
  if (k == 1.) {                                             // concrete: grain, monsoon streaks, grime at the foot
    base *= clamp(.45 + lum_(tConc, side * .23) * 1.7, .6, 1.25);
    if (flat_ < .5) base *= 1. - .34 * smoothstep(.45, .85, vnoise(vec2(side.x * 1.7, vWorld.y * .16))) * smoothstep(900., 150., dist);
    base *= .86 + .2 * vnoise(wp * .07);
    roughnessFactor = .92;
  } else if (k == 2.) {                                      // asphalt with its markings; aUv: across, along, half width
    float u = vUvr.x, s = vUvr.y, aw = vUvr.z, w = max(fwidth(u), .002), ws = max(fwidth(s), .002);
    base *= clamp(.55 + lum_(tAsph, wp * .21) * 2.2, .7, 1.35);
    float lane = aw > 5.2 ? aw / 3. : 0.;
    base *= 1. - .16 * line_(abs(abs(u - (lane > 0. ? 0. : aw * .5 * sign(u))) - .8), .35, .5) * smoothstep(400., 80., dist);
    float m = line_(abs(u) - (aw - .35), .08, w);
    if (aw > 2.9) m = max(m, line_(abs(u) - lane, .07, w) * rep_(s / 9., .36, ws / 9.));
    base = mix(base, vec3(.62, .6, .54), m * .9);
    roughnessFactor = .88;
    float dl = min(mod(s, 30.), 30. - mod(s, 30.));
    emis = base * vec3(1., .66, .34) * uDark * (1.15 * exp(-dl * dl / 70.) * exp(-pow((u - aw * .4) / (aw + 2.), 2.)) + .35);
  } else if (k == 3.) {                                      // painted or bare steel
    base *= .85 + .25 * vnoise(side * 1.9); roughnessFactor = .55; metalnessFactor = .35;
  } else if (k == 4.) {                                      // corrugated sheet: ribs run down the slope, rust in patches
    float w = max(fwidth(vUvr.x / .3), .001), rib = sin(vUvr.x / .3 * 6.2832) * smoothstep(.6, .15, w);
    base *= .74 + .26 * clamp(lum_(tIron, wp * .17) * 2.4, .4, 1.5) + .17 * rib;
    float rust = smoothstep(.52, .78, fbm(wp * .11) + .12 * vnoise(wp * 1.3));
    base = mix(base, vec3(.19, .075, .035), rust * .75);
    base *= 1. - .12 * rep_(vUvr.x / 4.8, .06, fwidth(vUvr.x / 4.8));
    roughnessFactor = .52 + .3 * rust; metalnessFactor = .35 * (1. - rust);
  } else if (k == 5.) {                                      // platform paving, lit under its roof at night
    base *= clamp(.35 + lum_(tPave, wp * .42) * 1.9, .65, 1.3); base *= .82 + .3 * vnoise(wp * .6);
    roughnessFactor = .85; emis = base * vec3(.95, .97, 1.) * uDark * (vUvr.z > .5 ? .55 : .16);
  } else if (k == 6.) {                                      // yellow tactile strip
    vec2 tile = vec2(vUvr.x, vUvr.y * .4) / .08;
    float d = length(fract(tile) - .5), w = max(.01, fwidth(d));
    base *= 1. + .25 * (1. - smoothstep(.18 - w, .18 + w, d)) * (1. - smoothstep(.25, .8, fwidth(tile.x)));
    roughnessFactor = .7; emis = base * uDark * .55;
  } else if (k == 7.) {                                      // platform edge face: white coping, black and yellow bars
    float x = vUvr.x / .9 + vUvr.y * .35, w = fwidth(x);
    vec3 bars = mix(vec3(.04), vec3(.75, .5, .03), rep_(x, .5, w));
    base = vUvr.y > .66 ? base : bars; roughnessFactor = .75; emis = base * uDark * .3;
  } else if (k == 8.) {                                      // lamps and signal lights
    bool sig = base.g < base.r * .35 || base.r < base.g * .4;
    emis = base * (sig ? 2.6 + 2. * uDark : .12 + 5. * uDark);
  } else if (k == 9.) {                                      // floodlit at night
    base *= .9 + .15 * vnoise(side * .3); roughnessFactor = .6;
    emis = base * vec3(.72, .82, 1.) * uDark * (.42 + .4 * smoothstep(130., 15., vWorld.y));
  } else if (k == 10.) {                                     // ballast bed; aUv: across, along, 1 if real rails lie on it
    float u = vUvr.x, s = vUvr.y, au = abs(u), w = max(fwidth(u), .002), far_ = smoothstep(250., 1500., dist);
    float g = lum_(tGravel, wp * .55), g2 = lum_(tGravel, wp * .093 + .37);
    base *= mix(clamp(.15 + g * 2.3, .45, 1.6), 1., far_) * mix(clamp(.5 + g2 * 1.4, .7, 1.3), 1., far_ * .6);
    float oil = smoothstep(.85, .15, au) * (.55 + .45 * vnoise(vec2(s * .31, u * 2.)));
    base = mix(base, base * vec3(.34, .29, .25), oil);
    base = mix(base, vec3(.19, .09, .05), smoothstep(.34, .06, abs(au - .87)) * .55);        // rust dust off the rails
    base *= .9 + .2 * vnoise(vec2(s * .019, floor(s / 90.)));
    roughnessFactor = .97;
    if (vUvr.z < .9) {
      float ws = fwidth(s / .65), sl = rep_(s / .65, .42, ws) * smoothstep(1.4 + w, 1.4 - w, au);
      base = mix(base, vec3(.27, .25, .22) * (1. - .45 * oil), sl * .75);
      float r = line_(au - .875, .045, w);
      vec3 steel = vUvr.z > .25 ? vec3(.2, .11, .07) : vec3(.52, .5, .48);
      base = mix(base, steel, r); roughnessFactor = mix(roughnessFactor, vUvr.z > .25 ? .6 : .3, r); metalnessFactor = r * (vUvr.z > .25 ? .2 : .7);
    }
    emis = base * vec3(1., .72, .45) * uDark * .12;
  } else if (k == 11.) {                                     // the far dark band
    base *= .85 + .3 * vnoise(wp * .02); roughnessFactor = .85; emis = base * vec3(1., .7, .4) * uDark * .25;
  } else if (k == 12.) {                                     // station glazing, lit inside at night
    float x = vUvr.x / 1.6, w = fwidth(x), mull = rep_(x, .09, w);
    float on = step(.25, h21(vec2(floor(x), floor(vWorld.y))));
    base = mix(base, vec3(.3), mull); roughnessFactor = .14; metalnessFactor = .25;
    emis = vec3(1., .86, .6) * uDark * (1. - mull) * mix(on * .9, .7, clamp(w, 0., 1.));
  } else if (k == 13.) {                                     // the rail head, polished by wheels
    roughnessFactor = .26; metalnessFactor = .85;
  } else if (k == 14.) {                                     // under a roof
    emis = base * uDark * .45; roughnessFactor = .9;
  } else if (k == 15.) {                                     // stairs
    base *= 1. - .35 * rep_(vUvr.y / .32, .25, fwidth(vUvr.y / .32)); roughnessFactor = .9; emis = base * uDark * .5;
  } else if (k == 16.) {                                     // diamond mesh between the handrails
    vec2 d = vec2(vUvr.x + vUvr.y, vUvr.x - vUvr.y) / .115;
    vec2 f = abs(fract(d + .5) - .5);
    if (min(f.x, f.y) > .048 || max(fwidth(d.x), fwidth(d.y)) > .65) discard;
    roughnessFactor = .6;
  }
  diffuseColor.rgb = base;
`;
// stones catch the low sun
const NORMAL = `if (floor(vK + .5) == 10.) {
  float f = smoothstep(220., 40., distance(cameraPosition, vWorld));
  if (f > 0.) { vec2 g = texture2D(tGravelN, vWorld.xz * .55).rg * 2. - 1.; normal = normalize(mix(normal, normalize((viewMatrix * vec4(normalize(vec3(g.x, 1.1, -g.y)), 0.)).xyz), f)); } }`;

const LAMP_VS = `uniform float uScale; attribute vec3 color; varying vec3 vC; varying float vA;
void main() { vC = color; vec4 mv = modelViewMatrix * vec4(position, 1.0); float d = length(mv.xyz);
  gl_Position = projectionMatrix * mv; float s = uScale * 1.5 / d; gl_PointSize = clamp(s, 2.0, 26.0); vA = min(1.0, .35 + s * .2) * exp(-d / 14000.0); }`;
const LAMP_FS = `uniform float uDark; varying vec3 vC; varying float vA;
void main() { vec2 p = gl_PointCoord - .5; float r = dot(p, p) * 4.0; float a = max(0.0, 1.0 - r); a *= a; gl_FragColor = vec4(vC * a * vA * uDark * 1.4, 1.0); }`;

/* ---------- station name boards: yellow with black capitals, drawn once into one sheet ---------- */
function boardSheet(labels, names) {
  const W = 2048, cw = 256, ch = 84, H = Math.ceil(labels.length / 8) * ch;
  const canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H;
  const g = canvas.getContext('2d'), slots = new Map();
  const tex = new THREE.CanvasTexture(canvas); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  labels.forEach((name, i) => {
    const x = (i % 8) * cw, y = Math.floor(i / 8) * ch;
    g.fillStyle = '#111214'; g.fillRect(x, y, cw, ch); g.fillStyle = '#f7c915'; g.fillRect(x + 4, y + 4, cw - 8, ch - 8);
    g.fillStyle = '#121212'; g.textAlign = 'center'; g.textBaseline = 'middle';
    const rows = [...(names[name] || []), name.toUpperCase()];
    rows.forEach((t, j) => {
      const px = rows.length === 1 ? 37 : 20;
      g.font = `700 ${px}px "Helvetica Neue", Arial, sans-serif`;
      g.fillText(t, x + cw / 2, y + 6 + (j + 0.5) * 72 / rows.length, cw - 20);
    });
    slots.set(name, [x / W, 1 - (y + ch) / H, (x + cw) / W, 1 - y / H]);
  });
  return { tex, slots };
}

let mat, farMat, boardMat, lampMat, sheet, sleeperGeo, sleeperMat, deck = null, keys = null, base = '';
const chunkQueue = [], sleeperSets = new Set();
let running = 0, started = false;

function geometry(a) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(a.p, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(a.n, 3, true));
  g.setAttribute('color', new THREE.BufferAttribute(a.c, 3, true));
  g.setAttribute('aUv', new THREE.BufferAttribute(a.uv, 3));
  g.setAttribute('aK', new THREE.BufferAttribute(a.k, 1));
  if (a.f) g.setAttribute('aFat', new THREE.BufferAttribute(a.f, 3));
  if (a.i) { g.setIndex(new THREE.BufferAttribute(a.i, 1)); g.computeBoundingSphere(); }
  return g;
}
function mesh(a, m, cast) {
  const o = new THREE.Mesh(geometry(a), m); o.castShadow = cast; if (cast) o.customDepthMaterial = m.depth; o.receiveShadow = true; o.matrixAutoUpdate = false;
  return o;
}
function boardsMesh(list, ox, oz) {
  const pos = [], nor = [], uv = [], idx = [], led = [];
  list.forEach(([x, y, z, ux, uz, name, w = 1.55, offset = 0.07, indicator = false]) => {
    const [u0, v0, u1, v1] = sheet.slots.get(name), h = w * 0.32;
    for (const s of [1, -1]) {
      const nx = -uz * s, nz = ux * s, rx = nz, rz = -nx, cx = x - ox + nx * offset, cz = z - oz + nz * offset, v = pos.length / 3;
      for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { pos.push(cx + rx * w * a, y + h * b, cz + rz * w * a); nor.push(nx, 0, nz); led.push(+indicator); }
      uv.push(u0, v0, u1, v0, u1, v1, u0, v1);
      idx.push(v, v + 1, v + 2, v, v + 2, v + 3);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('aLed', new THREE.Float32BufferAttribute(led, 1));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeBoundingSphere();
  const o = new THREE.Mesh(g, boardMat); o.matrixAutoUpdate = false; o.receiveShadow = true;
  return o;
}

function pump(ctx) {
  while (running < 2 && chunkQueue.length) {
    const { key, ox, oz } = chunkQueue.shift(); running++;
    ctx.pool.run(WORKER, 'statics', [base, key, ox, oz]).then((r) => {
      const g = new THREE.Group(); g.position.set(ox, 0, oz); g.matrixAutoUpdate = false; g.updateMatrix();
      for (const part of [r.deck, r.fine]) {
        if (!part) continue;
        const whole = geometry(part.g);
        for (const [i, index] of part.lists.entries()) {
          const geo = new THREE.BufferGeometry();
          for (const n in whole.attributes) geo.setAttribute(n, whole.attributes[n]);
          geo.setIndex(new THREE.BufferAttribute(index, 1)); geo.boundingSphere = sphereOf(part.g.p, index);
          const o = new THREE.Mesh(geo, mat); o.matrixAutoUpdate = false; o.receiveShadow = o.castShadow = true; o.customDepthMaterial = mat.depth; o.visible = false; g.add(o);
          if (i === part.horizon) o.visible = true; else (part === r.deck ? decks : fine).push(o);
        }
      }
      if (r.far) { const f = mesh(r.far, farMat, false); f.renderOrder = 1; g.userData.far = f; g.add(f); }
      if (r.boards.length) { const b = boardsMesh(r.boards, ox, oz); g.userData.boards = b; g.add(b); }
      if (r.lamps.length) {
        const buf = new THREE.InterleavedBuffer(r.lamps, 6), lg = new THREE.BufferGeometry();
        lg.setAttribute('position', new THREE.InterleavedBufferAttribute(buf, 3, 0)); lg.setAttribute('color', new THREE.InterleavedBufferAttribute(buf, 3, 3));
        lg.computeBoundingSphere();
        const p = new THREE.Points(lg, lampMat); p.matrixAutoUpdate = false; p.visible = ctx.time.dark > 0.02; g.userData.lamps = p; g.add(p);
      }
      chunks.push(g); ctx.scene.add(g); ctx.shadowsChanged();
    }, (err) => console.error(`city3d rail chunk ${key}:`, err)).finally(() => { running--; ctx.pending--; pump(ctx); });
  }
}
const chunks = [], decks = [], fine = [], box = new THREE.Box3(), pt = new THREE.Vector3();
function sphereOf(p, index) {
  box.makeEmpty(); for (const v of index) box.expandByPoint(pt.fromArray(p, v * 3));
  return box.getBoundingSphere(new THREE.Sphere());
}

export default {
  id: 'rail', grid: 15, lods: [{ d: 420 }, { d: 2600 }], priority: -50,
  railTop: RAIL_TOP,
  // deck height above the ground under a vehicle on a bridge of its own kind (0 road, 1 rail), else 0
  deckHeight: (lon, lat, yaw, kind) => (deck ? deck.lookup(lon, lat, yaw, kind) : 0),
  inTunnel: (lon, lat, yaw, kind) => !!deck && deck.lookup(lon, lat, yaw, kind + 2) > 0,
  async init(ctx) {
    base = new URL(ctx.asset('./'), location.href).href;
    const json = (p) => fetch(ctx.asset(p)).then((r) => r.json());
    const [bridges, tunnels] = await Promise.all([json('data/3d/bridges.json'), json('data/tunnels.json')]);
    deck = deckIndex(bridges, tunnels);
    const t = (n) => ctx.tex(n);
    const uniforms = { tGravel: { value: t('gravel_floor').c }, tGravelN: { value: t('gravel_floor').n }, tConc: { value: t('concrete_wall_008').c },
      tAsph: { value: t('asphalt_02').c }, tIron: { value: t('corrugated_iron_02').c }, tPave: { value: t('pavement_02').c } };
    const spec = () => ({ key: 'rail', params: { vertexColors: true }, uniforms, vertexHead: VERTEX_HEAD, vertex: VERTEX, depthVertex: 'if (aK == 16.) transformed = vec3(0.);', fragmentHead: FRAGMENT_HEAD, color: COLOR, normal: NORMAL });
    mat = ctx.material(spec());
    farMat = ctx.material(spec()); farMat.polygonOffset = true; farMat.polygonOffsetFactor = -1; farMat.polygonOffsetUnits = -4;
    lampMat = new THREE.ShaderMaterial({ uniforms: { uDark: ctx.U.uDark, uScale: { value: 1000 } }, vertexShader: LAMP_VS, fragmentShader: LAMP_FS,
      blending: THREE.AdditiveBlending, transparent: true, depthWrite: false });
    // a sleeper: 2.75 m across the track, top just under the rail foot; no underside
    const box = new THREE.BoxGeometry(0.27, 0.12, 2.75); box.translate(0, 0.12, 0);
    box.setIndex([...box.index.array].filter((_, i) => (i >= 12 && i < 18) || i >= 24)); box.clearGroups(); box.userData.shared = true;
    sleeperGeo = box;
    sleeperMat = ctx.material({ key: 'railsleeper', params: { color: new THREE.Color('#8f887b'), roughness: 0.93 },
      color: 'diffuseColor.rgb *= (.75 + .4 * vnoise(vWorld.xz * 1.7)) * (1. - .25 * vnoise(vWorld.xz * .23));' });
    ctx.pending++;                                   // hold "idle" until the list of chunks is in
    ctx.pool.run(WORKER, 'keys', [base]).then((k) => {
      sheet = boardSheet(k.labels, k.names);
      boardMat = ctx.material({ key: 'railboard', params: { map: sheet.tex, roughness: 0.55 }, vertexHead: 'attribute float aLed; varying float vLed;', vertex: 'vLed = aLed;', fragmentHead: 'varying float vLed;',
        color: `if (vLed > .5) {
          float ink = 1. - smoothstep(.01, .85, diffuseColor.r);
          diffuseColor.rgb = vec3(.009); emis = vec3(1., .37, .035) * ink * (1.2 + .6 * uDark);
        } else emis = diffuseColor.rgb * uDark * .7;` });
      keys = new Set(k.cells);
      const size = ctx.geo.cellSize(k.zoom);
      for (const key of k.chunks) {
        const [x, y] = key.split('_').map(Number), [ox, oz] = ctx.geo.cellOrigin(k.zoom, x, y);
        chunkQueue.push({ key, ox, oz, size }); ctx.pending++;
      }
    }).catch((err) => console.error('city3d rail:', err)).finally(() => { ctx.pending--; });
  },
  has(z, x, y) { return !keys || keys.has(`${x}_${y}`); },
  async build(cell, lod, ctx) {
    const r = await ctx.pool.run(WORKER, 'cell', [base, `${cell.x}_${cell.y}`, cell.ox, cell.oz, cell.size, lod]);
    if (!r) return null;
    const g = new THREE.Group();
    const add = (o) => { g.add(o); o.updateMatrix(); };
    if (r.bed) add(mesh(r.bed, mat, false));
    if (r.solid) add(mesh(r.solid, mat, true));
    if (r.wires) add(mesh(r.wires, mat, false));
    const list = [], M = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
    for (const a of r.sleepers) {
      const im = new THREE.InstancedMesh(sleeperGeo, sleeperMat, a.length / 4);
      for (let i = 0; i < a.length; i += 4) im.setMatrixAt(i / 4, M.compose(p.set(a[i], a[i + 1], a[i + 2]), q.setFromAxisAngle(up, a[i + 3]), one));
      im.computeBoundingSphere(); im.receiveShadow = true; im.matrixAutoUpdate = false; im.visible = false;
      add(im); list.push(im);
    }
    if (list.length) { g.userData.sleepers = list; sleeperSets.add(g); }
    return g;
  },
  update(ctx) {
    // nearest structures first
    if (chunkQueue.length) {
      if (!started) { const t = ctx.view.target, half = chunkQueue[0].size / 2; const d = (c) => Math.hypot(c.ox + half - t.x, c.oz + half - t.z); chunkQueue.sort((a, b) => d(a) - d(b)); started = true; }
      pump(ctx);
    }
    const cam = ctx.camera.position, dark = ctx.time.dark > 0.02;
    lampMat.uniforms.uScale.value = ctx.renderer.domElement.height;
    const far = ctx.quality.far, alt = ctx.view.alt;
    const within = (o, d) => {
      const s = o.geometry.boundingSphere, q = o.parent.position;
      return (q.x + s.center.x - cam.x) ** 2 + (s.center.y - cam.y) ** 2 + (q.z + s.center.z - cam.z) ** 2 < (s.radius + d) ** 2;
    };
    for (const o of fine) o.visible = within(o, 650 * far);
    for (const o of decks) o.visible = within(o, 4300 * far + alt * 2);
    for (const c of chunks) {
      const { lamps, boards, far: band } = c.userData;
      if (lamps) lamps.visible = dark && within(lamps, 14000 * far + alt * 2);
      if (band) band.visible = within(band, 14000 * far + alt * 2);
      if (boards) boards.visible = within(boards, 900 * far);
    }
    for (const g of sleeperSets) {
      if (!g.parent) { if (g.userData.seen) sleeperSets.delete(g); continue; }
      g.userData.seen = true;
      for (const im of g.userData.sleepers) {
        const s = im.boundingSphere, d = Math.hypot(g.position.x + s.center.x - cam.x, s.center.y - cam.y, g.position.z + s.center.z - cam.z) - s.radius;
        im.visible = d < 230 * far;
      }
    }
  },
};
