#!/usr/bin/env python3
"""Bake road and rail bridges into data/bridges.json from the z12 OpenFreeMap tiles cached by build_sea.py (raw/sea).

Every `transportation` line with brunnel=bridge is clipped to its tile, tile-edge pieces are stitched back into whole
bridges, and each gets a width by class and a peak deck height by length (longer bridges stand higher, `layer` >= 2 adds
3 m). The page raises the deck from the ground at both ends to that peak at the grade a road can climb (5%).
Metro viaducts (class transit) are left out: app.js already draws those.
Output: [[kind (0 road, 1 rail), width m, peak height m, encoded polyline], ...].

    python3 scripts/build_sea.py && python3 scripts/build_bridges.py
"""
import glob, json, math, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import road_graph as rg
from build_bus import simplify, encode
from build_sea import lonlat, Z

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE = os.path.join(ROOT, 'raw', 'sea')
OUT = os.path.join(ROOT, 'data', 'bridges.json')
KX = 111320 * math.cos(math.radians(19.1)); KY = 110540
WIDTH = {'motorway': 11, 'trunk': 10, 'primary': 9, 'secondary': 8, 'tertiary': 7, 'minor': 6, 'busway': 7, 'service': 5, 'rail': 5}
GRADE = 0.05


def height(length, layer):
    h = 2.5 if length < 80 else 4.5 if length < 200 else 6.5 if length < 500 else 9 if length < 1500 else 11 if length < 3000 else 14
    return h + (3 if layer >= 2 else 0)


def metres(a, b):
    return math.hypot((b[0] - a[0]) * KX, (b[1] - a[1]) * KY)


def main():
    parts = []                                    # (class, layer, [(lon, lat)])
    for path in sorted(glob.glob(os.path.join(CACHE, f'{Z}_*.pbf'))):
        tx, ty = map(int, os.path.basename(path)[:-4].split('_')[1:])
        for props, extent, lines in rg.decode_lines(open(path, 'rb').read(), 'transportation'):
            cls = props.get('class')
            if props.get('brunnel') != 'bridge' or cls not in WIDTH:
                continue
            for line in lines:
                for piece in rg.clip(line, 0, extent):
                    parts.append((cls, int(props.get('layer') or 1), [lonlat(tx * extent + x, ty * extent + y, extent) for x, y in piece]))
    # stitch pieces that meet end to end at a tile edge (exactly two ends at the point, same class)
    key = lambda p: (round(p[0] * 1e6), round(p[1] * 1e6))
    ends = {}
    for i, (c, l, pts) in enumerate(parts):
        for e in (0, 1):
            ends.setdefault(key(pts[-e]), []).append((i, e))
    nxt = {}
    for k, v in ends.items():
        if len(v) == 2 and v[0][0] != v[1][0] and parts[v[0][0]][0] == parts[v[1][0]][0]:
            (a, ea), (b, eb) = v
            nxt[(a, ea)] = (b, eb); nxt[(b, eb)] = (a, ea)
    used, bridges = set(), []
    for i in range(len(parts)):
        if i in used:
            continue
        # walk to one end of the chain, then along it
        cur, e = i, 0
        seen = {i}
        while (cur, e) in nxt and nxt[(cur, e)][0] not in seen:
            cur, e = nxt[(cur, e)]; seen.add(cur); e = 1 - e
        chain, pts, layer = [], [], 1
        start, side = cur, e                     # side: the end we entered by; walk out the other end
        while True:
            used.add(cur)
            seg = parts[cur][2]
            seg = seg if side == 0 else seg[::-1]
            pts += seg if not pts else seg[1:]
            layer = max(layer, parts[cur][1])
            out = (cur, 1 - side)
            if out not in nxt or nxt[out][0] in used:
                break
            cur, side = nxt[out]
        cls = parts[i][0]
        length = sum(metres(a, b) for a, b in zip(pts, pts[1:]))
        if length < 25:
            continue
        pts = simplify(pts, 1.5)
        peak = min(height(length, layer) * (0.8 if cls == 'rail' else 1), GRADE * length / 2)
        if peak < 0.8:
            continue
        bridges.append([1 if cls == 'rail' else 0, WIDTH[cls], round(peak, 1), encode(pts), round(length)])
    bridges.sort(key=lambda b: -b[4])
    print(len(parts), 'pieces ->', len(bridges), 'bridges;', sum(b[4] for b in bridges) / 1000, 'km;',
          sum(1 for b in bridges if b[0]), 'rail; longest', [(b[4], b[2]) for b in bridges[:6]])
    with open(OUT, 'w') as f:
        json.dump([b[:4] for b in bridges], f, separators=(',', ':'))
    print(f'{OUT}: {os.path.getsize(OUT) / 1e3:.0f} KB')


if __name__ == '__main__':
    main()
