#!/usr/bin/env python3
"""Port yards, quay edges and civilian traffic. Run with raw/city/venv/bin/python."""
import json
import math
import random
from functools import lru_cache
from pathlib import Path

import numpy as np
import pyarrow.parquet as pq
import shapely as sh
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
RAW, DATA = ROOT / 'raw/city', ROOT / 'data/3d'
OUT = DATA / 'harbour'
WORLD = 40075016.686 * math.cos(math.radians(19.08))
TILE = WORLD / 16384
rng = random.Random(217)


def merc(lon, lat):
    return complex((lon + 180) / 360, (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2)


ORIGIN = merc(72.87, 19.08)


def local(lon, lat):
    return (merc(lon, lat) - ORIGIN) * WORLD


def project(c):
    return WORLD * np.c_[(c[:, 0] + 180) / 360 - ORIGIN.real,
                         (1 - np.arcsinh(np.tan(np.radians(c[:, 1]))) / np.pi) / 2 - ORIGIN.imag]


@lru_cache(64)
def mask(x, y):
    file = DATA / f'ground/s/{x}_{y}.webp'
    if file.exists():
        a = (np.asarray(Image.open(file))[:, :, 0].astype('f') - 128) / 127
        return a * abs(a) * 600


def shore(p):
    q = (p / WORLD + ORIGIN) * 16384
    x, y = int(q.real), int(q.imag)
    a = mask(x, y)
    if a is None:
        return -600
    u, v = (q.real - x) * 512 + .5, (q.imag - y) * 512 + .5
    i, j = int(u), int(v)
    f, g = u - i, v - j
    return ((1-f) * a[j, i] + f * a[j, i+1]) * (1-g) + ((1-f) * a[j+1, i] + f * a[j+1, i+1]) * g


def features(name, cols, filters=None):
    t = pq.read_table(RAW / (name + '.parquet'), columns=[*cols, 'geometry'], filters=filters, use_threads=False)
    g = sh.from_wkb(t['geometry'].to_numpy())
    return zip(*(t[c].to_pylist() for c in cols), sh.transform(g, project))


def railways():
    for _, line in json.loads((ROOT / 'data/rails.json').read_text()):
        ll, v, shift, coord = [], 0, 0, [0, 0]
        axis = 0
        for ch in line:
            n = ord(ch) - 63
            v |= (n & 31) << shift
            shift += 5
            if n < 32:
                coord[axis] += ~(v >> 1) if v & 1 else v >> 1
                axis ^= 1
                v = shift = 0
                if not axis:
                    ll.append(local(coord[1] / 1e6, coord[0] / 1e6))
        if len(ll) > 1:
            yield sh.LineString([(p.real, p.imag) for p in ll])


def obstacles():
    # Restrict the building scan to the two ports and the shores with drying racks.
    filters = [[('x1', '>', x), ('x0', '<', X), ('y1', '>', y), ('y0', '<', Y)]
               for x, y, X, Y in [(72.925, 18.923, 72.966, 18.966), (72.838, 18.935, 72.849, 18.959),
                                  (72.823, 18.908, 72.83, 18.915), (72.81, 19.018, 72.82, 19.026),
                                  (72.834, 19.04, 72.841, 19.048), (72.78, 19.135, 72.81, 19.15)]]
    b = [g for g, in features('building', [], filters)]
    roads = sh.from_wkb(pq.read_table(RAW / 'roads.parquet', columns=['geometry'], use_threads=False)['geometry'].to_numpy())
    roads = list(sh.transform(roads[sh.intersects(sh.box(72.838, 18.923, 72.966, 18.966), roads)], project))
    return sh.STRtree(b), sh.STRtree(roads + list(railways()))


items = {}
routes = []


def add(kind, p, u, size=1, height=1):
    items.setdefault(kind, []).append([round(p.real, 2), round(p.imag, 2), round(math.atan2(u.imag, u.real), 5),
                                      round(size, 3), height])


def point(p):
    return sh.Point(p.real, p.imag)


def segments(g):
    for line in sh.get_parts(g.simplify(1.5)):
        pts = [complex(x, y) for x, y in line.coords]
        yield from zip(pts, pts[1:])


def edge(a, b, kind, pitch, scale=1):
    n = max(1, round(abs(b-a) / pitch))
    step = (b-a) / n
    for i in range(n):
        add(kind, a + (i+.5)*step, step, abs(step), scale)


def ports(buildings, ways):
    land = {n: g for n, g in features('land_use', ['name'], [('class', 'in', ['industrial', 'naval_base'])])}
    jn, mb, navy = (land[k] for k in ['Jawaharlal Nehru Port', 'Mumbai Port Trust', 'Mumbai Naval Base and Dockyard'])
    sea = [g for g, in features('water', [], [('class', '=', 'ocean')]) if g.bounds[3] > 18000][0]
    for a, b in segments(sea.exterior):
        if abs(b-a) > 42 and navy.distance(point((a+b)/2)) < 12:
            edge(a, b, 'plain', 60)

    # Long outside faces of the Nhava Sheva piers and Indira Dock. +z faces water.
    faces = []
    for g, in features('infrastructure', [], [('class', '=', 'pier')]):
        if g.area < 8000 or jn.distance(g) > 15:
            continue
        for a, b in segments(g.exterior):
            if abs(b-a) > 310 and (b-a).real * (b-a).imag < 0:
                faces.append((a, b, 1))
    for n, g in features('water', ['name'], [('class', '=', 'dock')]):
        if n == 'Indira Dock':
            faces.extend((a, b, .67) for a, b in segments(g.exterior) if abs(b-a) > 95)
    rails = []
    for a, b, s in faces:
        u = (b-a)/abs(b-a)
        if shore((a+b)/2 + 13j*u) > 0:
            a, b, u = b, a, -u
        if shore((a+b)/2 + 13j*u) > -3:
            continue
        rail = abs(b-a) > 450
        edge(a, b, 'rail' if rail else 'wall', 24, s)
        if rail:
            rails.append(sh.LineString([(p.real, p.imag) for p in (a, b)]).buffer(33*s))
            for d in range(55, int(abs(b-a))-40, 120 if s == 1 else 155):
                p = a + u*(d + rng.uniform(-14, 14))
                if all(shore(p + u*(x-1j*z)*s) > 0 for x in (-13, 13) for z in (6, 29)) and not len(buildings.query(point(p-17j*u*s), 'dwithin', 21*s)):
                    add('crane', p, u, s)

    # Banks of five rows with truck aisles and breaks across the rows.
    keep_clear = sh.STRtree(rails)
    for area, start, end, depth in [
        (jn, (72.92746, 18.92766), (72.94030, 18.94114), 365),
        (jn, (72.9446, 18.9458), (72.9531, 18.9595), 450),
        (mb, (72.8419, 18.9467), (72.8445, 18.9574), 260),
        (mb, (72.8417, 18.9419), (72.8427, 18.94585), 75)]:
        a, b = local(*start), local(*end)
        u = (b-a) / abs(b-a)
        sh.prepare(area)
        before = len(items.get('stack', []))
        for i in range(int(abs(b-a) / 112)):
            for j in range(0, depth-17, 34):
                if rng.random() < .18:
                    continue
                for k in range(5):
                    for m in range(8):
                        p = a + u*(i*112 + m*12.7 + 9 + 1j*(j + k*2.94 + 10))
                        if rng.random() < .14 or shore(p) < 9 or not sh.contains_xy(area, p.real, p.imag):
                            continue
                        q = point(p)
                        if len(ways.query(q, 'dwithin', 10)) or len(buildings.query(q, 'dwithin', 8)) or area.boundary.distance(q) < 7:
                            continue
                        tiers = rng.choice([1, 2, 2, 3, 3, 3, 4, 4, 5])
                        if not len(keep_clear.query(q, 'dwithin', 7)):
                            add('stack', p, u, 1, tiers)
        print(start, len(items.get('stack', [])) - before, 'stacks')


def channel(a, b, radius, speed, phase):
    # Two parallel runs with round turns. Keep the whole swept corridor clear, including foam astern.
    a, b = local(*a), local(*b)
    u = (b-a) / abs(b-a)
    for d in range(0, int(abs(b-a))+12, 10):
        assert shore(a+d*u) < -radius-66, (a, b, d, shore(a+d*u))
    routes.append([round(a.real, 2), round(a.imag, 2), math.atan2(u.imag, u.real), abs(b-a), radius, speed, phase])


def fishing(buildings):
    # The two banks of the creek must leave the same passage open.
    creek = local(72.80355, 19.14434)
    across = unit(math.radians(-158))
    occupied = []
    for name, lon, lat, angle, span, groups in [
        ('Sassoon', 72.82710, 18.91140, 46, 89, 15), ('Versova', 72.80355, 19.14434, -158, 80, 9),
        ('Madh', 72.80235, 19.14492, 25, 73, 7), ('Madh beach', 72.7891, 19.146, 170, 45, 6),
        ('Worli', 72.81594, 19.02174, 174, 60, 8), ('Mahim', 72.83754, 19.04418, 159, 60, 8)]:
        start, out = local(lon, lat), unit(math.radians(angle))
        rand = random.Random(name)
        pick = rand.uniform
        narrow = name in ('Versova', 'Madh')
        if name != 'Madh':
            occupied.clear()
        if narrow:
            path = [creek + across*complex(49+9*math.sin(j/29), j) for j in range(-150, 151, 5)]
        else:
            path = [start + out*complex(j, 13*math.sin(j/23)) for j in range(-20, 161, 5)]
        lane = sh.LineString([(p.real, p.imag) for p in path]).buffer(9)

        def coast(j):
            a = start + 1j*j*out
            return next((a+d*out for d in range(-48, 69) if shore(a+d*out) < 0 <= shore(a+(d-1)*out)), None)

        # Leave a few canoes heeled over right at the wet edge.
        j = -span
        while j < span:
            bank = coast(j)
            j += pick(6, 15)
            if bank is None:
                continue
            if rand.random() < .39:
                q = bank + out*complex(-pick(5, 10), pick(-4, 4))
                if shore(q) > 3 and not len(buildings.query(point(q), 'dwithin', 4)):
                    add('net', q, 1j*out*unit(pick(-.4, .4)))
            u = -out*unit(pick(-.88, .88))
            roll = rand.choice([-1, 1])*pick(.17, .32) if rand.random() < .43 else 0
            p = bank + out*(4.6 if roll else pick(6, 11))
            if lane.distance(point(p)) <= 4 or any(shore(p+i*u) >= -1.6 for i in range(-3, 4)):
                continue
            if all(g.distance(point(p)) > 3.3 for g in occupied):
                add('canoe', p, u, pick(.82, 1), round(roll, 3))
                occupied.append(point(p).buffer(3.3))

        # Scatter whole rafts. Reserve room for each boat's swing and a wider gap between rafts.
        sizes = []
        for n in [rand.randint(3, 7) for _ in range(groups)] + [1]*3:
            single = n == 1
            for _ in range(90):
                j = pick(-span, span)
                distance = pick(0, 65) if narrow else pick(22, 150 if single else 118)
                p = start + out*complex(distance, j)
                if shore(p) > -10 or lane.contains(point(p)):
                    continue
                u = out * unit(pick(1.1, 2.1) if single else pick(-.95, .95))
                if rand.random() < .22:
                    u = -u
                raft, offset = [], 0
                for _ in range(n):
                    size, yaw = pick(.81, 1.05), pick(-.081, .081)
                    side = size*(2.3 + 7.5*abs(yaw))
                    offset += side
                    raft.append((complex(pick(-1.8, 1.8), offset), u*unit(yaw), size))
                    offset += side + pick(.1, .52)
                # A single at anchor swings further than a boat tied to its neighbours.
                half = 3.4 if single else offset/2
                corners = [p + u*complex(x, z) for x, z in [(-10, half), (10, half), (10, -half), (-10, -half)]]
                area = sh.Polygon([(q.real, q.imag) for q in corners])
                gap = pick(3, 9)
                if area.intersects(lane) or any(area.distance(g) < gap for g in occupied):
                    continue
                fleet = [(p + u*(q - .5j*offset), v, size) for q, v, size in raft]
                if any(shore(q+i*v) > -5.5 for q, v, _ in fleet for i in range(-8, 9, 2)):
                    continue
                for q, v, size in fleet:
                    add('fish', q, v, size, int(not single))
                occupied.append(area)
                sizes.append(n)
                break
        print(name, sum(sizes), sizes)


def boats(buildings):
    channel((72.842, 18.91988), (72.864, 18.9267), 76, 6, .16)
    channel((72.843, 18.905), (72.860, 18.865), 105, 7, .65)
    channel((72.857, 18.9451), (72.884, 18.906), 98, 7, .1)
    channel((72.880, 18.82), (72.870, 18.844), 85, 6, .8)
    used = []
    for x, z, t, length, radius, *_ in routes:
        p = complex(x, z)
        used.append((p + length*.5*unit(t), length*.5 + radius + 65))

    def berth(kind, p, u, size, length, beam):
        # Sample a capsule along the keel. Add the bow's sweep at full swing.
        h, r = .5*length*size, .5*beam*size
        if any(abs(p-q) < h+k+1 for q, k in used):
            return False
        n = math.ceil(h/1.8)
        if any(shore(p + u*(h*i/n)) > -(r + .055*h + 2.5) for i in range(-n, n+1)):
            return False
        add(kind, p, u, size)
        used.append((p, h))
        return True

    # Steps at the Gateway, two faces of Ferry Wharf and the Mandwa piers.
    for a, b, s in [
        ((72.83469, 18.92226), (72.83496, 18.92285), .85),
        ((72.83448, 18.92166), (72.83489, 18.92195), .82),
        ((72.84934, 18.95584), (72.84969, 18.95738), 1.32),
        ((72.84929, 18.95721), (72.84901, 18.95591), 1.16),
        ((72.88040, 18.80837), (72.88140, 18.80648), 1.26),
        ((72.88308, 18.80851), (72.88379, 18.80867), 1.05),
        ((72.88307, 18.80787), (72.88389, 18.80795), 1.05)]:
        a, b = local(*a), local(*b)
        u = (b-a)/abs(b-a)
        if shore((a+b)/2 + 14j*u) > shore((a+b)/2 - 14j*u):
            a, b, u = b, a, -u
        edge(a, b, 'jetty', 16)
        for d in np.arange(14*s, abs(b-a)-10*s, 29*s):
            for gap in (9, 13, 17, 22):
                if berth('launch', a + (d+gap*1j)*u, u, s, 24, 6):
                    break

    for _ in range(28):
        p = local(72.8361, 18.92155) + complex(rng.uniform(-80, 100), rng.uniform(-90, 85))
        berth('launch', p, unit(rng.uniform(-.9, -.3)), rng.uniform(.72, 1), 24, 6)

    fishing(buildings)

    for lon, lat, n in [(72.882, 18.931, 12), (72.902, 18.968, 6), (72.875, 18.88, 8), (72.913, 18.928, 5)]:
        for i in range(n):
            kind, length, beam = rng.choice([('bulk', 180, 30), ('tanker', 180, 30), ('supply', 70, 17)])
            for _ in range(80):
                p = local(lon, lat) + unit(rng.random()*math.tau)*rng.uniform(150, 1900)
                if shore(p) < -180 and berth(kind, p, unit(rng.uniform(-1.45, -1.05)), rng.uniform(.87, 1.17), length, beam):
                    break


def unit(t):
    return complex(math.cos(t), math.sin(t))


if __name__ == '__main__':
    buildings, ways = obstacles()
    ports(buildings, ways)
    boats(buildings)
    print({k: len(v) for k, v in items.items()})
    OUT.mkdir(exist_ok=True)
    (OUT / 'harbour.json').write_text(json.dumps(dict(items=items, routes=routes), separators=(',', ':')))
