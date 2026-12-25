"""One-time research: match NOAA longline sets off Florida (1994-2005, via OBIS) with ocean conditions that day.

Conditions come from the Navy HYCOM reanalysis (temperature at depth, sea height, currents), NCEP winds and
NASA MUR surface temperature. Writes one row per set to sets.csv. The same kinds of data feed the live app.
"""
import csv, datetime as dt, io, json, os, re, sys, time, traceback
from concurrent.futures import ThreadPoolExecutor
import numpy as np, requests
from PIL import Image
from netCDF4 import Dataset

OUT = sys.argv[1]; os.makedirs(OUT, exist_ok=True)
S = requests.Session(); T0 = time.time()
TDS = 'https://tds.hycom.org/thredds/dodsC/'


def log(*a): print(f'[{time.time() - T0:6.0f}s]', *a, flush=True)


def get(u, n=4, **k):
    for i in range(n):
        try:
            r = S.get(u, timeout=90, **k)
            if r.ok: return r
        except requests.RequestException: pass
        time.sleep(3 * (i + 1))
    raise RuntimeError(u[:120])


# ---- what the live forecast looks like, for the daily job
for name in ('FMRC_ESPC-D-V02_t3z/FMRC_ESPC-D-V02_t3z_best.ncd', 'FMRC_ESPC-D-V02_ssh/FMRC_ESPC-D-V02_ssh_best.ncd', 'FMRC_ESPC-D-V02_u3z/FMRC_ESPC-D-V02_u3z_best.ncd'):
    try:
        t = time.time(); d = Dataset(TDS + name); v = d['time']
        log('LIVE', name, {k: len(x) for k, x in d.dimensions.items()}, v.units, float(v[0]), float(v[-1]), list(d.variables), 'lat', d['lat'][:2], 'lon', d['lon'][:2], round(time.time() - t, 1), 's'); d.close()
    except Exception as e: log('LIVE FAIL', name, repr(e)[:200])

# ---- catches
occ, after = [], None
base = 'https://api.obis.org/v3/occurrence?datasetid=0ca901d4-bdc3-4136-8a66-6028f4c3ba40&startdate=1994-01-01&enddate=2005-12-31&fields=id,scientificName,decimalLatitude,decimalLongitude,eventDate&size=5000&geometry=POLYGON((-85 24,-77 24,-77 31.5,-85 31.5,-85 24))'
while True:
    j = get(base + (f'&after={after}' if after else '')).json()['results']
    if not j: break
    occ += j; after = j[-1]['id']
sets = {}
for o in occ:
    k = (o['eventDate'][:10], o['decimalLatitude'], o['decimalLongitude'])
    s = sets.setdefault(k, dict(date=k[0], lat=k[1], lon=k[2], wahoo=0))
    s['wahoo'] |= 'Acanthocybium' in o['scientificName']
sets = [dict(s, wahoo=int(s['wahoo'])) for s in sets.values()]
byday = {}
for s in sets: byday.setdefault(s['date'], []).append(s)
log('sets', len(sets), 'wahoo', sum(s['wahoo'] for s in sets), 'days', len(byday))

# ---- ocean model
LA, LO = (23.0, 32.5), (-86.0, -76.0)
CACHE = {}; META = {}


def ds(year):
    c = CACHE
    if year not in c:
        for x in c.values():
            try: x.close()
            except Exception: pass
        c.clear(); c[year] = Dataset(f'{TDS}GLBv0.08/expt_53.X/data/{year}')
    return c[year]


def meta(year):
    if year not in META:
        d = Dataset(f'{TDS}GLBv0.08/expt_53.X/data/{year}'); lat, lon = d['lat'][:].data, d['lon'][:].data
        lon180 = np.where(lon > 180, lon - 360, lon)
        y = np.where((lat >= LA[0]) & (lat <= LA[1]))[0]; x = np.where((lon180 >= LO[0]) & (lon180 <= LO[1]))[0]
        META[year] = dict(t=d['time'][:].data, y=slice(y[0], y[-1] + 1), x=slice(x[0], x[-1] + 1), lat=lat[y], lon=lon180[x], dep=d['depth'][:].data)
        log(year, d['time'].units, len(META[year]['t']), len(y), len(x), 'depths', META[year]['dep'][1:23:3]); d.close()
    return META[year]


def fill(m): return np.ma.filled(m.astype(np.float32), np.nan)


def ocean(day):
    y = int(day[:4]); m = META[y]
    h = (dt.datetime.fromisoformat(day + 'T18:00') - dt.datetime(2000, 1, 1)).total_seconds() / 3600
    i = int(np.abs(m['t'] - h).argmin())
    if abs(m['t'][i] - h) > 13: return
    for k in range(4):
        try:
            d = ds(y); T = fill(d['water_temp'][i, 1:23:3, m['y'], m['x']]); h_ = fill(d['surf_el'][i, m['y'], m['x']]); u = fill(d['water_u'][i, 0, m['y'], m['x']]); v = fill(d['water_v'][i, 0, m['y'], m['x']]); break
        except Exception:
            CACHE.clear(); time.sleep(4 * (k + 1))
    else: return
    lat, lon, dep = m['lat'], m['lon'], m['dep'][1:23:3]
    ky, kx = 60 * (lat[1] - lat[0]), 60 * (lon[1] - lon[0]) * np.cos(np.radians(lat))[:, None]        # nm per cell
    g = lambda a: (np.gradient(a, axis=0) / ky, np.gradient(a, axis=1) / kx)
    uk, vk = u * 1.944, v * 1.944; spd = np.hypot(uk, vk); hy, hx = g(h_ * 100); sy, sx = g(spd); uy, ux = g(uk); vy, vx = g(vk)
    f = 2 * 7.292e-5 * np.sin(np.radians(lat))[:, None]
    F = dict(ssh=h_ * 100 - np.nanmean(h_) * 100, sshg=np.hypot(hy, hx), spd=spd, shear=np.hypot(sy, sx), conv=-(ux + vy), vort=(vx - uy) * (.5144 / 1852) / f)
    for s in byday[day]:
        a, b = int(np.abs(lat - s['lat']).argmin()), int(np.abs(lon - s['lon']).argmin()); w = (slice(max(0, a - 1), a + 2), slice(max(0, b - 1), b + 2))
        for n, q in F.items(): s[n] = float(np.nanmean(q[w])) if np.isfinite(q[w]).any() else ''
        p = T[:, a, b] * 1.8 + 32
        for z, q in zip((2, 8, 15, 30, 45, 70, 100, 200), p): s[f't{z}'] = round(float(q), 2) if np.isfinite(q) else ''
        big = conv_mean = F['conv'][max(0, a - 3):a + 4, max(0, b - 3):b + 4]; s['conv3'] = float(np.nanmean(big)) if np.isfinite(big).any() else ''


for y in sorted({d[:4] for d in byday}): meta(int(y))
done = [0]


def run(day):                       # in a worker process: the netCDF library is not thread safe
    try: ocean(day)
    except Exception: traceback.print_exc()
    return day, byday[day]


import multiprocessing as mp
with mp.get_context('fork').Pool(8) as pool:
    for day, rows in pool.imap_unordered(run, sorted(byday), chunksize=25):
        for s, q in zip(byday[day], rows): s.update(q)
        done[0] += 1
        if done[0] % 200 == 0: log('ocean days', done[0], '/', len(byday))
log('with ocean', sum('spd' in s for s in sets))

# ---- wind over the days before
W = {}
for y in range(1993, 2006):
    try:
        q = {}
        for c in 'uv':
            p = f'/tmp/{c}{y}.nc'; open(p, 'wb').write(get(f'https://downloads.psl.noaa.gov/Datasets/ncep.reanalysis/Dailies/surface_gauss/{c}wnd.10m.gauss.{y}.nc').content)
            d = Dataset(p); la, lo = d['lat'][:].data, d['lon'][:].data - 360; q[c] = d[f'{c}wnd'][:].data[:, (la > 22) & (la < 33)][:, :, (lo > -88) & (lo < -74)]
        W[y] = (q['u'], q['v'], la[(la > 22) & (la < 33)], lo[(lo > -88) & (lo < -74)])
    except Exception as e: log('wind', y, repr(e)[:120])
log('wind years', sorted(W))
for s in sets:
    d0 = dt.date.fromisoformat(s['date']); r = []
    for k in range(4):
        d = d0 - dt.timedelta(k); w = W.get(d.year)
        if w is None: break
        n = d.timetuple().tm_yday - 1; a, b = np.abs(w[2] - s['lat']).argmin(), np.abs(w[3] - s['lon']).argmin(); r.append((float(w[0][n, a, b]) * 1.944, float(w[1][n, a, b]) * 1.944))
    if len(r) == 4: s.update(wu0=r[0][0], wv0=r[0][1], wu3=np.mean([x[0] for x in r[1:]]), wv3=np.mean([x[1] for x in r[1:]]), ws3=np.mean([np.hypot(*x) for x in r[1:]]))

# ---- how long a temperature edge has held (2002 on)
cm = {}
for e in re.findall(r'<ColorMapEntry[^>]*>', get('https://gibs.earthdata.nasa.gov/colormaps/v1.3/GHRSST_Sea_Surface_Temperature.xml').text):
    c, v = re.search(r'rgb="(\d+),(\d+),(\d+)"', e), re.search(r' value="[\[(]([^,\])]+)(?:,([^\])]+))?', e)
    if 'transparent="true"' in e or not c or not v: continue
    try: a, b = float(v[1]), float(v[2] or v[1])
    except ValueError: continue
    if np.isfinite(a + b): cm[int(c[1]) << 16 | int(c[2]) << 8 | int(c[3])] = (a + b) / 2 * 1.8 + 32
keys = np.array(sorted(cm)); vals = np.array([cm[k] for k in keys])


def sst(day):
    for k in range(4):
        try:
            im = np.array(Image.open(io.BytesIO(get(f'https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi?SERVICE=WMS&REQUEST=GetMap&VERSION=1.3.0&LAYERS=GHRSST_L4_MUR_Sea_Surface_Temperature&CRS=EPSG:4326&BBOX=23.5,-85.5,32,-76.5&WIDTH=450&HEIGHT=425&FORMAT=image/png&TRANSPARENT=true&TIME={day}').content)).convert('RGBA')).astype(np.int64); break
        except Exception: time.sleep(3)
    else: return None
    k = im[..., 0] << 16 | im[..., 1] << 8 | im[..., 2]; i = np.clip(np.searchsorted(keys, k), 0, len(keys) - 1)
    return np.where((keys[i] == k) & (im[..., 3] > 127), vals[i], np.nan)


need = {}
for s in sets:
    if s['date'] >= '2002-06-10':
        for k in (0, 1, 2, 3, 5, 7): need.setdefault(str(dt.date.fromisoformat(s['date']) - dt.timedelta(k)), []).append((s, k))


def edge(day):
    g = sst(day)
    if g is None: return
    for s, k in need[day]:
        y, x = int((32 - s['lat']) / 8.5 * 425), int((s['lon'] + 85.5) / 9 * 450); v = g[max(0, y - 5):y + 6, max(0, x - 5):x + 6]; v = v[np.isfinite(v)]
        if v.size > 12: s[f'e{k}'] = round(float(np.percentile(v, 90) - np.percentile(v, 10)), 3); s[f's{k}'] = round(float(np.median(v)), 2)


with ThreadPoolExecutor(8) as ex: list(ex.map(edge, sorted(need)))
log('with edges', sum('e0' in s for s in sets))
cols = []
for s in sets:
    for k in s:
        if k not in cols: cols.append(k)
with open(OUT + '/sets.csv', 'w', newline='') as fh:
    w = csv.DictWriter(fh, cols); w.writeheader(); w.writerows([{k: round(v, 5) if isinstance(v, float) else v for k, v in s.items()} for s in sets])
# bottom depth for drop-offs
r = get('https://gis.ngdc.noaa.gov/arcgis/rest/services/DEM_mosaics/DEM_all/ImageServer/exportImage', params=dict(bbox='-85.5,23.5,-76.5,32', bboxSR=4326, imageSR=4326, size='900,850', format='tiff', pixelType='F32', interpolation='RSP_BilinearInterpolation', f='image'))
np.savez_compressed(OUT + '/depth.npz', z=np.array(Image.open(io.BytesIO(r.content)), dtype=np.float32).astype(np.int16))
log('done')
