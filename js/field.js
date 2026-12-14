// Draws the two pictures the hero blends: the ERA5 field on a 25 km grid (what a global model hands you)
// and the heterogeneous graph over the fine field (what the HGT sees). Both from data/snapshot.json.

const STOPS = [[0, '#12302a'], [0.3, '#1f6b55'], [0.6, '#49c08e'], [0.85, '#a1ffcb'], [1, '#f2fff7']];
const T0 = 20, T1 = 37.5;
const BG = '#232323';
const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const RAMP = STOPS.map(([p, c]) => [p, hex(c)]);

export function color(t) {
  const x = Math.min(1, Math.max(0, (t - T0) / (T1 - T0)));
  for (let i = 1; i < RAMP.length; i++) {
    if (x <= RAMP[i][0]) {
      const [p0, a] = RAMP[i - 1], [p1, b] = RAMP[i], f = (x - p0) / (p1 - p0);
      return a.map((v, k) => Math.round(v + (b[k] - v) * f));
    }
  }
  return RAMP[RAMP.length - 1][1];
}

const COSLAT = Math.cos(23.8 * Math.PI / 180);

// where the map sits on a W x H canvas
export function layout(data, W, H) {
  const { lat0, lat1, lon0, lon1 } = data.box;
  const mw = (lon1 - lon0) * COSLAT, mh = lat1 - lat0;
  const phone = W < 760;
  // a phone gives the map its own stage under the words, 80vw tall (css: .hero-copy padding-bottom)
  const s = phone ? W * 1.2 / mw : Math.max(H * 1.02 / mh, W * 0.62 / mw);
  const cx = phone ? W * 0.5 : W * 0.66, cy = phone ? H - W * 0.4 : H * 0.52;
  const x0 = cx - (mw * s) / 2, y0 = cy - (mh * s) / 2;
  return {
    s, x0, y0, w: mw * s, h: mh * s,
    px: (lon, lat) => [x0 + (lon - lon0) * COSLAT * s, y0 + (lat1 - lat) * s],
  };
}

function gridCanvas(g) {
  const c = document.createElement('canvas');
  c.width = g.nx; c.height = g.ny;
  const ctx = c.getContext('2d'), img = ctx.createImageData(g.nx, g.ny);
  g.v.forEach((t, i) => { const [r, gg, b] = color(t); img.data.set([r, gg, b, 255], i * 4); });
  ctx.putImageData(img, 0, 0);
  return c;
}

function fadeEdges(ctx, L, W, H) {
  // the field dissolves into the ground at the map's edges
  const f = Math.min(L.w, L.h) * 0.14;
  const sides = [
    [L.x0, 0, L.x0 + f, 0, L.x0 - 2, L.y0 - 2, f + 2, L.h + 4],
    [L.x0 + L.w, 0, L.x0 + L.w - f, 0, L.x0 + L.w - f, L.y0 - 2, f + 2, L.h + 4],
    [0, L.y0, 0, L.y0 + f, L.x0 - 2, L.y0 - 2, L.w + 4, f + 2],
    [0, L.y0 + L.h, 0, L.y0 + L.h - f, L.x0 - 2, L.y0 + L.h - f, L.w + 4, f + 2],
  ];
  for (const [ax, ay, bx, by, x, y, w, h] of sides) {
    const gr = ctx.createLinearGradient(ax, ay, bx, by);
    gr.addColorStop(0, BG); gr.addColorStop(1, 'rgba(35,35,35,0)');
    ctx.fillStyle = gr; ctx.fillRect(x, y, w, h);
  }
}

// the state of São Paulo (its coast and borders) and the city, from IBGE's meshes
function outline(ctx, data, L, dpr, a = 1) {
  if (!data.outline) return;
  const path = rings => { ctx.beginPath(); for (const r of rings) r.forEach(([lon, lat], i) => { const [x, y] = L.px(lon, lat); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }); };
  ctx.save();
  ctx.lineJoin = 'round';
  path(data.outline.state); ctx.strokeStyle = `rgba(255,255,255,${0.55 * a})`; ctx.lineWidth = 1.4 * dpr; ctx.stroke();
  path(data.outline.city); ctx.fillStyle = `rgba(255,255,255,${0.06 * a})`; ctx.fill(); ctx.strokeStyle = `rgba(255,255,255,${0.85 * a})`; ctx.lineWidth = 1.6 * dpr; ctx.setLineDash([4 * dpr, 3 * dpr]); ctx.stroke();
  ctx.restore();
}

export function drawGrid(data, W, H, dpr) {
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d');
  ctx.fillStyle = BG; ctx.fillRect(0, 0, W, H);
  const L = layout(data, W, H);
  const g = data.coarse;
  const cw = L.w / g.nx, ch = (g.ny * g.step) * L.s / g.ny;
  const gap = Math.max(1, dpr);
  g.v.forEach((t, i) => {
    const x = i % g.nx, y = (i / g.nx) | 0;
    const [r, gg, b] = color(t);
    ctx.fillStyle = `rgb(${r},${gg},${b})`;
    ctx.fillRect(L.x0 + x * cw + gap / 2, L.y0 + y * ch + gap / 2, cw - gap, ch - gap);
  });
  outline(ctx, data, L, dpr, 0.8);
  fadeEdges(ctx, L, W, H);
  return c;
}

export function drawGraph(data, W, H, dpr) {
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d');
  ctx.fillStyle = BG; ctx.fillRect(0, 0, W, H);
  const L = layout(data, W, H);
  // the fine field, smooth and dimmed so the graph reads over it
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  ctx.globalAlpha = 0.5;
  ctx.drawImage(gridCanvas(data.fine), L.x0, L.y0, L.w, L.h);
  ctx.globalAlpha = 1;
  outline(ctx, data, L, dpr);
  fadeEdges(ctx, L, W, H);

  const nodes = data.nodes.lat.map((la, i) => L.px(data.nodes.lon[i], la));
  const st = data.stations.map(s => ({ ...s, p: L.px(s.lon, s.lat) }));
  const iag = st.find(s => s.type === 'IAG'), inmet = st.filter(s => s.type === 'INMET');
  const near = (p, k) => nodes.map(q => [q, (q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2]).sort((a, b) => a[1] - b[1]).slice(0, k).map(a => a[0]);
  const line = (a, b) => { ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); };

  // ERA5 -> stations (k = 8)
  ctx.lineWidth = 1 * dpr; ctx.strokeStyle = 'rgba(161,255,203,.55)';
  for (const s of st) for (const q of near(s.p, 8)) line(q, s.p);
  // INMET -> IAG and INMET <-> INMET
  ctx.strokeStyle = 'rgba(255,255,255,.5)'; ctx.lineWidth = 1.2 * dpr;
  for (const a of inmet) { line(a.p, iag.p); for (const b of inmet) if (a !== b) line(a.p, b.p); }
  // ERA5 nodes
  ctx.fillStyle = 'rgba(242,255,247,.85)';
  for (const q of nodes) { ctx.beginPath(); ctx.arc(q[0], q[1], 2.2 * dpr, 0, Math.PI * 2); ctx.fill(); }
  // stations
  ctx.font = `500 ${12 * dpr}px "DM Mono", ui-monospace, monospace`;
  for (const s of st) {
    const big = s.type === 'IAG';
    ctx.beginPath(); ctx.arc(s.p[0], s.p[1], (big ? 9 : 6) * dpr, 0, Math.PI * 2);
    ctx.fillStyle = big ? '#a1ffcb' : '#232323'; ctx.fill();
    ctx.lineWidth = 2 * dpr; ctx.strokeStyle = big ? '#232323' : '#ffffff'; ctx.stroke();
    const label = `${s.id === 'IAG' ? 'IAG-USP' : s.id} ${s.t == null ? '' : s.t.toFixed(1).replace('.', ',') + '°'}`;
    const tx = s.p[0] + 12 * dpr, ty = s.p[1] - 10 * dpr, tw = ctx.measureText(label).width;
    ctx.fillStyle = 'rgba(35,35,35,.82)';
    ctx.fillRect(tx - 5 * dpr, ty - 13 * dpr, tw + 10 * dpr, 19 * dpr);
    ctx.fillStyle = '#ffffff'; ctx.fillText(label, tx, ty);
  }
  return c;
}
