"""Road network for bus routing, from OpenFreeMap vector tiles (OpenMapTiles schema, OSM data, ODbL).

Fetches the z14 tiles the bus network needs, caches them in raw/roads/, decodes the `transportation` layer in stdlib
Python and builds a directed road graph (one-ways kept) to route buses from stop to stop along real roads.
Used by build_bus.py.
"""
import heapq, json, math, os, struct, time, urllib.request
from concurrent.futures import ThreadPoolExecutor

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE = os.path.join(ROOT, 'raw', 'roads')
TILEJSON = 'https://tiles.openfreemap.org/planet'
UA = {'User-Agent': 'road-graph-build/1.0'}
Z = 14
N = 1 << Z
KX = 111320 * math.cos(math.radians(19.1)); KY = 110540

# road classes a bus can use, and how much the router dislikes each (cost per metre); everything else is left out
CLASS_COST = {'motorway': 1.0, 'trunk': 1.0, 'primary': 1.0, 'secondary': 1.0, 'busway': 1.0,
              'tertiary': 1.1, 'minor': 1.35, 'service': 2.5}
ACCESS_NO = 2.0       # private roads (a campus, a depot) cost this much more: used only where a stop sits on one
CONTRA = 40.0          # driving against a one-way costs this many times its length: only when the legal way is absurd
CONTRA_LAST = 1.25    # ... and when no legal path is sane at all, this much (tagging gaps, bus-only exemptions)
JOIN_M = 2.5          # a road end this close to another road is put back on it (tile seams, simplified junctions)
SNAP_W = 2.0          # cost per metre between a stop and the road point it snaps to
SANE, SANE_ADD = 3.0, 300.0   # a stop-to-stop road path longer than max(SANE x straight, straight + SANE_ADD) is absurd
FALLBACK = 1e6        # cost of keeping a straight stop-to-stop segment: only when no snap pair has a sane road path
SPIKE_M = 150.0       # out-and-back spikes at a stop up to this long are cut
MISPLACED_M, SKIP = 2500.0, 6   # a stop is passed by when that saves more than this many metres of zigzag (GTFS
                                # position errors, two stop lists interleaved); at most SKIP in a row


def tile_of(lon, lat):
    x = (lon + 180) / 360 * N
    y = (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * N
    return x, y


def lonlat(X, Y, extent):
    """Global tile-grid units (z14 tile * extent) to lon/lat."""
    lon = X / (N * extent) * 360 - 180
    lat = math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * Y / (N * extent)))))
    return lon, lat


# ---------- tiles ----------

def tiles_for(segments, pad=1):
    """z14 tiles along each (lon, lat) -> (lon, lat) segment, with `pad` tiles around."""
    out = set()
    for (x0, y0), (x1, y1) in segments:
        a, b = tile_of(x0, y0), tile_of(x1, y1)
        steps = max(1, int(max(abs(b[0] - a[0]), abs(b[1] - a[1])) * 4))
        for k in range(steps + 1):
            f = k / steps
            tx, ty = int(a[0] + (b[0] - a[0]) * f), int(a[1] + (b[1] - a[1]) * f)
            for dx in range(-pad, pad + 1):
                for dy in range(-pad, pad + 1):
                    out.add((tx + dx, ty + dy))
    return out


def fetch_tiles(tiles):
    """Return {(x, y): bytes}, downloading tiles not yet in raw/roads/."""
    os.makedirs(CACHE, exist_ok=True)
    path = lambda t: os.path.join(CACHE, f'{Z}_{t[0]}_{t[1]}.pbf')
    missing = [t for t in tiles if not os.path.exists(path(t))]
    if missing:
        with urllib.request.urlopen(urllib.request.Request(TILEJSON, headers=UA), timeout=30) as r:
            url = json.load(r)['tiles'][0]
        with open(os.path.join(CACHE, 'SOURCE.txt'), 'w') as f:
            f.write(f'{url}\nfetched {time.strftime("%Y-%m-%d %H:%M")} (OpenFreeMap, OpenMapTiles schema, OSM data ODbL)\n')
        print(f'roads: downloading {len(missing)} of {len(tiles)} z{Z} tiles from {url}')

        def get(t):
            for attempt in range(4):
                try:
                    q = urllib.request.Request(url.replace('{z}', str(Z)).replace('{x}', str(t[0])).replace('{y}', str(t[1])), headers=UA)
                    with urllib.request.urlopen(q, timeout=30) as r:
                        data = r.read()
                    with open(path(t) + '.part', 'wb') as f:
                        f.write(data)
                    os.replace(path(t) + '.part', path(t))
                    return
                except Exception:                      # transient network errors: back off and retry
                    if attempt == 3:
                        raise
                    time.sleep(2 ** attempt)
        with ThreadPoolExecutor(4) as ex:
            list(ex.map(get, missing))
    out = {}
    for t in tiles:
        with open(path(t), 'rb') as f:
            out[t] = f.read()
    return out


# ---------- Mapbox Vector Tile decoding (only what the transportation layer needs) ----------

def _varint(b, i):
    r = s = 0
    while True:
        c = b[i]; i += 1
        r |= (c & 0x7f) << s; s += 7
        if c < 0x80:
            return r, i


def _fields(b, i, end):
    while i < end:
        key, i = _varint(b, i)
        f, w = key >> 3, key & 7
        if w == 0:
            v, i = _varint(b, i); yield f, w, v
        elif w == 2:
            n, i = _varint(b, i); yield f, w, (i, i + n); i += n
        elif w == 5:
            yield f, w, b[i:i + 4]; i += 4
        elif w == 1:
            yield f, w, b[i:i + 8]; i += 8
        else:
            raise ValueError(f'wire type {w}')


def _packed(b, a, e):
    out = []
    while a < e:
        v, a = _varint(b, a); out.append(v)
    return out


def _value(b, a, e):
    for f, w, v in _fields(b, a, e):
        if f == 1: return b[v[0]:v[1]].decode('utf-8')
        if f == 2: return struct.unpack('<f', v)[0]
        if f == 3: return struct.unpack('<d', v)[0]
        if f in (4, 5): return v if f == 5 or v < 1 << 63 else v - (1 << 64)
        if f == 6: return (v >> 1) ^ -(v & 1)
        if f == 7: return bool(v)
    return None


def decode_lines(b, layer_name='transportation'):
    """Yield (properties, extent, [polyline in tile units]) for each line feature of one layer."""
    for f, w, (a, e) in ((f, w, v) for f, w, v in _fields(b, 0, len(b)) if f == 3 and w == 2):
        name, keys, vals, feats, extent = None, [], [], [], 4096
        for g, w2, v in _fields(b, a, e):
            if g == 1: name = b[v[0]:v[1]].decode('utf-8')
            elif g == 2: feats.append(v)
            elif g == 3: keys.append(b[v[0]:v[1]].decode('utf-8'))
            elif g == 4: vals.append(v)
            elif g == 5: extent = v
        if name != layer_name:
            continue
        vals = [_value(b, *v) for v in vals]
        for fa, fe in feats:
            tags, geom, gtype = [], [], 0
            for g, w2, v in _fields(b, fa, fe):
                if g == 2: tags = _packed(b, *v)
                elif g == 3: gtype = v
                elif g == 4: geom = _packed(b, *v)
            if gtype != 2:
                continue
            props = {keys[tags[k]]: vals[tags[k + 1]] for k in range(0, len(tags) - 1, 2)}
            lines, cur, x, y, i = [], None, 0, 0, 0
            while i < len(geom):
                cmd, cnt = geom[i] & 7, geom[i] >> 3; i += 1
                if cmd in (1, 2):
                    for _ in range(cnt):
                        dx, dy = geom[i], geom[i + 1]; i += 2
                        x += (dx >> 1) ^ -(dx & 1); y += (dy >> 1) ^ -(dy & 1)
                        if cmd == 1:
                            cur = [(x, y)]; lines.append(cur)
                        else:
                            cur.append((x, y))
            yield props, extent, [l for l in lines if len(l) > 1]


def clip(line, lo, hi):
    """Clip a polyline to the square [lo, hi]^2; return the pieces inside (Liang-Barsky per segment)."""
    out, cur = [], None
    for (x0, y0), (x1, y1) in zip(line, line[1:]):
        t0, t1, dx, dy, ok = 0.0, 1.0, x1 - x0, y1 - y0, True
        for p, q in ((-dx, x0 - lo), (dx, hi - x0), (-dy, y0 - lo), (dy, hi - y0)):
            if p == 0:
                if q < 0: ok = False; break
            else:
                r = q / p
                if p < 0: t0 = max(t0, r)
                else: t1 = min(t1, r)
        if not ok or t0 > t1:
            cur = None; continue
        a = (x0 + dx * t0, y0 + dy * t0); c = (x0 + dx * t1, y0 + dy * t1)
        if cur is None or cur[-1] != a or t0 > 0:
            cur = [a]; out.append(cur)
        if c != cur[-1]:
            cur.append(c)
        if t1 < 1:
            cur = None
    return [p for p in out if len(p) > 1]


# ---------- graph ----------

class Roads:
    """Directed road graph. Nodes are road vertices on the global z14 grid; edges carry metres and cost."""

    def __init__(self, tiles):
        self.xy = []                  # node -> (x, y) metres in a local plane (lon * KX, lat * KY)
        self.ll = []                  # node -> (lon, lat)
        self.adj = []                 # node -> [(to, metres, cost, against a one-way)]
        self.edges = []               # undirected edges (a, b, metres, class, oneway, level, cost per metre), for snapping
        idx = {}

        def node(X, Y, extent):
            k = (round(X), round(Y))
            n = idx.get(k)
            if n is None:
                n = idx[k] = len(self.xy)
                lon, lat = lonlat(k[0], k[1], extent)
                self.ll.append((lon, lat)); self.xy.append((lon * KX, lat * KY)); self.adj.append([])
            return n

        seen = set()
        for (tx, ty), b in tiles.items():
            for props, extent, lines in decode_lines(b):
                cls = props.get('class')
                if cls not in CLASS_COST or props.get('indoor') == 1:
                    continue
                cost = CLASS_COST[cls] * (ACCESS_NO if props.get('access') == 'no' else 1)
                ow = props.get('oneway') or 0
                level = (props.get('brunnel'), props.get('layer'))
                for line in lines:
                    for piece in clip(line, 0, extent):
                        ns = [node(tx * extent + x, ty * extent + y, extent) for x, y in piece]
                        for a, c in zip(ns, ns[1:]):
                            if a == c or (a, c) in seen or (c, a) in seen:
                                continue
                            seen.add((a, c))
                            self._edge(a, c, cost, ow, cls, level)
        self._join_crossings()
        self._join_dead_ends()

    def _edge(self, a, c, cost, ow, cls, level=None):
        (ax, ay), (cx, cy) = self.xy[a], self.xy[c]
        m = math.hypot(cx - ax, cy - ay)
        self.adj[a].append((c, m, m * cost, ow == -1))
        self.adj[c].append((a, m, m * cost, ow == 1))
        self.edges.append((a, c, m, cls, ow, level, cost))

    def _split(self, splits):
        """Put nodes on edges: {edge index: [(fraction from the edge start, node)]}."""
        for k, pts in splits.items():
            a, c, m, cls, ow, lv, cost = self.edges[k]
            self.adj[a] = [t for t in self.adj[a] if t[0] != c]
            self.adj[c] = [t for t in self.adj[c] if t[0] != a]
            self.edges[k] = None
            chain = [a] + [n for _, n in sorted(pts)] + [c]
            for p, q in zip(chain, chain[1:]):
                self._edge(p, q, cost, ow, cls, lv)

    def _join_crossings(self):
        """The tile simplifier also drops the vertex two through roads share at a crossroads, so no bus could turn there
        and a turn of 200 m became a drive of a kilometre or more. Roads that cross at one level get their junction back;
        a bridge or tunnel keeps its own level and stays apart."""
        cell = 25.0
        grid = {}
        for k, e in enumerate(self.edges):
            (ax, ay), (cx, cy) = self.xy[e[0]], self.xy[e[1]]
            for i in range(int(min(ax, cx) // cell), int(max(ax, cx) // cell) + 1):
                for j in range(int(min(ay, cy) // cell), int(max(ay, cy) // cell) + 1):
                    grid.setdefault((i, j), []).append(k)
        splits, seen = {}, set()
        for ks in grid.values():
            for i, k in enumerate(ks):
                a, c, m, _, _, level, _ = self.edges[k]
                (ax, ay), (cx, cy) = self.xy[a], self.xy[c]
                rx, ry = cx - ax, cy - ay
                for o in ks[i + 1:]:
                    p, q, om, _, _, other, _ = self.edges[o]
                    if level != other or p in (a, c) or q in (a, c):
                        continue
                    (px, py), (qx, qy) = self.xy[p], self.xy[q]
                    sx, sy = qx - px, qy - py
                    den = rx * sy - ry * sx
                    if not den:
                        continue
                    f = ((px - ax) * sy - (py - ay) * sx) / den
                    g = ((px - ax) * ry - (py - ay) * rx) / den
                    if not (0 <= f <= 1 and 0 <= g <= 1) or (k, o) in seen:
                        continue
                    seen.add((k, o))
                    # an end of either road at the crossing serves as the junction; otherwise a new node does
                    if f * m < 0.5 or (1 - f) * m < 0.5:
                        n = a if f < 0.5 else c
                    elif g * om < 0.5 or (1 - g) * om < 0.5:
                        n = p if g < 0.5 else q
                    else:
                        n = len(self.xy)
                        x, y = ax + rx * f, ay + ry * f
                        self.xy.append((x, y)); self.ll.append((x / KX, y / KY)); self.adj.append([])
                    if n not in (a, c):
                        splits.setdefault(k, {})[n] = f
                    if n not in (p, q):
                        splits.setdefault(o, {})[n] = g
        self._split({k: [(f, n) for n, f in on.items()] for k, on in splits.items()})
        self.crossings = len(seen)

    def _join_dead_ends(self):
        """Tile seams and simplified junctions leave a road end a metre or two from the road it meets, often from the
        middle of a segment whose junction vertex the tile simplifier dropped: put the end back on that road."""
        cell = 10.0
        grid = {}
        self.edges = [e for e in self.edges if e]
        for k, e in enumerate(self.edges):
            (ax, ay), (cx, cy) = self.xy[e[0]], self.xy[e[1]]
            for i in range(int(min(ax, cx) // cell), int(max(ax, cx) // cell) + 1):
                for j in range(int(min(ay, cy) // cell), int(max(ay, cy) // cell) + 1):
                    grid.setdefault((i, j), []).append(k)
        dead = [n for n, a in enumerate(self.adj) if len(a) == 1]
        level = {}
        for e in self.edges:
            level[e[0]] = level[e[1]] = e[5]
        splits, joins = {}, []
        for n in dead:
            x, y = self.xy[n]
            nb = self.adj[n][0][0]
            best = (JOIN_M, None, 0.0)
            gx, gy = int(x // cell), int(y // cell)
            for i in (gx - 1, gx, gx + 1):
                for j in (gy - 1, gy, gy + 1):
                    for k in grid.get((i, j), ()):
                        a, c = self.edges[k][0], self.edges[k][1]
                        if n in (a, c) or nb in (a, c) or self.edges[k][5] != level[n]:
                            continue
                        (ax, ay), (cx, cy) = self.xy[a], self.xy[c]
                        dx, dy = cx - ax, cy - ay; L2 = dx * dx + dy * dy or 1e-9
                        f = max(0.0, min(1.0, ((x - ax) * dx + (y - ay) * dy) / L2))
                        d = math.hypot(ax + dx * f - x, ay + dy * f - y)
                        if d < best[0]:
                            best = (d, k, f)
            d, k, f = best
            if k is None:
                continue
            a, c, m = self.edges[k][0], self.edges[k][1], self.edges[k][2]
            if f * m < 0.5 or (1 - f) * m < 0.5:             # at an end of that segment: join the two nodes
                joins.append((n, a if f * m < 0.5 else c))
            else:                                             # mid-segment: the dead end becomes a vertex of it
                splits.setdefault(k, []).append((f, n))
        self._split(splits)
        for n, o in joins:
            self._edge(n, o, 1.0, 0, 'join')
        self.joined = len(joins) + sum(len(p) for p in splits.values())

    # ---------- snapping ----------

    def index_edges(self, cell=100.0):
        self.cell = cell
        self.egrid = {}
        for k, e in enumerate(self.edges):
            if e is None or e[3] == 'join':
                continue
            a, c = e[0], e[1]
            (ax, ay), (cx, cy) = self.xy[a], self.xy[c]
            for i in range(int(min(ax, cx) // cell), int(max(ax, cx) // cell) + 1):
                for j in range(int(min(ay, cy) // cell), int(max(ay, cy) // cell) + 1):
                    self.egrid.setdefault((i, j), []).append(k)

    def snap(self, lon, lat, radius=60.0, far=150.0, slack=30.0, most=4):
        """Candidate points on roads near a stop: [(metres off, edge index, fraction from edge start, (lon, lat))]."""
        px, py = lon * KX, lat * KY
        for r in (radius, far):
            found = {}
            gx, gy, k = int(px // self.cell), int(py // self.cell), int(r // self.cell) + 1
            for i in range(gx - k, gx + k + 1):
                for j in range(gy - k, gy + k + 1):
                    for e in self.egrid.get((i, j), ()):
                        if e in found:
                            continue
                        a, c = self.edges[e][0], self.edges[e][1]
                        (ax, ay), (cx, cy) = self.xy[a], self.xy[c]
                        dx, dy = cx - ax, cy - ay; L2 = dx * dx + dy * dy or 1e-9
                        f = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / L2))
                        d = math.hypot(ax + dx * f - px, ay + dy * f - py)
                        if d <= r:
                            found[e] = (d, e, f)
            if found:
                cands = sorted(found.values())
                best = cands[0][0]
                # one candidate per road: drop a candidate within 4 m of a better one (the next edge of the same way)
                out = []
                for d, e, f in cands:
                    if d > best + slack or len(out) == most:
                        break
                    pt = self.point(e, f)
                    if all(math.hypot((pt[0] - q[3][0]) * KX, (pt[1] - q[3][1]) * KY) > 4 for q in out):
                        out.append((d, e, f, pt))
                return out
        return []

    def point(self, e, f):
        a, c = self.edges[e][0], self.edges[e][1]
        (ax, ay), (cx, cy) = self.ll[a], self.ll[c]
        return (ax + (cx - ax) * f, ay + (cy - ay) * f)

    # ---------- routing ----------

    def _dir_cost(self, a, c, contra=CONTRA):
        for to, m, cost, back in self.adj[a]:
            if to == c:
                return m, cost * (contra if back else 1)
        return None

    def route(self, src, targets, goal, limit, contra=CONTRA):
        """Cheapest road paths from candidate src to every candidate in targets (A*, heuristic toward goal lon/lat).

        src and targets are snap candidates (d, edge, fraction, point). Returns {target index: (cost, metres, [nodes])};
        the path runs src point -> nodes -> target point. Searches no further than cost `limit`; driving against a one-way
        costs `contra` times its length.
        """
        _, e, f, _ = src
        a, c, m = self.edges[e][0], self.edges[e][1], self.edges[e][2]
        gx, gy = goal[0] * KX, goal[1] * KY
        tslack = max(t[0] for t in targets) + 5
        h = lambda n: max(0.0, math.hypot(self.xy[n][0] - gx, self.xy[n][1] - gy) - tslack)
        dist, metres, parent = {}, {}, {}
        heap = []
        for n, frac in ((c, 1 - f), (a, f)):            # leave the src point along its edge, either way allowed by one-ways
            dc = self._dir_cost(a, c, contra) if n == c else self._dir_cost(c, a, contra)
            if dc is None:
                continue
            mm, cost = dc[0] * frac, dc[1] * frac
            if cost < dist.get(n, 1e18):
                dist[n] = cost; metres[n] = mm; parent[n] = None
                heapq.heappush(heap, (cost + h(n), cost, n))
        # target exits: node -> [(target index, extra cost, extra metres)] reaching the target point along its edge
        exits = {}
        for ti, (_, te, tf, _) in enumerate(targets):
            ta, tc = self.edges[te][0], self.edges[te][1]
            for n, frac, nxt in ((ta, tf, tc), (tc, 1 - tf, ta)):
                dc = self._dir_cost(n, nxt, contra)
                if dc is not None:
                    exits.setdefault(n, []).append((ti, dc[1] * frac, dc[0] * frac))
        best = {}
        # same edge, straight along it
        for ti, (_, te, tf, _) in enumerate(targets):
            if te == e:
                dc = self._dir_cost(a, c, contra) if tf >= f else self._dir_cost(c, a, contra)
                if dc is not None:
                    frac = abs(tf - f)
                    best[ti] = (dc[1] * frac, dc[0] * frac, [])
        done = set()
        worst = lambda: max(v[0] for v in best.values()) if len(best) == len(targets) else 1e18
        while heap:
            fq, g, n = heapq.heappop(heap)
            if n in done:
                continue
            if fq > limit or fq >= worst():
                break
            done.add(n)
            for ti, xc, xm in exits.get(n, ()):
                tot = g + xc
                if tot < best.get(ti, (1e18,))[0]:
                    path, k = [], n
                    while k is not None:
                        path.append(k); k = parent[k]
                    best[ti] = (tot, metres[n] + xm, path[::-1])
            for to, mm, cost, back in self.adj[n]:
                ng = g + (cost * contra if back else cost)
                if ng < dist.get(to, 1e18):
                    dist[to] = ng; metres[to] = metres[n] + mm; parent[to] = n
                    heapq.heappush(heap, (ng + h(to), ng, to))
        return best

    def contra_metres(self, nodes):
        """Metres of a node path driven against a one-way."""
        out = 0.0
        for a, c in zip(nodes, nodes[1:]):
            for to, m, cost, back in self.adj[a]:
                if to == c:
                    out += m if back else 0
                    break
        return out

    # ---------- a bus route through its stops ----------

    def route_stops(self, stops, cache, stats, wide=False):
        """Road path through a sequence of stops [(stop id, lon, lat)].

        Each stop snaps to a few nearby road points (both carriageways of a divided road, say); the chain of snaps
        with the cheapest road paths wins (Viterbi). Mark disconnected hops as gaps so they never become roads on the map.
        A stop far off the way between its neighbours (a misplaced GTFS position) is passed by: it gets the
        point halfway between them. Returns points, stop indexes and the stop numbers before gaps.
        """
        use = self._plausible(stops)
        stats['misplaced'] |= {stops[i][0] for i in set(range(len(stops))) - set(use)}
        sub = [stops[i] for i in use]
        cands = []
        for sid, lon, lat in sub:
            if sid not in cache['snap']:
                cache['snap'][sid] = (self.snap(lon, lat, radius=90, slack=70, most=8) if wide else self.snap(lon, lat)) or [(0.0, None, 0.0, (lon, lat))]
            cands.append(cache['snap'][sid])
        score = [SNAP_W * c[0] for c in cands[0]]
        back = []
        for i in range(len(sub) - 1):
            hops = self._hops(sub[i], sub[i + 1], cands[i], cands[i + 1], cache)
            nxt, bk = [], []
            for q, cq in enumerate(cands[i + 1]):
                best = (1e18, None, None)
                for p, cp in enumerate(cands[i]):
                    hop = hops.get((p, q))
                    if hop is None:                          # straight from snap to snap, used only if nothing else is
                        d = math.hypot((cq[3][0] - cp[3][0]) * KX, (cq[3][1] - cp[3][1]) * KY)
                        hop = (FALLBACK + d, d, None, 0)
                    if score[p] + hop[0] < best[0]:
                        best = (score[p] + hop[0], p, hop)
                nxt.append(best[0] + SNAP_W * cq[0]); bk.append(best[1:])
            score = nxt; back.append(bk)
        # walk back the cheapest chain and lay out the points
        q = min(range(len(score)), key=score.__getitem__)
        chain = []
        for i in range(len(sub) - 2, -1, -1):
            p, hop = back[i][q]
            chain.append((p, q, hop)); q = p
        chain.reverse()
        # A service road or disconnected carriageway can consume all four snaps.
        # Retry only affected patterns, without relaxing the distance limit on a hop.
        if not wide and any(hop[2] is None for _, _, hop in chain):
            return self.route_stops(stops, cache.setdefault('wide', {'snap': {}, 'hop': {}}), stats, True)
        pts, at = [cands[0][chain[0][0]][3] if chain else cands[0][0][3]], [0]
        gaps = []
        for i, (p, q, hop) in enumerate(chain):
            if sub[i][0] == sub[i + 1][0]:
                stats['same'] += 1
            elif hop[2] is None:
                gaps.append(use[i])
                stats['fallback'] += 1; stats['fallback_m'] += hop[1]; stats['fallback_pairs'].add((sub[i][0], sub[i + 1][0]))
            else:
                stats['road'] += 1
                if hop[3] == 2:
                    stats['contra_last'] += 1
                c = self.contra_metres(hop[2])
                if c:
                    stats['contra'] += 1; stats['contra_m'] += c
                pts.extend(self.ll[n] for n in hop[2])
            pts.append(cands[i + 1][q][3]); at.append(len(pts) - 1)
            stats['snap_m'].append(cands[i + 1][q][0])
        self._fold_spikes(pts, at, stats)
        if len(use) == len(stops):
            return pts, at, gaps
        cum = [0.0]
        for a, b in zip(pts, pts[1:]):
            cum.append(cum[-1] + math.hypot((b[0] - a[0]) * KX, (b[1] - a[1]) * KY))
        full = []
        for k in range(len(use) - 1):                        # passed-by stops: spread evenly between their neighbours
            a, b, run = at[k], at[k + 1], use[k + 1] - use[k]
            full.append(a)
            for r in range(1, run):
                want = cum[a] + (cum[b] - cum[a]) * r / run
                full.append(min(range(a, b + 1), key=lambda t: abs(cum[t] - want)))
        full.append(at[-1])
        return pts, full, gaps

    @staticmethod
    def _fold_spikes(pts, at, stats):
        """A path that runs out to a stop's road point and straight back the same way (the stop sits just off the
        bus's turn, or on a side road) leaves a spike: cut it, and put the stop where the spike starts."""
        for i in range(len(at) - 2, 0, -1):
            k, j, leg = at[i], 0, 0.0
            while at[i - 1] < k - j - 1 and k + j + 1 < at[i + 1] and pts[k - j - 1] == pts[k + j + 1]:
                a, b = pts[k - j - 1], pts[k - j]
                leg += math.hypot((b[0] - a[0]) * KX, (b[1] - a[1]) * KY); j += 1
            if j and leg <= SPIKE_M:
                del pts[k - j + 1:k + j + 1]
                at[i] = k - j
                for t in range(i + 1, len(at)):
                    at[t] -= 2 * j
                stats['spikes'] += 1

    @staticmethod
    def _plausible(stops):
        """Indexes of the stops to route through: the subsequence (first and last kept) with the shortest straight
        stop-to-stop length, each stop left out costing MISPLACED_M (shortest path over a DAG)."""
        n = len(stops)
        dist = lambda a, b: math.hypot((b[1] - a[1]) * KX, (b[2] - a[2]) * KY)
        best, prev = [0.0] + [1e18] * (n - 1), [-1] * n
        for j in range(1, n):
            for i in range(max(0, j - SKIP - 1), j):
                c = best[i] + dist(stops[i], stops[j]) + MISPLACED_M * (j - i - 1)
                if c < best[j]:
                    best[j], prev[j] = c, i
        keep, j = [], n - 1
        while j >= 0:
            keep.append(j); j = prev[j]
        return keep[::-1]

    def _hops(self, a, b, ca, cb, cache):
        """Road paths for the hop from stop a to stop b between their snap candidates: {(p, q): (cost, metres, nodes,
        tier)}. Tier 1 keeps one-ways; only if it finds no sane path at all does tier 2 let a bus run against one."""
        key = (a[0], b[0])
        if key in cache['hop']:
            return cache['hop'][key]
        out = {}
        if a[0] == b[0]:                                     # the same stop twice in a row: stay put
            out = {(p, p): (0.0, 0.0, [], 1) for p in range(len(ca))}
        else:
            straight = math.hypot((b[1] - a[1]) * KX, (b[2] - a[2]) * KY)
            sane = max(SANE * straight, straight + SANE_ADD)
            tg = [k for k, c in enumerate(cb) if c[1] is not None]
            for tier, contra in ((1, CONTRA), (2, CONTRA_LAST)):
                for p, cp in enumerate(ca):
                    if cp[1] is None or not tg:
                        continue
                    r = self.route(cp, [cb[k] for k in tg], (b[1], b[2]), CLASS_COST['service'] * sane, contra)
                    for k, v in r.items():
                        if v[1] <= sane:
                            out[(p, tg[k])] = (v[0], v[1], v[2], tier)
                if out:
                    break
        cache['hop'][key] = out
        return out
