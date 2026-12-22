"""The 3D city: every building of the Mumbai region as small binary tiles for city.js.

Sources (raw/city, fetched by scripts/fetch_city.py):
  building.parquet  footprints, Overture Maps 2026-12-16 (OpenStreetMap, Google Open Buildings, Microsoft; ODbL / CC BY 4.0)
  h/*.npy           building height at 4 m, Google Open Buildings 2.5D Temporal 2023 (CC BY 4.0), decimetre quarters
  s2.npy            Sentinel-2 true colour at 10 m, median of three cloud-free scenes, Nov-Dec 2026 (Copernicus)
  wc.npy            land cover at 10 m, ESA WorldCover 2021 (CC BY 4.0)
  roads.parquet     road centre lines, Overture Maps

Writes data/city/{x}_{y}.bin (web mercator zoom 14, gzip), data/city/skyline.bin and data/city/index.json.
A height is the mapped one if there is one, else floors x 3.1 m, else the satellite estimate, else a default by size.

Tile layout, little endian: u32 n, u32 t; per building nv u8[n], kind u8[n], height u16[n] (dm), ground u16[n] (dm),
roof u16[n] (RGB565); per tree kind u8[t], size u8[t] (dm), ground u16[t], x u16[t], y u16[t]; then the corners as
zigzag varints in 1/8192 of a tile, each from the one before.
Kinds: 0 flats, 1 glass offices, 2 sheds, 3 small houses packed together, 4 temples, mosques, churches, 5 tall towers.
Trees: 0 broad, 1 palm, 2 mangrove."""
import gzip, json, math, multiprocessing, os, time, urllib.request
from concurrent.futures import ThreadPoolExecutor
import numpy as np, pyarrow.parquet as pq, shapely
from PIL import Image, ImageDraw
from rasterio.warp import transform as warp

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
RAW, OUT = os.path.join(ROOT, 'raw/city'), os.path.join(ROOT, 'data/city')
Z, T = 14, 8192
KX, KY = 111320 * math.cos(math.radians(19.1)), 110540
X0, Y0, X1, Y1 = 252020, 2057230, 342790, 2179990            # UTM 43N extent of the rasters
WC0 = (72.65, 19.70)                                         # north-west corner of wc.npy, 1/12000 degree cells
rng = np.random.default_rng(7)
t0 = time.time()
say = lambda *a: print(f'{time.time() - t0:5.0f}s', *a, flush=True)
data = lambda f: json.load(open(os.path.join(ROOT, 'data', f)))


def decode(s, f=1e6):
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


def merc(lon, lat):                                          # tile coordinates at zoom Z
    n = 2 ** Z; s = np.radians(lat)
    return (lon + 180) / 360 * n, (1 - np.arcsinh(np.tan(s)) / math.pi) / 2 * n


# ---------- ground height, exactly as app.js flatTile makes it: 3x3 median, knee, sea and airfields levelled ----------
def terrain():
    z = 12; n = 2 ** z
    tx = lambda lon: int((lon + 180) / 360 * n)
    ty = lambda lat: int((1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n)
    xs, ys = range(tx(72.65), tx(73.55) + 1), range(ty(19.75), ty(18.58) + 1)
    os.makedirs(f'{RAW}/dem', exist_ok=True)
    def get(xy):
        f = f'{RAW}/dem/{xy[0]}_{xy[1]}.png'
        if not os.path.exists(f):
            for k in range(5):
                try: b = urllib.request.urlopen(f'https://elevation-tiles-prod.s3.amazonaws.com/terrarium/{z}/{xy[0]}/{xy[1]}.png', timeout=40).read(); break
                except OSError:
                    if k == 4: raise
                    time.sleep(2 + k)
            open(f, 'wb').write(b)
        a = np.asarray(Image.open(f).convert('RGB')).astype(np.float32)
        h = a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768
        p = np.pad(h, 1, mode='edge')
        return xy, np.median(np.stack([p[1 + j:257 + j, 1 + i:257 + i] for j in (-1, 0, 1) for i in (-1, 0, 1)]), 0)
    H = np.zeros((len(ys) * 256, len(xs) * 256), np.float32)
    with ThreadPoolExecutor(12) as ex:
        for (x, y), h in ex.map(get, [(x, y) for x in xs for y in ys]):
            H[(y - ys[0]) * 256:(y - ys[0] + 1) * 256, (x - xs[0]) * 256:(x - xs[0] + 1) * 256] = h
    H = np.where(H <= 12, 0, np.where(H < 32, (H - 12) ** 2 / 40, H - 22))
    px = lambda lon, lat: (((lon + 180) / 360 * n - xs[0]) * 256, ((1 - np.arcsinh(np.tan(np.radians(lat))) / math.pi) / 2 * n - ys[0]) * 256)
    im = Image.new('L', (H.shape[1], H.shape[0])); d = ImageDraw.Draw(im)
    for rings in data('sea.json'):
        for k, r in enumerate(rings):
            p = decode(r, 1e5); d.polygon(list(zip(*px(p[:, 0], p[:, 1]))), fill=0 if k else 1)
    sea = np.asarray(im).astype(bool); H[sea] = 0
    for f in data('airports.json')['features']:
        if f['properties']['k'] != 'aerodrome': continue
        im = Image.new('L', (H.shape[1], H.shape[0])); d = ImageDraw.Draw(im)
        p = np.array(f['geometry']['coordinates'][0]); d.polygon(list(zip(*px(p[:, 0], p[:, 1]))), fill=1)
        e = f['properties'].get('e', 0); H[np.asarray(im).astype(bool)] = 0 if e <= 12 else (e - 12) ** 2 / 40 if e < 32 else e - 22
    def at(lon, lat):
        x, y = px(lon, lat); x = np.clip(x - .5, 0, H.shape[1] - 2); y = np.clip(y - .5, 0, H.shape[0] - 2)
        i, j = x.astype(int), y.astype(int); fx, fy = x - i, y - j
        return (H[j, i] * (1 - fx) + H[j, i + 1] * fx) * (1 - fy) + (H[j + 1, i] * (1 - fx) + H[j + 1, i + 1] * fx) * fy
    return at, lambda lon, lat: sea[np.clip(px(lon, lat)[1].astype(int), 0, H.shape[0] - 1), np.clip(px(lon, lat)[0].astype(int), 0, H.shape[1] - 1)]


def heights():                                               # one raster of the region, 4 m cells, quarter metres
    f = f'{RAW}/hh.npy'
    if not os.path.exists(f):
        H = np.lib.format.open_memmap(f, 'w+', np.uint16, ((Y1 - Y0) // 4 + 1, (X1 - X0) // 4 + 1))
        for n in os.listdir(f'{RAW}/h'):
            x, y = map(int, n[:-4].split('_')); a = np.load(f'{RAW}/h/{n}')
            c, r = round((x - X0) / 4), round((Y1 - y) / 4)
            r0, r1, c0, c1 = max(r, 0), min(r + 3125, H.shape[0]), max(c, 0), min(c + 3125, H.shape[1])
            if r1 > r0 and c1 > c0: H[r0:r1, c0:c1] = np.maximum(H[r0:r1, c0:c1], a[r0 - r:r1 - r, c0 - c:c1 - c])
        H.flush()
    return np.load(f, mmap_mode='r')


JOB = None
def run(job): return JOB(job)                              # a worker process shares the parent's arrays


def main():
    os.makedirs(OUT, exist_ok=True)
    ground, at_sea = terrain(); say('terrain')
    tb = pq.read_table(f'{RAW}/building.parquet', columns=['id', 'name', 'subtype', 'class', 'height', 'num_floors', 'is_underground', 'geometry'])
    g = shapely.from_wkb(tb['geometry'].to_numpy(zero_copy_only=False)); say(len(g), 'footprints')
    multi = shapely.get_type_id(g) == 6
    for i in np.flatnonzero(multi): g[i] = max(g[i].geoms, key=lambda p: p.area)
    g = shapely.polygons(shapely.get_exterior_ring(g))
    g = shapely.transform(g, lambda c: c * [KX, KY])
    s = shapely.simplify(g, 0.6, preserve_topology=False)
    bad = ~shapely.is_valid(s) | shapely.is_empty(s) | (shapely.get_type_id(s) != 3); s[bad] = shapely.convex_hull(g[bad])
    area = shapely.area(s); nv = shapely.get_num_coordinates(s) - 1
    big = nv > 120; s[big] = shapely.simplify(s[big], 2.5); nv = shapely.get_num_coordinates(s) - 1
    ok = (area >= 11) & (nv >= 3) & (nv <= 250) & (shapely.get_type_id(s) == 3) & ~np.array(tb['is_underground'].fill_null(False))
    say('simplified; kept by size', int(ok.sum()))

    tree = shapely.STRtree(s)
    def inside(points):                                      # how many of the points each building holds
        q = tree.query(shapely.points(points * [KX, KY]), predicate='within'); return np.bincount(q[1], minlength=len(s))
    def along(lines, step):
        out = []
        for p in lines:
            m = p * [KX, KY]; d = np.r_[0, np.cumsum(np.hypot(*np.diff(m, axis=0).T))]
            q = np.arange(0, d[-1], step); out.append(np.c_[np.interp(q, d, p[:, 0]), np.interp(q, d, p[:, 1])])
        return np.concatenate(out)
    shed = inside(along([decode(e) for _, e in data('rails.json')], 4)) >= 3
    # footprints drawn from satellite pictures lean over the line: cut them back to 4.5 m from the middle of any track
    near = np.array([shapely.LineString(decode(e) * [KX, KY]).buffer(4.5, quad_segs=2) for _, e in data('rails.json')])
    q = tree.query(near, predicate='intersects'); order = np.argsort(q[1], kind='stable'); cut = 0
    for i, js in zip(*(lambda b, at: (b, np.split(q[0][order], at[1:])))(*np.unique(q[1][order], return_index=True))):
        if shed[i] or not ok[i]: continue
        r = shapely.difference(s[i], shapely.union_all(near[js])); parts = [x for x in getattr(r, 'geoms', [r]) if x.geom_type == 'Polygon']
        r = max(parts, key=lambda x: x.area, default=None); r = r and shapely.Polygon(shapely.simplify(r, .4).exterior)
        if r is None or r.area < 11 or len(r.exterior.coords) > 250: ok[i] = False
        else: s[i] = r; area[i] = r.area; cut += 1
    say('cut back from the tracks', cut)
    plats = shapely.union_all(shapely.make_valid([shapely.Polygon(decode(e) * [KX, KY]) for e, _ in data('platforms.json')]))
    q = tree.query(plats.geoms, predicate='intersects')
    roof = np.zeros(len(s)); np.add.at(roof, q[1], shapely.area(shapely.intersection(np.array(plats.geoms)[q[0]], s[q[1]])))
    port = np.zeros(len(s), bool)
    for f in data('airports.json')['features']:
        if f['geometry']['type'] == 'Polygon' and f['properties']['k'] in ('terminal', 'building', 'hangar', 'tower'):
            p = shapely.make_valid(shapely.Polygon(np.array(f['geometry']['coordinates'][0]) * [KX, KY]))
            h = tree.query(p, predicate='intersects'); port[h[shapely.contains_xy(p, shapely.get_x(shapely.centroid(s[h])), shapely.get_y(shapely.centroid(s[h])))]] = True
    # the footprints of hand-made landmarks (data/landmarks.json) make way for the models
    lmk = np.zeros(len(s), bool)
    if os.path.exists(f'{ROOT}/data/landmarks.json'):
        for L in data('landmarks.json'):
            for lon, lat, r in L.get('clear', []):
                h = tree.query(shapely.buffer(shapely.points(lon * KX, lat * KY), r), predicate='intersects')
                c = shapely.centroid(s[h]); lmk[h[np.hypot(shapely.get_x(c) - lon * KX, shapely.get_y(c) - lat * KY) < r]] = True
    ok &= ~shed & (roof < 0.35 * area) & ~port & ~lmk
    net = data('network.json'); lift = {'M1': 13, 'M2A': 13, 'M2B': 13, 'M7': 13, 'NM1': 11, 'MONO': 10}
    metro = inside(along([decode(sh['e']) for sh, l in zip(net['shapes'], net['shape_line']) if l in lift], 6)) >= 2
    say('left out: over rails', int(shed.sum()), 'platform roofs', int((roof >= .35 * area).sum()), 'airport', int(port.sum()), 'landmarks', int(lmk.sum()), '; under metro decks', int((metro & ok).sum()))

    keep = np.flatnonzero(ok); s, area, metro = s[keep], area[keep], metro[keep]
    col = lambda n: tb[n].to_numpy(zero_copy_only=False)[keep]
    xy, idx = shapely.get_coordinates(s, return_index=True); start = np.r_[0, np.flatnonzero(np.diff(idx)) + 1]; cnt = np.diff(np.r_[start, len(xy)])
    c = shapely.centroid(s); cx, cy = shapely.get_x(c), shapely.get_y(c); lon, lat = cx / KX, cy / KY
    # height from the raster: the highest of the centre and the points half way to each corner
    H = heights()
    ux, uy = map(np.array, warp('EPSG:4326', 'EPSG:32643', lon, lat))
    mid = (xy + np.c_[cx, cy][idx]) / 2; mx, my = map(np.array, warp('EPSG:4326', 'EPSG:32643', mid[:, 0] / KX, mid[:, 1] / KY))
    rd = lambda x, y: H[np.clip(((Y1 - y) / 4).astype(int), 0, H.shape[0] - 1), np.clip(((x - X0) / 4).astype(int), 0, H.shape[1] - 1)] / 4
    sat = np.maximum(rd(ux, uy), np.maximum.reduceat(rd(mx, my), start)); say('heights sampled')
    mapped = np.nan_to_num(col('height').astype(float)); floors = np.nan_to_num(col('num_floors').astype(float))
    typo = (mapped > 330) | ((mapped > 90) & (floors > 0) & (mapped > floors * 9)); mapped[typo] = 0
    seed = rng.random(len(s))
    h = np.where(mapped > 0, mapped, np.where(floors > 0, floors * 3.1 + 1, np.where(sat > 2.2, sat, np.where(area < 60, 3.2 + seed * 2, 4 + seed * 4))))
    h = np.clip(h * np.where((mapped > 0) | (floors > 0), 1, 0.94 + 0.12 * seed), 2.6, 330); h[metro] = np.minimum(h[metro], 9)
    src = {'mapped height': (mapped > 0).mean(), 'floors': ((mapped == 0) & (floors > 0)).mean(), 'satellite': ((mapped == 0) & (floors == 0) & (sat > 2.2)).mean()}
    say({k: f'{v:.1%}' for k, v in src.items()}, 'over 100 m:', int((h > 100).sum()))

    cls, sub = col('class').astype(str), col('subtype').astype(str)
    cell = np.floor(cx / 50).astype(np.int64) * 100000 + np.floor(cy / 50).astype(np.int64)
    _, inv, n = np.unique(cell, return_inverse=True, return_counts=True); dense = n[inv]
    kind = np.zeros(len(s), np.uint8)
    kind[(h > 48)] = 5
    kind[(h > 22) & (area > 900) & (seed < .3)] = 1
    kind[(sub == 'commercial') & (h > 15)] = 1
    kind[(area > 420) & (h < 13) | (sub == 'industrial')] = 2
    kind[(area < 75) & (h < 8.5) & (dense >= 14)] = 3
    kind[(sub == 'religious')] = 4
    S2 = np.load(f'{RAW}/s2.npy', mmap_mode='r')
    rgb = S2[np.clip(((Y1 - uy) / 10).astype(int), 0, S2.shape[0] - 1), np.clip(((ux - X0) / 10).astype(int), 0, S2.shape[1] - 1)].astype(np.float32)
    m = rgb.mean(1, keepdims=True); rgb = np.clip(m + (rgb - m) * 1.5, 0, 255) * 1.12; rgb = np.clip(rgb, 25, 250).astype(np.uint16)
    c565 = (rgb[:, 0] >> 3 << 11 | rgb[:, 1] >> 2 << 5 | rgb[:, 2] >> 3).astype(np.uint16)
    e = ground(lon, lat); say('kinds', np.bincount(kind).tolist())

    # ---------- skyline: the taller buildings as turned boxes, one file ----------
    tall = np.flatnonzero(h >= 24); ob = shapely.oriented_envelope(s[tall]); oc = shapely.get_coordinates(ob).reshape(-1, 5, 2)
    a, b = oc[:, 1] - oc[:, 0], oc[:, 2] - oc[:, 1]; w, d = np.hypot(*a.T), np.hypot(*b.T); ctr = oc[:, :4].mean(1)
    fill = np.sqrt(np.clip(area[tall] / np.maximum(w * d, 1), .3, 1))
    sx, sy = merc(ctr[:, 0] / KX, ctr[:, 1] / KY); tx, ty = np.floor(sx).astype(int), np.floor(sy).astype(int)
    order = np.lexsort((ty, tx)); say('skyline', len(tall))
    sky = np.zeros(len(tall), np.dtype([('tx', '<u2'), ('ty', '<u2'), ('x', '<u2'), ('y', '<u2'), ('w', '<u2'), ('d', '<u2'), ('h', '<u2'), ('e', '<u2'), ('a', '<i2'), ('c', '<u2'), ('k', 'u1'), ('p', 'u1')]))
    for k, v in dict(tx=tx, ty=ty, x=(sx - tx) * T, y=(sy - ty) * T, w=np.minimum(w * fill * 10, 65535), d=np.minimum(d * fill * 10, 65535), h=h[tall] * 10, e=e[tall] * 10,
                     a=np.arctan2(a[:, 1], a[:, 0]) * 10000, c=c565[tall], k=kind[tall]).items(): sky[k] = v
    open(f'{OUT}/skyline.bin', 'wb').write(gzip.compress(sky[order].tobytes(), 9, mtime=0))

    # ---------- trees: land cover's tree and mangrove cells, and green cells between buildings, off roads and roofs ----------
    WC = np.load(f'{RAW}/wc.npy', mmap_mode='r')
    px, py = merc(xy[:, 0] / KX, xy[:, 1] / KY)
    bx, by = np.floor(merc(lon, lat)[0]).astype(int), np.floor(merc(lon, lat)[1]).astype(int)
    tid = bx.astype(np.int64) << 20 | by; o = np.argsort(tid, kind='stable'); tids, ts, tn = np.unique(tid[o], return_index=True, return_counts=True)
    width = {'motorway': 24, 'trunk': 22, 'primary': 18, 'secondary': 14, 'tertiary': 10}
    rt = pq.read_table(f'{RAW}/roads.parquet'); rg = shapely.from_wkb(rt['geometry'].to_numpy(zero_copy_only=False)); rw = np.array([width.get(c, 6) for c in rt['class'].to_pylist()])
    rtree = shapely.STRtree(rg); rails = [decode(e) for _, e in data('rails.json')]; ltree = shapely.STRtree([shapely.LineString(r) for r in rails])
    index, total, ntrees = {}, 0, 0

    def build(job):
        k, a0, n = job; rng = np.random.default_rng(int(k) % 2 ** 31)
        X, Y = int(k >> 20), int(k & 0xFFFFF); I = o[a0:a0 + n]
        lx, ly = px[start[I]] - X, py[start[I]] - Y
        gx, gy = (lx * 64).astype(int), (ly * 64).astype(int); I = I[np.lexsort((np.where(gy % 2, -gx, gx), gy))]   # neighbours together
        W0, N0 = X / 2 ** Z * 360 - 180, math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * Y / 2 ** Z))))
        E0, S0 = (X + 1) / 2 ** Z * 360 - 180, math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * (Y + 1) / 2 ** Z))))
        R = 1536; im = Image.new('1', (R, R)); dr = ImageDraw.Draw(im); mpp = 2311 / R
        path, coords = [], []
        for i in I:
            p = np.c_[px[start[i]:start[i] + cnt[i] - 1] - X, py[start[i]:start[i] + cnt[i] - 1] - Y]
            dr.polygon([tuple(v) for v in p * R], fill=1, outline=1); coords.append(np.round(p * T).astype(np.int64))
        for i in rtree.query(shapely.box(W0, S0, E0, N0)):
            for part in shapely.get_parts(rg[i]):
                v = shapely.get_coordinates(part); u, w_ = merc(v[:, 0], v[:, 1]); dr.line([tuple(z) for z in np.c_[u - X, w_ - Y] * R], fill=1, width=max(2, round((rw[i] + 3) / mpp)))
        for i in ltree.query(shapely.box(W0, S0, E0, N0)):
            u, w_ = merc(rails[i][:, 0], rails[i][:, 1]); dr.line([tuple(z) for z in np.c_[u - X, w_ - Y] * R], fill=1, width=6)
        full = np.asarray(im)
        M = 9000 if len(I) > 1500 else 3500; tx_, ty_ = rng.random(M), rng.random(M); lo = W0 + tx_ * (E0 - W0); la = N0 + (S0 - N0) * ty_
        lc = WC[np.clip(((WC0[1] - la) * 12000).astype(int), 0, WC.shape[0] - 1), np.clip(((lo - WC0[0]) * 12000).astype(int), 0, WC.shape[1] - 1)]
        vx, vy = map(np.array, warp('EPSG:4326', 'EPSG:32643', lo, la))
        rr = S2[np.clip(((Y1 - vy) / 10).astype(int), 0, S2.shape[0] - 1), np.clip(((vx - X0) / 10).astype(int), 0, S2.shape[1] - 1)].astype(int)
        green = (rr[:, 1] >= rr[:, 0] - 3) & (rr[:, 1] > rr[:, 2]) & (rr.sum(1) < 330)
        want = (lc == 10) & (rng.random(M) < .75) | (lc == 95) | (lc == 50) & green & (rng.random(M) < .85) | np.isin(lc, (30, 40)) & green & (rng.random(M) < .2)
        want &= ~full[(ty_ * R).astype(int), (tx_ * R).astype(int)] & ~at_sea(lo, la)
        J = np.flatnonzero(want); J = J[:2600 if len(I) > 1500 else 1300]; tk = np.where(lc[J] == 95, 2, np.where(rng.random(len(J)) < .14, 1, 0)).astype(np.uint8)
        size = np.where(tk == 2, 28 + rng.random(len(J)) * 25, np.where(tk == 1, 80 + rng.random(len(J)) * 55, 55 + rng.random(len(J)) * 75)).astype(np.uint8)
        pts = np.concatenate(coords); dl = np.diff(np.r_[[[0, 0]], pts], axis=0).ravel(); zz = np.where(dl < 0, -2 * dl - 1, 2 * dl)
        buf = bytearray()
        for v in zz.tolist():
            while v > 127: buf.append(v & 127 | 128); v >>= 7
            buf.append(v)
        u2 = lambda v: np.clip(np.round(v), 0, 65535).astype('<u2').tobytes()
        raw = b''.join([np.array([len(I), len(J)], '<u4').tobytes(), (cnt[I] - 1).astype(np.uint8).tobytes(), kind[I].tobytes(), tk.tobytes(), size.tobytes()])
        raw += b'\0' * (len(raw) % 2) + u2(h[I] * 10) + u2(e[I] * 10) + c565[I].astype('<u2').tobytes() + u2(ground(lo[J], la[J]) * 10) + u2(tx_[J] * T) + u2(ty_[J] * T) + bytes(buf)
        z = gzip.compress(raw, 9, mtime=0); open(f'{OUT}/{X}_{Y}.bin', 'wb').write(z)
        return f'{X}_{Y}', len(I), round(float(h[I].max())), len(z), len(J)

    global JOB; JOB = build
    with multiprocessing.get_context('fork').Pool(6) as pool:
        for q, (key, n, top, size, nt) in enumerate(pool.imap_unordered(run, zip(tids, ts, tn), 8)):
            index[key] = [n, top]; total += size; ntrees += nt
            if q % 200 == 0: say(q, 'of', len(tids), 'tiles', round(total / 1e6, 1), 'MB')
    index = dict(sorted(index.items()))
    json.dump({'z': Z, 'extent': T, 'buildings': int(len(s)), 'trees': ntrees, 'skyline': len(tall), 'sources': {k: round(float(v), 4) for k, v in src.items()}, 'tiles': index}, open(f'{OUT}/index.json', 'w'), separators=(',', ':'))
    say('done', len(s), 'buildings', ntrees, 'trees', len(index), 'tiles', round(total / 1e6, 1), 'MB')


main()
