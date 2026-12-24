// The street game's side of life.js. Traffic is a pure function of the clock; near the player each vehicle instead carries its own
// distance along the lane (p), which follows that clock (s) but stops behind the player and behind the one in front, and then
// catches up. s - p is its delay. Far away nothing is kept. People near the player step aside and walk round. No three.js here.
const REACH = 125, KEEP = 130, STOP = 2.7, NOSE = 1, BRAKE = 3.2, HARD = 9, PULL = 2.4, CATCH = 4, PASS_AFTER = 8, CELL = 8, TCELL = 10, RAD = Math.PI / 180;
const hash = (a, b) => { let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263); h = Math.imul(h ^ h >>> 13, 1274126177); return (h ^ h >>> 16) >>> 0; };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), wrap = (v, len) => ((v % len) + len) % len, near0 = (v, len) => wrap(v + len / 2, len) - len / 2;
const cellKey = (a, b) => a * 65536 + b;
// metres from a point to a turned box (0 inside)
const boxDist = (o, x, z) => { const dx = x - o.x, dz = z - o.z, a = Math.abs(dx * o.fx + dz * o.fz) - o.hl, b = Math.abs(dz * o.fx - dx * o.fz) - o.hw; return Math.hypot(a > 0 ? a : 0, b > 0 ? b : 0); };

/* host: { tiles, taken?, kinds: [{ name, L, W, H }], look(type, seed, o) sets o.type/o.tint/o.tint2, stall: [r,g,b], onRoad(x, z), seen(x, y, z) } */
export function makeTraffic(host) {
  const recs = [], taken = new Set(), grid = new Map(), used = [], obs = [], hits = [], nom = { s: 0, v: 0, sin: 0 }, at = [0, 0, 0, 0, 0];
  let nobs = 0, stamp = 0, frame = 0, honked = -9, now = 0, T0 = null, rx = 1e9, rz = 1e9, arrived = -1, speedNow = null;
  const P = { x: 0, y: 0, z: 0, vx: 0, vz: 0, v: 0, on: false };

  /* ---------- the clock's traffic (the same sums as life.js) ---------- */
  function nominal(R, q, r, t) {
    let s = (q * R.gap + (r >>> 10 & 255) / 255 * R.gap * .35 + R.speed * t) % R.len, v = R.speed; nom.sin = 0;
    if (R.cls > 0) { const a = (s - R.junction) / 41; nom.sin = Math.sin(a); s -= .8 * 41 * nom.sin; v *= 1 - .8 * Math.cos(a); }
    nom.s = s < 0 ? s + R.len : s >= R.len ? s - R.len : s; nom.v = v; return nom;
  }
  const active = (R, q) => (hash(R.seed, q) & 1023) / 1024 < R.share;
  const nextQ = (R, q, way) => { for (let k = 1; k < R.count; k++) { const n = wrap(q + way * k, R.count); if (active(R, n)) return n; } return -1; };
  // point and direction at s metres along the lane -> at [x, y, z, dx, dz]
  function sample(R, s) {
    const { pts, cum } = R; let lo = R.a, hi = R.a + R.n - 1; while (hi - lo > 1) { const m = lo + hi >> 1; if (cum[m] > s) hi = m; else lo = m; }
    const l = cum[hi] - cum[lo] || 1, f = (s - cum[lo]) / l, dx = pts[hi * 3] - pts[lo * 3], dz = pts[hi * 3 + 2] - pts[lo * 3 + 2], d = Math.hypot(dx, dz) || 1;
    at[0] = pts[lo * 3] + dx * f; at[1] = pts[lo * 3 + 1] + (pts[hi * 3 + 1] - pts[lo * 3 + 1]) * f; at[2] = pts[lo * 3 + 2] + dz * f; at[3] = dx / d; at[4] = dz / d;
    return at;
  }

  /* ---------- which lanes are near ---------- */
  function refresh(tiles, noAuto, tables) {
    for (const R of recs) R.melt = true;
    for (const T of tiles.values()) {
      if (!T.data || Math.hypot(Math.max(T.ox - P.x, 0, P.x - T.ox - T.size), Math.max(T.oz - P.z, 0, P.z - T.oz - T.size)) > KEEP) continue;
      const L = T.data.lanes, pts = T.data.pts, cum = T.cum, B = T.lanes;
      for (let j = 0; j * 8 < L.length; j++) {
        if (Math.hypot(B[j * 4] - P.x, B[j * 4 + 2] - P.z) - B[j * 4 + 3] > REACH) continue;
        const a = L[j * 8], n = L[j * 8 + 1];
        let s0 = 1e9, s1 = -1e9, i0 = -1, i1 = -1, x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
        for (let i = a; i < a + n - 1; i++) {                     // only the stretch within reach, long straights cut down
          const ax = pts[i * 3], az = pts[i * 3 + 2], dx = pts[i * 3 + 3] - ax, dz = pts[i * 3 + 5] - az, l = cum[i + 1] - cum[i]; if (!(l > 0)) continue;
          const f = ((P.x - ax) * dx + (P.z - az) * dz) / (l * l), d = Math.hypot(ax + dx * f - P.x, az + dz * f - P.z); if (d > KEEP) continue;
          const h = Math.sqrt(KEEP * KEEP - d * d), u = Math.max(0, f * l - h), v = Math.min(l, f * l + h); if (u >= v) continue;
          if (i0 < 0) i0 = i; i1 = i; s0 = Math.min(s0, cum[i] + u); s1 = Math.max(s1, cum[i] + v);
          x0 = Math.min(x0, ax + dx * u / l, ax + dx * v / l); x1 = Math.max(x1, ax + dx * u / l, ax + dx * v / l); z0 = Math.min(z0, az + dz * u / l, az + dz * v / l); z1 = Math.max(z1, az + dz * u / l, az + dz * v / l);
        }
        if (i0 < 0) continue;
        let R = T.sim && T.sim[j];
        if (!R) {
          const len = L[j * 8 + 2], count = Math.floor(len / L[j * 8 + 4] + (L[j * 8 + 7] % 100) / 100); if (!count) continue;
          const cls = L[j * 8 + 5];
          R = { T, j, a, n, len, count, gap: len / count, pts, cum, v: L[j * 8 + 3], cls, junction: L[j * 8 + 6], seed: L[j * 8 + 7], zone: cls < 2 ? tables.highway : pts[a * 3 + 2] > noAuto ? tables.island : tables.suburb, st: new Map(), hits: [], nh: 0, share: 0, speed: 0 };
          (T.sim ||= [])[j] = R; recs.push(R);
        }
        Object.assign(R, { melt: false, s0, s1, i0, i1, x0, x1, z0, z1 });
      }
    }
  }

  /* ---------- what is in the way ---------- */
  function obstacle(x, y, z, fx, fz, hl, hw, vx, vz, self, cross) {
    const o = obs[nobs] || (obs[nobs] = {}); nobs++;
    o.x = x; o.y = y; o.z = z; o.fx = fx; o.fz = fz; o.hl = hl; o.hw = hw; o.vx = vx; o.vz = vz; o.self = self; o.cross = cross; return o;
  }
  // where each obstacle stands on this lane: metres along, to the right of it, and half its length and width as the lane sees it
  function project(R) {
    R.nh = 0;
    for (let k = 0; k < nobs; k++) {
      const o = obs[k], pad = o.hl + 5; if (o.x < R.x0 - pad || o.x > R.x1 + pad || o.z < R.z0 - pad || o.z > R.z1 + pad) continue;
      let best = 1e9, s = 0, lat = 0, ux = 0, uz = 0, y = 0;
      for (let i = R.i0; i <= R.i1; i++) {
        const { pts, cum } = R, ax = pts[i * 3], az = pts[i * 3 + 2], dx = pts[i * 3 + 3] - ax, dz = pts[i * 3 + 5] - az, l = Math.hypot(dx, dz); if (!l) continue;
        const f = clamp(((o.x - ax) * dx + (o.z - az) * dz) / (l * l), 0, 1), d = Math.hypot(o.x - ax - dx * f, o.z - az - dz * f);
        if (d >= best) continue;
        best = d; ux = dx / l; uz = dz / l; s = cum[i] + (cum[i + 1] - cum[i]) * f; lat = (o.z - az) * ux - (o.x - ax) * uz; y = pts[i * 3 + 1] + (pts[i * 3 + 4] - pts[i * 3 + 1]) * f;
      }
      const c = Math.abs(o.fx * ux + o.fz * uz), q = Math.abs(o.fz * ux - o.fx * uz), half = c * o.hl + q * o.hw, wide = q * o.hl + c * o.hw;
      if (Math.abs(y - o.y) > 2.5 || Math.abs(lat) > wide + 3.6 || best > Math.abs(lat) + half + .5) continue;
      if (o.cross && c > .65) continue;                          // a queued vehicle of another lane matters only across this one
      const h = R.hits[R.nh] || (R.hits[R.nh] = {}); R.nh++;
      h.s = s; h.lat = lat; h.half = half; h.wide = wide; h.vo = o.vx * ux + o.vz * uz; h.self = o.self; h.cross = o.cross;
    }
  }

  /* ---------- one vehicle ---------- */
  function state(R, q, t) {
    const r = hash(R.seed, q), k = R.zone[r >>> 20 & 511], st = { R, q, r, key: `${R.T.key}:${R.j}:${q}`, p: nominal(R, q, r, t).s, u: nom.v, o: 0, slope: 0, pass: 0, wait: 0, honk: 2.5 + (r % 30) / 10, look: 0, brake: false, lag: 0, stamp: 0, roll: 0,
      moving: true, type: '', k: 0, seed: r, size: null, tint: null, tint2: null, x: 0, y: 0, z: 0, fx: 1, fz: 0, hl: 0, hw: 0, head: 0 };
    host.look(k, r, st); st.hl = st.size.L / 2; st.hw = st.size.W / 2;
    // one that turns up on top of somebody (the player was just put there) stands back; one bunched into the next, too,
    // where the shift cannot be noticed: out of view, far off, or just coming on at the head of its lane
    for (let i = 0; i < R.nh; i++) { const h = R.hits[i], d = h.s - st.p; if (!h.cross && Math.abs(h.lat) < st.hw + h.wide + .35 && d - h.half - st.hl < STOP && d + h.half + st.hl > 0) { st.p = wrap(h.s - h.half - st.hl - STOP, R.len); st.u = 0; } }
    sample(R, st.p); if (st.p < 6 || Math.hypot(at[0] - P.x, at[2] - P.z) > 100 || !host.seen(at[0], at[1], at[2])) { const n = nextQ(R, q, 1), L = n >= 0 && R.st.get(n); if (L) { const need = st.hl + L.hl + 1.2, d = near0(L.p - st.p, R.len); if (d < need && d > -need) st.p = wrap(L.p - need, R.len); } }
    R.st.set(q, st); place(st); return st;
  }
  function place(st) {
    const R = st.R; sample(R, st.p);
    let fx = at[3] - at[4] * st.slope, fz = at[4] + at[3] * st.slope; const l = Math.hypot(fx, fz) || 1; fx /= l; fz /= l;
    st.x = at[0] - at[4] * st.o; st.y = at[1]; st.z = at[2] + at[3] * st.o; st.fx = fx; st.fz = fz; st.head = (Math.atan2(fx, -fz) / RAD + 360) % 360;
  }
  // room1: how close a vehicle may pass without stopping. Somebody out in the road gets a metre; on the kerb, less will do
  let room1 = .82;
  function advance(st, t, dt) {
    const R = st.R, len = R.len; nominal(R, st.q, st.r, t);
    const S = nom.s, vN = nom.v, sn = nom.sin, lag = near0(S - st.p, len), late = Math.abs(lag) > .5;
    let want = Math.max(0, vN + clamp(lag * 2, -.7 * vN, CATCH));
    if (late || st.u < vN * .5) want = Math.min(want, st.u + PULL * dt);       // pulls away at a believable rate
    let vmax = 1e9, hard = 1e9, stopped = null, held = false;
    const n = nextQ(R, st.q, 1);
    if (n >= 0) {                                                // the one in front
      const L = R.st.get(n); let lp, lv, ll;
      if (L) { lp = L.p; lv = L.u; ll = L.hl; } else { const r = hash(R.seed, n); nominal(R, n, r, t); lp = nom.s; lv = nom.v; ll = host.kinds[R.zone[r >>> 20 & 511]].L / 2; }
      const d = near0(lp - st.p, len), need = st.hl + ll + 1.2;
      if (d > -need && d < 90) { const v = d < need - .9 ? 0 : lv + Math.sqrt(2 * BRAKE * Math.max(0, d - need)); if (v < want) { vmax = v; held = true; } hard = Math.max(0, d - need + .9); }
    }
    let passing = false;
    for (let i = 0; i < R.nh; i++) {
      const h = R.hits[i]; if (h.self === st || (h.cross && st.wait > 10)) continue;
      let d = h.s - st.p; if (d < -len / 2 && h.s < 20) d += len;                // about to come round onto it
      const nose = d - h.half - st.hl; if (d + h.half < -st.hl || nose > 90) continue;
      const side = h.lat - st.o, clear = Math.abs(side) - h.wide - st.hw;
      if (h.cross && nose < -.3) continue;                      // already in it: drive on
      if (st.pass) { passing = true; if (clear >= .84) continue; } else if (clear > (h.cross ? .35 : room1)) continue;
      const vo = h.vo, room = nose - STOP - (vo < -.5 ? Math.min(12, -vo * 1.2) : 0), v = nose < -.3 ? 0 : Math.max(0, vo) + Math.sqrt(2 * BRAKE * Math.max(0, room));
      const limit = nose < -.3 ? 0 : Math.max(0, nose - NOSE) + Math.max(0, vo) * dt;
      if (limit < hard) hard = limit;
      if (v < want) held = true; if (v < vmax) { vmax = v; stopped = h; }
    }
    if (st.pass) vmax = Math.min(vmax, 1.6);
    if (want > vmax) want = Math.max(vmax, st.u - HARD * dt);
    const ds = Math.max(0, Math.min(want * dt, hard)), was = st.u; st.u = ds / dt;
    st.p += ds; if (st.p >= len) st.p -= len;
    let l = near0(S - st.p, len);
    if (!held && !st.pass && Math.abs(l) < .05) { st.p = S; l = 0; }
    st.lag = l; st.roll = st.p;
    st.brake = held ? st.u < .4 || st.u < was - dt : st.u < was - 1.5 * dt || (Math.abs(l) < .5 && R.cls > 0 && sn < -.3);
    /* ---------- kept waiting: a horn now and then, and after long enough round it on the right ---------- */
    if (stopped && st.u < .6) st.wait += dt; else if (st.u > 2) st.wait = 0;
    if (stopped && !stopped.cross && st.wait > st.honk) { if (now - honked > 2.5) { honked = now; api.onHonk?.(st.x, st.y, st.z, st.type); st.honk = st.wait + 5 + (st.r % 60) / 10; } }
    if (st.wait < 1) st.honk = 2.5 + (st.r % 30) / 10;
    if (!st.pass && st.wait > PASS_AFTER && stopped && !stopped.cross && Math.abs(stopped.vo) < .3 && (st.look -= dt) <= 0) { st.look = 1; const need = stopped.lat + stopped.wide + st.hw + .9; if (need > 0 && need <= 3.6 && roomFor(st, stopped, need)) { st.pass = need; passing = true; } }
    if (st.pass && !passing) st.pass = 0;                         // gone by, or the way is free
    const o = st.o; st.o = st.pass ? Math.min(st.pass, o + 1.5 * ds) : Math.max(0, o - .35 * ds);
    st.slope += (clamp(ds > 1e-4 ? (st.o - o) / ds : 0, -.6, .6) - st.slope) * Math.min(1, ds * 1.5);
    if (st.pass && st.o > .8) st.wait = Math.max(st.wait, PASS_AFTER);
    place(st);
  }
  // nothing in the space to the right, and road under it
  function roomFor(st, h, off) {
    const R = st.R;
    for (let s = st.p; s < h.s + h.half + st.hl + 8; s += 2.5) {
      sample(R, Math.min(R.len, s)); const x = at[0] - at[4] * off, z = at[2] + at[3] * off;
      if (s > st.p + 2 && !host.onRoad(x, z)) return false;
      for (const Q of recs) for (const v of Q.st.values()) if (v !== st && boxDist(v, x, z) < st.hw + .5 && Math.abs(v.y - st.y) < 2.5) return false;
      if (tileHit(x, z, st.hw + .2, at[1], false)) return false;
    }
    return true;
  }

  /* ---------- what stands still, by tile, built once ---------- */
  function tileGrid(T) {
    if (T.stand) return T.stand;
    const G = T.stand = new Map(), { parked, stalls } = T.data, put = (o) => { const R = Math.max(o.hl, o.hw); for (let b = Math.floor((o.z - R) / TCELL); b <= Math.floor((o.z + R) / TCELL); b++) for (let a = Math.floor((o.x - R) / TCELL); a <= Math.floor((o.x + R) / TCELL); a++) { const k = cellKey(a, b); (G.get(k) || G.set(k, []).get(k)).push(o); } };
    for (let i = 0; i < parked.length; i += 7) {
      const key = `${T.key}:${i / 7}`, seed = hash(parked[i + 6], 3), fx = parked[i + 3], fz = parked[i + 4];
      const o = { key, type: '', k: 0, moving: false, x: parked[i], y: parked[i + 1], z: parked[i + 2], fx, fz, head: (Math.atan2(fx, -fz) / RAD + 360) % 360, size: null, hl: 0, hw: 0, seed, tint: null, tint2: null, seen: 0 };
      host.look(parked[i + 5], seed, o); o.hl = o.size.L / 2; o.hw = o.size.W / 2; if (!taken.has(key)) put(o);
    }
    // a stall with its seller behind and buyers in front: nothing walks or drives through it
    for (let i = 0; i < stalls.length; i += 6) {
      const l = Math.hypot(stalls[i + 3], stalls[i + 4]) || 1, fx = stalls[i + 3] / l, fz = stalls[i + 4] / l;
      put({ key: `${T.key}:s${i / 6}`, type: 'stall', moving: false, x: stalls[i] + fx * .15, y: stalls[i + 1], z: stalls[i + 2] + fz * .15, fx: -fz, fz: fx, head: (Math.atan2(-fz, -fx) / RAD + 360) % 360, size: { L: 1.7, W: 1.9, H: 1.6 }, hl: .85, hw: .95, seed: stalls[i + 5], tint: host.stall, tint2: host.stall, seen: 0 });
    }
    return G;
  }
  // the standing things overlapping a circle, into out (or the first one found)
  function tileHit(x, z, r, y, stalls, out) {
    stamp++;
    for (const T of host.tiles.values()) {
      if (!T.data || x + r < T.ox - 8 || z + r < T.oz - 8 || x - r > T.ox + T.size + 8 || z - r > T.oz + T.size + 8) continue;
      const G = tileGrid(T);
      for (let b = Math.floor((z - r) / TCELL); b <= Math.floor((z + r) / TCELL); b++) for (let a = Math.floor((x - r) / TCELL); a <= Math.floor((x + r) / TCELL); a++) {
        const c = G.get(cellKey(a, b)); if (!c) continue;
        for (const o of c) { if (o.seen === stamp || (!stalls && o.type === 'stall') || (y !== undefined && Math.abs(o.y - y) > 2.5) || boxDist(o, x, z) >= r) continue; o.seen = stamp; if (!out) return o; out.push(o); }
      }
    }
    return null;
  }

  /* ---------- people ---------- */
  const folk = new Float32Array(1600), moved = new Map(), who = { x: 0, z: 0, fx: 0, fz: 0, mode: 0, walked: 0 };
  let nf = 0, pdt = 0;
  // somebody at (x, z) heading (fx, fz): where they are once out of the way. Sellers and sitters stay.
  function person(seed, x, y, z, fx, fz, mode, walked, fixed, player) {
    who.x = x; who.z = z; who.fx = fx; who.fz = fz; who.mode = mode; who.walked = walked;
    if (!player || Math.abs(x - P.x) > 50 || Math.abs(z - P.z) > 50) return who;
    if (!fixed && mode !== 5 && mode !== 2 && Math.abs(y - P.y) < 2.5) aside(seed, x, z, fx, fz, mode, player);
    if (nf < 400 && Math.hypot(who.x - P.x, who.z - P.z) < 60) { folk[nf * 4] = who.x; folk[nf * 4 + 1] = who.z; folk[nf * 4 + 2] = who.fx; folk[nf * 4 + 3] = who.fz; nf++; }
    return who;
  }
  function aside(seed, x, z, fx, fz, mode, player) {
    let tx = 0, tz = 0, lookX = 0, lookZ = 0;
    const fl = Math.hypot(fx, fz) || 1; fx /= fl; fz /= fl;
    for (let k = 0; k < nobs; k++) {
      const o = obs[k]; if (o.cross || o.self) continue;
      const dx = x + tx - o.x, dz = z + tz - o.z, speed = Math.hypot(o.vx, o.vz), me = k === 0, horn = me && player.horn, foot = me && !player.riding;
      let px = 0, pz = 0;
      if (foot) {                                              // round the person: walkers to one side, standers step back
        if (mode === 1) {
          const along = dx * fx + dz * fz, lat = dz * fx - dx * fz, room = .95 * Math.min(1, (2.6 - Math.abs(along)) / 1.6), way = lat < 0 ? -1 : 1;
          if (room > 0 && Math.abs(lat) < room) { px = -fz * way * (room - Math.abs(lat)); pz = fx * way * (room - Math.abs(lat)); }
        } else { const d = Math.hypot(dx, dz); if (d < .9) { px = d > .01 ? dx / d * (.9 - d) : .9; pz = d > .01 ? dz / d * (.9 - d) : 0; } }
      } else if (speed > .5 || horn) {                         // a vehicle coming: out of its path in good time
        const ux = speed > .5 ? o.vx / speed : o.fx, uz = speed > .5 ? o.vz / speed : o.fz, a = dx * ux + dz * uz, lat = dz * ux - dx * uz;
        const half = o.hw + .85 + (horn ? .8 : 0), ahead = o.hl + 2 + speed * 1.8 + (horn ? 9 : 0), way = lat < 0 ? -1 : 1;
        if (a > -o.hl - .8 && a < ahead && Math.abs(lat) < half) { px = -uz * way * (half - Math.abs(lat)); pz = ux * way * (half - Math.abs(lat)); }
      } else {                                                 // standing still: round it
        const a = dx * o.fx + dz * o.fz, lat = dz * o.fx - dx * o.fz, half = (o.hw + .6) * Math.min(1, (o.hl + 1.8 - Math.abs(a)) / 1.3), way = lat < 0 ? -1 : 1;
        if (half > 0 && Math.abs(lat) < half) { px = -o.fz * way * (half - Math.abs(lat)); pz = o.fx * way * (half - Math.abs(lat)); }
      }
      if (px || pz) { tx += px; tz += pz; lookX = o.x - x; lookZ = o.z - z; }
    }
    let m = moved.get(seed);
    if (!m) { if (!tx && !tz) return; moved.set(seed, m = { x: 0, z: 0, walk: 0, face: 0, frame: 0 }); }
    if (m.frame < frame - 30) m.x = m.z = m.face = 0;
    m.frame = frame;
    const dx = tx - m.x, dz = tz - m.z, d = Math.hypot(dx, dz), step = Math.min(d, (tx || tz ? 3.2 : 1.1) * pdt);
    if (d > 1e-4) { m.x += dx / d * step; m.z += dz / d * step; }
    // and whatever happens, nobody is ever touched
    for (let k = 0; k < nobs; k++) {
      const o = obs[k]; if (o.cross || o.self) continue;
      const qx = x + m.x - o.x, qz = z + m.z - o.z;
      if (k === 0 && !player.riding) { const l = Math.hypot(qx, qz); if (l < .65) { m.x += (l > .01 ? qx / l : 1) * (.65 - l); m.z += (l > .01 ? qz / l : 0) * (.65 - l); } continue; }
      const a = qx * o.fx + qz * o.fz, lat = qz * o.fx - qx * o.fz, half = o.hw + .35;
      if (Math.abs(a) < o.hl + .35 && Math.abs(lat) < half) { const way = lat < 0 ? -1 : 1; m.x += -o.fz * way * (half - Math.abs(lat)); m.z += o.fx * way * (half - Math.abs(lat)); }
    }
    m.walk += step; m.face += ((tx || tz ? 1 : 0) - m.face) * Math.min(1, pdt * 6);
    if (!tx && !tz && Math.abs(m.x) + Math.abs(m.z) < .02 && m.face < .03) { moved.delete(seed); return; }
    who.x = x + m.x; who.z = z + m.z;
    if (mode === 1) { who.walked = who.walked + m.walk; return; }
    if (step > pdt * .2) { who.mode = 1; who.walked = m.walk; }
    const l = Math.hypot(lookX, lookZ);                        // turns to see what is coming
    if (l > .01) { m.lx = lookX / l; m.lz = lookZ / l; }
    if (m.lx !== undefined) { who.fx = fx + (m.lx - fx) * m.face; who.fz = fz + (m.lz - fz) * m.face; }
  }

  /* ---------- every frame ---------- */
  function step(ctx, t, busy, tables, noAuto) {
    const p = ctx.player, dt = T0 === null ? 0 : clamp(t - T0, 0, .1); T0 = t; frame++; api.live = true; nf = 0;
    pdt = clamp(ctx.time.dt || dt, 0, .1);
    const jumped = !P.on || Math.hypot(p.x - P.x, p.z - P.z) > 8;
    if (dt > 0) { const k = jumped ? 0 : Math.min(1, dt * 10); P.vx = jumped ? 0 : P.vx + ((p.x - P.x) / dt - P.vx) * k; P.vz = jumped ? 0 : P.vz + ((p.z - P.z) / dt - P.vz) * k; }
    P.x = p.x; P.y = p.y; P.z = p.z; P.on = true; now += dt;
    if (jumped || arrived !== host.arrived() || Math.hypot(p.x - rx, p.z - rz) > 6 || frame % 60 === 0) { rx = p.x; rz = p.z; arrived = host.arrived(); refresh(host.tiles, noAuto, tables); }

    nobs = 0; room1 = host.onRoad(p.x, p.z) ? .82 : .35;
    const h = p.head * RAD, fx = Math.sin(h), fz = -Math.cos(h);
    obstacle(p.x, p.y, p.z, fx, fz, p.riding ? p.L / 2 : .3, p.riding ? p.r : .3, p.riding || Math.hypot(P.vx, P.vz) > .3 ? P.vx : 0, p.riding || Math.hypot(P.vx, P.vz) > .3 ? P.vz : 0, null, false);
    for (const q of ctx.playerLeft || []) { const b = q.head * RAD; obstacle(q.x, q.y, q.z, Math.sin(b), -Math.cos(b), q.L / 2, q.W / 2, 0, 0, null, false); }
    let queued = 0;                                              // vehicles that went round, and queued ones across other lanes
    for (const R of recs) for (const s of R.st.values()) {
      const off = s.o > .8; if (off || (s.u < .5 && Math.abs(s.lag) > 2 && queued < 24 && Math.hypot(s.x - p.x, s.z - p.z) < 60 && ++queued)) obstacle(s.x, s.y, s.z, s.fx, s.fz, s.hl, s.hw, off ? s.fx * s.u : 0, off ? s.fz * s.u : 0, s, !off);
    }

    for (let n = recs.length - 1; n >= 0; n--) {
      const R = recs[n], gone = host.tiles.get(R.T.key) !== R.T;
      R.share = busy * (R.cls < 3 ? 1 : .9); R.speed = R.v * (1.5 - .6 * busy);
      if (R.melt || gone) {                                      // out of reach: the delays run off, at once where nobody looks
        R.nh = 0;                                                // (still one behind the other while they do)
        for (const [q, s] of R.st) {
          if (gone || !host.seen(s.x, s.y, s.z)) { R.st.delete(q); continue; }
          if (dt > 0) { advance(s, t, dt); if (Math.abs(s.lag) < .05 && !s.o) R.st.delete(q); }
        }
        if (!R.st.size) { if (R.T.sim) R.T.sim[R.j] = undefined; recs.splice(n, 1); }
        continue;
      }
      project(R);
      const tv = (R.speed * t) % R.len, lo = Math.floor((R.s0 - 34 - .35 * R.gap - tv) / R.gap), hi = Math.ceil((R.s1 + 34 - tv) / R.gap), all = hi - lo >= R.count;
      for (let k = all ? R.count - 1 : hi; k >= (all ? 0 : lo); k--) {
        const q = wrap(k, R.count); if (R.st.has(q) || !active(R, q)) continue;
        const S = nominal(R, q, hash(R.seed, q), t).s; if (S >= R.s0 - 2 && S <= R.s1 + 2) state(R, q, t);
      }
      for (const [q, s] of R.st) {                               // (one added while walking the map is walked too)
        if (!active(R, q)) { R.st.delete(q); continue; }
        if (dt > 0) advance(s, t, dt);
        const late = Math.abs(s.lag) > .5;
        if (late) { const b = nextQ(R, q, -1); if (b >= 0 && !R.st.has(b)) { nominal(R, b, hash(R.seed, b), t); if (near0(s.p - nom.s, R.len) < 40) state(R, b, t); } }   // the queue may stretch back out of reach
        else if (!s.pass && s.o === 0 && Math.abs(s.lag) < .05 && (s.p < R.s0 - 30 || s.p > R.s1 + 30)) R.st.delete(q);
      }
    }
    // the moving ones near the player, by cell, for collisions
    for (const c of used) c.length = 0; used.length = 0; if (grid.size > 1500) grid.clear();
    for (const R of recs) for (const s of R.st.values()) {
      if (Math.abs(s.x - p.x) > 64 || Math.abs(s.z - p.z) > 64 || !drawn(s)) continue;
      for (let b = Math.floor((s.z - s.hl) / CELL); b <= Math.floor((s.z + s.hl) / CELL); b++) for (let a = Math.floor((s.x - s.hl) / CELL); a <= Math.floor((s.x + s.hl) / CELL); a++) {
        const k = cellKey(a, b); let c = grid.get(k); if (!c) grid.set(k, c = []); if (!c.length) used.push(c); c.push(s);
      }
    }
  }
  const drawn = (s) => s.p > .9 && s.p < s.R.len - .9;            // faded out at the ends of its lane

  const api = {
    live: false, onHonk: null, taken, step, person,
    near(x, z, y, r) {
      const out = [];
      tileHit(x, z, r, undefined, false, out);
      for (let i = out.length - 1; i >= 0; i--) if (y !== undefined && Math.abs(out[i].y - y) > 3) out.splice(i, 1);
      for (const R of recs) for (const s of R.st.values()) if (drawn(s) && (y === undefined || Math.abs(s.y - y) < 3) && boxDist(s, x, z) < r) out.push(s);
      return out;
    },
    // the same shapes overlapping a circle; the list is used again by the next call
    solid(x, z, r, y) {
      hits.length = 0; tileHit(x, z, r, y, true, hits); stamp++;
      for (let b = Math.floor((z - r) / CELL); b <= Math.floor((z + r) / CELL); b++) for (let a = Math.floor((x - r) / CELL); a <= Math.floor((x + r) / CELL); a++) {
        const c = grid.get(cellKey(a, b)); if (!c) continue;
        for (const s of c) if (s.seen !== stamp && (y === undefined || Math.abs(s.y - y) < 2.5) && boxDist(s, x, z) < r) { s.seen = stamp; hits.push(s); }
      }
      return hits;
    },
    people(x, z, r) {
      const out = [];
      for (let i = 0; i < nf; i++) if (Math.hypot(folk[i * 4] - x, folk[i * 4 + 1] - z) < r) out.push({ x: folk[i * 4], z: folk[i * 4 + 1], fx: folk[i * 4 + 2], fz: folk[i * 4 + 3] });
      return out;
    },
    take(key) {
      if (taken.has(key)) return; taken.add(key);
      for (const T of host.tiles.values()) if (T.data && key.startsWith(`${T.key}:`)) { api.tileIn(T); if (T.stand) for (const c of T.stand.values()) { const i = c.findIndex((o) => o.key === key); if (i >= 0) c.splice(i, 1); } }
      host.changed();
    },
    // a tile has arrived (or one was just taken from): which of its parked ones are gone, as offsets into `parked`
    tileIn(T) { for (const k of taken) if (k.startsWith(`${T.key}:`)) (T.gone ||= new Set()).add(+k.slice(T.key.length + 1) * 7); },
    // the player has left the street: nothing is held back any more
    rest() { for (const R of recs) if (R.T.sim) R.T.sim = null; recs.length = 0; moved.clear(); grid.clear(); used.length = 0; nobs = nf = 0; T0 = null; P.on = false; P.vx = P.vz = 0; api.live = false; },
    recs,
  };
  return api;
}
