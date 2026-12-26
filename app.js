{
const $ = i => document.getElementById(i), W = 1494, H = 1800, GW = 374, GH = 450, AS = .896, N = GW * GH;
const X = o => (o + 84.5) / 5.6 * W, Y = a => (31 - a) / 6.7 * H, cLat = i => 31 - (Math.floor(i / GW) + .5) / GH * 6.7, cLon = i => -84.5 + (i % GW + .5) / GW * 5.6;
const cell = (a, o) => { const x = Math.floor((o + 84.5) / 5.6 * GW), y = Math.floor((31 - a) / 6.7 * GH); return x < 0 || y < 0 || x >= GW || y >= GH ? -1 : y * GW + x; };
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const PORTS = { sanibel: ['Fort Myers', 26.45, -82.01, 'g'], boca: ['Boca Grande Pass', 26.71, -82.27, 'g'], naples: ['Naples', 26.09, -81.81, 'g'], tampa: ['Tampa Bay', 27.6, -82.75, 'g'], keywest: ['Key West', 24.53, -81.81, 'k'], marathon: ['Marathon', 24.69, -81.1, 'k'], miami: ['Miami', 25.76, -80.12, 'e'], palm: ['Palm Beach', 26.772, -80.03, 'e'], stlucie: ['Stuart', 27.165, -80.15, 'e'], ftpierce: ['Fort Pierce', 27.47, -80.28, 'e'], sebastian: ['Sebastian', 27.86, -80.44, 'e'], canaveral: ['Port Canaveral', 28.41, -80.57, 'e'], ponce: ['Ponce Inlet', 29.08, -80.9, 'e'], staug: ['St. Augustine', 29.91, -81.28, 'e'], mayport: ['Jacksonville (Mayport)', 30.4, -81.38, 'e'] };
const NAMES = { temp: 'Water temperature', clar: 'Water color', depth: 'Depth', edge: 'Color edge', brk: 'Temperature break', moon: 'Moon', press: 'Barometer', wind: 'Wind', struct: 'Wreck or reef', warm: 'Warm layer below', weed: 'Weedline', trips: 'Your trip reports' };
// The hosted copy fetches live data. The copy on claude.ai can't call other sites, so it reads a saved forecast.
const HOSTED = !/claude/.test(location.hostname) && /^http/.test(location.protocol) && !new URLSearchParams(location.search).has('saved');
const mem = { get(k, d) { try { return JSON.parse(localStorage.getItem('wahoo.' + k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem('wahoo.' + k, JSON.stringify(v)); return true; } catch { return false; } } };
const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`, today = () => iso(new Date());
const noon = s => Date.parse(s + 'T17:00Z'), fmt = (s, o) => new Date(s + 'T12:00').toLocaleDateString('en-US', o), addDay = (s, n) => { const d = new Date(s + 'T12:00'); d.setDate(d.getDate() + n); return iso(d); };
const dm = (v, n) => { v = Math.abs(v); let d = Math.floor(v), m = ((v - d) * 60).toFixed(1); if (m === '60.0') { d++; m = '0.0'; } return `${d}°${m.padStart(4, '0')}′${n}`; }, pos = (a, o) => dm(a, 'N') + ' ' + dm(o, 'W');
const compass = b => ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'][Math.round(b / 45) % 8];

let D = null, P = null, photoDay = 'December 23', lines = null, feed = null, trips = [], L = WM.learn([]), store = null;
let G = null; // scoring grid: land, sst, chl, depth, edge, brk, st (structure), drop
let struct = [], cur = null, weed = null, deep = null;
let dist = null, sel = null, day = today(), layer = 'Score', view = { a: 26, o: -82.7, h: 3 }, mark = null, T = {}, cache = new Map(), rev = 0;
const S = Object.assign({ port: 'sanibel', range: 80, seas: 4, kts: 25 }, mem.get('set', {}));
const setMe = m => { let b = null; for (const k in PORTS) { if (k === 'me') continue; const d = WM.nm(m[0], m[1], PORTS[k][1], PORTS[k][2]); if (!b || d < b[1]) b = [k, d]; } PORTS.me = ['My location', m[0], m[1], PORTS[b[0]][3], b[0]]; return b; };
if (S.me) setMe(S.me); if (!PORTS[S.port]) S.port = 'sanibel';
const tidePort = () => PORTS[S.port][4] || S.port, sh = v => Math.round(Math.max(0, Math.min(99, v)));

// ---------- water grid ----------
function makeGrid(sat) {
  const g = { land: new Uint8Array(N), sst: new Float32Array(N), chl: new Float32Array(N), depth: new Float32Array(N), edge: new Float32Array(N), brk: new Float32Array(N) };
  for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) {
    let n = 0, t = 0, z = 0, c = 0, cn = 0;
    for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) { const k = ((y * 4 + j) * W + Math.min(W - 1, Math.floor(x * W / GW) + i)) * 4; if (!D[k + 1]) continue; n++; t += D[k]; z += D[k + 2]; if (D[k + 1] > 1) { c += (D[k + 1] - 3) / 250 * 3.4 - 2; cn++; } }
    const i = y * GW + x; g.land[i] = n < 8 ? 1 : 0; g.sst[i] = n ? t / n / 5 + 40 : NaN; g.depth[i] = n ? z / n * 5 : 0; g.chl[i] = cn > 5 ? 10 ** (c / cn) : NaN;
  }
  if (sat?.sst) g.sst = sat.sst; if (sat?.chl) g.chl = smooth(sat.chl, true);
  const s = smooth(g.sst), INF = 999, e = g.edge.fill(INF);
  for (let i = 0; i < N; i++) if (!g.land[i] && g.chl[i] > .25) e[i] = 0;
  for (let y = 1; y < GH; y++) for (let x = 1; x < GW - 1; x++) { const i = y * GW + x; e[i] = Math.min(e[i], e[i - 1] + 1, e[i - GW] + 1, e[i - GW - 1] + 1.41, e[i - GW + 1] + 1.41); }
  for (let y = GH - 2; y >= 0; y--) for (let x = GW - 2; x > 0; x--) { const i = y * GW + x; e[i] = Math.min(e[i], e[i + 1] + 1, e[i + GW] + 1, e[i + GW + 1] + 1.41, e[i + GW - 1] + 1.41); }
  for (let i = 0; i < N; i++) e[i] *= .85;
  // Temperature change within about 6 nm: 90th minus 10th percentile, the same measure used against the catch records.
  g.brk.fill(NaN); for (let y = 1; y < GH; y += 3) for (let x = 1; x < GW; x += 3) { const v = []; for (let j = -6; j <= 6; j += 2) for (let k = -6; k <= 6; k += 2) { const X1 = x + k, Y1 = y + j; if (X1 < 0 || Y1 < 0 || X1 >= GW || Y1 >= GH) continue; const i = Y1 * GW + X1; if (!g.land[i] && !Number.isNaN(g.sst[i])) v.push(g.sst[i]); } if (v.length < 8) continue; v.sort((a, b) => a - b); const q = v[Math.floor(.9 * v.length)] - v[Math.floor(.1 * v.length)]; for (let j = -1; j < 2; j++) for (let k = -1; k < 2; k++) if (y + j < GH && x + k < GW) g.brk[(y + j) * GW + x + k] = q; }
  g.brk = smooth(g.brk);
  // Structure: closeness to charted wrecks and reefs.
  g.st = new Float32Array(N);
  for (const p of struct) { const c = cell(p[0], p[1]); if (c < 0) continue; for (let j = -3; j <= 3; j++) for (let k = -3; k <= 3; k++) { const i = c + j * GW + k; if (i < 0 || i >= N) continue; const d = WM.nm(p[0], p[1], cLat(i), cLon(i)), q = Math.exp(-(Math.max(0, d - .3) ** 2)); if (q > g.st[i]) g.st[i] = q; } }
  return g;
}
function smooth(a, log) {
  const o = new Float32Array(N).fill(NaN);
  for (let y = 1; y < GH - 1; y++) for (let x = 1; x < GW - 1; x++) { const i = y * GW + x; if (Number.isNaN(a[i])) continue; let s = 0, n = 0; for (let j = -GW; j <= GW; j += GW) for (let k = -1; k < 2; k++) { const v = a[i + j + k]; if (!Number.isNaN(v)) { s += log ? Math.log(v) : v; n++; } } o[i] = log ? Math.exp(s / n) : s / n; }
  return o;
}
// Distance by water from the inlet, so the app never sends you across land.
function sail(port) {
  const [, a, o] = PORTS[port], d = new Float64Array(N).fill(1e9), heap = []; let st = cell(a, o), best = 1e9;
  if (G.land[st]) for (let i = 0; i < N; i++) if (!G.land[i] && G.depth[i] >= 5) { const q = WM.nm(a, o, cLat(i), cLon(i)); if (q < best) { best = q; st = i; } }
  const push = (k, i) => { let c = heap.length; heap.push([k, i]); while (c) { const p = c - 1 >> 1; if (heap[p][0] <= heap[c][0]) break; [heap[p], heap[c]] = [heap[c], heap[p]]; c = p; } };
  const pop = () => { const r = heap[0], l = heap.pop(); if (heap.length) { heap[0] = l; let c = 0; for (;;) { let m = 2 * c + 1; if (m >= heap.length) break; if (m + 1 < heap.length && heap[m + 1][0] < heap[m][0]) m++; if (heap[m][0] >= heap[c][0]) break; [heap[m], heap[c]] = [heap[c], heap[m]]; c = m; } } return r; };
  d[st] = 0; push(0, st);
  while (heap.length) { const [k, i] = pop(); if (k > d[i] || k > 150) continue; const x = i % GW, y = (i - x) / GW; for (let j = -1; j < 2; j++) for (let q = -1; q < 2; q++) { if (!j && !q || x + q < 0 || x + q >= GW || y + j < 0 || y + j >= GH) continue; const n = i + j * GW + q; if (G.land[n] || G.depth[n] < 5 && k > 5) continue; const v = k + Math.hypot(j * .893, q * .8); if (v < d[n]) { d[n] = v; push(v, n); } } }
  for (let i = 0; i < N; i++) if (d[i] < 1e9) { const s = WM.nm(a, o, cLat(i), cLon(i)); d[i] = d[i] > s * 1.15 + 3 ? d[i] : s; }
  return d;
}
// ---------- current and drifting weed ----------
const curAt = (a, o, ms) => { const nx = cur.lo.length, t = Math.max(0, Math.min(cur.u.length - 1, Math.round((ms - cur.t0) / cur.step))), x = Math.max(0, Math.min(nx - 1.001, (o - cur.lo[0]) / .45)), y = Math.max(0, Math.min(cur.la.length - 1.001, (a - cur.la[0]) / .4)), i = Math.floor(x), j = Math.floor(y), p = x - i, q = y - j, f = g => (g[j * nx + i] * (1 - p) + g[j * nx + i + 1] * p) * (1 - q) + (g[(j + 1) * nx + i] * (1 - p) + g[(j + 1) * nx + i + 1] * p) * q; return [f(cur.u[t]), f(cur.v[t])]; };
const curGrids = new Map(), weedDays = new Map();
function curGrid(d) { // speed on the 6-cell grid that solve() uses
  if (!cur) return null; if (curGrids.has(d)) return curGrids.get(d); const Q = 6, cw = Math.ceil(GW / Q) + 1, ch = Math.ceil(GH / Q) + 1, spd = new Float32Array(cw * ch), ms = noon(d);
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) { const a = 31 - y * Q / GH * 6.7, o = -84.5 + x * Q / GW * 5.6, c = curAt(a, o, ms); spd[y * cw + x] = Math.hypot(...c); }
  const r = { spd, cw }; curGrids.set(d, r); return r;
}
const bil = (g, cw, a, o) => { const u = (o + 84.5) / 5.6 * GW / 6, v = (31 - a) / 6.7 * GH / 6, i = Math.floor(u), j = Math.floor(v), p = u - i, q = v - j, k = j * cw + i; return (g[k] * (1 - p) + g[k + 1] * p) * (1 - q) + (g[k + cw] * (1 - p) + g[k + cw + 1] * p) * q; };
// Weed moves with the current, so each detected patch is carried from the satellite pass to the fishing day.
// The farther it had to be carried, the less it counts.
function weedDay(d) {
  if (!weed) return null; if (weedDays.has(d)) return weedDays.get(d);
  const f = new Float32Array(N), dots = [], end = Date.parse(d + 'T15:00Z'), t1 = Date.parse(weed.newest + 'T18:00Z');
  if (end - t1 < 9 * 864e5 && end > t1 - 864e5) for (let i = 0; i < N; i++) {
    if (!weed.px[i * 4 + 1]) continue; let a = cLat(i), o = cLon(i), run = 0; const dir = [];
    for (let t = t1 - weed.px[i * 4 + 2] * 864e5; t < end; t += 216e5) { const h = Math.min(6, (end - t) / 36e5), [u, v] = cur ? curAt(a, o, t) : [0, 0]; a += v * h / 60; o += u * h / 60 / Math.cos(a * Math.PI / 180); run += Math.hypot(u, v) * h || h * (o < -81.3 ? .4 : 2.5) * !cur; }
    const conf = Math.exp(-run / 40) * Math.exp(-Math.max(0, end - t1) / 864e5 / 6), c = cell(a, o); if (c < 0 || G.land[c]) continue; dots.push([a, o, conf]); const s = conf * (.6 + .4 * weed.px[i * 4] / 255), R = 4, x0 = c % GW, y0 = (c - x0) / GW;
    for (let j = -R; j <= R; j++) for (let k = -R; k <= R; k++) { const x = x0 + k, y = y0 + j; if (x < 0 || y < 0 || x >= GW || y >= GH) continue; const q = s * Math.exp(-(j * j + k * k) / 5); if (q > f[y * GW + x]) f[y * GW + x] = q; }
  }
  const r = { f, dots }; weedDays.set(d, r); return r;
}
// Predators usually hold on the up-current side of structure, so give a starting point about 600 ft up-current of it.
function upCurrent(s, d) {
  if (!cur || dayIx(d) < 0 || !s.ns || s.ns.d > .2) return null; const [u, v] = curAt(s.lat, s.lon, noon(d)), sp = Math.hypot(u, v); if (sp < .2) return null;
  return { sp, to: compass((Math.atan2(u, v) * 180 / Math.PI + 360) % 360), from: compass((Math.atan2(-u, -v) * 180 / Math.PI + 360) % 360), lat: s.lat - v / sp * .1 / 60, lon: s.lon - u / sp * .1 / 60 / Math.cos(s.lat * Math.PI / 180) };
}
const upText = (s, d) => { const q = upCurrent(s, d); return q ? `<p>Up-current side: start about 600 ft ${q.from}, at <b class="num">${pos(q.lat, q.lon)}</b>. Current runs ${q.to} at ${q.sp.toFixed(1)} kt.</p>` : ''; };
const nearStruct = (a, o) => { let b = null; for (const p of struct) { if (Math.abs(p[0] - a) > .03 || Math.abs(p[1] - o) > .035) continue; const d = WM.nm(a, o, p[0], p[1]); if (!b || d < b.d) b = { d, p }; } return b; };
const structName = p => p[3] || (p[2] === 'w' ? 'a charted wreck' : 'an artificial reef');

const closed = (a, o) => a < 24.85 && o > -83.2 && o < -82.75 || a < 28.5 && o > -79.667;

// ---------- forecast ----------
const dayIx = d => feed ? feed.days.indexOf(d) : -1;
function weather(a, o, k, port) { // nearest forecast points on the same coast
  const c = port || (o < -81.3 ? 'g' : 'e'), out = Array(8).fill(0), w = Array(8).fill(0);
  feed.pts.forEach((p, i) => { const west = p[1] < -81.3, keys = p[0] < 24.7; if (!keys && c !== 'k' && (c === 'g') !== west) return; const q = 1 / (WM.nm(a, o, p[0], p[1]) ** 2 + 25); feed.v[i][k].forEach((v, j) => { if (v == null || j === 2 || j === 6) return; out[j] += q * v; w[j] += q; }); });
  return out.map((v, j) => w[j] ? v / w[j] : null);
}
const grade = w => !w || w[3] == null ? null : w[3] > S.seas * 1.5 || w[5] >= 25 ? ['stay', 'Stay in'] : +w[3].toFixed(1) > S.seas || w[5] >= 21 ? ['rough', 'Rough'] : ['go', 'Fishable'];
function context(d) {
  const k = dayIx(d), pt = PORTS[S.port], t = { ms: noon(d), month: +d.slice(5, 7), press: null, wind: null }, k0 = 0; let shift = null;
  if (k >= 0) { const w = weather(pt[1], pt[2], k, pt[3]); t.press = w[7]; t.wind = w[5]; shift = k ? feed.pts.map((_, i) => { const a = feed.v[i][k][0], b = feed.v[i][k0][0]; return a == null || b == null ? 0 : a - b; }) : null; }
  return { d, k, t, shift, cg: k >= 0 ? curGrid(d) : null, wd: k >= 0 ? weedDay(d) : null };
}
function warm(c, a, o) { if (!c.shift) return 0; let s = 0, w = 0; feed.pts.forEach((p, i) => { if ((p[1] < -81.3) !== (o < -81.3) && p[0] > 24.7) return; const q = 1 / (WM.nm(a, o, p[0], p[1]) ** 2 + 25); s += q * c.shift[i]; w += q; }); return w ? s / w : 0; }
const place = (c, i, lat, lon, dT) => { const f = c.k >= 0; return { lat, lon, sst: f ? G.sst[i] + dT : null, chl: f ? G.chl[i] : null, cloud: f && Number.isNaN(G.chl[i]), depth: G.depth[i], edge: f && !Number.isNaN(G.chl[i]) && G.edge[i] < 200 ? G.edge[i] : null, brk: f ? G.brk[i] : null, struct: G.st[i], warm: f && deep ? deep.warm(c.d, lat, lon) : null, spd: c.cg ? bil(c.cg.spd, c.cg.cw, lat, lon) : null, weed: c.wd ? c.wd.f[i] : null }; };
function rate(d, lat, lon, c = context(d)) {
  const i = cell(lat, lon); if (i < 0 || G.land[i]) return null;
  const p = place(c, i, lat, lon, warm(c, lat, lon)), ns = nearStruct(lat, lon); if (ns) p.struct = Math.exp(-(Math.max(0, ns.d - .3) ** 2));
  const base = WM.baseOf(p, c.t), own = WM.factors(p, c.t), R = WM.reports(trips, lat, lon, Date.parse(d + 'T12:00'), base, L), f = { ...own, ...R.f };
  return { i, p, ns, base, own, f, R, score: WM.score(WM.lodds(base, f, L.w)), run: dist ? dist[i] : null, w: c.k >= 0 ? weather(lat, lon, c.k) : null };
}
const keyOf = d => [d, S.port, S.range, rev, S.port === 'me' ? S.me : ''].join();
function solve(d) {
  const key = keyOf(d); if (cache.has(key)) return cache.get(key);
  const c = context(d), sc = new Float32Array(N).fill(NaN), Q = 6, cw = Math.ceil(GW / Q) + 1, ch = Math.ceil(GH / Q) + 1, coarse = new Float32Array(cw * ch), dt = new Float32Array(cw * ch), ms = Date.parse(d + 'T12:00');
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) { const a = 31 - y * Q / GH * 6.7, o = -84.5 + x * Q / GW * 5.6; if (WM.nm(a, o, PORTS[S.port][1], PORTS[S.port][2]) > S.range + 15) continue; dt[y * cw + x] = warm(c, a, o); if (trips.length) { const f = WM.reports(trips, a, o, ms, WM.baseOf({ lat: a, lon: o }, c.t), L).f; for (const k in f) coarse[y * cw + x] += Math.log(f[k]); } }
  const at = (g, x, y) => { const u = x / Q, v = y / Q, i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, k = j * cw + i; return (g[k] * (1 - a) + g[k + 1] * a) * (1 - b) + (g[k + cw] * (1 - a) + g[k + cw + 1] * a) * b; };
  for (let i = 0; i < N; i++) { if (G.land[i] || dist[i] > S.range || G.depth[i] < 40) continue; const x = i % GW, y = (i - x) / GW, a = cLat(i), o = cLon(i); if (closed(a, o)) continue; const p = place(c, i, a, o, at(dt, x + .5, y + .5)); sc[i] = WM.score(WM.lodds(WM.baseOf(p, c.t), WM.factors(p, c.t), L.w) + at(coarse, x + .5, y + .5)); }
  const m = smooth(sc), order = []; for (let i = 0; i < N; i++) if (m[i] > 0) order.push(i);
  // Within 2 points is a tie, and the shorter run wins it.
  const rank = i => Math.round(m[i] / 2) * 1000 - dist[i]; order.sort((a, b) => rank(b) - rank(a));
  const pick = [], gap = Math.max(6, S.range / 9); for (const i of order) { if (pick.length === 5) break; if (pick.every(q => WM.nm(cLat(i), cLon(i), cLat(q), cLon(q)) >= gap)) pick.push(i); }
  const snap = i => { const n = nearStruct(cLat(i), cLon(i)), a = n && n.d < 1.1 ? n.p[0] : cLat(i), o = n && n.d < 1.1 ? n.p[1] : cLon(i); return { lat: a, lon: o, ...(rate(d, a, o, c) || rate(d, cLat(i), cLon(i), c)) }; }; // a wreck or reef in the best cell gives the exact numbers
  const r = { sc, k: c.k, spots: pick.map(snap).sort((a, b) => Math.round(b.score / 2) - Math.round(a.score / 2) || a.run - b.run) };
  r.top = r.spots[0]?.score ?? null; r.sea = r.spots[0]?.w || null; r.grade = grade(r.sea);
  if (cache.size > 40) cache.clear(); cache.set(key, r); return r;
}
function sun(d, lat, lon) { // sunrise and sunset, good to a few minutes
  const n = Math.round(noon(d) / 864e5 + 2440587.5 - 2451545), M = (357.5291 + .98560028 * (n - lon / 360)) * Math.PI / 180, C = 1.9148 * Math.sin(M) + .02 * Math.sin(2 * M), l = (M * 180 / Math.PI + C + 282.9372) * Math.PI / 180, tr = 2451545 + n - lon / 360 + .0053 * Math.sin(M) - .0069 * Math.sin(2 * l), dc = Math.asin(Math.sin(l) * .39779), h = Math.acos((Math.sin(-.833 * Math.PI / 180) - Math.sin(lat * Math.PI / 180) * Math.sin(dc)) / (Math.cos(lat * Math.PI / 180) * Math.cos(dc))) / 2 / Math.PI;
  return [tr - h, tr + h].map(j => { const p = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts((j - 2440587.5) * 864e5); return +p.find(q => q.type === 'hour').value * 60 + +p.find(q => q.type === 'minute').value; });
}
const clock = m => { m = Math.round(m / 5) * 5; const h = Math.floor(m / 60) % 24; return `${h % 12 || 12}:${String(m % 60).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };

// ---------- page ----------
const week = () => Array.from({ length: 8 }, (_, i) => addDay(today(), i));
const moonName = d => ['new moon', 'waxing crescent', 'first quarter', 'waxing gibbous', 'full moon', 'waning gibbous', 'last quarter', 'waning crescent'][Math.floor(WM.phase(noon(d)) * 8 + .5) % 8];
const hm = h => { const m = Math.round(h * 60 / 5) * 5; return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`; };
let job = 0, chosen = false; // opens on the best fishable day until someone picks a day
function refresh() { // chosen day first, then the rest of the week
  if (!G || !dist) return; sel = solve(day); showDay(); relayer(); paint(); draw(); const my = ++job, w = week(); days(); let i = 0;
  const next = () => { if (my !== job) return; if (i < w.length) { solve(w[i++]); days(); setTimeout(next, 0); } else headline(); }; setTimeout(next, 30);
}
function days() {
  const w = week(), have = $('days').children.length;
  const html = w.map(d => { const r = cache.get(keyOf(d)), g = r?.grade; return [d, `<span>${d === today() ? 'Today' : fmt(d, { weekday: 'short' })} ${fmt(d, { day: 'numeric' })}</span><b>${r ? r.top == null ? '–' : sh(r.top) : '…'}</b>${r ? g ? `<span>${r.sea[3].toFixed(r.sea[3] < 10 ? 1 : 0)} ft</span><span class="${g[0]}">${g[1]}</span>` : '<span class="soft">Season only</span>' : ''}`]; });
  if (have !== w.length) $('days').innerHTML = w.map(d => `<button data-d="${d}"></button>`).join('');
  html.forEach(([d, h], i) => { const b = $('days').children[i]; b.dataset.d = d; if (b.innerHTML !== h) b.innerHTML = h; b.setAttribute('aria-pressed', d === day); });
}
function headline() {
  const w = week().map(d => [d, solve(d)]).filter(r => r[1].top != null), p = PORTS[S.port][0], sea = w.filter(r => r[1].grade);
  if (!w.length) { $('head').textContent = 'No wahoo water in range'; $('sub').textContent = `Nothing deep enough within ${S.range} nautical miles of ${p}. Try a longer run.`; return; }
  const name = d => d === today() ? 'Today' : fmt(d, { weekday: 'long' });
  if (!sea.length) { $('head').textContent = `${name(w[0][0])}: season and moon only`; $('sub').textContent = `There is no current sea or water forecast, so scores from ${p} use depth, season and moon.`; return; }
  const ok = sea.filter(r => r[1].grade[0] === 'go'), by = (a, b) => Math.round(b[1].top / 2) - Math.round(a[1].top / 2) || a[1].sea[3] - b[1].sea[3];
  if (!ok.length) { const c = [...sea].sort((a, b) => a[1].sea[3] - b[1].sea[3])[0]; $('head').textContent = `No good day yet from ${p}`; $('sub').textContent = `The calmest is ${name(c[0])}, with ${c[1].sea[3].toFixed(1)} ft seas at the best spot. Your limit is ${S.seas} ft.`; return; }
  const [d, r] = ok.sort(by)[0], s = r.spots[0]; if (!chosen) { chosen = true; if (d !== day) { day = d; refresh(); return; } }
  $('head').textContent = `${name(d)} looks best from ${p}`; $('sub').textContent = `Score ${sh(r.top)} at ${s.run.toFixed(0)} nautical miles out, with seas around ${r.sea[3].toFixed(1)} ft and wind up to ${r.sea[5].toFixed(0)} knots.`;
}
function why(s) {
  const rows = [['Season and area', s.base / (1 - s.base) / (WM.AVG / (1 - WM.AVG)), `${(s.base * 100).toFixed(1)}% of past offshore trips caught one`]], p = s.p;
  const says = { temp: () => p.sst.toFixed(1) + '°F', clar: () => Number.isNaN(p.chl) ? 'hidden by cloud' : p.chl <= .25 ? 'clean blue' : p.chl <= .5 ? 'blue-green' : 'green or silty', depth: () => depthT(p.depth), edge: () => p.edge < 1 ? 'on the edge' : p.edge.toFixed(0) + ' nm away', brk: () => p.brk.toFixed(1) + '°F change within 6 nm', moon: () => moonName(day), press: () => s.f.press < 1 ? 'jumping behind a front' : 'no big jump', wind: () => s.f.wind < 1 ? 'windy day' : 'light enough', trips: () => s.R.n ? `${s.R.w} of ${s.R.n} this week had wahoo` : 'earlier trips near here', struct: () => s.ns && s.ns.d < 2 ? `${s.ns.d < .2 ? 'on' : s.ns.d.toFixed(1) + ' nm from'} ${structName(s.ns.p)}` : 'close by', warm: () => `68°F water starts ${p.warm > 640 ? 'below 640' : 'about ' + Math.round(p.warm / 10) * 10} ft down`, weed: () => `seen by satellite, may be ${p.weed > .5 ? 'close' : 'in the area'}` };
  for (const k in s.f) rows.push([NAMES[k], s.f[k] ** (L.w[WM.ALIAS[k] || k] ?? 1), says[k]()]);
  return `<div class="fx">${rows.map(([n, v, t]) => { const x = Math.max(-1, Math.min(1, Math.log2(v) / 2)) * 50; return `<span>${n}: <span class="soft">${esc(t)}</span></span><i style="--l:${x < 0 ? 50 + x : 50}%;--w:${Math.max(1, Math.abs(x))}%;--c:${x < 0 ? 'var(--soft)' : 'var(--hot)'}"></i><span class="num">×${v.toFixed(2)}</span>`; }).join('')}</div>`;
}
const depthT = z => z >= 1250 ? 'over 1,250 ft' : `about ${Math.round(z / 10) * 10} ft`;
function showDay() {
  const r = sel, f = r.k >= 0, pt = PORTS[S.port];
  $('spotH').textContent = `Best spots, ${fmt(day, { weekday: 'long', month: 'long', day: 'numeric' })}`;
  $('spotN').textContent = !r.spots.length ? `No water over 40 ft within ${S.range} nautical miles.` : f ? 'Spots within about 5 points of each other are close to a tie.' : 'No water forecast for this day. These use depth, season, moon and your trips.';
  const s = r.spots[0] || { lat: pt[1], lon: pt[2] }, [up, dn] = sun(day, s.lat, s.lon), ti = feed?.tides?.[tidePort()] || [], k = feed?.tide0 ? Math.round((Date.parse(day) - Date.parse(feed.tide0)) / 864e5) : -1, td = ti.map(t => [Math.abs(t) - k * 1440, t > 0]).filter(t => t[0] >= 180 && t[0] <= 1320);
  // GPS numbers first
  const where = q => q.ns && q.ns.d < .2 ? structName(q.ns.p) : '';
  $('go').innerHTML = r.spots.length ? `<p>Best spot ${day === today() ? 'today' : fmt(day, { weekday: 'long' })}${where(s) ? ', on ' + esc(where(s)) : ''}</p><p class="gps num">${pos(s.lat, s.lon)}</p><p class="num soft">${s.lat.toFixed(5)}, ${s.lon.toFixed(5)}</p><p>Score ${sh(s.score)}, ${s.run.toFixed(0)} nm out, ${depthT(s.p.depth)} deep${s.w ? `, <span class="${grade(s.w)[0]}">${grade(s.w)[1].toLowerCase()}</span> at ${s.w[3].toFixed(1)} ft` : ''}</p>${upText(s, day)}<div class="act"><button class="b p" data-copy="0">Copy GPS</button><button class="b" data-go="0">Show on map</button></div><ol class="more num">${r.spots.slice(1).map((q, i) => `<li><button data-go="${i + 1}"><b>${i + 2}</b><span>${pos(q.lat, q.lon)}</span><strong>${sh(q.score)}</strong></button></li>`).join('')}</ol>` : '';
  // Hour by hour at the best spot, and a plan built from it
  const hrs = [], tides = td.map(t => t[0]); for (let m = Math.floor(up / 60) * 60; m <= dn + 30; m += 60) { const h = WM.hour(m + 30, up, dn, tides); hrs.push([m, (s.score || 50) + 12 * Math.log2(h.light * h.tide)]); }
  const lo = Math.min(...hrs.map(h => h[1])) - 4, hi = Math.max(...hrs.map(h => h[1]));
  let plan = '';
  if (r.spots.length) {
    const t1 = s.run / S.kts * 60, leave = up - 30 - t1, back = q => dn - q.run / S.kts * 60, late = td.filter(t => t[0] > up + 120), steps = [];
    steps.push(leave >= 120 ? `<b>${clock(leave)}</b> Leave the inlet. It is ${hm(s.run / S.kts)} to spot 1.` : `<b>${clock((leave + 1440) % 1440)}</b> You would have to leave this early to make dawn at spot 1. It is ${hm(s.run / S.kts)} each way, so a closer spot may suit you better.`, `<b>${clock(up - 30)}</b> Work spot 1 through the dawn bite, until about ${clock(up + 75)}.`);
    const n = r.spots.map((q, i) => [i, q, WM.nm(s.lat, s.lon, q.lat, q.lon)]).slice(1).sort((x, y) => x[2] - y[2])[0], tide = late.find(t => t[0] + 30 < back(n ? n[1] : s));
    if (tide && n) steps.push(`<b>${clock(tide[0] - 45 - n[2] / S.kts * 60)}</b> Run ${n[2].toFixed(0)} nm to spot ${n[0] + 1}. Fish the ${tide[1] ? 'high' : 'low'} tide change around ${clock(tide[0])}.`); else if (tide) steps.push(`<b>${clock(tide[0] - 45)}</b> Fish the ${tide[1] ? 'high' : 'low'} tide change around ${clock(tide[0])}.`);
    steps.push(`<b>${clock(back(tide && n ? n[1] : s))}</b> Head in by now to be back at sunset.`); plan = `<ol class="steps">${steps.map(x => `<li>${x}</li>`).join('')}</ol>`;
  }
  $('hrs').innerHTML = `<h3>Score by the hour, spot 1</h3><div class="hb" role="img" aria-label="${hrs.map(h => `${clock(h[0])} ${sh(h[1])}`).join(', ')}">${hrs.map(h => `<div class="${h[1] > hi - 1 ? 'pk' : ''}"><em>${sh(h[1])}</em><i style="height:${Math.max(4, (h[1] - lo) / (hi - lo) * 100)}%"></i><span>${(Math.floor(h[0] / 60) % 12 || 12) + (h[0] < 720 ? 'a' : 'p')}</span></div>`).join('')}</div>${plan ? `<h3 style="margin-top:16px">Plan for the day</h3>${plan}` : ''}<p class="soft" style="font-size:14px;margin-top:8px">${td.length ? `Inlet tides: ${td.filter(t => t[0] > up - 90 && t[0] < dn + 60).map(t => `${t[1] ? 'high' : 'low'} ${clock(t[0])}`).join(', ')}. They can be off by an hour or more offshore. ` : 'No tide times for this day. '}Dawn, dusk and tide weights come from captains. The catch records have no clock times to test them.</p>`;
  $('spots').innerHTML = r.spots.map((s, i) => { const b = WM.bearing(pt[1], pt[2], s.lat, s.lon), g = grade(s.w); return `<li class="spot"><div class="sh"><b>${i + 1}</b><div><h3><button data-go="${i}">${s.run.toFixed(0)} nm ${compass(b)}</button></h3><p class="pos num">${pos(s.lat, s.lon)}</p><p class="soft">Bearing from the inlet ${String(Math.round(b)).padStart(3, '0')}°, ${hm(s.run / S.kts)} at ${S.kts} knots, ${s.p.sst != null ? s.p.sst.toFixed(1) + '°F, ' : ''}${depthT(s.p.depth)} deep.${s.ns && s.ns.d < 1.5 ? ` ${s.ns.d < .2 ? 'On' : 'Near'} ${esc(structName(s.ns.p))}.` : ''}</p>${s.w ? `<p><span class="${g[0]}">${g[1]}</span>: ${s.w[3].toFixed(1)} ft every ${s.w[4].toFixed(0)} s, wind ${s.w[5].toFixed(0)} kt, current ${(s.p.spd ?? s.w[1] / 1.852).toFixed(1)} kt</p>` : ''}${upText(s, day)}</div><div class="sc"><strong>${sh(s.score)}</strong><small>score</small></div></div><details><summary>Why this spot</summary>${why(s)}</details><div class="act"><button class="b" data-copy="${i}">Copy GPS</button><a class="b" href="https://www.google.com/maps/search/?api=1&query=${s.lat.toFixed(5)},${s.lon.toFixed(5)}" target="_blank" rel="noopener">Open in Maps</a><button class="b" data-log="${i}">Report a trip here</button></div></li>`; }).join('');
  $('farN').textContent = week().includes(day) ? 'Past the forecast, only season, moon and depth count.' : `Showing ${fmt(day, { month: 'long', day: 'numeric', year: 'numeric' })}, a ${moonName(day)}.`;
}

// ---------- map ----------
const cv = $('cv'), cx = cv.getContext('2d'), sea = document.createElement('canvas'), shore = document.createElement('canvas'); sea.width = GW; sea.height = GH; shore.width = W; shore.height = H;
const PK = [[30, 226, 236, 243], [45, 243, 214, 229], [55, 240, 166, 206], [65, 219, 75, 155], [74, 160, 8, 95], [86, 84, 0, 52]], TS = [[62, 46, 48, 130], [68, 48, 108, 190], [72, 64, 176, 190], [75, 190, 222, 150], [77, 252, 217, 90], [79, 245, 140, 60], [82, 205, 45, 45], [85, 120, 15, 35]], CS = [[-1.2, 8, 48, 130], [-.85, 20, 96, 180], [-.62, 70, 170, 215], [-.5, 150, 205, 170], [-.1, 170, 175, 80], [.5, 130, 95, 45]];
const DS = [[60, 214, 238, 240], [130, 128, 200, 214], [300, 48, 134, 176], [600, 20, 78, 130], [1200, 8, 34, 74]], VS = [[0, 232, 240, 244], [.5, 160, 208, 226], [1, 86, 160, 206], [2, 40, 86, 170], [3, 90, 40, 140], [4, 170, 20, 110]];
const mix = (st, v) => { let i = 0; while (i < st.length - 2 && v > st[i + 1][0]) i++; const a = st[i], b = st[i + 1], t = Math.max(0, Math.min(1, (v - a[0]) / (b[0] - a[0]))); return [1, 2, 3].map(k => a[k] + (b[k] - a[k]) * t); };
const bar = (st, l) => `<div class="g"><u style="background:linear-gradient(90deg,${st.map(c => `rgb(${c.slice(1).join()}) ${((c[0] - st[0][0]) / (st.at(-1)[0] - st[0][0]) * 100).toFixed(0)}%`).join()})"></u><span>${l.map(t => `<b>${t}</b>`).join('')}</span></div>`;
const KEYS = { Score: () => bar(PK, ['Poor', 'Average', 'Best']) + '<span>Gray water is out of range, too shallow or off limits.</span>', Temperature: () => bar(TS, ['62°F', '70', '78', '85°F']), 'Water color': () => bar(CS, ['Clean blue', 'Green', 'Silty']) + '<span>Gray is hidden by cloud.</span>', Weedlines: () => { if (!weed) return '<span>The weedline map could not be loaded. Reopen the app with a signal to try again.</span>'; const off = weed.views.map(v => `${fmt(v.day, { month: 'short', day: 'numeric' })} ${Math.round(v.clear * 100)}%`).join(', '); return `<span><i class="sq" style="background:#ffd60a"></i>Weed on the satellite</span>${dayIx(day) >= 0 ? `<span><i class="sq" style="background:#ff7a00;border-radius:50%"></i>Where the current may carry it by ${fmt(day, { weekday: 'long' })}</span>` : ''}<span><i class="sq" style="background:#12406e"></i>Clear, no weed</span><span><i class="sq" style="background:#9aa3a8"></i>Cloud</span><span class="soft">Newest pass ${esc(fmt(weed.newest, { month: 'long', day: 'numeric' }))}. Offshore water in clear view: ${esc(off)}. Each square is about 0.9 nm, so thin or broken lines can be missed.</span>`; },
  Bottom: () => bar(DS, ['60 ft', '200', '500', '1,200+']) + '<span><i class="sq" style="background:#fff;transform:rotate(45deg)"></i>Charted wreck</span><span><i class="sq" style="background:#ffd60a;border-radius:50%"></i>Artificial reef</span><span class="soft">Tap one for its name and numbers. Wrecks and reefs from 75 to 700 ft are shown.</span>',
  Current: () => cur ? bar(VS, ['0 kt', '1', '2', '4+']) + `<span class="soft">Surface current forecast for ${fmt(day, { weekday: 'long' })} midday. Arrows show which way it flows.</span>` : '<span>The current forecast could not be loaded. Reopen the app with a signal to try again.</span>',
  Photo: () => `<span>NOAA-21 satellite photo, ${esc(photoDay)}. White is cloud. Teal near shore is silt or shallow bottom.</span>` };
function coast() { const x = shore.getContext('2d'), im = x.createImageData(W, H), q = im.data; for (let i = 0, k = 0; i < W * H; i++, k += 4) { if (D[k + 1]) continue; const c = i % W, e = c && D[k - 3] || c < W - 1 && D[k + 5] || i >= W && D[k + 1 - W * 4] || i < W * H - W && D[k + 1 + W * 4]; q[k] = e ? 60 : 250; q[k + 1] = e ? 72 : 248; q[k + 2] = e ? 78 : 243; q[k + 3] = 255; } x.putImageData(im, 0, 0); }
function paint() {
  if (!G || layer === 'Photo') return; const x = sea.getContext('2d'), im = x.createImageData(GW, GH), q = im.data, c = context(day);
  for (let i = 0, k = 0; i < N; i++, k += 4) { let v, p; if (layer === 'Weedlines') { const g = weed?.px; p = G.land[i] ? null : !g || g[i * 4 + 2] === 255 ? [154, 163, 168] : g[i * 4 + 1] ? [255, 214, 10] : (v = Math.min(1, g[i * 4] / 90), [18 + 30 * v, 64 + 90 * v, 110 + 40 * v]); } else if (layer === 'Bottom') { v = G.depth[i]; p = v < 5 ? null : mix(DS, v); } else if (layer === 'Current') { p = c.cg && !G.land[i] ? mix(VS, bil(c.cg.spd, c.cg.cw, cLat(i), cLon(i))) : null; } else if (layer === 'Score') { v = sel?.sc[i]; p = v == null || Number.isNaN(v) ? null : mix(PK, v); } else if (layer === 'Temperature') { v = G.sst[i]; p = Number.isNaN(v) ? null : mix(TS, v); } else { v = G.chl[i]; p = Number.isNaN(v) ? null : mix(CS, Math.log10(v)); } p ||= [207, 214, 218]; q[k] = p[0]; q[k + 1] = p[1]; q[k + 2] = p[2]; q[k + 3] = 255; }
  x.putImageData(im, 0, 0);
}
function draw() {
  const w = cv.clientWidth, h = cv.clientHeight; if (!w) return; const r = Math.min(devicePixelRatio || 1, 2); cv.width = w * r; cv.height = h * r; cx.setTransform(r, 0, 0, r, 0, 0);
  const ky = h / (view.h / 6.7 * H), kx = ky * AS, x0 = w / 2 - X(view.o) * kx, y0 = h / 2 - Y(view.a) * ky, px = o => x0 + X(o) * kx, py = a => y0 + Y(a) * ky, ph = layer === 'Photo'; T = { kx, ky, x0, y0 };
  cx.fillStyle = '#cfd6da'; cx.fillRect(0, 0, w, h); if (!G) return; cx.imageSmoothingEnabled = layer !== 'Weedlines'; cx.imageSmoothingQuality = 'high'; cx.drawImage(ph && P ? P : sea, x0, y0, W * kx, H * ky); cx.imageSmoothingEnabled = true; if (!ph) cx.drawImage(shore, x0, y0, W * kx, H * ky);
  const inB = (x, y) => x > -10 && y > -10 && x < w + 10 && y < h + 10, wl = layer === 'Weedlines';
  if (weed && layer === 'Score') { const q = W / GW * kx, z = H / GH * ky; cx.fillStyle = '#ffd60ad0'; for (const c of weedCells) { const x = x0 + (c % GW) * q, y = y0 + Math.floor(c / GW) * z; if (inB(x, y)) cx.fillRect(x, y, Math.max(q, 2.5), Math.max(z, 2.5)); } }
  if (wl || layer === 'Score') { const wd = dayIx(day) >= 0 && weedDay(day); if (wd) for (const [a, o, cf] of wd.dots) { const x = px(o), y = py(a); if (!inB(x, y) || cf < .08) continue; cx.globalAlpha = .35 + .65 * cf; cx.beginPath(); cx.arc(x, y, Math.max(2.5, Math.min(6, W / GW * kx * .45)), 0, 7); cx.fillStyle = '#ff7a00'; cx.fill(); cx.lineWidth = 1; cx.strokeStyle = '#fff'; cx.stroke(); cx.globalAlpha = 1; } }
  if (layer === 'Current' && cur) { const st = 46; cx.strokeStyle = '#0e1f2b'; cx.lineWidth = 1.6; for (let y = st / 2; y < h; y += st) for (let x = st / 2; x < w; x += st) { const a = 31 - (y - y0) / ky / H * 6.7, o = -84.5 + (x - x0) / kx / W * 5.6, c = cell(a, o); if (c < 0 || G.land[c]) continue; const [u, v] = curAt(a, o, noon(day)), sp = Math.hypot(u, v); if (sp < .1) continue; const l = 8 + Math.min(sp, 4) * 7, dx = u / sp * l / 2, dy = -v / sp * l / 2; cx.beginPath(); cx.moveTo(x - dx, y - dy); cx.lineTo(x + dx, y + dy); cx.lineTo(x + dx * .4 - dy * .45, y + dy * .4 + dx * .45); cx.moveTo(x + dx, y + dy); cx.lineTo(x + dx * .4 + dy * .45, y + dy * .4 - dx * .45); cx.stroke(); } }
  if (layer === 'Bottom' || view.h < .9 && (layer === 'Score' || layer === 'Current')) for (const p of struct) { const x = px(p[1]), y = py(p[0]); if (!inB(x, y)) continue; const R = layer === 'Bottom' ? 4.5 : 3.5; cx.beginPath(); if (p[2] === 'w') { cx.moveTo(x, y - R - 1); cx.lineTo(x + R + 1, y); cx.lineTo(x, y + R + 1); cx.lineTo(x - R - 1, y); cx.closePath(); cx.fillStyle = '#fff'; } else { cx.arc(x, y, R, 0, 7); cx.fillStyle = '#ffd60a'; } cx.fill(); cx.lineWidth = 1.4; cx.strokeStyle = '#0e1f2b'; cx.stroke(); }
  const F = 'Archivo,Arial,sans-serif', txt = (t, x, y, f, al = 'left') => { cx.font = f + ' ' + F; cx.textAlign = al; cx.lineJoin = 'round'; cx.lineWidth = 4; cx.strokeStyle = ph ? '#000b' : '#fffd'; cx.strokeText(t, x, y); cx.fillStyle = ph ? '#fff' : '#0e1f2b'; cx.fillText(t, x, y); };
  const used = []; for (const lv of [100, 200, 300, 600]) { cx.strokeStyle = ph ? '#ffffff99' : '#1c4a6090'; cx.lineWidth = 1.1; cx.setLineDash(lv === 100 ? [5, 4] : []); let best = null; for (const p of lines[lv]) { cx.beginPath(); for (let i = 0; i < p.length; i += 2) { const x = x0 + p[i] * kx, y = y0 + p[i + 1] * ky; i ? cx.lineTo(x, y) : cx.moveTo(x, y); if (x > 40 && x < w - 90 && y > 40 && y < h - 90 && p.length > 60 && !used.some(u => Math.hypot(u[0] - x, u[1] - y) < 60)) { const s = -Math.abs(y - h * .2); if (!best || s > best[2]) best = [x, y, s]; } } cx.stroke(); } if (best) { used.push(best); cx.setLineDash([]); txt(lv + ' ft', best[0], best[1] + 4, '600 13px', 'center'); } } cx.setLineDash([]);
  const pt = PORTS[S.port], e = pt[3] === 'e'; cx.strokeStyle = ph ? '#fff' : '#0e1f2b'; cx.lineWidth = 1.5; cx.setLineDash([2, 6]); cx.beginPath(); cx.arc(px(pt[2]), py(pt[1]), S.range / 60 / 6.7 * H * ky, 0, 7); cx.stroke(); cx.setLineDash([]); cx.fillStyle = '#0e1f2b'; cx.fillRect(px(pt[2]) - 5, py(pt[1]) - 5, 10, 10); txt(pt[0], px(pt[2]) + (e ? -10 : 10), py(pt[1]) + 5, '700 14px', e ? 'right' : 'left');
  for (const t of trips) { const x = px(t.lon), y = py(t.lat), y1 = WM.hit(t); cx.beginPath(); cx.arc(x, y, 6, 0, 7); cx.fillStyle = y1 ? '#ffd400' : '#fff'; cx.fill(); cx.lineWidth = 2; cx.strokeStyle = '#0e1f2b'; cx.stroke(); }
  (sel?.spots || []).forEach((s, i) => { const x = px(s.lon), y = py(s.lat), bx = x + (e ? 27 : 0), by = y - (e ? 0 : 27); cx.strokeStyle = '#0e1f2b'; cx.lineWidth = 2; cx.beginPath(); cx.moveTo(x, y); cx.lineTo(bx, by); cx.stroke(); cx.beginPath(); cx.arc(x, y, 4, 0, 7); cx.fillStyle = '#fff'; cx.fill(); cx.stroke(); cx.beginPath(); cx.arc(bx, by, 14, 0, 7); cx.fillStyle = '#0e1f2b'; cx.fill(); cx.strokeStyle = '#fff'; cx.stroke(); cx.fillStyle = '#fff'; cx.textAlign = 'center'; cx.font = '700 15px ' + F; cx.fillText(i + 1, bx, by + 5); });
  if (mark) { const x = px(mark[1]), y = py(mark[0]); for (const [c, l] of [['#fff', 5], ['#0e1f2b', 2]]) { cx.strokeStyle = c; cx.lineWidth = l; cx.beginPath(); cx.moveTo(x - 11, y); cx.lineTo(x + 11, y); cx.moveTo(x, y - 11); cx.lineTo(x, y + 11); cx.stroke(); } }
}
function home() { const p = PORTS[S.port], h = Math.max(1.2, Math.min(6.2, S.range / 60 * (p[3] === 'g' ? 1.7 : 2.7))), k = S.range / 60 * .5; view = { a: Math.max(24.3 + h * .3, p[1] - (p[3] === 'g' ? k * .3 : p[3] === 'k' ? k * .4 : 0)), o: p[2] + (p[3] === 'g' ? -k * 1.1 : p[3] === 'e' ? Math.min(.45, k * .5) : 0), h }; }
function say(a, o) { if (!G) return; const s = rate(day, a, o); $('logPin').hidden = !(mark && s); if (!s) { $('read').textContent = 'Land or outside the map'; return; }
  if (layer === 'Weedlines' && weed) { const k = cell(a, o) * 4, g = weed.px; $('read').textContent = `${pos(a, o)}: ${g[k + 2] === 255 ? 'hidden by cloud' : (g[k + 1] ? 'weed' : 'clear water, no weed') + ' on ' + fmt(addDay(weed.newest, -g[k + 2]), { month: 'short', day: 'numeric' })}`; return; }
  const nst = nearStruct(a, o); if (nst && nst.d < Math.max(.3, view.h * 1.2) && (layer === 'Bottom' || view.h < .9)) { const t = nst.p[3] || (nst.p[2] === 'w' ? 'charted wreck' : 'artificial reef'); $('read').textContent = `${t[0].toUpperCase() + t.slice(1)}: ${pos(nst.p[0], nst.p[1])}, about ${nst.p[4]} ft, score ${sh(s.score)}`; return; }
  $('read').textContent = `${pos(a, o)}: score ${sh(s.score)}${s.run < 1e8 ? `, ${s.run.toFixed(0)} nm` : ''}. ${s.p.sst != null && !Number.isNaN(s.p.sst) ? s.p.sst.toFixed(1) + '°F, ' : ''}${depthT(s.p.depth)}${closed(a, o) ? '. Off limits in this app' : ''}`; }
const zoom = f => { view.h = Math.max(.12, Math.min(6.9, view.h * f)); draw(); }, geo = (x, y) => { const r = cv.getBoundingClientRect(); return [31 - (y - r.top - T.y0) / T.ky / H * 6.7, -84.5 + (x - r.left - T.x0) / T.kx / W * 5.6]; };
$('zin').onclick = () => zoom(.7); $('zout').onclick = () => zoom(1.43);
const pts = new Map(); let moved = 0;
cv.onpointerdown = e => { pts.set(e.pointerId, [e.clientX, e.clientY]); moved = 0; if (e.pointerType === 'mouse' || pts.size > 1) cv.setPointerCapture(e.pointerId); };
cv.onpointermove = e => { const p = pts.get(e.pointerId); if (!p) return; const was = [...pts.values()].map(a => [...a]), dx = e.clientX - p[0], dy = e.clientY - p[1]; if (Math.hypot(dx, dy) < 3 && !moved) return; p[0] = e.clientX; p[1] = e.clientY; moved = 1; if (pts.size === 2) { const a = [...pts.values()], d = v => Math.hypot(v[0][0] - v[1][0], v[0][1] - v[1][1]); view.h = Math.max(.12, Math.min(6.9, view.h * d(was) / Math.max(d(a), 1))); } const f = 1 / pts.size; view.o -= dx * f / T.kx / W * 5.6; view.a += dy * f / T.ky / H * 6.7; draw(); };
cv.onpointerup = cv.onpointercancel = e => pts.delete(e.pointerId); cv.onclick = e => { if (moved) return; mark = geo(e.clientX, e.clientY); say(...mark); draw(); };
$('logPin').onclick = () => openForm(...mark);
$('layers').innerHTML = Object.keys(KEYS).map(n => `<button aria-pressed="${n === layer}">${n}</button>`).join(''); 
$('layers').onclick = e => { const b = e.target.closest('button'); if (!b) return; layer = b.textContent; for (const c of $('layers').children) c.setAttribute('aria-pressed', c === b); relayer(); paint(); draw(); };

let weedCells = [];
function weedList() { // biggest weed patches in range, on the Weedlines layer only
  const el = $('weeds'); el.hidden = layer !== 'Weedlines' || !weed || !dist; if (el.hidden) return; const pt = PORTS[S.port], near = weed.lines.map(l => ({ l, d: cell(l[0], l[1]) >= 0 ? dist[cell(l[0], l[1])] : 1e9 })).filter(q => q.d <= S.range).slice(0, 8);
  el.innerHTML = `<h3>${near.length ? `Weed patches within ${S.range} nm, biggest first` : `No weed seen within ${S.range} nm`}</h3>${near.length ? '' : '<p class="soft">Clouds hide a lot, so check the gray areas on the map. Weed is usually thickest from spring through summer.</p>'}<ol>${near.map((q, i) => `<li><div><b class="num">${pos(q.l[0], q.l[1])}</b><p class="soft">${q.d.toFixed(0)} nm out, about ${Math.max(1, q.l[2]).toFixed(0)} nm long, seen ${esc(fmt(addDay(weed.newest, -q.l[4]), { month: 'short', day: 'numeric' }))}</p></div><button class="b" data-w="${i}">Zoom in</button></li>`).join('')}</ol>`;
  el.onclick = e => { const b = e.target.closest('button'); if (!b) return; const l = near[b.dataset.w].l; view = { a: l[0], o: l[1], h: Math.max(.35, l[2] / 60 * 1.6) }; mark = [l[0], l[1]]; draw(); say(l[0], l[1]); cv.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); };
}
const relayer = () => { $('key').innerHTML = KEYS[layer](); weedList(); };

// ---------- controls ----------
const portList = () => { $('port').innerHTML = Object.entries(PORTS).map(([k, p]) => `<option value="${k}">${p[0]}</option>`).join(''); }; portList();
const labels = () => { $('port').value = S.port; for (const k of ['range', 'seas', 'kts']) $(k).value = S[k]; $('rangeO').textContent = S.range + ' nm'; $('seasO').textContent = S.seas + ' ft'; $('ktsO').textContent = S.kts + ' kt'; $('setS').textContent = `Within ${S.range} nm, seas to ${S.seas} ft, ${S.kts} knots`; }; labels();
$('me').onclick = () => { const tell = t => { $('meN').textContent = t; }; if (!navigator.geolocation) return tell('This phone did not share a location. Pick an inlet instead.'); tell('Finding you…');
  navigator.geolocation.getCurrentPosition(p => { const a = +p.coords.latitude.toFixed(4), o = +p.coords.longitude.toFixed(4), [k, d] = setMe([a, o]); if (d > 60 || d < 4 || cell(a, o) < 0) { delete PORTS.me; delete S.me; S.port = k; tell(d < 4 ? `You are at ${PORTS[k][0]}.` : `The nearest inlet the app covers is ${PORTS[k][0]}, ${d.toFixed(0)} nm away. It only covers Florida for now.`); } else { S.me = [a, o]; S.port = 'me'; tell(`Starting from the water nearest you. Tides are for ${PORTS[k][0]}.`); } portList(); $('port').value = S.port; $('port').onchange(); }, () => tell('Location is turned off for this app. Pick an inlet instead.'), { timeout: 12000, maximumAge: 3e4 }); };
let wait = 0; const later = f => { clearTimeout(wait); wait = setTimeout(f, 140); };
$('port').onchange = () => { S.port = $('port').value; S.range = { g: 80, e: 40, k: 40 }[PORTS[S.port][3]]; mem.set('set', S); labels(); if (!G) return; dist = sail(S.port); mark = null; if (dayIx(day) >= 0) chosen = false; home(); refresh(); if (HOSTED) liveTide(); };
for (const k of ['range', 'seas', 'kts']) $(k).oninput = () => { S[k] = +$(k).value; labels(); later(() => { mem.set('set', S); if (k === 'range') home(); else if (k === 'seas') { for (const r of cache.values()) r.grade = grade(r.sea); } refresh(); }); };
$('days').onclick = e => { const b = e.target.closest('button'); if (b) { chosen = true; day = b.dataset.d; $('date').value = ''; refresh(); } };
$('date').min = today(); $('date').onchange = () => { if ($('date').value) { chosen = true; day = $('date').value; refresh(); } };
$('spots').onclick = $('go').onclick = async e => { const b = e.target.closest('button'); if (!b || !sel) return; const d = b.dataset, s = sel.spots[d.go ?? d.copy ?? d.log]; if (d.go) { view = { a: s.lat, o: s.lon, h: .7 }; mark = null; draw(); say(s.lat, s.lon); cv.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } else if (d.log) openForm(s.lat, s.lon); else { try { await navigator.clipboard.writeText(pos(s.lat, s.lon)); b.textContent = 'Copied'; } catch { b.textContent = 'Select the numbers above'; } setTimeout(() => b.textContent = 'Copy GPS', 1600); } };
function tab(t) { for (const k of ['plan', 'trips', 'how']) $(k).hidden = k !== t; for (const b of document.querySelectorAll('.tabs button')) b.dataset.t === t ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'); scrollTo(0, 0); if (t === 'plan') draw(); }
document.querySelector('.tabs').onclick = e => { const b = e.target.closest('button'); if (b) tab(b.dataset.t); };

// ---------- trips ----------
function parse(s) { const n = (s.match(/\d+(?:\.\d+)?/g) || []).map(Number); let a, o; if (n.length === 2) [a, o] = n; else if (n.length === 4) { a = n[0] + n[1] / 60; o = n[2] + n[3] / 60; } else if (n.length === 6) { a = n[0] + n[1] / 60 + n[2] / 3600; o = n[3] + n[4] / 60 + n[5] / 3600; } else return null; return a >= 24 && a <= 31.2 && o >= 78.5 && o <= 85 ? [a, -o] : null; }
function openForm(a, o) { $('form').reset(); $('fErr').textContent = ''; $('fDate').max = today(); $('fDate').value = day <= today() ? day : today(); if (a != null) $('fPos').value = pos(a, o); $('dlg').showModal(); }
$('add').onclick = () => openForm(); $('fNo').onclick = () => $('dlg').close();
$('form').onsubmit = async e => {
  e.preventDefault(); const p = parse($('fPos').value), out = document.querySelector('[name=out]:checked')?.value, bad = m => { $('fErr').textContent = m; };
  if (!p) return bad('Enter a position off Florida, such as 26°09.8′N 83°02.9′W or 26.164, -83.049.');
  if (!out || !$('fDate').value || $('fDate').value > today()) return bad('Pick what happened and a date that is not in the future.');
  if (!store) return bad('Trips can\'t be saved here yet. Open the app while signed in and try again.');
  if (!G) return bad('The water data is still loading. Try again in a moment.');
  const d = $('fDate').value, r = rate(d, ...p); if (!r) return bad('That position is on land. Check the numbers.');
  const t = { date: d, lat: +p[0].toFixed(5), lon: +p[1].toFixed(5), kind: $('fKind').value, out, bait: $('fBait').checked, note: $('fNote').value.trim().slice(0, 600), port: S.port, base: r.base, f: Object.fromEntries(Object.entries(r.own).map(([k, v]) => [k, +v.toFixed(4)])), score: sh(r.score), full: dayIx(d) >= 0, made: new Date().toISOString() };
  $('fSave').disabled = true; try { await store.put('t' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), t); $('dlg').close(); $('form').reset(); tab('trips'); } catch { bad('The trip did not save. Check your connection and try again. Your entry is still here.'); } $('fSave').disabled = false;
};
function setTrips(a) { trips = a.filter(t => t && t.date && isFinite(t.lat) && isFinite(t.lon)).sort((p, q) => q.date.localeCompare(p.date)); L = WM.learn(trips); rev++; showTrips(); refresh(); }
const OUT = { caught: 'Caught wahoo', seen: 'Saw or hooked wahoo', none: 'No wahoo' };
function showTrips() {
  const own = trips.filter(t => t.kind !== 'heard'), h = own.filter(WM.hit), avg = a => a.length ? Math.round(a.reduce((s, t) => s + (t.score || 0), 0) / a.length) : null, b = own.filter(t => !WM.hit(t));
  $('stats').innerHTML = [[own.length, own.length === 1 ? 'trip logged' : 'trips logged'], [h.length, 'with wahoo'], ...(h.length && b.length ? [[avg(h), 'average score, wahoo trips'], [avg(b), 'average score, blank trips']] : [])].map(([n, t]) => `<div><strong>${n}</strong>${t}</div>`).join('');
  if (store) $('logN').textContent = trips.length ? '' : 'No trips yet. Your first report goes here.';
  $('log').innerHTML = trips.map(t => `<li class="trip"><div><b>${OUT[t.out] || ''}</b>${t.kind === 'heard' ? ' (heard)' : ''}<p>${esc(fmt(t.date, { month: 'short', day: 'numeric', year: 'numeric' }))}, forecast score ${esc(t.score)}</p><p class="num soft">${pos(t.lat, t.lon)}</p>${t.bait ? '<p class="soft">Mahi or tuna around</p>' : ''}${t.note ? `<p>${esc(t.note)}</p>` : ''}</div><button class="b" data-x="${esc(t.id)}">Delete</button></li>`).join('');
  $('learnN').textContent = own.length < WM.MIN_TRIPS ? `The score uses the research weights. Below is what your ${own.length} ${own.length === 1 ? 'trip suggests' : 'trips suggest'} so far. It is not used until you have logged ${WM.MIN_TRIPS}.` : 'You have enough trips for these to adjust the score, by 25% at most.';
  $('learn').innerHTML = `<div class="fx">${WM.G.map(g => { const v = L.seen[g], x = Math.max(-1, Math.min(1, v - 1)) * 50; return `<span>${{ temp: 'Water temperature', clar: 'Water color', depth: 'Depth', edge: 'Edges', struct: 'Wrecks and reefs', weed: 'Weedlines', moon: 'Moon', press: 'Wind and barometer' }[g]}</span><i style="--l:${x < 0 ? 50 + x : 50}%;--w:${Math.max(1, Math.abs(x))}%;--c:${x < 0 ? 'var(--soft)' : 'var(--hot)'}"></i><span class="num">${v.toFixed(2)}</span>`; }).join('')}</div><p class="soft" style="font-size:14px;margin-top:8px">1.00 is the research weight. Higher means your trips say it matters more.</p>`;
}
$('log').onclick = async e => { const b = e.target.closest('button'); if (!b) return; if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'Delete for good?'; setTimeout(() => { delete b.dataset.sure; b.textContent = 'Delete'; }, 4000); return; } b.disabled = true; try { await store.del(b.dataset.x); } catch { b.disabled = false; $('logN').textContent = 'That trip could not be deleted. Try again.'; } };
$('copyLog').onclick = async () => { const s = JSON.stringify(trips); try { await navigator.clipboard.writeText(s); $('copyLog').textContent = 'Copied'; } catch { $('paste').value = s; $('paste').select(); $('copyLog').textContent = 'Select and copy it below'; } setTimeout(() => $('copyLog').textContent = 'Copy log', 2500); };
$('addLog').onclick = async () => { let a; try { a = JSON.parse($('paste').value); if (!Array.isArray(a)) throw 0; } catch { $('logN').textContent = 'That is not a copied log. Copy it again from the other phone.'; return; } const have = new Set(trips.map(t => t.id)), add = a.filter(t => t && /^t[a-z0-9]{6,30}$/.test(t.id) && !have.has(t.id) && OUT[t.out] && /^\d{4}-\d\d-\d\d$/.test(t.date) && isFinite(t.lat) && isFinite(t.lon)); let n = 0; try { for (const { id, ...t } of add) { await store.put(id, t); n++; } $('paste').value = ''; } catch { /* report the count below */ } $('logN').textContent = `Added ${n} of ${add.length} new trips.`; };
async function openStore() {
  $('logN').textContent = 'Loading trips…';
  const db = window.claude?.use ? await window.claude.use('db').catch(() => null) : null;
  if (db) {
    const col = db.collection('trips'), slow = setTimeout(() => $('logN').textContent = 'Trips are taking a while to load.', 1e4);
    col.onSnapshot(s => { clearTimeout(slow); store = { put: (id, t) => col.doc(id).set(t), del: id => col.doc(id).delete() }; setTrips(s.docs.map(d => ({ ...d.data(), id: d.id }))); }, () => { clearTimeout(slow); store = null; $('logN').textContent = 'Trips can\'t be loaded right now. Reopen the app to try again.'; });
    db.doc('feed/latest').onSnapshot(s => { const f = s.exists && s.data(); if (f && Array.isArray(f.days) && (!feed || f.made > feed.made)) { feed = JSON.parse(JSON.stringify(f)); rev++; fresh(); refresh(); } }, () => {});
  } else if (window.claude) $('logN').textContent = 'Sign in to Claude to save and see trips.';
  else { const all = () => mem.get('trips', []), put = a => { if (!mem.set('trips', a)) throw Error('storage'); setTrips(a); }; store = { put: async (id, t) => put([...all().filter(q => q.id !== id), { ...t, id }]), del: async id => put(all().filter(q => q.id !== id)) }; setTrips(all()); }
}

// ---------- data ----------
let satNote = '';
function fresh(msg) {
  const old = feed && (Date.now() - Date.parse(feed.made)) / 36e5, t = feed && new Date(feed.made).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  $('fresh').firstElementChild.textContent = msg || `Forecast from ${t}. ${satNote || `Water temperature from ${feed.sst}, water color from ${feed.sat}.`}${old > 30 ? ' This forecast is getting old.' : ''}`;
}
async function liveTide() { try { const p = tidePort(), t0 = today(), t = await LIVE.tides(p, t0); if (feed.tide0 !== t0) { feed.tide0 = t0; feed.tides = {}; } feed.tides[p] = t; if (sel) showDay(); } catch { /* tide line is left out */ } }
async function liveAlerts() { try { const s = solve(week()[0]).spots[0], p = PORTS[S.port], a = s ? await LIVE.alerts(s.lat, s.lon).catch(() => LIVE.alerts(p[1], p[2])) : []; $('alert').hidden = !a.length; $('alert').firstElementChild.textContent = `Weather Service, near today's best spot: ${a.map(q => `${q.name}${q.until ? ' until ' + new Date(q.until).toLocaleString('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit' }) : ''}`).join('; ')}.`; } catch { $('alert').hidden = true; } }
async function loadWeed() { weed = await LIVE.weed(); weedCells = []; for (let i = 0; i < N; i++) if (weed.px[i * 4 + 1]) weedCells.push(i); weedDays.clear(); rev++; }
async function goLive() {
  fresh('Getting the latest forecast and satellite passes…'); const miss = [];
  try { const f = await LIVE.forecast().catch(() => new Promise(r => setTimeout(r, 3000)).then(LIVE.forecast)); feed = { ...f, tide0: feed.tide0, tides: feed.tides, sst: feed.sst, sat: feed.sat }; rev++; refresh(); await liveTide(); } catch { miss.push('sea forecast'); }
  try { const wet = (a, o) => { const i = cell(Math.min(30.95, a), Math.min(-78.95, o)); return i >= 0 && !G.land[i] && G.depth[i] > 30; }; cur = await LIVE.currents(wet); curGrids.clear(); weedDays.clear(); rev++; } catch { miss.push('current'); }
  try { await loadWeed(); } catch { miss.push('weedline'); }
  try { deep = await LIVE.ocean(); rev++; } catch { miss.push('below-surface'); }
  refresh();
  try { const s = await LIVE.satellites(); if (s.sst || s.chl) { G = makeGrid(s); dist = sail(S.port); rev++; satNote = `Water temperature from ${s.sst ? s.sstDay : feed.sst}, water color from ${s.chl ? s.chlDay : feed.sat}.`; refresh(); } if (!s.sst || !s.chl) miss.push(s.sst ? 'water color' : 'satellite'); } catch { miss.push('satellite'); }
  fresh(); if (miss.length) $('fresh').firstElementChild.textContent += ` No connection to the newest ${miss.join(' and ')} data, so older data is shown.`;
  liveAlerts(); LIVE.photo().then(p => { if (p) { P = p.img; photoDay = p.day; relayer(); draw(); } }).catch(() => {});
}
$('fac').innerHTML = [['Season and area', 'From 82,878 Florida anglers interviewed after offshore trips, 1990 to 2026. The Keys are best from September to March, northeast Florida from December to February, and the southeast coast from September to December. The Gulf side is a guess: only 10 of its trips had a wahoo.', 'Tested on trolling trips'], ['Temperature breaks', 'Water that changes temperature within a few miles did better: about 1.6 times the odds for each extra degree. Used at a lower strength.', 'Tested'], ['Water color', 'All clean blue water did about the same. Past the green cutoff, each doubling of green roughly halved the odds.', 'Tested'], ['Color edges', 'A color line nearby added a little.', 'Tested'], ['Moon', 'The full moon had about 1.6 times the odds of the new moon on longlines. Trolling trips showed a weaker version, best from first quarter to just past full. Used at half strength.', 'Tested on both'], ['Wind', 'Windy days did worse. Trips on days averaging over 14 knots caught wahoo about 40% less often than expected. Rough water makes it harder to fish, so this is partly about the boat.', 'Tested on trolling trips'], ['Barometer', 'The day after a front, when pressure jumps, did about 30% worse. A falling barometer made no difference.', 'Tested on trolling trips'], ['Water temperature', 'Water from 70 to 90°F did about the same once the season was counted. The score drops below 70°F, where few people fished.', 'Partly tested'], ['Depth', 'Best from about 130 to 700 ft. The 500 to 700 ft edge did about 1.4 times as well as expected in the old catches. The shallower part comes from captains.', 'Partly tested'], ['Warm layer below', 'Off northeast Florida, wahoo did better where the warm layer was thin. It made no difference elsewhere, so it only counts there, in deep water.', 'Tested'], ['Wrecks and reefs', 'Being on or near one adds up to 30%, more when current is running over it.', 'Not tested'], ['Weedlines', 'Adds up to 40% near floating weed. It counts for less the farther the current has had to carry it.', 'Not tested'], ['Tide and time of day', 'Used in the hourly score and the day plan. The catch records had no clock times.', 'Not tested'], ['Your trip reports', 'A small nudge of about 4 points at most, near where you fished. The score works the same with none.', 'Limited on purpose']].map(([a, b, t]) => `<li><b>${a} <em class="tag">${t}</em></b>${b}</li>`).join('');
const snap = () => ({ tab: document.querySelector('.tabs [aria-current]').dataset.t, day, open: $('dlg').open, out: document.querySelector('[name=out]:checked')?.id, v: Object.fromEntries(['fDate', 'fKind', 'fPos', 'fNote', 'paste'].map(i => [i, $(i).value])), bait: $('fBait').checked });
async function start(was) {
  if (was?.tab) { tab(was.tab); if (was.day >= today()) { day = was.day; chosen = true; } if (was.open) { openForm(); } for (const i in was.v || {}) $(i).value = was.v[i]; if (was.out) $(was.out).checked = true; $('fBait').checked = !!was.bait; }
  showTrips(); openStore(); const get = async u => { const r = await fetch(u); if (!r.ok) throw 0; return r; }, img = async u => createImageBitmap(await (await get(u)).blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  try {
    const [d, f, l, st] = await Promise.all([img('water.png'), get('feed.json').then(r => r.json()), get('depth.json').then(r => r.json()), get('structure.json').then(r => r.json()).catch(() => [])]), c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(d, 0, 0); D = x.getImageData(0, 0, W, H).data; lines = l; struct = st; if (!feed || f.made > feed.made) feed = f;
    coast(); G = makeGrid(); dist = sail(S.port); home(); fresh(); refresh(); $('read').textContent = 'Tap the water for its score';
    const ro = new ResizeObserver(draw); ro.observe(cv); document.fonts?.ready.then(draw); img('photo.jpg').then(p => { if (!P) P = p; draw(); }).catch(() => {});
    if (HOSTED) goLive();
  } catch (e) { console.error(e); $('head').textContent = 'The water data did not load'; $('sub').textContent = 'Check your connection and reopen the app.'; fresh('No data loaded.'); }
}
// A home screen app can sit paused for hours. Reload when it comes back with old data, unless a trip is being typed.
const opened = Date.now(), openedDay = today();
document.addEventListener('visibilitychange', () => { if (HOSTED && document.visibilityState === 'visible' && !$('dlg').open && !$('paste').value && (Date.now() - opened > 36e5 || today() !== openedDay)) location.reload(); });
window.__wahoo = { rate, solve, WM, weedDay, get state() { return { G, dist, feed, trips, L, S, day, cur, weed, struct }; } };
const hot = window.claude?.hot; hot?.snapshot?.(snap); if (hot?.ready) hot.ready(start); else start(hot?.data ?? {});
}
