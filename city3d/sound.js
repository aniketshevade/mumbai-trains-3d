/* The listener sits at the camera. The frame loop only passes us its position and clock.
   A slower timer follows the nearest rake and writes notes ahead on the audio clock. */
import { TILE, WORLD, MX0, MY0, toLocal, toLonLat } from './geo.js';
import { roadsOf } from './layers/roads.data.js';

const clamp = (x) => Math.max(0, Math.min(1, x)), rand = (a, b) => a + Math.random() * (b - a);
const near = (d, r) => 1 / (1 + (d / r) ** 2);
const NO_AUTO = toLocal(72.86, 19.047)[1];                // same limit as life.js
const FLOW = [1, .97, .88, .75, .62, .38, .42, .24, .18, .23];

// Run in the city's pool: it already has the decoded roads. Pieces can reach across tile edges.
export async function roadAt(root, x, z) {
  const u = x + MX0 * WORLD, v = z + MY0 * WORLD;
  let level = 0, dx = 0, dz = 0, cls = 9, one = false;
  for (let j = Math.floor((v - 400) / TILE); j <= (v + 400) / TILE; j++) {
    for (let i = Math.floor((u - 400) / TILE); i <= (u + 400) / TILE; i++) {
      const X = u - i * TILE, Z = v - j * TILE;
      for (const p of (await roadsOf(root, i, j)).pieces) {
        if (p.flags & 8 || !(FLOW[p.cls] > level)) continue;
        const a = p.pts;
        for (let k = 2; k < a.length; k += 2) {
          const ax = X - a[k - 2], az = Z - a[k - 1], ex = a[k] - a[k - 2], ez = a[k + 1] - a[k - 1];
          const l = ex * ex + ez * ez; if (!l) continue;
          const t = clamp((ax * ex + az * ez) / l), d = Math.sqrt((ax - t * ex) ** 2 + (az - t * ez) ** 2);
          const f = FLOW[p.cls] * near(Math.max(0, d - p.hw), 12 + FLOW[p.cls] * 30);
          if (f > level) { level = f; dx = ex / Math.sqrt(l); dz = ez / Math.sqrt(l); cls = p.cls; one = !!(p.flags & 1); }
        }
      }
    }
  }
  return { level, dx, dz, cls, one };
}

function places(ctx, ear) {
  let road = null, busy = false, rx = Infinity, rz = Infinity, retry = 0;
  const here = { market: 0, station: 0, water: 0, surf: 0, road: null };
  return (t) => {
    const { x, z, h } = ear, g = ctx.layers?.ground, spots = ctx.layers?.life?.spots;
    let market = 0, station = 0, water = 0, surf = 0;
    if (h < 450) {
      if (spots?.markets) for (const [a, b, r] of spots.markets) market = Math.max(market, clamp((r + 40 - Math.hypot(x - a, z - b)) / 100));
      if (spots?.stands) for (const [a, b] of spots.stands) station = Math.max(station, clamp((235 - Math.hypot(x - a, z - b)) / 140));
      // The shore field stops at 40 m on land. Probe outwards for a beach across the road,
      // and for enough open water behind it to raise a swell.
      const d = g?.water?.(x, z);
      if (Number.isFinite(d)) {
        water = d < 40 ? clamp(1 - Math.abs(d) / 165) : 0;
        for (let i = 0; i < 8; i++) {
          const a = Math.cos(i * Math.PI / 4), b = Math.sin(i * Math.PI / 4);
          const w = g.water(x + 85 * a, z + 85 * b);
          if (Number.isFinite(w) && d >= 0) water = Math.max(water, .68 * clamp((26 - w) / 46));
          const sea = g.water(x + 340 * a, z + 340 * b);
          if (Number.isFinite(sea)) surf = Math.max(surf, clamp((-sea - 90) / 190));
        }
      }
      if (!busy && ctx.asset && t >= retry && Math.hypot(x - rx, z - rz) > 6) {
        busy = true;
        const job = ctx.pool?.run
          ? ctx.pool.run(new URL(import.meta.url), 'roadAt', [new URL(ctx.asset(''), location.href).href, x, z])
          : roadAt(ctx.asset, x, z);
        job.then((r) => { road = r; rx = x; rz = z; }, () => { retry = t + 5; }).finally(() => { busy = false; });
      }
    }
    here.market = market; here.station = station; here.water = water; here.surf = surf * water;
    here.road = h < 450 && Math.hypot(x - rx, z - rz) < 50 ? road : null;
    return here;
  };
}

/* ---------- instruments: fixed voices, even for the short taps ---------- */
function mixer(ac) {
  const nodes = [], sources = [];
  function plug(node, out) { nodes.push(node); node.connect(out); return node; }
  function gain(out, value = 0) { const g = plug(ac.createGain(), out); g.gain.value = value; return g; }
  function pan(out, side = 0) { const p = plug(ac.createStereoPanner(), out); p.pan.value = side; return p; }
  // Unity to .35, then a soft knee. A compressor's attack alone lets peaks through.
  const limit = plug(ac.createWaveShaper(), ac.destination), curve = new Float32Array(4097);
  for (let i = 0; i < curve.length; i++) {
    const x = i / 2048 - 1, d = Math.abs(x) - .35;
    curve[i] = d < 0 ? x : Math.sign(x) * (.35 + .15 * Math.tanh(d / .15));
  }
  limit.curve = curve;
  const master = gain(limit), volume = gain(master, 1), mix = gain(volume, 1);
  const noise = ac.createBuffer(1, 31 * 16000, 16000), data = noise.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = rand(-1, 1);
  const room = plug(ac.createConvolver(), gain(volume, .19)), ir = ac.createBuffer(2, Math.floor(ac.sampleRate * .92), ac.sampleRate);
  for (let c = 0; c < 2; c++) {
    const a = ir.getChannelData(c);
    for (let i = Math.floor(ac.sampleRate * .021); i < a.length; i++) a[i] = rand(-1, 1) * Math.exp(-7 * i / a.length);
  }
  room.buffer = ir; mix.connect(room);
  const wave = (...v) => ac.createPeriodicWave(new Float32Array(v.length + 1), new Float32Array([0, ...v]));
  function tone(out, hz, shape) {
    const g = gain(out), s = plug(ac.createOscillator(), g);
    if (shape) s.setPeriodicWave(shape);
    s.frequency.value = hz; sources.push(s); s.start();
    return { level: g.gain, pitch: s.frequency, source: s };
  }
  function band(out, hz, q) {
    const g = gain(out), f = plug(ac.createBiquadFilter(), g), s = plug(ac.createBufferSource(), f);
    f.type = 'bandpass'; f.frequency.value = hz; f.Q.value = q;
    s.buffer = noise; s.loop = true; sources.push(s); s.start(0, rand(0, 30));
    return { level: g.gain, pitch: f.frequency };
  }
  function close() {
    for (const s of sources) s.stop();
    for (const n of nodes) n.disconnect();
    ac.close();
  }
  return { mix, master: master.gain, volume: volume.gain, wave, tone, band, gain, pan, close };
}
const ease = (p, v, t, tau = .18) => p.setTargetAtTime(v, t, tau);
function note(p, t, amp, attack, hold, tail) {
  p.setValueAtTime(0, t);
  p.linearRampToValueAtTime(amp, t += attack);
  if (hold) p.linearRampToValueAtTime(.9 * amp, t += hold);
  p.exponentialRampToValueAtTime(.001 * amp, t += tail);
  p.linearRampToValueAtTime(0, t + .004);
}
function bend(p, t, a, b, c, length) {
  p.setValueAtTime(a, t);
  p.linearRampToValueAtTime(b, t + length * .3);
  p.linearRampToValueAtTime(c, t + length);
}

/* ---------- local trains ---------- */
function railway(m, ear, ctx) {
  const side = m.pan(m.mix), train = m.gain(side), roll = m.band(train, 215, .8);
  const motor = m.tone(train, 90, m.wave(1, .33, .08, .19, .04, .07)), brake = m.tone(train, 1240);
  const steel = m.band(train, 1720, 1.7), knock = m.tone(train, 143, m.wave(1, .48, .12, .21));
  const brass = m.wave(.8, 1, .46, .33, .24, .13, .06), low = m.tone(train, 247, brass), high = m.tone(train, 311, brass);
  let key, last, stamp, speed = 0, slowing = 0, horn = rand(6, 19), phase = 0, cursor = 0;
  return (t, place) => {
    const map = globalThis.window?.MTL, cars = map?.v3d?.lists?.train;
    let car = null, best = 520 ** 2, dx = 0, dz = 0;
    if (cars?.length && ear.h < 520) {
      const [lon, lat] = toLonLat(ear.x, ear.z);
      for (const c of cars) {
        if (c?.ref == null || c.y || !c.v || c.v.startsWith('ld_') || c.v.startsWith('metro')) continue;
        const x = (c.lon - lon) * 105200, z = (lat - c.lat) * 111320, d = x * x + z * z;
        if (d < best) { best = d; dx = x; dz = z; car = c; }
      }
    }
    if (!car) { ease(train.gain, 0, t); key = null; return; }
    const pos = ctx.layers?.vehicles?.height?.(ctx, car);
    const dy = pos && Number.isFinite(pos[1] - ear.y) ? pos[1] + 1.5 - ear.y : ear.h - 1.5;
    const d = Math.sqrt(best + dy * dy);
    ease(side.pan, .92 * (dx * ear.rightX + dz * ear.rightZ) / (d + 10), t, .09);
    ease(train.gain, near(d, 68), t, .12);

    // Measure route distance, not screen motion: the closest car changes every 20.5 m.
    const list = map.data?.()?.running, sec = ear.sec;
    if (key !== car.ref) { key = car.ref; last = null; speed = slowing = 0; phase = 0; }
    const dt = (sec - stamp + 86400) % 86400;
    if (!last || (list !== last && dt >= .24)) {
      const row = list?.find((r) => r.key === key), km = row?.loc?.km;
      const prev = last?.find((r) => r.key === key)?.loc?.km;
      const v = 1000 * Math.abs(km - prev) / dt;
      if (Number.isFinite(v) && v <= 40 && dt < 90) {
        slowing = clamp((speed - v) / dt); speed = v;
      } else speed = slowing = 0;
      stamp = sec; last = list;
    }
    if (map.speed?.() === 0) { speed = 0; last = null; }
    const moving = clamp(speed / 4), run = clamp(speed / 28);
    ease(motor.pitch, 78 + 16 * speed, t, .12); ease(motor.level, moving * (.022 + .025 * run), t);
    ease(roll.level, moving * (.14 + .36 * run), t);
    ease(brake.pitch, 1100 + speed * 22 + 19 * Math.sin(t * 23), t, .045);
    ease(brake.level, .016 * place.station * slowing * moving * clamp(1 - speed / 16), t);
    if (speed < .6) { cursor = 0; return; }

    // Two axles 2.4 m apart over nominal 13 m rail lengths. Carry distance through speed changes.
    cursor = Math.max(cursor, t + .008);
    const end = t + .18;
    while (cursor < end) {
      const gap = (phase < 2.4 ? 2.4 : 13) - phase, step = speed * (end - cursor);
      if (step < gap) { phase += step; cursor = end; break; }
      cursor += gap / speed; phase = phase < 2.4 ? 2.4 : 0;
      const a = rand(.66, 1) * (.36 + .64 * run) * (phase ? .72 : 1);
      note(steel.level, cursor, .63 * a, .002, 0, .046);
      note(knock.level, cursor, .15 * a, .003, 0, .05);
    }
    if (t > horn && speed > 3 && d < 230) {
      const len = rand(.34, .93);
      note(low.level, t + .02, .081, .065, len, .36);
      note(high.level, t + .09, .067, .055, len * .8, .3);
      horn = t + rand(26, 73);
    }
  };
}

/* ---------- street ---------- */
function street(m, ear) {
  const bus = m.gain(m.mix), tyres = m.band(bus, 520, .54), moving = m.pan(bus);
  const car = m.wave(.8, 1, .4, .17, .09), bike = m.wave(.6, .98, .38, .6, .2, .32, .18, .1);
  // The auto fires in distinct pulses, with most of its energy above the fundamental.
  const auto = m.wave(.15, .35, .68, 1, .85, .55, .4, .34, .46, .39, .27, .19, .08);
  const engine = m.tone(moving, 80, car), hiss = m.band(moving, 960, .7);
  const side = m.pan(bus), tap = m.tone(side, 370, m.wave(1, .5, .21, .08));
  let pass = 0, horn = rand(1, 6), wash = 0;
  return (t, road, hour) => {
    const peak = Math.max(near(hour - 9, 1.6), near(hour - 18.7, 2));
    const flow = .16 + .57 * clamp(Math.min(hour - 4, 24 - hour) / 3) + .27 * peak;
    const level = (road?.level || 0) * near(ear.h, 60) * flow;
    ease(bus.gain, level, t, .29);
    if (t >= wash) {
      ease(tyres.level, rand(.18, .27), t, .63); ease(tyres.pitch, rand(390, 690), t, .82);
      wash = t + rand(1, 3);
    }
    if (level < .08) return;
    const axis = road.dx * ear.rightX + road.dz * ear.rightZ;
    if (t > pass) {
      const kind = road.cls < 2 ? 0 : Math.random(), rick = kind > .69 && ear.z < NO_AUTO;
      const f = rick ? rand(21, 33) : kind > .38 ? rand(95, 157) : rand(48, 78);
      engine.source.setPeriodicWave(rick ? auto : kind > .38 ? bike : car);
      const v = rand(7, 13) + Math.max(0, 4 - road.cls) * 2, mid = t + 1.42;
      const dir = road.one || Math.random() < .5 ? 1 : -1, offset = rand(3, 9);
      // Radial speed reverses at the listener. Pan and pitch follow the same pass.
      for (let i = -7; i <= 7; i++) {
        const s = i * .2 * v, d = Math.hypot(s, offset), at = mid + i * .2;
        const pan = (axis * s + (road.dz * ear.rightX - road.dx * ear.rightZ) * offset) / d;
        const a = offset / d * clamp((7 - Math.abs(i)) * .5);
        moving.pan.linearRampToValueAtTime(.89 * dir * pan, at);
        engine.pitch.linearRampToValueAtTime(f * 343 / (343 + v * s / d), at);
        engine.level.linearRampToValueAtTime(.118 * a, at);
        hiss.level.linearRampToValueAtTime(.26 * a, at);
      }
      pass = t + 2.85 + rand(.18, 2.5) / level;
    }
    if (t > horn) {
      const f = rand(304, 477), len = rand(.05, .15), a = rand(.042, .086);
      side.pan.setValueAtTime(rand(-.85, .85), t);
      bend(tap.pitch, t, f * .95, f, f * .99, len);
      note(tap.level, t + .01, a, .018, len, .092);
      if (Math.random() < .35) note(tap.level, t + len + .19, a * .86, .016, len * .7, .08);
      horn = t + rand(2.4, 8.2) / level;
    }
  };
}

/* ---------- air, shore and voices ---------- */
function outside(m) {
  const wind = m.band(m.pan(m.mix, -.16), 310, .64), city = m.band(m.mix, 107, 1.1);
  const shore = m.gain(m.pan(m.mix, .24)), surf = m.band(shore, 280, .49), crowd = m.gain(m.mix);
  const voices = m.band(m.pan(crowd, -.36), 460, 3), answer = m.band(m.pan(crowd, .42), 820, 4);
  const talk = m.tone(crowd, 156, m.wave(.55, 1, .86, .56, .24, .11, .04, .11));
  let swell = 0, word = 0, gust = 0;
  return (t, place, h, day) => {
    if (t >= gust) {
      ease(wind.pitch, rand(165, 480), t, rand(.8, 2)); gust = t + rand(1, 6);
    }
    ease(wind.level, .026 + .24 * h / (h + 460), t, .55);
    ease(city.level, (.19 + .10 * day) * near(h, 2400), t, .6);
    if (t >= swell) {
      const rise = rand(1.2, 3), fall = rand(2, 5);
      surf.pitch.linearRampToValueAtTime(rand(920, 1560), t + rise);
      surf.pitch.linearRampToValueAtTime(280, t + rise + fall);
      surf.level.linearRampToValueAtTime(rand(.34, .49), t + rise);
      surf.level.linearRampToValueAtTime(.14, t + rise + fall);
      swell = t + rise + fall + rand(.1, 1.9);
    }
    ease(shore.gain, place.surf * near(h, 105), t, .4);
    const people = Math.max(place.market, place.station) * day * near(h, 42);
    ease(crowd.gain, people, t, .37);
    if (people > .02 && t > word) {
      ease(voices.level, rand(.11, .26), t, .11); ease(answer.level, rand(.07, .16), t, .13);
      ease(voices.pitch, rand(270, 590), t, .11); ease(answer.pitch, rand(620, 1050), t, .1);
      const f = rand(113, 218), len = rand(.09, .26);
      bend(talk.pitch, t, f, f * rand(.95, 1.19), f * .92, len);
      note(talk.level, t, rand(.008, .021), .04, len * .3, len);
      word = t + len * 1.4 + rand(.09, .48);
    }
  };
}

function calls(m) {
  const local = m.gain(m.mix), side = m.pan(local), voice = m.tone(side, 500), rasp = m.band(side, 930, 2);
  const nasal = m.wave(.45, .95, .6, .31, .21, .14, .25), clear = m.wave(1, .16, .035);
  const cricket = m.tone(m.pan(local, -.38), 3970);
  const bell = m.pan(local, .42), modes = [427, 847, 1170, 1812].map((f) => m.tone(bell, f));
  let next = 2, chirp = 0, strike = rand(38, 133);
  return (t, place, h, hour, day) => {
    ease(local.gain, near(h, 97), t, .32);
    if (h > 280) return;
    if (t > chirp && day < .5) {
      const n = Math.floor(rand(3, 8)), gap = rand(.058, .092);
      cricket.pitch.setValueAtTime(rand(3620, 4340), t);
      for (let i = 0; i < n; i++) note(cricket.level, t + i * gap, .005 * (1 - day), .011, .009, .031);
      chirp = t + n * gap + rand(.16, 1.18);
    }
    if (t > next) {
      const dawn = hour > 5.3 && hour < 7.7, birds = Math.max(place.water, place.market);
      const koel = dawn && Math.random() < .76, dog = !koel && day < .35;
      if (koel || dog || birds * day > .16) {
        const gull = !dog && !koel && Math.random() < .62 * place.water;
        const f = koel ? rand(468, 550) : dog ? rand(148, 211) : gull ? rand(750, 940) : rand(375, 465);
        const n = Math.floor(rand(1.6, 3.9)), len = koel ? .53 : dog ? .21 : gull ? .44 : .32;
        side.pan.setValueAtTime(rand(-.8, .8), t); voice.source.setPeriodicWave(koel || gull ? clear : nasal);
        for (let i = 0; i < n; i++) {
          const at = t + .02 + i * (len + .24), pitch = f * (1 + i * .034), a = rand(.017, .032) * (dog ? .55 : koel ? 1 : birds * day);
          bend(voice.pitch, at, pitch * .89, pitch * (dog ? 1.41 : 1.08), pitch * (koel ? 1.63 : gull ? .68 : .81), len);
          note(voice.level, at, a, len * .2, len * .48, len * .52);
          if (!koel) note(rasp.level, at, a * (gull ? 1 : 4), .027, len * .43, len * .53);
        }
        next = t + (dog ? rand(15, 49) : rand(5, 18));
      }
    }
    if (t > strike && day > .5 && (place.market || place.road?.level > .24)) {
      modes.forEach((v, i) => note(v.level, t + .01, .031 / (i + 1), .006, 0, 5.6 - i * 1.35));
      strike = t + rand(105, 310);
    }
  };
}

/* ---------- monsoon: hiss of the drops, patter on roofs, thunder ---------- */
function monsoon(m) {
  const out = m.gain(m.mix, 1), hiss = m.band(out, 5200, .5), patter = m.band(out, 1150, .7), rumble = m.band(out, 62, .8), crack = m.band(out, 240, .6);
  return {
    rain(t, amount, h) { const a = amount * near(h, 380); ease(hiss.level, .05 * a, t, .5); ease(patter.level, .06 * a, t, .5); },
    thunder(t, wait, strength) { note(rumble.level, t + wait, .8 * strength, .35, 1.6, 4.2); note(crack.level, t + wait, .13 * strength, .09, .3, 1.9); },
  };
}

export function makeSound({ ctx }) {
  const ear = { x: 0, z: 0, y: 0, h: 0, sec: 43200, day: 1, rightX: 1, rightZ: 0 };
  const doc = globalThis.document;
  let ac, mix, storm, tick, timer, stop, playing = false, disposed = false, volume = 1;
  function update(dt) {
    if (!playing) return;
    const v = ctx.view, p = ctx.camera?.position || v?.target, b = Number.isFinite(v?.bearing) ? v.bearing * Math.PI / 180 : 0;
    ear.x = Number.isFinite(p?.x) ? p.x : 0; ear.z = Number.isFinite(p?.z) ? p.z : 0;
    ear.y = p?.y; ear.h = Number.isFinite(v?.alt) ? Math.max(0, v.alt) : 0;
    ear.rightX = Math.cos(b); ear.rightZ = Math.sin(b);
    ear.sec = Number.isFinite(ctx.time?.sec) ? ctx.time.sec : 43200;
    ear.day = Number.isFinite(ctx.time?.dark) ? 1 - clamp(ctx.time.dark) : 1;
  }
  function setup() {
    mix = mixer(ac); mix.volume.value = volume;
    const look = places(ctx, ear), air = outside(mix), road = street(mix, ear), rail = railway(mix, ear, ctx), birds = calls(mix); storm = monsoon(mix);
    let place, check = 0;
    tick = () => {
      const t = ac.currentTime, hour = ear.sec / 3600;
      if (t >= check) { place = look(t); check = t + .24; }
      air(t, place, ear.h, ear.day); road(t, place.road, hour); rail(t, place); birds(t, place, ear.h, hour, ear.day);
      storm.rain(t, ctx.layers?.rain?.amount || 0, ear.h);
    };
    doc?.addEventListener('visibilitychange', sync);
  }
  function sync() {
    clearInterval(timer); clearTimeout(stop);
    const audible = playing && !doc?.hidden, p = mix.master, t = ac.currentTime;
    if (p.cancelAndHoldAtTime) p.cancelAndHoldAtTime(t);
    else { const level = p.value; p.cancelScheduledValues(t); p.setValueAtTime(level, t); }
    p.linearRampToValueAtTime(audible ? 1 : 0, t + .4);
    if (audible) {
      ac.resume(); update(0); tick(); timer = setInterval(tick, 65);
    } else {
      const finish = () => {
        if (disposed) { mix.close(); mix = tick = ac = null; }
        else ac.suspend();
      };
      if (ac.state === 'suspended') finish();
      else stop = setTimeout(finish, 430);
    }
  }
  function on() {
    if (disposed || playing) return;
    if (!ac) {
      const Audio = globalThis.AudioContext || globalThis.webkitAudioContext;
      if (!Audio) return;
      ac = new Audio(); setup();
    }
    playing = true; sync();
  }
  function thunder(wait, strength) { if (playing && storm) storm.thunder(ac.currentTime, wait, strength); }
  function off() { if (playing) { playing = false; sync(); } }
  function setVolume(v) {
    if (!Number.isFinite(v)) return;
    volume = clamp(v);
    if (mix) ease(mix.volume, volume, ac.currentTime, .04);
  }
  function dispose() {
    if (disposed) return;
    disposed = true; playing = false;
    doc?.removeEventListener('visibilitychange', sync);
    if (ac) sync();
  }
  return { on, off, thunder, get playing() { return playing; }, update, setVolume, dispose };
}
