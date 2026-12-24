/* The street game: a person who walks, runs, jumps and borrows anything that moves. This file owns the loop, the person's
   movement on foot, the camera, getting in and out, and what is saved. Each other part is a module of its own that may be
   missing: it is loaded when needed, and the game goes on without it. GAME.md is the contract between them. */
import { makeWorld } from '../street.world.js';
import { FLEET, FROM_TRAFFIC, byId } from './fleet.js';
import { makeInput } from './input.js';

const RAD = Math.PI / 180, clamp = (v, a, b) => Math.max(a, Math.min(b, v)), turn = (a) => ((a % 360) + 540) % 360 - 180, KEY = 'mtl-game', LEFT = 4;
const ver = new URL(import.meta.url).search;

export async function makeGame({ ctx, map, MTL, pad, root }) {
  const THREE = ctx.THREE, geo = ctx.geo, world = await makeWorld(ctx), listeners = new Map(), parts = {}, mods = {};
  let saved = null; try { saved = JSON.parse(localStorage.getItem(KEY)); } catch { /* private mode or nothing yet */ }

  const G = {
    ctx, map, MTL, THREE, world, root, fleet: FLEET, parts, on: false, eye: null, dt: 0, paused: false,
    // the person: x, y (feet), z in local metres, head in degrees clockwise from north, v metres a second over the ground
    me: { x: 0, y: 0, z: 0, head: 0, v: 0, vy: 0, air: false, state: 'idle', emote: null },
    ride: null, left: [], near: null,                              // what is ridden, what was left standing, what F would do now
    cam: { yaw: 0, tilt: -10, dist: 3.6, view: 0, x: 0, y: 0, z: 0, idle: 0 },
    save: Object.assign({ who: null, look: 0, rupees: 0, done: {}, found: [] }, saved),
    store() { try { localStorage.setItem(KEY, JSON.stringify(G.save)); } catch { /* private mode */ } },
    listen(type, fn) { if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type).add(fn); return () => listeners.get(type).delete(fn); },
    emit(type, data) { for (const fn of listeners.get(type) || []) try { fn(data); } catch (err) { console.error(`game ${type}:`, err); } },
    toast(text, more = {}) { G.emit('toast', { text, ...more }); },
    pay(n, why) { G.save.rupees = Math.max(0, G.save.rupees + n); G.store(); G.emit('money', { n, why, total: G.save.rupees }); },
  };
  const input = G.input = makeInput(pad, (a) => G.emit('key', a));

  /* a module of this folder by name; null (once, with a message) if it cannot be loaded */
  G.load = (name) => (mods[name] ||= import(`./${name}.js${ver}`).catch((err) => { console.error(`game ${name}:`, err); return null; }));
  async function part(name, make) {                                // parts with a life of their own: update(dt), dispose()
    const m = await G.load(name); if (!m || parts[name]) return; try { parts[name] = await m[make](G); } catch (err) { console.error(`game ${name}:`, err); }
  }

  /* ---------- the ground and what stands on it (street.world.js) ---------- */
  G.floor = (x, z, y, head = 0) => (world.floor ? world.floor(x, z, y, head) : ctx.groundHeight(x, z) + .15);
  G.hit = (x, z, r, y) => (world.hit ? world.hit(x, z, r, y) : world.wall(x, z, r));
  const sea = (x, z, y) => world.sea(x, z) && G.floor(x, z, y) < ctx.groundHeight(x, z) + 1.5;
  /* move o = { x, y, z } by a step without going through anything: at a wall, push out along it and keep what slides.
     wet: true lets it into the water. Returns the metres really gone. */
  G.move = (o, dx, dz, r, wet = false) => {
    const n = Math.max(1, Math.ceil(Math.hypot(dx, dz) / .2)), x0 = o.x, z0 = o.z, free = (x, z) => G.hit(x, z, r, o.y).d >= r - .02 && (wet || !sea(x, z, o.y) || sea(o.x, o.z, o.y));
    for (let i = 0; i < n; i++) {
      let x = o.x + dx / n, z = o.z + dz / n;
      for (let k = 0; k < 3; k++) { const w = G.hit(x, z, r, o.y); if (w.d >= r) break; x += w.nx * (r - w.d); z += w.nz * (r - w.d); }
      if (Math.hypot(x - o.x, z - o.z) > 2 * r + .2) break;
      if (free(x, z)) { o.x = x; o.z = z; } else if (free(o.x + dx / n, o.z)) o.x += dx / n; else if (free(o.x, o.z + dz / n)) o.z += dz / n; else break;
    }
    return Math.hypot(o.x - x0, o.z - z0);
  };
  /* a clear spot on the nearest road, in the left lane; r is the room needed */
  G.spot = (x, z, head, r = .5, reach = 1500, only = null) => {     // only(hit, yaw): which roads will do
    let best = null;
    for (const max of [40, 150, 500, reach]) {
      world.road(x, z, max, (h) => {
        if (best && h.d >= best.d) return false;
        const yaw = !h.one && Math.abs(turn(h.yaw - head)) > 90 ? h.yaw + 180 : h.yaw, b = yaw * RAD, off = h.hw * .5, px = h.x - Math.cos(b) * off, pz = h.z - Math.sin(b) * off;
        if (only && !only(h, yaw)) return false;
        if (h.hw < r || G.hit(px, pz, r + .2, ctx.groundHeight(px, pz)).d < r || world.sea(px, pz)) return false;
        best = { d: h.d, x: px, z: pz, head: yaw }; return false;
      });
      if (best) return best;
    }
    return null;
  };
  // somewhere else at once, behind a short fade when it is far
  G.goTo = async (x, z, head = G.me.head, y) => {
    const far = Math.hypot(x - G.me.x, z - G.me.z) > 150; G.paused = true; if (far) { G.emit('fade', true); await new Promise((r) => setTimeout(r, MTL.reduceMotion ? 0 : 250)); }
    for (let i = 0; i < 3 && (await world.ensure(x, z, 300)) !== true; i++);
    Object.assign(G.me, { x, z, head, y: y ?? G.floor(x, z, 0, head), v: 0, vy: 0, air: false }); G.cam.yaw = head; G.cam.snap = true; sync(true);
    G.paused = false; if (far) setTimeout(() => G.emit('fade', false), 350);
  };

  /* ---------- the way to somewhere: a pin on the map, or what a job asks for ---------- */
  G.goal = null; G.path = null; G.marks = []; let asked = 0;       // marks: { x, z, color, label, size, edge } drawn on the map
  G.guide = (x, z, label = '') => { G.goal = x === null || x === undefined ? null : { x, z, label }; G.path = null; asked = 0; G.emit('goal', G.goal); };
  function guide() {
    const g = G.goal, me = G.me, now = performance.now(); if (!g) return;
    let off = 1e9, at = 0; if (G.path) G.path.forEach((p, i) => { const d = Math.hypot(p[0] - me.x, p[1] - me.z); if (d < off) { off = d; at = i; } });
    if (G.path && at > 0) G.path.splice(0, at);                    // what lies behind is dropped
    if (world.route && now - asked > (G.path ? 5000 : 2000) && (!G.path || off > 90) && !(G.ride && G.ride.kind !== 'road')) {
      asked = now; Promise.resolve(world.route(me.x, me.z, g.x, g.z)).then((p) => { if (G.goal === g) G.path = p ? [...p, [g.x, g.z]] : null; }, (e) => console.error('game route:', e));
    }
    if (g.label === 'pin' && Math.hypot(g.x - me.x, g.z - me.z) < 30) { G.toast('You have arrived', { kind: 'good' }); G.guide(null); }
  }

  /* ---------- on foot ---------- */
  function foot(dt) {
    const me = G.me; let f = input.f, r = input.r; const m = Math.hypot(f, r), k = Math.min(1, m);
    if (m > .08) {
      const want = G.cam.yaw + Math.atan2(r, f) / RAD, top = (input.run ? 6.2 : m > .75 ? 2.1 : 1.3) * k;
      me.head += turn(want - me.head) * Math.min(1, dt * 11); me.v += (top - me.v) * Math.min(1, dt * 8); me.emote = null;
    } else me.v += (0 - me.v) * Math.min(1, dt * 12);
    if (me.v < .05) me.v = 0;
    if (input.hit('jump') && !me.air) { me.vy = 4.4; me.air = true; me.emote = null; G.emit('jump'); }
    if (input.hit('emote') && !me.air && me.v < .1) { me.emote = me.emote ? null : true; G.emit('emote', me.emote); }
    if (me.v) { const b = me.head * RAD, step = me.v * dt, went = G.move(me, Math.sin(b) * step, -Math.cos(b) * step, .32); if (went < step * .5) me.v = Math.max(went / dt, me.v * .8); }
    const y = G.floor(me.x, me.z, me.y, me.head);
    if (me.air || me.y - y > .6) {                                 // jumping, or stepped off an edge: falls, always lands softly
      if (!me.air) { me.air = true; me.vy = 0; }
      me.vy -= 12 * dt; me.y += me.vy * dt; if (me.y <= y) { const hard = me.vy; me.y = y; me.vy = 0; me.air = false; G.emit('land', -hard); }
    } else me.y += (y - me.y) * Math.min(1, dt * 14);
    me.state = me.air ? 'jump' : me.v > 3.4 ? 'run' : me.v > .15 ? 'walk' : me.emote ? 'emote' : 'idle';
  }

  /* ---------- getting in and out ---------- */
  const parkedHere = () => { ctx.playerLeft = G.left.map((q) => ({ x: q.x, y: q.y, z: q.z, head: q.head, L: q.size.L, W: q.size.W })); };   // traffic goes round these
  function look() {                                                // what F would do: nearest first
    if (G.ride) { G.near = null; return; }
    const me = G.me; let best = null; const offer = (d, o) => { if (d < 4 && (!best || d < best.d)) best = { d, ...o }; };
    const out = (o) => { const b = (o.head || 0) * RAD, L = (o.size?.L || 3) / 2, W = (o.size?.W || 1.6) / 2, dx = me.x - o.x, dz = me.z - o.z, a = Math.abs(dx * Math.sin(b) - dz * Math.cos(b)) - L, s = Math.abs(dx * Math.cos(b) + dz * Math.sin(b)) - W; return Math.hypot(Math.max(0, a), Math.max(0, s)); };
    for (const q of G.left) if (Math.abs(q.y - me.y) < 3) offer(out(q), { ride: q, id: q.id, name: q.name });
    const life = ctx.layers.life; if (life && life.game) for (const q of life.game.near(me.x, me.z, me.y, 9)) if (!q.moving && FROM_TRAFFIC[q.type]) offer(out(q), { car: q, id: FROM_TRAFFIC[q.type], name: byId[FROM_TRAFFIC[q.type]].name });
    G.near = best && best.d < 2.6 ? best : null;
  }
  let busy = false;
  async function board(ride) {
    const i = G.left.indexOf(ride); if (i >= 0) G.left.splice(i, 1);
    G.ride = ride; Object.assign(G.me, { v: 0, vy: 0, air: false, emote: null, state: 'ride' }); G.cam.idle = 9; ride.taken?.(true); parkedHere(); G.emit('ride', ride);
  }
  // F
  G.enter = async () => {
    if (busy) return; busy = true;
    try {
      if (G.ride) { G.leave(); return; }
      look(); const n = G.near; if (!n) return;
      if (n.ride) await board(n.ride);
      else { const r = await build(n.id, { x: n.car.x, y: n.car.y, z: n.car.z, head: n.car.head, seed: n.car.seed, tint: n.car.tint, here: true }); if (r) { ctx.layers.life.game.take(n.car.key); await board(r); } }
    } finally { busy = false; }
  };
  G.leave = (force = false) => {
    const q = G.ride; if (!q) return true;
    if (!force && q.canExit && !q.canExit()) { G.toast(q.whyNot ? q.whyNot() : 'Slow down first'); return false; }
    const e = q.exitSpot ? q.exitSpot() : beside(q); if (!e) { if (!force) G.toast('No room to get out here'); return false; }
    Object.assign(G.me, { x: e.x, z: e.z, head: e.head ?? q.head, y: e.y ?? G.floor(e.x, e.z, q.y, q.head), v: 0, vy: 0, air: false, state: 'idle' });
    G.ride = null; q.v = 0; q.taken?.(false); if (q.keep === false) q.dispose(); else { G.left.push(q); while (G.left.length > LEFT) G.left.shift().dispose(); }
    parkedHere(); G.emit('ride', null); return true;
  };
  function beside(q) {
    const b = q.head * RAD, W = q.size.W / 2 + .55;
    for (const [s, a] of [[1, 0], [-1, 0], [1, -.4], [-1, -.4], [0, -.5 - 1 / q.size.L], [0, .5 + 1 / q.size.L]]) {      // the driver sits on the right in India
      const x = q.x + Math.cos(b) * W * s + Math.sin(b) * q.size.L * a, z = q.z + Math.sin(b) * W * s - Math.cos(b) * q.size.L * a, y = G.floor(x, z, q.y, q.head);
      if (Math.abs(y - q.y) < 1.6 && world.wall(x, z, .4, y).d >= .35 && !world.sea(x, z)) return { x, z, y, head: q.head };
    }
    return null;
  }
  async function build(id, spot) {
    const f = byId[id], m = f && await G.load(f.kind); if (!m || !m.make) { G.toast('That one is not here yet'); return null; }
    const r = await m.make(G, id, spot); if (r) { r.id ||= id; r.name ||= f.name; r.kind ||= f.kind; } return r;
  }
  /* from the riding list: bring one here, or take the player to the nearest place where it can stand */
  G.call = async (id) => {
    if (busy) return false; busy = true; const f = byId[id];
    try {
      const m = f && await G.load(f.kind); if (!m || !m.make) { G.toast(`${f ? f.name : 'That'}: not here yet`); return false; }
      if (G.ride && !G.leave(true)) { const q = G.ride; G.ride = null; q.dispose(); G.emit('ride', null); }
      const spot = m.place ? await m.place(G, id) : G.spot(G.me.x, G.me.z, G.me.head, 1); if (!spot) { G.toast(`No place for a ${f.name.toLowerCase()} near here`); return false; }
      if (Math.hypot(spot.x - G.me.x, spot.z - G.me.z) > 120) await G.goTo(spot.x, spot.z, spot.head, spot.y);
      const r = await build(id, spot); if (!r) return false; G.cam.yaw = r.head; await board(r); return true;
    } finally { busy = false; }
  };

  /* ---------- camera ---------- */
  const VIEWS = 3;                                                 // near, far, eyes
  function shoot(dt) {
    const c = G.cam, q = G.ride, me = G.me, k = MTL.reduceMotion ? 1 : null, ease = (r) => k ?? 1 - Math.exp(-dt * r);
    c.yaw += input.lookX; c.tilt = clamp(c.tilt - input.lookY, q && q.kind === 'air' ? -75 : -60, 50);
    c.idle = input.lookX || input.lookY || input.dragging ? 0 : c.idle + dt;
    if (input.hit('view')) { c.view = (c.view + 1) % VIEWS; G.emit('view', c.view); }
    const speed = Math.abs(q ? q.v : me.v);
    if (q ? speed > 1.5 && c.idle > 1.2 : speed > 1 && c.idle > 2.5) {   // the camera swings in behind when left alone
      const to = q ? q.head + (q.v < -1 ? 180 : 0) : me.head; c.yaw += turn(to - c.yaw) * ease(q ? 2.4 : Math.abs(turn(to - c.yaw)) > 120 ? 0 : .9); c.tilt += ((q?.cam?.tilt ?? -10) - c.tilt) * ease(1.5);
    }
    const eyes = c.view === 2, b = c.yaw * RAD, t = c.tilt * RAD, C = q?.cam || {}, h = q ? C.height ?? 1.6 : 1.55, pull = (q ? C.dist ?? 6 : 3.4) * (c.view === 1 ? 1.8 : 1), px = q ? q.x : me.x, py = q ? q.y : me.y, pz = q ? q.z : me.z;
    c.floorY = c.floorY === undefined || c.snap || Math.abs(py - c.floorY) > 8 || q ? py : c.floorY + (py - c.floorY) * ease(9);
    let x, y, z, roll = 0;
    if (eyes) {
      const at = q ? (q.eyeAt ? q.eyeAt() : [q.x, q.y + 1.5, q.z]) : [me.x + Math.sin(me.head * RAD) * .12, c.floorY + 1.62, me.z - Math.cos(me.head * RAD) * .12];
      [x, y, z] = at; roll = q ? (q.roll || 0) * .6 : 0; c.dist = .5;
    } else {
      const ax = px, ay = c.floorY + h, az = pz, dx = -Math.sin(b) * Math.cos(t), dy = -Math.sin(t), dz = Math.cos(b) * Math.cos(t);
      let far = pull; const low = !q || q.kind !== 'boat';
      if (low) for (let i = 1; i <= 10; i++) {                     // shorten the arm at walls and the ground
        const s = pull * i / 10, X = ax + dx * s, Y = ay + dy * s, Z = az + dz * s; if (world.wall(X, Z, .28, Y).d < .25) { far = Math.max(.5, s - pull / 10); break; }
      }
      c.dist = c.snap || far < c.dist ? (c.snap ? far : c.dist + (far - c.dist) * ease(18)) : c.dist + (far - c.dist) * ease(3.5);
      x = ax + dx * c.dist; y = ay + dy * c.dist; z = az + dz * c.dist;
      let over = 0; if (low) for (const v of ctx.layers.life?.game?.solid?.(x, z, .7, py) || []) over = Math.max(over, v.y + (v.size.H || 1.6) + .35 - y);   // over the roof of whoever queues behind
      c.over = c.snap ? over : (c.over || 0) + (Math.min(over, 4) - (c.over || 0)) * ease(over > (c.over || 0) ? 9 : 2); y += c.over;
      y = Math.max(y, Math.max(ctx.groundHeight(x, z), 0) + .35);
    }
    Object.assign(c, { x, y, z, snap: false }); const o = map.transform.centerOffset, fast = clamp((speed - 8) / 40, 0, 1);
    c.fov = (c.fov ?? 58) + ((eyes ? 66 : 58) + (MTL.reduceMotion ? 0 : fast * 12) - (c.fov ?? 58)) * ease(4);
    G.eye = { free: true, x, y, z, yaw: turn(c.yaw), tilt: c.tilt - (eyes ? 0 : Math.atan2(c.over || 0, c.dist + 2) / RAD), roll, fov: c.fov, near: eyes ? .12 : undefined, at: [px, py, pz], sx: root.dataset.shift ? o.x : 0 };
  }

  /* ---------- the hidden map follows, so live vehicles and boards are placed round the player ---------- */
  let shown = 0, synced = null, tick = 0;
  function sync(now) {
    const t = performance.now(); if (!now && t - shown < 700) return; shown = t;
    const alt = Math.max(0, G.cam.y - ctx.groundHeight(G.me.x, G.me.z)), [lng, lat] = geo.toLonLat(G.me.x, G.me.z); synced = { lng, lat };
    map.jumpTo({ center: [lng, lat], zoom: alt < 60 ? 18 : Math.max(14.4, 18 - Math.log2(alt / 60)), pitch: 60, bearing: turn(G.cam.yaw) }, { street: true });
  }
  G.elsewhere = () => { const c = map.getCenter(); return !!synced && (map.isEasing() || Math.abs(c.lng - synced.lng) > 4e-4 || Math.abs(c.lat - synced.lat) > 4e-4); };

  /* ---------- one step ---------- */
  function step(dt, dry = false) {
    G.dt = dt; const me = G.me;
    if (input.hit('escape')) G.emit('escape');
    if (!G.paused && world.ensure(me.x, me.z) !== true && !dry) G.waiting = true;
    else if (!G.paused) {
      G.waiting = false;
      if (input.hit('enter')) G.enter();
      if (input.hit('reset')) G.recover();
      const q = G.ride;
      if (q) { q.update(dt, input); Object.assign(me, { x: q.x, y: q.y, z: q.z, head: q.head, v: Math.abs(q.v) }); } else foot(dt);
      for (const l of G.left) l.idle?.(dt);
      if (!dry || !q) look();
    }
    ctx.player = { x: me.x, y: me.y, z: me.z, head: me.head, v: me.v, r: G.ride ? G.ride.size.W / 2 : .3, L: G.ride ? G.ride.size.L : .6, riding: !!G.ride, kind: G.ride ? G.ride.kind : 'foot', horn: input.horn && !!G.ride };
    if (++tick % 30 === 0) guide();
    for (const p of Object.values(parts)) if (p && p.update) try { p.update(dt); } catch (err) { if (!p.told) console.error('game part:', err); p.told = true; }
  }
  G.update = (_, dt) => { if (!G.on) return; input.read(); step(Math.min(dt, .05)); shoot(dt); sync(false); input.done(); };
  // unstuck: back on the nearest road, vehicle and all
  G.recover = async () => {
    const q = G.ride; if (q && q.recover) { q.recover(); return; }
    const s = G.spot(G.me.x, G.me.z, G.me.head, q ? q.size.W / 2 + .2 : .5); if (!s) return; const y = ctx.groundHeight(s.x, s.z) + .15;
    Object.assign(q || G.me, { x: s.x, z: s.z, y, head: s.head, v: 0 }); G.cam.yaw = s.head; G.cam.snap = true;
  };

  /* ---------- in and out of the game ---------- */
  G.start = async (x, z, head) => {
    for (let i = 0; i < 2; i++) await world.ensure(x, z, 600);
    const s = G.spot(x, z, head); if (!s) return false;
    Object.assign(G.me, { x: s.x, z: s.z, head: s.head, y: G.floor(s.x, s.z, 0, s.head), v: 0, vy: 0, air: false, state: 'idle', emote: null });
    Object.assign(G.cam, { yaw: s.head, tilt: -10, dist: 3.4, snap: true, idle: 0 }); G.on = true; root.hidden = pad.hidden = false; input.start();
    input.read(); shoot(0); sync(true); ctx.layers.street = { id: 'street', update: G.update };
    await Promise.all([part('character', 'makeCharacter'), part('hud', 'makeHud'), part('audio', 'makeAudio'), part('missions', 'makeMissions')]);
    G.emit('start'); return true;
  };
  G.stop = () => {
    if (!G.on) return; G.on = false; G.guide(null); G.marks = []; if (G.ride) { G.ride.dispose(); G.ride = null; } for (const l of G.left.splice(0)) l.dispose(); G.emit('stop'); input.stop();
    for (const k of Object.keys(parts)) { try { parts[k]?.dispose?.(); } catch (err) { console.error(`game ${k}:`, err); } delete parts[k]; }
    delete ctx.layers.street; ctx.player = ctx.playerLeft = null; G.eye = null; synced = null; root.hidden = pad.hidden = true;
  };
  /* tests: play `script` ([[seconds, { f, r, up, press: ['enter'] ... }], ...]) at 60 steps a second without drawing; a sample every `every` s */
  G.sim = async (script, every = .5) => {
    const out = []; let t = 0, next = 0; G.paused = true; await world.ensure(G.me.x, G.me.z, 400); G.paused = false; const live = G.on; G.on = false;
    for (const [secs, s] of script) {
      input.script(s);
      for (let i = 0; i < secs * 60; i++) {
        input.read(); step(1 / 60, true); shoot(1 / 60); input.done(); t += 1 / 60;
        if (t >= next) { const q = G.ride, o = q || G.me; next += every; out.push({ t: +t.toFixed(2), x: +o.x.toFixed(2), y: +o.y.toFixed(2), z: +o.z.toFixed(2), head: +turn(o.head).toFixed(1), v: +o.v.toFixed(2), state: q ? q.id : G.me.state, pitch: q && +(q.pitch || 0).toFixed(1), roll: q && +(q.roll || 0).toFixed(1) }); }
        if (i % 60 === 59) { const w = world.ensure(G.me.x, G.me.z, 400); if (w !== true) await w; }
        if (busy) await new Promise((r) => setTimeout(r, 30));
      }
    }
    input.script(null); G.on = live; sync(true); return out;
  };
  return G;
}
