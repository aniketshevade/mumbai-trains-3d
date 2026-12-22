// Aircraft must fly on, not jump, when a receiver hears them again after a gap. Real reports of 22 and 23 Dec 2026.
// Run with node scripts/test_gaps.cjs
const assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm');
const read = (p) => fs.readFileSync(`${__dirname}/../${p}`, 'utf8'), KX = 105270, KY = 110540;
const turn = (a, b) => Math.abs(((a - b + 540) % 360) - 180);

// reports: [s when the page got it, s when it was heard, lat, lon, ft, knots, track, ft/min]; each(s, plane) every half second
async function play(cs, reports, until, each, empty = true) {
  const t0 = Date.parse('2026-12-22T12:00:00Z') / 1000, MTL = { layers: [], asset: (p) => p };
  let at = t0 * 1000, ac = [];
  const Now = class extends Date { constructor(...a) { super(...(a.length ? a : [at])); } static now() { return at; } };
  vm.runInNewContext(read('air.js').replace(/\}\)\(\);\s*$/, 'Object.assign(window.MTL, { poll, planes, buildTaxi, at }); })();'), {
    document: { hidden: false }, window: { MTL }, location: { search: '' }, URLSearchParams, Date: Now, setTimeout: () => 0,
    localStorage: { getItem: () => JSON.stringify({ at, r: null }), setItem() {} }, fetch: async () => ({ ok: true, json: async () => ({ ac }) }),
  });
  MTL.buildTaxi(JSON.parse(read('data/airports.json')));
  if (empty) await MTL.poll();                           // the page opens on an empty sky
  for (let s = 0; s <= until; s += 0.5) {
    at = (t0 + s) * 1000;
    if (s % 30 === 0) {
      const r = reports.filter((x) => x[0] <= s).at(-1);
      ac = r ? [['8018a8', cs, '', 'A21N', ...r.slice(2), t0 + r[1], 'A3']] : [];
      await MTL.poll();
    }
    const p = MTL.planes.get('8018a8');
    if (p) each(s, MTL.at(p, t0 + s - 45), p);
  }
}

(async () => {
  // IGO5259 turned back while nobody heard it: 12.8 km from where it was drawn at 144 s, 10.7 km at 270 s
  const igo = [[0, -18, 19.41959, 73.29009, 10825, 273, 273.14, -960],
    [150, 124, 19.31517, 73.28445, 8500, null, null, null],
    [270, 263, 19.20005, 73.35392, 6400, 192, 180.3, -1088],
    [300, 276, 19.18869, 73.35386, 6175, 191, 180.3, -1152],
    [360, 348, 19.12468, 73.35082, 5050, 192, 207.63, -640],
    [390, 374, 19.10847, 73.33354, 4825, 195, 231.66, -512]];
  let q = null, far = 0;
  await play('IGO5259', igo, 780, (s, x) => {
    if (q && x.alt !== -1) {
      const v = Math.hypot((x.lon - q.lon) * KX, (x.lat - q.lat) * KY) / 0.5;
      assert.ok(v > 40 && v < 240, `${v.toFixed(0)} m/s at ${s} s`);
      assert.ok(turn(x.trk, q.trk) < 5, `turned ${turn(x.trk, q.trk).toFixed(0)} degrees in half a second at ${s} s`);
      assert.ok(Math.abs(x.alt - q.alt) < 60, `from ${q.alt.toFixed(0)} to ${x.alt.toFixed(0)} ft at ${s} s`);
    }
    // back on its reports by the end, on time
    if (s > 700) for (const r of igo) if (Math.abs(r[1] - (s - 45)) < 0.3) { far = Math.max(far, Math.hypot((x.lon - r[3]) * KX, (x.lat - r[2]) * KY)); }
    q = x;
  });
  assert.ok(far < 120, `${far.toFixed(0)} m off its last reports`);

  // KAC301, last heard at 300 ft just short of runway 27: it lands, and one report from the ground does not move it
  let down = 0; q = null;
  await play('KAC301', [[390, 385, 19.08958, 72.92944, 1000, 151, 269.24, -768], [450, 416, 19.08929, 72.90596, 575, 154, 268.88, -704],
    [480, 439, 19.08897, 72.88963, 300, 154, 268.88, -704], [570, 528, 19.08939, 72.85265, -1, 16, 298.12, null]], 900, (s, x) => {
    if (x.alt === -1) down = down || s;
    if (q) assert.ok(Math.hypot((x.lon - q.lon) * KX, (x.lat - q.lat) * KY) < 60, `jumped at ${s} s`);
    if (down) assert.equal(x.alt, -1, `in the air again at ${s} s`);
    q = x;
  });
  assert.ok(down > 484 && down < 530, `touched down at ${down} s`);

  // already climbing away when the page opens, lost for five minutes, heard again still climbing: not a second take-off
  const seen = [];
  await play('AIC6HW', [[0, -4, 19.0806, 72.7955, 2275, 229, 235.5, 1536], [420, 415, 18.96, 72.70, 7000, 250, 200, 1500]], 480, (s, x, p) => { if (s > 420) seen.push(p.est && p.est.kind); }, false);
  assert.ok(seen.length && !seen.includes('dep'), 'a lost aircraft must not take off again');
  console.log('Passed gap checks.');
})().catch((e) => { console.error(e.message); process.exit(1); });
