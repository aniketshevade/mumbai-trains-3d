#!/usr/bin/env python3
"""Low-poly 3D vehicles for the map: writes assets/models/{rail,road,air,sea,apron}.glb.

Pure stdlib. Every model is in metres with +X forward (cab, bonnet, nose), +Y up and +Z on the vehicle's
right-hand side; the origin sits on the rail, road or apron under the middle of the vehicle.
Each mesh primitive is named after a material slot that vehicles.js fills in: rake-sheet textures on train
sides and ends, agency colours on buses, white on aircraft.

Train UVs follow the rake sheets (assets/rakes, cut by make_rake_textures.py), which run from roof line to rail:
  sides  u = 0 at the car's front end -> 1 at its rear, v = height / drawn height (4.15 m EMU, 3.9 m metro)
  ends   projected straight on, u across the width, v as on the sides
so a sheet crop maps on without per-model UV work. Faces pick their slot from their normal: forward-facing
faces of a cab nose take the front drawing, side-facing faces the side drawing, the top the plain roof.

    python3 scripts/make_models.py          (then check them in Blender: scripts/preview_models.py)
"""
import json, math, os, struct

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'assets', 'models')


# ---------- small vector helpers ----------
def sub(a, b): return (a[0] - b[0], a[1] - b[1], a[2] - b[2])
def add(a, b): return (a[0] + b[0], a[1] + b[1], a[2] + b[2])
def mul(a, s): return (a[0] * s, a[1] * s, a[2] * s)
def dot(a, b): return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
def cross(a, b): return (a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])
def unit(a, fallback=(0.0, 1.0, 0.0)):
    n = math.sqrt(dot(a, a))
    return (a[0] / n, a[1] / n, a[2] / n) if n > 1e-12 else fallback
def mean(ps): return mul(sum_v(ps), 1 / len(ps))
def sum_v(ps):
    s = (0.0, 0.0, 0.0)
    for p in ps: s = add(s, p)
    return s
def lerp(a, b, t): return a + (b - a) * t
def interp(table, x):
    """Piecewise-linear lookup in [(x, y...), ...] sorted by x; returns the y tuple."""
    if x <= table[0][0]: return table[0][1:]
    for (x0, *y0), (x1, *y1) in zip(table, table[1:]):
        if x <= x1:
            t = (x - x0) / (x1 - x0)
            return tuple(lerp(a, b, t) for a, b in zip(y0, y1))
    return table[-1][1:]


def catmull(pts, n):
    """Resample an open polyline of 2-D points to n points along a Catmull-Rom spline through them (ends kept)."""
    P = [pts[0]] + list(pts) + [pts[-1]]
    seg = len(pts) - 1
    out = []
    for k in range(n):
        t = k / (n - 1) * seg
        i = min(int(t), seg - 1)
        u = t - i
        p0, p1, p2, p3 = P[i], P[i + 1], P[i + 2], P[i + 3]
        out.append(tuple(0.5 * ((2 * b) + (-a + c) * u + (2 * a - 5 * b + 4 * c - d) * u * u + (-a + 3 * b - 3 * c + d) * u ** 3)
                         for a, b, c, d in zip(p0, p1, p2, p3)))
    return out


def smooth_table(table, n):
    """Densify a (d, top, scale) nose table by Catmull-Rom so the nose surface reads as one smooth shape."""
    return [tuple(p) for p in catmull(table, n)]


class Model:
    """Indexed triangles grouped by material slot; identical vertices are shared within a slot."""
    def __init__(self, name, **extras):
        self.name, self.extras, self.prims = name, extras, {}

    def _vert(self, mat, p, n, uv):
        pr = self.prims.setdefault(mat, {'v': [], 'idx': {}, 'i': []})
        key = tuple(round(c, 4) for c in p) + tuple(round(c, 3) for c in n) + tuple(round(c, 4) for c in uv)
        k = pr['idx'].get(key)
        if k is None:
            k = pr['idx'][key] = len(pr['v'])
            pr['v'].append((p, n, uv))
        return k

    def tri(self, mat, ps, ns, uvs):
        a = cross(sub(ps[1], ps[0]), sub(ps[2], ps[0]))
        if dot(a, a) < 1e-12: return                      # degenerate (collapsed ring)
        ids = [self._vert(mat, p, n, uv) for p, n, uv in zip(ps, ns, uvs)]
        self.prims[mat]['i'].extend(ids)

    def quad(self, mat, ps, ns, uvs):                     # ps counter-clockwise seen from outside
        self.tri(mat, ps[:3], ns[:3], uvs[:3])
        self.tri(mat, [ps[0], ps[2], ps[3]], [ns[0], ns[2], ns[3]], [uvs[0], uvs[2], uvs[3]])

    def tris(self):
        return sum(len(p['i']) // 3 for p in self.prims.values())


NO_UV = lambda mat, p, n: (0.0, 0.0)


def loft(m, rings, mat_of, uv_of=NO_UV, closed=False, flat=False):
    """Skin consecutive rings (equal point counts). Outward side is found from the centroid; normals are smooth
    across the whole skin unless flat. mat_of(centre, normal) names each quad's slot (None skips it)."""
    S, R = len(rings), len(rings[0])
    nseg = R if closed else R - 1
    quads, cen, tot = [], mean([p for r in rings for p in r]), 0.0
    for j in range(S - 1):
        for i in range(nseg):
            i2 = (i + 1) % R
            ids = ((j, i), (j, i2), (j + 1, i2), (j + 1, i))
            q = [rings[a][b] for a, b in ids]
            fn = cross(sub(q[2], q[0]), sub(q[3], q[1]))
            qc = mean(q)
            tot += dot(fn, sub(qc, cen))
            quads.append((ids, q, fn, qc))
    flip = tot < 0
    vn = {}
    for ids, q, fn, qc in quads:
        f = mul(fn, -1) if flip else fn
        for k in ids: vn[k] = add(vn.get(k, (0.0, 0.0, 0.0)), f)
    for ids, q, fn, qc in quads:
        fu = unit(mul(fn, -1) if flip else fn)
        mat = mat_of(qc, fu)
        if mat is None: continue
        ns = [fu] * 4 if flat else [unit(vn[k], fu) for k in ids]
        uvs = [uv_of(mat, p, fu) for p in q]
        order = [3, 2, 1, 0] if flip else [0, 1, 2, 3]
        m.quad(mat, [q[o] for o in order], [ns[o] for o in order], [uvs[o] for o in order])


def cap_fan(m, mat, ring, outward, uv_of=NO_UV):
    c = mean(ring)
    for a, b in zip(ring, ring[1:] + ring[:1]):
        ps = [c, a, b]
        if dot(cross(sub(a, c), sub(b, c)), outward) < 0: ps = [c, b, a]
        m.tri(mat, ps, [outward] * 3, [uv_of(mat, p, outward) for p in ps])


def cap_strips(m, ring, outward, mat_of_h, uv_of=NO_UV):
    """Close an open, mirror-symmetric ring (left bottom -> top -> right bottom) with horizontal strips,
    so bands at given heights (windscreen, bumper) can take their own slot."""
    n = len(ring)
    for i in range((n - 1) // 2):
        a, b, c, d = ring[i], ring[i + 1], ring[n - 2 - i], ring[n - 1 - i]
        mat = mat_of_h((a[1] + b[1]) / 2)
        ps = [d, c, b, a] if i + 1 != n - 2 - i else None
        if ps is None:                                    # top triangle
            ps = [d, b, a]
            if dot(cross(sub(ps[1], ps[0]), sub(ps[2], ps[0])), outward) < 0: ps = ps[::-1]
            m.tri(mat, ps, [outward] * 3, [uv_of(mat, p, outward) for p in ps])
            continue
        if dot(cross(sub(ps[2], ps[0]), sub(ps[3], ps[1])), outward) < 0: ps = ps[::-1]
        m.quad(mat, ps, [outward] * 4, [uv_of(mat, p, outward) for p in ps])


def box(m, mat, x0, x1, y0, y1, z0, z1, skip=()):
    P = lambda x, y, z: (x, y, z)
    faces = {
        '+x': ((1, 0, 0), [P(x1, y0, z1), P(x1, y0, z0), P(x1, y1, z0), P(x1, y1, z1)]),
        '-x': ((-1, 0, 0), [P(x0, y0, z0), P(x0, y0, z1), P(x0, y1, z1), P(x0, y1, z0)]),
        '+y': ((0, 1, 0), [P(x0, y1, z0), P(x0, y1, z1), P(x1, y1, z1), P(x1, y1, z0)]),
        '-y': ((0, -1, 0), [P(x0, y0, z1), P(x0, y0, z0), P(x1, y0, z0), P(x1, y0, z1)]),
        '+z': ((0, 0, 1), [P(x0, y0, z1), P(x1, y0, z1), P(x1, y1, z1), P(x0, y1, z1)]),
        '-z': ((0, 0, -1), [P(x1, y0, z0), P(x0, y0, z0), P(x0, y1, z0), P(x1, y1, z0)]),
    }
    for k, (n, ps) in faces.items():
        if k in skip: continue
        m.quad(mat, ps, [n] * 4, [(0.0, 0.0)] * 4)


def beam(m, mat, p0, p1, w, h):
    """Box of width w and height h from p0 to p1."""
    d = unit(sub(p1, p0))
    side = unit(cross(d, (0, 1, 0)), (0, 0, 1))
    up = cross(side, d)
    corners = lambda p: [add(add(p, mul(side, sx * w / 2)), mul(up, sy * h / 2)) for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    a, b = corners(p0), corners(p1)
    loft(m, [a, b], lambda c, n: mat, closed=True, flat=True)
    cap_fan(m, mat, a, mul(d, -1)); cap_fan(m, mat, b, d)


def ring_circle(centre, axis, r, seg, ry=None, phase=0.0):
    """Circle points around an axis ('x', 'y' or 'z'); ry stretches the second axis."""
    ry = r if ry is None else ry
    out = []
    for k in range(seg):
        t = phase + 2 * math.pi * k / seg
        a, b = r * math.cos(t), ry * math.sin(t)
        if axis == 'x': out.append((centre[0], centre[1] + b, centre[2] + a))
        elif axis == 'z': out.append((centre[0] + a, centre[1] + b, centre[2]))
        else: out.append((centre[0] + a, centre[1], centre[2] + b))
    return out


def cylinder(m, mat, c0, c1, r, seg, axis, caps=(True, True), cap_mat=None):
    a, b = ring_circle(c0, axis, r, seg), ring_circle(c1, axis, r, seg)
    loft(m, [a, b], lambda c, n: mat, closed=True)
    d = unit(sub(c1, c0))
    if caps[0]: cap_fan(m, cap_mat or mat, a, mul(d, -1))
    if caps[1]: cap_fan(m, cap_mat or mat, b, d)


def mirror_z(fn):
    """Call fn(sign) for both sides of the vehicle."""
    for s in (-1, 1): fn(s)


# ---------- trains ----------
# half cross-sections (half width, height above rail), bottom of the side wall to the roof centre
EMU_HALF = [(1.50, 0.85), (1.66, 1.05), (1.77, 1.35), (1.83, 1.85), (1.82, 2.55), (1.77, 3.25),
            (1.66, 3.55), (1.45, 3.80), (1.12, 3.97), (0.62, 4.07), (0.0, 4.10)]
EMU_HALF_LO = [(1.55, 0.85), (1.82, 1.45), (1.79, 3.25), (1.50, 3.76), (0.80, 4.04), (0.0, 4.10)]
METRO_HALF = [(1.36, 0.80), (1.50, 0.98), (1.58, 1.30), (1.61, 1.90), (1.60, 2.75), (1.56, 3.30),
              (1.46, 3.58), (1.25, 3.74), (0.90, 3.83), (0.45, 3.88), (0.0, 3.90)]
METRO_HALF_LO = [(1.40, 0.80), (1.60, 1.40), (1.58, 3.25), (1.30, 3.72), (0.70, 3.86), (0.0, 3.90)]
# cab noses as (distance back from the front, roof-top height, width scale), traced from the rake sheets:
# Siemens/Bombardier fronts lean back above the headlights, the AC and Medha fronts stand upright,
# the metro nose (all lines share the Line 1 drawing) curves down to a low bumper
NOSE_RAKED = [(0.0, 2.00, 0.965), (0.10, 2.45, 0.975), (0.27, 2.78, 0.985), (0.43, 3.11, 0.99),
              (0.60, 3.40, 0.995), (0.72, 3.80, 1.0), (0.85, 4.02, 1.0), (1.0, 4.10, 1.0)]
NOSE_FLAT = [(0.0, 3.55, 0.975), (0.17, 3.72, 0.99), (0.45, 3.95, 1.0), (0.75, 4.07, 1.0), (1.0, 4.10, 1.0)]
NOSE_METRO = [(0.0, 1.75, 0.80), (0.20, 2.40, 0.86), (0.40, 2.66, 0.90), (0.57, 3.00, 0.93), (0.75, 3.24, 0.95),
              (0.92, 3.47, 0.97), (1.10, 3.63, 0.985), (1.30, 3.75, 0.995), (1.50, 3.84, 1.0), (1.80, 3.90, 1.0)]


def section(half, x, top, s):
    """Full ring at x: the half profile mirrored, squeezed to a roof height of top and a width scale of s."""
    hb, ht = half[0][1], half[-1][1]
    k = (top - hb) / (ht - hb)
    left = [(x, hb + (h - hb) * k, -w * s) for w, h in half]
    right = [(x, hb + (h - hb) * k, w * s) for w, h in reversed(half[:-1])]
    return left + right


def train_car(name, kind, half, L, H, nose=None, lo=False, gauge=1.676, wheel_r=0.48, bogie=7.3):
    """kind 'cab' (driving cab at +X, gangway at -X) or 'mid' (gangways both ends)."""
    m = Model(name, length=L, width=2 * max(w for w, _ in half), height=half[-1][1])
    W = 2 * max(w for w, _ in half)
    xf, xr = L / 2, -L / 2
    if kind == 'cab':
        pts = smooth_table(nose, 18) if not lo else nose[::2] + ([nose[-1]] if len(nose) % 2 == 0 else [])
        xs = [(xr, half[-1][1], 1.0)] + [(xf - d, top, s) for d, top, s in reversed(pts)]
    else:
        xs = [(xr, half[-1][1], 1.0), (xf, half[-1][1], 1.0)]
    rings = [section(half, x, top, s) for x, top, s in xs]

    def mat_of(c, n):
        if n[0] > 0.5: return 'end_front'
        if n[0] < -0.5: return 'end_rear'
        if n[1] < -0.5: return 'under'
        if abs(n[2]) >= 0.9 * n[1]: return 'sideL' if c[2] < 0 else 'sideR'
        return 'roof'

    def uv_of(mat, p, n):
        if mat in ('sideL', 'sideR'): return ((xf - p[0]) / L, p[1] / H)
        if mat == 'end_front': return (0.5 - p[2] / W, p[1] / H)
        if mat == 'end_rear': return (0.5 + p[2] / W, p[1] / H)
        return (0.0, 0.0)

    loft(m, rings, mat_of, uv_of)
    cap_strips(m, rings[0], (-1, 0, 0), lambda h: 'end_rear', uv_of)
    cap_strips(m, rings[-1], (1, 0, 0), lambda h: 'end_front', uv_of)
    hb = half[0][1]
    # floor under the body
    bw = half[0][0]
    m.quad('under', [(xr, hb, bw), (xr, hb, -bw), (xf - 0.05, hb, -bw), (xf - 0.05, hb, bw)], [(0, -1, 0)] * 4, [(0, 0)] * 4)
    if lo:
        box(m, 'under', xr + 1.0, xf - 1.2, 0.30, hb, -1.30, 1.30, skip=('+y',))
        return m
    # underframe equipment between the bogies, bogie frames, wheels
    box(m, 'under', -bogie + 2.1, bogie - 2.1, 0.50, hb, -1.22, 1.22, skip=('+y',))
    for bx in (-bogie, bogie):
        box(m, 'under', bx - 0.45, bx + 0.45, 0.45, 0.80, -1.0, 1.0, skip=('+y',))             # bolster
        for s in (-1, 1):
            zf = s * (gauge / 2 + 0.2)
            box(m, 'under', bx - 1.6, bx + 1.6, 0.36, 0.62, zf - 0.09, zf + 0.09)              # side frame
            for ax in (bx - 1.3, bx + 1.3):
                zc = s * gauge / 2
                cylinder(m, 'wheel', (ax, wheel_r, zc - 0.07 * s), (ax, wheel_r, zc + 0.07 * s), wheel_r, 20, 'z',
                         caps=(False, True) if s > 0 else (True, False))
                cylinder(m, 'metal', (ax, wheel_r, zf), (ax, wheel_r, zf + s * 0.16), 0.16, 12, 'z')   # axle box
                cylinder(m, 'metal', (ax + (0.55 if ax > bx else -0.55), 0.62, zf), (ax + (0.55 if ax > bx else -0.55), 0.78, zf), 0.12, 10, 'y')  # spring
            cylinder(m, 'metal', (bx, 0.66, zf), (bx, 0.86, zf), 0.2, 12, 'y')                 # air spring
    # gangway bellows where cars meet
    for x, d in ((xr, -1), (xf, 1)):
        if kind == 'cab' and d == 1: continue
        box(m, 'gangway', min(x, x + d * 0.32), max(x, x + d * 0.32), 1.0, 3.15 if H > 4 else 3.0, -0.62, 0.62)
    return m


def pantograph(name, roof, L):
    """Single-arm pantograph, raised, on the roof 4 m from the car's rear end."""
    m = Model(name)
    x0 = -L / 2 + 4.0
    box(m, 'metal', x0 - 0.9, x0 + 0.9, roof - 0.02, roof + 0.10, -0.65, 0.65)
    for zx in (-0.55, 0.55):
        for xx in (x0 - 0.75, x0 + 0.75):
            box(m, 'insulator', xx - 0.07, xx + 0.07, roof + 0.10, roof + 0.32, zx - 0.07, zx + 0.07)
    knee, head = (x0 + 0.55, roof + 0.95, 0.0), (x0 - 0.45, roof + 1.55, 0.0)
    for z in (-0.28, 0.28):
        beam(m, 'metal', (x0 - 0.7, roof + 0.36, z), (knee[0], knee[1], z * 0.3), 0.07, 0.07)
    beam(m, 'metal', knee, head, 0.06, 0.06)
    beam(m, 'metal', (head[0], head[1], -0.98), (head[0], head[1], 0.98), 0.12, 0.06)
    beam(m, 'metal', (head[0] - 0.25, head[1] - 0.04, -0.8), (head[0] - 0.25, head[1] - 0.04, 0.8), 0.06, 0.05)
    return m


def roof_units(name, roof, L):
    """Roof-mounted air-conditioning packages, two per car."""
    m = Model(name)
    for xc in (-L / 2 + 5.2, L / 2 - 5.2):
        r = [(xc, roof - 0.05, -1.05), (xc, roof + 0.30, -0.95), (xc, roof + 0.38, -0.6), (xc, roof + 0.40, 0.0),
             (xc, roof + 0.38, 0.6), (xc, roof + 0.30, 0.95), (xc, roof - 0.05, 1.05)]
        a = [(xc - 1.45, y, z) for _, y, z in r]
        b = [(xc + 1.45, y, z) for _, y, z in r]
        loft(m, [a, b], lambda c, n: 'unit')
        cap_strips(m, a, (-1, 0, 0), lambda h: 'unit'); cap_strips(m, b, (1, 0, 0), lambda h: 'unit')
    return m


def rail_models():
    out = []
    for lo in (False, True):
        sfx = '_lo' if lo else ''
        eh, mh = (EMU_HALF_LO, METRO_HALF_LO) if lo else (catmull(EMU_HALF, 30), catmull(METRO_HALF, 30))
        out += [
            train_car('emu_cab_raked' + sfx, 'cab', eh, 20.7, 4.15, NOSE_RAKED, lo),
            train_car('emu_cab_flat' + sfx, 'cab', eh, 20.7, 4.15, NOSE_FLAT, lo),
            train_car('emu_mid' + sfx, 'mid', eh, 20.7, 4.15, None, lo),
            train_car('metro_cab' + sfx, 'cab', mh, 22.0, 3.9, NOSE_METRO, lo, gauge=1.435, wheel_r=0.43, bogie=7.8),
            train_car('metro_mid' + sfx, 'mid', mh, 22.0, 3.9, None, lo, gauge=1.435, wheel_r=0.43, bogie=7.8),
        ]
    out += [pantograph('panto', 4.10, 20.7), pantograph('panto_metro', 3.90, 22.0),
            roof_units('roof_ac', 4.08, 20.7), roof_units('roof_ac_metro', 3.88, 22.0)]
    return out


# ---------- buses ----------
BUS_HALF = [(1.18, 0.32), (1.27, 0.42), (1.30, 0.62), (1.30, 1.10), (1.30, 2.62), (1.28, 2.92), (1.20, 3.08),
            (0.95, 3.17), (0.50, 3.20), (0.0, 3.20)]
BUS_DD_HALF = [(1.18, 0.32), (1.27, 0.42), (1.30, 0.62), (1.30, 1.10), (1.30, 2.20), (1.30, 2.62), (1.30, 3.85),
               (1.28, 4.10), (1.20, 4.26), (0.95, 4.34), (0.50, 4.38), (0.0, 4.38)]      # Switch EiV22: 9.8 x 2.5 x 4.38 m


def catmull_keep(half, k):
    """Densify only the rounded roof edge (the last points) by k, keeping the straight sides' band heights exact."""
    straight = [p for p in half if p[0] >= 1.299]
    i = half.index(straight[-1])
    return half[:i] + catmull(half[i:], (len(half) - i - 1) * k + 1)


def bus(name, half, L, axles, doors, bands, front_bands, lo=False):
    """Bus body lofted along X. bands: side window bands (h0, h1); doors on the left (kerb) side as x ranges;
    front_bands: [(h_top, slot)] from the bottom of the front face up."""
    ht = half[-1][1]
    m = Model(name, length=L, width=2.6, height=ht)
    xr, xf = -L / 2, L / 2
    # sections: rear, door and wheel-arch edges, a rounded front corner and a raked windscreen
    xs = {xr, xr + 0.12, xf - 0.18}
    if not lo:
        for a, b in doors: xs |= {a, b}
        for ax in axles: xs |= {ax - 0.62, ax + 0.62}
    xs = sorted(xs)

    def ring(x, s=1.0, rake=0.0):
        r = section(half, x, ht, s)
        return [(p[0] - rake * max(0.0, p[1] - 1.1), p[1], p[2]) for p in r]
    rings = [ring(xr, 0.95)] + [ring(x) for x in xs[1:]] + [ring(xf, 0.93, 0.1)]

    def mat_of(c, n):
        x, h, z = c
        if n[1] > abs(n[2]) and n[1] > abs(n[0]): return 'roof'
        if n[1] < -0.5: return 'dark'
        if abs(n[0]) > 0.6: return 'body'
        if h < 0.62: return 'dark'
        if not lo:
            for ax in axles:
                if abs(x - ax) < 0.62 and h < 1.1: return 'dark'
            if z < 0:
                for a, b in doors:
                    if a < x < b and 0.42 < h < bands[0][1]: return 'glass'
        for h0, h1 in bands:
            if h0 < h < h1 and xr + 0.3 < x < xf - 0.3: return 'glass'
        return 'body'
    loft(m, rings, mat_of)

    def front_slot(h):
        for top, slot in front_bands:
            if h < top: return slot
        return 'body'
    cap_strips(m, rings[-1], (1, 0, 0), front_slot)
    cap_strips(m, rings[0], (-1, 0, 0), lambda h: 'dark' if h < 0.62 else 'glass' if bands[-1][0] + 0.4 < h < bands[-1][1] - 0.1 else 'body')
    m.quad('dark', [(xr, 0.32, 1.1), (xr, 0.32, -1.1), (xf, 0.32, -1.1), (xf, 0.32, 1.1)], [(0, -1, 0)] * 4, [(0, 0)] * 4)
    for ax in axles:
        for s in (-1, 1):
            zc = s * 1.17
            cylinder(m, 'wheel', (ax, 0.5, zc - 0.15 * s), (ax, 0.5, zc + 0.15 * s), 0.5, 8 if lo else 22, 'z',
                     caps=(False, True) if s > 0 else (True, False), cap_mat='hub' if not lo else 'wheel')
    if not lo:
        box(m, 'roofunit', -L * 0.32, L * 0.12, ht - 0.02, ht + 0.26, -0.95, 0.95)   # batteries and air-con pod
        for s in (-1, 1):                                                            # mirrors
            beam(m, 'dark', (xf - 0.25, 2.5, s * 1.3), (xf + 0.05, 2.6, s * 1.48), 0.06, 0.06)
            box(m, 'dark', xf - 0.02, xf + 0.1, 2.15, 2.6, s * 1.48 - 0.08, s * 1.48 + 0.08)
    return m


def road_models():
    out = []
    for lo in (False, True):
        sfx = '_lo' if lo else ''
        out.append(bus('bus' + sfx, BUS_HALF if lo else catmull_keep(BUS_HALF, 3), 12.0, (3.2, -2.85), [(4.35, 5.4), (-0.3, 0.95)], [(1.10, 2.62)],
                       [(0.62, 'dark'), (1.10, 'body'), (2.62, 'glass'), (2.92, 'sign')], lo))
        out.append(bus('bus_dd' + sfx, BUS_DD_HALF if lo else catmull_keep(BUS_DD_HALF, 3), 9.8, (2.5, -2.45), [(3.8, 4.75), (-0.45, 0.7)], [(1.10, 2.20), (2.62, 3.95)],
                       [(0.62, 'dark'), (1.10, 'body'), (2.20, 'glass'), (2.62, 'sign'), (3.95, 'glass')], lo))
    for m in list(out):                      # sheet-textured copies (BEST, TMT; the double-decker sheet)
        dd = m.name.startswith('bus_dd')
        out.append(bus_tex(m, m.name.replace('bus', 'bus_t', 1), 9.8 if dd else 12.0, 2.6, BUS_DD_HALF[-1][1] if dd else BUS_HALF[-1][1]))
    return out


# ---------- aircraft ----------
def fuselage(m, L, r, yc, nose, tail, seg, cockpit, ry=1.04, tail_rise=1.0, mat='body'):
    """Lofted round fuselage: nose = [(distance from nose, radius fraction)], tail likewise from the tail tip;
    the tail cone sweeps up by tail_rise * r."""
    xf, xr = L / 2, -L / 2
    stations = [(xf - d, f, 0.0) for d, f in nose]
    tail_len = tail[-1][0]
    stations += [(xr + d, f, tail_rise * r * (1 - d / tail_len)) for d, f in reversed(tail)]
    rings = []
    for x, f, rise in stations:
        rr = max(f * r, 0.02)
        rings.append(ring_circle((x, yc + rise * 1.0 + (1 - f) * r * 0.0, 0.0), 'x', rr, seg, ry=rr * ry, phase=math.pi / 2))
    c0, c1 = cockpit

    def mat_of(c, n):
        if c0 < c[0] < c1 and n[1] > 0.15 and n[1] < 0.85 and n[0] > -0.2: return 'glass'
        return mat
    loft(m, rings, mat_of, closed=True)
    return rings


def airfoil(chord, t, x_le, y, z, twist_y=0.0):
    """Closed airfoil ring (blunt nose, sharp tail) in the XY plane at span station z."""
    pts = [(0.0, 0.0), (0.01, 0.2), (0.04, 0.38), (0.09, 0.46), (0.15, 0.50), (0.28, 0.50), (0.45, 0.42), (0.7, 0.24), (1.0, 0.02),
           (0.7, -0.08), (0.45, -0.22), (0.25, -0.28), (0.12, -0.28), (0.05, -0.22), (0.015, -0.12)]
    return [(x_le - u * chord, y + v * t + twist_y, z) for u, v in pts]


def wing(m, root, tip, mat='wing', both=True):
    """root/tip: (chord, thickness, x_le, y, z). Lofted from root to tip on +Z and mirrored to -Z."""
    for s in ((-1, 1) if both else (1,)):
        a = airfoil(root[0], root[1], root[2], root[3], s * root[4])
        b = airfoil(tip[0], tip[1], tip[2], tip[3], s * tip[4])
        loft(m, [a, b], lambda c, n: mat, closed=True)
        cap_fan(m, mat, b, (0, 0, s))


def fin(m, root, tip, mat='tail'):
    """Vertical fin: root/tip (chord, thickness, x_le, y)."""
    def sec(c, t, x, y):
        pts = [(0.0, 0.0), (0.05, 0.45), (0.3, 0.5), (1.0, 0.03), (1.0, -0.03), (0.3, -0.5), (0.05, -0.45)]
        return [(x - u * c, y, v * t) for u, v in pts]
    a, b = sec(*root), sec(*tip)
    loft(m, [a, b], lambda c, n: mat, closed=True)
    cap_fan(m, mat, b, (0, 1, 0))


def nacelle(m, x_front, length, r, y, z, mat='engine'):
    prof = [(0.0, 0.88), (0.06, 1.0), (0.35, 1.0), (0.8, 0.86), (1.0, 0.62)]
    prof = catmull(prof, 9)
    rings = [ring_circle((x_front - u * length, y, z), 'x', r * f, 28) for u, f in prof]
    loft(m, rings, lambda c, n: mat, closed=True)
    cap_fan(m, 'intake', ring_circle((x_front - 0.12, y, z), 'x', r * 0.84, 28), (1, 0, 0))
    cylinder(m, 'hub', (x_front - 0.12, y, z), (x_front + 0.05 * length, y, z), r * 0.22, 12, 'x', caps=(False, True))   # spinner
    cap_fan(m, 'intake', rings[-1], (-1, 0, 0))


def gear_leg(m, x, z, top, wheels, wheel_r, track=0.5):
    beam(m, 'gear', (x, top, z), (x, wheel_r, z), 0.18, 0.18)
    for k in range(wheels):
        dz = (k - (wheels - 1) / 2) * track
        cylinder(m, 'tyre', (x, wheel_r, z + dz - 0.12), (x, wheel_r, z + dz + 0.12), wheel_r, 10, 'z')


def jetliner(name, L, r, yc, span, root_chord, tip_chord, sweep_deg, wing_le_root, wing_y, eng, fin_h, stab_span, seg=32):
    m = Model(name, length=L, span=span)
    fuselage(m, L, r, yc, smooth_table([(0.0, 0.05), (0.35, 0.42), (1.0, 0.68), (2.0, 0.86), (3.4, 0.97), (5.0, 1.0)], 14),
             smooth_table([(0.0, 0.16), (2.5, 0.38), (6.0, 0.70), (L * 0.27, 1.0)], 10), seg, (L / 2 - 3.4 * r / 1.98, L / 2 - 1.2 * r / 1.98))
    half = span / 2
    root_z, sweep = r * 0.8, math.tan(math.radians(sweep_deg))
    dihedral = math.tan(math.radians(5.5))
    tip_le = wing_le_root - sweep * (half - root_z)
    wing(m, (root_chord, root_chord * 0.13, wing_le_root, wing_y, root_z),
         (tip_chord, tip_chord * 0.11, tip_le, wing_y + dihedral * (half - root_z), half))
    # small upturned wingtip devices
    for s in (-1, 1):
        a = airfoil(tip_chord, tip_chord * 0.1, tip_le, wing_y + dihedral * (half - root_z), s * half)
        b = [(x - tip_chord * 0.55, y + tip_chord * 1.1, z) for x, y, z in airfoil(tip_chord * 0.45, tip_chord * 0.05, tip_le, 0, s * (half + 0.15))]
        b = [(x, y + wing_y + dihedral * (half - root_z), z) for x, y, z in b]
        loft(m, [a, b], lambda c, n: 'wing', closed=True)
    # engines on pylons under the wing
    ez, er, el = eng
    wing_at = wing_le_root - sweep * (ez - root_z)
    wy = wing_y + dihedral * (ez - root_z)
    ey = wy - er * 1.15
    for s in (-1, 1):
        nacelle(m, wing_at + el * 0.55, el, er, ey, s * ez)
        beam(m, 'engine', (wing_at + el * 0.25, ey + er * 0.7, s * ez), (wing_at - root_chord * 0.25, wy + 0.1, s * ez), 0.35, er * 0.6)
    # tail: horizontal stabiliser and fin, both swept
    xt = -L / 2
    stab_root = r * 0.45
    hs_root, hs_tip = (L * 0.085, 0.4, xt + L * 0.16, yc + r * 0.55, stab_root), (L * 0.035, 0.15, xt + L * 0.16 - math.tan(math.radians(33)) * (stab_span / 2 - stab_root), yc + r * 0.55 + 0.6, stab_span / 2)
    wing(m, hs_root, hs_tip, 'tail')
    fin(m, (L * 0.15, 0.55 * r / 1.98, xt + L * 0.19, yc + r * 0.65), (L * 0.06, 0.25, xt + L * 0.19 - math.tan(math.radians(38)) * fin_h, yc + r + fin_h))
    return m


def jet_gear(name, L, yc, r, nose_x, main_x, main_z, wheel_r, wheels):
    m = Model(name)
    gear_leg(m, nose_x, 0.0, yc - r * 0.8, 2, wheel_r * 0.75, 0.34)
    for s in (-1, 1):
        gear_leg(m, main_x, s * main_z, yc - r * 0.5, wheels, wheel_r, 0.55)
    return m


def atr72():
    L, r, yc = 27.2, 1.29, 2.3
    m = Model('atr72', length=L, span=27.05)
    fuselage(m, L, r, yc, smooth_table([(0.0, 0.08), (0.3, 0.45), (0.9, 0.72), (1.8, 0.9), (3.0, 1.0)], 12),
             smooth_table([(0.0, 0.18), (2.0, 0.42), (4.5, 0.78), (7.5, 1.0)], 10), 28, (L / 2 - 2.2, L / 2 - 0.8), tail_rise=0.9)
    wy = yc + r * 0.98
    wing(m, (2.6, 0.38, 1.8, wy, 0.4), (1.5, 0.18, 1.55, wy - 0.25, 13.5))
    for s in (-1, 1):                                 # wing-to-fuselage fairing on the roof
        pass
    box(m, 'body', -1.2, 2.0, yc + r * 0.7, wy + 0.18, -0.6, 0.6)
    for s in (-1, 1):
        z = s * 4.05
        nacelle(m, 3.9, 5.4, 0.55, wy - 0.45, z)
        cylinder(m, 'hub', (4.0, wy - 0.45, z), (4.5, wy - 0.45, z), 0.22, 10, 'x')
        cylinder(m, 'prop', (4.05, wy - 0.45, z), (4.12, wy - 0.45, z), 1.96, 20, 'x')
    xt = -L / 2
    fin(m, (4.6, 0.36, xt + 5.6, yc + r * 0.7), (2.2, 0.2, xt + 5.6 - 2.9, yc + r + 4.0))
    wing(m, (1.7, 0.22, xt + 3.25, yc + r + 4.0, 0.0), (1.0, 0.12, xt + 2.6, yc + r + 4.05, 3.65), 'tail')
    return m


def atr_gear():
    m = Model('gear_atr72')
    gear_leg(m, 11.4, 0.0, 1.2, 2, 0.32, 0.3)
    for s in (-1, 1):
        box(m, 'body', -1.7, 1.1, 0.6, 1.5, s * 1.25 - 0.45, s * 1.25 + 0.45)     # main-gear sponsons
        gear_leg(m, -0.3, s * 1.6, 0.9, 2, 0.45, 0.45)
    return m


def helicopter():
    m = Model('heli', length=12.0, span=11.0)
    rings = []
    prof = [(2.45, 0.05, 1.20), (2.25, 0.45, 1.15), (1.8, 0.75, 1.25), (1.0, 0.88, 1.35), (0.0, 0.9, 1.40),
            (-1.0, 0.82, 1.45), (-1.8, 0.55, 1.62), (-2.3, 0.34, 1.75), (-4.5, 0.26, 1.85), (-7.0, 0.17, 1.95), (-7.6, 0.12, 2.0)]
    for x, rr, y in prof:
        rings.append(ring_circle((x, y, 0.0), 'x', rr * 0.92, 24, ry=rr, phase=math.pi / 2))

    def mat_of(c, n):
        if c[0] > 0.9 and n[0] > -0.1 and c[1] > 1.15: return 'glass'
        return 'body'
    loft(m, rings, mat_of, closed=True)
    fin(m, (1.3, 0.12, -6.4, 1.9), (0.7, 0.08, -7.3, 3.2), 'body')
    wing(m, (0.7, 0.1, -5.6, 1.85, 0.1), (0.5, 0.06, -5.7, 1.85, 1.2), 'body')
    for s in (-1, 1):
        beam(m, 'gear', (-1.4, 0.08, s * 1.05), (1.6, 0.08, s * 1.05), 0.09, 0.09)
        beam(m, 'gear', (1.6, 0.08, s * 1.05), (2.0, 0.3, s * 1.05), 0.09, 0.09)
        for x in (-0.9, 0.9):
            beam(m, 'gear', (x, 0.08, s * 1.05), (x, 0.75, s * 0.6), 0.08, 0.08)
    beam(m, 'gear', (0.2, 2.15, 0.0), (0.2, 2.75, 0.0), 0.22, 0.22)        # rotor mast
    return m


def rotor():
    """Main rotor, spun by the page: a faint disc and two blades, centred on the mast."""
    m = Model('rotor', span=11.0)
    disc = ring_circle((0.0, 0.0, 0.0), 'y', 5.5, 24)
    cap_fan(m, 'prop', disc, (0, 1, 0))
    cap_fan(m, 'prop', disc, (0, -1, 0))
    for s in (-1, 1):
        beam(m, 'blade', (0.0, 0.02, 0.0), (s * 5.4, 0.02, 0.0), 0.32, 0.05)
    box(m, 'hub', -0.25, 0.25, -0.12, 0.15, -0.25, 0.25)
    return m


def air_models():
    a320 = jetliner('a320', 37.6, 1.98, 3.4, 35.8, 6.3, 1.6, 26, 4.2, 2.15, (5.75, 1.12, 4.4), 5.9, 12.45)
    a321 = jetliner('a321', 44.5, 1.98, 3.4, 35.8, 6.3, 1.6, 26, 6.4, 2.15, (5.75, 1.12, 4.4), 5.9, 12.45)
    b738 = jetliner('b738', 39.5, 1.88, 3.1, 35.9, 6.0, 1.3, 25, 4.0, 1.75, (4.9, 1.05, 4.0), 6.9, 14.4)
    wide = jetliner('widebody', 63.0, 3.1, 5.2, 62.0, 11.5, 2.6, 31, 7.0, 3.6, (9.7, 1.8, 7.2), 9.3, 21.0)
    tex = [air_tex(m, m.name + '_t') for m in (a320, a321, b738, wide)]
    return tex + [a320, wide, jet_gear('gear_a320', 37.6, 3.4, 1.98, 13.3, 0.6, 3.8, 0.58, 2),
            jet_gear('gear_widebody', 63.0, 5.2, 3.1, 23.5, 1.2, 5.6, 0.68, 4),
            atr72(), atr_gear(), helicopter(), rotor()]


# ---------- sheet-textured variants ----------
def retex(m, name, slot_of, uv_of, keep=()):
    """Copy of m whose faces take the slot of the sheet view facing them, with that view projected straight on
    (keep: slots left as they are, such as tyres and intakes)."""
    out = Model(name, **m.extras)
    for mat, pr in m.prims.items():
        v, I = pr['v'], pr['i']
        for t in range(0, len(I), 3):
            tri = [v[I[t]], v[I[t + 1]], v[I[t + 2]]]
            ps, ns = [a[0] for a in tri], [a[1] for a in tri]
            if mat in keep:
                out.tri(mat, ps, ns, [a[2] for a in tri]); continue
            slot = slot_of(unit(cross(sub(ps[1], ps[0]), sub(ps[2], ps[0]))), mean(ps))
            out.tri(slot, ps, ns, [uv_of(slot, p) for p in ps])
    return out


def bus_tex(m, name, L, W, H):
    """Bus sheets: side views cut roof line to ground (left side shows the front on the left, right side on the right),
    front and rear across the body width, top view front-left with the vehicle's right side at the top."""
    def slot_of(n, c):
        if n[1] > 0.55: return 'top'
        if n[1] < -0.55: return 'dark'
        if n[0] > 0.6: return 'front'
        if n[0] < -0.6: return 'rear'
        return 'sideL' if c[2] < 0 else 'sideR'
    def uv_of(slot, p):
        x, y, z = p
        if slot == 'sideL': return ((L / 2 - x) / L, y / H)
        if slot == 'sideR': return ((x + L / 2) / L, y / H)
        if slot == 'front': return (0.5 - z / W, y / H)
        if slot == 'rear': return (0.5 + z / W, y / H)
        if slot == 'top': return ((L / 2 - x) / L, z / W + 0.5)
        return (0.0, 0.0)
    return retex(m, name, slot_of, uv_of, keep=('wheel', 'hub', 'dark'))


def air_tex(m, name):
    """Aircraft sheets: left side view nose-left from ground to fin tip, top view nose-up from wingtip to wingtip."""
    ps = [p for pr in m.prims.values() for p, _, _ in pr['v']]
    x0, x1 = min(p[0] for p in ps), max(p[0] for p in ps)
    zh, H = max(abs(p[2]) for p in ps), max(p[1] for p in ps)
    def slot_of(n, c):
        if abs(n[1]) > 0.5: return 'top'
        return 'sideL' if (n[2] if abs(n[2]) > 0.2 else c[2]) < 0 else 'sideR'
    def uv_of(slot, p):
        x, y, z = p
        if slot == 'top': return ((z + zh) / (2 * zh), (x - x0) / (x1 - x0))
        return ((x1 - x) / (x1 - x0), y / H)
    return retex(m, name, slot_of, uv_of, keep=('intake', 'hub', 'prop'))


# ---------- boats and the bus shelter: boxes wearing cut-out sheet views ----------
def card_box(name, L, W, H, top, shelter=False):
    """A box whose faces show cut-out views (alpha-tested in the browser, so only the drawing shows): the sides and
    ends from the waterline (ground) to H, the top view at roof height `top`. Boats: bow at +x, slots sideL (-z),
    sideR (+z), front (+x), rear (-x), top. Shelter: street face +z (front), back -z (rear), its left end -x (sideL),
    right end +x (sideR), top with the street side at the bottom of the image."""
    m = Model(name)
    x0, x1, z0, z1, q = -L / 2, L / 2, -W / 2, W / 2, [(0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0)]
    face = lambda slot, ps, n, uvs=q: m.quad(slot, ps, [n] * 4, uvs)
    side_m, side_p, end_p, end_m = (('rear', 'front', 'sideR', 'sideL') if shelter else ('sideL', 'sideR', 'front', 'rear'))
    face(side_m, [(x1, 0, z0), (x0, 0, z0), (x0, H, z0), (x1, H, z0)], (0, 0, -1))
    face(side_p, [(x0, 0, z1), (x1, 0, z1), (x1, H, z1), (x0, H, z1)], (0, 0, 1))
    face(end_p, [(x1, 0, z1), (x1, 0, z0), (x1, H, z0), (x1, H, z1)], (1, 0, 0))
    face(end_m, [(x0, 0, z0), (x0, 0, z1), (x0, H, z1), (x0, H, z0)], (-1, 0, 0))
    tops = [(x0, top, z0), (x0, top, z1), (x1, top, z1), (x1, top, z0)]
    face('top', tops, (0, 1, 0), [(0.0, 1.0), (0.0, 0.0), (1.0, 0.0), (1.0, 1.0)] if shelter else [(1.0, 0.0), (1.0, 1.0), (0.0, 1.0), (0.0, 0.0)])
    return m


def sea_models():
    # sizes from the sheets' prompts (prompts/vehicle-sheets.md); `top` is the roof the top view shows
    return [card_box('boat_launch', 20.0, 5.0, 9.0, 5.5), card_box('boat_cat', 25.0, 8.0, 9.0, 5.0),
            card_box('boat_small', 11.0, 3.5, 4.2, 3.6), card_box('boat_roro', 40.0, 11.0, 12.0, 3.0),
            card_box('boat_taxi', 12.0, 3.5, 5.0, 3.3), card_box('shelter', 8.0, 2.2, 3.2, 3.2, shelter=True)]


# ---------- airport ground equipment (airside.js) ----------
def wheels(m, xs, z, r=0.42, w=0.3):
    for x in xs:
        for s in (-1, 1):
            cylinder(m, 'tyre', (x, r, s * z - w / 2), (x, r, s * z + w / 2), r, 10, 'z')


def cab(m, x0, x1, y0, y1, w):
    """A cab with a band of windows, front at +x."""
    ym = y0 + (y1 - y0) * 0.45
    box(m, 'paint', x0, x1, y0, ym, -w / 2, w / 2)
    box(m, 'glass', x0 + 0.04, x1 - 0.08, ym, y1 - 0.12, -w / 2 + 0.05, w / 2 - 0.05)
    box(m, 'paint', x0, x1 - 0.05, y1 - 0.12, y1, -w / 2, w / 2)


def apron_models():
    """Sizes are typical of the equipment (tractor 8 m, belt loader 7.5 m, 9 m bowser, 13 m apron bus). Unit-long or
    unit-high parts (bridge_tube, bridge_leg, lift) are stretched to length by the browser."""
    out = []
    def new(name):
        out.append(Model(name)); return out[-1]
    m = new('tug')                                     # towbarless tractor: cradle at -x (aircraft side), cab at +x
    box(m, 'paint', -1.6, 3.9, 0.45, 1.25, -1.6, 1.6)
    for s in (-1, 1): box(m, 'paint', -4.0, -1.6, 0.4, 1.0, *sorted((s * 1.6, s * 0.75)))
    cab(m, 1.5, 3.5, 1.25, 2.25, 2.6); box(m, 'lamp', 2.3, 2.6, 2.25, 2.45, -0.3, 0.3)
    wheels(m, (-2.8, 2.6), 1.45, 0.5, 0.4)
    m = new('loader')                                  # belt loader without its belt
    box(m, 'paint', -3.7, 3.4, 0.45, 0.95, -1.05, 1.05)
    box(m, 'dark', -3.4, 3.0, 0.95, 1.05, -0.35, 0.95)
    box(m, 'paint', 0.4, 0.6, 0.95, 1.7, -1.0, -0.4)
    box(m, 'dark', -0.4, 0.4, 0.95, 1.25, -1.0, -0.4)
    wheels(m, (-2.4, 2.2), 0.95)
    m = new('belt')                                    # the belt: pivot at the origin, rising towards +x
    box(m, 'dark', 0, 8.0, 0.0, 0.16, -0.38, 0.38)
    for s in (-1, 1): box(m, 'paint', 0, 8.0, -0.08, 0.3, *sorted((s * 0.38, s * 0.5)))
    m = new('tractor')
    box(m, 'paint', -1.4, 1.5, 0.35, 0.95, -0.72, 0.72)
    box(m, 'dark', -0.9, -0.3, 0.95, 1.35, -0.6, 0.6)
    for x in (-1.2, 0.35):
        for s in (-1, 1): beam(m, 'metal', (x, 0.9, s * 0.65), (x, 1.95, s * 0.65), 0.07, 0.07)
    box(m, 'paint', -1.35, 0.5, 1.95, 2.05, -0.74, 0.74)
    wheels(m, (-0.95, 1.0), 0.65, 0.34, 0.22)
    m = new('cart')                                    # covered baggage cart with bags
    box(m, 'metal', -1.5, 1.5, 0.42, 0.55, -0.75, 0.75)
    for x in (-1.45, 1.45):
        for s in (-1, 1): beam(m, 'metal', (x, 0.5, s * 0.7), (x, 1.75, s * 0.7), 0.06, 0.06)
    box(m, 'paint', -1.55, 1.55, 1.75, 1.83, -0.8, 0.8)
    for k, (x, z, h) in enumerate(((-1.0, -0.3, 0.6), (-0.95, 0.35, 0.45), (-0.2, 0.0, 0.7), (0.5, -0.3, 0.5), (0.55, 0.35, 0.65), (1.1, 0.0, 0.45))):
        box(m, 'bag%d' % (k % 3), x - 0.3, x + 0.3, 0.55, 0.55 + h, z - 0.28, z + 0.28)
    beam(m, 'metal', (1.5, 0.45, 0), (2.2, 0.45, 0), 0.08, 0.08)
    wheels(m, (-1.05, 1.05), 0.65, 0.24, 0.16)
    for k in range(3):
        m = new('bag%d' % k); box(m, 'bag%d' % k, -0.33, 0.33, 0, 0.42, -0.22, 0.22)
    m = new('fuel')
    cab(m, 2.4, 4.4, 0.55, 2.5, 2.4); box(m, 'dark', -4.4, 2.4, 0.55, 0.85, -0.6, 0.6)
    loft(m, [ring_circle((x, 1.75, 0), 'x', 1.2, 18, 0.95) for x in (-4.3, 2.1)], lambda c, n: 'tank', closed=True)
    for x, d in ((-4.3, -1), (2.1, 1)): cap_fan(m, 'paint', ring_circle((x, 1.75, 0), 'x', 1.2, 18, 0.95), (d, 0, 0))
    box(m, 'metal', -4.0, 1.8, 2.66, 2.78, -0.35, 0.35)
    wheels(m, (-3.2, -2.1, 3.2), 1.05, 0.5)
    m = new('cater')                                   # catering truck: cab and frame; its box and lift are separate
    cab(m, 1.9, 3.8, 0.55, 2.35, 2.35); box(m, 'dark', -3.8, 1.9, 0.6, 0.95, -0.7, 0.7)
    wheels(m, (-2.5, 2.7), 1.0, 0.48)
    m = new('cater_box')                               # floor at the origin; front platform reaches over the cab
    box(m, 'panel', -3.8, 1.7, 0, 2.3, -1.2, 1.2); box(m, 'paint', -3.81, 1.71, 0.7, 1.35, -1.21, 1.21)
    box(m, 'metal', 1.7, 3.9, 0, 0.12, -1.0, 1.0)
    for s in (-1, 1): box(m, 'metal', 1.7, 3.9, 0.95, 1.02, *sorted((s * 0.95, s * 1.02)))
    m = new('lift')                                    # scissor lift, one metre high
    for s in (-1, 1):
        beam(m, 'metal', (-2.8, 0, s * 0.8), (1.0, 1, s * 0.8), 0.12, 0.12); beam(m, 'metal', (-2.8, 1, s * 0.65), (1.0, 0, s * 0.65), 0.12, 0.12)
    m = new('gpu')
    box(m, 'paint', -1.4, 1.4, 0.45, 1.75, -0.8, 0.8); box(m, 'dark', -1.1, 0.2, 0.8, 1.45, -0.82, 0.82)
    wheels(m, (-0.9, 0.9), 0.72, 0.3, 0.2)
    m = new('stairs')                                  # steps rise towards +x to a 3.4 m landing
    box(m, 'paint', -3.6, 2.4, 0.4, 0.85, -1.0, 1.0); cab(m, -3.6, -2.5, 0.85, 1.9, 1.0)
    for k in range(12): box(m, 'metal', -2.6 + k * 0.4, -2.2 + k * 0.4, 0.75 + k * 0.22, 0.95 + k * 0.22, -0.75, 0.75)
    box(m, 'metal', 2.2, 3.9, 3.25, 3.4, -0.9, 0.9)
    for s in (-1, 1):
        beam(m, 'paint', (-2.6, 1.7, s * 0.85), (2.2, 4.4, s * 0.85), 0.08, 0.6); box(m, 'paint', 2.2, 3.8, 4.1, 4.5, *sorted((s * 0.85, s * 0.93)))
        beam(m, 'metal', (2.3, 0.8, s * 0.7), (2.3, 3.3, s * 0.7), 0.12, 0.12)
    wheels(m, (-2.8, 1.7), 0.9, 0.4)
    m = new('apron_bus')
    box(m, 'paint', -6.7, 6.7, 0.3, 1.15, -1.45, 1.45); box(m, 'glass', -6.62, 6.62, 1.15, 2.5, -1.4, 1.4); box(m, 'roof', -6.7, 6.7, 2.5, 2.95, -1.45, 1.45)
    for x in (-6.3, -3.4, -0.2, 0.2, 3.4, 6.3):
        for s in (-1, 1): box(m, 'paint', x - 0.1, x + 0.1, 1.15, 2.5, *sorted((s * 1.3, s * 1.46)))
    wheels(m, (-4.6, 4.6), 1.28, 0.42)
    m = new('ops')
    box(m, 'paint', -2.2, 2.2, 0.35, 0.95, -0.9, 0.9); box(m, 'glass', -2.0, 0.9, 0.95, 1.45, -0.8, 0.8); box(m, 'paint', -1.95, 0.7, 1.45, 1.55, -0.8, 0.8)
    box(m, 'lamp', -0.7, -0.4, 1.55, 1.7, -0.55, 0.55); wheels(m, (-1.35, 1.4), 0.78, 0.34, 0.22)
    for name, w, h in (('bridge_tube', 1.75, 2.9), ('bridge_tube_in', 1.55, 2.65)):      # one metre long
        m = new(name)
        box(m, 'panel', 0, 1, 0, 0.95, -w, w); box(m, 'glass', 0, 1, 0.95, h - 0.55, -w + 0.04, w - 0.04); box(m, 'panel', 0, 1, h - 0.55, h, -w, w)
    m = new('bridge_round')
    cylinder(m, 'panel', (0, -0.2, 0), (0, 3.1, 0), 2.3, 20, 'y')
    m = new('bridge_cab')
    box(m, 'panel', -2.2, 1.2, -0.1, 3.0, -1.9, 1.9); box(m, 'dark', 1.2, 2.0, 0.05, 2.7, -1.6, 1.6); box(m, 'glass', -1.6, 0.8, 1.1, 2.3, -1.93, 1.93)
    m = new('bridge_leg'); cylinder(m, 'metal', (0, 0, 0), (0, 1, 0), 0.4, 10, 'y')
    m = new('bridge_drive')
    box(m, 'metal', -0.6, 0.6, 0.5, 0.95, -1.7, 1.7); wheels(m, (0,), 1.5, 0.55, 0.45)
    m = new('sock_pole'); cylinder(m, 'metal', (0, 0, 0), (0, 6.0, 0), 0.09, 8, 'y')
    m = new('sock')
    rr = [0.45 - 0.05 * k for k in range(6)]
    for k in range(5):
        loft(m, [ring_circle((k * 0.75, 0, 0), 'x', rr[k], 12), ring_circle((k * 0.75 + 0.75, 0, 0), 'x', rr[k + 1], 12)], lambda c, n, k=k: 'sock' if k % 2 == 0 else 'panel', closed=True)
    return out


# ---------- glTF binary ----------
def write_glb(path, models):
    nodes, meshes, accessors, views, materials, mat_index = [], [], [], [], [], {}
    blob = bytearray()

    def view(data, target):
        while len(blob) % 4: blob.append(0)
        views.append({'buffer': 0, 'byteOffset': len(blob), 'byteLength': len(data), 'target': target})
        blob.extend(data)
        return len(views) - 1

    def accessor(values, ctype, typ, count, target, minmax=False):
        fmt = {5126: 'f', 5123: 'H', 5125: 'I'}[ctype]
        a = {'bufferView': view(struct.pack('<%d%s' % (len(values), fmt), *values), target),
             'componentType': ctype, 'count': count, 'type': typ}
        if minmax:
            a['min'] = [min(values[k::3]) for k in range(3)]
            a['max'] = [max(values[k::3]) for k in range(3)]
        accessors.append(a)
        return len(accessors) - 1

    for mdl in models:
        prims = []
        for mat, pr in sorted(mdl.prims.items()):
            if not pr['i']: continue
            if mat not in mat_index:
                mat_index[mat] = len(materials)
                materials.append({'name': mat, 'pbrMetallicRoughness': {'baseColorFactor': [0.8, 0.8, 0.8, 1], 'metallicFactor': 0, 'roughnessFactor': 0.8}})
            v = pr['v']
            pos = [c for p, _, _ in v for c in p]
            nor = [c for _, n, _ in v for c in n]
            uv = [c for _, _, t in v for c in (t[0], 1.0 - t[1])]      # glTF UVs run top-down
            idx = pr['i']
            ictype = 5123 if len(v) < 65536 else 5125
            prims.append({'attributes': {
                'POSITION': accessor(pos, 5126, 'VEC3', len(v), 34962, True),
                'NORMAL': accessor(nor, 5126, 'VEC3', len(v), 34962),
                'TEXCOORD_0': accessor(uv, 5126, 'VEC2', len(v), 34962)},
                'indices': accessor(idx, ictype, 'SCALAR', len(idx), 34963), 'material': mat_index[mat]})
        meshes.append({'name': mdl.name, 'primitives': prims})
        nodes.append({'name': mdl.name, 'mesh': len(meshes) - 1, 'extras': mdl.extras})
    gltf = {'asset': {'version': '2.0', 'generator': 'mumbai-trains-live scripts/make_models.py'},
            'scene': 0, 'scenes': [{'nodes': list(range(len(nodes)))}], 'nodes': nodes, 'meshes': meshes,
            'materials': materials, 'accessors': accessors, 'bufferViews': views,
            'buffers': [{'byteLength': len(blob)}]}
    js = json.dumps(gltf, separators=(',', ':')).encode()
    js += b' ' * (-len(js) % 4)
    while len(blob) % 4: blob.append(0)
    out = struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(blob))
    out += struct.pack('<II', len(js), 0x4E4F534A) + js + struct.pack('<II', len(blob), 0x004E4942) + bytes(blob)
    with open(path, 'wb') as f: f.write(out)
    return len(out)


def main():
    os.makedirs(OUT, exist_ok=True)
    for fname, models in (('rail.glb', rail_models()), ('road.glb', road_models()), ('air.glb', air_models()), ('sea.glb', sea_models()), ('apron.glb', apron_models())):
        size = write_glb(os.path.join(OUT, fname), models)
        print(f'{fname}: {size / 1024:.0f} KB  ' + ', '.join(f'{m.name} {m.tris()}' for m in models))


if __name__ == '__main__':
    main()
