// Wahoo scoring engine, version 3, plus learning from logged trips.
// Season and area come from trolling and charter trips. The temperature-break and color-edge weights come from Florida longline sets matched with satellite
// data (1997-2005). Wreck, reef and weedline weights are judgment, from studies and captains.
// Tested on 26,310 Florida sets (1994-2005) and left out because they did not improve the ranking in held-out years:
// sea height and eddies, converging current, current speed and edges, steep slopes, how long an edge has held,
// and wind over the three days before. See tools/research.
const WM = (() => {
  // Season and area: share of Florida boat trips for offshore fish that caught wahoo, by month, from NOAA's angler
  // survey (1990-2026, 82,878 interviews, 2,273 with wahoo). Months are smoothed with their neighbors and pulled toward
  // the area's average where trips are few. It replaced a longline curve that peaked in July and ranked these trips
  // worse than chance (AUC 0.45; this one 0.63 in years it had not seen). The Gulf had only 10 wahoo, so it is flat.
  const AVG = 0.028;
  const BASE = {
    gulf_east: Array(12).fill(1.9),
    keys_south: [4.9, 5.3, 5.1, 3.7, 2.4, 2.0, 2.4, 3.5, 5.4, 5.7, 5.0, 4.8],
    straits: [3.4, 3.6, 3.6, 2.9, 2.0, 1.7, 2.1, 3.0, 4.3, 4.7, 3.8, 3.4],
    se_central: [2.3, 2.3, 2.3, 1.9, 1.4, 1.3, 1.6, 2.2, 2.8, 3.4, 3.2, 2.6],
    northeast: [12.2, 10.1, 6.7, 5.6, 5.3, 4.5, 4.2, 5.3, 6.0, 6.3, 7.6, 10.9]
  };
  const MOON = [1, .85, .83, 1.23, 1.58, 1.4, .98, 1.09], SHARE = [.089, .106, .136, .159, .148, .147, .122, .093];
  const MEAN = Math.exp(SHARE.reduce((s, v, i) => s + v * Math.log(MOON[i]), 0));
  const logit = p => Math.log(p / (1 - p)), sig = x => 1 / (1 + Math.exp(-x));
  const region = (a, o) => o < -81.3 ? (a > 24.6 ? 'gulf_east' : 'keys_south') : a < 25.5 ? 'straits' : a < 28.8 ? 'se_central' : 'northeast';
  function curve(x, p) {
    if (x <= p[0][0]) return p[0][1];
    for (let i = 1; i < p.length; i++) if (x <= p[i][0]) { const [a, u] = p[i - 1], [b, v] = p[i]; return u + (v - u) * (x - a) / (b - a); }
    return p[p.length - 1][1];
  }
  const phase = ms => { const v = (ms / 864e5 + 2440587.5 - 2451550.26) / 29.530588853 % 1; return v < 0 ? v + 1 : v; };
  const C = {
    temp: [[62, .3], [66, .6], [70, 1], [86, 1], [90, .9]],
    clar: [[.25, 1], [.35, .75], [.6, .45], [1, .2], [2, .1]],
    depth: [[60, .1], [100, 1.2], [130, 1.5], [350, 1.5], [450, 1.35], [650, 1.3], [900, 1], [1250, .9]],
    warm: [[250, 1.4], [400, 1.25], [550, 1], [656, .85]]
  };
  const CLOUD = .75; // water color hidden by cloud: between clean and green
  const has = v => v != null && !Number.isNaN(v);
  // p: {lat,lon,sst,chl,cloud,depth,edge,brk}  t: {ms,month,press,wind}
  function factors(p, t) {
    const f = {}, r = region(p.lat, p.lon);
    if (has(p.sst)) f.temp = curve(p.sst, C.temp);
    if (has(p.chl)) f.clar = curve(p.chl, C.clar); else if (p.cloud) f.clar = CLOUD;
    if (has(p.depth)) {
      f.depth = curve(p.depth, C.depth);
    }
    if (has(p.edge)) f.edge = 1 + .3 * Math.exp(-p.edge / 4);
    // brk: how much the surface temperature varies within about 6 nm (90th minus 10th percentile, F)
    if (has(p.brk)) f.brk = Math.pow(1.35, Math.min(p.brk, 2.5) - .7);
    // warm: feet down to 68F water. Off northeast Florida, wahoo did better where the warm layer was thin. It did not
    // help elsewhere. Only counts over deep water, where the longline sets were.
    if (has(p.warm) && r === 'northeast' && p.depth > 450) f.warm = 1 + (curve(p.warm, C.warm) - 1) * Math.min((p.depth - 450) / 250, 1);
    // struct: 0-1, closeness to a charted wreck or reef. It counts for more with current over it.
    if (has(p.struct) && p.struct > .02) f.struct = 1 + .3 * p.struct * (has(p.spd) ? .5 + .5 * Math.min(p.spd, 1) : .6);
    if (has(p.weed) && p.weed > .02) f.weed = 1 + .4 * p.weed;
    f.moon = Math.sqrt(MOON[Math.floor(phase(t.ms) * 8 + .5) % 8] / MEAN);
    // Weather, from 82,000 trolling and charter interviews: windy days did worse, and so did days when the barometer
    // jumped behind a front. A falling barometer made no difference. wind: the day's top sustained speed, knots.
    if (has(t.wind)) f.wind = Math.exp(-.06 * Math.max(0, Math.min(12, t.wind - 15)));
    if (has(t.press)) f.press = t.press > 3 ? .8 : 1;
    return f;
  }
  // Areas fade into each other instead of changing at a line.
  const baseOf = (p, t) => {
    const L = r => Math.log(BASE[r][t.month - 1]), mix = (a, b, x) => a + (b - a) * Math.max(0, Math.min(1, x));
    const west = mix(L('keys_south'), L('gulf_east'), (p.lat - 24.6) / .8);
    const east = p.lat < 27 ? mix(L('straits'), L('se_central'), (p.lat - 25.2) / .8) : mix(L('se_central'), L('northeast'), (p.lat - 28.2) / 1.6);
    return Math.exp(mix(west, east, (p.lon + 81.6) / .8)) / 100;
  };
  const nm = (a, b, c, d) => Math.hypot((a - c) * 60, (b - d) * 60 * Math.cos((a + c) / 2 * Math.PI / 180));
  const bearing = (a, b, c, d) => (Math.atan2((d - b) * Math.cos((a + c) / 2 * Math.PI / 180), c - a) * 180 / Math.PI + 360) % 360;

  // ---- learning ----
  const G = ['temp', 'clar', 'depth', 'edge', 'struct', 'weed', 'moon', 'press'], ALIAS = { warm: 'temp', brk: 'edge', wind: 'press' };
  const ONE = Object.fromEntries(G.map(g => [g, 1]));
  const hit = t => t.out === 'caught' || t.out === 'seen';
  const vec = f => { const v = Object.fromEntries(G.map(g => [g, 0])); for (const k in f) if ((ALIAS[k] || k) in v) v[ALIAS[k] || k] += Math.log(f[k]); return v; };
  // Weights start at the research values (1) and move only as far as your own trips justify.
  function learn(trips) {
    const own = trips.filter(t => t.kind !== 'heard' && t.f && t.base), K = G.length + 1;
    if (!own.length) return { n: 0, w: { ...ONE }, seen: { ...ONE }, b: 0 };
    const X = own.map(t => { const v = vec(t.f); return [1, ...G.map(g => v[g])]; }), off = own.map(t => logit(t.base)), y = own.map(t => +hit(t));
    const m = [0, ...G.map(() => 1)], s2 = [1.5 ** 2, ...G.map(() => .25)]; let th = [...m];
    for (let it = 0; it < 30; it++) {
      const g = th.map((v, i) => -(v - m[i]) / s2[i]), H = th.map((_, i) => th.map((_, j) => i === j ? 1 / s2[i] : 0));
      X.forEach((x, r) => { const p = sig(off[r] + x.reduce((s, v, i) => s + v * th[i], 0)), q = p * (1 - p); for (let i = 0; i < K; i++) { g[i] += (y[r] - p) * x[i]; for (let j = 0; j < K; j++) H[i][j] += q * x[i] * x[j]; } });
      for (let i = 0; i < K; i++) for (let j = i + 1; j < K; j++) { const c = H[j][i] / H[i][i]; for (let k = i; k < K; k++) H[j][k] -= c * H[i][k]; g[j] -= c * g[i]; }
      const d = Array(K).fill(0); for (let i = K - 1; i >= 0; i--) { let v = g[i]; for (let j = i + 1; j < K; j++) v -= H[i][j] * d[j]; d[i] = v / H[i][i]; }
      const big = Math.max(...d.map(Math.abs)), step = big > 1 ? 1 / big : 1; th = th.map((v, i) => v + step * d[i]); if (big < 1e-6) break;
    }
    // seen: what the trips suggest. w: what the score uses, unchanged below MIN_TRIPS and held to 25% after that.
    const seen = Object.fromEntries(G.map((g, i) => [g, Math.max(0, Math.min(2.5, th[i + 1]))]));
    return { n: own.length, b: th[0], seen, w: own.length < MIN_TRIPS ? { ...ONE } : Object.fromEntries(G.map(g => [g, Math.max(.75, Math.min(1.25, seen[g]))])) };
  }
  // How the trip log changes one place on one day. Only trips before that day count.
  function reports(trips, lat, lon, ms, base, L) {
    let n = 0, w = 0, bait = false, num = 0, den = 0;
    for (const t of trips) {
      const days = (ms - Date.parse(t.date + 'T12:00:00')) / 864e5; if (days < -.6) continue;
      const d = nm(lat, lon, t.lat, t.lon);
      if (days <= 7.5) { if (d <= 60) { n++; w += +hit(t); } if (t.bait && d <= 30) bait = true; }
      else if (t.kind !== 'heard' && t.base && t.f && d < 25) {
        const v = vec(t.f), p = sig(logit(t.base) + L.b + G.reduce((s, g) => s + L.w[g] * v[g], 0)), k = Math.exp(-((d / 8) ** 2) / 2);
        num += k * (hit(t) - p); den += k * p * (1 - p);
      }
    }
    const f = {};
    if (n) f.recent = Math.max(.5, Math.min(4, ((w + 5 * base) / (n + 5) / base) ** .56));
    if (bait) f.bait = 1.2;
    if (den > 0) f.local = Math.max(.5, Math.min(2.5, Math.exp(num / (den + 1 / .36))));
    let t = 1; for (const k in f) t *= f[k];
    return { f: n || den > 0 ? { trips: Math.max(1 / TRIP_CAP, Math.min(TRIP_CAP, t)) } : {}, n, w };
  }
  // The forecast comes from ocean data. Logged trips can only nudge it: everything they say about a place
  // is held to 1.25 times the odds either way, about 4 points.
  const TRIP_CAP = 1.25, MIN_TRIPS = 30;
  const score = lo => 50 + 12 * (lo - logit(AVG)) / Math.LN2;
  // Hour of day: captains' rules, not tested on catches. Minutes are local clock time.
  const ramp = (m, a, b, e) => Math.max(0, Math.min(1, (m - a + e) / e, (b + e - m) / e));
  const hour = (m, up, dn, tides) => ({ light: 1 + .3 * ramp(m, up - 45, up + 75, 30) + .15 * ramp(m, dn - 60, dn + 20, 30), tide: 1 + .1 * Math.max(0, ...tides.map(t => ramp(m, t - 45, t + 45, 45))) });
  const lodds = (base, f, w = ONE) => { let v = logit(base); for (const k in f) v += Math.log(f[k]) * (w[ALIAS[k] || k] ?? 1); return v; };
  return { AVG, BASE, C, CLOUD, G, ALIAS, ONE, region, curve, phase, factors, baseOf, nm, bearing, learn, reports, MIN_TRIPS, score, hour, lodds, logit, hit };
})();
if (typeof module !== 'undefined') module.exports = WM;
