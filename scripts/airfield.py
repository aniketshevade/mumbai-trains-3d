"""Where aircraft move at BOM and NMI: no trees, public roads or traffic there. Shapes from data/airports.json, lon/lat."""
import json
import os

import numpy as np
import shapely

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CLEAR = {'runway': 75, 'stopway': 75, 'taxiway': 26, 'stand': 28, 'service_road': 6, 'apron': 4, 'grass': 0}   # metres either side


def zone():
    k = np.array([111320 * np.cos(np.radians(19.04)), 110650])
    parts = []
    for f in json.load(open(os.path.join(ROOT, 'data/airports.json')))['features']:
        r, co = CLEAR.get(f['properties']['k']), f['geometry']['coordinates']
        if r is None or f['geometry']['type'] == 'Point': continue
        g = shapely.Polygon(np.array(co[0]) * k) if f['geometry']['type'] == 'Polygon' else shapely.LineString(np.array(co) * k)
        parts.append(shapely.make_valid(g).buffer(r, quad_segs=3))
    return shapely.transform(shapely.union_all(parts), lambda p: p / k)
