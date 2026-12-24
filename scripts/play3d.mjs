#!/usr/bin/env node
/* Try the street game in a real browser: enters the street at a place, runs your script, takes a picture, prints what the script returned.
     node scripts/play3d.mjs out.jpg "18.9330,72.8258,10" "await G.call('auto'); return await G.sim([[4,{f:1}],[2,{f:1,r:.5}]], 1)" [--t 16:30] [--size 1440x900] [--after 1] [--view 1]
   The place is lat,lng,heading. In the script: G (city3d/game/main.js), ctx, MTL, sleep(ms). One browser at a time (shot3d.mjs holds the lock). */
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const a = process.argv.slice(2), opt = (k, d) => { const i = a.indexOf(`--${k}`); if (i < 0) return d; const v = a[i + 1]; a.splice(i, 2); return v; };
const t = opt('t', '16:30'), size = opt('size', '1440x900'), after = opt('after', '1'), view = opt('view', '0'), [out, at = '18.9330,72.8258,10', body = ''] = a, [lat, lng, head = 0] = at.split(',').map(Number);
const js = `(async () => { const sleep = (ms) => new Promise((r) => setTimeout(r, ms)); try { __map.jumpTo({ center: [${lng}, ${lat}], zoom: 17, pitch: 60, bearing: ${head} }); await sleep(2500);
  for (let i = 0; i < 120 && !(MTL.city3d && window.city && city.idle && MTL.data && !document.body.textContent.includes('Loading timetable')); i++) await sleep(500);
  await MTL.street.enter(); const G = MTL.street.game, ctx = G.ctx; if (!G.on) return 'the street did not open'; G.cam.view = ${view}; await sleep(3000); const r = await (async () => { ${body} })(); return JSON.stringify(r === undefined ? MTL.street.state : r); } catch (e) { return 'ERROR ' + (e.stack || e); } })()`;
const r = spawnSync('node', [join(dirname(fileURLToPath(import.meta.url)), 'shot3d.mjs'), out, `debug&view=3d&t=${t}`, '--page', 'index.html', '--size', size, '--wait', '8', '--run', js, '--after', after], { encoding: 'utf8', maxBuffer: 1 << 26 });
console.log((r.stdout + r.stderr).split('\n').filter((l) => l && !/build\/three|Multiple instances|no image data/.test(l)).join('\n')); process.exitCode = r.status;
