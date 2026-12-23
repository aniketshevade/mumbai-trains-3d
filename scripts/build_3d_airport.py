"""Airfield paving and paint. Run with raw/city/venv/bin/python scripts/build_3d_airport.py."""
import gzip, json, math
from collections import defaultdict
from pathlib import Path

import numpy as np
import pyarrow.parquet as pq
import shapely as s
from shapely.geometry import LineString, Point, Polygon, shape

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'data/3d/airport'
WORLD = 40075016.686 * math.cos(math.radians(19.08))
TILE = WORLD / 16384
# Thresholds used by air.js, including its choice of ends on displaced runways.
ENDS = {'BOM': [('09', (72.8477, 19.08841), '27', (72.88067, 19.08888)),
                ('14', (72.85721, 19.09851), '32', (72.87544, 19.08169))],
        'NMI': [('08', (73.04792, 18.9824), '26', (73.08275, 18.98685))]}


def merc(ll):
    lon, lat = np.array(ll).T
    return np.column_stack(((lon + 180) / 360, (1 - np.arcsinh(np.tan(np.radians(lat))) / np.pi) / 2)) * WORLD


def unit(v):
    return v / np.linalg.norm(v)


def right(v):
    return np.array([-v[1], v[0]])


def merge(parts):
    return s.union_all(list(parts), grid_size=.01)


def lines(g):
    return [p for p in s.get_parts(g) if p.geom_type == 'LineString' and p.length > .05]


def strip(points, w):
    return LineString(points).buffer(w / 2, cap_style='flat', join_style='mitre')


def rect(p, u, length, width):
    a, b = u * (length / 2), right(u) * (width / 2)
    return Polygon([p-a-b, p+a-b, p+a+b, p-a+b])


def slopes(tile):
    # Only the fringe of either airport rises. Cut there on the same diagonals as geo.groundHeight.
    g = json.loads((OUT.parent / 'height.json').read_text())
    b = np.frombuffer(gzip.decompress((OUT.parent / 'height.bin').read_bytes()), np.uint8).reshape(2, g['ny'], g['nx'])
    h = (b[0] + 256 * b[1].astype(np.int32)).cumsum(axis=1) % 65536
    n = g['step']
    i, j = (tile - [g['x0'], g['y0']]) * n
    faces = []
    for y in range(-2*n, 3*n):
        for x in range(-2*n, 3*n):
            if h[j+y:j+y+2, i+x:i+x+2].any():
                a, b, c, d = (np.array([[0, 0], [1, 0], [1, 1], [0, 1]]) + [x, y]) * (TILE / n)
                faces.extend([Polygon([a, b, c]), Polygon([a, c, d])])
    return s.STRtree(faces)


def triangles(g, tree):
    parts = s.get_parts(s.make_valid(s.set_precision(g, .01)))
    parts = parts[s.get_type_id(parts) == 3]
    if not len(parts):
        return []
    i, j = tree.query(parts, predicate='intersects')
    if len(i):
        faces = tree.geometries[j]
        pieces = s.get_parts(s.intersection(parts[i], faces, grid_size=.01))
        flat = s.get_parts(s.difference(parts, merge(tree.geometries[np.unique(j)]), grid_size=.01))
        parts = np.concatenate([flat, pieces])
    tris = s.get_parts(s.constrained_delaunay_triangles(parts[s.get_type_id(parts) == 3]))
    xy = np.rint(s.get_coordinates(tris).reshape(-1, 4, 2)[:, :3] * 100).astype(np.int64)
    a, b = xy[:, 1] - xy[:, 0], xy[:, 2] - xy[:, 0]
    cross = a[:, 0]*b[:, 1] - a[:, 1]*b[:, 0]
    xy[cross > 0] = xy[cross > 0, ::-1]
    return xy[cross != 0].ravel().tolist()


# Strokes on a 4 by 6 grid, read on final or taxiing in. A space lifts the brush.
FONT = {
    '0': '103041453616050110', '1': '012026', '2': '0110304142050646', '3': '003041423343453606 1333',
    '4': '300444 3036', '5': '400003334445361605', '6': '41301001051636444303',
    '7': '004016', '8': '13334241301001021304051636454433', '9': '133342413010010213 4245361605',
    'A': '062046 1434', 'G': '41301001051636454323', 'K': '0006 400346', 'L': '000646',
    'R': '06003041423303 2346', 'S': '413010010213334445361605', 'V': '002640', 'Y': '002326 4023',
}


def label(text, p, u, scale, height):
    strokes = []
    for i, ch in enumerate(text):
        for path in FONT[ch].split():
            pts = [p + right(u)*scale*(int(x)-2+(i-(len(text)-1)/2)*6.5) + u*height*(3-int(y))/6
                   for x, y in zip(path[::2], path[1::2])]
            strokes.append(LineString(pts).buffer(.58*scale, join_style='bevel', cap_style='square'))
    return merge(strokes)


def runway_marks(a, b, names, width):
    length, u, w = math.dist(a, b), unit(b-a), width/2
    paint = [rect((a+b)/2 + right(u)*side*(w-.65), u, length, .9) for side in (-1, 1)]
    count = round((length-200)/60)
    for i in range(count):
        paint.append(rect(a+u*(100+(i+.5)*(length-200)/count), u, 30, .9))
    for p, f, name in [(a, u, names[0]), (b, -u, names[1])]:
        paint.extend([rect(p+f*.9, f, 1.8, width), label(name, p+f*67, f, 1.5, 27)])
        for side in (-1, 1):
            r = right(f)*side
            for i in range(8 if width >= 60 else 6):
                paint.append(rect(p+f*21+r*(2.7+i*3.6), f, 30, 1.8))
            paint.append(rect(p+f*430+r*13.5, f, 60, 9))
            for dist, n in [(150, 3), (300, 3), (600, 2), (750, 1), (900, 1)]:
                for j in range(n):
                    paint.append(rect(p+f*(dist+11.25)+r*(10.5+j*3), f, 22.5, 1.5))
    return merge(paint)


def stands(features, walls):
    # Follow buildTaxi in air.js. Point bays use the free end of the mapped lead-in.
    adj, ends, points = defaultdict(list), [], []
    for kind, ref, g in features:
        if kind not in ('taxiway', 'stand'):
            continue
        if g.geom_type == 'Point':
            points.append((ref.removeprefix('Bay '), g))
            continue
        c = list(g.coords)
        for a, b in zip(c, c[1:]):
            adj[a].append(b)
            adj[b].append(a)
    for kind, ref, g in features:
        if kind == 'stand' and g.geom_type == 'LineString':
            a, b = g.coords[0], g.coords[-1]
            ends.append((ref, a if len(adj[a]) == 1 and len(adj[b]) > 1 else b))
    taken = {p for _, p in ends}
    free = {p: Point(p) for p in adj if len(adj[p]) == 1 and p not in taken}
    for ref, pt in points:
        p = min(free, key=lambda q: free[q].distance(pt))
        if pt.distance(free[p]) < 15:
            ends.append((ref, p))
            del free[p]
    for ref, end in ends:
        p = np.array(end)
        u = unit(p-adj[end][0])
        clear = next((d for d in range(2, 16, 2) if walls.distance(Point(p+u*d)) <= 1.5), 16)
        yield ref, p-u*(16-clear), u


def holds(raw, local, taxi, runway):
    out = []
    for item in raw:
        if item.get('tags', {}).get('aeroway') != 'holding_position':
            continue
        pt = Point(local([[item['lon'], item['lat']]])[0])
        line = min(taxi, key=pt.distance)
        d = line.project(pt)
        p = np.array(line.interpolate(d).coords[0])
        u = unit(np.subtract(line.interpolate(min(line.length, d+3)).coords[0], line.interpolate(max(0, d-3)).coords[0]))
        if Point(p+u).distance(runway) > Point(p-u).distance(runway):
            u = -u
        for j in range(4):
            q = p+u*(j-1.5)*.34
            if j < 2:
                out.append(rect(q, u, .17, 22))
            else:
                for k in range(-6, 7):
                    out.append(rect(q+right(u)*k*1.7, u, .17, .95))
    return out


def bake(code, streets):
    raw = json.loads((ROOT / f'raw/airports/{code}.json').read_text())['elements']
    ends = ENDS[code]
    tile = np.floor(merc([p for _, a, _, b in ends for p in (a, b)]).mean(axis=0) / TILE).astype(int)
    local = lambda ll: merc(ll)-tile*TILE
    data = json.loads((ROOT / 'data/airports.json').read_text())['features']
    by, widths, features = defaultdict(list), {}, []
    for f in data:
        t = f['properties']
        if t['a'] != code:
            continue
        k, ref = t['k'], t.get('ref', '')
        g = s.transform(shape(f['geometry']), local)
        if g.geom_type == 'Polygon':
            g = g.buffer(0)
        if k == 'runway' and ref:
            widths[ref] = t['w']
        by[k].append(g)
        features.append((k, ref, g))

    field, walls = by['aerodrome'][0], merge(by['terminal']).boundary
    paths = by['taxiway'] + [g for g in by['stand'] if g.geom_type == 'LineString']
    taxi = merge(p.buffer(11.5, quad_segs=4) for p in by['taxiway']).simplify(.18)
    stops = list(stands(features, walls))
    apron = merge(by['apron'] + [g.buffer(20, join_style='mitre') for g in by['hangar']] +
                  [p.buffer(15, quad_segs=3) for p in paths[len(by['taxiway']):]] +
                  [rect(p-u*16, u, 58, 39) for ref, p, u in stops]).intersection(field)
    bases, white, runways = [], [], []
    for n, start, m, end in ends:
        a, b = local([start, end])
        w = widths[n+'/'+m]
        r = rect((a+b)/2, unit(b-a), math.dist(a, b), w)
        bases.append(r)
        marks = runway_marks(a, b, (n, m), w)
        white.append(marks.difference(bases[0].buffer(1)) if len(bases) > 1 else marks)
        runways.append([*a, *b, w])
    active = merge(bases)
    # W1 joins the displaced section before 32. Only the two short stopways get chevrons.
    displaced = [g for k, ref, g in features if k == 'runway' and not ref and code == 'BOM']
    extra = merge(l.buffer(22.5, cap_style='flat') for l in by['stopway'] + displaced)
    safety = active.union(extra)
    signs = []
    if code == 'BOM':
        a, b = local([ends[1][1], ends[1][3]])
        u = unit(b-a)
        for p, f in [(a, u), (b+u*displaced[0].length, -u)]:
            for i in range(2):
                q = p-f*(9+i*25)
                signs.append(strip([q-f*10-right(f)*19, q, q-f*10+right(f)*19], 1.3))
        for d in [14, 72, 130]:
            q = b+u*d
            white.extend([strip([q+u*9-right(u)*4, q, q+u*9+right(u)*4], 1.2), rect(q+u*23, u, 38, .9)])

    # Leave gates at service entrances, and a clear strip across each approach.
    roads = merge(p.buffer(3.8, quad_segs=3) for p in by['service_road'])
    border = field.buffer(-2).simplify(1).boundary
    world_border = s.transform(border, lambda xy: xy+tile*TILE)
    nearby = streets.geometries[streets.query(world_border, predicate='intersects')]
    gates = s.transform(world_border.intersection(merge(nearby)), lambda xy: xy-tile*TILE)
    border = border.difference(merge([gates.buffer(8), roads.buffer(5), safety.buffer(25)]))
    ring = field.buffer(-9).simplify(1).boundary.buffer(3, quad_segs=2)
    buildings = merge(by['building']+by['terminal']+by['hangar'])
    roads = roads.union(ring.difference(buildings.buffer(1))).difference(safety.union(taxi))
    grass = merge(by['grass']+[safety.buffer(100), taxi.buffer(28)]).intersection(field)
    grass = grass.difference(merge([buildings, *by['water']]))
    hard = merge([apron, roads, taxi, safety])
    lawn = grass.difference(hard)
    worn = lawn.intersection(hard.simplify(.6).buffer(3.3, quad_segs=2))

    print(code, tile, len(stops), 'stands', flush=True)
    tree = slopes(tile)
    surfaces = [lawn.difference(worn), worn, apron.difference(safety.union(roads)), roads,
                taxi.difference(apron).union(extra).difference(active), bases[0]]
    if len(bases) > 1:
        surfaces.append(bases[1].difference(bases[0]))
    surface = [triangles(g, tree) for g in surfaces]
    # Offset the outline of the union so the yellow edge never closes a junction.
    edge = taxi.boundary.difference(merge([apron, safety]).buffer(.8))
    blue = [list(p.interpolate(d).coords[0]) for p in lines(edge) for d in np.arange(10, p.length, 32)]
    yellow = [p.buffer(.13, quad_segs=2) for p in paths] + signs
    for d in [.45, .85]:
        yellow.append(taxi.buffer(-d, quad_segs=2).boundary.buffer(.09, quad_segs=2).difference(apron))
    yellow.extend(holds(raw, local, by['taxiway'], active))
    ink, red, kit, stains, masts = [], [], [], [], []
    s.prepare(apron)
    # Unconnected point bays have no routing in air.js. Paint them but leave them vacant.
    for k, ref, pt in features:
        if k != 'stand' or not ref or pt.geom_type != 'Point' or not apron.contains(pt):
            continue
        p = np.array(pt.coords[0])
        if any(math.dist(p, q) < 15 for _, q, _ in stops):
            continue
        line = min(paths, key=pt.distance)
        q = np.array(line.interpolate(line.project(pt)).coords[0])
        d = math.dist(p, q)
        if d > 4:
            u = unit(p-q)
            yellow.extend([strip([q, p], .24).intersection(apron), rect(p, u, .35, 6)])
            ref = ref.removeprefix('Bay ')
            centre = p-u*min(d*.6, 28)
            yellow.append(rect(centre, u, 5.5, len(ref)*3.5+1))
            ink.append(label(ref, centre, u, .52, 3.7))
    for ref, p, u in stops:
        r = right(u)
        yellow.append(rect(p, u, .35, 6))
        if ref:
            q = p-u*35
            yellow.append(rect(q, u, 5.5, len(ref)*3.5+1))
            ink.append(label(ref, q, u, .52, 3.7))
        stains.append([*(p-u*14), *u])
        if any(math.dist(p, other) < 34 for other, _ in kit):
            continue
        kit.append((p, u))
        for side in (-1, 1):
            q = p+r*side*18
            red.append(strip([q-u*24, q+u*6, q+u*6-r*side*7], .18))
    # Park on the flanks, keeping the lead-in and adjacent overlapping stands clear.
    parked = defaultdict(list)
    blocked = [rect(p-u*17, u, 56, 16) for _, p, u in stops] + [buildings, roads, *[g.buffer(3) for g in by['jet_bridge']]]
    for i, (p, u) in enumerate(kit):
        tree_boxes = s.STRtree(blocked)
        for side in (-1, 1):
            r = right(u)*side
            for j, (along, across) in enumerate([(3, 13), (-4, 15), (-11, 15)]):
                name = ['tug', 'belt', 'cart', 'stairs', 'bus'][(i*3+j+side) % 5]
                size = {'bus': 12, 'stairs': 7, 'cart': 6, 'belt': 7, 'tug': 4}[name]
                q = p+u*along+r*across
                box = rect(q, u, size+.8, 3.3)
                if apron.covers(box) and not len(tree_boxes.query(box, predicate='intersects')):
                    parked[name].append([*q, *u])
                    blocked.append(box)
                    tree_boxes = s.STRtree(blocked)
            for d in [10, 6, 2]:
                q = p+r*20+u*d
                if all(math.dist(q, m) > 82 for m in masts) and apron.contains(Point(q)) and not len(tree_boxes.query(Point(q).buffer(1), predicate='intersects')):
                    masts.append(q.tolist())
                    blocked.append(Point(q).buffer(1))
                    break

    dark, white = merge(ink), merge(white)
    yellow = merge(yellow).difference(active).difference(dark).difference(white)
    red = merge(red).intersection(apron).difference(yellow.union(dark))
    paint = [triangles(g, tree) for g in [white, yellow, red, dark]]
    if code == 'BOM':
        tower = next(e for e in raw if e.get('tags', {}).get('tower:type') == 'aircraft_control')
        centre = Polygon(local([(p['lon'], p['lat']) for p in tower['geometry']])).centroid.coords[0]
    else:
        # No tagged control tower. Use the operations compound north-east of the terminal.
        centre = local([[73.059747, 18.992572]])[0]
    bridges = []
    for g in by['jet_bridge']:
        c = list(g.coords)
        if walls.distance(Point(c[0])) > walls.distance(Point(c[-1])):
            c.reverse()
        bridges.append(c)
    wall = [list(p.segmentize(12).coords) for p in lines(border)]
    obj = dict(surface=surface, paint=paint, runways=runways, blue=blue, wall=wall, masts=masts,
               stains=stains, tower=list(centre), parked=parked, bridges=bridges, socks=[p.coords[0] for p in by['windsock']])
    data = json.dumps(obj, separators=(',', ':')).encode()
    (OUT / (code+'.bin')).write_bytes(gzip.compress(data, mtime=0))
    print(code, [len(t)//6 for t in surface+paint], 'triangles', len(masts), 'masts', {k: len(v) for k, v in parked.items()}, flush=True)


if __name__ == '__main__':
    OUT.mkdir(parents=True, exist_ok=True)
    roads = pq.read_table(ROOT / 'raw/city/roads.parquet', columns=['geometry'], use_threads=False)
    streets = s.STRtree(s.transform(s.from_wkb(roads['geometry'].to_numpy()), merc))
    for code in ENDS:
        bake(code, streets)
