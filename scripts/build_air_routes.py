#!/usr/bin/env python3
"""Bake the flights that start or end at Navi Mumbai (NMI) into data/air_routes.json: {callsign: route}.

adsbdb.com, which the page asks for all other flights, does not know Navi Mumbai's flights (22 Dec 2026: none of the
day's 149) and still lists some of them at BOM. Virtual Radar Server's standing data (CC0) is corrected daily by
volunteers and does know many. A route has the shape air.js uses: o, on, d, dn (airport code and city), al, no.
Flights that only stop at NMI on the way are left out: one origin and one destination cannot describe them.

    python3 scripts/build_air_routes.py            (uses raw/vrs/*.csv when present)
    python3 scripts/build_air_routes.py --fetch    (download again)
"""
import csv, json, os, sys, urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, 'raw', 'vrs')
OUT = os.path.join(ROOT, 'data', 'air_routes.json')
BASE = 'https://raw.githubusercontent.com/vradarserver/standing-data/main/'
AIRLINES = {'IGO': 'IndiGo', 'AXB': 'Air India Express', 'AKJ': 'Akasa Air', 'AIC': 'Air India', 'GOA': 'FLY91'}
NMI = 'VANM'
TYPOS = {'Naqpur': 'Nagpur'}      # in the source's airport table


def table(path):
    f = os.path.join(RAW, path.replace('/', '_'))
    if '--fetch' in sys.argv or not os.path.exists(f):
        os.makedirs(RAW, exist_ok=True)
        req = urllib.request.Request(BASE + path, headers={'User-Agent': 'mumbai-trains-live-build/1.0'})
        body = urllib.request.urlopen(req, timeout=60).read()
        open(f, 'wb').write(body)
    return list(csv.DictReader(open(f, encoding='utf-8-sig')))


iata = {r['Code']: r['IATA'] for r in table('airlines/schema-01/airlines.csv')}
flights, stops = {}, 0
for al in AIRLINES:
    for r in table(f'routes/schema-01/{al[0]}/{al}-all.csv'):
        legs = r['AirportCodes'].split('-')
        if NMI not in legs:
            continue
        if NMI in (legs[0], legs[-1]):
            flights[r['Callsign']] = (al, r['Number'], legs[0], legs[-1])
        else:
            stops += 1
places = {}
for pre in sorted({code[:2] for f in flights.values() for code in f[2:]}):
    places.update({r['Code']: (r['IATA'], TYPOS.get(r['Location'], r['Location'])) for r in table(f'airports/schema-01/{pre[0]}/{pre}.csv')})
out = {}
for cs, (al, no, o, d) in sorted(flights.items()):
    (oi, on), (di, dn) = places[o], places[d]
    out[cs] = {'o': oi, 'on': on, 'd': di, 'dn': dn, 'al': AIRLINES[al], 'no': iata[al] + no}
json.dump(out, open(OUT, 'w'), separators=(',', ':'), ensure_ascii=False)
print(f'{len(out)} flights at NMI ({sum(r["d"] == "NMI" for r in out.values())} in, {sum(r["o"] == "NMI" for r in out.values())} out), '
      f'{stops} that only stop there left out; {os.path.getsize(OUT) / 1024:.0f} KB')
