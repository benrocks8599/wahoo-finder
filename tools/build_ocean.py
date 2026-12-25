"""Daily ocean forecast for the app: temperature below the surface, sea height and currents, for 8 days.

Source: the Navy's ESPC-D-V02 ocean forecast on HYCOM.org. Writes ocean.bin (int16, days x fields x lat x lon,
north to south) and ocean.json (what each field is). Uses the same box and formulas as tools/research/match_catches.py,
so weights learned from the old catches carry over.
"""
import datetime as dt, json, sys, time
import numpy as np
from netCDF4 import Dataset

OUT = sys.argv[1]
URL = 'https://tds.hycom.org/thredds/dodsC/FMRC_ESPC-D-V02_{0}/FMRC_ESPC-D-V02_{0}_best.ncd'
Z = np.array([2, 8, 15, 30, 45, 70, 100, 200.])
FIELDS = [('warm68', 1), ('mix', 1), ('t100', 100), ('ssh', 10), ('conv', 10000), ('spd', 1000), ('u', 1000), ('v', 1000)]
BAD = -32768


def fill(m): return np.ma.filled(m.astype(np.float32), np.nan)


def pick(d, days):
    v = d['time']; t0 = dt.datetime.fromisoformat(v.units.split('since ')[1][:19]); h = v[:].data
    want = [(dt.datetime.combine(q, dt.time(18)) - t0).total_seconds() / 3600 for q in days]
    return [int(np.abs(h - w).argmin()) if np.abs(h - w).min() <= 6 else None for w in want]


def retry(f):
    for k in range(5):
        try: return f()
        except Exception as e:
            print('  retry', repr(e)[:120], flush=True); time.sleep(15 * (k + 1))
    raise RuntimeError('ocean forecast not available')


def reach(T, limit):
    """depth in feet where the water first drops below `limit` (deepest level with data if it never does)"""
    out = np.full(T.shape[1:], np.nan)
    for i in np.ndindex(out.shape):
        t = T[(slice(None),) + i]; ok = np.isfinite(t)
        if ok.sum() < 2: continue
        t, z = t[ok], Z[ok]; L = limit[i] if np.ndim(limit) else limit
        if t[0] < L: out[i] = 0; continue
        b = np.where(t < L)[0]
        out[i] = z[-1] if not len(b) else z[b[0] - 1] + (z[b[0]] - z[b[0] - 1]) * (t[b[0] - 1] - L) / (t[b[0] - 1] - t[b[0]])
    return out * 3.281


def main():
    today = (dt.datetime.utcnow() - dt.timedelta(hours=5)).date(); days = [today + dt.timedelta(k) for k in range(8)]
    D = {k: retry(lambda k=k: Dataset(URL.format(k))) for k in ('t3z', 'ssh', 'u3z', 'v3z')}
    lat = D['ssh']['lat'][:].data; lon = D['ssh']['lon'][:].data; l180 = np.where(lon > 180, lon - 360, lon)
    y = np.where((lat >= 23) & (lat <= 32.5))[0]; x = np.where((l180 >= -86) & (l180 <= -76))[0]
    ys, xs = slice(y[0], y[-1] + 1, 2), slice(x[0], x[-1] + 1); la, lo = lat[ys], l180[xs]
    ix = {k: pick(d, days) for k, d in D.items()}; out, used = [], []
    for n, q in enumerate(days):
        if any(ix[k][n] is None for k in D): print('no forecast for', q); continue
        T = retry(lambda: fill(D['t3z']['water_temp'][ix['t3z'][n], 1:23:3, ys, xs])) * 1.8 + 32
        h = retry(lambda: fill(D['ssh']['surf_el'][ix['ssh'][n], ys, xs])) * 100
        u = retry(lambda: fill(D['u3z']['water_u'][ix['u3z'][n], 0, ys, xs])) * 1.944
        v = retry(lambda: fill(D['v3z']['water_v'][ix['v3z'][n], 0, ys, xs])) * 1.944
        ky, kx = 60 * (la[1] - la[0]), 60 * (lo[1] - lo[0]) * np.cos(np.radians(la))[:, None]
        F = dict(warm68=reach(T, 68.), mix=reach(T, T[0] - 1.8), t100=T[6], ssh=h - np.nanmean(h), conv=-(np.gradient(u, axis=1) / kx + np.gradient(v, axis=0) / ky), spd=np.hypot(u, v), u=u, v=v)
        k = (la >= 24.2) & (la <= 31.1); m = (lo >= -84.6) & (lo <= -78.8)
        out.append(np.stack([np.where(np.isfinite(F[f]), np.clip(np.round(np.nan_to_num(F[f]) * s), -32000, 32000), BAD)[k][:, m][::-1] for f, s in FIELDS]).astype('<i2')); used.append(str(q))
        print(q, {f: [round(float(np.nanpercentile(F[f], p)), 3) for p in (5, 50, 95)] for f, _ in FIELDS}, flush=True)
    a = np.stack(out); a.tofile(OUT + '/ocean.bin')
    json.dump(dict(made=time.strftime('%Y-%m-%dT%H:%MZ', time.gmtime()), days=used, fields=FIELDS, lat=[round(float(la[k][-1]), 4), round(float(la[k][0]), 4)], lon=[round(float(lo[m][0]), 4), round(float(lo[m][-1]), 4)], shape=list(a.shape), bad=BAD), open(OUT + '/ocean.json', 'w'))
    print('saved', a.shape, a.nbytes)


if __name__ == '__main__':
    main()
