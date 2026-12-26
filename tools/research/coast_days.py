"""One-time research: daily sea temperature (NOAA OISST), pressure and wind (ERA5 via Open-Meteo) off nine Florida coasts, 1990-2026."""
import csv, io, sys, time
from concurrent.futures import ThreadPoolExecutor
import requests
P = {'jax': (30.2, -80.3), 'volusia': (29.1, -80.2), 'brevard': (28.3, -80.0), 'treasure': (27.4, -79.95), 'palm': (26.7, -79.9), 'broward': (26.1, -79.95), 'dade': (25.6, -80.0), 'keys': (24.5, -81.4), 'panhandle': (29.9, -86.8), 'gulf': (26.0, -83.0)}
def get(u, **k):
    for i in range(6):
        try:
            r = requests.get(u, timeout=240, **k)
            if r.ok: return r
            print(r.status_code, r.text[:120].replace('\n', ' '))
        except Exception as e: print(repr(e)[:100])
        time.sleep(20 * (i + 1))
out = {}
def coast(n):
    a, o = P[n]
    for y0, y1 in ((1990, 2001), (2002, 2013), (2014, 2026)):
        e = '2026-10-31' if y1 == 2026 else f'{y1}-12-31'
        for b in ('https://coastwatch.pfeg.noaa.gov/erddap', 'https://www.ncei.noaa.gov/erddap'):
            ds = 'ncdcOisst21Agg_LonPM180' if 'pfeg' in b else 'ncdc_oisst_v2_avhrr_by_time_zlev_lat_lon'
            lon = o if 'pfeg' in b else o + 360
            r = get(f'{b}/griddap/{ds}.csv?sst%5B({y0}-01-01T12:00:00Z):1:({e}T12:00:00Z)%5D%5B(0.0)%5D%5B({a})%5D%5B({lon})%5D')
            if r is not None:
                for row in list(csv.reader(io.StringIO(r.text)))[2:]: out.setdefault((n, row[0][:10]), {})['sst'] = row[-1]
                break
        r = get('https://archive-api.open-meteo.com/v1/archive', params=dict(latitude=a, longitude=o, start_date=f'{y0}-01-01', end_date=e, daily='pressure_msl_mean,wind_speed_10m_mean,wind_direction_10m_dominant,cloud_cover_mean', wind_speed_unit='kn', timezone='America/New_York'))
        if r is not None:
            j = r.json()['daily']
            for i, d in enumerate(j['time']): out.setdefault((n, d), {}).update(press=j['pressure_msl_mean'][i], wind=j['wind_speed_10m_mean'][i], dir=j['wind_direction_10m_dominant'][i], cloud=j['cloud_cover_mean'][i])
        time.sleep(5)
    print(n, sum('sst' in v for k, v in list(out.items()) if k[0] == n), sum('press' in v for k, v in list(out.items()) if k[0] == n), flush=True)
with ThreadPoolExecutor(5) as ex: list(ex.map(coast, P))
with open(sys.argv[1] + '/days.csv', 'w', newline='') as f:
    w = csv.DictWriter(f, ['coast', 'date', 'sst', 'press', 'wind', 'dir', 'cloud']); w.writeheader()
    for (n, d), v in sorted(out.items()): w.writerow(dict(coast=n, date=d, **v))
