"""One-time research: wind at noon on the day of each matched set and the three days before (NCEP reanalysis)."""
import csv, datetime as dt, sys, time
import numpy as np, requests
from netCDF4 import Dataset

D = sys.argv[1]; H = 'https://downloads.psl.noaa.gov/Datasets/'
PATHS = ['ncep.reanalysis/Dailies/surface_gauss/{c}wnd.10m.gauss.{y}.nc', 'ncep.reanalysis.dailyavgs/surface_gauss/{c}wnd.10m.gauss.{y}.nc', 'ncep.reanalysis/Dailies/surface/{c}wnd.sig995.{y}.nc', 'ncep.reanalysis.dailyavgs/surface/{c}wnd.sig995.{y}.nc', 'ncep.reanalysis2.dailyavgs/gaussian_grid/{c}wnd.10m.gauss.{y}.nc', 'ncep.reanalysis2/Dailies/gaussian_grid/{c}wnd.10m.gauss.{y}.nc']
good = None
for p in PATHS:
    try:
        r = requests.head(H + p.format(c='u', y=1999), timeout=40, allow_redirects=True); print(r.status_code, r.headers.get('content-length'), p, flush=True)
        if r.ok and not good: good = p
    except Exception as e: print(repr(e)[:100], p)
if not good: raise SystemExit('no wind file found')
W = {}
for y in range(1996, 2006):
    q = []
    for c in 'uv':
        f = f'/tmp/{c}{y}.nc'
        for k in range(4):
            try: open(f, 'wb').write(requests.get(H + good.format(c=c, y=y), timeout=300).content); d = Dataset(f); break
            except Exception as e: print(y, repr(e)[:80]); time.sleep(10)
        name = [n for n in d.variables if 'wnd' in n][0]; a = d[name]; la, lo = d['lat'][:].data, d['lon'][:].data - 360; i, j = np.where((la > 22) & (la < 33))[0], np.where((lo > -88) & (lo < -74))[0]
        q.append(np.squeeze(np.ma.filled(a[..., i[0]:i[-1] + 1, j[0]:j[-1] + 1], np.nan)))
    W[y] = (q[0], q[1], la[i], lo[j]); print(y, q[0].shape, 'mean speed kt', round(float(np.nanmean(np.hypot(*q))) * 1.944, 1), flush=True)
rows = list(csv.DictReader(open(D + '/sets.csv'))); n = 0
for s in rows:
    d0 = dt.date.fromisoformat(s['date']); r = []
    for k in range(4):
        d = d0 - dt.timedelta(k); w = W.get(d.year)
        if w is None: break
        t = d.timetuple().tm_yday - 1; a, b = np.abs(w[2] - float(s['lat'])).argmin(), np.abs(w[3] - float(s['lon'])).argmin(); r.append((float(w[0][t, a, b]) * 1.944, float(w[1][t, a, b]) * 1.944))
    if len(r) == 4:
        n += 1; m = r[1:]; s.update(wu0=round(r[0][0], 2), wv0=round(r[0][1], 2), wu3=round(np.mean([x[0] for x in m]), 2), wv3=round(np.mean([x[1] for x in m]), 2), ws3=round(np.mean([np.hypot(*x) for x in m]), 2))
cols = []
for s in rows: cols += [k for k in s if k not in cols]
with open(D + '/sets.csv', 'w', newline='') as f: w = csv.DictWriter(f, cols); w.writeheader(); w.writerows(rows)
print('sets with wind', n)
