"""Fetch RailRadar static timetables into a folder of raw JSON.

Key comes only from the RAILRADAR_KEY environment variable and is never printed or written.
usage: fetch_railradar.py OUT boards CSMT,MMCT ...   |   OUT trains 12951,12137 ...
"""
import json, os, sys, time, urllib.request, urllib.error

BASE = 'https://api.railradar.in/v1'


def get(path):
    req = urllib.request.Request(BASE + path, headers={
        'Authorization': 'Bearer ' + os.environ['RAILRADAR_KEY'], 'User-Agent': 'mumbai-trains-live-bake'})
    try:
        with urllib.request.urlopen(req, timeout=40) as r:
            return r.status, json.loads(r.read())
    except urllib.error.HTTPError as e:
        try:
            body = json.loads(e.read())
        except Exception:
            body = None
        return e.code, body


def main():
    out, mode, items = sys.argv[1], sys.argv[2], sys.argv[3].split(',')
    os.makedirs(out, exist_ok=True)
    for it in items:
        path = f'/stations/{it}/trains' if mode == 'boards' else f'/trains/{it}'
        name = os.path.join(out, f'{mode}_{it}.json')
        if os.path.exists(name):
            continue
        st, body = get(path)
        data = body.get('data') if isinstance(body, dict) else None
        shape = list(data.keys())[:12] if isinstance(data, dict) else type(data).__name__
        print(mode, it, st, shape)
        if st == 200:
            json.dump(body, open(name, 'w'))
        time.sleep(2)


main()
