#!/usr/bin/env python3
"""Long-distance trains of the Mumbai region from an open archive of Indian Railways running records -> raw/ir/trains_*.json,
in the shape build_ld.py reads.

Source: https://huggingface.co/datasets/pjay-in/indian-railways-delays (CC BY 4.0), one parquet file a day with every
train's scheduled and reported times. The ten files up to END give each train's timetable, the weekdays it ran and how
late it usually was. Station positions, the stations between two halts, and the platforms and coach orders of a few trains
come from RailRadar's static timetable (raw/railradar). An assigned platform (platformGuess) only decides which track the
train is drawn on; it is never shown.

    raw/city/venv/bin/python scripts/fetch_ir.py        (needs duckdb; downloads what is missing)
"""
import collections, datetime as dt, glob, heapq, json, math, os, statistics, urllib.request
import duckdb

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
IR, RR = os.path.join(ROOT, 'raw/ir'), os.path.join(ROOT, 'raw/railradar')
END, DAYS = dt.date(2026, 12, 22), 10
URL = 'https://huggingface.co/datasets/pjay-in/indian-railways-delays/resolve/main/data/{:%Y/%m/%Y-%m-%d}.parquet'
BOX = (72.74, 18.84, 73.52, 19.78)                           # as in build_ld.py
TYPE = {'RAJ': 'Rajdhani Express', 'SHT': 'Shatabdi Express', 'VNDB': 'Vande Bharat Express', 'VNDS': 'Vande Bharat Express', 'DRNT': 'Duronto Express',
        'TEJ': 'Tejas Express', 'GBR': 'Garib Rath Express', 'JSH': 'Jan Shatabdi Express', 'AMTB': 'Amrit Bharat Express', 'HMS': 'Humsafar Express',
        'SUF': 'Superfast', 'MEX': 'Mail/Express', 'PAS': 'Passenger', 'MEMU': 'Passenger', 'TOD': 'Special'}
PREMIUM = ('RAJ', 'SHT', 'VNDB', 'VNDS', 'DRNT', 'TEJ', 'GBR', 'JSH', 'AMTB', 'HMS')
# platforms long-distance trains use at the ends of the line (locals have their own at CSMT, Dadar and Mumbai Central)
ENDS = {'CSMT': range(8, 19), 'LTT': (1, 3, 4, 5), 'BVI': (6, 7, 8), 'BDTS': range(1, 8), 'MMCT': range(1, 6), 'DR': (9, 10, 11, 12, 13, 14), 'PNVL': (5, 6, 7), 'KYN': (4, 5, 6, 7)}
# stations far from Mumbai that none of RailRadar's trains name; a code not listed here is shown as it is
CITY = dict(x.split(':') for x in '''AGTL:Agartala,AMI:Amravati,APDJ:Alipurduar,ASN:Asansol,ASR:Amritsar,AYC:Ayodhya,BBS:Bhubaneswar,BE:Bareilly,BGKT:Jodhpur Bhagat Ki Kothi,BGP:Bhagalpur,BHUJ:Bhuj,BIDR:Bidar,BJU:Barauni,BKN:Bikaner,BME:Barmer,BNW:Bhiwani,BPQ:Balharshah,BUI:Ballia,BVC:Bhavnagar,CBE:Coimbatore,CDG:Chandigarh,CHZ:Charlapalli,COA:Kakinada,CPA:Kanpur Anwarganj,DBRG:Dibrugarh,DHI:Dhule,DHN:Dhanbad,EKNR:Ekta Nagar,ERS:Ernakulam,GAYA:Gaya,GCT:Ghazipur City,GHY:Guwahati,GIMB:Gandhidham,GODA:Godda,HMH:Hanumangarh,HPT:Hosapete,HSR:Hisar,HTE:Hatia,HYB:Hyderabad,INDB:Indore,JAT:Jammu Tawi,JSM:Jaisalmer,JU:Jodhpur,JYG:Jaynagar,KGM:Kathgodam,KIK:Karaikal,KOP:Kolhapur,KYQ:Kamakhya,LJN:Lucknow,LKO:Lucknow,LUR:Latur,MAS:Chennai Central,MHV:Mahuva,MRJ:Miraj,MS:Chennai Egmore,MYS:Mysuru,NDB:Nandurbar,NED:Nanded,OKHA:Okha,PBR:Porbandar,PDY:Puducherry,PNBE:Patna,PPTA:Patliputra,PURI:Puri,REWA:Rewa,RMR:Ramnagar,RNC:Ranchi,RXL:Raxaul,SBC:Bengaluru,SC:Secunderabad,SGNR:Sri Ganganagar,SHC:Saharsa,SHM:Shalimar,SLN:Sultanpur,SMVB:Bengaluru SMVT,SNSI:Shirdi,STR:Satara,STP:Sitapur,SFG:Subedarganj,SVDK:Katra,TN:Thoothukudi,TPJ:Tiruchchirappalli,TVC:Thiruvananthapuram,TVCN:Thiruvananthapuram North,UBL:Hubballi,UDZ:Udaipur,VDG:Vadnagar,VRL:Veraval,VSG:Vasco da Gama,VSKP:Visakhapatnam,YNRK:Rishikesh,YPR:Yesvantpur'''.split(','))
NAME_WORDS = {'EXP', 'MAIL', 'SF', 'RANI', 'DN', 'UP'}
VD = {'JCNR': 'Juchandra', 'KARD': 'Kaman Road', 'KHBV': 'Kharbao', 'BIRD': 'Bhiwandi Road'}   # Vasai Road to Kopar
WD = ('mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun')


def known():
    """Stations, which ones are neighbours, and the platforms and coaches RailRadar gives."""
    st, near, known_pf, coach, pf_at = {}, collections.defaultdict(dict), {}, {}, collections.defaultdict(collections.Counter)
    for f in glob.glob(f'{RR}/trains_*.json'):
        d = json.load(open(f))['data']; r = d['route']; coach[d['train']['number']] = d['train'].get('coachPosition')
        for i, s in enumerate(r):
            c = s['station']; st[c['code']] = c
            if s.get('platform') and s['isHalt']:
                known_pf[d['train']['number'], c['code']] = s['platform']
                if 0 < i < len(r) - 1: pf_at[c['code'], c['lat'] < r[i + 1]['station']['lat']][s['platform']] += 1
        for a, b in zip(r, r[1:]):
            a, b = a['station'], b['station']; near[a['code']][b['code']] = near[b['code']][a['code']] = km(a, b)
    near['PNVL']['KJT'] = near['KJT']['PNVL'] = km(st['PNVL'], st['KJT'])      # the direct line, on none of those trains' routes
    # the Vasai Road - Diva line, on none of them either: its stations from the suburban timetable
    vd = {x['name']: x for x in json.load(open(os.path.join(ROOT, 'data/network.json')))['stations'] if 'VD' in x['lines']}
    for code, name in VD.items():
        x = vd[name]; st[code] = dict(code=code, name=name, lat=x['lat'], lng=x['lon'])
    line = ['BSR', *VD, 'KOPR']
    for a, b in zip(line, line[1:]): near[a][b] = near[b][a] = km(st[a], st[b])
    return st, near, known_pf, coach, pf_at


def named(raw, codes, other):
    """'PUSHPAK EXPRESS' -> 'Pushpak Express'; a name made of station codes ('LTT GKP EXPRESS') -> the city at the far end."""
    import re
    w = re.sub(r'\bEXPRES?\b|\bEXP\b', 'EXPRESS', raw.replace('ANTODAYA', 'ANTYODAYA').replace('ANTYODAY ', 'ANTYODAYA ').replace('GUJRAT', 'GUJARAT').replace('JANANESWARI', 'JNANESHWARI').replace('TRIVANDRAM', 'TRIVANDRUM').replace('KRANTHI', 'KRANTI')).split()
    if any(x in codes or x in CITY or '-' in x or (len(x) <= 4 and x not in NAME_WORDS) for x in w): return f'{other} Express'
    return ' '.join(x if x == 'SF' else x.capitalize() for x in w).replace(' SF Express', ' Express')


def km(a, b): return math.hypot((a['lng'] - b['lng']) * 105.2, (a['lat'] - b['lat']) * 110.5)


def between(near, a, b):
    """The stations from a to b along the line, by shortest distance."""
    dist, prev, pq = {a: 0}, {}, [(0, a)]
    while pq:
        d, u = heapq.heappop(pq)
        if u == b:
            p = [b]
            while p[-1] != a: p.append(prev[p[-1]])
            return p[::-1]
        if d > dist[u]: continue
        for v, w in near[u].items():
            if d + w < dist.get(v, 1e9): dist[v], prev[v] = d + w, u; heapq.heappush(pq, (d + w, v))
    return None


def main():
    os.makedirs(IR, exist_ok=True)
    for k in range(DAYS):
        day = END - dt.timedelta(k); f = f'{IR}/{day:%d}.parquet'
        if not os.path.exists(f):
            b = urllib.request.urlopen(URL.format(day), timeout=60).read(); open(f, 'wb').write(b)
    st, near, known_pf, coach, pf_at = known()
    inbox = {c for c, s in st.items() if BOX[0] < s['lng'] < BOX[2] and BOX[1] < s['lat'] < BOX[3]}
    # Vasai Road - Diva - Panvel MEMUs are already in the suburban timetable
    net = json.load(open(os.path.join(ROOT, 'data/network.json'))); have = set()
    for f in glob.glob(os.path.join(ROOT, 'data/trips*.json')) + [os.path.join(ROOT, 'data/timetable.json')]:
        if os.path.exists(f): have |= {t[2] for t in json.load(open(f)).get('trips', []) if t[0] == 'VD'}
    db = duckdb.connect(); db.sql("set timezone='Asia/Kolkata'")
    rows = db.sql(f"""select train_number, start_date, seq, station_code, any_value(train_name), any_value(category), any_value(status),
        any_value(scheduled_arrival)::timestamp, any_value(scheduled_departure)::timestamp,
        any_value(case when arrival_reported then arrival_delay_min end), any_value(case when departure_reported then departure_delay_min end)
        from '{IR}/*.parquet' where category != 'SUB' and train_number in (select distinct train_number from '{IR}/*.parquet' where station_code in {tuple(sorted(inbox))})
        group by 1, 2, 3, 4 order by 1, 2, 3""").fetchall()
    runs = collections.defaultdict(lambda: collections.defaultdict(list))
    for r in rows: runs[r[0]][r[1]].append(r)
    for f in glob.glob(f'{IR}/trains_*.json'): os.remove(f)
    skipped, out = collections.Counter(), []
    for no, byday in runs.items():
        if no in have: skipped['already in the suburban timetable'] += 1; continue
        good = {d: r for d, r in byday.items() if 'CANCEL' not in (r[0][6] or '').upper()}
        if not good: skipped['cancelled throughout'] += 1; continue
        pattern = collections.Counter(tuple(x[3] for x in r) for r in good.values()).most_common(1)[0][0]
        ref = max(d for d, r in good.items() if tuple(x[3] for x in r) == pattern); r = good[ref]
        midnight = dt.datetime.combine(ref, dt.time())
        t = lambda v: None if v is None else int((v - midnight).total_seconds())
        halts = [(x[3], t(x[7]), t(x[8])) for x in r]
        ix = [i for i, h in enumerate(halts) if h[0] in inbox]
        if not ix: continue
        # from the halt before the map to the halt after it, with the stations it runs through
        lo, hi = max(0, ix[0] - 1), min(len(halts) - 1, ix[-1] + 1); route, ok = [], True
        while lo < ix[0] and halts[lo][0] not in st: lo -= 1
        while hi > ix[-1] and hi < len(halts) and halts[hi][0] not in st: hi += 1
        if lo < 0 or hi >= len(halts): skipped['next halt unknown'] += 1; continue
        chain = [h for i, h in enumerate(halts[lo:hi + 1]) if h[0] in st]
        stop = lambda h, first, last: dict(station=st[h[0]], isHalt=True, arr=h[1], dep=h[2], platform=known_pf.get((no, h[0])))
        for a, b in zip(chain, chain[1:]):
            p = between(near, a[0], b[0]); crow = km(st[a[0]], st[b[0]])
            if not p: ok = False; break
            legs = [km(st[x], st[y]) for x, y in zip(p, p[1:])]
            if sum(legs) > 1.6 * crow + 8: ok = False; break
            route.append(stop(a, 0, 0)); t0, t1 = a[2] if a[2] is not None else a[1], b[1] if b[1] is not None else b[2]; run = 0
            for c, L in zip(p[1:-1], legs):
                run += L; at = round(t0 + (t1 - t0) * run / sum(legs)); route.append(dict(station=st[c], isHalt=False, arr=at, dep=at, platform=None))
        if not ok: skipped['no line known between two halts'] += 1; continue
        route.append(stop(chain[-1], 0, 0))
        inside = [s for s in route if s['station']['code'] in inbox]
        if len(inside) < 2: skipped['one station only'] += 1; continue
        first = inside[0]; shift = (first['dep'] if first['dep'] is not None else first['arr']) // 86400    # the day it reaches the map
        for s in route:
            for k, K in (('arr', 'arrival'), ('dep', 'departure')):
                v = s.pop(k)
                if v is not None: v -= shift * 86400; s[K] = f'{v % 86400 // 3600:02d}:{v % 3600 // 60:02d}'; s[K + 'Day'] = v // 86400 + 1
        days = sorted({(d + dt.timedelta(shift)).weekday() for d in good})
        starts, ends = halts[0][0] == inside[0]['station']['code'], halts[-1][0] == inside[-1]['station']['code']
        if not starts: route.insert(0, dict(station=dict(code='X', name='', lat=0, lng=0), isHalt=False))       # build_ld.py: a route that starts here starts parked
        codes = {s['station']['code'] for s in inside if s['isHalt']}
        late = [x[9] if x[9] is not None else x[10] for q in good.values() for x in q if x[3] in codes and (x[9] is not None or x[10] is not None)]
        ends_in = halts[-1][0] in inbox and halts[0][0] not in inbox; dest = halts[-1][0]; origin = halts[0][0]; city = lambda c: (st[c]['name'] if c in st else CITY.get(c, c)).removesuffix(' Jn'); far = city(origin if ends_in else dest)
        ttype = TYPE.get(r[0][5], 'Mail/Express')
        out.append({'data': {'train': {'number': no, 'name': f'{far} {ttype}' if r[0][5] in PREMIUM else named(r[0][4], st, far), 'type': ttype, 'runDays': [WD[d] for d in days], 'coachPosition': coach.get(no) or None,
            'dayOffset': shift, 'origin': {'name': city(origin)}, 'destination': {'name': city(dest)}, 'late': [round(statistics.median(late)), len(good)] if len(late) >= 3 else None}, 'route': route, 'starts': starts, 'ends': ends}})
    # a platform each at the ends of the line, for drawing: the first one free
    busy = collections.defaultdict(list)
    secs = lambda s, k: (s[k + 'Day'] - 1) * 86400 + int(s[k][:2]) * 3600 + int(s[k][3:]) * 60
    jobs = []
    for o in out:
        d = o['data']; ins = [s for s in d['route'] if s['station']['code'] in inbox]
        if d['starts']: t = secs(ins[0], 'departure'); jobs.append((t % 86400 - 1500, t % 86400 + 240, ins[0], d))
        if d['ends']: t = secs(ins[-1], 'arrival'); jobs.append((t % 86400 - 120, t % 86400 + 900, ins[-1], d))
        for s in ins[1:]:
            if s['isHalt'] and not s.get('platform') and s is not ins[-1]:
                nx = d['route'][d['route'].index(s) + 1]['station']; c = pf_at.get((s['station']['code'], s['station']['lat'] < nx['lat']))
                if c: s['platformGuess'] = c.most_common(1)[0][0]
    clash = 0
    for a, b, s, d in sorted(jobs, key=lambda j: (not j[2].get('platform'), j[0])):
        code = s['station']['code']; pf = s.get('platform')
        if not pf and code in ENDS:
            wd = set(d['train']['runDays']); hit = lambda p: sum(1 for x, y, w in busy[code, str(p)] if x < b and a < y and w & wd)
            pf = str(min(ENDS[code], key=hit)); clash += hit(pf) > 0; s['platformGuess'] = pf
        elif (code, pf) == ('LTT', '2'): s['platformGuess'] = '3'                        # no way out of platform 2 in the track data
        if pf: busy[code, pf].append((a, b, set(d['train']['runDays'])))
    for o in out: json.dump(o, open(f"{IR}/trains_{o['data']['train']['number']}.json", 'w'), ensure_ascii=False)
    print(len(out), 'trains;', dict(skipped), '; terminus platforms shared:', clash)


main()
