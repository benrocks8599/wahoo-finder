"""One-time research: Florida boat trips from NOAA's public recreational survey (MRIP), with and without wahoo.

Writes one row per interviewed angler trip: date, county, how far out, target, hours, and which offshore fish were caught.
No angler details are in the public files or kept here.
"""
import csv, io, re, sys, time, zipfile
from collections import Counter, defaultdict
import requests

OUT = sys.argv[1]; B = 'https://www.st.nmfs.noaa.gov/st1/recreational/MRIP_Survey_Data/CSV/ps_%s_csv.zip'
SETS = ['1990_1994', '1995_1999', '2000_2004', '2005_2009', '2010_2014', '2015_2019', '2020', '2021', '2022', '2023', '2024', '2025', '2026_preliminary']
FISH = {'WAHOO': 'wahoo', 'DOLPHIN': 'mahi', 'BLACKFIN TUNA': 'blackfin', 'SKIPJACK TUNA': 'skipjack', 'LITTLE TUNNY': 'tunny', 'YELLOWFIN TUNA': 'yellowfin', 'KING MACKEREL': 'king', 'SAILFISH': 'sail'}
rows, shown = [], False


def table(z, name):
    with z.open(name) as f:
        for r in csv.DictReader(io.TextIOWrapper(f, 'latin-1')): yield {k.lower(): v for k, v in r.items() if k}


for s in SETS:
    for k in range(5):
        try: z = zipfile.ZipFile(io.BytesIO(requests.get(B % s, timeout=300).content)); break
        except Exception as e: print(s, repr(e)[:80]); time.sleep(10)
    else: continue
    names = z.namelist(); trips = [n for n in names if re.search(r'trip_\d+', n, re.I)]; got = defaultdict(dict); n = 0
    for c in [n_ for n_ in names if re.search(r'catch_\d+', n_, re.I)]:
        for r in table(z, c):
            if r.get('st') not in ('12', '12.0'): continue
            f = FISH.get((r.get('common') or '').strip().upper())
            if f: got[r['id_code']][f] = got[r['id_code']].get(f, 0) + float(r.get('claim_unadj') or r.get('claim') or 0) + float(r.get('harvest_unadj') or r.get('harvest') or 0) + float(r.get('release_unadj') or r.get('release') or 0) or 1
    for t in trips:
        for r in table(z, t):
            if not shown: print('TRIP COLUMNS', list(r)); shown = True
            if r.get('st') not in ('12', '12.0'): continue
            i = r['id_code']; m = (r.get('mode_fx') or '').split('.')[0]
            if m not in ('4', '5', '6', '7'): continue
            d = i[5:13]; g = got.get(i, {}); n += 1
            rows.append(dict(id=len(rows), boat=(r.get('leader') or i), date=f'{d[:4]}-{d[4:6]}-{d[6:]}', year=r.get('year'), wave=r.get('wave'), month=r.get('month', ''), cnty=r.get('cnty'), sub=r.get('sub_reg'), mode=m, area_x=r.get('area_x'), area=r.get('area'), gear=r.get('gear'), prim1=r.get('prim1_common') or r.get('prim1'), prim2=r.get('prim2_common') or r.get('prim2'), hrsf=r.get('hrsf'), imp=r.get('imp_rec', ''), **{f: g.get(f, 0) for f in FISH.values()}))
    print(s, len(trips), 'waves', n, 'FL boat trips, wahoo on', sum(r['wahoo'] > 0 for r in rows[-n:] if n), flush=True)
# boats are what fished, anglers on one boat are not separate tries
key, ids = {}, 0
for r in rows: r['boat'] = key.setdefault(r['boat'], len(key))
with open(OUT + '/trips.csv', 'w', newline='') as f: w = csv.DictWriter(f, rows[0]); w.writeheader(); w.writerows(rows)
W = [r for r in rows if r['wahoo'] > 0]
print('trips', len(rows), 'boats', len(key), 'wahoo trips', len(W), 'wahoo boats', len({r['boat'] for r in W}))
for c in ('area_x', 'area', 'mode', 'cnty', 'gear', 'prim1', 'imp'): print(c, Counter(r[c] for r in W).most_common(12))
print('targeting wahoo', sum('WAHOO' in ((r['prim1'] or '') + (r['prim2'] or '')).upper() for r in rows)); print('dates', rows[0]['date'], rows[-1]['date'], W[:2])
