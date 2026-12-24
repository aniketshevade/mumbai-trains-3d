// How the skeleton moves. Model space: front +x, up +y, right +z, so +z rotation swings a hanging limb forward and leans the trunk back.
// Feet are placed, not swung: a planted foot goes back under the body exactly as fast as the body goes forward, so it cannot slide.
import * as THREE from 'three';
import { B, BONES } from './character.model.js';

const V = THREE.Vector3, Q = THREE.Quaternion, TAU = Math.PI * 2, RAD = Math.PI / 180;
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), mix = (a, b, t) => a + (b - a) * t, ss = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const X = new V(1, 0, 0);

/* where each seat puts the person, from the hip point (metres): lean forward in degrees, soles of the feet, hands on the grips */
export const SEATS = {
  car: { lean: -12, feet: [.7, -.4, .13], grips: [.4, .25, .17] },
  scooter: { lean: 4, feet: [.44, -.5, .11], grips: [.46, .22, .27] },
  bike: { lean: 24, feet: [.14, -.48, .2], grips: [.54, .17, .3] },
  cycle: { lean: 28, feet: [.2, -.68, .12], grips: [.5, .16, .22] },
  stand: { lean: 2, feet: [.02, null, .12], grips: [.36, .14, .16] },
  push: { lean: 13, feet: [0, null, .1], grips: [.46, .06, .26] },
};

export function makePoser(d, bones) {
  const bind = d.joint.map((j) => new V(...j)), off = (i, p) => bind[i].clone().sub(bind[p]);
  const q = BONES.map(() => new Q()), from = BONES.map(() => new Q()), hips = new V(), fromHips = new V(), e = new THREE.Euler(), m = new THREE.Matrix4();
  const qa = new Q(), qb = new Q(), qc = new Q(), chestQ = new Q(), chestP = new V(), v0 = new V(), v1 = new V(), v2 = new V(), v3 = new V(), v4 = new V(), v5 = new V();
  const off1 = off(B.spine, B.hips), off2 = off(B.chest, B.spine);
  const limb = (a, b, c, pole) => ({ a, b, l1: off(b, a).length(), l2: off(c, b).length(), r1: off(b, a).normalize(), r2: off(c, b).normalize(), pole });
  const ARMS = [limb(B.armL, B.foreL, B.handL, new V(-1, 0, 0)), limb(B.armR, B.foreR, B.handR, new V(-1, 0, 0))];
  const LEGS = [limb(B.thighL, B.shinL, B.footL, X), limb(B.thighR, B.shinR, B.footR, X)];
  const set = (i, x, y, z) => q[i].setFromEuler(e.set(x, y, z, 'YZX'));
  // the turn that takes (rest direction, rest pole) to (direction, pole)
  const frame = (dir, pole, out) => { const y = v4.copy(dir).negate().normalize(), x = v5.copy(pole).addScaledVector(y, -pole.dot(y)).normalize(); m.makeBasis(x, y, v3.crossVectors(x, y)); return out.setFromRotationMatrix(m); };
  const turn = (r, rp, dir, pole, out) => { frame(r, rp, qc); frame(dir, pole, out); return out.multiply(qc.invert()); };
  // two bones from `root` to `target`, the middle joint towards `pole`; parent is the model-space turn above the limb. Sets the two local turns
  const u = new V(), h = new V(), mid = new V(), tgt = new V(), dir = new V(), upper = new Q(), lower = new Q(), pi = new Q();
  function ik(L, parent, root, target, pole) {
    u.copy(target).sub(root); const want = u.length(), dist = clamp(want, Math.abs(L.l1 - L.l2) + .01, L.l1 + L.l2 - .0004); u.normalize();
    h.copy(pole).addScaledVector(u, -pole.dot(u)).normalize();
    const c = clamp((L.l1 * L.l1 + dist * dist - L.l2 * L.l2) / (2 * L.l1 * dist), -1, 1);
    mid.copy(root).addScaledVector(u, L.l1 * c).addScaledVector(h, L.l1 * Math.sqrt(1 - c * c)); tgt.copy(root).addScaledVector(u, dist);
    turn(L.r1, L.pole, dir.copy(mid).sub(root).normalize(), h, upper); turn(L.r2, L.pole, dir.copy(tgt).sub(mid).normalize(), h, lower);
    q[L.a].copy(pi.copy(parent).invert()).multiply(upper); q[L.b].copy(pi.copy(upper).invert()).multiply(lower);
    return lower;
  }
  // trunk: lean forward, twist, side tilt, shared along hips, spine and chest
  function trunk(lean, yawH = 0, yawC = 0, roll = 0) {
    set(B.hips, roll, yawH, -lean * .35); set(B.spine, -roll * .6, yawC * .5, -lean * .4); set(B.chest, -roll * .4, yawC * .5, -lean * .25);
  }
  function chest() {                                         // the chest in model space, from the turns just set
    chestQ.copy(q[B.hips]); chestP.copy(hips).add(v0.copy(off1).applyQuaternion(chestQ)); chestQ.multiply(q[B.spine]); chestP.add(v0.copy(off2).applyQuaternion(chestQ)); chestQ.multiply(q[B.chest]);
  }
  const arm = new V(), pole = new V(), sh = new V(), ft = new V(), hp = new V(), id = new Q();
  function handTo(i, x, y, z, px, py, pz, twist = 0) {
    const L = ARMS[i], hand = i ? B.handR : B.handL;
    sh.copy(bind[L.a]).sub(bind[B.chest]).applyQuaternion(chestQ).add(chestP);
    ik(L, chestQ, sh, arm.set(x, y, z), pole.set(px, py, pz)); set(hand, 0, twist, 0);
  }
  function footTo(i, x, y, z, pitch, px = 1, pz = 0) {
    const L = LEGS[i], foot = i ? B.footR : B.footL;
    hp.copy(bind[L.a]).sub(bind[B.hips]).applyQuaternion(q[B.hips]).add(hips);
    const low = ik(L, q[B.hips], hp, ft.set(x, y, z), pole.set(px, 0, pz));
    q[foot].copy(low).invert().multiply(qa.setFromEuler(e.set(0, i ? -.07 : .07, pitch)));       // the sole keeps its own angle whatever the leg does
  }
  // an arm swung from the shoulder: forward, out, and the elbow's bend
  function swing(i, fwd, out, elbow, inz = 0) { const s = i ? 1 : -1; set(i ? B.armR : B.armL, -s * out, -s * inz, fwd); set(i ? B.foreR : B.foreL, 0, 0, elbow); set(i ? B.handR : B.handL, 0, 0, elbow * .12); }

  /* the ankle through one stride: x from under the hip, y above standing height, pitch (toe up) */
  const step = { x: 0, y: 0, z: 0 };
  function pivot(px, th) { step.x = px - (px * Math.cos(th) + d.ankle * Math.sin(th)); step.y = -d.ankle - (px * Math.sin(th) - d.ankle * Math.cos(th)); }
  function stride(p, C, D, run) {
    const half = D * C / 2, heel = mix(.34, .04, run), toe = mix(.75, .55, run), shift = run * .06;
    const at = (t) => { const th = t < .2 ? heel * (1 - t / .2) : t > .6 ? -toe * ((t - .6) / .4) ** 2 : 0; pivot(th > 0 ? -.07 : .125, th); step.x += half * (1 - 2 * t) + shift; step.z = th; return step; };
    if (p < D) return at(p / D);
    const s = (p - D) / (1 - D), a = at(1), ax = a.x, ay = a.y, az = a.z, b = at(0), bx = b.x, by = b.y, bz = b.z, w = s * s * (3 - 2 * s);
    step.x = mix(ax, bx, w); step.y = mix(ay, by, w) + Math.sin(Math.PI * s ** mix(1, .62, run)) * mix(.065, .34, run); step.z = mix(az, bz, ss(0, .85, s)) - run * .5 * Math.sin(Math.PI * s);
    return step;
  }

  let mode = null, fade = 0, pedal = 0;
  const hipH = d.hip - d.ankle, feet = [new V(), new V()];

  /* s: { mode, t, v, phase (0..1), lean (accel), dip, up (vy), emote, ride, phone 0..1 } */
  return {
    feet,                                                    // where the soles are (model space), for the shade under them
    get pedal() { return pedal; },
    pose(s, dt, snap = false) {
      const t = s.t, key = s.mode + (s.pose || '');
      if (key !== mode) { bones.forEach((b, i) => from[i].copy(b.quaternion)); fromHips.copy(bones[0].position); fade = mode === null || snap ? 0 : 1; mode = key; }
      for (const o of q) o.identity();
      const breathe = Math.sin(t * 1.7) * .012, sway = Math.sin(t * .43) * .7 + Math.sin(t * .97) * .3;

      if (s.mode === 'ride') {
        const P = SEATS[s.pose] || SEATS.car, lean = (s.seatLean ?? P.lean) * RAD, standing = s.pose === 'stand' || s.pose === 'push', walking = s.pose === 'push' ? clamp(Math.abs(s.v) / .6) : 0;
        hips.copy(bind[B.hips]);
        if (walking) hips.y -= .03 + .015 * Math.cos(TAU * 2 * (s.phase - .05));
        trunk(lean, -.08 * walking * Math.cos(TAU * s.phase), .14 * walking * Math.cos(TAU * s.phase));
        set(B.neck, 0, 0, lean * .4); set(B.head, 0, -.04 * sway, lean * .45 + breathe);
        set(B.chest, 0, .07 * walking * Math.cos(TAU * s.phase), -lean * .25 + breathe);
        chest();
        const rest = s.feet, grips = s.grips;                // from the vehicle, relative to the hip point, left first
        if (s.pose === 'cycle') pedal += dt * s.v * TAU / 4.4;
        for (let i = 0; i < 2; i++) {
          const z = i ? 1 : -1;
          let fx, fy, fz, pitch = 0;
          if (rest) { fx = rest[i][0]; fy = rest[i][1]; fz = rest[i][2]; }
          else if (walking) { const g = stride((s.phase + i * .5) % 1, 1.2, .62, 0); fx = g.x; fy = -hipH - d.ankle + g.y; fz = z * P.feet[2]; pitch = g.z; }
          else { fx = P.feet[0]; fy = P.feet[1] ?? -d.hip; fz = z * P.feet[2]; }
          if (s.pose === 'cycle') { const a = pedal + i * Math.PI; fx += .15 * Math.sin(a); fy += .15 * Math.cos(a); pitch = -.15 + .2 * Math.sin(a); }
          if (s.pose === 'car') pitch = .5;
          footTo(i, hips.x + fx, hips.y + fy + d.ankle, fz, pitch, 1, standing || s.pose === 'car' || s.pose === 'bike' ? z * .12 : z * .03);
          feet[i].set(hips.x + fx, 0, fz);
          const gx = grips ? grips[i][0] : P.grips[0], gy = grips ? grips[i][1] : P.grips[1], gz = grips ? grips[i][2] : z * P.grips[2];
          // the wrist stops short of the grip so the fingers close round it; elbows out and down
          const sx = bind[ARMS[i].a].x, dx = gx - sx, len = Math.hypot(dx, gy) || 1;
          handTo(i, hips.x + gx - dx / len * .055, hips.y + gy + .03, gz, -.5, -.8, z * .8, -z * .9);
        }
      } else if (s.mode === 'air') {
        hips.copy(bind[B.hips]); const rise = clamp(s.up / 4, -1, 1);
        trunk(.14 - .05 * rise);
        set(B.neck, 0, 0, .06); set(B.head, 0, 0, .04);
        set(B.thighL, 0, 0, .85 + .2 * rise); set(B.shinL, 0, 0, -1.35); set(B.footL, 0, 0, -.1);
        set(B.thighR, 0, 0, .2 - .15 * rise); set(B.shinR, 0, 0, -.75); set(B.footR, 0, 0, -.35);
        swing(0, .5 + .5 * rise, .55, .8); swing(1, -.15 + .3 * rise, .65, .65);
        feet[0].set(.1, 0, -d.hz); feet[1].set(-.1, 0, d.hz);
      } else {
        // on foot: standing and walking are one pose, mixed by how fast
        const k = ss(.03, .55, s.v), run = ss(2.4, 4.6, s.v), C = mix(mix(1.15, 1.45, ss(1, 2.2, s.v)), 2.5, run), D = mix(.62, .34, run), ph = s.phase, c1 = Math.cos(TAU * ph);
        const still = 1 - k, lazy = still * clamp(Math.sin(t * .21 + 1.2) * 3, -1, 1), emote = s.mode === 'emote', dance = emote && s.emote === 'dance', beat = t * 2.1;
        const bob = mix(-.022 * Math.cos(2 * TAU * (ph - .05)) - .022, -.05 * Math.cos(2 * TAU * (ph - D / 2)) - .045, run) * k;
        hips.set(bind[B.hips].x - run * .02, d.hip - .006 - .008 * still + bob - .2 * s.dip - (dance ? .045 * (1 - Math.cos(TAU * beat * 2)) : 0), -lazy * .034 + still * sway * .006 + (dance ? .06 * Math.sin(TAU * beat) : 0));
        const lean = (.025 + .2 * run) * k + s.lean + .38 * s.dip, roll = lazy * .075 + still * sway * .012 + (dance ? .1 * Math.sin(TAU * beat) : 0), yaw = -mix(.09, .14, run) * c1 * k;
        trunk(lean, yaw, -yaw * 1.9 + (dance ? .2 * Math.sin(TAU * beat * .5) : 0), roll);
        q[B.chest].multiply(qa.setFromAxisAngle(v0.set(0, 0, 1), breathe * still));
        set(B.neck, 0, yaw * .5, lean * .3); set(B.head, -roll * .5 + .02 * lazy, yaw * .4 + still * .12 * Math.sin(t * .31) * (1 - s.phone), lean * .35 - still * .02 - .42 * s.phone + (dance ? .07 * Math.sin(TAU * beat * 2) : 0));
        for (let i = 0; i < 2; i++) {
          // feet must be reachable: the hips come down before a planted foot leaves the floor
          const z = i ? 1 : -1, g = stride((ph + i * .5) % 1, C, D, run), ix = i ? -.015 : .03;
          const free = Math.max(0, lazy * z), x = mix(ix * .5 + .075 * free, g.x, k), y = d.ankle + .016 * free + g.y * k + (dance ? Math.max(0, Math.sin(TAU * beat + i * Math.PI)) * .045 : 0), fz = z * mix(d.hz + .006 + .034 * free, d.hz * .82, k);
          feet[i].set(x, y - d.ankle, fz);
          if (g.y < .03 || !k) hips.y = Math.min(hips.y, y + Math.sqrt(Math.max(.1, (d.thigh + d.shin - .001) ** 2 - (x - hips.x) ** 2)));
        }
        for (let i = 0; i < 2; i++) footTo(i, feet[i].x, feet[i].y + d.ankle, feet[i].z, stride((ph + i * .5) % 1, C, D, run).z * k, 1, (i ? 1 : -1) * (.06 + .12 * Math.max(0, lazy * (i ? 1 : -1))) * still);
        chest();
        for (let i = 0; i < 2; i++) {
          const sw = (i ? 1 : -1) * c1 * k, hang = mix(-.045, .03, k) + breathe * .3 * still;
          swing(i, .05 + .03 * still * (i ? -1 : 1) + sw * mix(.36, .85, run) - .2 * run, hang + .05 * run, mix(.3 + (i ? -.05 : .06), .22, k) + (.2 * Math.max(0, sw) * (1 - run)) + 1.35 * run + .25 * s.dip, .2 * run * Math.max(0, sw));
        }
        if (emote && s.emote === 'wave') {
          set(B.armR, -1.3, -.2, .35); set(B.foreR, -1.45 + .38 * Math.sin(t * 9), 0, .25); set(B.handR, .2 * Math.sin(t * 9 - .6), -1.4, 0);
          set(B.head, -.08, -.1, .02); swing(0, .05, .1, .2);
        } else if (dance) {
          for (let i = 0; i < 2; i++) { const z = i ? 1 : -1, a = Math.sin(TAU * beat + i * Math.PI); handTo(i, .2 + .08 * a, d.chestY + .14 + .26 * a, z * (.34 + .05 * a), -.3, -.8, z, -z * 1.2); }
        } else if (s.phone > .001) {                         // a look at the phone: right hand up in front of the chest
          qb.copy(q[B.armR]); qa.copy(q[B.foreR]);
          handTo(1, .24, d.chestY - .06, .07, -.35, -.8, .5, -1.45 * s.phone);
          q[B.armR].slerp(qb, 1 - s.phone); q[B.foreR].slerp(qa, 1 - s.phone);
        }
      }

      /* ease out of the last pose */
      fade = Math.max(0, fade - dt / .24); const w = fade * fade * (3 - 2 * fade);
      bones.forEach((b, i) => { if (i > B.phone) return; b.quaternion.copy(q[i]); if (w > 0) b.quaternion.slerp(from[i], w); });
      bones[0].position.copy(hips).lerp(fromHips, w);
    },
    chestQ,
  };
}
