#!/usr/bin/env python3
"""Bake road and rail bridges into data/bridges.json from OpenFreeMap tiles: the z12 tiles cached by build_sea.py
(raw/sea) say where road bridges are, the z14 tiles around them (raw/roads, fetched as needed) give their exact lines.

Every `transportation` line with brunnel=bridge is clipped to its tile, tile-edge pieces are stitched back into whole
bridges, and each gets a width by class and a peak deck height by length (longer bridges stand higher, `layer` >= 2 adds
3 m). The page raises the deck from the ground at both ends to that peak at the grade a road can climb (5%).
Metro viaducts (class transit) are left out: app.js already draws those.
Rail bridges come from the OSM rail extract (raw/trackside/rail_overpass.json.gz) instead: the z12 tiles generalise
rail geometry, which put the freight corridor's viaduct across Panvel station. A road bridge that crosses a railway at
ground level records where (metres along it), so the page can give the trains underneath clearance.
Output: [[kind (0 road, 1 rail), width m (road: asphalt), peak height m, encoded polyline, [metres along where it crosses rail],
(rail decks of several tracks) [encoded track lines]], ...].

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
# asphalt width by class, as app.js addRoadDetail draws roads (one-ways x0.8); the deck adds a 1.7 m pavement each side
ROAD_W = {'motorway': 11, 'trunk': 10.5, 'primary': 9.5, 'secondary': 8, 'tertiary': 7, 'minor': 5.5, 'service': 3.6}
WIDTH = {'motorway': 11, 'trunk': 10, 'primary': 9, 'secondary': 8, 'tertiary': 7, 'minor': 6, 'busway': 7, 'service': 5, 'rail': 5}
GRADE = 0.05


def height(length, layer):
    h = 2.5 if length < 80 else 4.5 if length < 200 else 6.5 if length < 500 else 9 if length < 1500 else 11 if length < 3000 else 14
    return h + (3 if layer >= 2 else 0)


def metres(a, b):
    return math.hypot((b[0] - a[0]) * KX, (b[1] - a[1]) * KY)


def rail_lines():
    """Bridge ways, a ground-level segment grid and tunnels from the OSM rail extract."""
    import gzip, collections
    d = json.load(gzip.open(os.path.join(ROOT, 'raw', 'trackside', 'rail_overpass.json.gz')))
    bridges, tunnels, grid = [], [], collections.defaultdict(list)
    for w in d['elements']:
        g, t = w.get('geometry'), w.get('tags', {})
        if not g:
            continue
        pts = [(p['lon'], p['lat']) for p in g]
        if t.get('bridge') not in (None, 'no'):
            bridges.append((int(t.get('layer') or 1), pts))
        elif t.get('tunnel') == 'yes':
            tunnels.append([1, encode(pts)])
        elif t.get('tunnel') in (None, 'no'):
            for a, b in zip(pts, pts[1:]):
                for cx in range(int(min(a[0], b[0]) * 500), int(max(a[0], b[0]) * 500) + 1):
                    for cy in range(int(min(a[1], b[1]) * 500), int(max(a[1], b[1]) * 500) + 1):
                        grid[(cx, cy)].append((a, b))
    return bridges, grid, tunnels


def near(p, line):
    """Distance in metres from p to a polyline, and the closest point."""
    best = (1e9, p)
    for a, b in zip(line, line[1:]):
        dx, dy = (b[0] - a[0]) * KX, (b[1] - a[1]) * KY
        L2 = dx * dx + dy * dy or 1e-12
        t = max(0, min(1, ((p[0] - a[0]) * KX * dx + (p[1] - a[1]) * KY * dy) / L2))
        q = (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)
        best = min(best, (metres(p, q), q))
    return best


def resample(pts, step=10):
    out, d = [pts[0]], 0.0
    for a, b in zip(pts, pts[1:]):
        L = metres(a, b); n = max(1, int(L // step))
        out += [(a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n) for k in range(1, n + 1)]
    return out


def spread(centre, track):
    """How far a track strays from the deck's centre line, metres."""
    return max(near(p, centre)[0] for p in resample(track, 20))


def merge_tracks(rail_bridges):
    """OSM draws a bridge per track: parallel track bridges (every point of one within 7 m of the other, along most of its
    length) become one deck on their mean line, carrying each track. Yields (layer, centre line, [track lines])."""
    group = list(range(len(rail_bridges)))
    find = lambda i: i if group[i] == i else find(group[i])
    lens = [sum(metres(a, b) for a, b in zip(p, p[1:])) for _, p in rail_bridges]
    for i, (_, a) in enumerate(rail_bridges):
        for j in range(i + 1, len(rail_bridges)):
            b = rail_bridges[j][1]
            # Long parallel tracks can start at opposite banks (Vashi).
            if min(metres(a[0], b[0]), metres(a[0], b[-1])) > 1000 or min(lens[i], lens[j]) < 0.7 * max(lens[i], lens[j]):
                continue
            short, long_ = (a, b) if lens[i] <= lens[j] else (b, a)
            if all(near(p, long_)[0] < 7 for p in resample(short, 25)):
                group[find(j)] = find(i)
    sets = {}
    for i in range(len(rail_bridges)):
        sets.setdefault(find(i), []).append(i)
    for members in sets.values():
        base = max(members, key=lambda i: lens[i])
        tracks = [rail_bridges[i][1] for i in members]
        if len(tracks) == 1:
            yield rail_bridges[base][0], tracks[0], tracks
            continue
        centre = []
        for p in resample(rail_bridges[base][1], 10):
            qs = [near(p, t)[1] for t in tracks]
            centre.append((sum(q[0] for q in qs) / len(qs), sum(q[1] for q in qs) / len(qs)))
        yield max(rail_bridges[i][0] for i in members), centre, tracks


def join_pieces(bridges):
    """OSM splits one structure into several bridge ways (a sea bridge into spans, a flyover into its ramps). An end that
    meets another bridge of the same kind (within 3 m) is joined: it stays at the deck height instead of ramping to the
    ground (sea level in a creek), and joined bridges share the highest peak of their group. Appends the joined ends
    (bit 1 start, bit 2 end) to each bridge."""
    import collections
    grid = collections.defaultdict(set)
    cell = 0.0005
    for i, b in enumerate(bridges):
        for a, c in zip(b[7], b[7][1:]):
            for gx in range(int(min(a[0], c[0]) / cell) - 1, int(max(a[0], c[0]) / cell) + 2):
                for gy in range(int(min(a[1], c[1]) / cell) - 1, int(max(a[1], c[1]) / cell) + 2):
                    grid[(gx, gy)].add(i)
    group = list(range(len(bridges)))
    find = lambda i: i if group[i] == i else find(group[i])
    flags = [0] * len(bridges)
    for i, b in enumerate(bridges):
        for bit, p in ((1, b[7][0]), (2, b[7][-1])):
            for j in grid.get((int(p[0] / cell), int(p[1] / cell)), ()):
                if j != i and bridges[j][0] == b[0] and near(p, bridges[j][7])[0] < 3:
                    flags[i] |= bit
                    group[find(j)] = find(i)
    peak = {}
    for i, b in enumerate(bridges):
        peak[find(i)] = max(peak.get(find(i), 0), b[2])
    for i, b in enumerate(bridges):
        if flags[i]:
            b[2] = peak[find(i)]
        b.append(flags[i])
    print('joined bridge ends:', sum(bin(f).count('1') for f in flags))


def crossings(pts, grid):
    """Metres along pts where it crosses a ground-level railway."""
    out, s = [], 0.0
    for a, b in zip(pts, pts[1:]):
        seen = set()
        for cx in range(int(min(a[0], b[0]) * 500), int(max(a[0], b[0]) * 500) + 1):
            for cy in range(int(min(a[1], b[1]) * 500), int(max(a[1], b[1]) * 500) + 1):
                for c, d in grid.get((cx, cy), ()):
                    if (c, d) in seen:
                        continue
                    seen.add((c, d))
                    r = (b[0] - a[0], b[1] - a[1]); q = (d[0] - c[0], d[1] - c[1])
                    den = r[0] * q[1] - r[1] * q[0]
                    if abs(den) < 1e-18:
                        continue
                    t = ((c[0] - a[0]) * q[1] - (c[1] - a[1]) * q[0]) / den
                    u = ((c[0] - a[0]) * r[1] - (c[1] - a[1]) * r[0]) / den
                    if 0 <= t <= 1 and 0 <= u <= 1:
                        out.append(round(s + t * metres(a, b)))
        s += metres(a, b)
    return sorted(set(out))


def bridge_parts(tiles, to_lonlat, structure='bridge'):
    """(class, layer, asphalt width m, [(lon, lat)]) for each road bridge line clipped to its tile."""
    parts = []
    for (tx, ty), data in tiles:
        for props, extent, lines in rg.decode_lines(data, 'transportation'):
            cls = props.get('class')
            if props.get('brunnel') != structure or cls not in WIDTH or cls == 'rail':
                continue
            w = ROAD_W.get(cls, 5) * (0.8 if props.get('oneway') == 1 else 1)
            for line in lines:
                for piece in rg.clip(line, 0, extent):
                    parts.append((cls, int(props.get('layer') or 1), w, [to_lonlat(tx * extent + x, ty * extent + y, extent) for x, y in piece]))
    return parts


def main():
    rail_bridges, rail_grid, tunnels = rail_lines()
    # z12 tiles find where the road bridges are; their z14 tiles (the ones the page draws roads from, not generalised)
    # give the geometry, so a deck lies exactly on its road
    z12 = []
    for path in sorted(glob.glob(os.path.join(CACHE, f'{Z}_*.pbf'))):
        tx, ty = map(int, os.path.basename(path)[:-4].split('_')[1:])
        z12.append(((tx, ty), open(path, 'rb').read()))
    rough = bridge_parts(z12, lonlat)
    need = rg.tiles_for([(a, b) for _, _, _, pts in rough for a, b in zip(pts, pts[1:])], pad=0)
    print(len(rough), 'z12 bridge pieces ->', len(need), 'z14 tiles')
    z14 = rg.fetch_tiles(need)
    parts = bridge_parts(sorted(z14.items()), rg.lonlat)
    # Include road tiles used for buses even when no bridge is nearby.
    tiles = ((tuple(map(int, os.path.basename(path)[:-4].split('_')[1:])), open(path, 'rb').read())
             for path in sorted(glob.glob(os.path.join(rg.CACHE, '14_*.pbf'))))
    tunnels.extend([0, encode(pts)] for _, _, _, pts in bridge_parts(tiles, rg.lonlat, 'tunnel'))
    with open(os.path.join(os.path.dirname(OUT), 'tunnels.json'), 'w') as f:
        json.dump(tunnels, f, separators=(',', ':'))
    print(len(tunnels), 'tunnel pieces')
    # stitch pieces that meet end to end at a tile edge (exactly two ends at the point, same class)
    # ends closer than 1.5 m are one point: each tile quantises its own copy of a line, so the two halves of a bridge
    # cut at a z14 tile edge end a few centimetres apart (unjoined, each half ramped down to the ground: dips and gaps)
    cell, snap, where = 1e-5, 1.5, {}
    ends = {}
    for i, (c, l, w, pts) in enumerate(parts):
        for e in (0, 1):
            p = pts[-e]; gx, gy = int(p[0] / cell), int(p[1] / cell)
            k = next((kk for dx in (-1, 0, 1) for dy in (-1, 0, 1) for kk, q in where.get((gx + dx, gy + dy), ())
                      if metres(p, q) < snap), None)
            if k is None:
                k = (gx, gy, len(ends)); where.setdefault((gx, gy), []).append((k, p))
            ends.setdefault(k, []).append((i, e))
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
            seg = parts[cur][3]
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
        bridges.append([0, round(parts[i][2], 1), round(peak, 1), encode(pts), round(length), crossings(pts, rail_grid), [], pts])
    for layer, pts, tracks in merge_tracks(rail_bridges):
        length = sum(metres(a, b) for a, b in zip(pts, pts[1:]))
        if length < 25:
            continue
        pts = simplify(pts, 0.8)
        peak = min(height(length, layer) * 0.8, GRADE * length / 2)
        if peak >= 0.8:
            w = WIDTH['rail'] + max(spread(pts, t) for t in tracks) * 2 if len(tracks) > 1 else WIDTH['rail']
            bridges.append([1, round(w, 1), round(peak, 1), encode(pts), round(length), [],
                            [encode(simplify(t, 0.3)) for t in tracks] if len(tracks) > 1 else [], pts])
    join_pieces(bridges)
    bridges.sort(key=lambda b: -b[4])
    print(len(parts), 'pieces ->', len(bridges), 'bridges;', sum(b[4] for b in bridges) / 1000, 'km;',
          sum(1 for b in bridges if b[0]), 'rail; longest', [(b[4], b[2]) for b in bridges[:6]],
          '; road bridges over rail:', sum(1 for b in bridges if b[5]))
    with open(OUT, 'w') as f:
        json.dump([b[:4] + [b[5], b[6], b[8]] for b in bridges], f, separators=(',', ':'))
    print(f'{OUT}: {os.path.getsize(OUT) / 1e3:.0f} KB')


if __name__ == '__main__':
    main()
