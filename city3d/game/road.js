/* Road vehicles the player rides: bicycle to double-decker, and the handcart. road.geo.js builds them (from the traffic's own
   models, so a borrowed one keeps its shape and paint), road.drive.js moves them; this puts the two on the screen. */
import { parts, release } from './road.geo.js';
import { makeDrive } from './road.drive.js';
import { byId } from './fleet.js';

const lin = (hex) => [1, 3, 5].map((i) => Math.pow(parseInt(hex.slice(i, i + 2), 16) / 255, 2.2)), RAD = Math.PI / 180, clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const CAR = ['#e6e4dc', '#b9bcbf', '#d9d8d2', '#8d9094', '#4c4f55', '#7e1f1c', '#1f3f6e', '#c9c3b4'].map(lin), TWO = ['#17181a', '#7e1f1c', '#1f3f6e', '#8d9094', '#e6e4dc'].map(lin), GOODS = ['#e6e4dc', '#c2561f', '#2a5d9c', '#d5a414', '#3f7a4a'].map(lin);
const paintFor = (id, seed) => { const l = /moto|scooter/.test(id) ? TWO : /tempo|truck|tanker/.test(id) ? GOODS : id === 'cab' ? CAR.slice(0, 3) : /hatch|sedan|suv/.test(id) ? CAR : CAR.slice(0, 1); return l[seed % l.length]; };
// third-person arm: length and height; bigger things need to be seen over
const CAM = { bicycle: [4.2, 1.45], scooter: [4.3, 1.5], moto: [4.5, 1.45], auto: [5.2, 1.9], taxi: [6, 1.8], cab: [6.2, 1.8], hatch: [5.8, 1.75], sedan: [6.3, 1.8], suv: [6.6, 2.1], tempo: [6.4, 2.2], truck: [11, 3.7], tanker: [11, 3.7], best: [14, 3.9], bestdd: [16, 5], cart: [4.8, 1.9] };

export async function place(G, id) {
  return G.spot(G.me.x, G.me.z, G.me.head, /truck|tanker|best/.test(id) ? 1.5 : /bicycle|moto|scooter/.test(id) ? .5 : 1) || null;
}

/* the traffic's vehicle material (paint, dust, shut lines, number plate, lamps), or a plain one when there is no traffic */
function paintwork(ctx) {
  const m = ctx.layers.life?.cars?.[0]?.material; if (m) return m;
  return ctx.material({ key: 'game-road-plain', params: { side: ctx.THREE.DoubleSide },
    vertexHead: 'attribute vec3 aCol, aTint, aTint2, aAnim; attribute float aPaint, aLamp; varying vec3 vCol; varying float vLamp, vOn;',
    vertex: 'vCol = aPaint > 1.5 ? aTint2 : aPaint > .5 ? aTint : aCol; vLamp = aLamp; vOn = fract(aAnim.y);',
    fragmentHead: 'varying vec3 vCol; varying float vLamp, vOn;',
    color: 'diffuseColor.rgb = vCol; int k = int(vLamp + .5); roughnessFactor = k == 6 ? .3 : k == 7 ? .25 : .75; metalnessFactor = k == 7 ? .75 : .08; if (k == 1) emis = vec3(1.0, .92, .75) * uDark * 5.0 * step(vOn, .4); if (k == 2) emis = vec3(1.0, .035, .008) * (uDark * 2.0 + 1.4 * step(.2, vOn) * step(vOn, .3));' });
}
function glazing(ctx) {
  const uAlpha = { value: .4 };
  const m = ctx.material({ key: 'game-road-glass', params: { side: ctx.THREE.DoubleSide, transparent: true, depthWrite: false, forceSinglePass: true, roughness: .05 }, uniforms: { uAlpha }, fragmentHead: 'uniform float uAlpha;',
    color: `vec3 V = normalize(cameraPosition - vWorld), Nw = normalize(vWorldN); if (dot(Nw, V) < 0.0) Nw = -Nw;
vec3 R = reflect(-V, Nw); float fr = pow(1.0 - clamp(dot(Nw, V), 0.0, 1.0), 4.0);
vec3 sky = R.y > 0.0 ? mix(uHazeCol, vec3(.2, .38, .68), smoothstep(0.0, .6, R.y)) : uHazeCol * .2;
diffuseColor = vec4(.02, .032, .042, min(.92, uAlpha + fr * uAlpha * 1.5)); roughnessFactor = .05; emis = sky * (.05 + fr) * uAlpha * (1.0 - uDark * .9);` });
  m.userData.alpha = uAlpha; return m;
}
function soft(THREE, draw) {
  const c = document.createElement('canvas'); c.width = c.height = 64; draw(c.getContext('2d'));
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

let pedal = 0;                                                     // shared, as the one character's pedal angle is
export async function make(G, id, spot) {
  const { ctx, THREE } = G, P = parts(THREE, id), paint = paintwork(ctx), seed = Math.abs(Math.round(spot.seed ?? spot.x * 7 + spot.z * 13)) % 997;
  const tint = spot.tint || paintFor(id, seed), tint2 = spot.tint2 || tint;
  const S = makeDrive(id, { x0: P.x0, x1: P.x1, W: P.two ? .6 : P.W * (P.W < 2.3 ? .9 : 1), xf: P.front, xr: P.rear, two: P.two }, spot, {
    floor: (x, z, y, head) => G.floor(x, z, y, head), hit: (x, z, r, y) => G.hit(x, z, r, y),
    wet: (x, z, y) => G.world.sea(x, z) && G.floor(x, z, y) < ctx.groundHeight(x, z) + 1.5,
    people: (x, z, r) => { const l = ctx.layers.life?.game?.people?.(x, z, r); if (l) for (const p of l) p.y = ctx.groundHeight(p.x, p.z); return l; },   // they walk on the ground: one on a bridge drives on over them
  });

  // every part is a set of instances of one, so the traffic's material can draw it; the arrays are shared, only paint and state are its own
  const made = [];
  function inst(src, n = 1) {
    const g = new THREE.BufferGeometry(); for (const k of Object.keys(src.attributes)) g.setAttribute(k, src.attributes[k]);
    for (const [k, v] of [['aTint', tint], ['aTint2', tint2], ['aAnim', [0, seed, 0]]]) { const a = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3); for (let i = 0; i < n; i++) a.set(v, i * 3); g.setAttribute(k, a); }
    const m = new THREE.InstancedMesh(g, paint, n); m.frustumCulled = false; m.receiveShadow = true; m.renderOrder = 10; made.push({ m, src });
    for (let i = 0; i < n; i++) m.setMatrixAt(i, new THREE.Matrix4());
    return m;
  }
  const root = new THREE.Group(), base = new THREE.Group(), road = new THREE.Group(); ctx.scene.add(root, base, road);
  for (const o of [root, base, road]) o.rotation.order = 'YZX';
  const body = inst(P.body), wheels = inst(P.wheels[0].g, P.wheels.length), steer = P.steer && inst(P.steer), crank = P.crank && inst(P.crank);
  root.add(body); base.add(wheels); if (steer) root.add(steer); if (crank) root.add(crank);
  const glassMat = P.glass && glazing(ctx); if (P.glass) { const m = new THREE.Mesh(P.glass, glassMat); m.renderOrder = 12; root.add(m); }

  // soft shade under it, and at night the road it lights (what is there, made brighter: no lamp is added to the scene)
  const shadeTex = soft(THREE, (g) => { g.filter = 'blur(6px)'; g.fillStyle = '#000'; g.beginPath(); g.roundRect(9, 9, 46, 46, 12); g.fill(); });
  const flat = () => new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const shade = new THREE.Mesh(flat(), new THREE.MeshBasicMaterial({ map: shadeTex, transparent: true, opacity: .55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 }));
  shade.scale.set(P.L * 1.12, 1, (P.two ? .75 : P.W) * 1.25); shade.position.set((P.x0 + P.x1) / 2, .025, 0); shade.renderOrder = 9; road.add(shade);
  let pool = null, poolTex = null;
  if (P.lamp) {
    poolTex = soft(THREE, (g) => { g.fillStyle = '#000'; g.fillRect(0, 0, 64, 64); g.translate(2, 32); g.scale(1, .5); const q = g.createRadialGradient(22, 0, 1, 24, 0, 38); q.addColorStop(0, '#fff'); q.addColorStop(.45, '#777'); q.addColorStop(1, '#000'); g.fillStyle = q; g.fillRect(-2, -64, 66, 128); });
    pool = new THREE.Mesh(flat(), new THREE.MeshBasicMaterial({ map: poolTex, transparent: true, depthWrite: false, fog: false, blending: THREE.CustomBlending, blendSrc: THREE.DstColorFactor, blendDst: THREE.OneFactor, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 }));
    const len = P.two ? 11 : 17; pool.scale.set(len, 1, P.two ? 6 : 10); pool.position.set(P.lamp.x + len / 2 - .2, .045, 0); pool.renderOrder = 11; pool.visible = false; road.add(pool);
  }

  const M = new THREE.Matrix4(), A = new THREE.Matrix4(), B = new THREE.Matrix4(), V = new THREE.Vector3(), turnAt = new THREE.Matrix4(), ident = new THREE.Matrix4();
  // a turn by `a` radians about the line through p along d
  const about = (out, p, d, a) => out.makeTranslation(p[0], p[1], p[2]).multiply(B.makeRotationAxis(V.set(...d), a)).multiply(B.makeTranslation(-p[0], -p[1], -p[2]));
  const eye = new THREE.Vector3(), grips = P.grips.map((g) => [...g]), feet = P.feet && P.feet.map((f) => [...f]);
  let parked = false, lamps = null, bumpAt = 0, clock = 0, horn = false;

  const ride = {
    id, name: byId[id].name, kind: 'road', size: { L: P.L, W: P.W, H: P.H }, root, parts: [root, base],
    seat: { x: P.seat[0], y: P.seat[1], z: P.seat[2], pose: P.seat[3], show: true, grips, feet },
    cam: { dist: CAM[id][0], height: CAM[id][1], tilt: -10 },
    x: S.x, y: S.y, z: S.z, head: S.head, pitch: 0, roll: 0, v: 0, rpm: 0, throttle: 0, skid: 0, lights: false, horn: false, drive: S,
    eyeAt() { root.updateMatrixWorld(); return eye.set(...P.eye).applyMatrix4(root.matrixWorld).toArray(); },
    update(dt, input) {
      if (input.hit('lights')) lamps = !(lamps ?? ctx.U.uDark.value > .3);
      S.update(dt, input); horn = !!input.horn; clock += dt;
      if (S.bump && clock - bumpAt > .4) { bumpAt = clock; G.emit('bump', S.bump); }
      if (S.landed > 2.5) G.emit('bump', Math.min(.4, S.landed / 16));
      if (crank) pedal += dt * S.v * 6.2832 / 4.4;                  // the same turn as the character's legs (character.pose.js)
      show(dt);
    },
    idle() {},                                                     // left standing: nothing moves, nothing to do
    canExit: () => Math.abs(S.v) < 3,
    whyNot: () => 'Slow down first',
    recover() {
      const s = G.spot(S.x, S.z, S.head, P.W / 2 + .3); if (!s) return;
      Object.assign(S, { x: s.x, z: s.z, head: s.head, y: G.floor(s.x, s.z, S.y, s.head), v: 0, s: 0, w: 0, vy: 0, air: false }); G.cam.yaw = s.head; G.cam.snap = true; show(.016);
    },
    taken(on) {
      parked = !on; if (parked) { Object.assign(S, { v: 0, s: 0, w: 0, steer: 0, delta: 0, braking: false, throttle: 0, skid: 0, rpm: 0, shake: 0, bp: 0, br: 0, heave: 0, lean: P.two ? -.14 : 0 }); horn = false; }
      show(0);
    },
    dispose() {
      for (const o of [root, base, road]) o.removeFromParent();
      const last = release(id);
      // other vehicles of this kind still use the shared arrays: hand them back before letting go of the rest
      for (const { m, src } of made) { if (!last) for (const k of Object.keys(src.attributes)) m.geometry.deleteAttribute(k); m.geometry.dispose(); m.dispose(); }
      glassMat?.dispose(); for (const m of [shade, pool]) if (m) { m.geometry.dispose(); m.material.dispose(); } shadeTex.dispose(); poolTex?.dispose();
    },
  };

  function show() {
    const yaw = (90 - S.head) * RAD, lift = (S.shake || 0) + S.heave;
    base.position.set(S.x, S.y, S.z); base.rotation.set(S.gr + S.lean, yaw, S.gp);
    road.position.set(S.x, S.y, S.z); road.rotation.set(S.gr, yaw, S.gp); road.visible = !S.air;
    root.position.set(S.x, S.y + lift, S.z); root.rotation.set(S.gr + S.lean + S.br, yaw, S.gp + S.bp);
    // wheels roll by the metres driven; the front ones steer
    const turning = P.axis && !P.axis.ratio ? -(S.delta + S.steer * .1) : 0;
    P.wheels.forEach((w, i) => {
      M.makeTranslation(w.x, w.r, w.z);
      const front = id !== 'cart' && Math.abs(w.x - P.front) < .1;
      if (front && P.two) M.premultiply(about(A, P.axis.p, P.axis.d, turning));
      else if (front) M.multiply(A.makeRotationY(-S.delta));
      M.multiply(A.makeRotationZ(-(S.rolled / w.r) % 6.2832));
      if (w.z < -.04) M.multiply(A.makeRotationY(Math.PI));
      wheels.setMatrixAt(i, M.scale(V.set(...w.scale)));
    });
    wheels.instanceMatrix.needsUpdate = true;
    if (steer) {
      const a = P.axis.ratio ? -S.steer * P.axis.ratio * .65 : turning;
      steer.setMatrixAt(0, about(turnAt, P.axis.p, P.axis.d, a)); steer.instanceMatrix.needsUpdate = true;
      if (P.grips) { about(turnAt, P.axis.p, P.axis.d, clamp(a, -.6, .6)); P.grips.forEach((g, i) => V.set(...g).applyMatrix4(turnAt).toArray(grips[i])); }
    } else turnAt.copy(ident);
    if (crank) {
      crank.setMatrixAt(0, M.makeTranslation(...P.bb).multiply(A.makeRotationZ(-pedal - 1.5708))); crank.instanceMatrix.needsUpdate = true;
    }
    // lamps and brake lights live in one number of each instance: .25 braking, .5 everything off
    const dark = ctx.U.uDark.value, on = !parked && (lamps ?? dark > .3), flag = !parked && S.braking ? .25 : on ? 0 : .5;
    for (const { m } of made) { const a = m.geometry.attributes.aAnim; if (a.array[1] !== Math.fround(seed + flag)) { for (let i = 0; i < a.count; i++) a.array[i * 3 + 1] = seed + flag; a.needsUpdate = true; } }
    if (pool) { pool.visible = on && dark > .05; pool.material.color.setScalar(dark * (P.two ? 5 : 7)).multiply(tone); }
    if (glassMat) glassMat.userData.alpha.value = G.cam.view === 2 && !parked ? .05 : .34;
    Object.assign(ride, { x: S.x, y: S.y, z: S.z, head: ((S.head % 360) + 360) % 360, pitch: S.pitch, roll: S.roll, v: S.v, rpm: S.rpm, throttle: Math.abs(S.throttle), skid: S.skid, lights: on, horn, braking: S.braking });
  }
  const tone = new THREE.Color(1, .9, .7);
  show(0);
  return ride;
}
