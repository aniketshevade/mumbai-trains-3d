#!/usr/bin/env python3
"""Offline checks of the bus road graph and timetable on made-up roads. Run with python3 scripts/test_bus_roads.py."""
import math

import road_graph as rg
from build_bus import TOP_KMH, even_times


def graph(*lines):
    """Roads from [(level, [(x, y) metres])], put through the junction repairs a tile graph gets."""
    r, node = rg.Roads({}), {}

    def n(x, y):
        if (x, y) not in node:
            node[(x, y)] = len(r.xy)
            r.xy.append((x, y)); r.ll.append((x / rg.KX, y / rg.KY)); r.adj.append([])
        return node[(x, y)]
    for level, pts in lines:
        for a, c in zip(pts, pts[1:]):
            r._edge(n(*a), n(*c), 1.0, 0, 'primary', level)
    r._join_crossings(); r._join_dead_ends(); r.index_edges()
    return r


def drive(r, a, b):
    """Metres by road from a to b, or None."""
    ll = lambda p: (p[0] / rg.KX, p[1] / rg.KY)
    got = r.route(r.snap(*ll(a), most=1)[0], r.snap(*ll(b), most=1), ll(b), 5000)
    return got[0][1] if got else None


GROUND, BRIDGE = (None, None), ('bridge', 1)
EW, NS = [(-100, 0), (100, 0)], [(0, -100), (0, 100)]

# Two through roads whose shared vertex the tile dropped: a bus can turn from one into the other.
assert math.isclose(drive(graph((GROUND, EW), (GROUND, NS)), (-80, 0), (0, 80)), 160, abs_tol=0.1)
# One of them still has a vertex at the crossing: the same junction, not a second one.
assert math.isclose(drive(graph((GROUND, EW), (GROUND, [(0, -100), (0, 0), (0, 100)])), (-80, 0), (0, 80)), 160, abs_tol=0.1)
# A flyover crosses without meeting the road below: no bus may drop off it.
assert drive(graph((GROUND, EW), (BRIDGE, NS)), (-80, 0), (0, 80)) is None
# A road that crosses three others stays whole and meets each of them.
r = graph((GROUND, [(-100, 0), (400, 0)]), *((GROUND, [(x, -50), (x, 50)]) for x in (0, 150, 300)))
assert math.isclose(drive(r, (0, 40), (300, -40)), 380, abs_tol=0.1)

# Five stops share a minute, then the bus dawdles: it must drive every hop, and still leave and arrive when published.
km = [0, 0.3, 0.6, 0.9, 1.2, 1.5, 2.0]
rel = even_times(km, [0, 0, 0, 0, 0, 180, 300])
assert (rel[0], rel[-1]) == (0, 300)
hops = [(b - a, t - s) for a, b, s, t in zip(km, km[1:], rel, rel[1:])]
assert all(s > 0 and d / s * 3600 < TOP_KMH * 1.1 for d, s in hops), 'jumped or raced between stops'
# Published times a bus can keep are left alone.
assert even_times([0, 0.5, 1.5], [0, 60, 240]) == [0, 60, 240]
# 10 km in two minutes: late, not at 300 km/h.
assert even_times([0, 5, 10], [0, 60, 120]) == [0, 300, 600]
print('ok')
