#!/usr/bin/env python3
"""Bake two community GTFS feeds into compact JSON for the map.

Inputs
  raw/trackside/  Mumbai Suburban Rail GTFS (github.com/TracksideTransport/Mumbai-Suburban-Rail-GTFS)
                  + line_stations.csv, vasai_roha_stations.csv, rail_overpass.json.gz (OSM, ODbL)
  raw/metro/      Mumbai Metro GTFS (github.com/reclaimchennai/India_GTFS, maharashtra/mumbai/metro.zip)
Outputs
  data/network.json  lines, stations, track shapes, calendars
  data/trips.json    {"tpl": [[stops], [secs from start], [km], shape], ...],
                      "trips": [[line, service, number, headsign, tpl, start, flags], ...]}  flags: 1 fast, 2 AC

Standard library only. Run: python3 scripts/build.py
"""
import csv, gzip, heapq, json, math, os, collections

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


class RailGraph:
    """OSM railway=rail ways as a graph, for putting each train pattern on real tracks."""
    CELL = 60.0

    def __init__(self):
        data = json.load(gzip.open(os.path.join(RAW, 'rail_overpass.json.gz')))
        self.xy, self.edges, self.adj = {}, [], collections.defaultdict(list)
        self.grid = collections.defaultdict(list)
        self.pf_cache = {}
        self.ways = []                                      # [(service tag or None, [(lon, lat), ...])] for data/rails.json
        for w in data['elements']:
            g = w.get('geometry')
            if not g:
                continue
            tags = w.get('tags', {})
            svc = tags.get('service')
            pdir = tags.get('railway:preferred_direction')
            dirv = 1 if pdir == 'forward' else -1 if pdir == 'backward' else 0   # one-way track (OSM), else 0
            mult = 1.0 if not svc else 1.6 if svc == 'crossover' else 8.0
            if tags.get('usage') in ('industrial', 'freight') or 'Freight Corridor' in tags.get('name', ''):
                mult = max(mult, 8.0)
            keys = []
            for p in g:
                k = (round(p['lon'], 7), round(p['lat'], 7))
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

        self.join_gaps()

    def join_gaps(self, reach=4.0):
        """OSM track pieces that end within reach metres of another track without sharing a node (a mapping gap) are
        joined by a short edge, so a route does not stop there."""
        deg = collections.Counter(n for e in self.edges for n in e[:2])
        cells = collections.defaultdict(list)
        for n, (x, y) in self.xy.items():
            cells[(int(x // reach), int(y // reach))].append(n)
        added = 0
        for n, k in deg.items():
            if k != 1:
                continue
            x, y = self.xy[n]
            own = {m for e in self.adj[n] for m in self.edges[e][:2]}
            best, bd = None, reach
            for gx in range(int(x // reach) - 1, int(x // reach) + 2):
                for gy in range(int(y // reach) - 1, int(y // reach) + 2):
                    for m in cells.get((gx, gy), ()):
                        if m in own:
                            continue
                        d = math.dist((x, y), self.xy[m])
                        if 0 < d < bd:
                            best, bd = m, d
            if best is None:
                continue
            ref = self.edges[self.adj[n][0]]
            e = len(self.edges)
            self.edges.append((n, best, bd, ref[3], ref[4], ref[5], ref[6], 0))
            self.adj[n].append(e); self.adj[best].append(e)
            bx, by = self.xy[best]
            for cx in range(int(min(x, bx) // self.CELL), int(max(x, bx) // self.CELL) + 1):
                for cy in range(int(min(y, by) // self.CELL), int(max(y, by) // self.CELL) + 1):
                    self.grid[(cx, cy)].append(e)
            added += 1
        print(f'rail graph: joined {added} OSM track gaps under {reach:.0f} m')

    def near_rail(self, x, y, r):
        cx, cy = int(x // self.CELL), int(y // self.CELL)
        for gx in (cx - 1, cx, cx + 1):
            for gy in (cy - 1, cy, cy + 1):
                for e in self.grid.get((gx, gy), ()):
                    a, b = self.edges[e][0], self.edges[e][1]
                    if seg_proj(x, y, *self.xy[a], *self.xy[b])[1] <= r:
                        return True
        return False

    def turn_ok(self, p, u, v, min_cos=0.5):
        """False where p -> u -> v turns more than 60 degrees: a reversal, which a train cannot make at a switch."""
        if p is None:
            return True
        ax, ay = self.xy[u][0] - self.xy[p][0], self.xy[u][1] - self.xy[p][1]
        bx, by = self.xy[v][0] - self.xy[u][0], self.xy[v][1] - self.xy[u][1]
        la, lb = math.hypot(ax, ay), math.hypot(bx, by)
        return self.any_turn or la < 0.05 or lb < 0.05 or (ax * bx + ay * by) / (la * lb) >= min_cos

    any_turn = False                                         # set only for a last try when no legal path exists

    def link(self, a, b, limit=3000.0):
        """Shortest track path a -> b (metres, honouring one-way tracks), or None beyond limit."""
        dist, prev, pq = {a: 0.0}, {}, [(0.0, a)]
        while pq:
            d, u = heapq.heappop(pq)
            if u == b:
                p = [b]
                while p[-1] != a:
                    p.append(prev[p[-1]])
                return p[::-1]
            if d > dist[u] or d > limit:
                continue
            for e in self.adj[u]:
                ed = self.edges[e]
                v = ed[1] if ed[0] == u else ed[0]
                w = ed[2] * (DIRW if ed[7] and (ed[7] == 1) != (u == ed[0]) else 1.0)
                if d + w < dist.get(v, 1e18):
                    dist[v], prev[v] = d + w, u
                    heapq.heappush(pq, (d + w, v))
        return None

    def route_whole(self, pts, **kw):
        """For a shape route() rejects: the same with a wider search; else as far along it as the track allows, joined to
        the terminus by the shortest track path when that is short. Never a straight jump. Returns (lon, lat, km) or None."""
        r = self.route(pts, wide=True, **kw)
        if r is None:                                        # OSM's junction is drawn so that only a reversal joins it
            self.any_turn = True
            r = self.route(pts, wide=True, **kw)
            self.any_turn = False
            if r is not None:
                print('    routed only by allowing a reversal (OSM junction geometry)')
        if r is not None:
            return r
        end = pts[-1][2]
        for cut in (0.5, 1.0, 1.5, 2.0, 3.0, 4.0):
            seg = [p for p in pts if p[2] <= end - cut]
            if len(seg) < 2:
                break
            r = self.route(seg, wide=True, **kw)
            if r is None:
                continue
            last = self.last_path[-1]
            tx, ty = xy(pts[-1][0], pts[-1][1])
            best = None
            for n in self.xy:
                if abs(self.xy[n][0] - tx) < 80 and abs(self.xy[n][1] - ty) < 80:
                    p = self.link(last, n, limit=1500 * cut + 500)
                    if p and (best is None or len(p) < len(best)):
                        best = p
            out = list(r)
            if best:
                k = out[-1][2]
                for u, v in zip(best, best[1:]):
                    k += math.dist(self.xy[u], self.xy[v]) / 1000
                    out.append((v[0], v[1], k))
            print(f'    ends {cut} km short of the shape end' + (', joined to the terminus by track' if best else ''))
            return out
        return None

    def route(self, pts, corridor=40.0, line=None, fast=False, used=None, group=None, plat=None, stops_xy=(), want=(), start=None, wide=False):
        if line:
            corridor = 220.0 if wide else 90.0               # wide enough to see every track of a 10-track approach
        """Path over real tracks that follows a shape [(lon, lat, km)], preferring tracks on the left of the
        corridor centre (Indian Railways run on the left). Returns [(lon, lat, km)] or None."""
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
        self.why = None
        if not cand:
            self.why = 'no track near the shape'
            return None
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
        stop_cells = set()
        for sx, sy in stops_xy:                             # grid cells within ~600 m of a stop
            r = int(600 // self.CELL)
            cx, cy = int(sx // self.CELL), int(sy // self.CELL)
            stop_cells.update((cx + i, cy + j) for i in range(-r, r + 1) for j in range(-r, r + 1))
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
            rel = sd - centre.get(i, 0.0)
            # at a station the train stops at: a track with a platform face beside it, not the through lines
            if plat is not None and stop_cells:
                a, b = self.edges[e][0], self.edges[e][1]
                mx = (self.xy[a][0] + self.xy[b][0]) / 2; my = (self.xy[a][1] + self.xy[b][1]) / 2
                if (int(mx // self.CELL), int(my // self.CELL)) in stop_cells:
                    if e not in self.pf_cache:
                        self.pf_cache[e] = plat.nearest(mx, my, plat.BESIDE)
                    pd, pid = self.pf_cache[e]
                    mult *= 0.6 if pd <= plat.FACE else 2.2 if pd <= plat.BESIDE else 1.0
                    # the timetable's platform number (m-Indicator) for the stop this platform belongs to
                    if PFW and pd <= plat.FACE and pid is not None and want:
                        wx, wy, nums = min(want, key=lambda w: (w[0] - mx) ** 2 + (w[1] - my) ** 2)
                        if nums and (wx - mx) ** 2 + (wy - my) ** 2 < 450 ** 2:
                            mult *= PFG if nums & plat.nums(pid) else PFB
            cost[e] = L * mult * (1.0 + (0.8 if rel < -0.8 else 0.0)) + L * 0.004 * d

        nodes = {n for e in cand for n in self.edges[e][:2]}

        def pick(x0, y0):
            best, bd = None, 1e18
            for n in nodes:
                d = math.hypot(self.xy[n][0] - x0, self.xy[n][1] - y0)
                if d < bd:
                    best, bd = n, d
            return best if bd < 120 else None

        a, b = (start if start in nodes else pick(*sxy[0])), pick(*sxy[-1])
        # a wide retry may end on any track near the end point: the nearest node can be on a parallel line
        ends = {n for n in nodes if math.dist(self.xy[n], sxy[-1]) < 80} if (start is not None or wide) else {b}
        if a is None or b is None:
            self.why = 'no track at an end'
            return None
        srcs = {a} | ({n for n in nodes if math.dist(self.xy[n], sxy[0]) < 80} if (wide and start is None) else set())
        # search over (node, the node it came from): a train cannot turn back at a switch (the V a plain node search
        # draws when it runs past a crossover and reverses onto the other track)
        dist, prev = {(n, None): 0.0 for n in srcs}, {}
        pq = [(0.0, n, None) for n in srcs]
        goal = None
        while pq:
            d, u, pu = heapq.heappop(pq)
            if u in ends:
                b, goal = u, (u, pu)
                break
            if d > dist[(u, pu)]:
                continue
            for e in self.adj[u]:
                if e not in cost:
                    continue
                v = self.edges[e][1] if self.edges[e][0] == u else self.edges[e][0]
                if not self.turn_ok(pu, u, v):
                    continue
                w = cost[e]
                dv = self.edges[e][7]
                if DIRW and dv and (dv == 1) != (u == self.edges[e][0]):
                    w *= DIRW                               # against a one-way track's direction (OSM)
                if used is not None:
                    if (v, u) in used:
                        w *= 10.0                           # a track already used the other way: head-on, avoid
                    elif (u, v) in used and group not in used[(u, v)]:
                        w *= 1.4                            # another service's track, same way: allowed, not preferred
                nd = d + w
                if nd < dist.get((v, u), 1e18):
                    dist[(v, u)], prev[(v, u)] = nd, (u, pu)
                    heapq.heappush(pq, (nd, v, u))
        if goal is None:
            self.why = 'no connected path'
            return None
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
        self.shapes, self.shape_line = [], []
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
                            'd': [round(q[2][2], 4) for q in s], 't': 1 if on_track else 0})
        self.shape_line.append(line)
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
    o.platforms = plat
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
    routed_n, use_old, use_new = 0, collections.defaultdict(set), collections.defaultdict(set)
    n_trips = collections.Counter(t['shape_id'] for t in trips if t['trip_id'] not in dupes)
    paths = {}
    for sid in sorted(raw_shapes, key=lambda x: (-n_trips[x], x)):   # busiest patterns pick their tracks first
        line, fast = shape_line.get(sid), shape_fast.get(sid, False)
        group = (line, 'fast' if fast else 'slow')
        if graph.route(shape_pts[sid]) is not None:          # the old rule, only to report how much it shared
            for a, b in zip(graph.last_path, graph.last_path[1:]):
                use_old[(a, b)].add(group)
        codes_s = [c for c in sorted(shape_stops[sid]) if c in stops]
        sxy = [xy(float(stops[c]['stop_lon']), float(stops[c]['stop_lat'])) for c in codes_s]
        want = [(x, y, {shape_pf[sid][c].most_common(1)[0][0]} if shape_pf[sid][c] else set()) for (x, y), c in zip(sxy, codes_s)]
        routed = graph.route(shape_pts[sid], line=line, fast=fast, used=use_new, group=group, plat=plat, stops_xy=sxy, want=want)
        piece = False
        if routed is None:                                   # route it in pieces; only a piece with no track stays off
            routed, piece = graph.route_whole(shape_pts[sid], line=line, fast=fast, used=use_new, group=group, plat=plat, stops_xy=sxy, want=want), True
        if routed is not None and not piece:
            paths[sid] = (list(graph.last_path), [p[2] for p in routed])
            for a, b in zip(graph.last_path, graph.last_path[1:]):
                use_new[(a, b)].add(group)
        if routed is None:
            print(f'  not on track: shape {sid} ({line}, {shape_pts[sid][-1][2] - shape_pts[sid][0][2]:.1f} km): {graph.why}')
        routed_n += routed is not None
        shape_idx[sid], disp_xy[sid] = o.shape(line, routed or shape_pts[sid], on_track=routed is not None)
    print(f'suburban: {routed_n}/{len(raw_shapes)} shapes put on real OSM tracks')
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
    print(f'suburban: track switches (entries onto non-running track) per 10 km, worst:', [(round(h, 1), n, sid[-22:]) for h, n, sid in hops[:6]])
    pf_ok = [0, 0]
    for sid, (nodes, _) in paths.items():
        for c in shape_stops[sid]:
            if c not in stops or not shape_pf[sid][c]:
                continue
            n = shape_pf[sid][c].most_common(1)[0][0]
            sx, sy = xy(float(stops[c]['stop_lon']), float(stops[c]['stop_lat']))
            got = None
            for a, b in zip(nodes, nodes[1:]):
                mx, my = (graph.xy[a][0] + graph.xy[b][0]) / 2, (graph.xy[a][1] + graph.xy[b][1]) / 2
                if (mx - sx) ** 2 + (my - sy) ** 2 < 400 ** 2:
                    d, pid = plat.nearest(mx, my, plat.FACE)
                    if pid is not None and plat.nums(pid):
                        got = got or set()
                        got |= plat.nums(pid)
            if got:
                pf_ok[1] += 1; pf_ok[0] += n in got
    print(f'suburban: {pf_ok[0]} of {pf_ok[1]} pattern stops (with OSM platform numbers) use the timetable platform')
    # stretches still shared head-on: the map draws trains there offset to their left, so they pass side by side
    for sid, (nodes, kms) in paths.items():
        ranges = []
        for j in range(len(nodes) - 1):
            if (nodes[j + 1], nodes[j]) in use_new:
                k0, k1 = round(kms[j], 3), round(kms[j + 1], 3)
                if ranges and k0 - ranges[-1][1] < 0.15:
                    ranges[-1][1] = k1
                else:
                    ranges.append([k0, k1])
        if ranges:
            o.shapes[shape_idx[sid]]['h'] = [[max(0, a - 0.1), b + 0.1] for a, b in ranges]
    # where does head-on sharing happen, and is there a second track alongside?
    ho = [(a, b) for (a, b) in use_new if (b, a) in use_new and a < b]
    eid = {}
    for e, ed in enumerate(graph.edges):
        eid[(ed[0], ed[1])] = e; eid[(ed[1], ed[0])] = e
    by_owner, lone = collections.Counter(), 0.0
    for a, b in ho:
        ed = graph.edges[eid[(a, b)]]
        L = ed[2] / 1000
        by_owner[(ed[5] or '-', ', '.join(sorted({x[0] for x in use_new[(a, b)] | use_new[(b, a)]})))] += L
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
    for label, use in (('before', use_old), ('after', use_new)):
        km = lambda pred: sum(math.dist(graph.xy[a], graph.xy[b]) for (a, b), g in use.items() if pred(g)) / 1000
        headon = sum(math.dist(graph.xy[a], graph.xy[b]) for (a, b) in use if (b, a) in use) / 2000
        print(f'  track sharing {label}: {headon:.1f} km used in BOTH directions (head-on),'
              f' {km(lambda g: len({x[0] for x in g}) > 1):.1f} km by two lines one way,'
              f' {km(lambda g: len(g) > 1):.1f} km by two services one way')

    for c in rd(RAW, 'calendar.txt'):
        o.calendar[c['service_id']] = calendar_row(c)
    o.exceptions += [[e['service_id'], e['date'], int(e['exception_type'])] for e in rd(RAW, 'calendar_dates.txt')]

    fast_n = collections.Counter()
    pf_km, pf_moved = {}, [0, 0]
    for t in trips:
        rows = sorted(st[t['trip_id']])
        if t['trip_id'] in dupes or len(rows) < 2:
            continue
        line = ROUTE_LINE[t['route_id']]
        codes = [r[1] for r in rows]
        k0, k1 = rows[0][3], rows[-1][3]
        fast = 1 if any(k0 + 0.3 < k < k1 - 0.3 and c not in codes for c, k in on_shape(t['shape_id'], line)) else 0
        fast_n[(line, fast)] += 1
        sidx = [o.station(c, stops[c]['stop_name'], float(stops[c]['stop_lon']), float(stops[c]['stop_lat']), line)
                for c in codes]
        start = rows[0][2]
        kms = project_stops(disp_xy[t['shape_id']], [(float(stops[c]['stop_lon']), float(stops[c]['stop_lat'])) for c in codes],
                            [r[3] for r in rows])
        if o.shapes[shape_idx[t['shape_id']]]['t']:          # on real track: stop at the middle of the platform it runs past
            key = (t['shape_id'], tuple(codes))
            if key not in pf_km:
                adj, prev = [], -1e9
                for k in kms:
                    c = max(plat.centre_km(disp_xy[t['shape_id']], k), prev)
                    adj.append(c); prev = c
                pf_km[key] = adj
                pf_moved[0] += sum(1 for a, b in zip(kms, adj) if abs(a - b) > 0.005); pf_moved[1] += len(kms)
            kms = pf_km[key]
        tpl = o.template(sidx, [r[2] - start for r in rows], kms, shape_idx[t['shape_id']])
        ac = 2 if t['route_id'] in AC_ROUTES else 0
        num = t['trip_short_name']
        car15 = 4 if num in MI_15 else 0
        pf = ','.join(MI_PF.get((num, c), '') for c in codes)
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
    shape_xy, shape_idx = {}, {}
    for sid, pts in raw_shapes.items():
        pts = sorted(pts)
        km, out = 0.0, []
        for i, (_, lon, lat) in enumerate(pts):
            if i:
                km += math.dist(xy(lon, lat), xy(pts[i - 1][1], pts[i - 1][2])) / 1000
            out.append((lon, lat, km))
        shape_idx[sid], shape_xy[sid] = o.shape(shape_line.get(sid), out)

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
    data = json.load(gzip.open(os.path.join(RAW, 'rail_overpass.json.gz')))
    graph, coords = collections.defaultdict(list), {}
    for w in data['elements']:
        g = w.get('geometry')
        if not g:
            continue
        mult = 4 if w.get('tags', {}).get('service') else 1
        keys = []
        for p in g:
            k = (round(p['lon'], 7), round(p['lat'], 7))
            coords[k] = xy(*k)
            keys.append(k)
        for a, b in zip(keys, keys[1:]):
            d = math.dist(coords[a], coords[b]) * mult
            graph[a].append((b, d))
            graph[b].append((a, d))
    nodes = list(coords)
    sts = []
    for r in rd(RAW, 'vasai_roha_stations.csv'):
        if float(r['lat']) < 18.72:  # the OSM extract stops at 18.70 N; Pen is the last station inside it
            break
        sts.append(r)

    def nearest(lon, lat):
        px, py = xy(lon, lat)
        return min(nodes, key=lambda k: (coords[k][0] - px) ** 2 + (coords[k][1] - py) ** 2)

    def turn_ok(p, u, v):                                    # no reversal at a switch (see RailGraph.turn_ok)
        if p is None:
            return True
        ax, ay = coords[u][0] - coords[p][0], coords[u][1] - coords[p][1]
        bx, by = coords[v][0] - coords[u][0], coords[v][1] - coords[u][1]
        la, lb = math.hypot(ax, ay), math.hypot(bx, by)
        return la < 0.05 or lb < 0.05 or (ax * bx + ay * by) / (la * lb) >= 0.5

    def path(a, b, came=None):
        dist, prev, pq, goal = {(a, came): 0}, {}, [(0, a, came)], None
        while pq:
            d, u, pu = heapq.heappop(pq)
            if u == b:
                goal = (u, pu)
                break
            if d > dist[(u, pu)]:
                continue
            for v, w in graph[u]:
                if turn_ok(pu, u, v) and d + w < dist.get((v, u), 1e18):
                    dist[(v, u)], prev[(v, u)] = d + w, (u, pu)
                    heapq.heappush(pq, (d + w, v, u))
        if goal is None:                                      # nothing without a reversal: plain shortest path
            return path_any(a, b)
        st, out = goal, [b]
        while st in prev:
            st = prev[st]
            out.append(st[0])
        return out[::-1]

    def path_any(a, b):
        dist, prev, pq = {a: 0}, {}, [(0, a)]
        while pq:
            d, u = heapq.heappop(pq)
            if u == b:
                break
            if d > dist[u]:
                continue
            for v, w in graph[u]:
                if d + w < dist.get(v, 1e18):
                    dist[v], prev[v] = d + w, u
                    heapq.heappush(pq, (d + w, v))
        out = [b]
        while out[-1] != a:
            out.append(prev[out[-1]])
        return out[::-1]

    ends = [nearest(float(s['lon']), float(s['lat'])) for s in sts]
    line = []
    for a, b in zip(ends, ends[1:]):
        seg = path(a, b, line[-2] if len(line) > 1 else None)
        line += seg if not line else seg[1:]
    km, pts = 0.0, []
    for i, k in enumerate(line):
        if i:
            km += math.dist(coords[k], coords[line[i - 1]]) / 1000
        pts.append((k[0], k[1], km))
    vd_idx, vd_xy = o.shape('VD', pts, on_track=True)
    vd_st = {}
    for s in sts:
        vd_st[s['station_code']] = (o.station(s['station_code'], s['name'], float(s['lon']), float(s['lat']), 'VD'),
                                    project_km(vd_xy, float(s['lon']), float(s['lat']))[1])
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
        kms = [vd_st[c][1] for c, _ in stops]
        if not (all(a <= b for a, b in zip(kms, kms[1:])) or all(a >= b for a, b in zip(kms, kms[1:]))):
            continue                                        # not a straight run along this track
        sid = 'MI_' + days
        if sid not in o.calendar:
            ds = {int(d) for d in days.split('-') if d != ''}
            o.calendar[sid] = {'days': [1 if ((i + 1) % 7) in ds else 0 for i in range(7)], 'start': '20261201', 'end': '20271231'}
        start = stops[0][1]
        tpl = o.template([vd_st[c][0] for c, _ in stops], [t - start for _, t in stops], kms, vd_idx)
        o.trips.append(['VD', o.service(sid), rows[0]['train_number'], o.headsign(rows[-1]['station_name']), tpl, start, 0, ''])
        n += 1
    print('Vasai-Diva-Panvel:', len(sts), 'stations,', n, 'MEMU trips from m-Indicator')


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
DIRW = 25.0             # cost x for running against an OSM one-way track (railway:preferred_direction)
PFG, PFB = 0.7, 1.45    # cost x at a stop for the platform the timetable names / another platform
PFW = True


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


if __name__ == '__main__':
    main()
