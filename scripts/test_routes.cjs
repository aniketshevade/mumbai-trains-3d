// Offline regression checks. Run with node scripts/test_routes.cjs.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const read = (path) => fs.readFileSync(`${__dirname}/../${path}`, 'utf8');
const data = (name) => JSON.parse(read(`data/${name}.json`));

// Expose private geometry helpers in an isolated copy, without starting a map or fetching live feeds.
function load(name, helpers) {
  const MTL = { layers: [], asset: (p) => p };
  const src = read(name + '.js').replace('  boot();', '').replace(/\}\)\(\);\s*$/, `Object.assign(window.MTL, { ${helpers} }); })();`);
  vm.runInNewContext(src, { document: {}, matchMedia: () => ({ matches: false }), window: { MTL }, location: { search: '' }, URLSearchParams, fetch: () => new Promise(() => {}) });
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

// Deliberately offset the two footprints by half the old 20 m sample spacing.
const rail = load('app', `separate, headAtPlatformEnd, locate, setup() {
  net = { shapes: [{ c: [[73, 19], [73 + 2000 / KX, 19]], d: [0, 2] }] };
  lineById = { WR: { mode: 'rail' } };
  trips = [0, 1, 2].map(i => ['WR', 0, '', '', i, 0, 0]);
  tripStart = [0, 1, 2];
  tpls = [[0, 2], [0, 2], [2, 0]].map(km => [[], [0, 120], km, 0]);
  return tpls[0];
}`);
const tpl = rail.setup();
const vehicle = (ti, km) => ({ key: String(ti), ti, off: 0, loc: { km, phase: 'run', i: 1 } });
const depart = (t) => rail.headAtPlatformEnd(['WR'], tpl, rail.locate(tpl, t)).km;
assert.ok(depart(1) > depart(0) && depart(120) === 2);
const following = rail.separate([vehicle(0, 1), vehicle(1, 0.99)], 100);
assert.equal(following.length, 2);
assert.ok(following[1].loc.km <= 1 - 0.246);
const release = rail.separate([vehicle(1, 1.01)], 101)[0];
assert.ok(release.loc.km > following[1].loc.km && release.loc.km - following[1].loc.km <= 0.00101);
const opposing = rail.separate([vehicle(0, 1), vehicle(2, 0.91)]);
assert.equal(opposing.length, 2);
assert.ok(opposing[1].loc.km > 1);
const blocked = rail.separate([vehicle(0, 0.26), vehicle(1, 0.25)]);
assert.ok(blocked[1].loc.marker, 'a blocked departure keeps a timetable marker');

const network = data('network');
for (const [, , kms, index] of data('trips').tpl) {
  if (!network.lines.find((line) => line.id === network.shape_line[index]).running) continue;
  assert.equal(network.shapes[index].t, 1, 'active train must have an OSM route');
  assert.ok(kms.every((km, i) => !i || km >= kms[i - 1]), 'stop order along the track');
}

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
console.log(`Passed route checks, ${probes} bridge samples, ${air.DIRS.length} simulated arrivals and two taxiway bends.`);
