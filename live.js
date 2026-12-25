// Live data for the hosted app: Open-Meteo (waves, wind, pressure, currents), NOAA tides and alerts, NASA GIBS satellites.
const LIVE = (() => {
  const GW = 374, GH = 450, BOX = '24.3,-84.5,31,-78.9';
  const STATIONS = { boca: 8725577, canaveral: 8721604, ftpierce: 8722212, keywest: 8724580, marathon: 8723970, mayport: 8720214, miami: 8723178, naples: 8725110, palm: 8722588, ponce: 8721147, sanibel: 8725391, sebastian: 8722004, staug: 8720554, stlucie: 8722375, tampa: 8726347 };
  const PTS = [[25.85, -83.33], [26.28, -83.48], [25.1, -83], [26.16, -83.05], [27.6, -83.8], [24.45, -82], [24.55, -81], [25.4, -80.05], [26.1, -79.98], [26.9, -79.94], [27.52, -79.99], [28.2, -79.94], [29.2, -80.1], [30.2, -80.2]];
  const ok = async u => { const r = await fetch(u); if (!r.ok) throw Error(r.status + ' ' + new URL(u).hostname); return r; };
  const json = async u => (await ok(u)).json();
  const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const back = n => { const d = new Date(); d.setDate(d.getDate() - n); return iso(d); };
  const nice = s => new Date(s + 'T12:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

  async function forecast() {
    const la = PTS.map(p => p[0]).join(), lo = PTS.map(p => p[1]).join();
    const [m, w] = await Promise.all([
      json(`https://marine-api.open-meteo.com/v1/marine?latitude=${la}&longitude=${lo}&hourly=sea_surface_temperature,ocean_current_velocity,ocean_current_direction,wave_height,wave_period&forecast_days=8&temperature_unit=fahrenheit&length_unit=imperial&timezone=America/New_York`),
      json(`https://api.open-meteo.com/v1/forecast?latitude=${la}&longitude=${lo}&daily=wind_speed_10m_max,wind_direction_10m_dominant,pressure_msl_mean&wind_speed_unit=kn&forecast_days=8&past_days=1&timezone=America/New_York`)]);
    const v = PTS.map((_, i) => {
      const h = m[i].hourly, d = w[i].daily;
      return Array.from({ length: 8 }, (_, k) => {
        const s = [6, 8, 10, 12, 14, 16].map(x => k * 24 + x), good = a => s.map(j => a[j]).filter(x => x != null), av = a => { const g = good(a); return g.length ? g.reduce((x, y) => x + y, 0) / g.length : null; };
        const wv = good(h.wave_height), n = k * 24 + 12;
        return [av(h.sea_surface_temperature), h.ocean_current_velocity[n] ?? null, h.ocean_current_direction[n] ?? null, wv.length ? Math.max(...wv) : null, av(h.wave_period), d.wind_speed_10m_max[k + 1], d.wind_direction_10m_dominant[k + 1], d.pressure_msl_mean[k + 1] == null ? null : d.pressure_msl_mean[k + 1] - d.pressure_msl_mean[k]];
      });
    });
    return { made: iso(new Date()) + 'T' + new Date().toTimeString().slice(0, 5), days: w[0].daily.time.slice(1), pts: PTS, v };
  }
  async function tides(port, day0) {
    const j = await json(`https://api.tidesandcurrents.noaa.gov/api/prod/datagetter?product=predictions&datum=MLLW&time_zone=lst_ldt&interval=hilo&units=english&format=json&station=${STATIONS[port]}&begin_date=${day0.replace(/-/g, '')}&range=192`);
    const z = Date.parse(day0 + 'T00:00Z');
    return (j.predictions || []).map(p => (p.type === 'H' ? 1 : -1) * (Date.parse(p.t.replace(' ', 'T') + 'Z') - z) / 6e4);
  }
  async function alerts(lat, lon) {
    const j = await json(`https://api.weather.gov/alerts/active?point=${lat.toFixed(3)},${lon.toFixed(3)}`);
    return j.features.map(f => ({ name: f.properties.event, until: f.properties.ends || f.properties.expires }));
  }
  async function colors(name) {
    const x = await (await ok(`https://gibs.earthdata.nasa.gov/colormaps/v1.3/${name}.xml`)).text(), m = new Map();
    for (const e of x.match(/<ColorMapEntry[^>]*>/g) || []) {
      if (/transparent="true"/.test(e)) continue;
      const c = e.match(/rgb="(\d+),(\d+),(\d+)"/), v = e.match(/ value="[\[(]([^,\])]+)(?:,([^\])]+))?/); if (!c || !v) continue;
      const a = +v[1], b = +v[2]; m.set(c[1] << 16 | c[2] << 8 | +c[3], isFinite(a) && isFinite(b) ? (a + b) / 2 : isFinite(a) ? a : b);
    }
    return m;
  }
  const url = (layer, day, w, h, f) => `https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi?SERVICE=WMS&REQUEST=GetMap&VERSION=1.3.0&LAYERS=${layer}&CRS=EPSG:4326&BBOX=${BOX}&WIDTH=${w}&HEIGHT=${h}&FORMAT=image/${f}&TRANSPARENT=${f === 'png'}&TIME=${day}`;
  const bitmap = async (...a) => createImageBitmap(await (await ok(url(...a))).blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  // Read a satellite picture back into numbers on the scoring grid (2 by 2 pixels per cell).
  async function layer(name, day, map, conv, sum, cnt) {
    const w = GW * 2, h = GH * 2, b = await bitmap(name, day, w, h, 'png'), c = document.createElement('canvas'); c.width = w; c.height = h;
    const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(b, 0, 0); const d = x.getImageData(0, 0, w, h).data; let n = 0;
    for (let j = 0, k = 0; j < h; j++) for (let i = 0; i < w; i++, k += 4) { if (d[k + 3] < 128) continue; const v = map.get(d[k] << 16 | d[k + 1] << 8 | d[k + 2]); if (v == null) continue; const g = (j >> 1) * GW + (i >> 1); sum[g] += conv(v); cnt[g]++; n++; }
    return n;
  }
  async function satellites() {
    const N = GW * GH, fin = (s, c, f) => s.map((v, i) => c[i] ? f(v / c[i]) : NaN);
    const [ms, mc] = await Promise.all([colors('GHRSST_Sea_Surface_Temperature'), colors('VIIRS_Chlorophyll')]);
    let sst = null, sstDay = '';
    for (let k = 1; k <= 5 && !sst; k++) { const s = new Float32Array(N), c = new Float32Array(N); if (await layer('GHRSST_L4_MUR_Sea_Surface_Temperature', back(k), ms, v => v * 1.8 + 32, s, c).catch(() => 0) > 1e4) { sst = fin(s, c, v => v); sstDay = nice(back(k)); } }
    const s = new Float32Array(N), c = new Float32Array(N), used = [];
    for (const k of [0, 1, 2]) { const n = await Promise.all(['VIIRS_NOAA21_Chlorophyll_a', 'VIIRS_NOAA20_Chlorophyll_a'].map(l => layer(l, back(k), mc, v => Math.log10(v), s, c).catch(() => 0))); if (n[0] + n[1] > 2000) used.push(nice(back(k))); }
    return { sst, sstDay, chl: used.length ? fin(s, c, v => 10 ** v) : null, chlDay: used.length > 1 ? `${used[used.length - 1]} to ${used[0]}` : used[0] };
  }
  async function photo() { for (const k of [0, 1, 2]) { const b = await bitmap('VIIRS_NOAA21_CorrectedReflectance_TrueColor', back(k), 1120, 1350, 'jpeg').catch(() => null); if (!b) continue; const c = document.createElement('canvas'); c.width = 28; c.height = 34; const x = c.getContext('2d'); x.drawImage(b, 0, 0, 28, 34); const d = x.getImageData(0, 0, 28, 34).data; let dark = 0; for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] < 30) dark++; if (dark < 95) return { img: b, day: nice(back(k)) }; } return null; }
  // Surface current every 6 hours on a regular grid, in knots east and north.
  async function currents(wet) {
    const la = [], lo = []; for (let a = 24.4; a < 31.1; a += .4) la.push(+a.toFixed(2)); for (let o = -84.4; o < -78.8; o += .45) lo.push(+o.toFixed(2));
    const pts = []; la.forEach((a, y) => lo.forEach((o, x) => { if (wet(a, o)) pts.push([a, o, y * lo.length + x]); }));
    const half = Math.ceil(pts.length / 2), ask = p => json(`https://marine-api.open-meteo.com/v1/marine?latitude=${p.map(q => q[0])}&longitude=${p.map(q => q[1])}&hourly=ocean_current_velocity,ocean_current_direction&temporal_resolution=hourly_6&past_days=3&forecast_days=8&wind_speed_unit=kn&timezone=GMT`);
    const j = (await Promise.all([ask(pts.slice(0, half)), ask(pts.slice(half))])).flat(), t0 = Date.parse(j[0].hourly.time[0] + 'Z'), nt = j[0].hourly.time.length, n = la.length * lo.length;
    const u = Array.from({ length: nt }, () => new Float32Array(n).fill(NaN)), v = u.map(() => new Float32Array(n).fill(NaN));
    j.forEach((q, i) => { for (let t = 0; t < nt; t++) { const s = q.hourly.ocean_current_velocity[t], d = q.hourly.ocean_current_direction[t] * Math.PI / 180; if (q.hourly.ocean_current_velocity[t] != null) { u[t][pts[i][2]] = s * Math.sin(d); v[t][pts[i][2]] = s * Math.cos(d); } } });
    for (const f of [...u, ...v]) { const src = f.slice(); for (let y = 0; y < la.length; y++) for (let x = 0; x < lo.length; x++) { if (!Number.isNaN(src[y * lo.length + x])) continue; let s = 0, w = 0; for (let b = 0; b < la.length; b++) for (let a = 0; a < lo.length; a++) { const z = src[b * lo.length + a]; if (Number.isNaN(z)) continue; const q = 1 / ((a - x) ** 2 + (b - y) ** 2) ** 2; s += q * z; w += q; } f[y * lo.length + x] = w ? s / w : 0; } }
    return { la, lo, t0, step: 216e5, u, v };
  }
  // Weedlines: built a few times a day by the job in this project, because phones can't read the source directly.
  const WEED = 'https://raw.githubusercontent.com/benrocks8599/wahoo-finder/data/';
  async function weed() {
    const [m, b] = await Promise.all([json(WEED + 'weed.json'), ok(WEED + 'weed.png').then(r => r.blob())]), i = await createImageBitmap(b, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }), c = document.createElement('canvas'); c.width = GW; c.height = GH;
    const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(i, 0, 0); return { ...m, px: x.getImageData(0, 0, GW, GH).data };
  }
  // Depth of the warm layer, from the Navy ocean forecast. Saved daily by the same job as the weedlines.
  async function ocean() {
    const [m, b] = await Promise.all([json(WEED + 'ocean.json'), ok(WEED + 'ocean.bin').then(r => r.arrayBuffer())]), a = new Int16Array(b), [nd, nf, ny, nx] = m.shape, k = m.fields.findIndex(f => f[0] === 'warm68');
    if (k < 0 || a.length !== nd * nf * ny * nx) throw Error('ocean file');
    return { made: m.made, warm(day, lat, lon) { const d = m.days.indexOf(day); if (d < 0) return null; const y = Math.round((m.lat[0] - lat) / (m.lat[0] - m.lat[1]) * (ny - 1)), x = Math.round((lon - m.lon[0]) / (m.lon[1] - m.lon[0]) * (nx - 1)); if (x < 0 || y < 0 || x >= nx || y >= ny) return null; const v = a[((d * nf + k) * ny + y) * nx + x]; return v === m.bad ? null : v / m.fields[k][1]; } };
  }
  return { forecast, currents, weed, ocean, tides, alerts, satellites, photo, STATIONS };
})();
