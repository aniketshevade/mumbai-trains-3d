#!/usr/bin/env python3
"""Bake the sea (OSM coastline, via OpenFreeMap z12 `water` polygons of class ocean) into data/sea.json.

The page levels the elevation tiles to sea level inside these polygons (app.js, flatdem://), because the SRTM-based
terrain puts land where the vector coast has water: the water fill and the roads along the shore are then draped over
that phantom land as spikes. Output: encoded polylines (precision 5) of rings, [[ring, ring...], ...] per polygon
(even-odd fill), simplified to 4 m.

    python3 scripts/build_sea.py
"""
import json, math, os, sys, time, urllib.request
from concurrent.futures import ThreadPoolExecutor
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import road_graph as rg
from build_bus import simplify, encode

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE = os.path.join(ROOT, 'raw', 'sea')
OUT = os.path.join(ROOT, 'data', 'sea.json')
BOUNDS = (72.4, 18.55, 73.8, 19.95)        # the map's maxBounds
Z = 12
TOL_M = 4.0


def lonlat(X, Y, extent):
    """Global z12 tile-grid units to lon/lat (road_graph.lonlat assumes z14)."""
    n = (1 << Z) * extent
    return X / n * 360 - 180, math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * Y / n))))


def polygons(b):
    """(properties, extent, [ring in tile units]) for each polygon feature of the water layer."""
    for f, w, (a, e) in ((f, w, v) for f, w, v in rg._fields(b, 0, len(b)) if f == 3 and w == 2):
        name, keys, vals, feats, extent = None, [], [], [], 4096
        for g, w2, v in rg._fields(b, a, e):
            if g == 1: name = b[v[0]:v[1]].decode('utf-8')
            elif g == 2: feats.append(v)
            elif g == 3: keys.append(b[v[0]:v[1]].decode('utf-8'))
            elif g == 4: vals.append(v)
            elif g == 5: extent = v
        if name != 'water':
            continue
        vals = [rg._value(b, *v) for v in vals]
        for fa, fe in feats:
            tags, geom, gtype = [], [], 0
            for g, w2, v in rg._fields(b, fa, fe):
                if g == 2: tags = rg._packed(b, *v)
                elif g == 3: gtype = v
                elif g == 4: geom = rg._packed(b, *v)
            if gtype != 3:
                continue
            props = {keys[tags[k]]: vals[tags[k + 1]] for k in range(0, len(tags) - 1, 2)}
            rings, cur, x, y, i = [], None, 0, 0, 0
            while i < len(geom):
                cmd, cnt = geom[i] & 7, geom[i] >> 3; i += 1
                if cmd == 7:
                    continue
                for _ in range(cnt):
                    dx, dy = geom[i], geom[i + 1]; i += 2
                    x += (dx >> 1) ^ -(dx & 1); y += (dy >> 1) ^ -(dy & 1)
                    if cmd == 1:
                        cur = [(x, y)]; rings.append(cur)
                    else:
                        cur.append((x, y))
            yield props, extent, [r for r in rings if len(r) > 2]


def main():
    os.makedirs(CACHE, exist_ok=True)
    with urllib.request.urlopen(urllib.request.Request(rg.TILEJSON, headers=rg.UA), timeout=30) as r:
        url = json.load(r)['tiles'][0]
    n = 1 << Z
    tx = lambda lon: int((lon + 180) / 360 * n)
    ty = lambda lat: int((1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n)
    tiles = [(x, y) for x in range(tx(BOUNDS[0]), tx(BOUNDS[2]) + 1) for y in range(ty(BOUNDS[3]), ty(BOUNDS[1]) + 1)]
    path = lambda t: os.path.join(CACHE, f'{Z}_{t[0]}_{t[1]}.pbf')

    def get(t):
        if os.path.exists(path(t)):
            return
        for attempt in range(4):
            try:
                q = urllib.request.Request(url.replace('{z}', str(Z)).replace('{x}', str(t[0])).replace('{y}', str(t[1])), headers=rg.UA)
                with urllib.request.urlopen(q, timeout=30) as r:
                    open(path(t), 'wb').write(r.read())
                return
            except Exception:
                time.sleep(1 + attempt)
        print('failed', t)
    with ThreadPoolExecutor(8) as ex:
        list(ex.map(get, tiles))
    classes, out, pts = {}, [], 0
    for t in tiles:
        if not os.path.exists(path(t)):
            continue
        for props, extent, rings in polygons(open(path(t), 'rb').read()):
            cls = props.get('class'); classes[cls] = classes.get(cls, 0) + 1
            if cls != 'ocean':
                continue
            enc = []
            for ring in rings:
                ll = [lonlat(t[0] * extent + x, t[1] * extent + y, extent) for x, y in ring]
                ll = simplify(ll, TOL_M)
                if len(ll) > 2:
                    enc.append(encode(ll)); pts += len(ll)
            if enc:
                out.append(enc)
    print('water classes', classes, '->', len(out), 'ocean polygons,', pts, 'points')
    with open(OUT, 'w') as f:
        json.dump(out, f, separators=(',', ':'))
    print(f'{OUT}: {os.path.getsize(OUT) / 1e3:.0f} KB')


if __name__ == '__main__':
    main()
