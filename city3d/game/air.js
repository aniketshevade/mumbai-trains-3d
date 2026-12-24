/* The two rides that leave the ground: a helicopter that hovers and lands anywhere flat (roofs too) and a small twin
   propeller plane from the airport. Easy at once, weighty, never a crash. Models: air.heli.js, air.plane.js. */
import { heliModel, washModel, SEATPOS as HSEAT, EYE as HEYE } from './air.heli.js';
import { planeModel, SEATPOS as PSEAT, EYE as PEYE } from './air.plane.js';
import { world, findPad, loadTracks, PASSES, threshold, RAD, clamp, ease } from './air.fly.js';

export async function place(G, id) {
  const me = G.me, W = world(G);
  if (id === 'plane') { const s = threshold(G, me.x, me.z); await W.load(s.x, s.z, 300); return s; }
  const rails = await loadTracks(G);
  for (const pass of PASSES) {
    await W.load(me.x, me.z, pass[1]); const s = findPad(G, me.x, me.z, me.head, rails, [pass]); if (s) return s;
  }
  // nowhere open: the middle of the nearest road
  return G.spot(me.x, me.z, me.head, 2);
}

export async function make(G, id, spot) {
  const W = world(G); await W.load(spot.x, spot.z, 250);
  const y = spot.y ?? W.floor(spot.x, spot.z, W.ground(spot.x, spot.z) + .5, spot.head);
  return id === 'plane' ? plane(G, W, { ...spot, y }) : heli(G, W, { ...spot, y });
}

/* what every aircraft shares: the object the game holds, placing the model, getting out */
function frame(G, W, spot, model, o) {
  const { ctx, THREE: T } = G, ride = {
    x: spot.x, y: spot.y, z: spot.z, head: spot.head, pitch: 0, roll: 0, v: 0, rpm: 0, throttle: 0, skid: 0, lights: false, horn: false, alt: 0,
    root: model.root, grounded: true, keep: true, tris: model.tris, ...o,
  };
  ctx.scene.add(model.root);
  const at = new T.Vector3(), last = new T.Vector3(1e9, 0, 0);
  let lamps = null;
  ride.lamps = (input) => { if (input?.hit('lights')) lamps = !ride.lights; return (ride.lights = lamps ?? ctx.time.dark > .3); };
  // the model tips about its middle (cg metres up), not about its wheels
  ride.pose = (cg, bob = 0) => {
    const r = model.root; r.rotation.set(ride.roll * RAD, (90 - ride.head) * RAD, ride.pitch * RAD);
    at.set(0, cg, 0).applyQuaternion(r.quaternion); r.position.set(ride.x - at.x, ride.y + cg - at.y + bob, ride.z - at.z); r.updateMatrixWorld();
    if (r.position.distanceToSquared(last) > .09 && ride.alt < 150) { last.copy(r.position); ctx.shadowsChanged(); }
  };
  ride.eyeAt = () => model.root.localToWorld(at.set(...o.eye)).toArray();
  ride.canExit = () => ride.grounded && Math.abs(ride.v) < 1.5;
  ride.whyNot = () => (ride.grounded ? 'Slow down first' : 'Land first (C comes down)');
  ride.exitSpot = () => {
    if (!ride.grounded) return null;
    const s = Math.sin(ride.head * RAD), c = Math.cos(ride.head * RAD);
    for (const [a, b] of o.doors) {
      const x = ride.x + s * a + c * b, z = ride.z - c * a + s * b, y = W.floor(x, z, ride.y, ride.head);
      if (Math.abs(y - ride.y) < .8 && G.world.wall(x, z, .4, y + .5).d >= .35 && !G.world.sea(x, z)) return { x, z, y, head: ride.head };
    }
    return null;
  };
  ride.dispose = () => {
    for (const m of [...model.meshes, ...(o.extra || [])]) { m.removeFromParent(); m.geometry.dispose(); m.material.depth?.dispose(); m.material.dispose(); }
    model.root.removeFromParent(); ctx.shadowsChanged();
  };
  return ride;
}

/* ================= helicopter ================= */
const FEET = [[0, 0], [1.7, 1.05], [1.7, -1.05], [-1.2, 1.05], [-1.2, -1.05]], BODY = 4.5;
function heli(G, W, spot) {
  const { ctx, THREE: T, MTL } = G, model = heliModel(T, ctx), wash = washModel(T, ctx); ctx.scene.add(wash.ring, wash.pool);
  const q = frame(G, W, spot, model, {
    kind: 'air', size: { L: 7, W: 2.3, H: 3.3 }, seat: { ...HSEAT }, eye: HEYE, extra: [wash.ring, wash.pool],
    cam: { dist: 13, height: 2.3, tilt: -12, near: .12 }, doors: [[.5, 2.1], [.5, -2.1], [-2, 2.3], [-2, -2.3], [3.8, 0]],
  });
  let spin = 0, u = 0, w = 0, vy = 0, rate = 0, vp = 0, vr = 0, lim = 1e9, look = 0, fetch = 0, angle = 0, t = 0, ridden = false, told = false;
  let floor = W.under(q, FEET), rails = null; loadTracks(G).then((t) => { rails = t; });

  function show(dt) {
    const still = !!MTL.reduceMotion, dark = ctx.time.dark, k = clamp((spin - .45) / .4, 0, 1), on = q.lights;
    t += dt; angle += spin * spin * 30 * dt;
    model.main.rotation.y = angle; model.back.rotation.z = angle * 3.1; model.uDroop.value = Math.max(0, 1 - spin * 1.6);
    model.main.visible = model.back.visible = k < .9; model.disc.visible = k > .01; model.uSpin.value.set(k, still ? 0 : (t * 2.3) % 1, 3);
    model.uL.value.set(on ? 1 : 0, spin > .05 && dark > .15 ? (still ? .35 : t % 1.15 < .09 ? 1 : 0) : 0, on && ridden ? 1 : 0, on ? 1 : 0);
    q.alt = Math.max(0, q.y - floor.surface); q.rpm = spin;
    // the hover is never dead still
    q.pose(1.6, q.grounded || still ? 0 : (Math.sin(t * 1.7) * .05 + Math.sin(t * .9) * .04) * spin);
    const blow = spin > .55 && q.alt < 13 ? (spin - .55) / .45 * (1 - q.alt / 13) ** .7 : 0;
    wash.ring.visible = blow > .01; wash.ring.position.set(q.x, floor.surface + .06, q.z); wash.uWash.value.set(blow * (floor.wet ? .8 : .75) * (1 - .6 * dark), floor.wet ? 1 : 0, still ? 0 : t % 600);
    wash.pool.visible = on && ridden && dark > .3 && q.alt < 60;
    if (wash.pool.visible) {
      const d = 3 + q.alt * .8, x = q.x + Math.sin(q.head * RAD) * d, z = q.z - Math.cos(q.head * RAD) * d;
      wash.pool.position.set(x, W.floor(x, z, q.y) + .06, z); wash.pool.scale.setScalar(3.5 + q.alt * .3); wash.uPool.value = .55 * (1 - q.alt / 60);
    }
  }

  q.taken = (b) => { ridden = b; };
  q.update = (dt, input) => {
    dt = Math.min(dt, .05); ridden = true; q.lamps(input); spin = Math.min(1, spin + dt / 3);
    const ready = spin > .92, f = input.f, r = input.r, up = input.up, down = input.down;
    floor = W.under(q, FEET);
    let agl = q.y - floor.h, au = 0, aw = 0, bank = 0;
    if (q.grounded && !(up && ready)) {
      u = w = vy = rate = 0; q.y = floor.h;
      if ((f || r || input.side) && ready && !told) { told = true; G.toast('Space lifts off'); }
    } else {
      q.grounded = false;
      // forward and sideways: the nose tips, the speed follows
      const top = input.run ? 64 : 40, tu = f > 0 ? f * top : f * 12;
      au = clamp((tu - u) * (f ? .55 : .7), -10, 9); aw = clamp((input.side * 12 - w) * 1.2, -6, 6); u += au * dt; w += aw * dt;
      // up and down, with a cushion near whatever is below
      let climb = (up ? 9 : 0) - (down ? 7 : 0);
      if (down) climb = Math.max(climb, -Math.max(.7, agl * .55));
      else if (agl < 2.5 && (f || input.side)) climb = Math.max(climb, (2.5 - agl) * 1.5);
      if (Math.abs(u) > 6 && W.ground(q.x + Math.sin(q.head * RAD) * u * 1.5, q.z - Math.cos(q.head * RAD) * u * 1.5) + 4 > q.y) climb = Math.max(climb, 6);
      if (down && agl < 5) { const k = 1 - ease(dt, 1.4); u *= k; w *= k; }
      vy += clamp((climb - vy) * 2.2, -8, 8) * dt;
      // turning: on the spot when slow, a banked turn when fast (the speed turns with the nose)
      const fast = clamp((Math.abs(u) - 8) / 32, 0, 1);
      rate += (r * (75 - 46 * fast) - rate) * ease(dt, 3.5); q.head = (q.head + rate * dt + 360) % 360;
      bank = clamp(Math.atan(u * rate * RAD / 9.8) / RAD, -30, 30);
      // buildings: look along the way and slow down in time
      const s = Math.sin(q.head * RAD), c = Math.cos(q.head * RAD), vx = s * u + c * w, vz = -c * u + s * w, v = Math.hypot(vx, vz);
      if ((look -= dt) <= 0) {
        look = .08; lim = 1e9;
        if (v > 3) for (let d = 5, reach = v * v / 14 + 20; d < reach; d += 8) if (W.wall(q.x + vx / v * d, q.z + vz / v * d, BODY, q.y + .5).d < BODY) { lim = Math.max(3, Math.sqrt(14 * Math.max(0, d - BODY - 6))); break; }
      }
      if (v > lim) { const k = Math.max(lim, v - 16 * dt) / v; u *= k; w *= k; au = -6; }
      if (!W.move(q, vx * dt, vz * dt, BODY)) { u *= .3; w *= .3; lim = 3; }
      // drifting down beside a wall: ease away from it
      const near = W.wall(q.x, q.z, BODY, q.y + .5); if (near.d < BODY && near.d > 0) W.move(q, near.nx * Math.min(3 * dt, BODY - near.d), near.nz * Math.min(3 * dt, BODY - near.d), BODY);
      // the map arrived late and there is a building round us: go up and out of the top of it
      const over = near.d < 0 ? W.roof(q.x, q.z) : null; if (over !== null && over > q.y + .7) vy = Math.max(vy, 30);
      q.y += vy * dt; if (q.y > W.ground(q.x, q.z) + 900) { q.y = W.ground(q.x, q.z) + 900; vy = Math.min(0, vy); }
      floor = W.under(q, FEET);
      if (q.y <= floor.h) {
        const sink = -vy; q.y = floor.h; vy = Math.max(0, vy);
        if (!floor.wet && !up && Math.hypot(u, w) < 3) { q.grounded = true; u = w = 0; if (sink > 2) G.emit('bump', Math.min(.35, sink / 12)); }
      }
      agl = q.y - floor.h;
      if ((fetch -= dt) <= 0) { fetch = .5; W.ahead(q.x + vx * 4, q.z + vz * 4); }
    }
    // the body follows the accelerations, a little late and a little over
    const room = q.grounded ? 0 : clamp(agl / 4, .15, 1), pt = clamp(-(au * 1.3 + u * .13), -17, 17) * room, rt = clamp(bank + (q.grounded ? 0 : r * 5) + aw * 1.6 + w * .35, -34, 34) * room;
    if (q.grounded) { const k = 1 - ease(dt, 8); q.pitch *= k; q.roll *= k; vp = vr = 0; }
    else { vp += ((pt - q.pitch) * 12 - vp * 4.6) * dt; vr += ((rt - q.roll) * 12 - vr * 4.6) * dt; q.pitch += vp * dt; q.roll += vr * dt; }
    q.v = Math.max(u, -.9);                       // (below -1 the camera would swing round to look backwards)
    q.throttle = clamp(.35 + Math.abs(vy) / 14 + Math.abs(u) / 110, 0, 1) * spin;
    show(dt);
  };
  q.idle = (dt) => {
    if (!spin) return;
    ridden = false; spin = Math.max(0, spin - Math.min(dt, .05) / 7); q.throttle = 0; q.lights = ctx.time.dark > .3; show(Math.min(dt, .05));
  };
  q.recover = () => {
    const s = findPad(G, q.x, q.z, q.head, rails) || G.spot(q.x, q.z, q.head, 2); if (!s) return;
    Object.assign(q, { x: s.x, z: s.z, y: s.y ?? W.ground(s.x, s.z) + .15, pitch: 0, roll: 0, v: 0, grounded: true }); u = w = vy = vp = vr = 0; floor = W.under(q, FEET); show(0);
  };
  show(0);
  return q;
}

/* ================= plane ================= */
const WHEELS = [[0, 0], [3.3, 0], [-.4, 1.4], [-.4, -1.4]], HULL = 5;
function plane(G, W, spot) {
  const { ctx, THREE: T, MTL } = G, model = planeModel(T, ctx);
  const q = frame(G, W, spot, model, {
    kind: 'air', size: { L: 11, W: 15, H: 4.5 }, seat: { ...PSEAT }, eye: PEYE,
    cam: { dist: 20, height: 3, tilt: -9, near: .12 }, doors: [[-1.6, 2], [-1.6, -2], [3, 2.4], [3, -2.4], [-7.5, 0]],
  });
  let spin = 0, v = 0, thr = 0, gamma = 0, vr = 0, rot = 0, guard = null, look = 0, fetch = 0, angle = 0, t = 0, gear = 1, ridden = false, told = false;
  // the airfield's paving lies just over the ground
  const under = () => { const s = W.under(q, WHEELS), g = W.ground(q.x, q.z); if (!s.wet && s.h - g < .3) s.h = s.surface = g + .05; return s; };
  let floor = under();

  function show(dt) {
    const still = !!MTL.reduceMotion, dark = ctx.time.dark, on = q.lights, k = clamp((spin - .3) / .4, 0, 1);
    t += dt; angle += spin * spin * 34 * dt;
    model.props[0].rotation.x = angle; model.props[1].rotation.x = angle + .6; for (const p of model.props) p.visible = k < .9;
    model.disc.visible = k > .01; model.uSpin.value.set(k, still ? 0 : (t * 2.7) % 1, 4);
    q.alt = Math.max(0, q.y - floor.surface); q.rpm = spin * (.35 + .65 * thr);
    gear = clamp(gear + (q.grounded || q.alt < 40 ? dt : -dt) / 2.5, 0, 1);
    model.legs.visible = gear > .02; model.legs.position.y = (1 - gear) * .75; model.legs.scale.y = .25 + .75 * gear;
    model.uL.value.set(on ? 1 : 0, spin > .05 && dark > .15 ? (still ? .35 : t % 1.3 < .09 ? 1 : 0) : 0, on && ridden && gear > .5 ? 1 : 0, on ? 1 : 0);
    q.pose(1.7);
  }

  q.taken = (b) => { ridden = b; };
  q.update = (dt, input) => {
    dt = Math.min(dt, .05); ridden = true; q.lamps(input); spin = Math.min(1, spin + dt / 2.5);
    const f = input.f, r = input.r, up = input.up, down = input.down;
    thr = clamp(thr + f * dt * .6, 0, 1); if (f > 0 && thr < .25) thr = .25;
    floor = under();
    if (!told) { told = true; G.toast('Hold W for power, then Space to lift off'); }
    let rt = 0, turn = 0;
    if (q.grounded) {
      const brake = f < 0 ? 7 : thr < .05 ? 2.5 : 0;
      v = clamp(v + (thr * 6.5 * spin - .00045 * v * v - (v > .01 ? brake + .15 : 0)) * dt, 0, Math.max(62, v - 9 * dt));   // a fast touchdown runs off its speed
      turn = r * 32 * Math.min(1, v / 5) / (1 + v / 35);
      rot += ((up && v > 24 ? 8 : 0) - rot) * ease(dt, 2); q.pitch = rot; q.roll *= 1 - ease(dt, 6); vr = 0; gamma = 0;
      q.y = floor.h;
      if (v > (up ? 33 : 50)) { q.grounded = false; gamma = up ? 6 : 2; }
    } else {
      const agl = q.y - floor.h, stall = clamp((37 - v) / 8, 0, 1);
      v = clamp(v + (clamp((32 + thr * 85 - v) * .2, -3, 5) - 3.4 * Math.sin(gamma * RAD)) * dt, 26, 117);
      let want = up ? 14 : down ? -12 : thr < .25 ? -4.5 : 0;
      want = want * (1 - stall) - 9 * stall;                             // slow: it mushes and puts its nose down
      if (want < 0 && agl < 40) want = Math.max(want, -Math.asin(Math.min(1, Math.max(1.1, agl * .2) / v)) / RAD);   // flare
      rt = r * 40 * clamp(.25 + agl / 20, 0, 1);
      // buildings and hills ahead: level the wings and climb in good time
      if ((look -= dt) <= 0) {
        look = .1; guard = null;
        const s = Math.sin(q.head * RAD), c = Math.cos(q.head * RAD), here = W.ground(q.x, q.z);
        for (let d = 25; d < v * 7; d += 24) {
          const x = q.x + s * d, z = q.z - c * d, g = W.ground(x, z), then = q.y + d * Math.tan(gamma * RAD);
          const need = G.world.wall(x, z, 13, Math.max(then - 10, g + 3)).d < 13 ? 1 : g > here + 10 && then < g + 25 ? 1 : 0;
          if (need) { guard = clamp(Math.atan2(35, d) / RAD, 6, 24); break; }
        }
      }
      if (guard !== null) { want = Math.max(want, guard); rt *= .25; }
      gamma += (want - gamma) * ease(dt, guard !== null ? 2.6 : 1.5);
      vr += ((rt - q.roll) * 8 - vr * 4.4) * dt; q.roll += vr * dt;
      turn = 9.8 * Math.tan(q.roll * RAD) / Math.max(v, 35) / RAD * 1.7;
      q.pitch += (gamma + 3 - 7 * stall - q.pitch) * ease(dt, 3);
    }
    q.head = (q.head + turn * dt + 360) % 360;
    const s = Math.sin(q.head * RAD), c = Math.cos(q.head * RAD), flat = v * Math.cos(gamma * RAD) * dt, bx = q.x, bz = q.z;
    if (!W.move(q, s * flat, -c * flat, HULL)) {
      if (q.grounded) { if (v > 4) G.emit('bump', Math.min(1, v / 30)); v = 0; thr = 0; }
      else { v = Math.max(28, v - 40 * dt); gamma = Math.max(gamma, 20); q.y += 25 * dt; }     // it stands on its tail and goes up
    } else if (q.grounded && G.world.sea(q.x, q.z)) { q.x = bx; q.z = bz; v = 0; thr = 0; }
    if (!q.grounded) {
      const vs = v * Math.sin(gamma * RAD); q.y = Math.min(q.y + vs * dt, W.ground(q.x, q.z) + 1500); floor = under();
      if (q.y <= floor.h) {
        q.y = floor.h;
        if (floor.wet) { gamma = 6; }
        else if (vs <= 0) { q.grounded = true; rot = Math.max(0, q.pitch); gamma = 0; if (vs < -3) G.emit('bump', Math.min(.4, -vs / 20)); }
      }
    }
    if ((fetch -= dt) <= 0) { fetch = .5; W.ahead(q.x + s * v * 4, q.z - c * v * 4); W.ahead(q.x + s * v * 8, q.z - c * v * 8); }
    q.v = v; q.throttle = thr * spin;
    show(dt);
  };
  q.idle = (dt) => {
    if (!spin) return;
    ridden = false; spin = Math.max(0, spin - Math.min(dt, .05) / 4); thr = 0; q.throttle = 0; q.lights = ctx.time.dark > .3; show(Math.min(dt, .05));
  };
  q.recover = () => {
    const s = threshold(G, q.x, q.z); Object.assign(q, { x: s.x, z: s.z, y: s.y, head: s.head, pitch: 0, roll: 0, v: 0, grounded: true }); v = thr = gamma = rot = vr = 0; floor = under(); show(0);
    G.cam.yaw = s.head; G.cam.snap = true; W.ahead(s.x, s.z);
  };
  show(0);
  return q;
}
