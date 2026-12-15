#!/usr/bin/env python3
"""Bake Mumbai-region ferries into data/ferries.json.

Timetable: ~/Knowgyan/mumbai-local-trains/ferries.csv (first and last sailing from each end, frequency, journey time;
copied to raw/ferries/ferries.csv). Jetties: OSM ferry terminals (raw/ferries/osm.json, Overpass), else the first
Nominatim match for "<name> jetty" (raw/ferries/places.json, kept for checking). Paths: the OSM ferry route whose two
ends lie within 1.5 km of the two jetties, else a straight line across the water (flagged s=1).

Routes are left out when the sailing time "depends on passengers" or the schedule "changes frequently", when a
jetty cannot be placed, or when it lies outside the map (the map's maxBounds).

    python3 scripts/build_ferries.py
"""
import csv, json, math, os, re, shutil, time, urllib.parse, urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, 'raw', 'ferries')
SRC = os.path.expanduser('~/Knowgyan/mumbai-local-trains/ferries.csv')
OUT = os.path.join(ROOT, 'data', 'ferries.json')
BOUNDS = (72.4, 18.55, 73.8, 19.95)
KX, KY = 105270.0, 110540.0
# timetable name -> OSM ferry terminal name (exact), where OSM has the jetty
ALIAS = {
    'Gorai Jetty': 'Gorai Ferry', 'Borivali': 'Borivali', 'Borivali Jetty': 'Borivali', 'Essel World': 'Essel World',
    'Marve': 'Marve Jetty', 'Manori': 'Manori Jetty', 'Versova': 'Versova Jetty', 'Madh': 'Madh Jetty',
    'Panju Island': 'Panju Island', 'Naigaon Jetty': 'Naigaon Jetty', 'Rewas': 'Rewas',
    'Elephanta': 'Elephanta Caves Jetty', 'Bhauch Dhakka (New Ferry Wharf)': 'Bhaucha Dhakka / Ferry Wharf',
    'Belapur': 'Belapur Jetty', 'Bhayandar': 'Bhayandar Jetty', 'Vasai': 'Vasai Dock Jetty',
    'Mandwa (Alibaug)': 'Mandwa RoRo Ferry Terminal',     # OSM maps only the RoRo terminal in Mandwa harbour
}
GATEWAY = {'Elephanta': 'Gateway of India - Elephanta Island ferry service', 'Mandwa (Alibaug)': 'Gateway of India - Mandwa Rewas Ferry Terminal'}


def mins(s, last=False):
    """'05.30 AM' -> minutes after midnight; '15.20 PM' is read as 24-hour; a last sailing at 12.00 AM is midnight."""
    m = re.search(r'(\d{1,2})[.:](\d{2})\s*([AaPp][Mm])?', s or '')
    if not m:
        return None
    h, mi, ap = int(m.group(1)), int(m.group(2)), (m.group(3) or '').upper()
    if ap == 'PM' and h < 12: h += 12
    if ap == 'AM' and h == 12: h = 24 if last else 0
    return h * 60 + mi


def dur(s):
    """'1 Hour 30 Mins' / '15/30 min' / '10-15 Mins' -> minutes (the first figure of a range), None if not a duration."""
    if not s or re.search(r'depend|chang', s, re.I):
        return None
    h = re.search(r'(\d+)\s*hour', s, re.I)
    m = re.search(r'(\d+)\s*(?:[-/]\s*\d+\s*)?min', s, re.I)
    return (int(h.group(1)) * 60 if h else 0) + (int(m.group(1)) if m else 0) or None


def nominatim(name, cache):
    if name in cache:
        return cache[name]
    q = urllib.parse.urlencode({'q': f'{name} jetty, Maharashtra', 'format': 'json', 'limit': 1, 'viewbox': '72.4,19.95,73.8,18.55', 'bounded': 1})
    req = urllib.request.Request(f'https://nominatim.openstreetmap.org/search?{q}', headers={'User-Agent': 'mumbai-map-build/1.0'})
    res = json.load(urllib.request.urlopen(req, timeout=30))
    time.sleep(1.1)                                   # Nominatim usage policy: at most one request a second
    cache[name] = [float(res[0]['lon']), float(res[0]['lat']), res[0]['display_name']] if res else None
    return cache[name]


def dist(a, b):
    return math.hypot((a[0] - b[0]) * KX, (a[1] - b[1]) * KY)


def main():
    os.makedirs(RAW, exist_ok=True)
    shutil.copy(SRC, os.path.join(RAW, 'ferries.csv'))
    els = json.load(open(os.path.join(RAW, 'osm.json')))['elements']
    term = {}
    for e in els:
        t = e.get('tags', {})
        if t.get('amenity') == 'ferry_terminal' and t.get('name'):
            if e['type'] == 'node': term[t['name']] = [e['lon'], e['lat']]
            elif e.get('geometry'): g = e['geometry']; term[t['name']] = [sum(p['lon'] for p in g) / len(g), sum(p['lat'] for p in g) / len(g)]
    paths = []
    for e in els:
        if e.get('tags', {}).get('route') == 'ferry' and e['type'] == 'way' and e.get('geometry'):
            paths.append([[p['lon'], p['lat']] for p in e['geometry']])
    cache_path = os.path.join(RAW, 'places.json')
    cache = json.load(open(cache_path)) if os.path.exists(cache_path) else {}

    def place(name, other):
        if name == 'Gateway':
            return term.get(GATEWAY.get(other, ''))
        if name in ALIAS:
            return term.get(ALIAS[name])
        hit = nominatim(re.sub(r'\s*\(.*\)', '', name), cache)
        return hit[:2] if hit else None

    routes, skipped = [], []
    for r in csv.DictReader(open(SRC, encoding='utf-8')):
        a, b = r['from'].strip(), r['to'].strip()
        freq, jt = dur(r['frequency']), dur(r['journey_time'])
        if not freq or not jt:
            skipped.append(f'{a} - {b}: no fixed frequency ({r["frequency"].strip()!r})'); continue
        pa, pb = place(a, b), place(b, a)
        if not pa or not pb:
            skipped.append(f'{a} - {b}: jetty not found'); continue
        if not all(BOUNDS[0] <= p[0] <= BOUNDS[2] and BOUNDS[1] <= p[1] <= BOUNDS[3] for p in (pa, pb)):
            skipped.append(f'{a} - {b}: outside the map'); continue
        line, straight = None, 1
        for p in paths:
            if dist(p[0], pa) < 1500 and dist(p[-1], pb) < 1500: line = [pa] + p + [pb]
            elif dist(p[-1], pa) < 1500 and dist(p[0], pb) < 1500: line = [pa] + p[::-1] + [pb]
            if line: straight = 0; break
        line = line or [pa, pb]
        times = [mins(r['from_first']), mins(r['from_last'], True), mins(r['to_first']), mins(r['to_last'], True)]
        for k in (0, 2):                              # a first sailing at "12.00 AM" (Elephanta's return) means noon
            if times[k] == 0 and times[k + 1] and times[k + 1] > 12 * 60: times[k] = 12 * 60
        for k in (1, 3):                              # a last sailing written before the first one is in the evening
            if times[k] is not None and times[k - 1] is not None and times[k] < times[k - 1]: times[k] += 12 * 60
        if None in times:
            skipped.append(f'{a} - {b}: times unreadable'); continue
        avail = r['availability'].strip()
        routes.append({'a': a, 'b': b, 'f': freq, 'j': jt, 't': times, 's': straight, 'fare': r['fare'].strip(),
                       'monsoon': int('monsoon' in avail.lower()), 'mon': int('monday' in avail.lower()),
                       'c': [[round(x, 5), round(y, 5)] for x, y in line]})
    json.dump(cache, open(cache_path, 'w'), indent=1)
    json.dump({'source': 'ferries.csv (Knowgyan/mumbai-local-trains), OSM jetties and ferry routes', 'routes': routes},
              open(OUT, 'w'), separators=(',', ':'), ensure_ascii=False)
    print(f'{len(routes)} ferry routes ({sum(r["s"] for r in routes)} straight across the water) -> {OUT}')
    for s in skipped: print('  skipped', s)
    for k, v in cache.items(): print('  nominatim', k, '->', v and v[2][:70])


if __name__ == '__main__':
    main()
