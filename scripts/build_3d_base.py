#!/usr/bin/env python3
"""Shared base for the three.js city (city3d/): ground heights and surface textures.
  data/3d/height.bin   uint16 decimetres, gzip, row deltas: ground height on a lattice of 32 steps per zoom 14 tile, the same
                       ground as scripts/build_city.py terrain() (median, knee, sea and airfields levelled)
  data/3d/height.json  {x0, y0, nx, ny, step}  first tile, lattice size, steps per tile
  data/3d/tex/<name>_c.webp  colour (sRGB) x a little AO;  <name>_n.webp  R,G normal x,y (OpenGL), B roughness
    raw/city/venv/bin/python scripts/build_3d_base.py"""
import ast, gzip, json, math, os
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from PIL import Image

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
OUT = f'{ROOT}/data/3d'
Z, STEP = 14, 32


def ground():
    """terrain() of build_city.py, without running that script's main()."""
    src = open(f'{ROOT}/scripts/build_city.py').read(); tree = ast.parse(src)
    tree.body = [n for n in tree.body if not (isinstance(n, ast.Expr) and isinstance(n.value, ast.Call))]
    g = {'__file__': f'{ROOT}/scripts/build_city.py', '__name__': 'city'}; exec(compile(tree, 'build_city', 'exec'), g)
    return g['terrain']()[0]


def height():
    n = 2 ** Z; tx = lambda lon: int((lon + 180) / 360 * n)
    ty = lambda lat: int((1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n)
    x0, x1, y0, y1 = tx(72.65), tx(73.50), ty(19.70), ty(18.60)
    nx, ny = (x1 - x0 + 1) * STEP + 1, (y1 - y0 + 1) * STEP + 1
    X, Y = np.meshgrid(x0 + np.arange(nx) / STEP, y0 + np.arange(ny) / STEP)
    lon = X / n * 360 - 180; lat = np.degrees(np.arctan(np.sinh(np.pi * (1 - 2 * Y / n))))
    h = np.round(np.clip(ground()(lon, lat), 0, 6000) * 10).astype(np.uint16)
    d = h.copy(); d[:, 1:] -= h[:, :-1]
    b = d.astype('<u2').tobytes(); b = b[0::2] + b[1::2]                       # low bytes, then high bytes: packs better
    open(f'{OUT}/height.bin', 'wb').write(gzip.compress(b, 9, mtime=0))
    json.dump({'x0': x0, 'y0': y0, 'nx': nx, 'ny': ny, 'step': STEP}, open(f'{OUT}/height.json', 'w'))
    print('height', nx, ny, os.path.getsize(f'{OUT}/height.bin') // 1024, 'KB, top', h.max() / 10)


def texture(name, size=768):
    d = f'{ROOT}/raw/textures/{name}/'
    rd = lambda f, m: np.asarray(Image.open(d + f).convert(m).resize((size, size), Image.LANCZOS)).astype(np.float32)
    c, ao, nr, ro = rd('diff.jpg', 'RGB'), rd('ao.jpg', 'L') / 255, rd('nor.jpg', 'RGB'), rd('rough.jpg', 'L')
    save = lambda a, f, q: Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)).save(f'{OUT}/tex/{name}_{f}.webp', quality=q, method=6)
    save(c * (.45 + .55 * ao[..., None]), 'c', 80); save(np.dstack([nr[..., 0], nr[..., 1], ro]), 'n', 84)


if __name__ == '__main__':
    os.makedirs(f'{OUT}/tex', exist_ok=True)
    names = sorted(os.listdir(f'{ROOT}/raw/textures'))
    with ThreadPoolExecutor(6) as ex: list(ex.map(texture, names))
    json.dump(names, open(f'{OUT}/tex/index.json', 'w'))
    height()
