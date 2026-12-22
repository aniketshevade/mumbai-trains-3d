// Offline checks of estimated ground movement at the airports: pushback, taxi, line-up, landing roll and parking.
// Run with node scripts/test_airside.cjs [--verbose]
const assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm');
const read = (p) => fs.readFileSync(`${__dirname}/../${p}`, 'utf8'), verbose = process.argv.includes('--verbose');

const bad = [], check = (ok, msg) => { if (!ok) bad.push(msg); };
async function run(apt, dirName, script, minutes) {
  let at = Date.parse('2026-12-22T06:00:00Z'), ac = [];
  const Now = class extends Date { constructor(...a) { super(...(a.length ? a : [at])); } static now() { return at; } };
  const MTL = { layers: [], asset: (p) => p };
  vm.runInNewContext(read('air.js').replace(/\}\)\(\);\s*$/, 'Object.assign(window.MTL, { poll, planes, buildTaxi, onRwy, DIRS, at, tw, statusOf, taxi }); })();'), {
    document: { hidden: false }, window: { MTL }, location: { search: '' }, URLSearchParams, Date: Now, setTimeout: () => 0,
    localStorage: { getItem: () => JSON.stringify({ at, r: null }), setItem() {} },
    fetch: async () => ({ ok: true, json: async () => ({ ac }) }),
  });
  MTL.buildTaxi(JSON.parse(read('data/airports.json')));
  const d = MTL.DIRS.find((x) => x.apt === apt && x.name === dirName);
  // script: [start s, kind, type]; a departure climbs out at 160 kn, first heard at 1,800 ft; an arrival descends from 15 km
  const rows = (t) => script.map(([t0, kind, type], i) => {
    const s = t - t0, S = Math.min(s, 280); if (s < 0) return null;
    const hex = (0x800100 + i).toString(16), kn = 160 + (kind === 'dep' ? Math.min(140, s / 2) : -10), m = 0.5144 * (kind === 'dep' ? 160 * s + S * S / 4 + (s - S) * 140 : 150 * s);
    if (kind === 'dep') { if (m > 60000) return null; const p = MTL.onRwy(d, d.len + 4000 + m); return [hex, `TST${100 + i}`, '', type, p[1], p[0], Math.min(9500, 1800 + s * 30), kn, d.hdg, 1800, at / 1000 - 3, 'A3']; }
    const a = -16000 + m; if (a > -7000) return null;                   // no receiver hears the last 7 km
    const p = MTL.onRwy(d, a); return [hex, `TST${100 + i}`, '', type, p[1], p[0], -a * 0.172, kn, d.hdg, -750, at / 1000 - 3, 'A3'];
  }).filter(Boolean);
  await MTL.poll();                                      // the page opens on an empty sky
  const KX = 105270, KY = 110540, last = new Map(), phases = new Map(), out = { near: Infinity, pushes: 0, waits: [] };
  for (let t = 0; t < minutes * 60; t++) {
    at += 1000;
    if (t % 30 === 0) { ac = rows(t); await MTL.poll(); }
    const T = at / 1000 - 45, ground = [];
    for (const p of MTL.planes.values()) {
      const s = MTL.at(p, T), q = last.get(p.hex), who = `${apt} ${p.cs} ${s.ph || ''} at ${t} s`;
      if (q) {
        const dx = (s.lon - q.lon) * KX, dy = (s.lat - q.lat) * KY, m = Math.hypot(dx, dy);
        check(m < 240, `${who}: moved ${m.toFixed(0)} m in a second`);
        if (s.alt === -1 && q.alt === -1) {
          const turn = Math.abs(((s.trk - q.trk + 540) % 360) - 180);
          check(turn < 14, `${who}: turned ${turn.toFixed(0)} degrees in a second`);
          const fwd = dx * Math.sin(s.trk * Math.PI / 180) + dy * Math.cos(s.trk * Math.PI / 180);
          if (s.ph === 'push') { check(fwd < 0.3, `${who}: must go backwards, went ${fwd.toFixed(1)} m forwards`); check(m < 2.2, `${who}: pushed at ${m.toFixed(1)} m/s`); }
          else if (s.ph === q.ph) check(fwd > -0.3, `${who}: slid ${(-fwd).toFixed(1)} m backwards`);
          if (s.ph && s.ph !== 'push' && s.ph === q.ph) check(m < 17, `${who}: taxied at ${m.toFixed(0)} m/s`);
        }
        if (q.alt === -1 && s.alt !== -1) check(s.alt < 120, `${who}: jumped to ${s.alt.toFixed(0)} ft`);
        if (s.alt === -1 && q.alt !== -1) check(q.alt < 120, `${who}: dropped from ${q.alt.toFixed(0)} ft`);
      }
      last.set(p.hex, s);
      const ph = phases.get(p.hex) || phases.set(p.hex, []).get(p.hex); if (ph.at(-1) !== (s.ph || (s.alt === -1 ? 'run' : 'air'))) ph.push(s.ph || (s.alt === -1 ? 'run' : 'air'));
      if (s.alt === -1) ground.push([p, s]);
    }
    for (let i = 0; i < ground.length; i++) for (let j = 0; j < i; j++) {
      const m = Math.hypot((ground[i][1].lon - ground[j][1].lon) * KX, (ground[i][1].lat - ground[j][1].lat) * KY);
      if (m < out.near) { out.near = m; out.who = `${ground[i][0].cs} ${ground[i][1].ph} and ${ground[j][0].cs} ${ground[j][1].ph} at ${t} s`; }
    }
  }
  if (verbose) for (const [h, ph] of phases) { const p = MTL.planes.get(h); console.log(apt, h, script[parseInt(h, 16) - 0x800100].join(' '), ph.join('>'), p && p.est ? `${p.est.kind} stand ${p.est.stand}` : ''); }
  script.forEach(([, kind], i) => {
    const ph = (phases.get((0x800100 + i).toString(16)) || []).join('>');
    if (kind === 'dep') check(/^stand>push>out>(up|run).*air$/.test(ph), `${apt} departure ${i} went ${ph}`);
    else check(/^air>run>in$/.test(ph), `${apt} arrival ${i} went ${ph}`);
  });
  return `${apt} ${script.length} flights, closest on the ground ${out.near.toFixed(0)} m (${out.who})`;
}
const mix = [[30, 'dep', 'A20N'], [60, 'arr', 'A20N'], [150, 'dep', 'B77W'], [210, 'arr', 'A21N'], [270, 'dep', 'AT76'], [330, 'arr', 'B788'], [390, 'dep', 'B38M'], [450, 'arr', 'A20N']];
Promise.all([run('BOM', '27', mix, 20), run('BOM', '09', mix, 20), run('NMI', '26', mix, 20), run('NMI', '08', mix, 20)])
  .then((r) => { console.log(r.join('\n')); assert.equal(bad.length, 0, `${bad.length} problems:\n${bad.slice(0, 25).join('\n')}`); console.log('Passed airside checks.'); })
  .catch((e) => { console.error(e.message); process.exit(1); });
