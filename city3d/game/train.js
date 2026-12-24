import { service, track, clearTo, drive, platforms, platform } from './train.track.js';
import { rake } from './train.rake.js';

const RAD = Math.PI / 180;
function cab(route, s, o) {
  route.car(s, o); o.head = 90 - o.yaw / RAD; o.pitch /= RAD;
}

function beside(ctx, route, s, faces) {
  const p = {}, at = route.stops.find(t => Math.abs(t.s - s) <= 15 || (t.turn && Math.abs(t.s + route.length - s) <= 15));
  cab(route, s, p);
  const spot = at && platform(ctx, faces?.get(at.name), route.line, p);
  if (spot) return spot;
  const off = route.lift ? 2 : 2.6, x = p.x - Math.cos(p.head * RAD) * off, z = p.z - Math.sin(p.head * RAD) * off;
  const y = at && !faces ? ctx.groundHeight(x, z) + (route.lift ? route.lift + 1.05 : 1.15) : p.y - (route.lift ? .3 : .2);
  return { x, y, z, head: p.head };
}

export async function place(G, id) {
  const data = G.MTL.data?.(); if (!data?.tpls) return null;
  const metro = id === 'metro', faces = await platforms(G.ctx, metro);
  const choice = service(G.ctx, data, metro, G.me, null, faces, G.MTL.v3d?.lists?.train);
  if (!choice) return null;
  const route = track(G.ctx, data.net, choice), t = route.stops[route.start];
  return { ...beside(G.ctx, route, t.s + (t.turn ? route.length : 0), faces), route, faces };
}

export async function make(G, id, spot) {
  if (!spot?.route) spot = await place(G, id);
  let route = spot?.route;
  if (!route) return null;
  const model = rake(G.ctx, G.MTL.v3d, id, route);
  if (!model) { G.toast('Train models are still loading'); return null; }
  const metro = !!route.lift, L = route.step - .6, faces = spot.faces;
  const cam = metro ? { dist: 14, height: 4.6, tilt: -5 } : { dist: 18, height: 4.9, tilt: -12 };
  let s, next, end, signal, check, held, lastTask, lastMetres;
  const q = {
    id, name: G.fleet.find(f => f.id === id).name, kind: 'train', root: model.root, parts: model.parts,
    size: { L, W: metro ? 3.2 : 3.66, H: metro ? 3.9 : 4.15 }, roll: 0,
    seat: { x: L / 2 - 1.45, y: 2.07, z: .62, pose: 'stand', show: true },
    cam, rpm: 0, throttle: 0, skid: 0, lights: true, horn: false, keep: false,
    eyeAt() {
      // The windscreen is painted on the shell. Put the eye just through it.
      const b = q.head * RAD, h = q.pitch * RAD, dx = L / 2 + .08, z = q.seat.z, x = dx * Math.cos(h) - 2.76 * Math.sin(h);
      return [q.x + x * Math.sin(b) + z * Math.cos(b), q.y + dx * Math.sin(h) + 2.76 * Math.cos(h), q.z - x * Math.cos(b) + z * Math.sin(b)];
    },
    canExit: () => !q.v, whyNot: () => 'Stop the train first', exitSpot: () => beside(G.ctx, route, s, faces),
    update, recover: () => start(Math.max(0, next - 1)),
    dispose() { if (lastTask && !G.parts.missions?.now) G.emit('task', null); model.dispose(); },
  };
  function draw() { cab(route, s, q); model.draw(route, s); }
  function start(i) {
    const stop = route.stops[i];
    s = stop.s + (stop.turn ? route.length : 0); next = i + 1;
    end = route.stops.find((t, j) => j >= next && t.turn) || route.stops.at(-1);
    q.next = { name: route.stops[next].name, metres: route.stops[next].s - s };
    q.v = held = check = 0; draw(); G.cam.yaw = q.head; G.cam.snap = true;
  }
  function changeEnds() {
    if (end.turn) start(next);
    else {
      const data = G.MTL.data(), choice = service(G.ctx, data, metro, q, route, faces, G.MTL.v3d?.lists?.train);
      route = track(G.ctx, data.net, choice); start(0);
    }
    G.toast('Changed ends · ' + route.stops.at(-1).name);
  }
  function station(dt, f) {
    let t = route.stops[next], left = t.s - s;
    const stopped = !q.v && Math.abs(left) <= 10;
    if (stopped && lastPaid !== t) {
      lastPaid = t; G.pay(5, t.name);
      G.toast(`${t.name} · ${Math.abs(left).toFixed(1)} m from the mark · +₹5`, { kind: 'good' });
    }
    if (t === end && stopped) {
      held = f < -.5 ? held + dt : 0;
      if (held >= .65) changeEnds();
    } else if (left < -10 || stopped) next++;
    t = route.stops[next]; left = t.s - s;
    const turn = t === end && !q.v && left <= 10;
    if (q.next?.name !== t.name) q.next = { name: t.name };
    q.next.metres = left;
    if (G.parts.missions?.now) { lastTask = null; return; }
    const m = Math.round(left), title = turn ? t.name : 'Next stop · ' + t.name;
    if (lastTask === title && lastMetres === m) return;
    lastTask = title; lastMetres = m;
    const text = turn ? 'Hold brake to change ends' : m < 0 ? (-m) + ' m past the mark' : m + ' m to the mark';
    G.emit('task', { title, text, left: null });
  }
  let lastPaid;
  function update(dt, input) {
    const f = input.brake ? -1 : input.f || 0, v = q.v;
    q.horn = !!input.horn; if (input.hit?.('lights')) q.lights = !q.lights;
    if ((check -= dt) <= 0) { signal = clearTo(G.ctx, G.MTL.data(), route, s); check = .2; }
    const stop = Math.min(signal, end.s);
    q.v = drive(v, f, dt, route.limit(s), stop - s);
    if (q.v || v) { s = Math.max(s, Math.min(stop, s + (q.v + v) * dt / 2)); draw(); }
    q.throttle = q.v >= v && q.v > 0 ? Math.max(0, f) : 0; q.rpm = q.v / route.top;
    cam.tilt = G.cam.view === 2 ? -2 : metro ? -5 : -12;
    station(dt, f);
  }
  start(route.start);
  return q;
}
