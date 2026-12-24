#!/usr/bin/env python3
"""Road centre lines for the three.js city (city3d/layers/roads.js); format in city3d/CONTRACT.md, "Roads".
Reads raw/city/roads.parquet, raw/city/building.parquet, data/3d/bridges.json (scripts/build_3d_bridges.mjs), data/tunnels.json.
    raw/city/venv/bin/python scripts/build_3d_roads.py [bridges.json, folder to write]"""
import collections, gzip, json, math, os, sys
import numpy as np
import pyarrow.parquet as pq
import shapely

import airfield

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
BRIDGES, OUT = sys.argv[1:3] if len(sys.argv) > 2 else (f'{ROOT}/data/3d/bridges.json', f'{ROOT}/data/3d/roads')
LON0, LAT0, Z = 72.87, 19.08, 14
WORLD = 40075016.686 * math.cos(math.radians(LAT0)); TILE = WORLD / 2 ** Z; UNIT = TILE / 8192
mx = lambda lon: (lon + 180) / 360
my = lambda lat: (1 - np.arcsinh(np.tan(np.radians(lat))) / np.pi) / 2
MX0, MY0 = mx(LON0), float(my(LAT0))


def local(ll):
    return np.column_stack(((mx(ll[:, 0]) - MX0) * WORLD, (my(ll[:, 1]) - MY0) * WORLD))


CLASSES = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'residential', 'unclassified', 'living_street', 'service', 'unknown',
           'pedestrian', 'track', 'footway', 'path', 'steps', 'cycleway']
#          half width: single two-way line / one carriageway of a dual road
HW = [7.0, 7.0, 6.4, 5.4, 4.2, 2.8, 2.8, 2.3, 2.0, 2.2, 2.6, 1.6, 1.1, 0.9, 1.0, 1.1]
HWD = [6.2, 5.8, 5.4, 4.6, 3.6, 2.8, 2.8, 2.3, 2.0, 2.2, 2.6, 1.6, 1.1, 0.9, 1.0, 1.1]
PAVE = [0, 2.0, 2.6, 2.2, 1.8, 1.4, 1.2, 0, 0, 0, 0, 0, 0, 0, 0, 0]
ONEWAY, LINK, BRIDGE, TUNNEL, PAVED, DIVIDED, RIGHT, CONCRETE = (1 << i for i in range(8))


def polyline(s):
    pts, i, la, lo = [], 0, 0, 0
    while i < len(s):
        for k in range(2):
            r = sh = 0
            while True:
                b = ord(s[i]) - 63; i += 1; r |= (b & 31) << sh; sh += 5
                if b < 32:
                    break
            d = ~(r >> 1) if r & 1 else r >> 1
            if k:
                lo += d
            else:
                la += d
        pts.append((lo / 1e5, la / 1e5))
    return local(np.array(pts))


def length(p):
    return float(np.hypot(*np.diff(p, axis=0).T).sum())


def resample(p, step):
    """Points every `step` m (at least 3) with unit directions."""
    d = np.hypot(*np.diff(p, axis=0).T); s = np.concatenate(([0], np.cumsum(d))); L = s[-1]
    n = max(3, int(L / step) + 1); t = (np.arange(n) + 0.5) / n * L
    i = np.clip(np.searchsorted(s, t, 'right') - 1, 0, len(d) - 1)
    u = (p[i + 1] - p[i]) / np.maximum(d[i], 1e-6)[:, None]
    return p[i] + u * (t - s[i])[:, None], u, t


def load():
    t = pq.read_table(f'{ROOT}/raw/city/roads.parquet')
    geo = shapely.from_wkb(t['geometry'].to_numpy(zero_copy_only=False))
    cls, sub = t['class'].to_pylist(), t['subclass'].to_pylist()
    ll, idx = shapely.get_coordinates(geo, return_index=True)
    starts = np.searchsorted(idx, np.arange(len(geo) + 1))
    xy = local(ll); key = np.round(ll * 1e7).astype(np.int64); key = (key[:, 0] << 32) | key[:, 1]
    field = airfield.zone(); shapely.prepare(field)
    airside = shapely.contains(field, geo)               # lanes among the aircraft belong to the airport layer
    segs = []
    for i in range(len(geo)):
        a, b = starts[i], starts[i + 1]
        if b - a < 2 or sub[i] in ('sidewalk', 'crosswalk'):
            continue
        lo, la = ll[a]
        if not (72.66 < lo < 73.49 and 18.61 < la < 19.69):     # the ground lattice
            continue
        c = CLASSES.index('path' if cls[i] == 'bridleway' else cls[i] or 'unknown')
        if airside[i] and c >= CLASSES.index('residential'):
            continue
        segs.append((c, LINK if sub[i] == 'link' else 0, key[a:b], xy[a:b]))
    return segs


def split_at_junctions(segs):
    deg = [collections.Counter(), collections.Counter()]          # cars, feet
    for c, _, k, _ in segs:
        d = deg[c >= 12]
        for j, v in enumerate(k.tolist()):
            d[v] += 1 if j in (0, len(k) - 1) else 2
    out = []
    for c, f, k, p in segs:
        d = deg[c >= 12]; k = k.tolist(); a = 0
        for j in range(1, len(k)):
            if j == len(k) - 1 or d[k[j]] >= 3:
                out.append([c, f, k[a], k[j], p[a:j + 1]]); a = j
    return out


def along_lines(edges, lines, flag):
    """Flag (splitting where needed) the stretches that run along one of `lines` (bridges or tunnels): same place, same heading, and
    no other road clearly nearer to that line, or the street beside a flyover would go up with it."""
    grid = collections.defaultdict(list); CELL = 40.0
    for n, p in enumerate(lines):
        s = 0.0
        for a, b in zip(p, p[1:]):
            for i in range(int((min(a[0], b[0]) - 6) // CELL), int((max(a[0], b[0]) + 6) // CELL) + 1):
                for j in range(int((min(a[1], b[1]) - 6) // CELL), int((max(a[1], b[1]) + 6) // CELL) + 1):
                    d = b - a; L = math.hypot(*d)
                    if L > 0.1:
                        grid[(i, j)].append((a[0], a[1], d[0] / L, d[1] / L, L, n, s))
            s += math.hypot(*(b - a))

    def near(q, u):                                         # {(line, stretch of 6 m): distance}
        out = {}
        for ax, ay, ux, uy, L, n, s in grid.get((int(q[0] // CELL), int(q[1] // CELL)), ()):
            px, py = q[0] - ax, q[1] - ay; t = px * ux + py * uy
            if -2 < t < L + 2 and abs(px * uy - py * ux) < 4.5 and abs(u[0] * ux + u[1] * uy) > 0.95:
                k = (n, int((s + t) // 6)); out[k] = min(out.get(k, 9), abs(px * uy - py * ux))
        return out

    best, found = {}, {}
    for e, (c, f, k0, k1, p) in enumerate(edges):
        if c < 10:
            lo, hi = p.min(0) // CELL, p.max(0) // CELL
            if any((i, j) in grid for i in range(int(lo[0]), int(hi[0]) + 1) for j in range(int(lo[1]), int(hi[1]) + 1)):
                q, u, t = resample(p, 5); found[e] = [near(q[i], u[i]) for i in range(len(q))], t
                for m in found[e][0]:
                    for k, d in m.items():
                        best[k] = min(best.get(k, 9), d)
    mine = lambda m: any(d < 1.5 + min(best.get((n, k + i), 9) for i in (-1, 0, 1)) for (n, k), d in m.items())

    out, n, crossed = [], 0, 0; tips = np.array([q for p in lines for q in (p[0], p[-1])])
    for i, e in enumerate(edges):
        c, f, k0, k1, p = e
        if i not in found:
            out.append(e); continue
        m, t = found[i]; on = [k for k, d in enumerate(m) if d]; m = [mine(d) for d in m]; L = length(p)
        whole = np.mean(m) > 0.75
        if whole and t[on[0]] < 6 and t[on[-1]] > L - 6:
            out.append([c, f | flag, k0, k1, p]); n += 1; continue
        # runs of at least 20 m; a road that is mostly bridge is one from where the deck begins to where it ends, the rest is on the ground
        cuts, i = [(max(0, t[on[0]] - 2.5), min(L, t[on[-1]] + 2.5))] if whole else [], len(m) if whole else 0
        while i < len(m):
            j = i
            while j < len(m) and m[j] == m[i]:
                j += 1
            if m[i] and (j - i) * L / len(m) >= 20:
                cuts.append((0 if i == 0 else t[i] - 2.5, L if j == len(m) else t[j - 1] + 2.5))
            i = j
        if not cuts:
            out.append(e); continue
        s = np.concatenate(([0], np.cumsum(np.hypot(*np.diff(p, axis=0).T))))
        at = lambda v: np.array([np.interp(v, s, p[:, 0]), np.interp(v, s, p[:, 1])])
        # a road joins a bridge or tunnel where that ends; one that only crosses it at a narrow angle stays what it is
        turns = lambda cut: [v for v in cut if 3 < v < L - 3]
        real = [c for c in cuts if c[1] - c[0] > 120 or not turns(c) or any(np.hypot(*(tips - at(v)).T).min() < 20 for v in turns(c))]
        crossed += len(cuts) - len(real); cuts = real
        if not cuts:
            out.append(e); continue
        marks = sorted({0.0, L, *[min(L, max(0, v)) for cut in cuts for v in cut]})
        marks = [v for v in marks if v in (0.0, L) or 3 < v < L - 3]
        for i, (a, b) in enumerate(zip(marks, marks[1:])):
            inside = any(x - 3.5 <= (a + b) / 2 <= y + 3.5 for x, y in cuts)
            part = np.vstack([at(a), p[(s > a + 0.3) & (s < b - 0.3)], at(b)])
            ka = k0 if i == 0 else ('c', len(out), i); kb = k1 if i == len(marks) - 2 else ('c', len(out), i + 1)
            if i:
                ka = out[-1][3]
            out.append([c, f | (flag if inside else 0), ka, kb, part]); n += inside
    # a street right under a flyover for most of its length: the bigger road has the deck, the street stays on the ground
    up = [i for i, e in enumerate(out) if e[1] & flag and e[0] < 8]; put = collections.defaultdict(list); under = 0
    pos = {i: resample(out[i][4], 3) for i in up}
    for i in up:
        for q, u in zip(*pos[i][:2]):
            put[(int(q[0] // 5), int(q[1] // 5))].append((out[i][0], q[0], q[1], u[0], u[1]))
    for i in up:
        c, on = out[i][0], 0
        for q, u in zip(*pos[i][:2]):
            a, b = int(q[0] // 5), int(q[1] // 5)
            on += any(o[0] < c and math.hypot(o[1] - q[0], o[2] - q[1]) < 3 and abs((o[1] - q[0]) * u[1] - (o[2] - q[1]) * u[0]) < 2.2 and abs(o[3] * u[0] + o[4] * u[1]) > 0.97
                      for x in (a - 1, a, a + 1) for y in (b - 1, b, b + 1) for o in put.get((x, y), ()))
        if on * 3 > 25 and on > 0.5 * len(pos[i][0]):
            out[i][1] &= ~flag; under += 1
    print('flag', flag, n, 'only crossed', crossed, 'right under one', under)
    return out


def chain(edges):
    """Join edges that only continue one another, so bends are mitred and markings run on."""
    at = collections.defaultdict(list)
    for i, (c, f, k0, k1, p) in enumerate(edges):
        at[(c >= 12, k0)].append(i); at[(c >= 12, k1)].append(i)
    used, out = [False] * len(edges), []
    for i in range(len(edges)):
        if used[i]:
            continue
        used[i] = True
        c, f, k0, k1, p = edges[i]; parts = collections.deque([p])
        for tail in (True, False):
            k = k1 if tail else k0
            while True:
                nb = at[(c >= 12, k)]
                if len(nb) != 2:
                    break
                j = nb[0] if not used[nb[0]] else nb[1]
                if used[j]:
                    break
                c2, f2, a, b, q = edges[j]
                if (c2, f2) != (c, f):
                    break
                # keep the digitised direction: a flip would move the median of a dual road to the wrong side
                if a != k if tail else b != k:
                    q, a, b = q[::-1], b, a
                used[j] = True
                if tail:
                    parts.append(q[1:]); k = b
                else:
                    parts.appendleft(q[:-1]); k = a
            if tail:
                k1 = k
            else:
                k0 = k
        p = np.vstack(parts)
        keep = np.concatenate(([True], np.hypot(*np.diff(p, axis=0).T) > 0.3))
        p = p[keep]
        if len(p) < 2:
            continue
        p = shapely.get_coordinates(shapely.simplify(shapely.linestrings(p), 0.45))
        out.append(dict(c=c, f=f, k0=k0, k1=k1, p=p, sep=0.0))
    return out


def dual(roads):
    """Two parallel one-way lines, opposite ways, 8 to 30 m apart, same class: a dual carriageway."""
    CELL, grid = 40.0, collections.defaultdict(list)
    for i, r in enumerate(roads):
        if r['c'] > 4 or r['f'] & (LINK | TUNNEL):
            continue
        for a, b in zip(r['p'], r['p'][1:]):
            d = b - a; L = math.hypot(*d)
            if L < 0.3:
                continue
            for x in range(int((min(a[0], b[0]) - 31) // CELL), int((max(a[0], b[0]) + 31) // CELL) + 1):
                for y in range(int((min(a[1], b[1]) - 31) // CELL), int((max(a[1], b[1]) + 31) // CELL) + 1):
                    grid[(x, y)].append((i, r['c'], a[0], a[1], d[0] / L, d[1] / L, L))
    n = 0
    for i, r in enumerate(roads):
        if r['c'] > 4 or r['f'] & (LINK | TUNNEL):
            continue
        q, u, _ = resample(r['p'], 14); seps, sides = [], []
        for (x, y), (vx, vy) in zip(q, u):
            best = 99
            for j, c, ax, ay, ux, uy, L in grid.get((int(x // CELL), int(y // CELL)), ()):
                if j == i or c != r['c'] or vx * ux + vy * uy > -0.94:
                    continue
                px, py = x - ax, y - ay; t = px * ux + py * uy
                if not 0 <= t <= L:
                    continue
                fx, fy = ax + ux * t - x, ay + uy * t - y; d = math.hypot(fx, fy)
                if 7.5 < d < 30 and abs(fx * vx + fy * vy) < 0.35 * d and d < best:
                    best, side = d, -fx * vy + fy * vx        # +: partner on the right (z is south)
            if best < 99:
                seps.append(best); sides.append(side > 0)
        if len(seps) >= 0.55 * len(q):
            r['sep'] = float(np.median(seps)); r['f'] |= DIVIDED | ONEWAY | (RIGHT if np.mean(sides) >= 0.5 else 0); n += 1
    print('dual carriageway pieces', n)


def widths(roads):
    """Class width, shrunk so that it does not cut into buildings; footpaths only where there is room."""
    t = pq.read_table(f'{ROOT}/raw/city/building.parquet', columns=['geometry', 'is_underground'])
    g = shapely.from_wkb(t['geometry'].to_numpy(zero_copy_only=False))
    g = g[~np.nan_to_num(t['is_underground'].to_numpy(zero_copy_only=False).astype(float)).astype(bool)]
    ll = shapely.get_coordinates(g); g = shapely.set_coordinates(g.copy(), local(ll)); tree = shapely.STRtree(g)
    print('buildings', len(g))
    pts, own = [], []
    for i, r in enumerate(roads):
        q, _, _ = resample(r['p'], 12); pts.append(q); own.append(np.full(len(q), i))
    pts, own = np.vstack(pts), np.concatenate(own)
    print('samples', len(pts))
    free = np.full(len(pts), 14.0)
    for a in range(0, len(pts), 200000):
        (ii, _), d = tree.query_nearest(shapely.points(pts[a:a + 200000]), max_distance=14, return_distance=True, all_matches=False)
        free[a + ii] = d
    starts = np.searchsorted(own, np.arange(len(roads) + 1))
    for i, r in enumerate(roads):
        d = free[starts[i]:starts[i + 1]]; d = d[d > 0.2]           # inside a footprint: the road runs under it, or bad data
        room = float(np.percentile(d, 18)) if len(d) else 14.0
        c = r['c']; dv = r['f'] & DIVIDED
        hw = HWD[c] if dv else HW[c]
        if r['f'] & LINK:
            hw = min(hw, 3.2)
        if dv:
            hw = min(hw, (r['sep'] - 0.7) / 2)
        floor = 0.6 if c >= 12 else 1.2 if c >= 5 else 2.2
        r['hw'] = max(floor, min(hw, room - 0.15))
        pave = min(PAVE[c], room - r['hw'] - 0.15) if not r['f'] & (LINK | BRIDGE | TUNNEL) else 0
        r['pave'] = pave if pave >= 0.8 else 0.0
        if r['pave']:
            r['f'] |= PAVED


def surface(roads):
    """Much of Mumbai's arterial network is white cement concrete: fixed where known (Marine Drive, the Western Express
    Highway), else by neighbourhood."""
    for r in roads:
        c = r['c']
        if c > 4:
            continue
        x, z = r['p'][len(r['p']) // 2]
        lon = (x / WORLD + MX0) * 360 - 180; lat = math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * (z / WORLD + MY0)))))
        h = math.sin(int(x // 900) * 127.1 + int(z // 900) * 311.7 + c * 74.7) * 43758.5453 % 1
        marine = 18.922 < lat < 18.956 and 72.812 < lon < 72.826 and c <= 3
        weh = c == 1 and 19.055 < lat < 19.26 and 72.835 < lon < 72.875
        if marine or weh or h < [0.5, 0.55, 0.45, 0.35, 0.3][c]:
            r['f'] |= CONCRETE


def along(p, d):
    """Point and direction d metres into a line."""
    for a, b in zip(p, p[1:]):
        L = math.hypot(*(b - a))
        if d <= L and L > 0:
            return a + (b - a) * (d / L), (b - a) / L
        d -= L
    a, b = p[-2], p[-1]
    return b, (b - a) / (math.hypot(*(b - a)) or 1)


def junctions(roads):
    """How far each end is cut back so that the arms of a junction meet without overlapping."""
    at = collections.defaultdict(list)
    for r in roads:
        r['trim'], r['end'], r['len'] = [0.0, 0.0], [0, 0], length(r['p'])
        if r['f'] & (BRIDGE | TUNNEL):
            continue
        for e, k in enumerate((r['k0'], r['k1'])):
            at[(r['c'] >= 12, k)].append((r, e))
    nodes = []
    for (foot, _), arms in at.items():
        if len(arms) < 2 or foot:
            continue
        info = []
        for r, e in arms:
            p = r['p'] if e == 0 else r['p'][::-1]
            _, u = along(p, min(6.0, r['len'] / 2))
            info.append((r, e, p, u))
        big = sum(1 for r, *_ in info if r['c'] <= 4) >= 3
        for i, (r, e, p, u) in enumerate(info):
            s = 0.3
            for j, (o, _, _, v) in enumerate(info):
                if i == j:
                    continue
                cos = float(u @ v); sin = abs(float(u[0] * v[1] - u[1] * v[0]))
                if sin > 0.17:
                    s = max(s, min((o['hw'] + r['hw'] * cos) / sin, 2.6 * max(o['hw'], r['hw'])))
                elif cos > 0:
                    s = max(s, 1.5)
            r['trim'][e] = min(s, r['len'] * 0.46, 60.0)
            if len(arms) >= 3:
                r['end'][e] = 2 if big else 1
        out = []
        for r, e, p, _ in info:
            q, u = along(p, r['trim'][e])
            out.append((q, u, r['hw'], r['c'], r['f']))
        nodes.append((info[0][2][0], len(arms), out))
    return nodes


def vint(out, v):
    v = int(v)
    while v >= 128:
        out.append(v & 127 | 128); v >>= 7
    out.append(v)


def sint(out, v):
    v = int(round(v)); vint(out, v * 2 if v >= 0 else -v * 2 - 1)


def write(roads, nodes):
    tiles = collections.defaultdict(lambda: ([], []))
    tx = lambda x: int(math.floor((x / WORLD + MX0) * 2 ** Z)); ty = lambda z: int(math.floor((z / WORLD + MY0) * 2 ** Z))
    CHUNK = 380.0
    for r in roads:
        p, L = r['p'], r['len']
        n = max(1, int(math.ceil(L / CHUNK)))
        s = np.concatenate(([0], np.cumsum(np.hypot(*np.diff(p, axis=0).T))))
        at = lambda v: np.array([np.interp(v, s, p[:, 0]), np.interp(v, s, p[:, 1])])
        for i in range(n):
            a, b = L * i / n, L * (i + 1) / n
            q = p if n == 1 else np.vstack([at(a), p[(s > a + 0.5) & (s < b - 0.5)], at(b)])
            m = at((a + b) / 2)
            trim = [r['trim'][0] if i == 0 else 0, r['trim'][1] if i == n - 1 else 0]
            end = [r['end'][0] if i == 0 else 0, r['end'][1] if i == n - 1 else 0]
            tiles[(tx(m[0]), ty(m[1]))][0].append((r, q, a, trim, end))
    for node in nodes:
        tiles[(tx(node[0][0]), ty(node[0][1]))][1].append(node)
    for f in os.listdir(OUT) if os.path.isdir(OUT) else []:
        os.remove(f'{OUT}/{f}')
    os.makedirs(OUT, exist_ok=True)
    total = 0
    for (x, y), (ps, ns) in tiles.items():
        ox, oz = (x / 2 ** Z - MX0) * WORLD, (y / 2 ** Z - MY0) * WORLD
        U = lambda q: np.round((q - (ox, oz)) / UNIT).astype(int)
        o = bytearray([1]); vint(o, len(ps)); vint(o, len(ns))
        for r, q, s0, trim, end in ps:
            o += bytes((r['c'], r['f'], min(255, round(r['hw'] * 10)), min(255, round(r['pave'] * 10)), min(255, round(r['sep'] * 5)),
                        round(trim[0] * 4), round(trim[1] * 4), end[0] | end[1] << 2))
            vint(o, round(s0)); vint(o, len(q))
            prev = (0, 0)
            for a, b in U(q).tolist():
                sint(o, a - prev[0]); sint(o, b - prev[1]); prev = (a, b)
        for c, deg, arms in ns:
            cx, cy = U(c).tolist(); sint(o, cx); sint(o, cy); o += bytes((min(255, deg), len(arms[:12])))
            for q, u, hw, cls, f in arms[:12]:
                a, b = U(q).tolist(); sint(o, a - cx); sint(o, b - cy)
                o += bytes((round(math.atan2(u[1], u[0]) / (2 * math.pi) * 256) % 256, min(255, round(hw * 10)), cls, f))
        data = gzip.compress(bytes(o), 9, mtime=0); total += len(data)
        open(f'{OUT}/{x}_{y}.bin', 'wb').write(data)
    json.dump({'tiles': [f'{x}_{y}' for x, y in sorted(tiles)]}, open(f'{OUT}/index.json', 'w'), separators=(',', ':'))
    print('tiles', len(tiles), 'MB', round(total / 1e6, 2), 'pieces', sum(len(v[0]) for v in tiles.values()), 'nodes', len(nodes))


def main():
    segs = load(); print('segments', len(segs))
    edges = split_at_junctions(segs); print('edges', len(edges))
    br = [polyline(b[3]) for b in json.load(open(BRIDGES)) if b[0] == 0]
    tn = [polyline(b[1]) for b in json.load(open(f'{ROOT}/data/tunnels.json')) if b[0] == 0]
    print('road bridges', len(br), 'road tunnels', len(tn))
    edges = along_lines(edges, br, BRIDGE)
    edges = along_lines(edges, tn, TUNNEL)
    roads = chain(edges); print('pieces', len(roads))
    for r in roads:
        if r['f'] & LINK:
            r['f'] |= ONEWAY
    dual(roads)
    widths(roads)
    surface(roads)
    write(roads, junctions(roads))


if __name__ == '__main__':
    main()
