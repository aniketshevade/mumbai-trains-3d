#!/usr/bin/env python3
"""Pictures for the game's riding list, taken of the real models: assets/game/<id>.webp. Needs the local server (port 8820).
Usage: ../bin/python3 scripts/make_game_thumbs.py [id ...]"""
import base64, io, json, re, subprocess, sys, tempfile
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'assets/game'
PLACE = {'air': '18.9330,72.8258,10', 'boat': '18.9217,72.8350,90', 'train': '19.0195,72.8415,0'}
JS = """
const T = G.THREE, R = ctx.renderer, W = 432, H = 252, out = {}; G.save.who ||= 'f'; G.parts.hud?.shut();
for (const id of IDS) {
  await G.call(id); await sleep(700); const q = G.ride; if (!q || q.id !== id) { out[id] = null; continue; }
  const scene = new T.Scene(), was = q.root.parent, all = q.parts || [q.root];   // wheels apart from the body; a train is repeated cars, the front one at root
  const sun = new T.DirectionalLight(0xffffff, 3.2), sky = new T.HemisphereLight(0xffffff, 0x9a958c, 2.4);
  const at = q.root.position, h = q.head * Math.PI / 180, f = [Math.sin(h), -Math.cos(h)], left = q.kind === 'train' ? -1 : 1, s = [Math.cos(h) * left, Math.sin(h) * left], L = Math.min(q.size.L, 16), D = Math.max(L, q.size.H * 1.7, q.size.W * 1.4) * 2.1;
  const cam = new T.PerspectiveCamera(24, W / H, .1, 200), ahead = q.kind === 'train' ? 5 : (q.size.L - L) / 2, mid = [at.x + f[0] * ahead, at.y + q.size.H * .5, at.z + f[1] * ahead];
  cam.position.set(mid[0] + (f[0] * .8 + s[0] * .75) * D, mid[1] + D * .28, mid[2] + (f[1] * .8 + s[1] * .75) * D); cam.lookAt(...mid);
  sun.position.set(cam.position.x + s[0] * 9, cam.position.y + 20, cam.position.z + s[1] * 9); sun.target.position.set(...mid); scene.add(sun, sun.target, sky, ...all); scene.updateMatrixWorld(true);
  const t = new T.WebGLRenderTarget(W * 2, H * 2, { samples: 4, colorSpace: T.SRGBColorSpace }), old = [R.getRenderTarget(), R.autoClear, R.getClearAlpha(), R.shadowMap.autoUpdate], c = R.getClearColor(new T.Color());
  R.setRenderTarget(t); R.autoClear = true; R.shadowMap.autoUpdate = false; R.setClearColor(0x000000, 0); R.clear(); R.render(scene, cam); const px = new Uint8Array(W * H * 16); R.readRenderTargetPixels(t, 0, 0, W * 2, H * 2, px);
  R.setRenderTarget(old[0]); R.autoClear = old[1]; R.shadowMap.autoUpdate = old[3]; R.setClearColor(c, old[2]); if (was) was.add(...all); t.dispose();
  const k = document.createElement('canvas'); k.width = W * 2; k.height = H * 2; const g = k.getContext('2d'), im = g.createImageData(W * 2, H * 2); for (let y = 0; y < H * 2; y++) im.data.set(px.subarray(y * W * 8, (y + 1) * W * 8), (H * 2 - 1 - y) * W * 8); g.putImageData(im, 0, 0); out[id] = k.toDataURL('image/png');
}
return out;"""


def shoot(kind, ids):
    with tempfile.TemporaryDirectory() as d:
        r = subprocess.run(['node', 'scripts/play3d.mjs', f'{d}/x.jpg', PLACE.get(kind, PLACE['air']), JS.replace('IDS', json.dumps(ids), 1), '--t', '15:30'], cwd=ROOT, capture_output=True, text=True)
    m = re.search(r'run: (".*")\s*$', r.stdout, re.M)
    if not m:
        sys.exit(r.stdout[-1500:] + r.stderr[-500:])
    got = json.loads(json.loads(m[1]))
    for i, url in got.items():
        if not url:
            print(i, 'NOT THERE'); continue
        im = Image.open(io.BytesIO(base64.b64decode(url.split(',')[1]))).convert('RGBA')
        box = im.getchannel('A').point(lambda a: 255 * (a > 8)).getbbox()
        if not box:
            print(i, 'EMPTY'); continue
        im = im.crop(box); im.thumbnail((276, 156), Image.LANCZOS)
        c = Image.new('RGBA', (288, 168)); c.paste(im, ((288 - im.width) // 2, 162 - im.height)); c.save(OUT / f'{i}.webp', quality=82, method=6)
        print(i, im.size, (OUT / f'{i}.webp').stat().st_size)


OUT.mkdir(parents=True, exist_ok=True)
fleet = re.findall(r"id: '(\w+)'.*?kind: '(\w+)'", (ROOT / 'city3d/game/fleet.js').read_text())
want = set(sys.argv[1:])
for kind in ('road', 'air', 'boat', 'train'):
    ids = [i for i, k in fleet if k == kind and (not want or i in want)]
    if ids:
        shoot(kind, ids)
