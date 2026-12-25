"""Builds the data files the phone app reads: weedlines (daily) and bottom structure (weekly)."""
import io, json, os, sys, time
import numpy as np, requests
from PIL import Image
from scipy import ndimage as nd

OUT = sys.argv[1]
LAT0, LAT1, LON0, LON1 = 24.3, 31.0, -84.5, -78.9          # same box as the app's map
W, H = 374, 450                                            # the app's scoring grid
AOML = 'https://cwcgom.aoml.noaa.gov/erddap/griddap/noaa_aoml_atlantic_oceanwatch_AFAI_1D'
UA = {'User-Agent': 'wahoo-finder data job (github.com/benrocks8599/wahoo-finder)'}


def get(url, tries=4, **kw):
    for k in range(tries):
        try:
            r = requests.get(url, headers=UA, timeout=120, **kw)
            if r.ok:
                return r
            print('  ', r.status_code, url[:110])
        except requests.RequestException as e:
            print('  ', type(e).__name__, url[:110])
        time.sleep(5 * (k + 1))
    raise RuntimeError('no answer from ' + url[:80])


def day(t):
    rows = get(f'{AOML}.csv0?AFAI[({t}):1:({t})][({LAT0}):1:({LAT1})][({LON0}):1:({LON1})]', tries=3).text.split('\n')
    a = np.array([[float(x or 'nan') for x in r.split(',')[1:]] for r in rows if r])
    lat, lon = np.unique(a[:, 0]), np.unique(a[:, 1])
    g = np.full((len(lat), len(lon)), np.nan, np.float32)
    g[np.searchsorted(lat, a[:, 0]), np.searchsorted(lon, a[:, 1])] = a[:, 2]
    return lat, lon, g


def sample(dates, name):
    d = {}
    for t in dates:
        lat, lon, g = day(t + 'T12:00:00Z'); d[t] = g
        print(t, 'seen %.0f%%' % (100 * np.isfinite(g).mean()))
    np.savez_compressed(f'{OUT}/{name}.npz', lat=lat, lon=lon, **d)


sample([f'2026-06-{k:02d}' for k in range(10, 20)], 'june')
