#!/usr/bin/env python3
"""Bake two community GTFS feeds into compact JSON for the map.

Inputs
  raw/trackside/  Mumbai Suburban Rail GTFS (github.com/TracksideTransport/Mumbai-Suburban-Rail-GTFS)
                  + line_stations.csv, vasai_roha_stations.csv, rail_overpass.json.gz (OSM, ODbL)
  raw/metro/subway_overpass.json.gz  OSM subway ways (ODbL), see metro() for query
  raw/metro/      Mumbai Metro GTFS (github.com/reclaimchennai/India_GTFS, maharashtra/mumbai/metro.zip)
Outputs
  data/network.json  lines, stations, track shapes, calendars
  data/trips.json    {"tpl": [[stops], [secs from start], [km], shape], ...],
                      "trips": [[line, service, number, headsign, tpl, start, flags], ...]}  flags: 1 fast, 2 AC

Standard library only. Run: python3 scripts/build.py
"""
import csv, gzip, heapq, itertools, json, math, os, collections

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, 'raw', 'trackside')
METRO_RAW = os.path.join(ROOT, 'raw', 'metro')
OUT = os.path.join(ROOT, 'data')

# Suburban lines. Colours: the feed's route colours (Wikipedia's Mumbai Suburban Railway module), amber/pink darkened a little.
RAIL_LINES = [
    {'id': 'WR', 'name': 'Western', 'color': '#EF4A27', 'routes': ['WR_WESTERN', 'WR_WESTERN_AC'], 'wiki': 'Western',
     'source': 'Western Railway time table 79, from 1 Sep 2026'},
    {'id': 'CR', 'name': 'Central', 'color': '#34B556', 'routes': ['CR_CENTRAL', 'CR_CENTRAL_AC'], 'wiki': 'Central',
     'source': 'Central Railway main line time table, from 5 Oct 2024 (AC list 16 Apr 2025)'},
    {'id': 'HB', 'name': 'Harbour', 'color': '#5664AE', 'routes': ['CR_HARBOUR', 'CR_HARBOUR_AC'], 'wiki': 'Harbour',
     'source': 'Central Railway Harbour time table, from 1 May 2026'},
    {'id': 'TH', 'name': 'Trans-Harbour', 'color': '#637300', 'routes': ['CR_TRANSHARBOUR'], 'wiki': 'Trans-Harbour',
     'source': 'Central Railway Trans-Harbour time table, from 13 Jan 2024'},
    {'id': 'PT', 'name': 'Port (Uran)', 'color': '#E0528A', 'routes': ['CR_PORT'], 'wiki': 'Port',
     'source': 'Central Railway Port line time table, from 15 Dec 2025'},
]
ROUTE_LINE = {r: l['id'] for l in RAIL_LINES for r in l['routes']}
AC_ROUTES = {'WR_WESTERN_AC', 'CR_CENTRAL_AC', 'CR_HARBOUR_AC'}
METRO_LINES = {  # metro route_id -> display line
    'l1': ('M1', 'Metro 1 (Blue)'), '2a': ('M2A', 'Metro 2A (Yellow)'), '2b': ('M2B', 'Metro 2B (Yellow)'),
    'l3': ('M3', 'Metro 3 (Aqua)'), 'red': ('M7', 'Metro 7 / 9 (Red)'), 'nm1': ('NM1', 'Navi Mumbai Metro 1'),
    'mono': ('MONO', 'Monorail'),
}
VDP = {'id': 'VD', 'name': 'Vasai Road – Diva – Panvel', 'color': '#2E7F86', 'mode': 'rail', 'running': True,
       'note': 'MEMU times from m-indicator.online; shown as far as Pen.'}
MI_CSV = os.path.join(ROOT, 'raw', 'mindicator', 'mumbai-trains.csv')   # scraped from m-indicator.online, 14 Dec 2026
MI_ALIAS = {'JCH': 'JCNR', 'DTV': 'DTVL'}     # m-Indicator codes that differ from the railway codes used here
DAYS = ('monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday')

LAT0 = 19.1
KX = 111320 * math.cos(math.radians(LAT0))
KY = 110540


def rd(folder, name):
    with open(os.path.join(folder, name), newline='', encoding='utf-8') as f:
        return list(csv.DictReader(f))


def secs(t):
    h, m, s = (int(x) for x in t.split(':'))
    return h * 3600 + m * 60 + s


def xy(lon, lat):
    return lon * KX, lat * KY


def seg_proj(px, py, ax, ay, bx, by):
    dx, dy = bx - ax, by - ay
    L2 = dx * dx + dy * dy
    t = 0 if L2 == 0 else max(0, min(1, ((px - ax) * dx + (py - ay) * dy) / L2))
    return t, math.hypot(px - (ax + t * dx), py - (ay + t * dy))


def simplify(pts, tol):
    """Douglas-Peucker on [(x, y, payload)], keeps endpoints."""
    if len(pts) < 3:
        return pts
    keep = [False] * len(pts)
    keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        a, b = stack.pop()
        best, bi = -1, -1
        for i in range(a + 1, b):
            _, d = seg_proj(pts[i][0], pts[i][1], pts[a][0], pts[a][1], pts[b][0], pts[b][1])
            if d > best:
                best, bi = d, i
        if best > tol:
            keep[bi] = True
            stack += [(a, bi), (bi, b)]
    return [p for p, k in zip(pts, keep) if k]


def project_km(shape_xy, lon, lat):
    """(perpendicular metres, km along shape) of a point on a shape [(x, y, km)]."""
    px, py = xy(lon, lat)
    best = (1e18, 0.0)
    for i in range(len(shape_xy) - 1):
        a, b = shape_xy[i], shape_xy[i + 1]
        t, d = seg_proj(px, py, a[0], a[1], b[0], b[1])
        if d < best[0]:
            best = (d, a[2] + t * (b[2] - a[2]))
    return best


def smooth(pts, step=0.012, half=0.09):
    """Resample a (lon, lat, km) line every `step` km and take a moving average over +-`half` km.
    Removes the sideways jogs some source shapes have where routing hops between parallel tracks
    at a station; moves gentle curves by a few metres at most. km values are kept."""
    if len(pts) < 3 or pts[-1][2] - pts[0][2] < 4 * half:
        return pts
    out, j = [], 0
    k = pts[0][2]
    while k <= pts[-1][2]:
        while j < len(pts) - 2 and pts[j + 1][2] < k:
            j += 1
        a, b = pts[j], pts[j + 1]
        f = 0 if b[2] == a[2] else (k - a[2]) / (b[2] - a[2])
        out.append((a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, k))
        k += step
    out.append(pts[-1])
    n, w = len(out), max(1, round(half / step))
    cx = [0.0] * (n + 1); cy = [0.0] * (n + 1)
    for i, q in enumerate(out):
        cx[i + 1] = cx[i] + q[0]; cy[i + 1] = cy[i] + q[1]
    res = []
    for i, q in enumerate(out):
        r = min(w, i, n - 1 - i)           # shrink the window at the ends so they stay put
        a, b = i - r, i + r + 1
        res.append(((cx[b] - cx[a]) / (b - a), (cy[b] - cy[a]) / (b - a), q[2]))
    return res


def track_label(name):
    """(owner line, lane) from an OSM railway name, e.g. 'Western Railway (Slow)' -> ('WR', 'slow')."""
    n = (name or '').lower()
    if not n:
        owner = ''
    elif 'freight' in n or 'konkan' in n or 'jnpt' in n or 'karjat' in n:
        owner = 'X'                                         # not a suburban track
    elif 'trans-harbour' in n or 'trans harbour' in n:
        owner = 'TH'
    elif 'harbour' in n:
        owner = 'HB'
    elif 'uran' in n:
        owner = 'PT'
    elif 'roha' in n:
        owner = 'VD'
    elif 'western' in n or 'delhi' in n or 'virar' in n:
        owner = 'WR'
    elif 'central' in n or 'pune' in n or 'nagpur' in n:
        owner = 'CR'
    else:
        owner = ''
    lane = 'express' if 'express' in n else 'fast' if 'fast' in n else 'slow' if 'slow' in n else ''
    return owner, lane


TRACK_GAP, SHIFT_MAX = 4.0, 1.0         # metres between track centres that two passing trains need; furthest a track is moved


def spread(tracks):
    """OSM draws many neighbouring tracks less than a train's width (3.66 m) apart, so passing trains would run through
    each other. Move such tracks apart, half each and at most SHIFT_MAX metres, fading out towards the switches that
    join them. tracks: [[(lon, lat), ...]]. Returns {node: (lon, lat)} of the nodes moved."""
    edges = list({tuple(sorted(e)) for t in tracks for e in zip(t, t[1:]) if e[0] != e[1]})
    xy_ = {n: xy(*n) for e in edges for n in e}
    adj, grid, C = collections.defaultdict(set), collections.defaultdict(list), 30.0
    for i, (a, b) in enumerate(edges):
        adj[a].add(b); adj[b].add(a)
        n = max(1, int(math.dist(xy_[a], xy_[b]) // 20))
        for k in {(int((xy_[a][0] + (xy_[b][0] - xy_[a][0]) * t / n) // C), int((xy_[a][1] + (xy_[b][1] - xy_[a][1]) * t / n) // C)) for t in range(n + 1)}:
            grid[k].append(i)

    def reach(n):                                            # nodes within 120 m along the tracks
        d, todo = {n: 0.0}, [n]
        while todo:
            a = todo.pop()
            for c in adj[a]:
                z = d[a] + math.dist(xy_[a], xy_[c])
                if z < min(120, d.get(c, 1e9)):
                    d[c] = z; todo.append(c)
        return d.keys()

    near, pairs = {}, []                                     # (node, edge of another track beside it)
    for n in adj:
        cx, cy = int(xy_[n][0] // C), int(xy_[n][1] // C)
        for i in {i for gx in (-1, 0, 1) for gy in (-1, 0, 1) for i in grid[cx + gx, cy + gy]}:
            u, v = edges[i]
            if n in (u, v) or not 0 <= seg_proj(*xy_[n], *xy_[u], *xy_[v])[1] < TRACK_GAP:
                continue
            L, w = math.dist(xy_[u], xy_[v]), next(iter(adj[n]))
            M = math.dist(xy_[n], xy_[w])
            if not L or not M or abs((xy_[v][0] - xy_[u][0]) * (xy_[w][0] - xy_[n][0]) + (xy_[v][1] - xy_[u][1]) * (xy_[w][1] - xy_[n][1])) < 0.95 * L * M:
                continue
            for k in (n, u, v):
                if k not in near:
                    near[k] = reach(k)
            if not (near[n] & near[u] or near[n] & near[v]):
                pairs.append((n, u, v))
    off = {n: (0.0, 0.0) for n in adj}
    at = lambda n: (xy_[n][0] + off[n][0], xy_[n][1] + off[n][1])
    for _ in range(40):
        push = collections.defaultdict(list)
        for n, u, v in pairs:
            p, a, b = at(n), at(u), at(v)
            t, d = seg_proj(*p, *a, *b)
            if d >= TRACK_GAP or d < 0.3:
                continue
            m = (TRACK_GAP - d) / 2 / d
            dx, dy = (p[0] - a[0] - t * (b[0] - a[0])) * m, (p[1] - a[1] - t * (b[1] - a[1])) * m
            push[n].append((dx, dy)); push[u].append((-dx * (1 - t), -dy * (1 - t))); push[v].append((-dx * t, -dy * t))
        for n, ps in push.items():
            x, y = off[n][0] + sum(p[0] for p in ps) / len(ps), off[n][1] + sum(p[1] for p in ps) / len(ps)
            s = min(1.0, SHIFT_MAX / (math.hypot(x, y) or 1))
            off[n] = (x * s, y * s)
        new = {}
        for n, (x, y) in off.items():                        # keep each track smooth
            w = [(1 / max(5.0, math.dist(xy_[n], xy_[c])), off[c]) for c in adj[n]]
            s = sum(q for q, _ in w)
            new[n] = (0.8 * x + 0.2 * sum(q * o[0] for q, o in w) / s, 0.8 * y + 0.2 * sum(q * o[1] for q, o in w) / s)
        off = new
    return {n: (round(at(n)[0] / KX, 7), round(at(n)[1] / KY, 7)) for n, o in off.items() if math.hypot(*o) > 0.02}


class RailGraph:
    """OSM railway=rail ways as a graph, for putting each train pattern on real tracks."""
    CELL = 60.0

    def __init__(self, path=os.path.join(RAW, 'rail_overpass.json.gz')):
        data = json.load(gzip.open(path))
        self.xy, self.edges, self.adj = {}, [], collections.defaultdict(list)
        self.grid = collections.defaultdict(list)
        self.pf_cache, self.memo, self.along, self.onto = {}, {}, {}, {}
        # OSM draws a few centimetre-long kinks, which would read as a reversal and close the line: make each one point
        same = {}
        def one(k):
            while k in same:
                k = same[k]
            return k
        for w in data['elements']:
            ks = [(round(p['lon'], 7), round(p['lat'], 7)) for p in w.get('geometry') or ()]
            for a, b in zip(ks, ks[1:]):
                a, b = one(a), one(b)
                if a != b and math.dist(xy(*a), xy(*b)) < 0.6:
                    same[b] = a
        line = lambda w: [one((round(p['lon'], 7), round(p['lat'], 7))) for p in w.get('geometry') or ()]
        self.moved = moved = spread([line(w) for w in data['elements'] if 'service' not in w.get('tags', {})])
        self.ways = []                                      # [(service tag or None, [(lon, lat), ...])] for data/rails.json
        for w in data['elements']:
            g = w.get('geometry')
            if not g:
                continue
            tags = w.get('tags', {})
            svc = tags.get('service')
            pdir = tags.get('railway:preferred_direction')
            dirv = 1 if pdir == 'forward' else -1 if pdir == 'backward' else 0   # one-way track (OSM), else 0
            mult = 1.0 if not svc else CROSSOVER if svc == 'crossover' else 8.0
            if tags.get('usage') in ('industrial', 'freight') or 'Freight Corridor' in tags.get('name', ''):
                mult = max(mult, 8.0)
            keys = []
            for k in line(w):
                k = moved.get(k, k)
                self.xy[k] = xy(*k)
                keys.append(k)
            self.ways.append((svc, keys))
            for a, b in zip(keys, keys[1:]):
                if a == b:
                    continue
                e = len(self.edges)
                ax, ay = self.xy[a]; bx, by = self.xy[b]
                self.edges.append((a, b, math.hypot(bx - ax, by - ay), mult, svc is None, *track_label(tags.get('name')), dirv))
                self.adj[a].append(e); self.adj[b].append(e)
                for cx in range(int(min(ax, bx) // self.CELL), int(max(ax, bx) // self.CELL) + 1):
                    for cy in range(int(min(ay, by) // self.CELL), int(max(ay, by) // self.CELL) + 1):
                        self.grid[(cx, cy)].append(e)

    def split(self, e, x, y):
        """Node on edge e at (x, y) metres: the edge becomes two. Used to start and end trains at a platform's middle."""
        a, b, _, *rest = self.edges[e]
        n = (round(x / KX, 7), round(y / KY, 7))
        if n in self.xy:
            return n
        self.xy[n] = xy(*n)
        self.onto.clear()
        ends = []
        for u, v in ((a, n), (n, b)):
            i = len(self.edges)
            self.edges.append((u, v, math.dist(self.xy[u], self.xy[v]), *rest))
            ends.append(i)
        for u in (a, b):
            self.adj[u].remove(e)
        for i in ends:
            for u in self.edges[i][:2]:
                self.adj[u].append(i)
            for c in self.cells(i):
                self.grid[c].append(i)
        for c in self.cells(e):
            self.grid[c].remove(e)
        return n

    def cells(self, e):
        (ax, ay), (bx, by) = self.xy[self.edges[e][0]], self.xy[self.edges[e][1]]
        return [(cx, cy) for cx in range(int(min(ax, bx) // self.CELL), int(max(ax, bx) // self.CELL) + 1)
                for cy in range(int(min(ay, by) // self.CELL), int(max(ay, by) // self.CELL) + 1)]

    def onward(self, prev, node, metres):
        """Nodes straight on from prev -> node for up to `metres`: the rest of a platform track beyond a berth."""
        out = []
        while metres > 0:
            best, bc = None, 0.9
            for e in self.adj[node]:
                v = self.edges[e][1] if self.edges[e][0] == node else self.edges[e][0]
                if v == prev or v in out:
                    continue
                ax, ay = self.xy[node][0] - self.xy[prev][0], self.xy[node][1] - self.xy[prev][1]
                bx, by = self.xy[v][0] - self.xy[node][0], self.xy[v][1] - self.xy[node][1]
                c = (ax * bx + ay * by) / (math.hypot(ax, ay) * math.hypot(bx, by) or 1)
                if c > bc:
                    best, bc = v, c
            if best is None:
                break
            metres -= math.dist(self.xy[node], self.xy[best])
            prev, node = node, best
            out.append(node)
        return out

    def near_rail(self, x, y, r):
        cx, cy = int(x // self.CELL), int(y // self.CELL)
        for gx in (cx - 1, cx, cx + 1):
            for gy in (cy - 1, cy, cy + 1):
                for e in self.grid.get((gx, gy), ()):
                    a, b = self.edges[e][0], self.edges[e][1]
                    if seg_proj(x, y, *self.xy[a], *self.xy[b])[1] <= r:
                        return True
        return False

    def moves(self, p, u):
        """[(next node, edge, cost factor against a one-way track)] for a train that came to u from p."""
        got = self.onto.get((p, u))
        if got is None:
            got = self.onto[(p, u)] = []
            for e in self.adj[u]:
                a, b, dv = self.edges[e][0], self.edges[e][1], self.edges[e][7]
                v = b if a == u else a
                if self.turn_ok(p, u, v):
                    got.append((v, e, DIRW if dv and (dv == 1) != (u == a) else 1.0))
        return got

    def turn_ok(self, p, u, v, min_cos=0.5):
        """False where p -> u -> v turns more than 60 degrees: a reversal, which a train cannot make at a switch."""
        if p is None:
            return True
        ax, ay = self.xy[u][0] - self.xy[p][0], self.xy[u][1] - self.xy[p][1]
        bx, by = self.xy[v][0] - self.xy[u][0], self.xy[v][1] - self.xy[u][1]
        la, lb = math.hypot(ax, ay), math.hypot(bx, by)
        return la < 0.05 or lb < 0.05 or (ax * bx + ay * by) / (la * lb) >= min_cos

    def route(self, pts, corridor=40.0, line=None, fast=False, used=None, group=None, plat=None, stops_xy=(), want=(), start=None, wide=False, reach=80,
              srcs=None, dsts=None, memo=None):
        if line:
            corridor = 220.0 if wide else 90.0               # wide enough to see every track of a 10-track approach
        """Path over real tracks that follows a shape [(lon, lat, km)], preferring tracks on the left of the
        corridor centre (Indian Railways run on the left). Returns [(lon, lat, km)] or None.
        srcs, dsts: {node: extra cost} to start from / end at, instead of the track nearest the shape's ends.
        memo: key under which the track costs are kept for a later search along the same shape."""
        self.why = None
        if (memo, wide) not in self.memo:
            self.memo[memo, wide] = self.track_costs(pts, corridor, line, fast, plat, stops_xy, want)
        cost, nodes = self.memo[memo, wide]
        if memo is None:
            self.memo.clear() if len(self.memo) == 1 else self.memo.pop((None, wide))
        if not cost:
            self.why = 'no track near the shape'
            return None
        return self.search(pts, cost, nodes, used, group, start, wide, reach, srcs, dsts)

    def track_costs(self, pts, corridor, line, fast, plat, stops_xy, want):
        """({edge: cost}, nodes) of the tracks along a shape, before what other trains use."""
        key = (tuple(pts), corridor, line, fast)
        if key not in self.along:
            self.along[key] = self.base_costs(pts, corridor, line, fast)
        base, nodes = self.along[key]
        cost = {e: a + b for e, (a, b) in base.items()}
        if plat is None:
            return cost, nodes
        r = int(600 // self.CELL)                           # grid cells within ~600 m of a stop
        near = {(int(sx // self.CELL) + i, int(sy // self.CELL) + j) for sx, sy in stops_xy for i in range(-r, r + 1) for j in range(-r, r + 1)}
        for e in {e for c in near for e in self.grid.get(c, ()) if e in base}:
            a, b = self.edges[e][0], self.edges[e][1]
            mx = (self.xy[a][0] + self.xy[b][0]) / 2; my = (self.xy[a][1] + self.xy[b][1]) / 2
            if (int(mx // self.CELL), int(my // self.CELL)) not in near:
                continue
            # at a station the train stops at: a track with a platform face beside it, not the through lines
            if e not in self.pf_cache:
                self.pf_cache[e] = (plat.nearest(mx, my, plat.BESIDE)[0], plat.track_nums(mx, my))
            pd, have = self.pf_cache[e]
            mult = 0.6 if pd <= plat.FACE else 2.2 if pd <= plat.BESIDE else 1.0
            # the timetable's platform number (m-Indicator) for the stop this platform belongs to
            if pd <= plat.FACE and want:
                wx, wy, nums = min(want, key=lambda w: (w[0] - mx) ** 2 + (w[1] - my) ** 2)
                if nums and (wx - mx) ** 2 + (wy - my) ** 2 < 450 ** 2:
                    mult *= PFG if nums & have else PFB
            cost[e] = base[e][0] * mult + base[e][1]
        return cost, nodes

    def base_costs(self, pts, corridor, line, fast):
        """({edge: (cost a platform scales, fixed cost)}, nodes) of the tracks along a shape."""
        sxy = [xy(lon, lat) for lon, lat, _ in pts]
        cand = {}
        for i in range(len(sxy) - 1):
            (ax, ay), (bx, by) = sxy[i], sxy[i + 1]
            for cx in range(int((min(ax, bx) - corridor) // self.CELL), int((max(ax, bx) + corridor) // self.CELL) + 1):
                for cy in range(int((min(ay, by) - corridor) // self.CELL), int((max(ay, by) + corridor) // self.CELL) + 1):
                    for e in self.grid.get((cx, cy), ()):
                        a, b = self.edges[e][0], self.edges[e][1]
                        mx = (self.xy[a][0] + self.xy[b][0]) / 2; my = (self.xy[a][1] + self.xy[b][1]) / 2
                        t, d = seg_proj(mx, my, ax, ay, bx, by)
                        if d <= corridor and (e not in cand or d < cand[e][0]):
                            side = (bx - ax) * (my - ay) - (by - ay) * (mx - ax)
                            cand[e] = (d, d if side >= 0 else -d, i)
        # local corridor centre per shape segment: median lateral offset of nearby main tracks
        # left/right is judged from the centre of the train's OWN line's tracks (not the whole bundle), so that e.g.
        # Harbour trains keep left on the Harbour pair even where Central tracks lie alongside
        near_own, near_any = collections.defaultdict(list), collections.defaultdict(list)
        for e, (d, sd, i) in cand.items():
            if not self.edges[e][4]:
                continue
            if d <= 30:
                near_any[i].append(sd)
            if line and self.edges[e][5] == line and d <= 75:
                near_own[i].append(sd)
        centre = {}
        for i in set(near_any) | set(near_own):
            v = sorted(set(round(x, 1) for x in near_own[i])) if len(near_own.get(i, ())) >= 2 else sorted(near_any.get(i, [0.0]))
            centre[i] = (v[0] + v[-1]) / 2 if v else 0.0
        cost = {}
        for e, (d, sd, i) in cand.items():
            L, mult, owner, lane = self.edges[e][2], self.edges[e][3], self.edges[e][5], self.edges[e][6]
            if line:
                # own line's tracks first, then unnamed ones; other lines', freight and Konkan tracks only when nothing else fits
                mult *= 1.0 if owner == line else 1.25 if owner == '' else 4.0 if owner == 'X' else 3.0
                # fast trains on fast tracks, slow on slow; locals keep off the express (long-distance) tracks
                if lane == 'express':
                    mult *= 1.8
                elif lane:
                    mult *= 0.9 if lane == ('fast' if fast else 'slow') else 1.6
            # a track whose direction is known needs no guess: on four tracks slow and fast pairs alternate
            rel = 0.0 if self.edges[e][7] else sd - centre.get(i, 0.0)
            cost[e] = (L * mult * (1.0 + (0.8 if rel < -0.8 else 0.0)), L * 0.004 * d)

        return cost, {n for e in cand for n in self.edges[e][:2]}

    def search(self, pts, cost, nodes, used, group, start, wide, reach, srcs, dsts):
        """Cheapest path over the costed tracks; tracks other trains use the other way (used) cost far more."""
        sxy = [xy(pts[0][0], pts[0][1]), xy(pts[-1][0], pts[-1][1])]

        def pick(x0, y0):
            best, bd = None, 1e18
            for n in nodes:
                d = math.hypot(self.xy[n][0] - x0, self.xy[n][1] - y0)
                if d < bd:
                    best, bd = n, d
            return best if bd < max(120, reach) else None

        if any(want and not nodes & want.keys() for want in (srcs, dsts)):
            self.why = 'no track to the platform'
            return None
        srcs, dsts = ({n: c for n, c in (want or {}).items() if n in nodes} for want in (srcs, dsts))
        a, b = start if start in nodes else srcs or pick(*sxy[0]), dsts or pick(*sxy[-1])
        # a wide retry may end on any track near the end point: the nearest node can be on a parallel line
        ends = dsts or ({n for n in nodes if math.dist(self.xy[n], sxy[-1]) < reach} if (start is not None or wide) else {b})
        if a is None or b is None:
            self.why = 'no track at an end'
            return None
        srcs = srcs or dict.fromkeys({a} | ({n for n in nodes if math.dist(self.xy[n], sxy[0]) < reach} if (wide and start is None) else set()), 0.0)
        ends = dsts or dict.fromkeys(ends, 0.0)
        # search over (node, the node it came from): a train cannot turn back at a switch (the V a plain node search
        # draws when it runs past a crossover and reverses onto the other track)
        dist, prev = {(n, None): c for n, c in srcs.items()}, {}
        pq = [(c, n, None) for n, c in srcs.items()]
        heapq.heapify(pq)
        goal, best = None, 1e18
        while pq:
            d, u, pu = heapq.heappop(pq)
            if d >= best:
                break
            if d > dist[(u, pu)]:
                continue
            if u in ends and pu is not None and d + ends[u] < best:
                goal, best = (u, pu), d + ends[u]
            for v, e, against in self.moves(pu, u):
                if e not in cost:
                    continue
                w = cost[e] * against
                if used is not None:
                    if (v, u) in used:                      # a track already used the other way: head-on, avoid;
                        same = sum(used[(u, v)].values()) if (u, v) in used else 0   # the direction with fewer trains moves
                        w *= HEAD_ON if sum(used[(v, u)].values()) >= same else HEAD_ON_MAJOR
                    elif (u, v) in used and group not in used[(u, v)]:
                        w *= 1.4                            # another service's track, same way: allowed, not preferred
                nd = d + w
                if nd < dist.get((v, u), 1e18):
                    dist[(v, u)], prev[(v, u)] = nd, (u, pu)
                    heapq.heappush(pq, (nd, v, u))
        if goal is None:
            self.why = 'no connected path'
            return None
        self.last_cost = best
        st, path = goal, [goal[0]]
        while st in prev:
            st = prev[st]
            path.append(st[0])
        path.reverse()
        self.last_path = path
        # reject detours: a real-track path should be about as long as the shape
        out, km = [], 0.0
        for j, n in enumerate(path):
            if j:
                km += math.dist(self.xy[n], self.xy[path[j - 1]]) / 1000
            out.append((n[0], n[1], km))
        span = pts[-1][2] - pts[0][2]
        if span > 0 and not (0.9 * span < km < (1.3 if wide else 1.12) * span + 0.3):
            self.why = f'track path {km:.2f} km vs shape {span:.2f} km'
            return None
        return out


class Platforms:
    """OSM railway platforms (raw/trackside/platforms_overpass.json.gz) beside the suburban tracks.

    Used three ways: routing prefers, at a station a train stops at, a track with a platform face beside it over the
    through lines; each stop is set at the middle of the platform the routed track runs past; and the outlines are
    written to data/platforms.json for the map."""
    CELL = 40.0
    FACE = 8.5           # a track centre this close to a platform edge serves it (platform edge ~1.7 m + slack)
    BESIDE = 45.0        # a track this close to a platform, but not at a face, runs through the station without one

    def __init__(self, graph):
        path = os.path.join(RAW, 'platforms_overpass.json.gz')
        self.polys, self.segs, self.grid = [], [], collections.defaultdict(list)
        if not os.path.exists(path):
            print('platforms: no OSM platform extract, skipping')
            return
        data = json.load(gzip.open(path))
        for el in data['elements']:
            tags = el.get('tags', {})
            if tags.get('train') == 'no':
                continue
            parts = []
            if el['type'] == 'way':
                parts.append([(p['lon'], p['lat']) for p in el['geometry']])
            else:
                parts += [[(p['lon'], p['lat']) for p in m['geometry']] for m in el.get('members', []) if m.get('geometry') and m.get('role') in ('outer', '')]
            for pts in parts:
                if len(pts) < 2:
                    continue
                pxy = [xy(*p) for p in pts]
                if not any(graph.near_rail(x, y, 15.0) for x, y in pxy[::max(1, len(pxy) // 6)] + [pxy[-1]]):
                    continue                                # a metro, monorail or bus platform: not on suburban track
                area = len(pts) > 3 and pts[0] == pts[-1]
                pid = len(self.polys)
                self.polys.append({'pts': pts, 'area': area, 'xy': pxy, 'ref': self.ref(tags)})
                for a, b in zip(pxy, pxy[1:]):
                    si = len(self.segs)
                    self.segs.append((a, b, pid))
                    for cx in range(int(min(a[0], b[0]) // self.CELL), int(max(a[0], b[0]) // self.CELL) + 1):
                        for cy in range(int(min(a[1], b[1]) // self.CELL), int(max(a[1], b[1]) // self.CELL) + 1):
                            self.grid[(cx, cy)].append(si)
        print(f'platforms: {len(self.polys)} OSM platforms beside suburban tracks')

    @staticmethod
    def ref(tags):
        """Platform numbers as OSM gives them (ref, else the numbers in a name like 'Platform 2,3'), e.g. '2 · 3', or ''."""
        import re
        src = tags.get('ref') or tags.get('local_ref') or ''
        if not src:
            n = tags.get('name') or ''
            if re.search(r'platform|pf|^[0-9]', n, re.I):
                src = n
        nums = re.findall(r'\d+[A-Z]?', src)
        if '-' in src and len(nums) == 2 and re.search(r'\d\s*-\s*\d', src):
            pass                                            # '16-17': two faces of one island
        return ' · '.join(dict.fromkeys(nums))[:16]

    def nums(self, pid):
        return set(self.polys[pid]['ref'].split(' · ')) - {''}

    def track_nums(self, x, y):
        """Platform number of the track at (x, y), as a set: every number of the island beside it if OSM leaves it open.
        A track with an edge on both sides ('1 · 2' and '2 · 3') is platform 2. Where two tracks lie between islands
        '4 · 5' and '6 · 7', the one beside '4 · 5' is platform 5."""
        near, other = {}, 99.0                              # distance to platforms with numbers, and to the nearest without
        cx, cy = int(x // self.CELL), int(y // self.CELL)
        for gx in range(cx - 1, cx + 2):
            for gy in range(cy - 1, cy + 2):
                for si in self.grid.get((gx, gy), ()):
                    a, b, p = self.segs[si]
                    d = seg_proj(x, y, *a, *b)[1]
                    if self.nums(p) and d < near.get(p, 14.0):
                        near[p] = d
                    elif not self.nums(p):
                        other = min(other, d)
        if not near or min(near.values()) > self.FACE or other < min(near.values()) - 1:
            return set()
        first = min(near, key=near.get)
        nums = self.nums(first)
        rank = lambda n: int(''.join(ch for ch in n if ch.isdigit()))
        for p in sorted(near, key=near.get):
            both = nums & self.nums(p)
            if p != first and both and near[p] < near[first] + 2 and both != nums:
                return both
            if p != first and not both and len(nums) > 1:
                if rank(min(self.nums(p), key=rank)) > rank(max(nums, key=rank)):
                    return {max(nums, key=rank)}
                if rank(max(self.nums(p), key=rank)) < rank(min(nums, key=rank)):
                    return {min(nums, key=rank)}
        return nums

    def berths(self, graph, x, y, reach=420.0):
        """{node: platform numbers} for every track beside a platform near (x, y): the point level with its middle."""
        out = {}
        for p in self.polys:
            px, py = zip(*p['xy'])
            i, j = max(((i, j) for i in range(len(px)) for j in range(i)), key=lambda q: math.dist(p['xy'][q[0]], p['xy'][q[1]]))
            mx, my = (px[i] + px[j]) / 2, (py[i] + py[j]) / 2
            if math.dist((mx, my), (x, y)) > reach:
                continue
            cx, cy = int(mx // graph.CELL), int(my // graph.CELL)
            for e in {e for gx in (-1, 0, 1) for gy in (-1, 0, 1) for e in graph.grid.get((cx + gx, cy + gy), ())}:
                (ax, ay), (bx, by) = graph.xy[graph.edges[e][0]], graph.xy[graph.edges[e][1]]
                t, d = seg_proj(mx, my, ax, ay, bx, by)
                fx, fy = ax + t * (bx - ax), ay + t * (by - ay)
                if d > 30 or self.nearest(fx, fy, self.FACE)[1] is None:
                    continue
                if any(math.dist(graph.xy[n], (fx, fy)) < 260 and self.track_of(graph, n, fx, fy) for n in out):
                    continue                                # the same track, from the platform on its other side
                n = graph.split(e, fx, fy) if 0 < t < 1 else graph.edges[e][t == 1]
                out[n] = self.track_nums(fx, fy)
        return out

    @staticmethod
    def track_of(graph, n, x, y):
        """Is (x, y) on the track through node n (within 260 m)?"""
        for e in graph.adj[n]:
            v = graph.edges[e][1] if graph.edges[e][0] == n else graph.edges[e][0]
            run = [n, v] + graph.onward(n, v, 260)
            if any(seg_proj(x, y, *graph.xy[a], *graph.xy[b])[1] < 0.5 for a, b in zip(run, run[1:])):
                return True
        return False

    def nearest(self, x, y, reach):
        """(metres, platform id) of the platform edge nearest (x, y) within reach, else (inf, None)."""
        best, pid = float('inf'), None
        r = int(reach // self.CELL) + 1
        cx, cy = int(x // self.CELL), int(y // self.CELL)
        seen = set()
        for gx in range(cx - r, cx + r + 1):
            for gy in range(cy - r, cy + r + 1):
                for si in self.grid.get((gx, gy), ()):
                    if si in seen:
                        continue
                    seen.add(si)
                    a, b, p = self.segs[si]
                    _, d = seg_proj(x, y, a[0], a[1], b[0], b[1])
                    if d < best:
                        best, pid = d, p
        return (best, pid) if best <= reach else (float('inf'), None)

    def centre_km(self, path, km):
        """Middle (km) of the platform the path [(x, y, km)] runs past nearest to km, or km when there is none."""
        best = None
        for a, b in zip(path, path[1:]):
            if b[2] < km - 0.35 or a[2] > km + 0.35:
                continue
            for f in (0.0, 0.5, 1.0):
                x, y, k = a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f
                d, pid = self.nearest(x, y, self.FACE)
                if pid is not None and (best is None or abs(k - km) < best[0]):
                    best = (abs(k - km), pid)
        if best is None:
            return km
        lo, hi = float('inf'), -float('inf')
        for x, y in self.polys[best[1]]['xy']:
            d, k = 1e18, 0.0
            for a, b in zip(path, path[1:]):
                if b[2] < km - 0.6 or a[2] > km + 0.6:
                    continue
                t, dd = seg_proj(x, y, a[0], a[1], b[0], b[1])
                if dd < d:
                    d, k = dd, a[2] + t * (b[2] - a[2])
            if d < 25:
                lo, hi = min(lo, k), max(hi, k)
        if lo > hi or hi - lo > 0.7:
            return km
        c = (lo + hi) / 2
        return c if abs(c - km) < 0.4 else km


def project_stops(shape_xy, stops_lonlat, orig_km):
    """km along shape_xy [(x, y, km)] for each stop, in order, near the expected distance from the previous stop."""
    out, prev_km, out_ok = [], None, 0.0
    for (lon, lat), ok in zip(stops_lonlat, orig_km):
        px, py = xy(lon, lat)
        lo = -1e9 if prev_km is None else prev_km - 0.05
        hi = 1e9 if prev_km is None else prev_km + (ok - out_ok) + 3.0
        best = (1e18, prev_km or 0.0)
        for i in range(len(shape_xy) - 1):
            a, b = shape_xy[i], shape_xy[i + 1]
            if b[2] < lo or a[2] > hi:
                continue
            t, d = seg_proj(px, py, a[0], a[1], b[0], b[1])
            if d < best[0]:
                best = (d, a[2] + t * (b[2] - a[2]))
        km = max(best[1], prev_km) if prev_km is not None else best[1]
        out.append(km)
        prev_km, out_ok = km, ok
    return out


def calendar_row(c):
    return {'days': [int(c[d]) for d in DAYS], 'start': c['start_date'], 'end': c['end_date']}


class Out:
    def __init__(self):
        self.lines, self.stations, self.st_index = [], [], {}
        self.shapes, self.shape_line, self.tracks = [], [], []
        self.tpls, self.tpl_index, self.trips = [], {}, []
        self.services, self.calendar, self.exceptions = [], {}, []
        self.headsigns, self.hs_index = [], {}

    def station(self, key, name, lon, lat, line):
        if key not in self.st_index:
            self.st_index[key] = len(self.stations)
            self.stations.append({'id': key, 'name': name, 'lon': round(lon, 5), 'lat': round(lat, 5), 'lines': []})
        s = self.stations[self.st_index[key]]
        if line not in s['lines']:
            s['lines'].append(line)
        return self.st_index[key]

    def shape(self, line, pts_lonlat_km, on_track=False):
        src = pts_lonlat_km if on_track else smooth(pts_lonlat_km)
        p = [(*xy(lon, lat), (lon, lat, km)) for lon, lat, km in src]
        s = simplify(p, 0.3 if on_track else 2.5)          # on track: within 0.3 m, so rakes sit on their rails in curves
        self.shapes.append({'e': encode([(q[2][0], q[2][1]) for q in s]),
                            'k': encode_km([q[2][:2] for q in s], [q[2][2] for q in s]), 't': 1 if on_track else 0})
        self.shape_line.append(line)
        if on_track:
            self.tracks.append((len(self.shapes) - 1, src))
        return len(self.shapes) - 1, [(q[0], q[1], q[2][2]) for q in s]

    def service(self, sid):
        if sid not in self.services:
            self.services.append(sid)
        return self.services.index(sid)

    def headsign(self, h):
        if h not in self.hs_index:
            self.hs_index[h] = len(self.headsigns)
            self.headsigns.append(h)
        return self.hs_index[h]

    def template(self, stops, rel, km, shape):
        key = (tuple(stops), tuple(rel), shape)
        if key not in self.tpl_index:
            self.tpl_index[key] = len(self.tpls)
            self.tpls.append([stops, rel, [round(k, 3) for k in km], shape])
        return self.tpl_index[key]


def mindicator():
    """Rows of the m-indicator.online scrape, or [] when the file is absent."""
    if not os.path.exists(MI_CSV):
        return []
    with open(MI_CSV, newline='', encoding='utf-8') as f:
        return list(csv.DictReader(f))


def mi_code_fn():
    """Map an m-Indicator (line, code, name) to the station code used here: by code, else by station name."""
    stops = rd(RAW, 'stops.txt')
    codes = {s['stop_id'] for s in stops}
    norm = lambda n: ''.join(ch for ch in n.lower() if ch.isalpha())
    by_name = {norm(s['stop_name']): s['stop_id'] for s in stops}

    def f(line, code, name):
        if line == 'western' and code == 'DR':
            return 'DDR'                                    # m-Indicator codes both Dadars DR
        if code in codes:
            return code
        return by_name.get(norm(name), MI_ALIAS.get(code, code))
    return f


def mi_platforms(rows):
    """(train number, station code) -> most common platform; set of 15-car train numbers."""
    votes = collections.defaultdict(collections.Counter)
    car15 = set()
    for r in rows:
        if r['mode'] != 'suburban':
            continue
        if r['platform']:
            votes[(r['train_number'], MI_CODE(r['line'], r['station_code'], r['station_name']))][r['platform']] += 1
        if '15 CAR' in r['note'].upper():
            car15.add(r['train_number'])
    return {k: v.most_common(1)[0][0] for k, v in votes.items()}, car15


def calendar_days():
    """{service id: set of weekdays}."""
    return {c['service_id']: {i for i, d in enumerate(DAYS) if c[d] == '1'} for c in rd(RAW, 'calendar.txt')}


def assign_berths(trips, routes, berths, find, days):
    """Give every trip a platform track to start from and to end at, so that no two trains stand on one at a time.

    An arrival is paired with the next departure of the same line and kind of rake (it waits, then goes back). Each stay
    takes the free berth that costs least to reach; the platform the timetable names, if any, costs least."""
    SHUNT = 40000                                           # metres of extra cost worth avoiding by a shunt
    CLEAR, TURN, LONE = 45, (150, 1800), (120, 45)          # seconds: before and after a stay; turnaround; an unpaired train
    n_pat, reach = collections.Counter(t['pat'] for t in trips), {}

    def cost(t, side):
        """{berth: metres of extra cost} at one end of a trip, tried once per station, line, speed, platform number and
        side the train comes from or leaves to."""
        key = (t['ends'][side], t['pat'][1][-2 if side else 1], side, t['line'], t['fast'], t['pf'][-side])
        if key not in reach:
            pat = max((p for p in n_pat if p[0] == t['shape_id'] and p[2] == t['pf']), key=n_pat.get)
            got = {}
            for b, extra in find.ends(t['line'], t['ends'][side], t['pf'][-side]).items():
                hit = find(pat[:3] + ((b, None) if side == 0 else (None, b)), strict=True)
                if hit:
                    got[b] = hit[3] + extra
            low = min(got.values(), default=0)
            reach[key] = {b: c - low for b, c in got.items()}
        return reach[key]

    busy = collections.defaultdict(list)                    # berth -> [(from, to, weekdays)]
    where = {b: c for c, bs in berths.items() for b in bs}
    for t in trips:                                         # trains that call there on their way
        for b in {n for e in routes[t['pat']][0] for n in e if n in where}:
            if where[b] in t['pat'][1][1:-1]:
                at = t['times'][t['pat'][1].index(where[b])]
                busy[b].append((at - 45, at + 15, days[t['service_id']]))
    kind = lambda t, code: (code, t['line'], t['route_id'] in AC_ROUTES, t['trip_short_name'] in MI_15)
    waiting = collections.defaultdict(list)
    for t in sorted(trips, key=lambda t: t['times'][0]):
        waiting[kind(t, t['ends'][0])].append(t)
    stays, paired = [], set()
    for a in sorted(trips, key=lambda t: t['times'][-1]):
        nxt = None
        for d in waiting[kind(a, a['ends'][1])]:
            gap = d['times'][0] - a['times'][-1]
            if gap > TURN[1]:
                break
            if gap >= TURN[0] and d['trip_id'] not in paired and days[a['service_id']] <= days[d['service_id']] \
                    and '' in (a['pf'][-1], d['pf'][0], '' if a['pf'][-1] == d['pf'][0] else 'x'):
                nxt = d
                break
        if nxt:
            paired.add(nxt['trip_id'])
        stays.append((a, nxt))
    stays += [(None, d) for d in trips if d['trip_id'] not in paired]

    def best(a, d):
        """(score, seconds shared, berth, from, to) of the best berth for an arrival, a departure or a turnaround."""
        t0 = a['times'][-1] if a else d['times'][0] - LONE[0]
        t1 = d['times'][0] if d else a['times'][-1] + LONE[1]
        ca, cd = cost(a, 1) if a else None, cost(d, 0) if d else None
        on = days[(a or d)['service_id']]
        out = None
        for b in (ca if cd is None else cd if ca is None else [x for x in ca if x in cd]):
            shared = sum(max(0, min(t1 + CLEAR, y) - max(t0 - CLEAR, x)) for x, y, w in busy[b] if w & on)
            score = 300 * shared + (ca[b] if a else 0) + (cd[b] if d else 0)
            if out is None or score < out[0]:
                out = (score, shared, b, t0, t1)
        return out

    named = lambda s: bool((s[0] and s[0]['pf'][-1]) or (s[1] and s[1]['pf'][0]))
    stays.sort(key=lambda s: (not named(s), s[0]['times'][-1] if s[0] else s[1]['times'][0] - LONE[0]))
    clash = shunts = 0
    for a, d in stays:
        one = best(a, d)
        parts = [(a, d, one)]
        if a and d and (one is None or one[0] > SHUNT):
            # no platform free that long, or none both can reach without running against the traffic: the rake is shunted
            two = [(a, None, best(a, None)), (None, d, best(None, d))]
            if one is None or sum(q[2][0] for q in two if q[2]) + SHUNT < one[0]:
                parts, shunts = two, shunts + 1
        for x, y, got in parts:
            if got is None:
                continue
            clash += got[1]
            busy[got[2]].append((got[3], got[4], days[(x or y)['service_id']]))
            for t, side in ((x, 1), (y, 0)):
                if t:
                    t['berth'][side] = got[2]
    for t in trips:
        t['pat'] = t['pat'][:3] + tuple(t['berth'])
    print(f"suburban: {len(paired)} of {len(trips)} trips start with the rake of an arrival; "
          f"{len(stays) - sum(1 for s in stays if s[0] and s[1])} stays unpaired, {shunts} pairs shunted, platform tracks double-booked for {clash / 3600:.1f} h of {len(stays)} stays (with {CLEAR} s clearances)")


def learn_tracks(graph, plat, kept, at):
    """Fill in the direction and lane (fast, slow) of running tracks that OSM leaves open, from the platforms trains use:
    a platform nearly all of whose trains go one way gives its track a direction, and so does the track between two such
    platforms. Returns {(line, station): platform numbers on the line's own tracks}."""
    tally = collections.defaultdict(lambda: [0, 0, 0.0, 0.0])      # trains, fast trains, heading
    for t in kept:
        codes = t['pat'][1]
        for i, (c, n) in enumerate(zip(codes, t['pf'])):
            (ax, ay), (bx, by) = at[codes[max(0, i - 1)]], at[codes[min(len(codes) - 1, i + 1)]]
            L = math.hypot(bx - ax, by - ay)
            if n and L:
                q = tally[t['line'], c, n]
                q[0] += 1; q[1] += t['fast']; q[2] += (bx - ax) / L; q[3] += (by - ay) / L
    known, numbers = {}, collections.defaultdict(set)
    level = {c: plat.berths(graph, *at[c]) for c in sorted({k[1] for k in tally})}      # each track at its platform's middle
    for line, c in sorted({k[:2] for k in tally}):
        claims = collections.Counter(tuple(nums) for nums in level[c].values())
        for node, nums in level[c].items():
            for e in graph.adj[node]:
                a, b, L, _, main, owner = graph.edges[e][:6]
                if not main or owner not in (line, '') or not L:
                    continue
                if owner == line:
                    numbers[line, c] |= nums
                n, fast, hx, hy = tally.get((line, c, *nums), (0, 0, 0, 0)) if len(nums) == 1 == claims[tuple(nums)] else (0, 0, 0, 0)
                along = ((graph.xy[b][0] - graph.xy[a][0]) * hx + (graph.xy[b][1] - graph.xy[a][1]) * hy) / L
                if n >= 5 and abs(along) > 0.8 * n:
                    known[e] = (1 if along > 0 else -1, 'fast' if fast > 0.8 * n else 'slow' if fast < 0.2 * n else '', line)
    index = {}
    for e, ed in enumerate(graph.edges):
        index[ed[0], ed[1]], index[ed[1], ed[0]] = (e, 1), (e, -1)
    for e, ed in enumerate(graph.edges):                     # where OSM's own directions stop, carry on from there
        if ed[7] and ed[4] and e not in known and any(not graph.edges[f][7] for n in ed[:2] for f in graph.adj[n]):
            known[e] = (ed[7], ed[6], ed[5])
    found = dict(known)
    for e, (d, lane, line) in known.items():
        prev, node = graph.edges[e][:2] if d == 1 else graph.edges[e][1::-1]
        way, walked = [], 0.0
        while walked < 12000:
            nxt = graph.onward(prev, node, 0.01)
            if not nxt:
                break
            f, fd = index[node, nxt[0]]
            if f in known:
                if known[f][0] == fd and known[f][2] == line:
                    for g, gd in way:
                        found.setdefault(g, (gd, lane if lane == known[f][1] else '', line))
                break
            way.append((f, fd))
            walked += graph.edges[f][2]
            prev, node = node, nxt[0]
    new = 0.0
    for e, (d, lane, line) in found.items():
        ed = graph.edges[e]
        new += 0 if ed[7] else ed[2] / 1000
        graph.edges[e] = (*ed[:6], ed[6] or lane, ed[7] or d)
    graph.onto.clear()
    print(f'suburban: direction of {new:.1f} km of track learned from platform use')
    return numbers


def suburban(o):
    stops = {s['stop_id']: s for s in rd(RAW, 'stops.txt')}
    trips = rd(RAW, 'trips.txt')
    for l in RAIL_LINES:
        o.lines.append({k: l[k] for k in ('id', 'name', 'color', 'source')} | {'mode': 'rail', 'running': True})

    raw_shapes = collections.defaultdict(list)
    for r in rd(RAW, 'shapes.txt'):
        raw_shapes[r['shape_id']].append((int(r['shape_pt_sequence']), float(r['shape_pt_lon']),
                                          float(r['shape_pt_lat']), float(r['shape_dist_traveled'])))
    shape_line = {t['shape_id']: ROUTE_LINE[t['route_id']] for t in trips}
    shape_idx, shape_xy, disp_xy = {}, {}, {}
    shape_pts = {}
    for sid in sorted(raw_shapes):
        shape_pts[sid] = [(lon, lat, km) for _, lon, lat, km in sorted(raw_shapes[sid])]
        shape_xy[sid] = [(*xy(lon, lat), km) for lon, lat, km in shape_pts[sid]]   # source geometry, for fast/slow

    st = collections.defaultdict(list)
    for r in rd(RAW, 'stop_times.txt'):
        st[r['trip_id']].append((int(r['stop_sequence']), r['stop_id'], secs(r['departure_time']),
                                 float(r['shape_dist_traveled'] or 0)))

    # Source-feed bug: 91039 is at Prabhadevi at 12:28 between 00:25 and 24:30. No local takes three hours to its next stop.
    for rows in st.values():
        rows.sort()
        early = 0
        for i in range(1, len(rows)):
            while rows[i][2] - early - rows[i - 1][2] > 10800:
                early += 43200
            rows[i] = (*rows[i][:2], rows[i][2] - early, rows[i][3])

    # Source-feed bug (msr-20261128.6): Harbour CSMT/Panvel-Goregaon trains printed in the WR sheet come out as
    # extra WR_WESTERN trips with wrong stations. Drop any WR trip whose number is also a Harbour trip.
    hb_numbers = {t['trip_short_name'] for t in trips if ROUTE_LINE[t['route_id']] == 'HB'}
    dupes = {t['trip_id'] for t in trips if ROUTE_LINE[t['route_id']] == 'WR' and t['trip_short_name'] in hb_numbers}
    print('suburban: dropped WR copies of Harbour trains:', len(dupes))

    # fast = runs past a station of its own line without stopping
    line_stations = collections.defaultdict(set)
    for r in rd(RAW, 'line_stations.csv'):
        line_stations[r['line']].add(r['station_code'])
    wiki = {l['id']: l['wiki'] for l in RAIL_LINES}
    near = {}

    def on_shape(sid, line):
        if (sid, line) not in near:
            found = []
            for code in line_stations[wiki[line]]:
                if code in stops:
                    d, km = project_km(shape_xy[sid], float(stops[code]['stop_lon']), float(stops[code]['stop_lat']))
                    if d < 250:
                        found.append((code, km))
            near[(sid, line)] = found
        return near[(sid, line)]

    shape_fast = {}
    for t in trips:
        sid = t['shape_id']
        if sid in shape_fast or t['trip_id'] in dupes or len(st[t['trip_id']]) < 2:
            continue
        rows = sorted(st[t['trip_id']]); codes = [r[1] for r in rows]
        shape_fast[sid] = any(rows[0][3] + 0.3 < k < rows[-1][3] - 0.3 and c not in codes
                              for c, k in on_shape(sid, ROUTE_LINE[t['route_id']]))

    graph = RailGraph()
    plat = Platforms(graph)
    o.platforms, o.graph = plat, graph
    o.rails = graph.ways
    shape_stops = collections.defaultdict(set)                # stations any trip of a shape stops at
    shape_pf = collections.defaultdict(lambda: collections.defaultdict(collections.Counter))   # its platform numbers
    for t in trips:
        if t['trip_id'] not in dupes:
            shape_stops[t['shape_id']].update(r[1] for r in st[t['trip_id']])
            for r in st[t['trip_id']]:
                n = MI_PF.get((t['trip_short_name'], r[1]))
                if n:
                    shape_pf[t['shape_id']][r[1]][n] += 1
    # A pattern is a shape with the platforms its trains use. Trains start and end at a berth: the middle of a platform
    # track. First every pattern takes its cheapest berths, then assign_berths() spreads the trains over the platforms by
    # time, and the patterns are routed again. Each pass moves patterns off tracks that are busier the other way.
    kept = [t for t in trips if t['trip_id'] not in dupes and len(st[t['trip_id']]) > 1]
    berths, routes, use_new, rows_of = {}, {}, {}, {}
    for t in kept:
        rows = rows_of[t['trip_id']] = sorted(st[t['trip_id']])
        t['pf'] = tuple(MI_PF.get((t['trip_short_name'], r[1]), '') for r in rows)
        t['ends'], t['times'], t['berth'] = (rows[0][1], rows[-1][1]), [r[2] for r in rows], [None, None]
        t['line'], t['fast'] = shape_line[t['shape_id']], shape_fast.get(t['shape_id'], False)
        t['pat'] = (t['shape_id'], tuple(r[1] for r in rows), t['pf'], None, None)
        for c in t['ends']:
            if c not in berths:
                berths[c] = plat.berths(graph, *xy(float(stops[c]['stop_lon']), float(stops[c]['stop_lat'])))

    numbers = learn_tracks(graph, plat, kept, {c: xy(float(s['stop_lon']), float(s['stop_lat'])) for c, s in stops.items()})

    def end_costs(line, code, number):
        """{berth: extra cost} where a train of a line may start or end at a station."""
        only = LINE_PLATFORMS.get((code, line))
        out = {}
        for n, nums in berths[code].items():
            owners = {graph.edges[e][5] for e in graph.adj[n]}
            if (only and not nums & only) or not (owners & {line, ''} or (owners | {line} <= HARBOUR)):
                continue                                    # another railway's platform
            out[n] = 0.0 if not number or number in nums else 10000.0 if not nums else 20000.0
        return out

    def drop(pat):
        for e in routes[pat][0] if pat in routes else ():
            use_new[e][routes[pat][1]] -= routes[pat][2]
            if use_new[e][routes[pat][1]] <= 0:
                del use_new[e][routes[pat][1]]
            if not use_new[e]:
                del use_new[e]

    def find(pat, strict=False):
        """(edges, group, turn km, cost) of a pattern's best route given the other patterns' tracks, or None.
        strict: only a route between its berths."""
        sid, codes, pf, src, dst = pat
        line, fast = shape_line[sid], shape_fast.get(sid, False)
        group = (line, 'fast' if fast else 'slow')
        sxy = [xy(float(stops[c]['stop_lon']), float(stops[c]['stop_lat'])) for c in codes]
        want = [(x, y, {n_} & numbers.get((line, c), {n_}) - {''}) for (x, y), n_, c in zip(sxy, pf, codes)]
        srcs = {src: 0.0} if src else end_costs(line, codes[0], pf[0])
        dsts = {dst: 0.0} if dst else end_costs(line, codes[-1], pf[-1])
        opts = dict(line=line, fast=fast, used=use_new, group=group, plat=plat, stops_xy=sxy, want=want, srcs=srcs, dsts=dsts, memo=(sid, codes, pf))
        guide = shape_pts[sid]
        routed = None
        for loose in ({},) if strict else ({}, {'srcs': None}, {'dsts': None}, {'srcs': None, 'dsts': None}):
            # a berth the line's tracks do not reach (its own platform is missing in OSM): end on the nearest track instead
            routed = routed or graph.route(guide, **opts | loose) or graph.route(guide, wide=True, **opts | loose)
        turn, nodes = None, routed and list(graph.last_path)
        if not routed and line == 'HB' and {'GMN', 'PNVL'} <= set(codes):
            # Goregaon–Panvel changes ends at Wadala. Route outward from the same platform
            # track in both directions, never allow a reversal at an arbitrary switch.
            pivot = graph.moved.get((72.85817, 19.0151246), (72.85817, 19.0151246))   # OSM track node at the south end of the platform
            j = min(range(len(guide)), key=lambda i: math.dist(guide[i][:2], pivot))
            def leg(seq, ends, side):
                seq = [(x, y, abs(k - guide[j][2])) for x, y, k in seq]
                seq = [(*pivot, 0)] + seq if side else [(x, y, seq[0][2] - k) for x, y, k in seq] + [(*pivot, seq[0][2])]
                for to in (ends,) if strict else (ends, None):
                    at = {'srcs': {pivot: 0.0}, 'dsts': to} if side else {'srcs': to, 'dsts': {pivot: 0.0}}
                    got = graph.route(seq, wide=True, line=line, used=use_new, group=group, memo=(sid, codes, pf, side), **at)
                    if got:
                        return got, list(graph.last_path)
            left, right = leg(guide[:j], srcs, 0), leg(guide[j + 1:], dsts, 1)
            # both on the platform track, which lies north of the pivot
            if left and right and left[1][-2] == right[1][1]:
                turn = left[0][-1][2]
                routed = left[0] + [(x, y, turn + k) for x, y, k in right[0][1:]]
                nodes = left[1] + right[1][1:]
        return (list(zip(nodes, nodes[1:])), group, turn, graph.last_cost) if routed else None
    find.ends = end_costs

    def put(pat, n):
        drop(pat)
        got = find(pat)
        if not got:
            raise ValueError(f'No connected OSM track for {pat}: {graph.why}')
        edges, group, turn, _ = got
        for e in edges:
            use_new.setdefault(e, collections.Counter())[group] += n
        routes[pat] = (edges, group, n, turn)

    def passes(times):
        n_pat = collections.Counter(t['pat'] for t in kept)
        for pat in [p for p in routes if p not in n_pat]:
            drop(pat); del routes[pat]
        order = sorted(n_pat, key=lambda p: (-n_pat[p], p[0], p[2], str(p[3:])))   # busiest patterns pick their tracks first
        for i in range(times):
            for pat in order:
                if i and pat in routes and not any(e[::-1] in use_new for e in routes[pat][0]):
                    continue                                # shares no track with trains the other way
                put(pat, n_pat[pat])
            pairs = [(math.dist(graph.xy[a], graph.xy[b]) / 1000, sum(use_new[a, b].values()), sum(use_new[b, a].values()))
                     for a, b in use_new if a < b and (b, a) in use_new]
            print(f'  pass {i + 1}: {len(order)} patterns, {sum(q[0] for q in pairs):.1f} km used both ways, '
                  f'{sum(q[0] * min(q[1:]) for q in pairs):.0f} trip-km against the busier direction', flush=True)

    passes(2)
    assign_berths(kept, routes, berths, find, calendar_days())
    passes(3)

    paths, km_of, by_nodes = {}, {}, {}
    o.use = use_new
    for pat, (edges, group, n, turn) in routes.items():
        nodes = [edges[0][0]] + [b for _, b in edges]
        # carry the line on past both berths, so that the whole rake stands on the platform track
        head, tail = graph.onward(nodes[1], nodes[0], REACH_M)[::-1], graph.onward(nodes[-2], nodes[-1], REACH_M)
        full, km, line_pts = head + nodes + tail, 0.0, []
        for i, q in enumerate(full):
            km += math.dist(graph.xy[q], graph.xy[full[i - 1]]) / 1000 if i else 0
            line_pts.append((*q, km))
        paths[pat] = (full, [q[2] for q in line_pts])
        km_of[pat] = (line_pts[len(head)][2], line_pts[len(head) + len(nodes) - 1][2])
        key = (group[0], tuple(full))
        if key not in by_nodes:
            by_nodes[key] = o.shape(group[0], line_pts, on_track=True)
            if turn is not None:
                o.shapes[by_nodes[key][0]]['turn'] = round(turn + line_pts[len(head)][2], 4)
        shape_idx[pat], disp_xy[pat] = by_nodes[key]
    print(f'suburban: {len(routes)} patterns on {len(by_nodes)} real OSM track paths')
    eix = {}
    for e, ed in enumerate(graph.edges):
        eix[(ed[0], ed[1])] = e; eix[(ed[1], ed[0])] = e
    wrong = sum(graph.edges[eix[(a, b)]][2] for nodes, _ in paths.values() for a, b in zip(nodes, nodes[1:])
                if graph.edges[eix[(a, b)]][7] and (graph.edges[eix[(a, b)]][7] == 1) != (a == graph.edges[eix[(a, b)]][0])) / 1000
    print(f'suburban: {wrong:.1f} km of patterns run against a one-way track')
    hops = []
    for sid, (nodes, kms) in paths.items():
        n = sum(1 for a_, b_ in zip(nodes, nodes[1:]) if not graph.edges[eix[(a_, b_)]][4]
                and (a_ == nodes[0] or graph.edges[eix[(nodes[nodes.index(a_) - 1], a_)]][4]))
        hops.append((n / max(1, kms[-1]) * 10, n, sid))
    hops.sort(reverse=True)
    print('suburban: track switches (entries onto non-running track) per 10 km, worst:', [(round(h, 1), n, pat[0][-22:]) for h, n, pat in hops[:6]])
    pf_ok = [0, 0]
    for pat, (nodes, _) in paths.items():
        for c, n in zip(pat[1], pat[2]):
            if not n:
                continue
            sx, sy = xy(float(stops[c]['stop_lon']), float(stops[c]['stop_lat']))
            got = set()
            for a, b in zip(nodes, nodes[1:]):
                mx, my = (graph.xy[a][0] + graph.xy[b][0]) / 2, (graph.xy[a][1] + graph.xy[b][1]) / 2
                if (mx - sx) ** 2 + (my - sy) ** 2 < 400 ** 2:
                    got |= plat.track_nums(mx, my)
            if got:
                pf_ok[1] += 1; pf_ok[0] += n in got
    print(f'suburban: {pf_ok[0]} of {pf_ok[1]} pattern stops (with OSM platform numbers) use the timetable platform')
    # where does head-on sharing happen, and is there a second track alongside?
    ho = [(a, b) for (a, b) in use_new if (b, a) in use_new and a < b]
    eid = {}
    for e, ed in enumerate(graph.edges):
        eid[(ed[0], ed[1])] = e; eid[(ed[1], ed[0])] = e
    by_owner, lone = collections.Counter(), 0.0
    for a, b in ho:
        ed = graph.edges[eid[(a, b)]]
        L = ed[2] / 1000
        by_owner[(ed[5] or '-', ', '.join(sorted({x[0] for x in [*use_new[(a, b)], *use_new[(b, a)]]})))] += L
        mx, my = (graph.xy[a][0] + graph.xy[b][0]) / 2, (graph.xy[a][1] + graph.xy[b][1]) / 2
        cx, cy = int(mx // graph.CELL), int(my // graph.CELL)
        other = False
        for gx in (cx - 1, cx, cx + 1):
            for gy in (cy - 1, cy, cy + 1):
                for e2 in graph.grid.get((gx, gy), ()):
                    o2 = graph.edges[e2]
                    if e2 == eid[(a, b)] or not o2[4]:
                        continue
                    t, d = seg_proj(mx, my, *graph.xy[o2[0]], *graph.xy[o2[1]])
                    if 2.5 < d < 12:
                        other = True
        if not other:
            lone += L
    print(f'  head-on: {sum(by_owner.values()):.1f} km, of which {lone:.1f} km has NO second track within 12 m in OSM')
    for k, v in by_owner.most_common(8):
        print('    ', k, f'{v:.1f} km')
    km = lambda pred: sum(math.dist(graph.xy[a], graph.xy[b]) for (a, b), g in use_new.items() if pred(g)) / 1000
    print(f'  one way, by two lines: {km(lambda g: len({x[0] for x in g}) > 1):.1f} km, by two services: {km(lambda g: len(g) > 1):.1f} km')

    for c in rd(RAW, 'calendar.txt'):
        o.calendar[c['service_id']] = calendar_row(c)
    o.exceptions += [[e['service_id'], e['date'], int(e['exception_type'])] for e in rd(RAW, 'calendar_dates.txt')]

    fast_n = collections.Counter()
    pf_km, pf_moved = {}, [0, 0]
    for t in kept:
        rows, pat = rows_of[t['trip_id']], t['pat']
        line = ROUTE_LINE[t['route_id']]
        codes = [r[1] for r in rows]
        k0, k1 = rows[0][3], rows[-1][3]
        fast = 1 if any(k0 + 0.3 < k < k1 - 0.3 and c not in codes for c, k in on_shape(t['shape_id'], line)) else 0
        fast_n[(line, fast)] += 1
        sidx = [o.station(c, stops[c]['stop_name'], float(stops[c]['stop_lon']), float(stops[c]['stop_lat']), line)
                for c in codes]
        start = rows[0][2]
        if pat not in pf_km:                                 # stop at the middle of the platform the track runs past
            kms = project_stops(disp_xy[pat], [(float(stops[c]['stop_lon']), float(stops[c]['stop_lat'])) for c in codes],
                                [r[3] for r in rows])
            adj, prev = [], -1e9
            for pos, k in enumerate(kms):
                k0_, k1_ = km_of[pat]
                c = k0_ if pos == 0 and pat[3] else k1_ if pos == len(kms) - 1 and pat[4] else plat.centre_km(disp_xy[pat], k)
                prev = max(c, prev)
                adj.append(prev)
            pf_moved[0] += sum(1 for a, b in zip(kms, adj) if abs(a - b) > 0.005); pf_moved[1] += len(kms)
            turn = o.shapes[shape_idx[pat]].get('turn')
            if turn is not None:
                adj[codes.index('VDLR')] = turn
            pf_km[pat] = adj
        kms = pf_km[pat]
        tpl = o.template(sidx, [r[2] - start for r in rows], kms, shape_idx[pat])
        ac = 2 if t['route_id'] in AC_ROUTES else 0
        num = t['trip_short_name']
        car15 = 4 if num in MI_15 else 0
        pf = ','.join(t['pf'])
        o.trips.append([line, o.service(t['service_id']), num, o.headsign(t['trip_headsign']),
                        tpl, start, fast | ac | car15, pf if pf.strip(',') else ''])
    print(f'suburban: {pf_moved[0]} of {pf_moved[1]} stops (per pattern) moved to the middle of their platform')
    with_pf = sum(1 for t in o.trips if t[7])
    print('suburban: trips', len(o.trips), 'fast/slow', dict(sorted(fast_n.items())), 'with platforms', with_pf)


def metro(o):
    routes = {r['route_id']: r for r in rd(METRO_RAW, 'routes.txt')}
    stops = {s['stop_id']: s for s in rd(METRO_RAW, 'stops.txt')}
    trips = rd(METRO_RAW, 'trips.txt')
    freqs = collections.defaultdict(list)
    for f in rd(METRO_RAW, 'frequencies.txt'):
        freqs[f['trip_id']].append((secs(f['start_time']), secs(f['end_time']), int(f['headway_secs'])))
    st = collections.defaultdict(list)
    for r in rd(METRO_RAW, 'stop_times.txt'):
        st[r['trip_id']].append((int(r['stop_sequence']), r['stop_id'], secs(r['departure_time'])))
    for c in rd(METRO_RAW, 'calendar.txt'):
        o.calendar['M_' + c['service_id']] = calendar_row(c)
    running = collections.Counter(t['route_id'] for t in trips if t['service_id'] != 'NONE')
    approx = {t['route_id'] for t in trips if t['trip_id'] in freqs}
    for rid, (lid, name) in METRO_LINES.items():
        line = {'id': lid, 'name': name, 'color': '#' + routes[rid]['route_color'], 'mode': 'metro',
                'running': bool(running[rid]), 'approx': rid in approx}
        if running[rid]:
            line['source'] = ('Operator headways, so train positions are approximate' if rid in approx
                              else 'Operator departure times')
        else:
            line['note'] = line['source'] = ('Suspended: services stopped in Sep 2025 for new trains and signalling; '
                                             'the metro feed lists no service days.')
        o.lines.append(line)

    raw_shapes = collections.defaultdict(list)
    for r in rd(METRO_RAW, 'shapes.txt'):
        raw_shapes[r['shape_id']].append((int(r['shape_pt_sequence']), float(r['shape_pt_lon']),
                                          float(r['shape_pt_lat'])))
    shape_line = {t['shape_id']: METRO_LINES[t['route_id']][0] for t in trips}
    # Overpass: [out:json];way[railway=subway](18.89,72.80,19.305,73.13);out geom;
    subway = RailGraph(os.path.join(METRO_RAW, 'subway_overpass.json.gz'))
    used = collections.defaultdict(collections.Counter)
    shape_xy, shape_idx = {}, {}
    for sid, pts in raw_shapes.items():
        pts = sorted(pts)
        km, out = 0.0, []
        for i, (_, lon, lat) in enumerate(pts):
            if i:
                km += math.dist(xy(lon, lat), xy(pts[i - 1][1], pts[i - 1][2])) / 1000
            out.append((lon, lat, km))
        lid = shape_line.get(sid)
        if lid != 'MONO':
            out = subway.route(out, line=lid, wide=True, used=used)
            if not out:
                raise ValueError(f'No OSM subway path for {sid}: {subway.why}')
            for a, b in zip(subway.last_path, subway.last_path[1:]):
                used[a, b][lid] += 1
        shape_idx[sid], shape_xy[sid] = o.shape(lid, out, on_track=lid != 'MONO')

    n = 0
    for t in trips:
        rows = sorted(st[t['trip_id']])
        if len(rows) < 2:
            continue
        lid = METRO_LINES[t['route_id']][0]
        sidx, kms = [], []
        for _, sid, _ in rows:
            s = stops[sid]
            parent = stops.get(s.get('parent_station') or '', s)
            sidx.append(o.station('m:' + parent['stop_id'], parent['stop_name'],
                                  float(parent['stop_lon']), float(parent['stop_lat']), lid))
            kms.append(project_km(shape_xy[t['shape_id']], float(s['stop_lon']), float(s['stop_lat']))[1])
        start = rows[0][2]
        tpl = o.template(sidx, [r[2] - start for r in rows], kms, shape_idx[t['shape_id']])
        svc, hs = o.service('M_' + t['service_id']), o.headsign(t['trip_headsign'])
        starts = []
        for a, b, h in freqs.get(t['trip_id'], []):
            starts += list(range(a, b, h))
        for s0 in (starts or [start]):
            o.trips.append([lid, svc, '', hs, tpl, s0, 0, ''])
            n += 1
    print('metro: trips', n, 'approx lines', sorted(METRO_LINES[r][0] for r in approx))


def vasai_line(o):
    graph = o.graph
    sts = []
    for r in rd(RAW, 'vasai_roha_stations.csv'):
        if float(r['lat']) < 18.72:  # the OSM extract stops at 18.70 N; Pen is the last station inside it
            break
        sts.append(r)

    # Vasai–Panvel services bypass Diva. Routing through every station in one list
    # forced trains to double back. Use the actual corridors in both directions.
    vd_st = {s['station_code']: o.station(s['station_code'], s['name'], float(s['lon']), float(s['lat']), 'VD') for s in sts}
    corridors = {}
    used = o.use                                            # keeps off tracks that locals use the other way
    for origin, dest in [('BSR', 'PNVL'), ('DIVA', 'PEN'), ('BSR', 'DIVA')]:
        codes = list(vd_st)
        codes = codes[codes.index(origin):codes.index(dest) + 1]
        if origin == 'BSR' and dest == 'PNVL':
            codes.remove('DIVA')
        for order in (codes, codes[::-1]):
            guide = []
            for code in order:
                st = o.stations[vd_st[code]]
                x, y = st['lon'], st['lat']
                km = guide[-1][2] + math.dist(xy(x, y), xy(*guide[-1][:2])) / 1000 if guide else 0
                guide.append((x, y, km))
            pts = graph.route(guide, corridor=2200, wide=True, used=used, reach=180 if 'DIVA' in order else 80)
            if not pts:
                raise ValueError(f'No OSM track for {order}: {graph.why}')
            for a, b in zip(graph.last_path, graph.last_path[1:]):
                used.setdefault((a, b), collections.Counter())['VD', 'slow'] += 1
            idx, route = o.shape('VD', pts, on_track=True)
            corridors[idx] = {c: project_km(route, x, y)[1] for c, (x, y, _) in zip(order, guide)}
    o.lines.append(VDP | {'source': VDP['note']})
    # MEMU trips (m-Indicator 'diva' line): keep the stops on this track, Vasai Road ... Pen
    by_trip = collections.defaultdict(list)
    for r in MI_ROWS:
        if r['line'] == 'diva':
            by_trip[(r['train_id'], r['days'])].append(r)
    n = 0
    for (tid, days), rows in by_trip.items():
        rows.sort(key=lambda r: int(r['seq']))
        stops, t0 = [], None
        for r in rows:
            code = MI_ALIAS.get(r['station_code'], r['station_code'])
            if code not in vd_st:
                continue
            tm = int(r['time_min'])
            if t0 is not None and tm < t0:
                tm += 1440                                  # runs past midnight
            t0 = tm
            stops.append((code, tm * 60))
        if len(stops) < 2:
            continue
        for vd_idx, route in corridors.items():
            if all(c in route for c, _ in stops):
                kms = [route[c] for c, _ in stops]
                if all(a <= b for a, b in zip(kms, kms[1:])):
                    break
        else:
            raise ValueError(f'No MEMU corridor for {stops}')
        sid = 'MI_' + days
        if sid not in o.calendar:
            ds = {int(d) for d in days.split('-') if d != ''}
            o.calendar[sid] = {'days': [1 if ((i + 1) % 7) in ds else 0 for i in range(7)], 'start': '20261201', 'end': '20271231'}
        start = stops[0][1]
        tpl = o.template([vd_st[c] for c, _ in stops], [t - start for _, t in stops], kms, vd_idx)
        o.trips.append(['VD', o.service(sid), rows[0]['train_number'], o.headsign(rows[-1]['station_name']), tpl, start, 0, ''])
        n += 1
    print('Vasai-Diva-Panvel:', len(sts), 'stations,', n, 'MEMU trips from m-Indicator')


FOUL_M = 150.0                          # how far from a switch two tracks may still be too close


def single_lines(tracks, shapes):
    """Mark where trains run both ways on one track: shape['x'] = [[from km, to km, +-section], ...].

    A section is a stretch used by the same shapes throughout; the sign tells its two directions apart. The map lets
    trains into a section from one end at a time (app.js takeRun). A level crossing of two tracks is a section of no
    length, and the sign tells the two tracks apart."""
    way = collections.defaultdict(set)
    for i, pts in tracks:
        for a, b in zip(pts, pts[1:]):
            way[a[:2], b[:2]].add(i)
    section, n = {}, 0
    for i, pts in tracks:
        out, last = [], None
        for a, b in zip(pts, pts[1:]):
            e = (a[:2], b[:2])
            if e[::-1] not in way:
                last = None
                continue
            users = (way[e], way[e[::-1]])
            if e not in section:
                if last is None or users != last[0]:
                    n += 1
                    section[e], section[e[::-1]] = n, -n
                else:
                    section[e], section[e[::-1]] = last[1], -last[1]
            if last is not None and section[e] == last[1]:
                out[-1][1] = round(b[2], 4)
            else:
                out.append([round(a[2], 4), round(b[2], 4), section[e]])
            last = (users, section[e])
        if out:
            shapes[i]['x'] = out
    through, crossing = collections.defaultdict(lambda: collections.defaultdict(list)), set()
    for i, pts in tracks:
        for a, b, c in zip(pts, pts[1:], pts[2:]):
            if len({a[:2], b[:2], c[:2]}) == 3:
                through[b[:2]][min(a[:2], c[:2]), max(a[:2], c[:2])].append((i, b[2]))
    for ways in through.values():
        for (e, us), (f, vs) in itertools.combinations(sorted(ways.items()), 2):
            if set(e) & set(f):
                continue
            n += 1
            crossing.add(n)
            for side, runs in ((n, us), (-n, vs)):
                for i, km in runs:
                    shapes[i].setdefault('x', []).append([round(km, 4), round(km, 4), side])
    # A section starts where the two tracks come within a train's width of each other, short of the switch itself.
    line = dict(tracks)
    def tail(i, km, step):                                   # the track of shape i beyond km, up to FOUL_M, in metres
        pts = line[i]
        end = km + step * FOUL_M / 1000
        out = [p for p in pts if 0 < (p[2] - km) * step < FOUL_M / 1000]
        for p, q in zip(pts, pts[1:]):                       # straight track has few points: end the tail between two
            if p[2] < end <= q[2]:
                f = (end - p[2]) / (q[2] - p[2])
                out.insert(len(out) if step > 0 else 0, (p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f, end))
                break
        out = [min(pts, key=lambda p: abs(p[2] - km))] + (out if step > 0 else out[::-1])
        return tuple(xy(p[0], p[1]) for p in out)
    tails = collections.defaultdict(set)
    for i, _ in tracks:
        for a, b, n_ in shapes[i].get('x', ()):
            tails[n_, 'from'].add(tail(i, a, -1)); tails[n_, 'to'].add(tail(i, b, 1))
    for n_ in crossing:                                      # a crossing track fouls on both sides
        for n_ in (n_, -n_):
            tails[n_, 'from'] = tails[n_, 'to'] = tails[n_, 'from'] | tails[n_, 'to']
    def foul(mine, others):
        need = 0.0
        for pts in others:
            gone, clear = 0.0, 0.0
            for p, q in zip(mine, mine[1:]):
                n_ = max(1, int(math.dist(p, q) // 5))
                for k in range(1, n_ + 1):
                    c = (p[0] + (q[0] - p[0]) * k / n_, p[1] + (q[1] - p[1]) * k / n_)
                    if min((seg_proj(*c, *u, *v)[1] for u, v in zip(pts, pts[1:])), default=99) >= TRACK_GAP:
                        break
                    clear = gone + math.dist(p, c)
                else:
                    gone += math.dist(p, q)
                    continue
                break
            need = max(need, clear)
        return need / 1000
    memo = {}
    for i, _ in tracks:
        for x in shapes[i].get('x', ()):
            for end, km, step in (('from', x[0], -1), ('to', x[1], 1)):
                key = (tail(i, km, step), x[2], end)
                if key not in memo:
                    memo[key] = foul(key[0], tails[-x[2], 'to' if end == 'from' else 'from'])
                x[end == 'to'] = round(km + step * memo[key], 4)
        shapes[i].get('x', []).sort()
    print(f'both-way track: {n} sections ({len(crossing)} level crossings), {sum(1 for s in shapes if s.get("x"))} of {len(shapes)} shapes use one')


def flyovers(tracks, shapes):
    """Mark where a track passes over another: shape['f'] = [[km, crossing], ...], +n on one track and -n on the other.
    Where tracks cross on the level OSM gives them a common node; where they cross without one, one is on a bridge."""
    C, runs, grid = 60.0, collections.defaultdict(list), collections.defaultdict(set)
    for i, pts in tracks:
        for a, b in zip(pts, pts[1:]):
            if a[:2] != b[:2]:
                runs[min(a[:2], b[:2]), max(a[:2], b[:2])].append((i, a, b))
    for e in runs:
        (x, y), (u, v) = xy(*e[0]), xy(*e[1])
        for gx in range(int(min(x, u) // C), int(max(x, u) // C) + 1):
            for gy in range(int(min(y, v) // C), int(max(y, v) // C) + 1):
                grid[gx, gy].add(e)
    found = set()
    for es in grid.values():
        es = sorted(es)
        for i, e in enumerate(es):
            for f in es[:i]:
                if len({*e, *f}) < 4 or (f, e) in found:
                    continue
                p, q, u, v = xy(*e[0]), xy(*e[1]), xy(*f[0]), xy(*f[1])
                d, g = (q[0] - p[0], q[1] - p[1]), (v[0] - u[0], v[1] - u[1])
                w = d[0] * g[1] - d[1] * g[0]
                if w and 0 < ((u[0] - p[0]) * g[1] - (u[1] - p[1]) * g[0]) / w < 1 and 0 < ((u[0] - p[0]) * d[1] - (u[1] - p[1]) * d[0]) / w < 1:
                    found.add((f, e))
    for n, (e, f) in enumerate(sorted(found), 1):
        for side, runs_on in ((n, runs[e]), (-n, runs[f])):
            for i, a, b in runs_on:
                shapes[i].setdefault('f', []).append([round((a[2] + b[2]) / 2, 2), side])
    print(f'flyovers: {len(found)} places where one track passes over another')


def encode(pts, f=1e6):
    """Google polyline encoding of [(lon, lat)] (lat first), at precision f."""
    out, plat, plon = [], 0, 0
    for lon, lat in pts:
        for v, prev in ((round(lat * f), plat), (round(lon * f), plon)):
            d = v - prev
            d = ~(d << 1) if d < 0 else d << 1
            while d >= 0x20:
                out.append(chr((0x20 | (d & 0x1f)) + 63)); d >>= 5
            out.append(chr(d + 63))
        plat, plon = round(lat * f), round(lon * f)
    return ''.join(out)


def encode_km(pts, kms):
    """Distances along a line [(lon, lat)], as what each adds to the straight distance between its points: tenths of a
    metre, one number after another in the same characters as encode(). decodeKm() in app.js undoes it."""
    out, last, at = [], 0, None
    for (lon, lat), km in zip(pts, kms):
        q = (round(lon * 1e6) / 1e6 * KX, round(lat * 1e6) / 1e6 * KY)
        v = round(km * 1e4)
        d = v - last - (math.floor(math.dist(at, q) * 10 + 0.5) if at else 0)
        last, at = v, q
        d = ~(d << 1) if d < 0 else d << 1
        while d >= 0x20:
            out.append(chr((0x20 | (d & 0x1f)) + 63)); d >>= 5
        out.append(chr(d + 63))
    return ''.join(out)


def write_track_detail(o):
    """data/platforms.json: platform outlines (areas as drawn in OSM, centre-line platforms widened to 7 m);
    data/rails.json: every OSM running line and siding the trains are routed on, for drawing rails and sleepers."""
    rings, labelled = [], 0
    for p in o.platforms.polys:
        pts = p['pts']
        if not p['area']:
            hw, L, R = 3.5, [], []
            for i, (x, y) in enumerate(p['xy']):
                a, b = p['xy'][max(0, i - 1)], p['xy'][min(len(pts) - 1, i + 1)]
                dx, dy = b[0] - a[0], b[1] - a[1]; n = math.hypot(dx, dy) or 1
                L.append(((x - dy / n * hw) / KX, (y + dx / n * hw) / KY)); R.append(((x + dy / n * hw) / KX, (y - dx / n * hw) / KY))
            pts = L + R[::-1] + [L[0]]
        rings.append([encode([q[2] for q in simplify([(*xy(*q), q) for q in pts], 0.3)]), p['ref']])
        labelled += bool(p['ref'])
    with open(os.path.join(OUT, 'platforms.json'), 'w') as f:
        json.dump(rings, f, separators=(',', ':'))
    rails = []
    for svc, keys in o.rails:
        s = simplify([(*xy(*k), k) for k in keys], 0.25)
        rails.append([0 if svc is None else 1, encode([q[2] for q in s])])
    with open(os.path.join(OUT, 'rails.json'), 'w') as f:
        json.dump(rails, f, separators=(',', ':'))
    print('platforms.json', len(rings), 'outlines,', labelled, 'with numbers,', os.path.getsize(os.path.join(OUT, 'platforms.json')) // 1024, 'KB;',
          'rails.json', len(rails), 'ways,', os.path.getsize(os.path.join(OUT, 'rails.json')) // 1024, 'KB')


MI_ROWS, MI_PF, MI_15, MI_CODE = [], {}, set(), None
CROSSOVER = 6.0         # cost x on a crossover: trains stay on their track unless they have a reason to change
DIRW = 25.0             # cost x for running against an OSM one-way track (railway:preferred_direction)
REACH_M = 170.0         # half a 15-car rake and a little more
HARBOUR = {'HB', 'TH', 'PT'}                           # these share platforms at Panvel, Vashi, Nerul and Belapur
LINE_PLATFORMS = {('CSMT', 'CR'): {'3', '4', '5', '6', '7'}, ('CSMT', 'HB'): {'1', '2'}, ('CCG', 'WR'): {'1', '2', '3', '4'}}
PFG, PFB = 0.7, 1.45    # cost x at a stop for the platform the timetable names / another platform
HEAD_ON, HEAD_ON_MAJOR = 30.0, 1.3   # cost x on a track used the other way, for the direction with fewer / more trains


def main():
    global MI_ROWS, MI_PF, MI_15, MI_CODE
    os.makedirs(OUT, exist_ok=True)
    MI_ROWS = mindicator()
    MI_CODE = mi_code_fn()
    MI_PF, MI_15 = mi_platforms(MI_ROWS)
    print('m-Indicator rows', len(MI_ROWS), 'platform keys', len(MI_PF), '15-car trains', len(MI_15))
    o = Out()
    suburban(o)
    write_track_detail(o)
    vasai_line(o)
    metro(o)
    single_lines(o.tracks, o.shapes)
    flyovers(o.tracks, o.shapes)
    order = [l['id'] for l in o.lines]
    for s in o.stations:
        s['lines'].sort(key=order.index)
    network = {
        'feeds': {'rail': rd(RAW, 'feed_info.txt')[0]['feed_version'],
                  'metro': rd(METRO_RAW, 'feed_info.txt')[0]['feed_version']},
        'lines': o.lines, 'stations': o.stations, 'shapes': o.shapes, 'shape_line': o.shape_line,
        'services': o.services, 'calendar': o.calendar, 'exceptions': o.exceptions, 'headsigns': o.headsigns,
    }
    o.trips.sort(key=lambda t: t[5])
    with open(os.path.join(OUT, 'network.json'), 'w') as f:
        json.dump(network, f, separators=(',', ':'))
    with open(os.path.join(OUT, 'trips.json'), 'w') as f:
        json.dump({'tpl': o.tpls, 'trips': o.trips}, f, separators=(',', ':'))
    print('templates', len(o.tpls), 'trips', len(o.trips), 'stations', len(o.stations), 'shapes', len(o.shapes))
    for n in ('network.json', 'trips.json'):
        print(n, os.path.getsize(os.path.join(OUT, n)) // 1024, 'KB')
    return o


if __name__ == '__main__':
    main()
