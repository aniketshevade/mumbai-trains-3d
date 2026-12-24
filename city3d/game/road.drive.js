/* How a road vehicle moves: a bicycle model with a grip limit, fixed substeps, circles along the length against walls.
   Pure arithmetic (no three), so it can be tried in node. World: { floor(x, z, y, head), hit(x, z, r, y), wet(x, z, y), people(x, z, r) }.
   Metres, seconds; head in degrees clockwise from north; yaw rate and lateral speed positive to the right. */
const RAD = Math.PI / 180, clamp = (v, a, b) => Math.max(a, Math.min(b, v)), toward = (v, to, d) => (v < to ? Math.min(to, v + d) : Math.max(to, v - d));

// top and reverse km/h, pull m/s2, brake and coasting m/s2, grip in g, steering lock degrees, how fast it answers (1/s), gears
const row = (top, acc, brake, coast, grip, lock, resp, rev, gears) => ({ top: top / 3.6, acc, brake, coast, grip, lock: lock * RAD, resp, rev: rev / 3.6, gears });
export const HANDLING = {
  bicycle: row(25, 1.7, 4.5, .25, .6, 40, 12, 5, 1),
  scooter: row(75, 3.0, 7, .5, .8, 36, 14, 8, 1),
  moto: row(110, 4.6, 8, .5, .9, 34, 13, 8, 5),
  auto: row(55, 2.2, 5.5, .6, .62, 40, 9, 12, 4),
  taxi: row(120, 2.9, 8, .45, .82, 34, 8, 20, 4),
  cab: row(145, 3.8, 9, .4, .92, 34, 9, 22, 5),
  hatch: row(135, 3.6, 8.5, .45, .9, 35, 10, 22, 5),
  sedan: row(150, 3.9, 9, .4, .92, 33, 8.5, 22, 5),
  suv: row(140, 3.4, 8, .5, .8, 34, 7, 20, 5),
  tempo: row(80, 2.1, 6, .6, .65, 36, 6, 14, 4),
  truck: row(70, 1.4, 5, .55, .6, 40, 3.8, 12, 6),
  tanker: row(70, 1.25, 4.6, .55, .55, 40, 3.4, 12, 6),
  best: row(65, 1.6, 5, .55, .6, 44, 4, 12, 4),
  bestdd: row(65, 1.4, 4.6, .55, .52, 44, 3.4, 12, 4),
  cart: row(6, 1.3, 3, .9, .5, 38, 8, 3.5, 1),
};

/* dim: { x0, x1 (the ends of the model), W, xf, xr (axles), two: leans } */
export function makeDrive(id, dim, at, world) {
  const H = HANDLING[id], wb = dim.xf - dim.xr, hw = dim.two ? .34 : dim.W / 2, n = Math.max(2, Math.ceil((dim.x1 - dim.x0 - 2 * hw) / (hw * 1.4)) + 1);
  const ALONG = Array.from({ length: n }, (_, i) => dim.x0 + hw + (dim.x1 - dim.x0 - 2 * hw) * i / (n - 1));
  const S = { x: at.x, z: at.z, y: at.y ?? world.floor(at.x, at.z, 0, at.head), head: at.head, v: 0, s: 0, w: 0, steer: 0, delta: 0, rolled: 0, vy: 0, air: false,
    pitch: 0, roll: 0, gp: 0, gr: 0, lean: 0, bp: 0, bpv: 0, br: 0, brv: 0, heave: 0, hv: 0, skid: 0, braking: false, bump: 0, landed: 0, throttle: 0, rpm: .15, along: ALONG, r: hw };
  let prevG = null, rise = 0, wait = 0;

  // how deep the circles are in things at a pose; fills the way out
  const out = { x: 0, z: 0, a: 0, d: 0 };
  function probe(x, z, head, y) {
    const sn = Math.sin(head * RAD), cs = Math.cos(head * RAD); out.d = out.x = out.z = out.a = 0;
    for (const a of ALONG) {
      const w = world.hit(x + sn * a, z - cs * a, hw, y), deep = hw - w.d;
      if (deep > 0) { if (deep > out.d) { out.d = deep; out.x = w.nx; out.z = w.nz; out.a = a; } }
    }
    return out.d;
  }

  function shift(dx, dz, dh) {                                     // the collision step
    const sn = Math.sin(S.head * RAD), cs = Math.cos(S.head * RAD), before = probe(S.x, S.z, S.head, S.y);
    let x = S.x + dx, z = S.z + dz, head = S.head + dh, nx = 0, nz = 0, a = 0, touched = false;
    for (let k = 0; k < 4; k++) {
      const d = probe(x, z, head, S.y); if (d <= .002) break;
      if (!touched) { nx = out.x; nz = out.z; a = out.a; touched = true; }
      const push = Math.min(d, .3); x += out.x * push; z += out.z * push;
    }
    // never deeper than before: else slide without turning, else stay (backing out stays possible, it is less deep)
    if (touched && probe(x, z, head, S.y) > Math.max(.06, before + .005)) {
      const into = dx * nx + dz * nz; x = S.x + dx - nx * Math.min(0, into); z = S.z + dz - nz * Math.min(0, into); head = S.head;
      if (probe(x, z, head, S.y) > Math.max(.06, before + .005)) { x = S.x; z = S.z; }
    }
    const lead = S.v >= 0 ? dim.x1 : dim.x0;                       // water stops it at the edge
    if (world.wet(x + Math.sin(head * RAD) * lead, z - Math.cos(head * RAD) * lead, S.y) && !world.wet(S.x + sn * lead, S.z - cs * lead, S.y)) { S.bump = Math.max(S.bump, Math.min(.5, Math.abs(S.v) / 12)); S.v = S.s = S.w = 0; return; }
    S.x = x; S.z = z; S.head = head;
    if (!touched) return;
    // lose the speed that goes into the wall, keep what runs along it
    let vx = sn * S.v + cs * S.s, vz = -cs * S.v + sn * S.s; const vn = vx * nx + vz * nz; if (vn >= 0) return;
    const speed = Math.hypot(vx, vz), keep = 1 - .35 * clamp(-vn / (speed || 1), 0, 1);
    vx = (vx - nx * vn) * keep; vz = (vz - nz * vn) * keep;
    const sn2 = Math.sin(S.head * RAD), cs2 = Math.cos(S.head * RAD);
    S.v = vx * sn2 + vz * -cs2; S.s = clamp(vx * cs2 + vz * sn2, -1, 1);
    // the wall turns the end that touched it, gently: along it, never a spin
    const side = nx * cs2 + nz * sn2, turn = clamp(side * Math.sign(a || 1) * -vn * .12, -.9, .9);
    S.w = clamp(S.w * .5 + turn, -1.2, 1.2);
    if (-vn > 1.2) S.bump = Math.max(S.bump, clamp(-vn / 12, .1, 1));
  }

  // somebody straight ahead: the most one may go so as to stop short of them
  function limit() {
    if (!world.people || Math.abs(S.v) < .05 && !S.throttle) return Infinity;
    const way = S.v < -.05 || S.v < .05 && S.throttle < 0 ? -1 : 1, end = way > 0 ? dim.x1 : -dim.x0, reach = end + S.v * S.v / (2 * H.brake) + Math.abs(S.v) * .5 + 2;
    const list = world.people(S.x, S.z, reach); if (!list) return Infinity;
    const sn = Math.sin(S.head * RAD), cs = Math.cos(S.head * RAD); let cap = Infinity;
    for (const p of list) {
      if (p.y !== undefined && Math.abs(p.y - S.y) > 2) continue;
      const dx = p.x - S.x, dz = p.z - S.z, ahead = (dx * sn - dz * cs) * way, side = Math.abs(dx * cs + dz * sn);
      if (side > hw + .45 || ahead < 0 || ahead > reach) continue;
      cap = Math.min(cap, Math.sqrt(2 * H.brake * .8 * Math.max(0, ahead - end - .7)));
    }
    return cap;
  }

  S.update = (dt, input) => {
    dt = Math.min(dt, .1); S.bump = S.landed = 0;
    const f = input?.f || 0, hand = !!(input?.up || input?.brake), steerTo = input?.r || 0, v0 = S.v;
    S.throttle = f; const cap = limit();
    const n = Math.max(1, Math.ceil(dt * 120 - 1e-6)), h = dt / n; let dx = 0, dz = 0, dh = 0, braking = false;
    for (let i = 0; i < n; i++) {
      S.steer = toward(S.steer, steerTo, h * (steerTo && Math.sign(steerTo - S.steer) === Math.sign(steerTo) ? 4.5 : 8));
      const speed = Math.abs(S.v);
      if (f > 0 && S.v < -.3 || f < 0 && S.v > .3) { S.v = toward(S.v, 0, H.brake * Math.abs(f) * h); braking = true; }
      else if (f > 0) S.v += H.acc * f * (input.run ? 1.2 : 1) * Math.max(0, 1 - (speed / H.top) ** 2.5) * h;
      else if (f < 0) S.v = Math.max(-H.rev, S.v + H.acc * .75 * f * Math.max(.15, 1 - (speed / H.rev) ** 2) * h);
      else S.v = toward(S.v, 0, (H.coast + .0007 * speed * speed) * h);
      if (hand) { S.v = toward(S.v, 0, H.brake * .7 * h); braking = true; }
      if (!S.air && (f || speed > .4) && !hand) S.v -= 9.81 * Math.sin(S.gp) * .35 * h;
      if (Math.abs(S.v) > cap) { S.v = Math.sign(S.v) * Math.max(cap, Math.min(Math.abs(S.v), speed) - H.brake * 1.6 * h); braking = true; }

      // steering: full keys never ask for more than the tyres have, so it is stable; the handbrake lets go of the back
      const lock = Math.min(H.lock, Math.atan(wb * H.grip * 9.81 * .92 / Math.max(S.v * S.v, .01)) * (hand ? 1.7 : 1));
      S.delta = S.steer * Math.min(H.lock, lock);
      const want = S.air ? S.w : S.v * Math.tan(S.delta) / wb * (hand && speed > 4 && !dim.two ? 1.25 : 1);
      S.w += (want - S.w) * Math.min(1, h * H.resp);
      S.s -= S.v * S.w * h;
      const hold = H.grip * 9.81 * (S.air ? 0 : hand && speed > 3 ? .35 : 1.1) * h;
      S.s -= clamp(S.s, -hold, hold); S.s = clamp(S.s * Math.exp(-h * .8), -Math.abs(S.v) * .55, Math.abs(S.v) * .55);
      S.v = clamp(S.v, -H.rev, H.top * 1.02);                        // downhill too
      const hd = (S.head + dh) * RAD, lat = S.s - S.w * dim.xr;     // turns about the back axle, so long ones swing
      dx += (Math.sin(hd) * S.v + Math.cos(hd) * lat) * h; dz += (-Math.cos(hd) * S.v + Math.sin(hd) * lat) * h; dh += S.w * h / RAD;
      S.rolled += S.v * h;
      if (Math.hypot(dx, dz) > .25 || i === n - 1) { if (dx || dz || dh) shift(dx, dz, dh); dx = dz = dh = 0; }
    }
    S.braking = braking && Math.abs(v0) > .2 || hand;
    S.skid = clamp((Math.abs(S.s) - .5) / 3 + (hand && Math.abs(S.v) > 5 ? .4 : 0), 0, 1);
    ground(dt, (S.v - v0) / (dt || 1));
    const g = H.gears, u = clamp(Math.abs(S.v) / H.top, 0, .999), gear = Math.floor(u * g), in_ = u * g - gear;
    S.rpm += ((u < .02 ? .15 + Math.abs(f) * .2 : g === 1 ? .2 + .8 * u : (gear ? .42 : .2) + in_ * (gear ? .55 : .75)) - S.rpm) * Math.min(1, dt * 10);
  };

  /* height and tilt from what is under the axles and the two sides; springs for the body */
  function ground(dt, accel) {
    const sn = Math.sin(S.head * RAD), cs = Math.cos(S.head * RAD), side = Math.max(.4, hw * .85);
    const at = (a, b) => world.floor(S.x + sn * a + cs * b, S.z - cs * a + sn * b, S.y, S.head);
    let f = at(dim.xf, 0), r = at(dim.xr, 0), R = at(0, side), L = at(0, -side);
    const mid = (f + r) / 2; if (Math.abs(f - r) > wb * .4) f = r = mid; if (Math.abs(R - L) > .5) R = L = mid;   // a wall top is not a slope
    const G = (mid * 2 + R + L) / 4, rate = prevG === null ? 0 : clamp((G - prevG) / (dt || 1), -8, 8); prevG = G;
    if (!S.air && (S.y - G > .45 || rise > 1.2 && rate < rise - 3.5)) { S.air = true; S.vy = Math.max(0, rise); }
    if (S.air) {
      S.vy -= 9.81 * dt; S.y += S.vy * dt;
      if (S.y <= G) { S.air = false; S.y = G; S.landed = Math.min(8, -S.vy); S.hv = -Math.min(1.2, -S.vy * .25); S.vy = 0; rise = 0; }
    } else { S.y += (G - S.y) * (1 - Math.exp(-dt * 18)); rise += (rate - rise) * (1 - Math.exp(-dt * 12)); }
    const k = 1 - Math.exp(-dt * 10);
    S.gp += ((S.air ? S.gp * .9 : Math.atan2(f - r, wb)) - S.gp) * k; S.gr += ((S.air || dim.two ? 0 : Math.atan2(L - R, side * 2)) - S.gr) * k;
    const lat = S.v * S.w;
    S.lean += ((dim.two ? clamp(Math.atan(lat / 9.81), -.62, .62) : 0) - S.lean) * (1 - Math.exp(-dt * 7));
    // second order springs, small steps so 20 and 60 frames a second agree
    const m = Math.ceil(dt * 120), h = dt / m, tp = clamp(accel, -9, 6) * (dim.two ? .003 : .0042), tr = dim.two ? 0 : clamp(-lat, -8, 8) * .0065;
    const road = S.air ? 0 : Math.min(1, Math.abs(S.v) / 9) * .006;
    for (let i = 0; i < m; i++) {
      S.bpv += ((tp - S.bp) * 90 - S.bpv * 9) * h; S.bp += S.bpv * h;
      S.brv += ((tr - S.br) * 70 - S.brv * 8) * h; S.br += S.brv * h;
      S.hv += (-S.heave * 140 - S.hv * 11) * h; S.heave += S.hv * h;
    }
    S.shake = (Math.sin(S.rolled * 4.3) + Math.sin(S.rolled * 11.7 + 1.3) * .5) * road;
    S.pitch = (S.gp) / RAD; S.roll = (S.gr + S.lean) / RAD;
  }
  return S;
}
