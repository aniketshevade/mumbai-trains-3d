"""Where the 3D city's trees stand: data/3d/trees/{x}_{y}.bin, one per zoom 14 tile (gzip), for layers/trees.js.

Sources: ESA WorldCover 10 m (tree, shrub, mangrove), Sentinel-2 green between buildings, the trees of data/city tiles,
Overture trees and tree rows (land.parquet), parks (land_use.parquet), the city's roads (data/3d/roads), rail
centre lines, footprints of data/city.

Layout, little endian: u32 n; mask u8[256*256] (row by row from the north-west; 1 closed canopy, 2 mangrove, 3 scrub:
the layer puts one tree in each such cell); then n single trees: x u16[n], y u16[n] (1/65536 of the tile), kind u8[n]
(0 broad, 1 coconut, 2 mangrove, 3 street side, 4 park edge or mapped, 5 royal palm row)."""
import functools, gzip, json, math, multiprocessing, os, sys, time
import numpy as np, pyarrow.parquet as pq, shapely
import airfield
from PIL import Image, ImageDraw, ImageFilter
from rasterio.warp import transform as warp

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
RAW, OUT = os.path.join(ROOT, 'raw/city'), os.path.join(ROOT, 'data/3d/trees')
Z, M, R = 14, 256, 1024                                       # mask cells and drawing pixels across a tile
X0, Y1 = 252020, 2179990                                      # north-west corner of s2.npy, UTM 43N, 10 m
WC0 = (72.65, 19.70)
N = 2 ** Z
# street trees by road class of data/3d/roads (1 trunk .. 5 residential): share of places with one
STREET = {1: .3, 2: .5, 3: .6, 4: .55, 5: .2}
t0 = time.time()
say = lambda *a: print(f'{time.time() - t0:5.0f}s', *a, flush=True)


def merc(lon, lat):
    s = np.radians(lat)
    return (np.asarray(lon) + 180) / 360 * N, (1 - np.arcsinh(np.tan(s)) / math.pi) / 2 * N


def lonlat(x, y):
    return x / N * 360 - 180, np.degrees(np.arctan(np.sinh(math.pi * (1 - 2 * y / N))))


def read(name, keep):
    t = pq.read_table(f'{RAW}/{name}.parquet', columns=['class', 'geometry'])
    cls = t['class'].to_pylist(); I = [i for i, c in enumerate(cls) if c in keep]
    g = shapely.from_wkb(t['geometry'].to_numpy(zero_copy_only=False)[I])
    return [cls[i] for i in I], g


def decode(s, f=1e6):                                          # google polyline, as scripts/build_city.py
    pts, i, la, lo = [], 0, 0, 0
    while i < len(s):
        for k in (0, 1):
            r = sh = 0
            while True:
                b = ord(s[i]) - 63; i += 1; r |= (b & 31) << sh; sh += 5
                if b < 32: break
            d = ~(r >> 1) if r & 1 else r >> 1
            if k == 0: la += d
            else: lo += d
        pts.append((lo / f, la / f))
    return np.array(pts)


def city_tile(path):
    """footprints (tile units 0..1) and trees of one data/city tile"""
    b = gzip.decompress(open(path, 'rb').read()); n, t = np.frombuffer(b, '<u4', 2)
    o = 8; nv = np.frombuffer(b, np.uint8, n, o); o += 2 * n
    tk = np.frombuffer(b, np.uint8, t, o); o += 2 * t; o += o % 2
    o += 6 * n + 2 * t
    tx = np.frombuffer(b, '<u2', t, o) / 8192; ty = np.frombuffer(b, '<u2', t, o + 2 * t) / 8192; o += 4 * t
    a = np.frombuffer(b, np.uint8, offset=o).astype(np.int64)
    end = a < 128; idx = np.r_[0, np.cumsum(end)[:-1]].astype(np.int64)
    first = np.r_[0, np.flatnonzero(end)[:-1] + 1]; shift = 7 * (np.arange(len(a)) - first[idx])
    v = np.bincount(idx, (a & 127) << shift, int(end.sum())).astype(np.int64)
    d = np.where(v & 1, -(v + 1) // 2, v // 2)
    xy = np.cumsum(d.reshape(-1, 2), 0) / 8192
    return np.split(xy, np.cumsum(nv)[:-1]) if n else [], tk, tx, ty


@functools.lru_cache(maxsize=64)
def road_tile(x, y):
    """the pieces of data/3d/roads (format: city3d/CONTRACT.md), points in tile units of this tile"""
    f = os.path.join(ROOT, f'data/3d/roads/{x}_{y}.bin')
    if not os.path.exists(f): return []
    b = gzip.decompress(open(f, 'rb').read()); i = 1
    def vint():
        nonlocal i
        v, m = 0, 1
        while True:
            c = b[i]; i += 1; v += (c & 127) * m; m *= 128
            if c < 128: return v
    n = vint(); vint(); out = []
    for _ in range(n):
        cls, flags, hw, pave = b[i], b[i + 1], b[i + 2] / 10, b[i + 3] / 10; i += 8
        vint(); k = vint(); pts = np.empty((k, 2)); px = pz = 0
        for q in range(k):
            for a in (0, 1):
                v = vint(); v = -(v + 1) // 2 if v & 1 else v // 2
                if a: pz += v
                else: px += v
            pts[q] = px / 8192, pz / 8192
        out.append((cls, flags, hw, pave, pts))
    return out


G = None


def build(key):
    x, y = key
    rng = np.random.default_rng(x * 100003 + y)
    W, Nn = lonlat(x, y); E, S = lonlat(x + 1, y + 1); box = shapely.box(W, S, E, Nn)
    px = lambda v: [tuple(q) for q in (np.c_[merc(v[:, 0], v[:, 1])] - [x, y]) * R]
    mpp = 2311.6 / R
    f = os.path.join(ROOT, f'data/city/{x}_{y}.bin')
    roofs, tk, tx, ty = city_tile(f) if os.path.exists(f) else ([], np.empty(0), np.empty(0), np.empty(0))

    # where nothing may grow: roofs, roads, tracks, water, pitches
    block = Image.new('L', (R, R)); d = ImageDraw.Draw(block)
    for p in roofs: d.polygon([tuple(q) for q in p * R], fill=1, outline=1, width=2)
    for k in ('water', 'open'):
        g, tree = G[k]
        for i in tree.query(box):
            for part in shapely.get_parts(g[i]):
                if part.geom_type == 'Polygon':
                    d.polygon(px(shapely.get_coordinates(part.exterior)), fill=1)
                    for hole in part.interiors: d.polygon(px(shapely.get_coordinates(hole)), fill=0)
    mine = road_tile(x, y)
    for i in (-1, 0, 1):
        for j in (-1, 0, 1):
            for cls, flags, hw, pave, p in (road_tile(x + i, y + j) if i or j else mine):
                if flags & 8 or cls > 11: continue
                q = (p + [i, j]) * R
                if q[:, 0].max() < -40 or q[:, 1].max() < -40 or q[:, 0].min() > R + 40 or q[:, 1].min() > R + 40: continue
                d.line([tuple(v) for v in q], fill=1, width=max(2, round((2 * hw + 2) / mpp)))
    rails, ltree = G['rails']
    for i in ltree.query(box): d.line(px(shapely.get_coordinates(rails[i])), fill=1, width=round(10 / mpp))
    full = np.asarray(block) > 0

    # the mask: land cover at the centre of each cell
    c = (np.arange(M) + .5) / M
    lon, _ = lonlat(x + c, y); _, lat = lonlat(x, y + c)
    lo, la = np.meshgrid(lon, lat)
    wc = G['wc'][np.clip(((WC0[1] - la) * 12000).astype(int), 0, G['wc'].shape[0] - 1), np.clip(((lo - WC0[0]) * 12000).astype(int), 0, G['wc'].shape[1] - 1)]
    vx, vy = map(np.array, warp('EPSG:4326', 'EPSG:32643', lo.ravel(), la.ravel()))
    S2 = G['s2']
    rgb = S2[np.clip(((Y1 - vy) / 10).astype(int), 0, S2.shape[0] - 1), np.clip(((vx - X0) / 10).astype(int), 0, S2.shape[1] - 1)].astype(int).reshape(M, M, 3)
    green = (rgb[..., 1] >= rgb[..., 0] - 3) & (rgb[..., 1] > rgb[..., 2]) & (rgb.sum(2) < 330)
    r = rng.random((M, M))
    mask = np.zeros((M, M), np.uint8)
    mask[(wc == 10) & (r < .93)] = 1
    mask[(wc == 95) & (r < .97)] = 2
    mask[(wc == 20) & (r < .35)] = 3
    mask[(wc == 50) & green & (r < .5)] = 1                    # gardens and compounds the 10 m classes call built up
    mask[((wc == 30) | (wc == 40)) & green & (r < .07)] = 1
    k = R // M
    wide = block.copy(); d = ImageDraw.Draw(wide)             # crowns of a closed canopy stand 3 m clear of walls
    for p in roofs: d.line([tuple(q) for q in np.r_[p, p[:1]] * R], fill=1, width=round(6 / mpp))
    mask[np.asarray(wide)[k // 2::k, k // 2::k] > 0] = 0

    pts = []                                                   # (x, y, kind) in tile units
    free = lambda u, v: not full[min(R - 1, int(v * R)), min(R - 1, int(u * R))]
    inside = lambda u, v: 0 <= u < 1 and 0 <= v < 1
    for u, v, k_ in zip(tx, ty, tk):
        if inside(u, v) and not mask[int(v * M), int(u * M)] and free(u, v): pts.append((u, v, int(k_)))
    g, tree = G['mapped']                                      # mapped single trees are where they are, whatever is near
    for i in tree.query(box):
        u, v = merc(g[i].x, g[i].y); u -= x; v -= y
        if inside(u, v): pts.append((u, v, 4))

    def along(line, step, off, kind, share, test=True):
        v = np.c_[merc(line[:, 0], line[:, 1])] * 2311.6      # metres
        seg = np.hypot(*np.diff(v, axis=0).T); s = np.r_[0, np.cumsum(seg)]
        if s[-1] < step: return
        for q in np.arange(step / 2, s[-1], step):
            i = min(len(seg) - 1, np.searchsorted(s, q, 'right') - 1)
            if seg[i] <= 0: continue
            t = (v[i + 1] - v[i]) / seg[i]; p = v[i] + t * (q - s[i])
            for o in off:
                if rng.random() > share: continue
                w = (p + np.array([-t[1], t[0]]) * o + t * rng.uniform(-2, 2)) / 2311.6 - [x, y]
                if inside(*w) and (not test or free(*w)): pts.append((w[0], w[1], kind))

    g, tree = G['rows']
    for i in tree.query(box): along(shapely.get_coordinates(g[i]), 9, (0,), 4, 1)
    for cls, flags, hw, pave, p in mine:                      # avenue trees just behind the kerb
        share = STREET.get(cls)
        if not share or flags & 14 or len(p) < 2: continue
        o = hw + (max(1.2, pave * .8) if pave else 1.8)
        # a divided road has its trees on the outer side only (positive offsets are right of point order here)
        sides = (o, -o) if not flags & 32 else (-o,) if flags & 64 else (o,)
        h = (int(abs(p[0, 0] * 1e4)) * 7919) % 100
        lo, la_ = lonlat(p[:, 0] + x, p[:, 1] + y)
        along(np.c_[lo, la_], 13, sides, 5 if h < 4 else 3, share)
    g, tree = G['parks']                                       # a park or maidan is ringed with trees
    for i in tree.query(box):
        for part in shapely.get_parts(g[i]):
            if part.geom_type == 'Polygon': along(shapely.get_coordinates(part.exterior), 11, (0,), 4, .75)

    if shapely.intersects(G['airfield'], box):                 # nothing grows where aircraft move, mapped or not
        lo_, la2 = lonlat(x + c, y)[0], lonlat(x, y + c)[1]
        lo2, la2 = np.meshgrid(lo_, la2)
        mask[shapely.contains_xy(G['airfield'], lo2, la2)] = 0
        if pts:
            q = np.array(pts, float); keep = ~shapely.contains_xy(G['airfield'], *lonlat(x + q[:, 0], y + q[:, 1]))
            pts = [p for p, ok in zip(pts, keep) if ok]
    if not pts and not mask.any(): return None
    p = np.array(pts, float).reshape(-1, 3)
    raw = np.uint32(len(p)).tobytes() + mask.tobytes()
    u2 = lambda v: np.clip(np.floor(v * 65536), 0, 65535).astype('<u2').tobytes()
    raw += u2(p[:, 0]) + u2(p[:, 1]) + p[:, 2].astype(np.uint8).tobytes()
    z = gzip.compress(raw, 9, mtime=0)
    open(f'{OUT}/{x}_{y}.bin', 'wb').write(z)
    return f'{x}_{y}', len(p), int((mask > 0).sum()), len(z)


def main():
    global G
    os.makedirs(OUT, exist_ok=True)
    G = {'wc': np.load(f'{RAW}/wc.npy', mmap_mode='r'), 's2': np.load(f'{RAW}/s2.npy', mmap_mode='r')}
    rails = np.array([shapely.LineString(decode(e)) for _, e in json.load(open(os.path.join(ROOT, 'data/rails.json')))])
    G['rails'] = (rails, shapely.STRtree(rails))

    def pick(name, keep, types):
        _, g = read(name, keep); g = g[np.isin(shapely.get_type_id(g), types)]
        return g, shapely.STRtree(g)
    G['mapped'] = pick('land', {'tree'}, [0])
    G['rows'] = pick('land', {'tree_row'}, [1])
    water = pq.read_table(f'{RAW}/water.parquet', columns=['geometry'])
    wg = shapely.from_wkb(water['geometry'].to_numpy(zero_copy_only=False)); wg = wg[np.isin(shapely.get_type_id(wg), [3, 6])]
    G['water'] = (wg, shapely.STRtree(wg))
    G['open'] = pick('land_use', {'pitch', 'playground', 'parking', 'runway', 'taxiway', 'apron', 'aerodrome', 'stadium', 'track'}, [3, 6])
    G['parks'] = pick('land_use', {'park', 'garden', 'recreation_ground', 'playground', 'pitch', 'village_green'}, [3, 6])
    G['airfield'] = airfield.zone(); shapely.prepare(G['airfield'])
    say('loaded')

    idx = json.load(open(os.path.join(ROOT, 'data/city/index.json')))['tiles']
    keys = {tuple(map(int, k.split('_'))) for k in idx}
    keys |= {(x + i, y + j) for x, y in list(keys) for i in (-1, 0, 1) for j in (-1, 0, 1)}   # hills with no buildings
    if len(sys.argv) > 1:                                      # only the tiles that touch the airfields; index.json stays
        keys = {k for k in keys if shapely.intersects(G['airfield'], shapely.box(*lonlat(k[0], k[1] + 1), *lonlat(k[0] + 1, k[1])))}
        with multiprocessing.get_context('fork').Pool(3) as pool: say('rebuilt', sum(r is not None for r in pool.imap_unordered(build, sorted(keys))), 'of', len(keys), 'tiles')
        return
    tiles, total, nt, nm = [], 0, 0, 0
    with multiprocessing.get_context('fork').Pool(8) as pool:
        for q, r in enumerate(pool.imap_unordered(build, sorted(keys), 4)):
            if r: tiles.append(r[0]); nt += r[1]; nm += r[2]; total += r[3]
            if q % 300 == 0: say(q, 'of', len(keys), round(total / 1e6, 1), 'MB')
    json.dump({'z': Z, 'mask': M, 'trees': nt, 'canopy': nm, 'tiles': sorted(tiles)}, open(f'{OUT}/index.json', 'w'), separators=(',', ':'))
    say('done', len(tiles), 'tiles', nt, 'single trees', nm, 'canopy cells', round(total / 1e6, 1), 'MB')


if __name__ == '__main__':
    main()
