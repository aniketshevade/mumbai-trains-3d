#!/usr/bin/env python3
"""Built-up area of the Mumbai region, for the zoomed-out GTA look (data/urban.json).

OSM tags almost no residential land in Mumbai, so the city vanished into the countryside colour when zoomed out. This
bakes the built-up area from what is mapped well: building footprints in OpenFreeMap's z13 tiles (OpenMapTiles schema,
OSM data, ODbL). Each tile is cut into 64 x 64 cells (~76 m); a cell is built-up when buildings cover at least COVER of
the 5 x 5 cells around it (~380 m); small specks are dropped; the cell boundary is traced into polygons and smoothed.

Tiles are cached in raw/urban13/. Standard library only. Run: python3 scripts/build_urban.py
"""
import gzip, json, math, os, sys, time, urllib.request
from concurrent.futures import ThreadPoolExecutor

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import road_graph as rg  # noqa: E402  (protobuf readers, tile URL lookup)

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE = os.path.join(ROOT, 'raw', 'urban13')
OUT = os.path.join(ROOT, 'data', 'urban.json')
Z, N = 13, 64                                   # tile zoom, cells per tile side
BOX = (72.74, 18.84, 73.52, 19.78)              # lon/lat bounds baked (inside the map's maxBounds)
COVER, MIN_CELLS = 0.07, 40


def tile_of(lon, lat):
    n = 2 ** Z
    return int((lon + 180) / 360 * n), int((1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n)


def fetch(tiles):
    os.makedirs(CACHE, exist_ok=True)
    src = os.path.join(CACHE, 'SOURCE.txt')
    if os.path.exists(src):
        url = open(src).read().split('\n')[0]
    else:
        with urllib.request.urlopen(urllib.request.Request(rg.TILEJSON, headers=rg.UA), timeout=30) as r:
            url = json.load(r)['tiles'][0]
        with open(src, 'w') as f:
            f.write(f'{url}\nfetched {time.strftime("%Y-%m-%d %H:%M")} (OpenFreeMap, OpenMapTiles schema, OSM data ODbL)\n')
    todo = [t for t in tiles if not os.path.exists(os.path.join(CACHE, f'{Z}_{t[0]}_{t[1]}.pbf'))]
    print(f'urban: downloading {len(todo)} of {len(tiles)} z{Z} tiles')

    def get(t):
        for attempt in range(4):
            try:
                q = urllib.request.Request(url.replace('{z}', str(Z)).replace('{x}', str(t[0])).replace('{y}', str(t[1])), headers=rg.UA)
                with urllib.request.urlopen(q, timeout=40) as r:
                    b = r.read()
                if b[:2] == b'\x1f\x8b':
                    b = gzip.decompress(b)
                with open(os.path.join(CACHE, f'{Z}_{t[0]}_{t[1]}.pbf'), 'wb') as f:
                    f.write(b)
                return
            except Exception as e:  # network hiccup: back off and retry
                time.sleep(2 ** attempt)
        print('  failed', t)
    with ThreadPoolExecutor(6) as ex:
        list(ex.map(get, todo))


def polygons(b, layer):
    """Yield [ring in tile units, ...] for each polygon feature of one layer (MVT command stream)."""
    for f, w, (a, e) in ((f, w, v) for f, w, v in rg._fields(b, 0, len(b)) if f == 3 and w == 2):
        name, feats = None, []
        for g, w2, v in rg._fields(b, a, e):
            if g == 1:
                name = b[v[0]:v[1]].decode('utf-8')
            elif g == 2:
                feats.append(v)
        if name != layer:
            continue
        for fa, fe in feats:
            geom, gtype = [], 0
            for g, w2, v in rg._fields(b, fa, fe):
                if g == 3:
                    gtype = v
                elif g == 4:
                    geom = rg._packed(b, *v)
            if gtype != 3:
                continue
            rings, cur, x, y, i = [], None, 0, 0, 0
            while i < len(geom):
                cmd, cnt = geom[i] & 7, geom[i] >> 3
                i += 1
                if cmd in (1, 2):
                    for _ in range(cnt):
                        dx, dy = geom[i], geom[i + 1]
                        i += 2
                        x += (dx >> 1) ^ -(dx & 1)
                        y += (dy >> 1) ^ -(dy & 1)
                        if cmd == 1:
                            cur = [(x, y)]
                            rings.append(cur)
                        else:
                            cur.append((x, y))
            yield rings


def main():
    x0, y0 = tile_of(BOX[0], BOX[3])
    x1, y1 = tile_of(BOX[2], BOX[1])
    tiles = [(x, y) for x in range(x0, x1 + 1) for y in range(y0, y1 + 1)]
    fetch(tiles)
    W, H = (x1 - x0 + 1) * N, (y1 - y0 + 1) * N
    area = [0.0] * (W * H)                                  # building area per cell, as a share of the cell
    for tx, ty in tiles:
        p = os.path.join(CACHE, f'{Z}_{tx}_{ty}.pbf')
        if not os.path.exists(p):
            continue
        b = open(p, 'rb').read()
        ext = 4096
        for rings in polygons(b, 'building'):
            for r in rings:
                if len(r) < 3:
                    continue
                s = sum(r[i][0] * r[i - 1][1] - r[i - 1][0] * r[i][1] for i in range(len(r))) / 2
                cx = sum(q[0] for q in r) / len(r)
                cy = sum(q[1] for q in r) / len(r)
                i, j = int(cx / ext * N), int(cy / ext * N)
                if 0 <= i < N and 0 <= j < N:
                    # outer rings and holes have opposite signs, so a courtyard is taken away from its building
                    area[((ty - y0) * N + j) * W + (tx - x0) * N + i] += -s / (ext / N) ** 2
    # coverage over the 5 x 5 neighbourhood (summed-area table)
    S = [[0.0] * (W + 1) for _ in range(H + 1)]
    for j in range(H):
        row = 0.0
        for i in range(W):
            row += max(0.0, area[j * W + i])
            S[j + 1][i + 1] = S[j][i + 1] + row
    R = 2
    built = [[False] * W for _ in range(H)]
    for j in range(H):
        for i in range(W):
            a, c = max(0, i - R), min(W, i + R + 1)
            d, e = max(0, j - R), min(H, j + R + 1)
            built[j][i] = (S[e][c] - S[d][c] - S[e][a] + S[d][a]) / ((c - a) * (e - d)) >= COVER
    # drop specks (connected groups under MIN_CELLS)
    seen = [[False] * W for _ in range(H)]
    kept = 0
    for j in range(H):
        for i in range(W):
            if not built[j][i] or seen[j][i]:
                continue
            stack, group = [(i, j)], []
            seen[j][i] = True
            while stack:
                a, c = stack.pop()
                group.append((a, c))
                for u, v in ((a + 1, c), (a - 1, c), (a, c + 1), (a, c - 1)):
                    if 0 <= u < W and 0 <= v < H and built[v][u] and not seen[v][u]:
                        seen[v][u] = True
                        stack.append((u, v))
            if len(group) < MIN_CELLS:
                for a, c in group:
                    built[c][a] = False
            else:
                kept += len(group)
    print(f'urban: {kept} built-up cells of {W * H}')

    # trace the boundary: directed edges with the built cell on the left, chained into rings
    nxt = {}
    on = lambda i, j: 0 <= i < W and 0 <= j < H and built[j][i]
    for j in range(H):
        for i in range(W):
            if not built[j][i]:
                continue
            # corners (i, j) top-left; y grows downward (south) like tile pixels
            if not on(i, j - 1):
                nxt.setdefault((i + 1, j), []).append((i, j))          # top edge, east to west
            if not on(i, j + 1):
                nxt.setdefault((i, j + 1), []).append((i + 1, j + 1))  # bottom edge, west to east
            if not on(i - 1, j):
                nxt.setdefault((i, j), []).append((i, j + 1))          # left edge, north to south
            if not on(i + 1, j):
                nxt.setdefault((i + 1, j + 1), []).append((i + 1, j))  # right edge, south to north
    rings = []
    while nxt:
        start = next(iter(nxt))
        ring, cur = [start], start
        while True:
            outs = nxt.get(cur)
            if not outs:
                break
            nx = outs.pop()
            if not outs:
                del nxt[cur]
            if nx == start:
                break
            ring.append(nx)
            cur = nx
        if len(ring) >= 4:
            rings.append(ring)

    def lonlat(gx, gy):
        n = 2 ** Z * N
        X, Y = x0 * N + gx, y0 * N + gy
        return X / n * 360 - 180, math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * Y / n))))

    def smooth(r, k=2):
        for _ in range(k):                                   # Chaikin corner cutting: staircase -> soft outline
            out = []
            for a, b in zip(r, r[1:] + r[:1]):
                out += [(0.75 * a[0] + 0.25 * b[0], 0.75 * a[1] + 0.25 * b[1]), (0.25 * a[0] + 0.75 * b[0], 0.25 * a[1] + 0.75 * b[1])]
            r = out
        return r

    def signed(r):
        return sum(r[i][0] * r[i - 1][1] - r[i - 1][0] * r[i][1] for i in range(len(r))) / 2

    def inside(p, r):
        c = False
        for k in range(len(r)):
            a, b = r[k], r[k - 1]
            if (a[1] > p[1]) != (b[1] > p[1]) and p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]:
                c = not c
        return c

    rs = [smooth(r) for r in rings]
    outers = [r for r in rs if signed(r) > 0]                # in grid units (y down) outer rings come out positive
    holes = [r for r in rs if signed(r) <= 0]
    polys = [[o] for o in outers]
    for h in holes:
        for p in polys:
            if inside(h[0], p[0]):
                p.append(h)
                break
    def enc(r):
        ll = [lonlat(*q) for q in r]
        tol = 0.00012
        keep = rg_simplify(ll, tol)
        keep.append(keep[0])
        return [[round(lo, 5), round(la, 5)] for lo, la in keep]
    feats = [[enc(r) for r in p] for p in polys]
    with open(OUT, 'w') as f:
        json.dump(feats, f, separators=(',', ':'))
    print(f'urban: {len(feats)} polygons, {sum(len(p) - 1 for p in feats)} holes, {os.path.getsize(OUT) // 1024} KB')


def rg_simplify(pts, tol):
    """Douglas-Peucker on [(lon, lat)] in degrees."""
    if len(pts) < 4:
        return list(pts)
    keep = [False] * len(pts)
    keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        a, b = stack.pop()
        ax, ay = pts[a]
        bx, by = pts[b]
        dx, dy = bx - ax, by - ay
        L = math.hypot(dx, dy) or 1e-12
        best, bi = -1, -1
        for i in range(a + 1, b):
            d = abs((pts[i][0] - ax) * dy - (pts[i][1] - ay) * dx) / L
            if d > best:
                best, bi = d, i
        if best > tol:
            keep[bi] = True
            stack += [(a, bi), (bi, b)]
    return [p for p, k in zip(pts, keep) if k]


if __name__ == '__main__':
    main()
