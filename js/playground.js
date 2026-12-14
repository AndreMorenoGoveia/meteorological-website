// Laboratório: pick a day of the 2025 blind test and see the observation next to the forecasts of GRU + HGT,
// WRF + MOS and Pangu-Weather + MOS. Data: data/playground.json (scripts/export_playground.py in the model repo).
// "Prever ao vivo" runs the GRU + HGT itself in the browser: data/live/hgt.onnx and one input file per day
// (scripts/export_live.py), with ONNX Runtime Web.
// Hours: the forecast is issued at t0 = 00 UTC (21 h in São Paulo); index k of a forecast is valid at t0 + k h,
// the observation runs from t0 - 24 h to t0 + 23 h.

const D = await fetch('data/playground.json').then(r => r.json());
const NS = 'http://www.w3.org/2000/svg';
const $ = s => document.querySelector(s);
const svg = (tag, attrs = {}, parent) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); parent?.append(e); return e; };
const h = (tag, cls, parent, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; parent?.append(e); return e; };
const fmt = (v, d = 1) => v == null || !isFinite(v) ? '–' : v.toFixed(d).replace('.', ',');

const SYS = [
  { k: 'obs', name: 'Observado', c: '#232323' },
  { k: 'hgt', name: 'GRU + HGT', c: '#13a36b' },
  { k: 'wrf', name: 'WRF + MOS', c: '#6b7280' },
  { k: 'pangu', name: 'Pangu-Weather + MOS', c: '#c2417a' },
];
const NAMES = { IAG: 'IAG-USP', A701: 'São Paulo, Mirante', A712: 'Iguape', A713: 'Iperó', A728: 'Taubaté', A744: 'Bragança Paulista', A755: 'Barueri', A771: 'São Paulo, Interlagos' };
const LIVE_C = '#0b5e3d';
const MONTHS = ['jan.', 'fev.', 'mar.', 'abr.', 'maio', 'jun.', 'jul.', 'ago.', 'set.', 'out.', 'nov.', 'dez.'];
const MONTHS_FULL = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

const st = { c: 0, s: 1, v: 0 }; // case, station (A701 first: it measures all day), variable
const T0 = D.cases.map(c => new Date(c.t0.replace('Z', ':00Z')));
const local = (t0, k) => new Date(t0.getTime() + (k - 3) * 3600e3); // UTC-3, read with getUTC*

// --- errors: RMSE of a system against the observation, over the hours both have
// (common: only the hours Pangu-Weather also has, 21 h, 3 h, 9 h and 15 h, for a fair "smallest error")
function rmse(row, k, v, common = false) {
  const o = row.obs[v].slice(24), p = row[k][v]; let s = 0, n = 0;
  for (let i = 0; i < 24; i++) if (o[i] != null && p[i] != null && (!common || i % 6 === 0)) { s += (o[i] - p[i]) ** 2; n++; }
  return n ? Math.sqrt(s / n) : null;
}
// the HGT error of each case, summed over stations, for the shortcuts
function caseScore(c, v) {
  let s = 0, n = 0;
  for (const row of D.cases[c].st) { const e = rmse(row, 'hgt', v); if (e != null) { s += e; n++; } }
  return n ? s / n : Infinity;
}

// --------------------------------------------------------------------- live forecast: "e se?"
// Only a model that really runs can answer what it would have forecast had the 48 h before been different:
// the sliders change the input (temperature, dew point, wind) and every change runs the GRU + HGT again.
const ORT = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/';
const live = { sess: null, ort: null, raw: new Map(), out: new Map(), ms: null, busy: false, again: false };
const mod = { dt: 0, dd: 0, w: 1 }; // °C added to temperature and to dew point, wind factor
const PRESETS = [
  ['Como foi', 0, 0, 1], ['Onda de calor', 4, 0, 1], ['Frente fria', -5, -6, 2],
  ['Ar seco', 0, -7, 1], ['Ar úmido', 0, 4, 1], ['Calmaria', 0, 0, 0],
];
const keyOf = (c, m = mod) => `${c}|${m.dt}|${m.dd}|${m.w}`;
const isBase = () => !mod.dt && !mod.dd && mod.w === 1;
// input file: float32 observer hour, 3 x 4 float32 scales (ERA5, IAG, INMET), then the int16 contexts (48, N, 4)
async function raw(c) {
  if (live.raw.has(c)) return live.raw.get(c);
  const buf = await fetch(`data/live/${D.cases[c].t0.slice(0, 10)}.bin`).then(r => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); });
  const head = new Float32Array(buf, 0, 13), q = new Int16Array(buf, 52);
  const n = [q.length / 192 - 8, 1, 7], xs = []; let o = 0;
  n.forEach((N, j) => {
    const x = new Float32Array(48 * N * 4);
    for (let i = 0; i < x.length; i++) x[i] = q[o + i] * head[1 + j * 4 + (i & 3)];
    xs.push({ N, x }); o += x.length;
  });
  const r = { obs: head[0], xs }; live.raw.set(c, r); return r;
}
// the input as changed by the sliders (dew point never above the temperature)
function altered(x, m = mod) {
  const y = new Float32Array(x);
  for (let i = 0; i < y.length; i += 4) {
    y[i] += m.dt; y[i + 1] = Math.min(y[i + 1] + m.dt + m.dd, y[i]); y[i + 2] *= m.w; y[i + 3] *= m.w;
  }
  return y;
}
async function runLive(c, m = mod) {
  const r = await raw(c), T = live.ort.Tensor, feeds = { obs: new T('float32', new Float32Array([r.obs]), [1]) };
  ['era5', 'iag', 'inmet'].forEach((name, j) => { const { N, x } = r.xs[j]; feeds[name] = new T('float32', altered(x, m), [48, N, 4]); });
  const t = performance.now();
  const { forecast } = await live.sess.run(feeds);
  live.ms = performance.now() - t;
  live.out.set(keyOf(c, m), forecast.data); // (24 h, 8 stations, temp / dew / u / v)
}
const pickV = (f, b, v) => v === 2 ? Math.hypot(f[b + 2], f[b + 3]) : f[b + v];
function liveSeries(c, s, v, m = mod) {
  const f = live.out.get(keyOf(c, m)); if (!f) return null;
  return Array.from({ length: 24 }, (_, k) => pickV(f, (k * 8 + s) * 4, v));
}
// the last 24 h of the (altered) input of a station: IAG is series 1, the INMET stations series 2
function inputSeries(c, s, v) {
  const r = live.raw.get(c); if (!r) return null;
  const { N, x } = r.xs[s ? 2 : 1], y = altered(x), node = s ? s - 1 : 0;
  return Array.from({ length: 24 }, (_, k) => pickV(y, ((24 + k) * N + node) * 4, v));
}
const ms = x => x < 1000 ? `${Math.round(x)}&nbsp;ms` : `${fmt(x / 1000)}&nbsp;s`;
const signed = x => (x >= 0.05 ? '+' : x <= -0.05 ? '−' : '') + fmt(Math.abs(x));

// run the current day and sliders; a change made while the model runs is picked up right after
const busy = on => { $('#pg-live').classList.toggle('is-busy', on); document.querySelector('.pg-result').classList.toggle('is-busy', on); };
async function update() {
  if (!live.sess) return;
  if (live.busy) { live.again = true; return; }
  live.busy = true; busy(true);
  try {
    const c = st.c;
    if (!live.out.has(keyOf(c, { dt: 0, dd: 0, w: 1 }))) await runLive(c, { dt: 0, dd: 0, w: 1 });
    if (!live.out.has(keyOf(c))) await runLive(c);
  } catch (e) { live.err = e; }
  live.busy = false;
  if (live.err) { busy(false); $('#pg-live-msg').textContent = `Não foi possível rodar o modelo (${live.err.message || live.err}).`; return; }
  if (live.again) { live.again = false; return update(); }
  busy(false);
  render();
}
// sliders wait for the hand to rest a moment, so dragging does not queue a run per pixel
let wait = 0;
const schedule = () => { busy(true); clearTimeout(wait); wait = setTimeout(update, 180); };
function liveControls() {
  const box = $('#pg-live-ctl'); box.hidden = false;
  const chips = h('div', 'pg-chips', box);
  PRESETS.forEach(([name, dt, dd, w]) => {
    const b = h('button', '', chips, name); b.type = 'button';
    b.addEventListener('click', () => { Object.assign(mod, { dt, dd, w }); syncSliders(); clearTimeout(wait); update(); });
  });
  const sl = h('div', 'pg-sliders', box);
  const slider = (k, label, min, max, step, show) => {
    const l = h('label', 'pg-slider', sl);
    const top = h('span', '', l, label), val = h('b', '', top);
    const i = h('input', '', l); Object.assign(i, { type: 'range', min, max, step, value: mod[k] });
    i.addEventListener('input', () => { mod[k] = +i.value; syncSliders(); schedule(); });
    l._sync = () => { i.value = mod[k]; val.textContent = show(mod[k]); }; l._sync();
  };
  slider('dt', 'Temperatura nas 48 h de entrada', -6, 6, 0.5, x => `${signed(x)} °C`);
  slider('dd', 'Ponto de orvalho (umidade)', -8, 6, 0.5, x => `${signed(x)} °C`);
  slider('w', 'Vento', 0, 2.5, 0.1, x => x === 1 ? 'como foi' : `× ${fmt(x)}`);
}
function syncSliders() {
  document.querySelectorAll('.pg-slider').forEach(l => l._sync());
  [...document.querySelectorAll('#pg-live-ctl .pg-chips button')].forEach((b, i) => {
    const [, dt, dd, w] = PRESETS[i]; b.setAttribute('aria-pressed', mod.dt === dt && mod.dd === dd && mod.w === w);
  });
}
// what the change did to the forecast at the station on screen, at the first hour and at the end of the day
function liveMessage() {
  const v = st.v, u = D.vars[v][2], base = liveSeries(st.c, st.s, v, { dt: 0, dd: 0, w: 1 }), now = liveSeries(st.c, st.s, v);
  if (!base || !now) return 'Calculando a previsão deste dia…';
  if (isBase()) return 'Esta é a previsão com as medições reais, a linha pontilhada escura. Escolha um cenário ou mova os controles para mudar o que o modelo recebe.';
  const d0 = now[0] - base[0], d23 = now[23] - base[23];
  const fade = Math.abs(d0) > 0.3 ? (Math.abs(d23) < Math.abs(d0) * 0.5 ? ' O efeito se apaga ao longo do dia, quando o modelo volta a seguir o ciclo diário e o entorno.' : Math.abs(d23) > Math.abs(d0) * 1.2 ? ' O efeito cresce com o tempo.' : ' O efeito dura o dia inteiro.') : '';
  return `Em ${NAMES[D.stations[st.s].id]}, a previsão de ${D.vars[v][1].toLowerCase()} mudou <b>${signed(d0)}&nbsp;${u}</b> na primeira hora e <b>${signed(d23)}&nbsp;${u}</b> no fim das 24&nbsp;h.${fade}`;
}
const liveTime = () => `Cada previsão levou ${ms(live.ms)} neste navegador. Em uma CPU dedicada, o WRF leva cerca de 5&nbsp;h por previsão.`;
// the model file, read in pieces so the button can show how much has arrived
async function download(url, btn) {
  const r = await fetch(url); if (!r.ok) throw new Error(r.status);
  const total = +r.headers.get('content-length') || 0, reader = r.body.getReader(), parts = []; let got = 0;
  for (;;) {
    const { done, value } = await reader.read(); if (done) break;
    parts.push(value); got += value.length;
    if (total) btn.textContent = `Baixando o modelo, ${Math.round(got / total * 100)}%`;
  }
  const buf = new Uint8Array(got); let o = 0;
  for (const p of parts) { buf.set(p, o); o += p.length; }
  return buf;
}
$('#pg-live-btn').addEventListener('click', async () => {
  const btn = $('#pg-live-btn'); if (live.sess || btn.disabled) return;
  btn.disabled = true; btn.textContent = 'Baixando o modelo…';
  try {
    const [ort, model] = await Promise.all([import(ORT + 'ort.wasm.min.mjs'), download('data/live/hgt.onnx', btn)]);
    live.ort = ort; live.ort.env.wasm.wasmPaths = ORT;
    btn.textContent = 'Preparando…';
    live.sess = await live.ort.InferenceSession.create(model, { executionProviders: ['wasm'] });
    btn.remove(); $('#pg-live').classList.add('is-on');
    // chart and controls on one screen: the chart moves into the panel, right above the sliders
    $('#pg-live-ctl').before($('#pg-chart'), $('#pg-legend'));
    liveControls(); syncSliders(); update();
  } catch (e) {
    btn.disabled = false; btn.textContent = 'Tentar de novo';
    $('#pg-live-msg').textContent = `Não foi possível carregar o modelo neste navegador (${e.message || e}).`;
  }
});

// --------------------------------------------------------------------- controls
function calendar() {
  const node = $('#pg-cal'); node.innerHTML = '';
  const byDay = new Map(T0.map((t, i) => [t.toISOString().slice(0, 10), i]));
  for (let m = 0; m < 12; m++) {
    const box = h('div', 'pg-month', node);
    h('p', 'pg-month__name', box, MONTHS_FULL[m]);
    const grid = h('div', 'pg-month__grid', box);
    const first = new Date(Date.UTC(2025, m, 1)).getUTCDay(), days = new Date(Date.UTC(2025, m + 1, 0)).getUTCDate();
    for (let i = 0; i < first; i++) h('span', 'pg-day pg-day--pad', grid);
    for (let d = 1; d <= days; d++) {
      const key = `2025-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`, c = byDay.get(key);
      if (c == null) { h('span', 'pg-day', grid, d); continue; }
      const b = h('button', 'pg-day pg-day--on', grid, d);
      b.type = 'button'; b.dataset.c = c; b.title = `${d} ${MONTHS[m]} 2025`;
      b.addEventListener('click', () => { st.c = c; render(); });
    }
  }
}
function segmented() {
  const node = $('#pg-vars');
  D.vars.forEach(([, name], i) => {
    const b = h('button', '', node, name); b.type = 'button';
    b.addEventListener('click', () => { st.v = i; render(); });
  });
  const sn = $('#pg-st');
  D.stations.forEach(({ id }, i) => {
    const b = h('button', '', sn, NAMES[id] || id); b.type = 'button';
    b.addEventListener('click', () => { st.s = i; render(); });
  });
  const picks = $('#pg-picks');
  const pick = (label, fn) => { const b = h('button', '', picks, label); b.type = 'button'; b.addEventListener('click', () => { st.c = fn(); render(); }); };
  const ranked = () => D.cases.map((_, c) => c).filter(c => isFinite(caseScore(c, st.v))).sort((a, b) => caseScore(a, st.v) - caseScore(b, st.v));
  pick('Melhor dia do HGT', () => ranked()[0]);
  pick('Dia típico', () => { const r = ranked(); return r[Math.floor(r.length / 2)]; });
  pick('Pior dia do HGT', () => ranked().at(-1));
  pick('Dia aleatório', () => Math.floor(Math.random() * D.cases.length));
}
addEventListener('keydown', e => {
  if (e.target.closest('input, select, textarea')) return;
  if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { st.c = (st.c + (e.key === 'ArrowRight' ? 1 : D.cases.length - 1)) % D.cases.length; render(); }
});

// --------------------------------------------------------------------- the chart
function chart(node, row, v, { small = false, onPick } = {}) {
  node.innerHTML = '';
  const W = node.clientWidth || 600, narrow = W < 520, H = small ? 140 : Math.max(narrow ? 220 : 260, Math.min(node.closest('.pg-live') ? 320 : 420, W * 0.45));
  const pad = small ? { l: 6, r: 6, t: 36, b: 6 } : { l: 44, r: 16, t: 16, b: 34 };
  const t0 = T0[st.c];
  const series = { obs: row.obs[v], hgt: [...Array(24).fill(null), ...row.hgt[v]], hgt_lo: [...Array(24).fill(null), ...row.hgt_lo[v]],
    hgt_hi: [...Array(24).fill(null), ...row.hgt_hi[v]], wrf: [...Array(24).fill(null), ...row.wrf[v]], pangu: [...Array(24).fill(null), ...row.pangu[v]],
    live: [...Array(24).fill(null), ...(liveSeries(st.c, row._i ?? st.s, v) ?? Array(24).fill(null))],
    liveBase: [...Array(24).fill(null), ...((!isBase() && liveSeries(st.c, row._i ?? st.s, v, { dt: 0, dd: 0, w: 1 })) || Array(24).fill(null))],
    inp: [...((!isBase() && live.out.has(keyOf(st.c)) && inputSeries(st.c, row._i ?? st.s, v)) || Array(24).fill(null)), ...Array(24).fill(null)] };
  const all = Object.values(series).flat().filter(x => x != null);
  if (!all.length) { h('p', 'pg-empty', node, 'sem dados'); return; }
  let lo = Math.min(...all), hi = Math.max(...all); const m = Math.max(0.5, (hi - lo) * 0.12); lo -= m; hi += m;
  if (v === 2) lo = Math.max(0, lo);
  const X = i => pad.l + (W - pad.l - pad.r) * i / 47, Y = y => pad.t + (H - pad.t - pad.b) * (1 - (y - lo) / (hi - lo));
  const s = svg('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: 'pg-svg' }, node);

  // forecast window + t0 line
  svg('rect', { x: X(24), y: pad.t, width: X(47) - X(24), height: H - pad.t - pad.b, fill: '#f3faf6' }, s);
  svg('line', { x1: X(24), x2: X(24), y1: pad.t, y2: H - pad.b, stroke: '#9aa3a0', 'stroke-dasharray': '3 3' }, s);
  if (!small) {
    const tk = svg('text', { x: X(24) + 6, y: pad.t + 14, class: 'pg-ax pg-ax--b' }, s); tk.textContent = narrow ? 'previsão' : 'previsão feita aqui';
    const tc = svg('text', { x: X(0) + 4, y: pad.t + 14, class: 'pg-ax' }, s); tc.textContent = narrow ? 'medido' : 'antes: o que as estações mediram';
    // y grid
    const step = niceStep((hi - lo) / 5);
    for (let y = Math.ceil(lo / step) * step; y <= hi; y += step) {
      svg('line', { x1: pad.l, x2: W - pad.r, y1: Y(y), y2: Y(y), stroke: '#ececec' }, s);
      const t = svg('text', { x: pad.l - 8, y: Y(y) + 4, 'text-anchor': 'end', class: 'pg-ax' }, s); t.textContent = fmt(y, step < 1 ? 1 : 0);
    }
    // x ticks: local clock every 6 h
    for (let i = 0; i < 48; i++) {
      const hh = local(t0, i - 24).getUTCHours();
      if (hh % (narrow ? 12 : 6)) continue;
      const t = svg('text', { x: X(i), y: H - pad.b + 20, 'text-anchor': 'middle', class: 'pg-ax' }, s); t.textContent = `${hh} h`;
    }
  }
  // HGT seed band
  const band = [];
  for (let i = 24; i < 48; i++) if (series.hgt_lo[i] != null) band.push([X(i), Y(series.hgt_hi[i])]);
  for (let i = 47; i >= 24; i--) if (series.hgt_lo[i] != null) band.push([X(i), Y(series.hgt_lo[i])]);
  if (band.length) svg('path', { d: 'M' + band.map(p => p.join(',')).join('L') + 'Z', fill: '#13a36b', opacity: 0.14 }, s);
  // lines
  const line = (arr, c, w, dash) => {
    let d = '', pen = false;
    arr.forEach((y, i) => { if (y == null) { pen = false; return; } d += `${pen ? 'L' : 'M'}${X(i)},${Y(y)}`; pen = true; });
    if (d) svg('path', { d, fill: 'none', stroke: c, 'stroke-width': w, 'stroke-linejoin': 'round', 'stroke-linecap': 'round', ...(dash ? { 'stroke-dasharray': dash } : {}) }, s);
  };
  const sw = small ? 1.4 : 2.2;
  line(series.wrf, SYS[2].c, sw, small ? null : '6 4');
  line(series.hgt, SYS[1].c, sw + 0.6);
  if (!small) line(series.liveBase, '#9ccfb8', 2, '0.5 5');
  line(series.inp, LIVE_C, small ? 1.2 : 2, small ? '3 3' : '6 4');
  line(series.live, LIVE_C, small ? 1.6 : 3, small ? '1 3' : '0.5 5');
  line(series.obs, SYS[0].c, sw);
  series.obs.forEach((y, i) => { if (y != null && !small) svg('circle', { cx: X(i), cy: Y(y), r: 2.2, fill: SYS[0].c }, s); });
  series.pangu.forEach((y, i) => { if (y != null) svg('rect', { x: X(i) - (small ? 3 : 5), y: Y(y) - (small ? 3 : 5), width: small ? 6 : 10, height: small ? 6 : 10, fill: SYS[3].c, stroke: '#fff', 'stroke-width': 1.5, transform: `rotate(45 ${X(i)} ${Y(y)})` }, s); });

  if (small) {
    const e = rmse(row, 'hgt', v);
    const t = svg('text', { x: 6, y: 14, class: 'pg-ax pg-ax--b' }, s); t.textContent = NAMES[D.stations[row._i].id];
    const t2 = svg('text', { x: 6, y: 29, class: 'pg-ax' }, s); t2.textContent = e == null ? 'sem medição' : `erro do HGT ${fmt(e)} ${D.vars[v][2]}`;
    if (onPick) { node.tabIndex = 0; node.onclick = onPick; node.onkeydown = ev => { if (ev.key === 'Enter') onPick(); }; }
    return;
  }
  // hover: the values of every system at that hour
  const tip = h('div', 'tip', node), guide = svg('line', { y1: pad.t, y2: H - pad.b, stroke: '#232323', 'stroke-width': 1, opacity: 0 }, s);
  s.addEventListener('pointermove', e => {
    const r = s.getBoundingClientRect(), i = Math.max(0, Math.min(47, Math.round((e.clientX - r.left - pad.l) / (W - pad.l - pad.r) * 47)));
    guide.setAttribute('x1', X(i)); guide.setAttribute('x2', X(i)); guide.setAttribute('opacity', 0.25);
    const lt = local(t0, i - 24), u = D.vars[v][2];
    const rows = [...SYS, { k: 'inp', name: 'Entrada alterada', c: LIVE_C }, { k: 'live', name: isBase() ? 'HGT ao vivo' : 'HGT com a entrada alterada', c: LIVE_C }].map(({ k, name, c }) => series[k][i] == null ? '' : `<span><i style="background:${c}"></i>${name}: <b>${fmt(series[k][i])} ${u}</b></span>`).join('');
    tip.innerHTML = `<b>${lt.getUTCDate()} ${MONTHS[lt.getUTCMonth()]}, ${lt.getUTCHours()} h</b>${rows}`;
    tip.style.left = Math.min(X(i) + 12, W - 220) + 'px'; tip.style.top = pad.t + 'px'; tip.classList.add('on');
  });
  s.addEventListener('pointerleave', () => { tip.classList.remove('on'); guide.setAttribute('opacity', 0); });
}
const niceStep = r => { const p = 10 ** Math.floor(Math.log10(r)), f = r / p; return (f < 1.5 ? 1 : f < 3.5 ? 2 : f < 7.5 ? 5 : 10) * p; };

// --------------------------------------------------------------------- render
function render() {
  const row = D.cases[st.c].st[st.s], v = st.v, [, vname, unit] = D.vars[v], t0 = T0[st.c];
  const a = local(t0, 0), b = local(t0, 23);
  $('#pg-when').textContent = `${b.getUTCDate()} de ${MONTHS_FULL[b.getUTCMonth()]} de 2025`;
  $('#pg-where').textContent = `${NAMES[D.stations[st.s].id]} · ${vname} · previsão feita em ${a.getUTCDate()} ${MONTHS[a.getUTCMonth()]} às 21 h para as 24 horas seguintes`;
  // cards: the observation and each system's error on this day
  const cards = $('#pg-cards'); cards.innerHTML = '';
  const o = row.obs[v].slice(24).filter(x => x != null);
  const errs = SYS.slice(1).map(({ k }) => rmse(row, k, v));
  const fair = SYS.slice(1).map(({ k }) => rmse(row, k, v, true));
  const best = Math.min(...fair.filter(x => x != null));
  SYS.forEach(({ k, name, c }, j) => {
    const card = h('div', 'pg-card', cards); card.style.setProperty('--c', c);
    h('p', 'pg-card__name', card, `<i></i>${name}`);
    if (k === 'obs') {
      const txt = !o.length ? 'sem medição' : v === 2 ? `${fmt(Math.max(...o))} ${unit}` : `${fmt(Math.min(...o))} a ${fmt(Math.max(...o))} ${unit}`;
      h('p', 'pg-card__big', card, txt);
      h('p', 'pg-card__sub', card, !o.length ? 'neste dia e nesta estação' : v === 2 ? 'vento máximo medido' : 'mínima e máxima medidas');
    } else {
      const p = row[k][v].filter(x => x != null), e = errs[j - 1];
      h('p', 'pg-card__big', card, e == null ? '–' : `${fmt(e)} ${unit}`);
      h('p', 'pg-card__sub', card, e == null ? 'sem observação para comparar' : `erro médio (RMSE)${k === 'pangu' ? ', em 4 horários' : ''}`);
      if (p.length && v !== 2) h('p', 'pg-card__sub', card, `previu ${fmt(Math.min(...p))} a ${fmt(Math.max(...p))} ${unit}`);
      if (fair[j - 1] != null && fair[j - 1] === best) { const b = h('span', 'pg-card__badge', card, 'menor erro'); b.title = 'Menor erro nos quatro horários que os três sistemas têm'; card.classList.add('is-best'); }
    }
  });
  chart($('#pg-chart'), row, v);
  $('#pg-legend').innerHTML = SYS.map(({ name, c }, j) => `<span class="pg-key"><i class="pg-key--${j}" style="--c:${c}"></i>${name}</span>`).join('') + '<span class="pg-key"><i class="pg-key--band"></i>faixa dos cinco treinos do HGT</span>'
    + (live.out.has(keyOf(st.c)) ? (isBase() ? '<span class="pg-key"><i class="pg-key--live"></i>HGT rodado agora no seu navegador</span>'
      : '<span class="pg-key"><i class="pg-key--inp"></i>entrada alterada</span><span class="pg-key"><i class="pg-key--live"></i>HGT com a entrada alterada</span><span class="pg-key"><i class="pg-key--live pg-key--live0"></i>HGT com a entrada real</span>') : '');
  if (live.sess && !live.err) { $('#pg-live-msg').innerHTML = liveMessage(); $('#pg-live-time').innerHTML = live.ms == null ? '' : liveTime(); if (!live.out.has(keyOf(st.c))) update(); }
  // small multiples
  const grid = $('#pg-grid'); grid.innerHTML = '';
  D.cases[st.c].st.forEach((r, i) => {
    const cell = h('div', 'pg-cell' + (i === st.s ? ' is-on' : ''), grid);
    r._i = i; chart(cell, r, v, { small: true, onPick: () => { st.s = i; render(); $('#pg-when').scrollIntoView({ behavior: 'smooth', block: 'start' }); } });
  });
  // controls state
  document.querySelectorAll('.pg-day--on').forEach(b => b.setAttribute('aria-pressed', +b.dataset.c === st.c));
  [...$('#pg-vars').children].forEach((b, i) => b.setAttribute('aria-pressed', i === v));
  [...$('#pg-st').children].forEach((b, i) => b.setAttribute('aria-pressed', i === st.s));
  history.replaceState(null, '', `#${D.cases[st.c].t0.slice(0, 10)}/${D.stations[st.s].id}/${D.vars[v][0]}`);
}

// start from the address (a shared link), else the typical day at the Mirante
segmented(); calendar();
const [day, sid, vk] = decodeURIComponent(location.hash.slice(1)).split('/');
const c0 = D.cases.findIndex(c => c.t0.startsWith(day || '-'));
if (c0 >= 0) st.c = c0; else { const r = D.cases.map((_, c) => c).sort((a, b) => caseScore(a, 0) - caseScore(b, 0)); st.c = r[Math.floor(r.length / 2)]; }
if (sid) st.s = Math.max(0, D.stations.findIndex(s => s.id === sid));
if (vk) st.v = Math.max(0, D.vars.findIndex(x => x[0] === vk));
render();
let rw = innerWidth; addEventListener('resize', () => { if (Math.abs(innerWidth - rw) > 20) { rw = innerWidth; render(); } });
