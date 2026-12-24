/* Things to do: tiffins to carry, fares to drive, a drive and a boat run against the clock, rings to fly through, and the
   city's thirty places to photograph. Nobody is hurt, nothing is lost: a job that runs out of time can be started again. */
const RAD = Math.PI / 180, dist = (a, b, c, d) => Math.hypot(a - c, b - d);
const PLACE = {                                                    // [lat, lon]; points on a road are moved to its kerb once the street there is loaded
  churchgate: [18.9353, 72.8273], fountain: [18.9326, 72.8316], ballard: [18.9366, 72.8405], nariman: [18.9262, 72.8228], cuffe: [18.9140, 72.8208], colaba: [18.9185, 72.8296],
  marine0: [18.9296, 72.8230], marine1: [18.9331, 72.8234], marine2: [18.9400, 72.8240], marine3: [18.9472, 72.8209], marine4: [18.9525, 72.8165],
};
const FARES = ['Churchgate station', 'the Gateway', 'Crawford Market', 'Marine Drive', 'CSMT', 'Kala Ghoda', 'Girgaon Chowpatty', 'Haji Ali', 'Shivaji Park', 'Siddhivinayak', 'Juhu beach'];
const FARE_AT = [[18.9353, 72.8273], [18.9226, 72.8338], [18.9475, 72.8342], [18.9331, 72.8234], [18.9396, 72.8350], [18.9285, 72.8322], [18.9540, 72.8150], [18.9800, 72.8110], [19.0270, 72.8380], [19.0170, 72.8300], [19.1020, 72.8270]];

const JOBS = [
  { id: 'tiffin', title: 'Tiffin run', text: 'Pick up three dabbas at Churchgate and have them on the desks before lunch. Any ride will do.', pay: 240, tag: 'T', at: 'churchgate', time: 420,
    stops: [{ at: 'churchgate', say: 'Pick up the dabbas at Churchgate', got: 'Three dabbas on board' }, { at: 'fountain', say: 'First dabba: Flora Fountain', got: 'Delivered, still warm' }, { at: 'ballard', say: 'Second dabba: Ballard Estate', got: 'Delivered' }, { at: 'nariman', say: 'Last dabba: Nariman Point', got: 'All three delivered' }] },
  { id: 'fare', title: 'Kaali-peeli shift', text: 'Drive a taxi, an auto or a cab: pick up a passenger nearby and take them where they want to go. Smooth driving gets a tip.', pay: 0, tag: 'F', needs: ['taxi', 'auto', 'cab'], bring: 'taxi', fare: true },
  { id: 'necklace', title: "Queen's Necklace", text: 'Nariman Point to Chowpatty along Marine Drive, against the clock.', pay: 180, tag: 'Q', at: 'marine0', time: 200, needs: 'road', bring: 'moto', drive: true,
    stops: ['marine0', 'marine1', 'marine2', 'marine3', 'marine4'].map((at, i) => ({ at, say: i ? 'Keep to the seafront' : 'Line up at Nariman Point', got: i === 4 ? 'Chowpatty!' : null })), clockFrom: 1 },
  { id: 'rings', title: 'Skyline rings', text: 'A helicopter tour over the bay: fly through every ring.', pay: 320, tag: 'H', at: 'marine1', needs: ['heli', 'plane'], bring: 'heli', air: true, time: 360,
    rings: [[18.9330, 72.8205, 60], [18.9430, 72.8165, 90], [18.9520, 72.8085, 110], [18.9420, 72.7980, 140], [18.9270, 72.8080, 120], [18.9180, 72.8160, 100], [18.9120, 72.8290, 110], [18.9200, 72.8385, 80]] },
  { id: 'harbour', title: 'Harbour run', text: 'Round the buoys off the Gateway in a boat, as fast as you like.', pay: 220, tag: 'B', needs: 'boat', bring: 'speedboat', time: 300, water: true, latlon: [18.9213, 72.8372],
    rings: [[18.9200, 72.8400, 0], [18.9160, 72.8430, 0], [18.9190, 72.8490, 0], [18.9250, 72.8500, 0], [18.9270, 72.8440, 0], [18.9225, 72.8395, 0]] },
];

export async function makeMissions(G) {
  const { ctx, THREE, MTL } = G, geo = ctx.geo, undo = [], xz = (p) => geo.toLocal(p[1], p[0]);
  const places = await fetch(ctx.asset('data/landmarks.json')).then((r) => r.json()).catch((e) => { console.error('game places:', e); return []; });
  const spots = places.map((p) => { const [x, z] = geo.toLocal(p.lon, p.lat); return { ...p, x, z, r: Math.max(90, (p.clear || []).reduce((m, c) => Math.max(m, c[2] + 70), 0)) }; });
  if (!Array.isArray(G.save.found)) G.save.found = []; G.save.done ||= {};

  /* ---------- the marks one can see: a ring of light on the ground, or rings in the air ---------- */
  const group = new THREE.Group(); group.name = 'game-marks'; ctx.scene.add(group);
  const beam = new THREE.CylinderGeometry(1, 1, 1, 40, 1, true).translate(0, .5, 0), hoop = new THREE.TorusGeometry(1, .055, 10, 48);
  const glow = (color, top) => new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.NormalBlending, uniforms: { c: { value: new THREE.Color(color) }, a: { value: 1 } },
    vertexShader: 'varying float h; void main() { h = position.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `varying float h; uniform vec3 c; uniform float a; void main() { float k = ${top ? 'pow(1.0 - h, 2.0) * .62 + step(h, .035) * .3' : '.92'}; gl_FragColor = vec4(c, k * a); }` });
  const matGround = glow('#ffd100', true), matNow = glow('#ffd100', false), matNext = glow('#f3f1ea', false); matNext.uniforms.a.value = .45;
  const post = new THREE.Mesh(beam, matGround); post.visible = false; post.frustumCulled = false; group.add(post);
  const hoops = [0, 1].map((i) => { const m = new THREE.Mesh(hoop, i ? matNext : matNow); m.visible = false; group.add(m); return m; });

  let job = null, spin = 0, second = 0, smooth = 0, snaps = 0;
  const wrongRide = (j) => { const q = G.ride; if (!j.needs) return false; return !q || (Array.isArray(j.needs) ? !j.needs.includes(q.id) : q.kind !== j.needs); };
  const RIDE = { fare: 'Get into a taxi, an auto or a cab', necklace: 'Get on a bike or into a car', rings: 'Get into the helicopter', harbour: 'Get into a boat' };

  function marks() {
    const m = [];
    if (job) { if (!job.target) return void (G.marks = m); m.push({ x: job.target.x, z: job.target.z, color: '#ffd100', size: 8, label: job.def.tag }); } else {
      for (const j of JOBS) { const p = start(j); if (p) m.push({ x: p[0], z: p[1], color: '#ffd100', size: 8, label: j.tag, edge: false }); }
      for (const s of spots) m.push({ x: s.x, z: s.z, color: G.save.found.includes(s.id) ? '#7fcf9b' : '#ffffff', size: 5, edge: false });
    }
    G.marks = m;
  }
  const start = (j) => (j.at ? xz(PLACE[j.at]) : j.latlon ? xz(j.latlon) : null);

  /* ---------- a job ---------- */
  // where on the road a stop is: a drive keeps to the wide carriageway that runs its way
  function kerb(i, x, z) {
    const d = job.def; if (!d.drive) return G.spot(x, z, G.me.head, 1, 200);
    const k = Math.min(i, job.stops.length - 2), a = xz(PLACE[job.stops[k].at]), b = xz(PLACE[job.stops[k + 1].at]), way = Math.atan2(b[0] - a[0], a[1] - b[1]) / RAD;
    return G.spot(x, z, way, 1, 200, (h, yaw) => (h.cls === undefined || h.cls <= 3) && Math.cos((yaw - way) * RAD) > .5);
  }
  function aim() {                                                 // the next thing to reach
    const d = job.def, i = job.i; job.snapped = true;
    if (d.rings) { const r = d.rings[i], [x, z] = xz(r); job.target = { x, z, y: r[2], r: d.water ? 16 : 17 }; G.guide(null); } else {
      const s = job.stops[i], [x, z] = s.at ? xz(PLACE[s.at]) : xz(s.p); job.target = { x, z, y: null, r: d.drive ? 13 : 7 }; job.snapped = false; G.guide(x, z, 'job');
    }
    job.near = null; marks(); tell();
  }
  function tell() {
    if (!job) { G.emit('task', null); return; } const d = job.def, bad = wrongRide(d), s = job.stops && job.stops[job.i], n = d.rings ? d.rings.length : job.stops.length;
    G.emit('task', { title: d.title, text: bad ? RIDE[d.id] : d.rings ? (d.water ? 'Go through the next gate' : 'Fly through the yellow ring') : s.say, left: job.clock ? Math.max(0, job.left) : null, done: job.i, of: n > 2 ? n : 0 });
  }
  function pickFare() {
    const near = FARE_AT.map((p, i) => [i, dist(...xz(p), G.me.x, G.me.z)]).filter((q) => q[1] > 700).sort((a, b) => a[1] - b[1]), n = (G.save.done.fare || 0) + new Date().getMinutes();
    const to = near[n % Math.min(4, near.length)][0], a = (n * 137.5) * RAD, from = [G.me.x + Math.sin(a) * 160, G.me.z - Math.cos(a) * 160], ll = geo.toLonLat(from[0], from[1]);
    job.stops = [{ p: [ll[1], ll[0]], say: 'Pick up your passenger', got: `“${FARES[to]}, please”`, stand: true }, { p: FARE_AT[to], say: `Drive to ${FARES[to]}`, got: 'Here we are', stand: true }]; smooth = 0;
  }
  async function begin(id) {
    if (id === 'album') { const s = nextPlace(); if (s) { G.guide(s.x, s.z, 'pin'); G.toast(`On the map: ${s.name}`); } else G.toast('Every place photographed', { kind: 'good' }); return; }
    const def = JOBS.find((j) => j.id === id); if (!def) return; if (job) stop();
    job = { def, i: 0, clock: false, left: def.time || 0, t: 0, stops: def.stops || null, target: null };
    if (def.fare) pickFare(); const mine = job; aim(); G.emit('mission', { id, state: 'start' });
    if (def.bring && wrongRide(def)) {                             // the job brings its ride, close to where it begins
      const p = start(def); if (p && dist(p[0], p[1], G.me.x, G.me.z) > (def.drive ? 40 : 400)) { if (G.ride && !G.leave()) G.leave(true); await G.goTo(p[0], p[1]); const s = def.drive && job === mine && kerb(0, p[0], p[1]); if (s) await G.goTo(s.x, s.z, s.head); }
      if (job === mine && def.rings) G.me.head = Math.atan2(job.target.x - G.me.x, G.me.z - job.target.z) / RAD;   // facing the first ring
      if (job === mine) await G.call(def.bring); if (job === mine) { if (def.fare) pickFare(); aim(); }
    } else if (start(def) && dist(...start(def), G.me.x, G.me.z) > 2500) { const p = start(def); if (!G.ride) await G.goTo(p[0], p[1]); }
    if (job === mine) { job.clock = !!def.time && !def.clockFrom; tell(); }
  }
  function stop() { if (!job) return; const id = job.def.id; job = null; post.visible = hoops[0].visible = hoops[1].visible = false; G.guide(null); G.emit('task', null); G.emit('mission', { id, state: 'stop' }); marks(); }
  function finish(won) {
    const d = job.def, t = job.t, left = Math.max(0, job.left), again = d.id; let pay = 0; const rows = [];
    if (won) {
      const km = job.metres / 1000, auto = G.ride && G.ride.id === 'auto', fair = d.fare ? Math.round((auto ? 26 : 31) + Math.max(0, km - 1.5) * (auto ? 17.14 : 20.66)) : d.pay, extra = d.fare ? (smooth < 2 ? 20 : 0) : Math.round(left / 5) * 2;   // Mumbai's meter of February 2025: a least fare for 1.5 km, then by the kilometre
      pay = fair + extra; rows.push(['Time', `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`]); if (d.fare) rows.push(['Distance', `${km.toFixed(1)} km`], ['Fare', `₹${fair}`], [extra ? 'Tip for a smooth ride' : 'Bumps on the way', extra ? `₹${extra}` : String(smooth)]); else if (extra) rows.push(['Time bonus', `₹${extra}`]);
      const best = G.save.best ||= {}; if (!d.fare && (!best[d.id] || t < best[d.id])) { best[d.id] = Math.round(t); rows.push(['Best time', 'yours, just now']); }
      G.save.done[d.id] = (G.save.done[d.id] || 0) + 1; G.pay(pay, d.title); G.store();
    }
    const riding = !!G.ride; stop(); G.emit('mission', { id: again, state: won ? 'won' : 'late' });
    if (won && riding && d.fare) G.toast(`₹${pay} for the ride`, { kind: 'good' });   // a shift goes on; no card in the way while driving
    else G.emit('card', { title: won ? d.title : 'Out of time', text: won ? '' : 'No harm done. The city will wait for another go.', rows, pay, again });
  }
  function reached() {
    const d = job.def, s = job.stops && job.stops[job.i], n = d.rings ? d.rings.length : job.stops.length; if (s && s.got) G.toast(s.got, { kind: 'good' });
    G.emit('checkpoint', { i: job.i, of: n }); if (d.fare && job.i === 0) { job.metres = 0; job.t = 0; } job.i++; if (d.clockFrom && job.i >= d.clockFrom) job.clock = true; if (job.i >= n) finish(true); else aim();
  }
  undo.push(G.listen('ride', () => { if (job) tell(); }), G.listen('bump', (k) => { if (job && k > .25) smooth++; }), G.listen('start', marks), G.listen('stop', () => { stop(); }));

  /* ---------- places: come close on foot or by any ride and the picture is taken ---------- */
  function places_() {
    const me = G.me; for (const s of spots) if (!G.save.found.includes(s.id) && dist(s.x, s.z, me.x, me.z) < s.r) {
      G.save.found.push(s.id); G.pay(25, s.name); G.toast(`${s.name}: photo ${G.save.found.length} of ${spots.length}, ₹25`, { kind: 'good' }); G.emit('photo', s); if (!job) marks(); break;
    }
  }

  const nextPlace = () => spots.filter((s) => !G.save.found.includes(s.id)).sort((a, b) => dist(a.x, a.z, G.me.x, G.me.z) - dist(b.x, b.z, G.me.x, G.me.z))[0];

  const last = { x: 0, z: 0 }, tmp = { x: 0, z: 0 };
  marks();
  return {
    get now() { return job ? job.def.id : null; }, target: () => job && job.target, start: begin, stop, spots,
    list: () => [...JOBS.map((j) => { const p = start(j); return { id: j.id, title: j.title, text: j.text, x: p ? p[0] : undefined, z: p ? p[1] : undefined, pay: j.pay, done: !!G.save.done[j.id] }; }),
      { id: 'album', title: 'City album', text: `${G.save.found.length} of ${spots.length} places photographed. Go near one and the picture is taken; this shows the way to the next.`, pay: 25, x: nextPlace()?.x, z: nextPlace()?.z }],
    update(dt) {
      const me = G.me; second += dt; const whole = second >= 1; if (whole) { second -= 1; if (++snaps % 2) places_(); }
      if (!job || !job.target) return; const d = job.def, t = job.target; spin += dt;
      job.t += dt; job.metres = (job.metres || 0) + Math.min(60 * dt + .5, dist(me.x, me.z, last.x, last.z)); last.x = me.x; last.z = me.z;
      const far = dist(me.x, me.z, t.x, t.z), bad = wrongRide(d);
      if (!job.snapped && far < 350 && G.world.ensure(t.x, t.z) === true) {      // now the street is there: stand the mark at its kerb
        const s = kerb(job.i, t.x, t.z); job.snapped = true; if (s) { t.x = s.x; t.z = s.z; } G.goal && G.guide(t.x, t.z, 'job'); marks();
      }
      const y = t.y === null ? G.floor(t.x, t.z, me.y + 3) : t.y;
      if (d.rings) {
        for (const [i, m] of hoops.entries()) {
          const r = d.rings[job.i + i]; m.visible = !!r; if (!r) continue; const [x, z] = xz(r), p = job.i + i ? xz(d.rings[job.i + i - 1]) : [me.x, me.z];
          m.position.set(x, d.water ? 1 : r[2], z); m.rotation.set(0, Math.atan2(x - p[0], z - p[1]), 0); m.scale.setScalar(t.r * (i ? .9 : 1 + (MTL.reduceMotion ? 0 : .02 * Math.sin(spin * 4))));
        }
        if (!bad && far < t.r && (d.water || Math.abs(me.y - t.y) < t.r + 3)) reached();
      } else {
        const R = Math.min(t.r, 7) * (far > 200 ? 1.6 : 1); post.visible = true; post.position.set(t.x, y, t.z); post.scale.set(R, far > 120 ? Math.min(60, far * .16) : 5, R);
        const s = job.stops[job.i], v = Math.abs(G.ride ? G.ride.v : me.v), stood = !s.stand && d.drive || v < (s.stand ? .6 : 6);
        if (!bad && far < t.r + (G.ride ? 3 : 0) && stood && (G.ride ? G.ride.kind !== 'air' : true)) reached(); else if (far < t.r + 3 && s.stand && !stood && !job.near) { job.near = true; G.toast('Stop here'); }
      }
      if (job && job.clock && !G.menu) { job.left -= dt; if (job.left <= 0) { finish(false); return; } }
      if (job && whole) tell();
    },
    dispose() { for (const fn of undo) fn(); ctx.scene.remove(group); for (const q of [beam, hoop, matGround, matNow, matNext]) q.dispose(); },
  };
}
