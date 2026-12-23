"""Plan positions for the rail layer of the 3D city -> data/3d/rail/rail.json.gz (metres, city3d local frame:
x east, z south; stored as decimetre integers, centimetres for platform bays). Heights are worked out in the browser (bridge decks, ground).
Run: raw/city/venv/bin/python scripts/build_3d_rail.py"""
import gzip, json, math, os, zlib
from collections import defaultdict
import numpy as np
import pyarrow.parquet as pq
import shapely as sh
from shapely.geometry import LineString, Point, Polygon
from shapely.strtree import STRtree

ROOT = os.path.join(os.path.dirname(__file__), '..')
LON0, LAT0 = 72.87, 19.08
WORLD = 40075016.686 * math.cos(math.radians(LAT0))
ELEV = {'M1': 13, 'M2A': 13, 'M2B': 13, 'M7': 13, 'NM1': 11, 'MONO': 10, 'M3': -14}
BOX = (72.72, 18.80, 73.25, 19.50)          # Greater Mumbai, Navi Mumbai, Thane, up to Virar and Kalyan's edge


def mx(lon): return (lon + 180) / 360
def my(lat): return (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2
def loc(lon, lat): return ((mx(lon) - mx(LON0)) * WORLD, (my(lat) - my(LAT0)) * WORLD)
def load(n): return json.load(open(os.path.join(ROOT, 'data', n + '.json')))
def dm(pts): return [int(round(v * 10)) for p in pts for v in p[:2]]
def h(*a): return zlib.crc32(repr(a).encode()) / 2**32          # the same city on every run


def decode(s, f):
    out, i, la, lo = [], 0, 0, 0
    while i < len(s):
        for k in range(2):
            r = sh = 0
            while True:
                b = ord(s[i]) - 63; i += 1; r |= (b & 31) << sh; sh += 5
                if b < 32: break
            d = ~(r >> 1) if r & 1 else r >> 1
            if k: lo += d
            else: la += d
        out.append((lo / f, la / f))
    return out


def inbox(p): return BOX[0] < p[0] < BOX[2] and BOX[1] < p[1] < BOX[3]


def along(line, step, start=0.0):
    """(point, unit direction, distance) every step metres along a LineString"""
    s = start
    while s <= line.length:
        p, a, b = line.interpolate(s), line.interpolate(max(0, s - 1)), line.interpolate(min(line.length, s + 1))
        d = math.hypot(b.x - a.x, b.y - a.y) or 1
        yield (p.x, p.y), ((b.x - a.x) / d, (b.y - a.y) / d), s
        s += step


class Cells:
    def __init__(self, size): self.size, self.g = size, defaultdict(list)
    def add(self, x, z, v): self.g[(int(x // self.size), int(z // self.size))].append((x, z, v))
    def near(self, x, z, r):
        n = int(r // self.size) + 1
        for i in range(int(x // self.size) - n, int(x // self.size) + n + 1):
            for j in range(int(z // self.size) - n, int(z // self.size) + n + 1):
                for q in self.g.get((i, j), ()):
                    if (q[0] - x) ** 2 + (q[1] - z) ** 2 <= r * r: yield q


# ---------- tracks ----------
net = load('network')
lines = {l['id']: l for l in net['lines']}
metro_shapes = defaultdict(list)
for i, shape in enumerate(net['shapes']):
    lid = net['shape_line'][i]
    if lines[lid]['mode'] == 'metro':
        metro_shapes[lid].append(LineString([loc(*p) for p in decode(shape['e'], 1e6)]))

mgrid = Cells(40)
for lid, ls in metro_shapes.items():
    for l in ls:
        for p, d, s in along(l, 8): mgrid.add(p[0], p[1], (d, lid))

tracks, dropped = [], 0
for flag, enc in load('rails'):
    ll = decode(enc, 1e6)
    if len(ll) < 2 or not inbox(ll[0]): continue
    pts = [loc(*p) for p in ll]
    l = LineString(pts)
    # metro track is drawn on its viaduct from the line's shape, not here
    hit = tot = 0
    for p, d, s in along(l, 20):
        tot += 1
        hit += any(abs(d[0] * q[2][0][0] + d[1] * q[2][0][1]) > 0.95 for q in mgrid.near(p[0], p[1], 7))
    if tot and hit / tot > 0.7:
        dropped += 1
        continue
    tracks.append((flag, pts, l))
print('tracks', len(tracks), 'metro duplicates dropped', dropped)

tgrid = Cells(30)                                   # every 4 m of every track, with its direction
for i, (f, pts, l) in enumerate(tracks):
    for p, d, s in along(l, 4): tgrid.add(p[0], p[1], (d, i))

# ---------- platforms: regular bays, with room for a train even on the inside of a curve ----------
rail_st = [(s, loc(s['lon'], s['lat'])) for s in net['stations'] if any(lines[x]['mode'] == 'rail' for x in s['lines'])]
track_tree = STRtree([l for _, _, l in tracks])
plats, by_st = [], defaultdict(list)


def smooth(a):
    return np.convolve(np.pad(a, 3, mode='edge'), [1, 3, 6, 8, 6, 3, 1], 'valid') / 28


def platform(poly, st):
    ring = np.array(poly.exterior.segmentize(3).coords)
    c = ring.mean(0)
    u = np.linalg.eigh(np.cov((ring - c).T))[1][:, 1]
    n = np.array([-u[1], u[0]])
    t = (ring - c) @ u
    if np.ptp(t) < 23: return
    s = np.linspace(t.min() + 1, t.max() - 1, round(np.ptp(t) / 9) + 1)
    sides = []
    for q in c + s[:, None] * u:
        cut = poly.intersection(LineString([q - n * 80, q + n * 80]))
        g = max(sh.get_parts(cut), key=lambda g: g.length)
        sides.append(((np.array(g.coords[0]) - q) @ n, min(28, g.length)))
    a, w = np.array(sides).T
    # A stair well or the booking office can make one edge jump out by several metres.
    mid = smooth(a + w / 2)
    xy = (c + s[:, None] * u + mid[:, None] * n).round(2)
    seg = sh.linestrings(np.stack([xy[:-1], xy[1:]], axis=1))
    _, clearance = track_tree.query_nearest(seg, return_distance=True, all_matches=False)
    lim = np.minimum(np.r_[clearance[0], clearance], np.r_[clearance, clearance[-1]]) - 2.1
    width = np.minimum(lim, smooth(w / 2))
    width = np.minimum(width, smooth(np.maximum(width, 0))).round(2)
    for run in np.split(np.arange(len(s)), np.flatnonzero(width < 1) + 1):
        run = run[width[run] >= 1]
        if len(run) < 3: continue
        ax, hw = xy[run], width[run]
        line = LineString(ax)
        normals = np.gradient(ax, axis=0)
        normals = np.column_stack([-normals[:, 1], normals[:, 0]]) / np.linalg.norm(normals, axis=1)[:, None]
        edge = normals * hw[:, None]
        shape = Polygon(np.vstack([ax + edge, (ax - edge)[::-1]]))
        if not shape.is_valid: continue
        for other in by_st[st]:
            if other['poly'].intersects(shape):
                # End a bay early where two outlines share a nose.
                for i in (0, -1):
                    if other['poly'].intersects(LineString([ax[i] + edge[i], ax[i] - edge[i]])):
                        keep = slice(1, None) if i == 0 else slice(None, -1)
                        ax, hw, edge = ax[keep], hw[keep], edge[keep]
                        if len(ax) < 3: break
                        shape = Polygon(np.vstack([ax + edge, (ax - edge)[::-1]]))
                        line = LineString(ax)
        if len(ax) < 3: continue
        p = dict(poly=shape, axis=ax, hw=hw, line=line, st=st, stairs=[])
        plats.append(p)
        by_st[st].append(p)


for enc, ref in load('platforms'):
    ll = decode(enc, 1e6)
    if len(ll) < 4 or not inbox(ll[0]): continue
    poly = Polygon([loc(*p) for p in ll]).buffer(0)
    d, st = min(((poly.centroid.distance(Point(p)), s) for s, p in rail_st), key=lambda x: x[0])
    # Some OSM outlines wrap two platforms and the tracks between them.
    near = track_tree.query(poly, predicate='dwithin', distance=2.1)
    if len(near): poly = poly.difference(sh.union_all(sh.buffer(track_tree.geometries[near], 2.08)))
    for part in sh.get_parts(poly):
        if part.area > 40: platform(part, st['name'] if d < 500 else '')
ptree = STRtree([p['poly'] for p in plats])
print('platforms', len(plats))


def local(g):
    def transform(p):
        return np.column_stack([(p[:, 0] - LON0) * WORLD / 360,
            ((1 - np.arcsinh(np.tan(np.radians(p[:, 1]))) / np.pi) / 2 - my(LAT0)) * WORLD])
    return sh.transform(g, transform)


def parquet(name, **kw):
    return pq.read_table(os.path.join(ROOT, 'raw/city', name + '.parquet'), use_threads=False, **kw)


# ---------- elevated footways and station crossings ----------
names, walks, steps = {}, [], []
refs = {s['id']: s['name'] for s, _ in rail_st}
for a in parquet('infrastructure').to_pylist():
    tags = dict(a['source_tags'] or [])
    if a['class'] == 'railway_station' and tags.get('ref') in refs:
        for key in ('name', 'official_name', 'alt_name'):
            if all(key + ':' + k in tags for k in ('mr', 'hi')):
                names[refs[tags['ref']]] = [tags[key + ':' + k].split(';')[0].split(' (')[0] for k in ('mr', 'hi')]
                break
    if tags.get('bridge') != 'yes' or tags.get('highway') not in ('footway', 'pedestrian', 'path', 'steps'): continue
    g = sh.from_wkb(a['geometry'])
    if g.geom_type != 'LineString' or not inbox(g.coords[0]): continue
    (steps if tags['highway'] == 'steps' else walks).append(local(g))

for a in json.load(gzip.open(os.path.join(ROOT, 'raw/trackside/platforms_overpass.json.gz')))['elements']:
    t = a.get('tags', {})
    if t.get('name:mr') and t.get('name:hi'): names[t['name']] = [t['name:mr'], t['name:hi']]

fobs, fgrid, paths = [], Cells(30), []
flyovers = STRtree([LineString([loc(*p) for p in decode(b[3], 1e5)]).buffer(b[1] / 2 + 1)
                   for b in load('bridges') if not b[0]])


def walk(line, fallback=False):
    line = sh.remove_repeated_points(line.simplify(.42), 1.2)
    if line.length < 3: return
    # Use the same rounded path as the worker when measuring the landings.
    line = LineString(np.array(dm(line.coords)).reshape(-1, 2) / 10)
    nearby = ptree.query(line, predicate='intersects')
    if not len(nearby) and line.length < 9: return
    half = 1.85 if len(nearby) else 1.55
    stairs = []
    vertices = np.array(line.coords)
    along_s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(vertices, axis=0), axis=1))]
    for j in nearby:
        p = plats[j]
        hit = p['line'].intersection(line)
        if hit.geom_type != 'Point' or hit.is_empty: continue
        # Start at the edge of the bridge. Skew the flight along the platform, leaving the yellow strips clear.
        s, t = line.project(hit), p['line'].project(hit)
        if s < 1 or line.length - s < 1: continue
        i = np.searchsorted(along_s, s) - 1
        v = vertices[i + 1] - vertices[i]
        v /= np.linalg.norm(v)
        for e in (1, -1):
            if t + e * 17 < 0 or t + e * 17 > p['line'].length: continue
            end = p['line'].interpolate(t + e * 17)
            delta = np.array(end.coords[0]) - hit.coords[0]
            across = v[0] * delta[1] - v[1] * delta[0]
            if abs(across) < 13: continue
            flight = LineString([hit, end])
            clearance = flight.distance(p['poly'].boundary)
            hw = min(1.35, clearance - (.3 if clearance < 1.3 else .55))
            if hw < .7 or any(flight.distance(other) < 4 for other in p['stairs']): continue
            landing = s + half * (delta @ v) / abs(across)
            if min(landing - along_s[i], along_s[i + 1] - landing) < hw + .1: continue
            p['stairs'].append(flight)
            stairs.append([round(landing, 2), round(hw, 2), int(np.sign(across)), *dm(end.coords)])
            break
    if fallback and not stairs: return
    fobs.append(dict(p=dm(line.coords), w=half, s=stairs, roof=bool(len(nearby))))
    paths.append(line)
    if len(nearby):
        for q, _, _ in along(line, 4): fgrid.add(*q, 1)


for line in sh.get_parts(sh.line_merge(sh.MultiLineString(walks))):
    walk(line)

# Fill gaps in the survey only where a platform has no landing.
for st, group in by_st.items():
    for p in sorted(group, key=lambda p: -p['line'].length):
        if p['stairs'] or p['line'].length < 24: continue
        for frac in (.5, .3, .7, .18, .82, .4, .6, .1, .9):
            i = max(1, min(len(p['axis']) - 2, round((len(p['axis']) - 1) * frac)))
            q = p['axis'][i]
            u = p['axis'][i + 1] - p['axis'][i - 1]
            n = np.array([-u[1], u[0]]) / np.linalg.norm(u)
            cross = LineString([q - n * 115, q + n * 115])
            cuts = [plats[j]['poly'].intersection(cross) for j in ptree.query(cross, predicate='intersects')]
            offsets = (sh.get_coordinates(cuts) - q) @ n
            line = LineString([q + n * offsets.min(), q + n * offsets.max()])
            if line.length < 12:
                # A lone island still needs a crossing out over the neighbouring track.
                line = LineString([q + n * (offsets.min() - 9), q + n * (offsets.max() + 9)])
            if len(flyovers.query(line, predicate='dwithin', distance=3)) or any(line.distance(l) < 7 for l in paths): continue
            walk(line, True)
            if p['stairs']: break

walk_tree = STRtree(paths)
for l in sh.get_parts(sh.line_merge(sh.MultiLineString(steps))):
    if l.length < 5: continue
    a, b = [len(walk_tree.query(Point(l.coords[i]), predicate='dwithin', distance=1)) for i in (0, -1)]
    if bool(a) != bool(b) and not len(ptree.query(l, predicate='intersects')):
        fobs.append(dict(p=dm((l if a else l.reverse()).simplify(.35).coords), w=1.1, steps=True, s=[]))
print('footways', len(fobs), 'stairs', sum(len(f['s']) for f in fobs), 'served', sum(bool(p['stairs']) for p in plats))

platforms = []
for p in plats:
    ax, hw = p['axis'], p['hw']
    k = h(*ax[0])
    # Keep whole roof bays off the stairs and clear of the underside of road bridges.
    bays = sh.linestrings(np.stack([ax[:-1], ax[1:]], axis=1))
    roof = np.minimum(hw[:-1], hw[1:]) > 1.48
    if len(ax) > 8: roof[0] = roof[-1] = False
    for l in p['stairs']: roof[sh.distance(bays, l) < 2] = False
    for tree, pad in ((flyovers, 0), (walk_tree, 2)):
        i, j = tree.query(bays, predicate='dwithin', distance=np.maximum(hw[:-1], hw[1:]) + pad)
        roof[i] = False
    platforms.append(dict(x=np.rint(np.column_stack([ax, hw]) * 100).astype(int).flatten().tolist(),
                          r=roof.astype(int).tolist(), k=round(k, 3), n=p['st']))

# ---------- booking halls: fit a porch against a mapped station, or beside an outer platform ----------
roads = parquet('roads', columns=['class', 'geometry'])
streets = STRtree(local(sh.from_wkb(roads['geometry'].to_numpy()[~np.isin(roads['class'].to_numpy(),
                     ['steps', 'path', 'footway', 'pedestrian', 'cycleway', 'track'])])))
# Keep skywalk piers out of traffic, the running lines and stair landings.
flights = STRtree([l for p in plats for l in p['stairs']])
for f in fobs:
    if f.get('steps'): continue
    line = LineString(np.array(f['p']).reshape(-1, 2) / 10)
    piers = []
    for q, _, _ in along(line, 5, 3):
        p = Point(q)
        if piers and p.distance(piers[-1]) < 21: continue
        if any(len(tree.query(p, predicate='dwithin', distance=r)) for tree, r in
               ((track_tree, 3.1), (streets, 4), (flights, 2.2), (flyovers, .5))): continue
        piers.append(p)
    f['piers'] = dm([(p.x, p.y) for p in piers])

buildings, stations = [], []
for batch in pq.ParquetFile(os.path.join(ROOT, 'raw/city/building.parquet')).iter_batches(
        columns=['geometry', 'name', 'class', 'x0', 'x1', 'y0', 'y1'], use_threads=False):
    x0, x1, y0, y1 = [batch.column(k).to_numpy() for k in ('x0', 'x1', 'y0', 'y1')]
    bounds = local(sh.points((x0 + x1) / 2, (y0 + y1) / 2))
    idx = np.unique(ptree.query(bounds, predicate='dwithin', distance=105)[0])
    rows = batch.take(idx)
    for row, g in zip(rows.to_pylist(), local(sh.from_wkb(rows.column('geometry').to_numpy(zero_copy_only=False)))):
        buildings.append(g)
        if row['class'] == 'train_station' or row['name'] in ('Ticket Counter', 'Booking Office'):
            if 'Metro' not in (row['name'] or ''): stations.append(g)
btree = STRtree(buildings)
halls, occupied = [], []


def entrances(st, group):
    candidates = []
    for g in stations:
        i = ptree.nearest(g)
        if plats[i]['st'] != st or g.distance(plats[i]['poly']) > 45: continue
        corners = np.array(g.minimum_rotated_rectangle.exterior.coords)
        for a, b in zip(corners, corners[1:]):
            d = np.linalg.norm(b - a)
            if d < 10: continue
            u = (b - a) / d
            side = np.sign(np.dot(a - np.array(g.centroid.coords[0]), [-u[1], u[0]]))
            candidates.append(((a + b) / 2, u * side, True))
    for p in group:
        ax = p['axis']
        for i in range(2, len(ax) - 2, 2):
            v = ax[i + 1] - ax[i - 1]
            u = v / np.linalg.norm(v)
            for e in (1, -1):
                candidates.append((ax[i] + np.array([-u[1], u[0]]) * e * p['hw'][i], u * e, False))
    choices = []
    for q, u, mapped in candidates:
        v = np.array([-u[1], u[0]])
        for w in (8, 5):
            c = q + v * 3.65
            rect = Polygon([c + u * a * w + v * b * 3.5 for a, b in ((1, 1), (1, -1), (-1, -1), (-1, 1))])
            if any(len(t.query(rect, predicate='dwithin', distance=d)) for t, d in (
                (track_tree, 3), (btree, .1), (ptree, 0), (streets, 3), (flyovers, 0), (walk_tree, 1.9))): continue
            front = Point(c + v * 3.5)
            dist = front.distance(streets.geometries[streets.nearest(front)])
            if not mapped and (dist > 40 or len(track_tree.query(LineString([c, c + v * 16]), predicate='intersects'))): continue
            choices.append((dist - 35 * mapped - w, c, u, rect))
            break
    count = 0
    for _, c, u, rect in sorted(choices, key=lambda a: a[0]):
        if any(rect.distance(a) < 100 for a in occupied): continue
        occupied.append(rect)
        halls.append(dict(p=dm([c]), u=u.round(5).tolist(), w=round(rect.area / 14), n=st))
        count += 1
        if count >= (2 if len(group) >= 4 else 1): break


for st, group in by_st.items():
    if st: entrances(st, group)
htree = STRtree(occupied)
print('halls', len(halls))

# ---------- masts and portals: one structure spans all parallel tracks ----------
portals, pgrid = [], Cells(40)
order = sorted(range(len(tracks)), key=lambda i: (tracks[i][0], -tracks[i][2].length))
for i in order:
    f, pts, l = tracks[i]
    for p, d, s in along(l, 8, 4):
        nx, nz = -d[1], d[0]
        # covered: a structure within 27 m along this direction that spans this track
        cov = False
        for q in pgrid.near(p[0], p[1], 70):
            (qd, qlo, qhi) = q[2]
            dx, dz = p[0] - q[0], p[1] - q[1]
            al, ac = dx * qd[0] + dz * qd[1], -dx * qd[1] + dz * qd[0]
            if abs(al) < 36 and qlo - 1 < ac < qhi + 1 and abs(qd[0] * d[0] + qd[1] * d[1]) > 0.9:
                cov = True; break
        if cov: continue
        if any(True for _ in fgrid.near(p[0], p[1], 7)): continue
        offs = [0.0]
        for q in tgrid.near(p[0], p[1], 45):
            qd, j = q[2]
            dx, dz = q[0] - p[0], q[1] - p[1]
            if abs(dx * d[0] + dz * d[1]) < 2.1 and abs(qd[0] * d[0] + qd[1] * d[1]) > 0.93:
                offs.append(dx * nx + dz * nz)
        offs.sort()
        # the group of tracks this one stands in: neighbours no more than 9 m apart
        k = offs.index(0.0); a = k; b = k
        while a > 0 and offs[a] - offs[a - 1] < 9: a -= 1
        while b < len(offs) - 1 and offs[b + 1] - offs[b] < 9: b += 1
        lo, hi = offs[a], offs[b]
        hi = min(hi, lo + 42)
        uniq = []
        for o in offs[a:b + 1]:
            if (not uniq or o - uniq[-1] > 2.5) and o <= hi: uniq.append(o)
        portals.append([int(round(p[0] * 10)), int(round(p[1] * 10)), int(round(math.atan2(d[1], d[0]) * 1000)),
                        [int(round(o * 10)) for o in uniq]])
        pgrid.add(p[0], p[1], (d, lo, hi))
print('mast structures', len(portals))

# ---------- signals and boundary walls ----------
signals, walls = [], []
for i, (f, pts, l) in enumerate(tracks):
    if f == 0 and l.length > 250:
        for p, d, s in along(l, 650, 120 + 400 * h(i)):
            signals.append([int(round((p[0] - d[1] * 2.4) * 10)), int(round((p[1] + d[0] * 2.4) * 10)),
                            int(round(math.atan2(d[1], d[0]) * 1000)), 1 if h(i, int(s)) < 0.4 else 0])
    for side in (-1, 1):                              # walls only where no other track lies on that side
        run = []
        def flush():
            if len(run) > 2: walls.append(dm(run))
            run.clear()
        for p, d, s in along(l, 12):
            nx, nz = -d[1] * side, d[0] * side
            open_side = h(i, side, int(s // 180)) < 0.4
            if open_side:
                for q in tgrid.near(p[0] + nx * 9, p[1] + nz * 9, 9):
                    if q[2][1] != i and (q[0] - p[0]) * nx + (q[1] - p[1]) * nz > 1.5: open_side = False; break
            w = (p[0] + nx * 5.6, p[1] + nz * 5.6)
            if open_side and not len(htree.query(Point(w), predicate='dwithin', distance=6)) and len(ptree.query(Point(w).buffer(4), predicate='intersects')) == 0: run.append(w)
            else: flush()
        flush()
print('signals', len(signals), 'walls', len(walls))

# ---------- metro viaducts, piers, stations ----------
metro, mcentre = [], {}
for lid, ls in metro_shapes.items():
    if ELEV[lid] <= 0: continue
    base = max(ls, key=lambda l: l.length)
    others = [l for l in ls if l is not base]
    centre, sep = [], []
    for p, d, s in along(base, 7):
        x, z, w = p[0], p[1], 0.0
        for o in others:
            q = o.interpolate(o.project(Point(p)))
            off = math.hypot(q.x - p[0], q.y - p[1])
            if off < 16:
                x, z, w = (p[0] + q.x) / 2, (p[1] + q.y) / 2, off
                break
        centre.append((x, z)); sep.append(w)
    # smooth the separation so the girder does not wobble
    sep = [float(np.median(sep[max(0, i - 4):i + 5])) for i in range(len(sep))]
    paths = [dm(l.simplify(0.15).coords) for l in ls]
    metro.append({'id': lid, 'color': lines[lid]['color'], 'y': ELEV[lid], 'c': dm(centre),
                  's': [int(round(v * 10)) for v in sep], 'paths': paths})
    mcentre[lid] = (LineString(centre), sep)

mstations = []
for s in net['stations']:
    p = loc(s['lon'], s['lat'])
    for lid in s['lines']:
        if lid not in mcentre or lid == 'MONO' and lines[lid].get('running') is None: continue
        l, sep = mcentre[lid]
        t = l.project(Point(p))
        q = l.interpolate(t)
        if math.hypot(q.x - p[0], q.y - p[1]) > 250: continue
        half = 36 if lid == 'MONO' else 68
        a, b = max(0, t - half), min(l.length, t + half)
        pts = [l.interpolate(a + (b - a) * k / 12) for k in range(13)]
        mstations.append({'c': dm([(q.x, q.y) for q in pts]), 'sep': round(sep[min(len(sep) - 1, int(t / 7))], 1),
                          'id': lid, 'color': lines[lid]['color'], 'y': ELEV[lid], 'n': s['name']})
print('metro lines', len(metro), 'metro stations', len(mstations))

os.makedirs(os.path.join(ROOT, 'data/3d/rail'), exist_ok=True)
out = {'tracks': [[f, dm(pts)] for f, pts, l in tracks], 'platforms': platforms, 'fobs': fobs, 'portals': portals,
       'halls': halls, 'names': names, 'signals': signals, 'walls': walls, 'metro': metro, 'mstations': mstations}
# the z15 cells with anything to stream, so the engine skips the sea
n = 2 ** 15
keys = set()
for f, pts, l in tracks:
    for p, d, s in along(l, 40):
        keys.add(f'{int((p[0] / WORLD + mx(LON0)) * n)}_{int((p[1] / WORLD + my(LAT0)) * n)}')
out['cells'] = sorted(keys)
path = os.path.join(ROOT, 'data/3d/rail/rail.json.gz')
with gzip.GzipFile(path, 'wb', mtime=0) as fh:
    fh.write(json.dumps(out, separators=(',', ':')).encode())
print('written', os.path.getsize(path) // 1024, 'KB')
