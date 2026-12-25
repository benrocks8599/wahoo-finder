"""Finds floating weedlines in the newest satellite passes and writes weed.png and weed.json.

Source: University of South Florida floating algae index, served by NOAA AOML. Pixels are about 0.9 nm.
Weed shows as a pixel whose index stands well above the clear water around it. Comparing with the
neighborhood removes sun glare and haze, which raise the index over wide areas.

weed.png, on the app's scoring grid:  R = strength above background, G = 255 where weed was detected,
B = age in days of the newest clear view (255 = no clear view in the last few days).
"""
import json, os, sys, time, warnings
import numpy as np, requests
from PIL import Image
from scipy import ndimage as nd

OUT = sys.argv[1]
HERE = os.path.dirname(os.path.abspath(__file__))
LAT0, LAT1, LON0, LON1 = 24.3, 31.0, -84.5, -78.9
W, H, DAYS = 374, 450, 4
AOML = 'https://cwcgom.aoml.noaa.gov/erddap/griddap/noaa_aoml_atlantic_oceanwatch_AFAI_1D'
UA = {'User-Agent': 'wahoo-finder data job (github.com/benrocks8599/wahoo-finder)'}
warnings.simplefilter('ignore')


def get(url, tries=4):
    for k in range(tries):
        try:
            r = requests.get(url, headers=UA, timeout=120)
            if r.ok:
                return r.text
            print('  ', r.status_code, url[:110])
        except requests.RequestException as e:
            print('  ', type(e).__name__, url[:110])
        time.sleep(5 * (k + 1))
    raise RuntimeError('no answer from ' + url[:80])


def day(t):
    rows = get(f'{AOML}.csv0?AFAI[({t}):1:({t})][({LAT0}):1:({LAT1})][({LON0}):1:({LON1})]', 3).split('\n')
    a = np.array([[float(x or 'nan') for x in r.split(',')[1:]] for r in rows if r])
    lat, lon = np.unique(a[:, 0]), np.unique(a[:, 1])
    g = np.full((len(lat), len(lon)), np.nan, np.float32)
    g[np.searchsorted(lat, a[:, 0]), np.searchsorted(lon, a[:, 1])] = a[:, 2]
    return lat, lon, g


def median(a, n=31):
    v = np.lib.stride_tricks.sliding_window_view(np.pad(a, n // 2, constant_values=np.nan), (n, n))
    return np.array([np.nanmedian(r.reshape(r.shape[0], -1)[:, ::7], axis=1) for r in v])


def detect(g, depth):
    """depth in feet, 0 on land. Returns anomaly, weed mask, clear mask."""
    ok = np.isfinite(g) & (g < .0039)                       # .004 is the product's ceiling: cloud edges and land
    f = np.where(ok, g, np.nan)
    an = f - median(f)
    noise = median(np.abs(an)) * 1.48
    shore = nd.binary_dilation(depth <= 0, iterations=4)   # land and surf bleed into nearby pixels
    w = ok & (an > np.maximum(5e-4, 5 * noise)) & (depth > 80) & ~shore & (nd.uniform_filter(ok * 1., 31) > .08)
    lab, n = nd.label(w, np.ones((3, 3)))
    size = nd.sum(w, lab, range(n + 1))
    return an, w & (size[lab] >= 3), ok                     # one or two pixels are mostly noise


def app_depth():
    p = np.array(Image.open(HERE + '/../water.png').convert('RGB')).astype(float)
    b = np.where(p[:, :, 1] == 0, 0, np.maximum(p[:, :, 2] * 5, 1))      # green 0 marks land
    y = ((np.arange(H) + .5) * b.shape[0] / H).astype(int)
    x = ((np.arange(W) + .5) * b.shape[1] / W).astype(int)
    return b[y][:, x]


def main():
    glat = LAT1 - (np.arange(H) + .5) * (LAT1 - LAT0) / H
    glon = LON0 + (np.arange(W) + .5) * (LON1 - LON0) / W
    depth = app_depth()
    R, G, B = np.zeros((H, W)), np.zeros((H, W)), np.full((H, W), 255.)
    times = get(AOML + f'.csv0?time[last-{DAYS - 1}:1:last]').split()[::-1]
    newest = np.datetime64(times[0][:10]); views = []
    for t in times:
        try:
            lat, lon, g = day(t)
        except RuntimeError as e:
            print(e); continue
        g = g[np.abs(lat[:, None] - glat).argmin(0)][:, np.abs(lon[:, None] - glon).argmin(0)]
        an, w, ok = detect(g, depth)
        age = int((newest - np.datetime64(t[:10])).astype(int))
        new = ok & (B == 255)                               # the newest clear look wins
        R[new] = np.clip(np.nan_to_num(an[new]) / .003 * 255, 0, 255); G[new] = 255 * w[new]; B[new] = age
        off = depth > 80
        views.append(dict(day=t[:10], clear=round(float((ok & off).sum() / off.sum()), 3), weed=int(w.sum())))
        print(views[-1])
    lab, n = nd.label(G > 0, np.ones((3, 3)))
    lines = []
    for i, sl in enumerate(nd.find_objects(lab), 1):
        yy, xx = np.nonzero(lab == i)
        k = R[yy, xx].argmax()
        length = np.hypot((yy.max() - yy.min()) * 60 * (LAT1 - LAT0) / H, (xx.max() - xx.min()) * 53 * (LON1 - LON0) / W)
        lines.append([round(float(glat[yy[k]]), 4), round(float(glon[xx[k]]), 4), round(float(length), 1), len(yy), int(B[yy[k], xx[k]]), int(R[yy[k], xx[k]])])
    lines.sort(key=lambda l: -l[3])
    Image.fromarray(np.dstack([R, G, B]).round().astype(np.uint8)).save(OUT + '/weed.png', optimize=True)
    json.dump(dict(newest=str(newest), made=time.strftime('%Y-%m-%dT%H:%MZ', time.gmtime()), views=views, lines=lines[:400]), open(OUT + '/weed.json', 'w'), separators=(',', ':'))
    print('newest', newest, 'patches', len(lines), 'pixels', int((G > 0).sum()), 'seen %.0f%%' % (100 * (B[depth > 80] < 255).mean()))


if __name__ == '__main__':
    main()
