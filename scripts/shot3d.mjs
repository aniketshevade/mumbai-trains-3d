#!/usr/bin/env node
/* Screenshots of city3d/dev.html with the real GPU, one Chrome at a time (a lock keeps parallel runs from fighting).
     node scripts/shot3d.mjs out.jpg "layers=sky,ground&at=18.94,72.835&zoom=16&pitch=60&bearing=30&t=16:30" [--size 1440x900] [--wait 40] [--page index.html]
   --run 'js' runs in the page once it is loaded, --after seconds before the shot.
   More "out query" pairs may follow: they share one browser. Prints what the page logged as errors, load time and stats per shot. */
import { spawn } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync, mkdtempSync, statSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
const a = process.argv.slice(2), opt = (k, d) => { const i = a.indexOf(`--${k}`); if (i < 0) return d; const v = a[i + 1]; a.splice(i, 2); return v; };
const [W, H] = opt('size', '1440x900').split('x').map(Number), WAIT = +opt('wait', 40), PAGE = opt('page', 'city3d/dev.html'), HOST = opt('host', 'http://localhost:8820'), RUN = opt('run', ''), AFTER = +opt('after', 6);
const lock = join(tmpdir(), 'city3d-shot.lock'), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const alive = () => { try { process.kill(+readFileSync(join(lock, 'pid'), 'utf8'), 0); return true; } catch { return false; } };
const age = () => { try { return Date.now() - statSync(lock).mtimeMs; } catch { return 0; } };   // it may go between the look and the read
for (let t = 0; ; t++) { try { mkdirSync(lock); writeFileSync(join(lock, 'pid'), String(process.pid)); break; } catch { if (!alive() && age() > 3000) rmSync(lock, { recursive: true, force: true }); if (t > 1200) throw new Error('lock held for 10 minutes'); await sleep(500); } }
const dir = mkdtempSync(join(tmpdir(), 'c3d-')), chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${dir}`, `--window-size=${W},${H}`, '--no-first-run', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--hide-scrollbars', '--mute-audio', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
const done = () => { chrome.kill('SIGKILL'); rmSync(lock, { recursive: true, force: true }); try { rmSync(dir, { recursive: true, force: true }); } catch { /* still closing */ } };
process.on('SIGINT', () => { done(); process.exit(1); }); process.on('SIGTERM', () => { done(); process.exit(1); });
setTimeout(() => { console.log('GAVE UP after 4 minutes (a promise in the page never ended, or the tab died)'); done(); process.exit(3); }, 240e3).unref();   // so one stuck page never blocks everyone
let bad = 0;
try {
  const port = await new Promise((r) => chrome.stderr.on('data', (d) => { const m = /127\.0\.0\.1:(\d+)/.exec(d); if (m) r(m[1]); }));
  for (let i = 0; i + 1 < a.length; i += 2) {
    const tab = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json(), ws = new WebSocket(tab.webSocketDebuggerUrl); await new Promise((r) => { ws.onopen = r; });
    let id = 0; const wait = new Map(), log = [];
    const cmd = (method, params = {}) => new Promise((r) => { wait.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
    ws.onmessage = ({ data }) => { const m = JSON.parse(data); if (m.id) { wait.get(m.id)?.(m.result || m.error); wait.delete(m.id); }
      if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type)) log.push(m.params.args.map((x) => x.value ?? x.description ?? '').join(' ').slice(0, 1500));
      if (m.method === 'Runtime.exceptionThrown') log.push('EXCEPTION ' + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text)); };
    const js = async (e) => (await cmd('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true })).result?.value;
    await cmd('Runtime.enable'); await cmd('Page.enable'); await cmd('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1.5, mobile: W < 700 });
    const t0 = Date.now(); await cmd('Page.navigate', { url: `${HOST}/${PAGE}?${a[i + 1]}` });
    let idle = false; while (Date.now() - t0 < WAIT * 1000 && !(idle = await js(PAGE.startsWith('city3d') || /view=3d/.test(a[i + 1]) ? '!!(window.city && city.idle)' : '!!(window.MTL && MTL.data && MTL.v3d.ready && __map.loaded())'))) await sleep(300);
    const load = ((Date.now() - t0) / 1000).toFixed(1); await sleep(2500);
    if (RUN) { const r = await js(RUN); if (r !== undefined) console.log('  run:', JSON.stringify(r)); await sleep(AFTER * 1000); }
    const s = await js('JSON.stringify(window.city ? city.stats() : null)'), shot = await cmd('Page.captureScreenshot', { format: 'jpeg', quality: 86 });
    writeFileSync(resolve(a[i]), Buffer.from(shot.data, 'base64')); console.log(`${a[i]}  ${idle ? 'idle' : 'NOT IDLE'} after ${load} s  ${s}`);
    if (log.length) { bad++; console.log([...new Set(log)].slice(0, 12).map((l) => `  ! ${l}`).join('\n')); }
    ws.close(); await fetch(`http://127.0.0.1:${port}/json/close/${tab.id}`);
  }
} finally { done(); }
process.stdout.write('', () => process.exit(bad ? 2 : 0));   // long answers go down the pipe first
