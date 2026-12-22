// Offline regression checks. Run with node scripts/test_routes.cjs.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const read = (path) => fs.readFileSync(`${__dirname}/../${path}`, 'utf8');
const data = (name) => JSON.parse(read(`data/${name}.json`));

// Expose private geometry helpers in an isolated copy, without starting a map or fetching live feeds.
const Thursday = class extends Date { constructor(...a) { super(...(a.length ? a : [Thursday.now()])); } static now() { return Date.parse('2026-12-17T04:00Z'); } };
function load(name, helpers) {
  const MTL = { layers: [], asset: (p) => p };
  const src = read(name + '.js').replace('  boot();', '').replace(/\}\)\(\);\s*$/, `Object.assign(window.MTL, { ${helpers} }); })();`);
  vm.runInNewContext(src, { document: {}, matchMedia: () => ({ matches: false }), window: { MTL }, location: { search: '' }, URLSearchParams, Date: Thursday, fetch: () => new Promise(() => {}) });
  return MTL;
}

const bus = load('bus', 'cumKm, decode, project, crossesGap, queue, place, locateSched');
const c = [[73, 19], [73.001, 19], [73.001, 19.001]];
const l = { c, d: bus.cumKm(c), gaps: new Set() };
const queue = [2, 4].map((m, key) => ({ key, km: l.d[1] + m / 1000, at: [73.001, 19 + m / 110540], brg: 0, dir: 1, l }));
bus.queue(queue, 12.5);
assert.ok(queue[0].km < l.d[1] && queue[0].at[1] >= 19, 'queue must follow the bend');
l.gaps.add(1);
assert.ok(bus.crossesGap(l, l.d[2], 0));
assert.ok(bus.project(l, c[2]).d > 0.1, 'no GPS snaps to an unmapped link');
for (const [, encoded, gaps] of data('bus').lines) {
  const points = bus.decode(encoded);
  for (const i of gaps) assert.ok(i >= 0 && i + 1 < points.length);
}

const stopKm = (t) => bus.locateSched([0, [0, 1], [0, 100]], t).km;
assert.ok(stopKm(1) < 0.01 && stopKm(99) > 0.99 && stopKm(100) === 1);

// Trains on a made-up 6 km line. Trip 0 stands still at 1 km, 1 and 3 follow it, 2 runs the other way.
const rail = load('app', `separate, runningTrains, headAtPlatformEnd, locate, KX, setup(trains, shapes) {
  net = { shapes, services: ['D'], calendar: { D: { days: [1, 1, 1, 1, 1, 1, 1] } }, exceptions: [], stations: [], headsigns: [] };
  lineById = { WR: { mode: 'rail' } };
  visible.clear(); visible.add('WR');
  trips = trains.map(([start], i) => ['WR', 0, String(i), 0, i, start, 0]);
  tpls = trains.map(([, rel, km, shape]) => [km.map(() => 0), rel, km, shape]);
  tripStart = trips.map((t) => t[5]); tripEnd = trips.map((t, i) => t[5] + tpls[i][1].at(-1));
  nextRake = trips.map(() => -1); prevRake = trips.map(() => -1);
  sim = new Map(); simTime = -Infinity;
}, clash(list) {                                             // its own test, not the mover's: points every 6 m along each train
  const cells = new Map();
  for (const r of list) {
    if (r.loc.marker) continue;
    const tr = trips[r.ti], sh = net.shapes[tpls[tr[4]][3]], z = ELEV[tr[0]] || 0;
    let p = null;
    for (let m = lenOf(tr) * 1000; m >= 0; m -= 6) {
      const q = shapePoint(sh, r.loc.km - m / 1000).map((v, i) => v * (i ? KY : KX));
      if (p) {
        const yaw = Math.atan2(q[1] - p[1], q[0] - p[0]), cx = Math.floor(q[0] / 8), cy = Math.floor(q[1] / 8);
        for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const o of cells.get((cx + i) * 1e6 + cy + j) || []) {
          if (o.key !== r.key && o.z === z && Math.hypot(o.x - q[0], o.y - q[1]) < 2 && Math.cos(2 * (o.yaw - yaw)) > 0.8
            && (lineById[tr[0]].mode !== 'metro' || Math.cos(o.yaw - yaw) > 0)) return o.key + ' and ' + r.key;   // Line 3's tunnels lie one above the other
        }
        const k = cx * 1e6 + cy, c = cells.get(k) || cells.set(k, []).get(k);
        c.push({ key: r.key, x: q[0], y: q[1], yaw, z });
      }
      p = q;
    }
  }
  return '';
}, boot2(n, t, ld) {
  net = n; tpls = t.tpl; trips = t.trips; svcCache = {};
  net.shapes.forEach((sh) => { sh.c = decodeP(sh.e, 1e6); sh.d = decodeKm(sh.k, sh.c); });
  return mergeLongDistance(ld).then(() => {
    net.lines.forEach((l) => { lineById[l.id] = l; visible.add(l.id); });
    tripStart = trips.map((tr) => tr[5]); tripEnd = trips.map((tr) => tr[5] + tpls[tr[4]][1].at(-1));
    linkTurnarounds(); sim = new Map(); simTime = -Infinity;
  });
}, state: () => ({ trips, tpls, net })`);
const east = { c: [[73, 19], [73 + 6000 / rail.KX, 19]], d: [0, 6] }, west = { c: [...east.c].reverse(), d: [0, 6] };
const play = (from, to, each) => {
  let last = new Map(), list;
  for (let t = from; t <= to; t++) {
    list = rail.separate(rail.runningTrains(t), t);
    assert.equal(rail.clash(list), '', `trains touch at ${t}`);
    for (const r of list) {
      const before = last.get(r.key);
      if (before && !before.loc.marker) {
        assert.ok(!r.loc.marker, 'a train on the map stays on it');
        const d = r.loc.km - before.loc.km;
        assert.ok(d > -1e-9 && d < 0.04, `train ${r.key} moves ${d} km in a second`);
      }
    }
    last = new Map(list.map((r) => [r.key, r]));
    each?.(last, t);
  }
  return last;
};
rail.setup([[30000, [0, 120], [0, 2], 0]], [east]);
const tpl = [[], [0, 120], [0, 2], 0];
const depart = (t) => rail.headAtPlatformEnd(['WR'], tpl, rail.locate(tpl, t)).km;
assert.ok(depart(1) > depart(0) && Math.abs(depart(120) - 2.123) < 1e-9);

// a train catches one that stands in its way: it waits behind, whole, then makes up the time without a jump
rail.setup([[30000, [0, 100, 700, 900], [0.2, 2, 2.001, 5], 0], [30120, [0, 400, 900], [0.2, 5, 5.001], 0]], [east]);
let waited = false;
play(30000, 30950, (now) => { waited ||= now.get('1:0')?.loc.held; });
assert.ok(waited, 'the second train is held behind the first');

// single line: the train that comes second waits outside until the first is through
const both = [{ ...east, x: [[2, 4, 1]] }, { ...west, x: [[2, 4, -1]] }];
rail.setup([[30000, [0, 360], [0.2, 3.5], 0], [30000, [0, 400], [0.2, 5.8], 1]], [{ ...both[0] }, both[1]]);
play(30000, 30300, (now, t) => {
  const inside = [...now.values()].filter((r) => r.loc.km > 2 && r.loc.km - 0.246 < 4);
  assert.ok(inside.length < 2, `two trains on the single line at ${t}`);
});

const network = data('network');
for (const [, , kms, index] of data('trips').tpl) {
  if (!network.lines.find((line) => line.id === network.shape_line[index]).running) continue;
  assert.equal(network.shapes[index].t, 1, 'active train must have an OSM route');
  assert.ok(kms.every((km, i) => !i || km >= kms[i - 1]), 'stop order along the track');
}

// The real morning peak, second by second: trains neither touch, jump nor turn into dots, and mostly keep time.
const real = async () => {
  await rail.boot2(network, data('trips'), data('longdist'));
  const { trips, tpls, net } = rail.state();
  let marker = 0, seen = 0, from = 9 * 3600;
  const now = play(from, from + 240, (list) => list.forEach((r) => { seen++; marker += r.loc.marker ? 1 : 0; }));
  assert.ok(marker / seen < 0.002, `${marker} of ${seen} train-seconds are markers`);
  const due = new Map(rail.runningTrains(from + 240).map((r) => [r.key, r.loc.km]));
  const late = [...now.values()].filter((r) => due.get(r.key) - r.loc.km > 0.5).length;
  assert.ok(late < 0.1 * now.size, `${late} of ${now.size} trains are over 500 m behind`);
  // Central trains leave CSMT from its several platforms, not one
  const csmt = net.stations.findIndex((s) => s.name.startsWith('Chhatrapati Shivaji Maharaj Terminus') && s.lines.includes('CR'));
  const berths = new Set(trips.filter((t) => t[0] === 'CR' && tpls[t[4]][0][0] === csmt)
    .map((t) => { const s = net.shapes[tpls[t[4]][3]]; return s.c[0].map((v) => v.toFixed(5)).join(); }));
  assert.ok(berths.size >= 4, `${berths.size} platforms in use at CSMT`);
  return `${seen} train positions at the morning peak (${marker} markers, ${late} of ${now.size} late)`;
};

const bridge = load('bridges', 'build, decode');
const spans = data('bridges');
const tunnels = data('tunnels');
bridge.build(spans, tunnels);
const vashi = spans.filter(([kind, , , encoded]) => kind === 1 &&
  bridge.decode(encoded).some(([x, y]) => Math.abs(x - 72.97851) < 0.0002 && Math.abs(y - 19.06228) < 0.0002));
assert.equal(vashi.length, 1, 'one deck across Vashi Creek');
assert.equal(vashi[0][5].length, 2, 'both rail alignments on that deck');
for (const kind of [0, 1]) {
  const [a, b] = bridge.decode(tunnels.find(([k]) => k === kind)[1]);
  const yaw = Math.atan2((b[1] - a[1]) * 110540, (b[0] - a[0]) * 105200);
  const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  assert.ok(bridge.inTunnel(...mid, yaw, kind));
  assert.ok(bridge.inTunnel(...mid, yaw + Math.PI, kind));
  assert.ok(!bridge.inTunnel(...mid, yaw + Math.PI / 2, kind));
}
let probes = 0;
for (const [kind, , , encoded] of spans) {
  const points = bridge.decode(encoded);
  for (let i = 1; i < points.length; i++) {
    const [x, y] = points[i - 1], [u, v] = points[i];
    const dx = (u - x) * 105200, dy = (v - y) * 110540, yaw = Math.atan2(dy, dx);
    const n = Math.ceil(Math.hypot(dx, dy) / 5);
    for (let j = 0; j < n; j++) {
      const lon = x + (u - x) * j / n, lat = y + (v - y) * j / n;
      if (lon < 72.4 || lon > 73.8 || lat < 18.55 || lat > 19.95 || bridge.deckH(lon, lat, yaw, kind) < 1) continue;
      for (const side of [-1.8, 1.8]) {
        assert.ok(bridge.deckH(lon - side * Math.sin(yaw) / 105200, lat + side * Math.cos(yaw) / 110540, yaw, kind) > 0,
          `missing deck beside ${lon},${lat}`);
        probes++;
      }
    }
  }
}
assert.ok(probes > 100000);

const vehicles = load('vehicles', `grade, slope() {
  map = { getTerrain: () => false };
  MTL.deckH = (lon) => 5 + (lon - 73) * 105200 * 0.05;
}`);
vehicles.slope();
const ramp = { lon: 73, lat: 19, span: 20, k: 1 };
for (const yaw of [0, Math.PI]) {
  const pitch = vehicles.grade({ ...ramp, yaw }, 105200);
  assert.ok(Math.abs(Math.tan(pitch) - Math.cos(yaw) * 0.05) < 1e-7);
}

const air = load('air', 'at, buildTaxi, estArrival, DIRS, onRwy, groundPath');
air.buildTaxi(data('airports'));
for (const runway of air.DIRS) {
  const p = { apt: runway.apt, route: { d: runway.apt }, fixes: [[0, ...air.onRwy(runway, -11000), 1900, 165, runway.hdg, -900]] };
  air.estArrival(p);
  assert.equal(p.est.rwy, runway.name);
  assert.ok(p.est.standKey);
  const end = p.est.fixes.at(-1)[0];
  for (let t = 0.5; t < end; t += 0.5) {
    const delta = air.at(p, t).trk - air.at(p, t - 0.5).trk;
    assert.ok(Math.abs((delta + 540) % 360 - 180) < 12, `abrupt turn on runway ${runway.name}`);
  }
  assert.equal(air.at(p, end + 10).gs, 0);
}

// Two real OSM taxiway bends, with synthetic reports 45 seconds apart.
for (const [start, end] of [
  [[72.85187, 19.08846], [72.85124, 19.09016]],
  [[73.07992, 18.9896], [73.07867, 18.99154]],
]) {
  const a = [0, ...start, -1, 10, 0, 0], b = [45, ...end, -1, 10, 0, 0];
  b[8] = air.groundPath(a, b);
  assert.ok(b[8]?.length > 2);
  const plane = { fixes: [a, b] };
  assert.ok(air.at(plane, 22).est);
  assert.equal(air.at(plane, 65).lon, end[0], 'no extrapolation beyond the last taxi report');
}
// Flights seen on 22 Dec 2026. A Tokyo to Mumbai 787 was first heard near Navi Mumbai without its callsign; once the route
// is known its landing must move to BOM. A flight lined up with Navi Mumbai's runway belongs there, whatever an old
// listing says. A callsign in our own table goes by that table, not adsbdb.
async function airports() {
  let ac, at = Date.parse('2026-12-22T12:17:00Z');
  const Now = class extends Date { constructor(...a) { super(...(a.length ? a : [at])); } static now() { return at; } };
  const listed = { ANA829: { o: 'NRT', d: 'BOM' }, IGO9001: { o: 'DEL', d: 'BOM' } }, MTL = { layers: [], asset: (p) => p };
  vm.runInNewContext(read('air.js').replace(/\}\)\(\);\s*$/, 'Object.assign(window.MTL, { poll, planes, buildTaxi, loadRoutes, onRwy, DIRS }); })();'), {
    document: { hidden: false }, window: { MTL }, location: { search: '' }, URLSearchParams, Date: Now, setTimeout: () => 0,
    localStorage: { getItem: (k) => JSON.stringify({ at, r: listed[k.slice(4)] || null }), setItem() {} },
    fetch: async (u) => ({ ok: true, json: async () => (/air_routes/.test(u) ? data('air_routes') : { ac }) }),
  });
  MTL.buildTaxi(data('airports'));
  await MTL.loadRoutes();
  const heard = async (...rows) => { at += 30000; ac = rows.map((r) => [...r.slice(0, 10), at / 1000 - 5, 'A3']); await MTL.poll(); };
  const nmi26 = MTL.DIRS.find((d) => d.apt === 'NMI' && d.name === '26'), final = MTL.onRwy(nmi26, -9000);
  const jet = (cs, lat, lon, alt, trk) => ['86ebd8', cs, '', 'B789', lat, lon, alt, 250, trk, -700];
  const far = MTL.onRwy(nmi26, -26000);
  await heard(jet('', far[1], far[0], 7900, nmi26.hdg));
  assert.equal(MTL.planes.get('86ebd8').est.apt, 'NMI', 'without a route, one lined up with a runway lands there');
  await heard(jet('ANA829', 19.045, 73.30, 7800, 240));
  const ana = MTL.planes.get('86ebd8');
  assert.equal(ana.apt, 'BOM');
  assert.ok(!ana.est || ana.est.apt === 'BOM', 'a flight to BOM must not keep an estimated landing at NMI');
  await heard(['800001', 'IGO9001', '', 'A20N', final[1], final[0], 1700, 150, nmi26.hdg, -750]);
  assert.equal(MTL.planes.get('800001').apt, 'NMI');
  assert.equal(MTL.planes.get('800001').est.apt, 'NMI');
  // IGO2155 as last heard on 22 Dec: level at 5,450 ft, flying away past the airport before turning back for runway 26.
  // No listing knows it goes to NMI; it is too low to be on its way to BOM, 54 km off
  await heard(['801560', 'IGO2155', '', 'A21N', 18.84751, 73.31831, 5575, 206, 38.09, -640]);
  await heard(['801560', 'IGO2155', '', 'A21N', 18.88559, 73.34992, 5450, 207, 38.53, 0]);
  const p = MTL.planes.get('801560'), legs = p.est.fixes, gaps = legs.map((f, i) => (i ? Math.hypot((f[1] - legs[i - 1][1]) * 105200, (f[2] - legs[i - 1][2]) * 110540) / (f[0] - legs[i - 1][0]) : 0));
  assert.equal(p.est.apt, 'NMI');
  assert.ok(Math.max(...gaps) < 125, 'no faster than 240 knots');
  const down = legs.find((f) => f[3] === -1)[0] - p.fixes.at(-1)[0];
  assert.ok(down > 240 && down < 900, `lands ${Math.round(down)} s after it was last heard`);
  // Heard on 22 Dec with outdated routes: IGO735F, low but joining BOM's line, landed at BOM; IGO2064 was on NMI's line
  await heard(['801201', 'IGO735F', '', 'A21N', 19.095, 73.33, 5525, 200, 269, -512], ['801202', 'IGO2064', '', 'A21N', 19.027, 73.395, 5800, 200, 262, -2112]);
  assert.notEqual(MTL.planes.get('801201').est?.apt, 'NMI', 'a flight on the way to BOM must not land at NMI');
  assert.equal(MTL.planes.get('801202').est.apt, 'NMI');
  const ours = Object.entries(data('air_routes')).find(([, r]) => r.d === 'NMI');
  await heard(['800002', ours[0], '', 'A20N', 19.1, 73.2, 7000, 250, 225, -900]);
  assert.equal(MTL.planes.get('800002').route.d, 'NMI');
  assert.equal(MTL.planes.get('800002').est.apt, 'NMI');
}
airports().then(real).then((peak) => console.log(`Passed route checks, ${peak}, ${probes} bridge samples, ${air.DIRS.length} simulated arrivals and two taxiway bends.`));
