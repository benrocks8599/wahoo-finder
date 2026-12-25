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


def weed():
    times = [t.strip() for t in get(AOML + '.csv0?time[last-4:1:last]').text.split()]
    days = []
    for t in times:
        try:
            rows = get(f'{AOML}.csv0?AFAI[({t}):1:({t})][({LAT0}):1:({LAT1})][({LON0}):1:({LON1})]', tries=2).text.split('\n')
        except RuntimeError:
            continue
        a = np.array([[float(x or 'nan') for x in r.split(',')[1:]] for r in rows if r])
        lat, lon = np.unique(a[:, 0]), np.unique(a[:, 1])
        g = np.full((len(lat), len(lon)), np.nan)
        g[np.searchsorted(lat, a[:, 0]), np.searchsorted(lon, a[:, 1])] = a[:, 2]
        days.append((t[:10], lat, lon, g))
        v = g[np.isfinite(g)]
        print(t[:10], g.shape, 'seen %.0f%%' % (100 * np.isfinite(g).mean()), 'pct', np.percentile(v, [1, 5, 25, 50, 75, 90, 95, 99, 99.9]).round(5) if v.size else '', 'min', v.min() if v.size else '', 'top', np.unique(v)[:3])
    np.savez_compressed(OUT + '/afai_raw.npz', **{d[0]: d[3].astype(np.float32) for d in days}, lat=days[0][1], lon=days[0][2])


def structure():
    # wrecks and obstructions from the official charts
    pts = []
    enc = 'https://encdirect.noaa.gov/arcgis/rest/services/encdirect/enc_%s/MapServer'
    box = dict(geometry=f'{LON0},{LAT0},{LON1},{LAT1}', geometryType='esriGeometryEnvelope', inSR=4326, outSR=4326, f='json', where='1=1', outFields='*')
    for band in ('general', 'coastal', 'approach', 'harbour'):
        for l in get(enc % band + '?f=json').json()['layers']:
            if not l['name'].endswith(('.Wreck_point', '.Obstruction_point')):
                continue
            off = 0
            while True:
                j = get(f"{enc % band}/{l['id']}/query", params=dict(box, resultOffset=off, resultRecordCount=1000)).json()
                fs = j.get('features', [])
                if off == 0 and fs: print(l['name'], fs[0]['attributes'])
                for f in fs:
                    if f.get('geometry'):
                        pts.append([f['geometry']['y'], f['geometry']['x'], 'wreck' if 'Wreck' in l['name'] else 'obstruction', f['attributes'].get('OBJNAM') or ''])
                off += len(fs)
                if len(fs) < 1000 or not j.get('exceededTransferLimit', True):
                    break
    print('charted', len(pts))
    off, reefs = 0, []
    url = 'https://coast.noaa.gov/arcgis/rest/services/Hosted/ArtificialReefs/FeatureServer/0/query'
    while True:
        fs = get(url, params=dict(box, resultOffset=off, resultRecordCount=1000)).json().get('features', [])
        for f in fs:
            a = f['attributes']
            reefs.append([f['geometry']['y'], f['geometry']['x'], 'reef', a.get('reefname') or '', a.get('waterdepthfeet')])
        off += len(fs)
        if len(fs) < 1000: break
    print('reefs', len(reefs))
    json.dump(dict(charted=pts, reefs=reefs), open(OUT + '/structure_raw.json', 'w'))
    # fine depth, about 250 m, in tiles
    n = 4; w, h = 560, 670; rows = []
    for j in range(n):
        row = []
        for i in range(n):
            a1 = LAT1 - j * (LAT1 - LAT0) / n; a0 = LAT1 - (j + 1) * (LAT1 - LAT0) / n
            o0 = LON0 + i * (LON1 - LON0) / n; o1 = LON0 + (i + 1) * (LON1 - LON0) / n
            r = get('https://gis.ngdc.noaa.gov/arcgis/rest/services/DEM_mosaics/DEM_all/ImageServer/exportImage',
                    params=dict(bbox=f'{o0},{a0},{o1},{a1}', bboxSR=4326, imageSR=4326, size=f'{w},{h}', format='tiff', pixelType='F32', interpolation='RSP_BilinearInterpolation', f='image'))
            row.append(np.array(Image.open(io.BytesIO(r.content)), dtype=np.float32))
        rows.append(np.hstack(row))
    z = np.vstack(rows); print('depth', z.shape, np.nanmin(z), np.nanmax(z))
    np.savez_compressed(OUT + '/depth_raw.npz', z=z.astype(np.float16))


weed()
structure()
