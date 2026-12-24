// The player: two Gen Z Mumbaikars, four looks each. One skinned mesh (one draw, one more in the shadow) and a soft shade under the feet.
import * as THREE from 'three';
import { B, PEOPLE, build, dims, skeleton, lookOf } from './character.model.js';
import { makePoser, SEATS } from './character.pose.js';

const RAD = Math.PI / 180, clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), turn = (a) => ((a % 360) + 540) % 360 - 180;

/* colour comes on the vertices; here are the things too fine for triangles: the face, hair strands, weaves and prints.
   aMat: zone (see character.model.js), roughness, u, v */
const SPEC = {
  params: { side: THREE.DoubleSide, roughness: .8 },
  vertexHead: 'attribute vec3 aCol; attribute vec4 aMat; varying vec3 vC; varying vec4 vM; varying vec3 vP; uniform float uHelmet; uniform vec3 uSkull, uRound;',
  // under a helmet everything above the rim that belongs to the hair (or the clip in it) is drawn in close to the skull
  vertex: `vC = aCol; vM = aMat; vP = position;
  if (uHelmet > .5 && (int(aMat.x + .5) == 2 || int(skinIndex.x + .5) == 17) && position.y > uSkull.y - uRound.y * .55) { vec3 q = transformed - uSkull; transformed = uSkull + q / max(1., length(q / uRound)); }`,
  fragmentHead: `varying vec3 vC; varying vec4 vM; varying vec3 vP; uniform vec3 uInk; uniform vec4 uFace; uniform float uChest;
  float aa(float d) { float w = fwidth(d) * .8 + 1e-5; return 1. - smoothstep(-w, w, d); }        // inside where d < 0
  float lineAt(float x, float hw) { float w = fwidth(x) + 1e-5; return 1. - smoothstep(hw - w, hw + w, abs(x)); }
  float fine(float scale) { return clamp(1.6 - fwidth(vP.y) * scale, 0., 1.); }                   // detail that fades before it shimmers`,
  color: `
  int zone = int(vM.x + .5); vec3 c = vC; roughnessFactor = vM.y; vec2 uv = vM.zw;
  vec2 cloth = vec2((abs(vP.x) + abs(vP.z)) * 1.3, vP.y);
  if (zone == 1) {                                                       // the face, in head heights: u across, v up from the chin
    float u = uv.x, v = uv.y, au = abs(u), skinny = vnoise(uv * 38.);
    c *= .97 + .06 * skinny;
    c = mix(c, c * vec3(1.12, .82, .8), .6 * exp(-pow((au - .2) / .08, 2.) - pow((v - .34) / .065, 2.)));                  // warmth on the cheeks
    c = mix(c, c * vec3(1.06, .86, .84), .4 * exp(-pow(u / .05, 2.) - pow((v - .335) / .04, 2.)));                        // and the nose tip
    c *= 1. - .08 * exp(-pow((au - .145) / .09, 2.) - pow((v - .505) / .05, 2.));                                          // the shade of the sockets
    c *= 1. - .07 * exp(-pow((au - .06) / .022, 2.) - pow((v - .4) / .09, 2.));                                          // sides of the nose
    // eyes: an almond, iris, catchlight, the upper lid heavier than the lower
    vec2 e = vec2(au - .145, v - .49); float k = e.x / .08, top = .04 * (1. - k * k) + .005 * k, bot = -.027 * (1. - k * k);
    float open = aa(max(max(e.y - top, bot - e.y), abs(k) - 1.));
    vec2 ir = vec2(u - sign(u) * .142, v - .494); float r = length(ir);
    vec3 eye = vec3(.62, .57, .53) * (1. - .45 * smoothstep(.2, 1., abs(k))) * (1. - .5 * smoothstep(-.004, .024, e.y));
    eye = mix(eye, vec3(.05, .022, .009), aa(r - .037)); eye = mix(eye, vec3(.006, .004, .003), aa(r - .018)); eye = mix(eye, vec3(1.), aa(length(ir - vec2(-.012, .012)) - .0085));
    c = mix(c, eye, open);
    c = mix(c, vec3(.022, .011, .008), lineAt(e.y - top, .0038 + uFace.x * .0035) * aa(abs(k) - 1.08));                  // lash line
    c = mix(c, c * .55, lineAt(e.y - bot, .0022) * aa(abs(k) - .95));
    c = mix(c, c * .72, .7 * lineAt(e.y - top - .018 - .004 * (1. - k * k), .0035) * aa(abs(k) - 1.));                    // lid crease
    // brows: thicker towards the nose, a soft arch
    float t = clamp((au - .048) / .2, 0., 1.), arch = .589 + .016 * sin(t * 2.5) - .014 * t * t, thick = mix(.021, .009, t) * (1. - .42 * uFace.x);
    float brow = aa(abs(v - arch) - thick) * aa(abs(au - .148) - .1);
    c = mix(c, vec3(.018, .01, .007), brow * (.74 + .26 * vnoise(vec2(u * 190. + v * 70., v * 45.))));
    // nostrils, lips and the line of the mouth, corners lifted a little
    c = mix(c, c * .38, aa(length(vec2((au - .034) / 1.5, v - .299 - (au - .034) * .2)) - .0105));
    float lift = 2. * u * u, mouth = .204 + lift, w = 1. - pow(au / .128, 2.);
    float upper = .021 * w * (1. - .28 * exp(-pow(u / .018, 2.))) + .001, lower = .03 * w;
    float lips = aa(max(max(v - mouth - upper, mouth - lower - v), au - .128));
    c = mix(c, vC * mix(vec3(.9, .55, .55), vec3(.98, .44, .48), uFace.x) * (v > mouth ? .8 : 1.02), lips);
    if (lips > .5) roughnessFactor = .42;
    c = mix(c, vec3(.045, .012, .01), lineAt(v - mouth, .0032) * aa(au - .134));
    c *= 1. - .08 * exp(-pow(u / .07, 2.) - pow((v - .152) / .018, 2.));                                                  // under the lower lip
    // stubble
    float beard = max(smoothstep(.27, .2, v) * (1. - lips), aa(length(vec2(u / 2.4, v - .256)) - .022)) * step(.02, v);
    c = mix(c, c * vec3(.42, .42, .45), uFace.y * beard * (.7 + .6 * vnoise(uv * 160.) * fine(60.)));
  } else if (zone == 2) {                                                // hair: strands along the lock, a band of sheen
    float s = vnoise(vec2(uv.x * 9., uv.y * .7)) * .7 + vnoise(vec2(uv.x * 23., uv.y * 2.1)) * .5;
    c *= mix(1., .45 + 1.1 * s, .85 * fine(90.)); roughnessFactor = .8 - .14 * s;
  } else if (zone == 3) { c *= .95 + .1 * vnoise(vP.xy * 60. + vP.z * 40.);
  } else if (zone == 4) {                                                // denim: twill, worn thighs and knees, seams with stitching
    float twill = vnoise(vec2((cloth.x + cloth.y) * 330., (cloth.x - cloth.y) * 120.));
    c *= 1. + (twill - .5) * .18 * fine(220.) + (vnoise(cloth * 17.) - .5) * .2;
    float front = exp(-pow(sin(uv.x * .5) / .35, 2.)) * (exp(-pow((vP.y - .66) / .14, 2.)) + .6 * exp(-pow((vP.y - .47) / .05, 2.)));
    c = mix(c, c * 1.35 + .03, clamp(front, 0., 1.) * .55);
    float seam = lineAt(cos(uv.x), .045); c *= 1. - .3 * seam; c = mix(c, vec3(.33, .2, .07), lineAt(abs(cos(uv.x)) - .1, .012) * fine(150.) * .7);
  } else if (zone == 5) {                                                // checks
    vec2 g = vec2(uv.x * .135, uv.y) / .062; vec2 f = abs(fract(g) - .5);
    float a = smoothstep(.2, .2 - fwidth(g.x), f.x), b = smoothstep(.2, .2 - fwidth(g.y), f.y);
    c = mix(c, uInk * .55, (a + b) * .36); c = mix(c, uInk, (lineAt(f.x - .34, .02) + lineAt(f.y - .34, .02)) * .5 * fine(70.));
    c *= .94 + .12 * vnoise(cloth * 260.);
  } else if (zone == 6) {                                                // a printed tee: a low sun over three waves, bigger on the back
    float back = step(vP.x, 0.);
    vec2 p = vec2(back > .5 ? -vP.z : vP.z, vP.y - uChest - .005) / mix(.062, .105, back);
    float sun = aa(length(p - vec2(0., .25)) - .62) * step(.12, p.y);
    float wave = 0.; for (int i = 0; i < 3; i++) wave = max(wave, lineAt(p.y + .08 + float(i) * .27 - .09 * sin(p.x * 6. + float(i) * 1.7), .065) * aa(abs(p.x) - .9 + float(i) * .14));
    c = mix(c, uInk, max(sun, wave) * .92); c *= .94 + .12 * vnoise(cloth * 240.);
  } else if (zone == 7) {                                                // block print: small flowers in rows
    vec2 g = vec2(uv.x * .13, uv.y) / .047; g.x += .5 * step(1., mod(g.y, 2.)); vec2 p = fract(g) - .5;
    float petal = aa(length(p) - .19 - .07 * cos(4. * atan(p.y, p.x))); petal = mix(petal, aa(.085 - length(p)) * petal, .9);
    c = mix(c, uInk, petal * .85 * fine(55.)); c *= .93 + .14 * vnoise(cloth * 230.);
  } else if (zone == 0) c *= 1. + (vnoise(cloth * vec2(300., 340.)) - .5) * .2 * fine(150.) + (vnoise(cloth * 21.) - .5) * .09;
  if (zone == 0 || zone == 4 || zone == 5 || zone == 6 || zone == 7) c *= 1. + (vnoise(vec2(uv.x * 3.2, vP.y * 19.)) - .5) * .16;   // soft creases
  diffuseColor.rgb = c;
  ao = zone == 1 ? 1. : clamp(.86 + .25 * vWorldN.y, .6, 1.);`,
};

export async function makeCharacter(G) {
  const ctx = G.ctx, geos = new Map(), off = [];
  const geometry = (id, look) => { const k = id + look; if (!geos.has(k)) geos.set(k, build(id, look)); return geos.get(k); };

  /* one person ready to pose: the group, its mesh, skeleton and poser */
  function figure(id, look) {
    const d = dims(id), o = lookOf(id, look), bones = skeleton(d), helmet = { value: 0 };
    const mat = ctx.material({ ...SPEC, uniforms: { uInk: { value: new THREE.Color(o.t2) }, uFace: { value: new THREE.Vector4(d.f ? 1 : 0, o.stubble || 0, 0, 0) }, uChest: { value: d.chestY }, uHelmet: helmet, uSkull: { value: new THREE.Vector3(.012, d.chin + .55 * d.HH, 0) }, uRound: { value: new THREE.Vector3(.41 * d.HH + .016, .47 * d.HH + .016, .34 * d.HH + .016) } } });
    const mesh = new THREE.SkinnedMesh(geometry(id, look), mat); mesh.name = 'player';
    mesh.add(bones[0]); mesh.bind(new THREE.Skeleton(bones)); mesh.frustumCulled = false; mesh.castShadow = mesh.receiveShadow = true;
    mat.shadowSide = THREE.BackSide;
    for (const i of [B.helmet, B.phone]) bones[i].scale.setScalar(0);
    const group = new THREE.Group(); group.matrixAutoUpdate = false; group.add(mesh);
    return { id, look, d, o, helmet, bones, mat, mesh, group, poser: makePoser(d, bones), dispose() { group.removeFromParent(); mat.dispose(); mesh.skeleton.dispose(); } };
  }

  /* the soft contact shade: one patch under each foot and a fainter one under the body */
  const dot = document.createElement('canvas'); dot.width = dot.height = 64;
  { const g = dot.getContext('2d'), r = g.createRadialGradient(32, 32, 0, 32, 32, 32); for (const [s, a] of [[0, .9], [.35, .6], [.7, .18], [1, 0]]) r.addColorStop(s, `rgba(0,0,0,${a})`); g.fillStyle = r; g.fillRect(0, 0, 64, 64); }
  const shadeGeo = new THREE.BufferGeometry(), shadeTex = new THREE.CanvasTexture(dot);
  shadeGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(36), 3).setUsage(THREE.DynamicDrawUsage));
  shadeGeo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1], 2));
  shadeGeo.setIndex([0, 2, 1, 0, 3, 2, 4, 6, 5, 4, 7, 6, 8, 10, 9, 8, 11, 10]);
  const shadeMat = new THREE.MeshBasicMaterial({ map: shadeTex, transparent: true, depthWrite: false, opacity: .5, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -6 });
  const shade = new THREE.Mesh(shadeGeo, shadeMat); shade.name = 'player-shade'; shade.frustumCulled = false; shade.visible = false; ctx.scene.add(shade);
  function patch(n, x, y, z, fx, fz, a, b) {                      // centre, heading (unit), half length, half width
    const P = shadeGeo.attributes.position.array; let i = n * 12;
    for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { P[i++] = x + fx * a * u - fz * b * v; P[i++] = y; P[i++] = z + fz * a * u + fx * b * v; }
  }

  let fig = null, t = 0, phase = 0, frame = 0, still = 0, speed = 0, accel = 0, dip = 0, bank = 0, lastHead = G.me.head, phone = 0, emoting = null, seated = null, wasShown = false, hair = 0, hairV = 0, px = G.me.x, pz = G.me.z, cost = 0;
  const M = new THREE.Matrix4(), T = new THREE.Matrix4(), P = new THREE.Vector3(), R = new THREE.Quaternion(), E = new THREE.Euler(), ONE = new THREE.Vector3(1, 1, 1), W = new THREE.Vector3();
  const who = () => (G.save.who === 'm' ? 'm' : 'f'), lookNow = () => (G.save.who ? ((G.save.look | 0) % 4 + 4) % 4 : 0);
  function refresh() {
    const id = who(), look = lookNow(); if (fig && fig.id === id && fig.look === look) return;
    if (fig) fig.dispose(); fig = figure(id, look); ctx.scene.add(fig.group); ctx.shadowsChanged();
  }
  off.push(G.listen('land', (v) => { dip = clamp(.25 + (v || 0) / 9); }));
  off.push(G.listen('ride', () => { ctx.shadowsChanged(); }));

  function update(dt) {
    const began = performance.now(); refresh(); t += dt; frame++;
    const me = G.me, q = G.ride, seat = q && q.seat, shown = G.cam.view !== 2 && !(seat && seat.show === false), f = fig, d = f.d;
    const gone = Math.hypot(me.x - px, me.z - pz); px = me.x; pz = me.z;
    f.group.visible = shown;
    if (shown !== wasShown) { wasShown = shown; ctx.shadowsChanged(); }
    if (!shown) { shade.visible = false; return; }
    if (!dt) return;

    // speed, and what it does to the body: lean into a start and a stop, bank into a turn
    const v = q ? q.v || 0 : me.v, a = (v - speed) / dt; speed = v; accel += (clamp(a, -9, 9) - accel) * Math.min(1, dt * 7);
    const rate = turn(me.head - lastHead) / dt * RAD; lastHead = me.head;
    bank += ((q ? 0 : clamp(Math.atan(v * rate / 9.8) * .7, -.2, .2)) - bank) * Math.min(1, dt * 7);
    dip *= Math.exp(-dt * 7);
    const emote = !q && !me.air && me.emote;
    if (emote && !emoting) emoting = Math.floor(performance.now() / 6500) % 2 ? 'wave' : 'dance';
    if (!emote) emoting = null;
    const mode = q ? 'ride' : me.air ? 'air' : emote ? 'emote' : 'foot';

    // the stride is driven by ground covered, so the planted foot stays where it is
    const run = clamp((Math.abs(v) - 2.4) / 2.2), C = 1.15 + .3 * clamp((v - 1) / 1.2) + (2.5 - 1.45) * run;
    if (!q && !me.air && me.v > .02) phase = (phase + (gone > 0 && gone < 1.5 ? gone : me.v * dt) / C) % 1;
    else if (q && seat?.pose === 'push') phase = (phase + v * dt / 1.2 + 1) % 1;
    else if (!q && me.v <= .02) phase += ((phase > .25 && phase < .75 ? .5 : phase >= .75 ? 1 : 0) - phase) * Math.min(1, dt * 5);
    still = mode === 'foot' && me.v < .05 ? still + dt : 0;
    const look = still > 5 && (still - 5) % 15 < 4.5;                 // now and then, the phone
    phone += ((look ? 1 : 0) - phone) * Math.min(1, dt * 4.5); if (still === 0) phone = 0;

    // what the vehicle says about its seat, relative to the hip point, left hand and foot first
    if (seat !== seated) { seated = seat; }
    let feet = null, grips = null;
    if (seat) {
      const rel = (l) => l && l.length === 2 && [...l].sort((m, n) => m[2] - n[2]).map((p) => [p[0] - seat.x, p[1] - seat.y, p[2] - (seat.z || 0)]);
      feet = rel(seat.feet); grips = rel(seat.grips);
    }
    const bones = f.bones, two = seat && (seat.pose === 'bike' || seat.pose === 'scooter');
    bones[B.helmet].scale.setScalar(two ? 1 : 0); bones[B.hat].scale.setScalar(two ? 0 : 1); f.helmet.value = two ? 1 : 0;
    bones[B.phone].scale.setScalar(phone > .35 ? 1 : 0);

    f.poser.pose({ mode, pose: seat?.pose, seatLean: seat?.lean, feet, grips, t, v, phase, lean: clamp(accel * .022, -.13, .16), dip, up: me.vy, emote: emoting, phone }, dt, mode === 'ride');

    // long hair swings behind the move and bobs with the step
    const push = clamp(-v * .035 - accel * .02, -.45, .12) + Math.sin(phase * Math.PI * 4) * .05 * clamp(me.v / 2) + (mode === 'air' ? clamp(me.vy * .08, -.4, .3) : 0);
    hairV += ((push - hair) * 90 - hairV * 9) * Math.min(dt, .033); hair += hairV * Math.min(dt, .033);
    bones[B.hairTail].rotation.set(clamp(-rate * .05, -.18, .18), 0, two ? Math.min(0, hair) * .4 : hair);

    if (q && seat && q.root) {                                     // sit in the vehicle: its own matrix, then the hip point
      q.root.updateWorldMatrix(true, false);
      f.group.matrix.copy(q.root.matrixWorld).multiply(T.makeTranslation(seat.x, seat.y - d.hip, seat.z || 0));
      shade.visible = false;
    } else {
      const yaw = (90 - me.head) * RAD;
      R.setFromEuler(E.set(bank, yaw, 0, 'YXZ'));
      f.group.matrix.compose(P.set(me.x, me.y, me.z), R, ONE);
      // the shade lies on the floor and thins as the feet leave it
      const floor = me.air ? G.floor(me.x, me.z, me.y, me.head) : me.y, high = clamp((me.y - floor) / 1.2), fx = Math.cos(yaw), fz = -Math.sin(yaw);
      f.poser.feet.forEach((p, i) => { const lift = clamp(1 - p.y * 5); patch(i, me.x + fx * (p.x + .04) - fz * p.z, floor + .012, me.z + fz * (p.x + .04) + fx * p.z, fx, fz, .2 * lift, .12 * lift); });
      patch(2, me.x, floor + .01, me.z, fx, fz, .42 + high * .2, .4 + high * .2);
      shadeGeo.attributes.position.needsUpdate = true; shadeMat.opacity = .55 * (1 - high * .7) * (1 - .35 * ctx.time.dark); shade.visible = true;
    }
    f.group.matrixWorldNeedsUpdate = true;
    if ((Math.abs(v) > .08 || me.air || emote || phone > .02 && phone < .98) && frame % 3 === 0) ctx.shadowsChanged();
    cost += (performance.now() - began - cost) * .02;
  }

  /* a picture of a person for the picker: its own scene, light and target; the renderer is left as it was found */
  async function portrait(id, look = 0, w = 320, h = 480) {
    const r = ctx.renderer, f = figure(id === 'm' ? 'm' : 'f', look), d = f.d, scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(20, w / h, .1, 30);
    f.poser.pose({ mode: 'foot', t: 1.2, v: 0, phase: 0, lean: 0, dip: 0, up: 0, emote: null, phone: 0 }, 0, true);
    f.group.matrix.identity(); scene.add(f.group);
    const sun = new THREE.DirectionalLight(0xfff1e0, 2.1), rim = new THREE.DirectionalLight(0xdfe8ff, 1.1); sun.position.set(3, 3, 2.2); rim.position.set(-2, 2, -3);
    scene.add(new THREE.HemisphereLight(0xf2f4ff, 0x9a8778, 2.1), sun, rim);
    const tall = (d.H + .1) * Math.max(1, .5 / (w / h)), dist = tall / 2 / Math.tan(10 * RAD) * 1.02, az = 28 * RAD;
    cam.position.set(Math.cos(az) * dist, d.H * .58, Math.sin(az) * dist); cam.lookAt(0, d.H * .5, 0);
    const rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: 4 });
    const was = { rt: r.getRenderTarget(), col: r.getClearColor(new THREE.Color()), a: r.getClearAlpha(), tm: r.toneMapping, ex: r.toneMappingExposure, ac: r.autoClear, sh: r.shadowMap.needsUpdate, sc: r.getScissorTest() };
    const px = new Uint16Array(w * h * 4);
    try {
      r.shadowMap.needsUpdate = false; r.autoClear = true; r.setScissorTest(false); r.setRenderTarget(rt); r.setClearColor(0, 0); r.clear(); r.render(scene, cam);
      r.readRenderTargetPixels(rt, 0, 0, w, h, px);
    } finally {
      r.setRenderTarget(was.rt); r.setClearColor(was.col, was.a); r.toneMapping = was.tm; r.toneMappingExposure = was.ex; r.autoClear = was.ac; r.shadowMap.needsUpdate = was.sh; r.setScissorTest(was.sc);
      rt.dispose(); f.dispose();
    }
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h; const g = cv.getContext('2d'), img = g.createImageData(w, h), half = THREE.DataUtils.fromHalfFloat;
    const srgb = (x) => { const s = x > .8 ? .8 + .2 * (1 - Math.exp(-(x - .8) / .2)) : x; return 255 * (s <= .0031308 ? s * 12.92 : 1.055 * s ** (1 / 2.4) - .055); };
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = ((h - 1 - y) * w + x) * 4, o = (y * w + x) * 4, al = Math.min(1, half(px[i + 3]));
      for (let k = 0; k < 3; k++) img.data[o + k] = al ? srgb(half(px[i + k]) / al) : 0;
      img.data[o + 3] = al * 255;
    }
    g.putImageData(img, 0, 0); return cv.toDataURL('image/png');
  }

  refresh();
  return {
    update, portrait, people: PEOPLE, seats: SEATS,
    set(id, look = 0) { G.save.who = id === 'm' ? 'm' : 'f'; G.save.look = ((look | 0) % 4 + 4) % 4; G.store(); refresh(); G.emit('character', { id: G.save.who, look: G.save.look }); },
    stats: () => ({ tris: fig.mesh.geometry.userData.tris, ms: +cost.toFixed(3) }),
    dispose() { for (const u of off) u(); if (fig) fig.dispose(); fig = null; for (const g of geos.values()) g.dispose(); geos.clear(); shade.removeFromParent(); shadeGeo.dispose(); shadeMat.dispose(); shadeTex.dispose(); },
  };
}
