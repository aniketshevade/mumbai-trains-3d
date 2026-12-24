"""The main roads (motorway to tertiary, with their bridges) as one small file for long routes in the street game
(city3d/street.world.route.js). Run after build_3d_roads.py: raw/city/venv/bin/python scripts/build_3d_routes.py

data/3d/roads/main.json.gz, despite the name a gzip binary like the road tiles: per piece u8 one-way, varint points, then
zigzag varint steps in units of 1/8192 of a z14 tile, the first from the last point of the piece before. Units count from
tile (X0, Y0). End points are exactly the tiles' own, so both make one graph."""
import gzip, json, os

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'data', '3d', 'roads')
X0, Y0 = 11400, 7200                                         # also in street.world.route.js


def pieces(buf):
    i = 1
    def vint():
        nonlocal i
        v, m = 0, 1
        while True:
            c = buf[i]; i += 1; v += (c & 127) * m; m *= 128
            if c < 128: return v
    def sint():
        v = vint(); return -(v + 1) // 2 if v % 2 else v // 2
    n = vint(); vint()
    for _ in range(n):
        cls, flags = buf[i], buf[i + 1]; i += 8
        vint(); x = z = 0; pts = []
        for _ in range(vint()):
            x += sint(); z += sint(); pts.append((x, z))
        yield cls, flags, pts


def thin(p, tol):                                            # Douglas-Peucker: ends stay
    if len(p) < 3: return p
    (ax, az), (bx, bz) = p[0], p[-1]
    L = ((bx - ax) ** 2 + (bz - az) ** 2) ** .5
    d = [abs((x - ax) * (bz - az) - (z - az) * (bx - ax)) / L if L else ((x - ax) ** 2 + (z - az) ** 2) ** .5 for x, z in p[1:-1]]
    k = max(range(len(d)), key=d.__getitem__) + 1
    return [p[0], p[-1]] if d[k - 1] <= tol else thin(p[:k + 1], tol)[:-1] + thin(p[k:], tol)


def main():
    out, last, count = bytearray(), (0, 0), 0
    def vint(v):
        while v > 127: out.append(v & 127 | 128); v >>= 7
        out.append(v)
    sint = lambda v: vint(-2 * v - 1 if v < 0 else 2 * v)
    for key in sorted(json.load(open(os.path.join(ROOT, 'index.json')))['tiles']):
        tx, ty = map(int, key.split('_'))
        for cls, flags, pts in pieces(gzip.open(os.path.join(ROOT, key + '.bin')).read()):
            if cls > 4 or flags & 8 or len(pts) < 2: continue
            q = thin([((tx - X0) * 8192 + x, (ty - Y0) * 8192 + z) for x, z in pts], 12)   # 12 units = 3.4 m
            out.append(flags & 1); vint(len(q))
            for x, z in q:
                sint(x - last[0]); sint(z - last[1]); last = (x, z)
            count += 1
    z = gzip.compress(bytes(out), 9, mtime=0)
    open(os.path.join(ROOT, 'main.json.gz'), 'wb').write(z)
    print(count, 'pieces', round(len(z) / 1e6, 2), 'MB')


main()
