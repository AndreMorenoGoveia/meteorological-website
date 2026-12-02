// The interactive diagrams of the chapters. Plain SVG and HTML, numbers from the monograph's tables.
// Colour: one colour per system, never reused for another thing: HGT green, Pangu raspberry, WRF ink,
// GRU gold, ST-MCAR petrol; the free references grey.
// Every measure reads "more is better".

const NS = 'http://www.w3.org/2000/svg';
const el = (tag, attrs = {}, parent) => {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  parent?.append(e);
  return e;
};
const h = (tag, cls, parent, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; parent?.append(e); return e; };
const fmt = (v, d = 2) => v.toFixed(d).replace('.', ',');
const int = v => Math.round(v).toLocaleString('pt-BR');
const C = { hgt: '#13a36b', pangu: '#c2417a', wrf: '#232323', gru: '#a8860a', st: '#0b6e99', ref: '#bdbdbd', mid: '#8a8a8a' };

function tooltip(host) {
  const t = h('div', 'tip', host);
  return {
    show(html, x, y) { t.innerHTML = html; t.style.left = x + 'px'; t.style.top = y + 'px'; t.classList.add('on'); },
    hide() { t.classList.remove('on'); },
  };
}
const onSize = (node, fn) => { let w = 0, hh = 0; new ResizeObserver(() => { const r = node.getBoundingClientRect(); if (r.width && (Math.abs(r.width - w) > 1 || Math.abs(r.height - hh) > 1)) { w = r.width; hh = r.height; fn(w, hh); } }).observe(node); };
const pressed = (buttons, fn) => buttons.forEach(btn => btn.addEventListener('click', () => { buttons.forEach(b => b.setAttribute('aria-pressed', b === btn)); fn(btn); }));

/* ------------------------------------------------------------ 01 cost race, with time speeding up */
export function costRace(node, button, reduced) {
  const HGT = 0.138;
  const rows = [
    { name: 'GRU\u00a0+\u00a0HGT', note: 'CPU, 8 threads', s: HGT, c: C.hgt },
    { name: 'Pangu-Weather', note: 'CPU, 8 threads', s: 19.5 * 60, c: C.pangu },
    { name: 'WRF', note: 'CPU, 4 threads', s: 4.98 * 3600, c: C.wrf },
  ];
  const END = rows[2].s;
  const label = s => s < 60 ? `${fmt(s, s < 1 ? 2 : 1)} s` : s < 3600 ? `${fmt(s / 60, 1)} min` : `${fmt(s / 3600, 2)} h`;
  const clock = s => { const hh = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), ss = s % 60; return `${String(hh).padStart(2, '0')}:${String(m).padStart(2, '0')}:${ss < 10 ? '0' : ''}${fmt(ss, 1)}`; };
  node.classList.add('race');
  const head = h('div', 'race__head', node);
  const left = h('div', '', head);
  h('p', 't-label race__k', left, 'Tempo simulado');
  const clk = h('p', 'race__clock', left, clock(END));
  const speed = h('p', 'race__speed', head, '<b>×8.192</b><span>velocidade</span>');
  const spd = speed.querySelector('b');
  const list = h('div', 'race__rows', node);
  const R = rows.map(r => {
    const row = h('div', 'race__row', list);
    h('p', 'race__name', row, `${r.name}<span>${r.note}</span>`);
    const track = h('div', 'race__track', row);
    const fill = h('i', '', track); fill.style.background = r.c;
    const val = h('p', 'race__val', row, label(r.s));
    return { ...r, row, fill, val };
  });
  const tally = h('div', 'race__tally', node);
  const tn = h('p', 'race__tally-n', tally, int(END / HGT));
  h('p', 'race__tally-k', tally, 'previsões do modelo proposto no tempo de uma previsão do WRF');

  const full = () => { R.forEach(r => { r.fill.style.width = '100%'; r.val.textContent = label(r.s); r.row.classList.add('done'); }); clk.textContent = clock(END); spd.textContent = '×8.192'; tn.textContent = int(END / HGT); };
  full();
  let raf = 0;
  button.addEventListener('click', () => {
    cancelAnimationFrame(raf);
    if (reduced) return full();
    R.forEach(r => { r.fill.style.width = '0%'; r.val.textContent = '…'; r.row.classList.remove('done'); });
    tn.textContent = '0'; button.disabled = true; node.classList.add('is-running');
    // each doubling sends a ripple across the card, like a drop on water, and the badge pops once
    const ripple = () => {
      const c = node.getBoundingClientRect(), b = speed.getBoundingClientRect();
      const x = b.left - c.left + b.width / 2, y = b.top - c.top + b.height / 2;
      // three rings leave the badge one after another, like a drop on still water; each is hidden until it starts
      [0, 160, 320].forEach((delay, i) => {
        const r = h('i', 'race__ripple', node);
        r.style.left = x + 'px'; r.style.top = y + 'px';
        r.animate([{ transform: 'translate(-50%,-50%) scale(0.05)', opacity: 0.85 - i * 0.2 }, { transform: 'translate(-50%,-50%) scale(1)', opacity: 0 }],
          { duration: 1300, delay, easing: 'cubic-bezier(.15,.6,.3,1)', fill: 'both' }).finished.then(() => r.remove());
      });
      node.animate([{ boxShadow: 'inset 0 0 0 2px rgba(19,163,107,.5)' }, { boxShadow: 'inset 0 0 0 0 rgba(19,163,107,0)' }], { duration: 600, easing: 'ease-out' });
      speed.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.12)' }, { transform: 'scale(1)' }], { duration: 320, easing: 'cubic-bezier(.3,1.6,.5,1)' });
    };
    let sim = 0, prev = performance.now(), lastK = 0;
    const t0 = prev, STEP = 0.75; // the clock doubles its speed every 0.75 s: ×1, ×2, ×4 … ×8.192
    const tick = now => {
      const dt = (now - prev) / 1000; prev = now;
      const k = Math.min(13, Math.floor((now - t0) / 1000 / STEP)), v = 2 ** k;
      sim = Math.min(END, sim + dt * v);
      spd.textContent = `×${int(v)}`; speed.style.setProperty('--k', k / 13);
      if (k !== lastK) { lastK = k; ripple(); }
      clk.textContent = clock(sim);
      tn.textContent = int(Math.floor(sim / HGT));
      for (const r of R) {
        const p = Math.min(1, sim / r.s);
        r.fill.style.width = (p * 100).toFixed(2) + '%';
        if (p >= 1 && !r.row.classList.contains('done')) { r.val.textContent = label(r.s); r.row.classList.add('done'); }
        else if (p < 1) r.val.textContent = `${Math.floor(p * 100)}%`;
      }
      if (sim < END) raf = requestAnimationFrame(tick); else { button.disabled = false; node.classList.remove('is-running'); }
    };
    raf = requestAnimationFrame(tick);
  });
}

/* ------------------------------------------------------------ 02 map + window */
const LIGHT = [[243, 243, 243], [19, 163, 107]];
function lightField(g) {
  const c = document.createElement('canvas'); c.width = g.nx; c.height = g.ny;
  const ctx = c.getContext('2d'), img = ctx.createImageData(g.nx, g.ny);
  g.v.forEach((t, i) => { const f = Math.min(1, Math.max(0, (t - 20) / 17.5)); img.data.set([...LIGHT[0].map((a, k) => Math.round(a + (LIGHT[1][k] - a) * f)), 255], i * 4); });
  ctx.putImageData(img, 0, 0);
  return c.toDataURL();
}

export function mapAndWindow(mapNode, seriesNode, data) {
  const tipM = tooltip(mapNode), tipS = tooltip(seriesNode);
  const field = lightField(data.fine);
  const k = Math.cos(23.8 * Math.PI / 180);
  const { lat0, lat1, lon0, lon1 } = data.box;
  const name = s => s.id === 'IAG' ? 'IAG-USP' : `${s.id} ${s.name.replace(/^SAO PAULO - /, 'São Paulo, ').toLowerCase().replace(/(^|\s|,)\S/g, m => m.toUpperCase()).replace('Sao ', 'São ').replace('Braganca', 'Bragança').replace('Ipero', 'Iperó').replace('Taubate', 'Taubaté')}`;
  let sel = data.stations.find(s => s.id === 'A771');
  const on = { ERA5: true, INMET: true, IAG: true };

  // the source switches over the map
  const bar = h('div', 'map-layers', mapNode);
  bar.setAttribute('role', 'group'); bar.setAttribute('aria-label', 'Fontes exibidas no mapa');
  for (const [key, txt, dot] of [['ERA5', 'ERA5', 'era'], ['INMET', 'INMET', 'inmet'], ['IAG', 'IAG-USP', 'iag']]) {
    const b = h('button', 'map-layer', bar, `<i class="map-layer__dot map-layer__dot--${dot}"></i>${txt}`);
    b.type = 'button'; b.setAttribute('aria-pressed', 'true');
    b.addEventListener('click', () => { on[key] = !on[key]; b.setAttribute('aria-pressed', on[key]); redraw(); });
  }

  let MW = 0, MH = 0;
  function redraw(W = MW, H = MH) { MW = W; MH = H; if (W) drawMap(W, H); }
  function drawMap(W, H) {
    mapNode.querySelector('svg')?.remove();
    const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'Mapa dos 156 nós do ERA5 e das 8 estações. Clique numa estação para ver a janela dela.' });
    mapNode.prepend(svg);
    const mw = (lon1 - lon0) * k, mh = lat1 - lat0, pad = 14, top = 52;
    const s = Math.min((W - pad * 2) / mw, (H - pad - top) / mh);
    const ox = (W - mw * s) / 2, oy = top + (H - top - pad - mh * s) / 2;
    const P = (lon, lat) => [ox + (lon - lon0) * k * s, oy + (lat1 - lat) * s];
    const defs = el('defs', {}, svg), clip = el('clipPath', { id: 'map-clip' }, defs);
    el('rect', { x: ox, y: oy, width: mw * s, height: mh * s, rx: 8 }, clip);
    const g0 = el('g', { 'clip-path': 'url(#map-clip)' }, svg);
    el('image', { href: field, x: ox, y: oy, width: mw * s, height: mh * s, preserveAspectRatio: 'none', opacity: 0.5 }, g0);
    // the state's borders and coast, and the city of São Paulo
    const d = rings => rings.map(r => r.map(([lo, la], i) => `${i ? 'L' : 'M'}${P(lo, la).map(v => v.toFixed(1)).join(',')}`).join('') + 'Z').join('');
    if (data.outline) {
      el('path', { d: d(data.outline.state), fill: 'none', stroke: '#232323', 'stroke-width': 1.2, opacity: 0.55, 'stroke-linejoin': 'round' }, g0);
      el('path', { d: d(data.outline.city), fill: 'rgba(35,35,35,.06)', stroke: '#232323', 'stroke-width': 1.3, 'stroke-dasharray': '4 3', opacity: 0.8 }, g0);
    }
    const nodes = data.nodes.lat.map((la, i) => P(data.nodes.lon[i], la));
    const edges = el('g', {}, svg);
    if (on.ERA5) el('g', { fill: '#232323', opacity: 0.45 }, svg).append(...nodes.map(([x, y]) => el('circle', { cx: x, cy: y, r: 1.8 })));
    const st = data.stations.map(x => ({ ...x, p: P(x.lon, x.lat) })).filter(x => on[x.type]);
    const s0 = st.find(x => x.id === sel.id);
    if (s0) {
      if (on.ERA5) {
        const near = nodes.map(q => [q, (q[0] - s0.p[0]) ** 2 + (q[1] - s0.p[1]) ** 2]).sort((a, b) => a[1] - b[1]).slice(0, 8);
        for (const [q] of near) el('line', { x1: q[0], y1: q[1], x2: s0.p[0], y2: s0.p[1], stroke: C.hgt, 'stroke-width': 1.4, opacity: 0.85 }, edges);
      }
      for (const o of st) if (o.type === 'INMET' && o.id !== s0.id) el('line', { x1: o.p[0], y1: o.p[1], x2: s0.p[0], y2: s0.p[1], stroke: '#232323', 'stroke-width': 1, opacity: 0.35, 'stroke-dasharray': '3 3' }, edges);
    }
    // the IAG last, so it lies on top; small hit areas so neighbours stay apart
    const g = el('g', {}, svg);
    for (const x of [...st].sort((a, b) => (a.type === 'IAG') - (b.type === 'IAG'))) {
      const hit = el('g', { class: 'hit', tabindex: 0, role: 'button', 'aria-label': `${name(x)}, ${x.t == null ? 'sem dado' : fmt(x.t, 1) + ' graus'}`, 'aria-pressed': x.id === sel.id }, g);
      el('circle', { cx: x.p[0], cy: x.p[1], r: 11, fill: 'transparent' }, hit);
      el('circle', { cx: x.p[0], cy: x.p[1], r: x.type === 'IAG' ? 7 : 5.5, fill: x.type === 'IAG' ? C.hgt : '#fff', stroke: '#232323', 'stroke-width': x.id === sel.id ? 4 : 2 }, hit);
      const [dx, dy, an] = { A755: [-10, -8, 'end'], A771: [-10, 16, 'end'], A701: [10, -8, 'start'], IAG: [12, 16, 'start'] }[x.id] || [10, -8, 'start'];
      const t = el('text', { x: x.p[0] + dx, y: x.p[1] + dy, 'text-anchor': an, class: 'mono', 'font-size': 12, 'font-weight': x.id === sel.id ? 600 : 400 }, hit); t.textContent = x.id === 'IAG' ? 'IAG-USP' : x.id;
      const pick = () => { sel = x; redraw(); drawSeries(); };
      hit.addEventListener('click', pick);
      hit.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } });
      hit.addEventListener('pointerenter', () => tipM.show(`<b>${name(x)}</b><br>${x.t == null ? 'sem dado' : fmt(x.t, 1) + ' °C'} em 30 set. 2025, 15 h`, x.p[0], x.p[1]));
      hit.addEventListener('pointerleave', () => tipM.hide());
    }
  }

  let SW = 0, SH = 0;
  function drawSeries(W = SW, H = SH) {
    SW = W; SH = H;
    if (!W) return;
    seriesNode.querySelector('svg')?.remove();
    const v = data.window.series[sel.id];
    const m = { l: 44, r: 16, t: 46, b: 30 };
    const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `Temperatura de ${name(sel)} nas 48 h de contexto e nas 24 h de alvo` });
    seriesNode.prepend(svg);
    const vals = v.filter(x => x != null), y0 = Math.floor(Math.min(...vals) - 1), y1 = Math.ceil(Math.max(...vals) + 1);
    const X = i => m.l + i / 71 * (W - m.l - m.r), Y = t => m.t + (1 - (t - y0) / (y1 - y0)) * (H - m.t - m.b);
    el('rect', { x: X(48), y: m.t, width: X(71) - X(48), height: H - m.t - m.b, fill: '#a1ffcb', opacity: 0.35 }, svg);
    for (let t = Math.ceil(y0 / 5) * 5; t <= y1; t += 5) {
      el('line', { x1: m.l, x2: W - m.r, y1: Y(t), y2: Y(t), stroke: '#232323', opacity: 0.08 }, svg);
      const tx = el('text', { x: m.l - 8, y: Y(t) + 4, 'text-anchor': 'end', class: 'muted-t mono', 'font-size': 11 }, svg); tx.textContent = `${t}°`;
    }
    el('line', { x1: X(48), x2: X(48), y1: m.t - 6, y2: H - m.b, stroke: '#232323', 'stroke-width': 1.5 }, svg);
    const lab = (x, txt, anchor = 'start') => { const e = el('text', { x, y: 18, 'text-anchor': anchor, 'font-size': 12 }, svg); e.textContent = txt; };
    lab(m.l, W > 520 ? `${name(sel)} · contexto de 48 h` : `${sel.id === 'IAG' ? 'IAG-USP' : sel.id} · 48 h`);
    lab(X(48) + 6, W > 520 ? 'alvo de 24 h' : 'alvo');
    el('rect', { x: m.l, y: 28, width: 8, height: 4, fill: C.mid }, svg);
    const gl = el('text', { x: m.l + 14, y: 33, 'font-size': 11.5, class: 'muted-t' }, svg); gl.textContent = 'hora sem observação';
    const tick = (i, txt) => { const e = el('text', { x: X(i), y: H - 10, 'text-anchor': i === 0 ? 'start' : i === 71 ? 'end' : 'middle', class: 'muted-t mono', 'font-size': 11 }, svg); e.textContent = txt; };
    if (W > 520) { tick(0, '28 set 0 h'); tick(24, '29 set'); }
    tick(48, W > 520 ? 't_φ  30 set 0 h' : 't_φ'); tick(71, '+23 h');
    // the line breaks where nothing was observed: the mask in the data
    let d = '', pen = false;
    v.forEach((t, i) => { if (t == null) { pen = false; return; } d += `${pen ? 'L' : 'M'}${X(i).toFixed(1)},${Y(t).toFixed(1)}`; pen = true; });
    el('path', { d, fill: 'none', stroke: '#232323', 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }, svg);
    v.forEach((t, i) => { if (t == null) el('rect', { x: X(i) - 1.5, y: H - m.b - 4, width: 3, height: 4, fill: C.mid }, svg); });
    const cross = el('line', { y1: m.t, y2: H - m.b, stroke: '#232323', opacity: 0 }, svg);
    const hitR = el('rect', { x: m.l, y: m.t, width: W - m.l - m.r, height: H - m.t - m.b, fill: 'transparent' }, svg);
    hitR.addEventListener('pointermove', e => {
      const r = svg.getBoundingClientRect(), px = (e.clientX - r.left) * W / r.width;
      const i = Math.max(0, Math.min(71, Math.round((px - m.l) / (W - m.l - m.r) * 71)));
      cross.setAttribute('x1', X(i)); cross.setAttribute('x2', X(i)); cross.setAttribute('opacity', 0.3);
      const hrs = i - 48, t = v[i];
      tipS.show(`<b>${hrs < 0 ? `${-hrs} h antes da previsão` : `${hrs} h à frente`}</b> · ${t == null ? 'sem observação' : fmt(t, 1) + ' °C'}`, X(i) * r.width / W, (t == null ? H - m.b : Y(t)) * r.height / H);
    });
    hitR.addEventListener('pointerleave', () => { tipS.hide(); cross.setAttribute('opacity', 0); });
  }
  onSize(mapNode, redraw);
  onSize(seriesNode, drawSeries);
}

/* ------------------------------------------------------------ 04 model choice: agreement, and what is kept without 30% of the context */
export function modelChoice(node, buttons) {
  const vars = [
    { k: 'Temperatura do ar', ioa: { gru: 0.893, st: 0.900, hgt: 0.921 }, drop: { gru: 0.45, st: 0.035, hgt: 0 } },
    { k: 'Ponto de orvalho', ioa: { gru: 0.917, st: 0.916, hgt: 0.938 }, drop: { gru: 0.07, st: 0.016, hgt: 0 } },
    { k: 'Vento u', ioa: { gru: 0.740, st: 0.758, hgt: 0.799 }, drop: { gru: 0.07, st: 0.015, hgt: 0 } },
    { k: 'Vento v', ioa: { gru: 0.734, st: 0.744, hgt: 0.790 }, drop: { gru: 0.15, st: 0.034, hgt: 0 } },
  ];
  const models = [['gru', 'GRU', C.gru], ['st', 'ST-MCAR', C.st], ['hgt', 'GRU\u00a0+\u00a0HGT', C.hgt]];
  node.classList.add('mults');
  const key = h('p', 't-label mults__k', node);
  const grid = h('div', 'mults__grid', node);
  const bars = [];
  for (const v of vars) {
    const p = h('div', 'mult', grid);
    h('p', 'mult__title', p, v.k);
    for (const [m, label, color] of models) {
      const row = h('div', 'mult__row', p);
      h('span', 'mult__name', row, label);
      const tr = h('span', 'mult__track', row);
      const b = h('i', '', tr); b.style.background = color;
      const val = h('span', 'mult__val', row);
      bars.push({ b, val, ioa: v.ioa[m], kept: 1 / (1 + v.drop[m]) });
    }
  }
  // agreement is drawn from 0.6, where the weakest model sits; what is kept, from 0 to 100%
  const set = mode => {
    key.textContent = mode === 'ioa' ? 'Índice de concordância no IAG-USP, teste de jul. a dez. de 2024 (1 = perfeito)' : 'Desempenho mantido com 30% do contexto removido (100% = nada mudou)';
    node.dataset.mode = mode;
    bars.forEach(x => {
      const w = mode === 'ioa' ? (x.ioa - 0.6) / 0.4 : x.kept;
      x.b.style.width = (w * 100).toFixed(1) + '%';
      x.val.textContent = mode === 'ioa' ? fmt(x.ioa, 3) : `${fmt(x.kept * 100, x.kept > 0.995 ? 0 : 1)}%`;
    });
  };
  set('ioa');
  pressed(buttons, btn => set(btn.dataset.drop === '30' ? 'kept' : 'ioa'));
}

/* ------------------------------------------------------------ 05 skill vs forecasts per hour */
export function pareto(node, buttons) {
  const tip = tooltip(node);
  const P0 = { t: 3.844, w: 2.253 }; // persistence RMSE, the zero of skill
  const P = [
    { n: 'GRU\u00a0+\u00a0HGT', s: 0.138, t: 1.832, w: 1.760, c: C.hgt, fill: true, shape: 'c', big: true },
    { n: 'GRU\u00a0+\u00a0HGT sem observações', s: 0.138, t: 1.794, w: 1.915, c: C.hgt, fill: false, shape: 'd' },
    { n: 'Pangu bruto', s: 1170, t: 1.617, w: 2.029, c: C.pangu, fill: false, shape: 'c' },
    { n: 'Pangu + MOS', s: 1170, t: 1.530, w: 1.904, c: C.pangu, fill: true, shape: 'c' },
    { n: 'Pangu + MOS híbrido', s: 1170, t: 1.409, w: 1.591, c: C.pangu, fill: true, shape: 's' },
    { n: 'WRF bruto', s: 17928, t: 2.089, w: 2.860, c: C.wrf, fill: false, shape: 'c' },
    { n: 'WRF + MOS', s: 17928, t: 1.863, w: 1.888, c: C.wrf, fill: true, shape: 'c' },
    { n: 'Persistência', s: 0, t: 3.844, w: 2.253, c: C.ref, fill: true, shape: 'c' },
    { n: 'Climatologia', s: 0, t: 3.109, w: 2.062, c: C.ref, fill: false, shape: 'c' },
  ];
  const skill = (p, k) => (1 - p[k] / P0[k]) * 100;
  const perHour = s => 3600 / s;
  let key = 't', groups = [], dims = null;
  function draw(W, H) {
    node.querySelector('svg')?.remove();
    const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'Habilidade sobre a persistência contra previsões por hora, nos 64 casos de 2025' });
    node.prepend(svg);
    const m = { l: 56, r: 24, t: 44, b: 52 };
    // x: forecasts an hour on the same CPU, log; the free references stand in their own column at the right
    const lo = Math.log10(0.1), hi = Math.log10(1e5), right = W - m.r - 70;
    const X = s => s === 0 ? W - m.r - 26 : m.l + (Math.log10(perHour(s)) - lo) / (hi - lo) * (right - m.l);
    dims = { m, W, H, svg };
    const ax = el('g', {}, svg);
    el('line', { x1: right + 22, x2: right + 22, y1: m.t, y2: H - m.b, stroke: '#232323', opacity: 0.12, 'stroke-dasharray': '2 4' }, ax);
    const tx = (x, txt, y = H - m.b + 22, anchor = 'middle') => { const e = el('text', { x, y, 'text-anchor': anchor, class: 'muted-t mono', 'font-size': 11 }, ax); e.textContent = txt; };
    tx(W - m.r - 26, 'sem custo');
    for (const [v, t] of [[1, '1'], [100, '100'], [1e4, '10.000']]) { const x = m.l + (Math.log10(v) - lo) / (hi - lo) * (right - m.l); el('line', { x1: x, x2: x, y1: m.t, y2: H - m.b, stroke: '#232323', opacity: 0.07 }, ax); tx(x, t); }
    const xl = el('text', { x: right, y: H - 8, 'text-anchor': 'end', 'font-size': 12, class: 'muted-t' }, ax); xl.textContent = 'previsões por hora na mesma CPU (log) →';
    el('text', { x: m.l - 44, y: 22, 'font-size': 12, class: 'muted-t y-title' }, ax);
    el('g', { class: 'y-axis' }, svg);
    groups = P.map(p => {
      const g = el('g', { class: 'hit pt', tabindex: 0, role: 'img' }, svg);
      g.style.transition = 'transform .6s cubic-bezier(.22,1,.36,1)';
      const r = p.big ? 8 : 6.5;
      const attrs = { fill: p.fill ? p.c : '#fff', stroke: p.c, 'stroke-width': 2.5 };
      el('circle', { r: 16, fill: 'transparent' }, g);
      if (p.shape === 's') el('rect', { x: -r, y: -r, width: r * 2, height: r * 2, rx: 2, ...attrs }, g);
      else if (p.shape === 'd') el('rect', { x: -r * .8, y: -r * .8, width: r * 1.6, height: r * 1.6, transform: 'rotate(45)', ...attrs }, g);
      else el('circle', { r, ...attrs }, g);
      const x = X(p.s), leftSide = x > W * 0.62 || p.n === 'GRU\u00a0+\u00a0HGT';
      const quiet = W < 560 && !['GRU\u00a0+\u00a0HGT', 'Pangu + MOS', 'WRF + MOS', 'Persistência'].includes(p.n);
      const lab = el('text', { x: leftSide ? -14 : 12, y: 4, 'text-anchor': leftSide ? 'end' : 'start', 'font-size': 12.5, 'font-weight': p.big ? 600 : 400 }, g); lab.textContent = quiet ? '' : p.n;
      g.addEventListener('pointerenter', () => { const r = node.getBoundingClientRect(), b = g.getBoundingClientRect(); tip.show(`<b>${p.n}</b><br>habilidade ${fmt(skill(p, key), 1)}% · ${p.s ? int(perHour(p.s)) + ' previsões por hora' : 'sem custo'}`, b.left - r.left + b.width / 2, b.top - r.top); });
      g.addEventListener('pointerleave', () => tip.hide());
      return { p, g, lab, x };
    });
    place();
  }
  function place() {
    if (!dims) return;
    const { m, W, H, svg } = dims;
    const y0 = key === 't' ? -10 : -30, y1 = key === 't' ? 70 : 40, step = 10;
    const Y = v => m.t + (1 - (v - y0) / (y1 - y0)) * (H - m.t - m.b);
    const yAxis = svg.querySelector('.y-axis');
    yAxis.replaceChildren();
    svg.querySelector('.y-title').textContent = `Habilidade sobre a persistência, ${key === 't' ? 'temperatura' : 'vento'} (%)`;
    for (let v = y0; v <= y1; v += step) {
      el('line', { x1: m.l, x2: W - m.r, y1: Y(v), y2: Y(v), stroke: '#232323', opacity: v === 0 ? 0.35 : 0.06 }, yAxis);
      const t = el('text', { x: m.l - 8, y: Y(v) + 4, 'text-anchor': 'end', class: 'muted-t mono', 'font-size': 11 }, yAxis); t.textContent = `${v}`;
    }
    const placed = [];
    for (const o of [...groups].sort((a, b) => skill(b.p, key) - skill(a.p, key))) {
      const y = Y(skill(o.p, key));
      o.g.style.transform = `translate(${o.x}px, ${y}px)`;
      o.g.setAttribute('aria-label', `${o.p.n}: habilidade ${fmt(skill(o.p, key), 1)}%`);
      let ly = 4;
      const side = o.lab.getAttribute('text-anchor');
      for (const q of placed) if (Math.abs(q.x - o.x) < 1 && q.side === side && Math.abs(q.y - (y + ly)) < 15) ly = q.y - y + 15;
      o.lab.setAttribute('y', ly);
      placed.push({ x: o.x, y: y + ly, side });
    }
  }
  onSize(node, draw);
  pressed(buttons, btn => { key = btn.dataset.var; place(); });
}

/* ------------------------------------------------------------ 06 update strategies: gain over the frozen model */
export function strategies(node, buttons) {
  const tip = tooltip(node);
  const A = [
    ['A0', 'Congelado', 0.509, 0.370, 1.97, 1.92],
    ['A1', 'Retreino cumulativo', 0.385, 0.348, 1.88, 1.61],
    ['A2', 'Retreino em janela', 0.416, 0.395, 2.02, 1.65],
    ['A3', 'Ajuste fino ingênuo', 0.390, 0.457, 1.99, 1.58],
    ['A4', 'Ajuste fino com replay', 0.386, 0.361, 1.92, 1.60],
    ['A5', 'EWC', 0.398, 0.450, 2.03, 1.59],
    ['A6', 'Shrink and perturb', 0.399, 0.355, 1.94, 1.63],
    ['A7', 'WiSE-FT', 0.398, 0.447, 2.02, 1.59],
    ['A8', 'LoRA', 0.398, 0.462, 2.01, 1.60],
    ['A9', 'Recalibração linear', 0.424, null, 2.01, 1.68],
    ['A10', 'Correção diária de viés', 0.448, null, 1.93, 1.77],
  ];
  const gain = (a, i) => a[i] == null ? null : (1 - a[i] / A[0][i]) * 100;
  node.classList.add('arms');
  const k = h('p', 't-label arms__k', node);
  const list = h('div', 'arms__list', node);
  const rows = A.map(a => {
    const r = h('div', `arms__row${a[0] === 'A1' || a[0] === 'A4' ? ' is-key' : ''}${a[0] === 'A0' ? ' is-ref' : ''}`, list);
    r.tabIndex = 0;
    h('span', 'arms__id', r, a[0]);
    h('span', 'arms__name', r, a[1]);
    const tr = h('span', 'arms__track', r);
    const b = h('i', '', tr);
    const v = h('span', 'arms__val', r);
    const show = () => { const nr = node.getBoundingClientRect(), rr = tr.getBoundingClientRect(); tip.show(`<b>${a[0]} ${a[1]}</b><br>perda ${fmt(a[2], 3)} · RMSE T ${fmt(a[4])} °C · vento ${fmt(a[5])} m/s`, rr.left - nr.left + rr.width * 0.5, rr.top - nr.top); };
    r.addEventListener('pointerenter', show); r.addEventListener('focus', show);
    r.addEventListener('pointerleave', () => tip.hide()); r.addEventListener('blur', () => tip.hide());
    return { a, b, v, r };
  });
  // bars diverge from zero: right is a gain over the frozen model, left a loss
  const set = metric => {
    const i = metric === 'L' ? 2 : 3;
    k.textContent = metric === 'L' ? 'Redução do erro em 2025 frente ao modelo congelado (%)' : 'Memória de 2020 a 2023 frente ao modelo congelado (%): à esquerda, o que foi esquecido';
    const vals = A.map(a => gain(a, i)).filter(v => v != null);
    const lo = Math.min(0, ...vals), hi = Math.max(0, ...vals), span = (hi - lo) * 1.08 || 1, zero = -lo / span * 100;
    list.style.setProperty('--zero', zero + '%');
    rows.forEach(({ a, b, v, r }) => {
      const g = gain(a, i);
      r.classList.toggle('is-neg', g != null && g < 0);
      if (g == null) { b.style.left = zero + '%'; b.style.width = '0%'; v.textContent = 'não se aplica'; return; }
      const w = Math.abs(g) / span * 100;
      b.style.left = (g < 0 ? zero - w : zero) + '%'; b.style.width = w + '%';
      v.textContent = a[0] === 'A0' ? 'referência' : `${g > 0 ? '+' : '−'}${fmt(Math.abs(g), 1)}%`;
    });
  };
  set('L');
  pressed(buttons, btn => set(btn.dataset.metric));
}
