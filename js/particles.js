// The inference path as ~13k particles. Time runs left to right: 48 h of context stream into one encoder
// plane (every node of the graph, laid out on its real map position), the graph carries messages to a decoder
// plane (the eight stations), and 24 h of forecast stream out. Colour is provenance: ERA5 mint, INMET white,
// IAG-USP amber. GRU: each station only reaches itself and the ERA5 streams stop at the encoders. HGT: the
// cross edges light up and the forecasts leave carrying the colours of every source that reached them.
// The pointer scatters the points; springs bring them home.

const VS = `#version 300 es
in vec3 pos; in vec4 col; uniform mat4 mvp; uniform float px; out vec3 c;
void main(){ vec4 p=mvp*vec4(pos,1.); gl_Position=col.a<.02?vec4(2.,2.,2.,1.):p; gl_PointSize=px*col.a/p.w; c=col.rgb*min(1.,col.a*2.); }`;
const FS = `#version 300 es
precision mediump float; in vec3 c; out vec4 o;
void main(){ vec2 d=gl_PointCoord-.5; float r=dot(d,d); if(r>.25) discard; o=vec4(c*(1.-r*3.4),1.); }`;

const rnd = (() => { let s = 11; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();
const gauss = () => { const u = rnd() || 1e-6, v = rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(6.283 * v); };

const RULE = [1, 1, 1];
const COL = { ERA5: [0.63, 1, 0.8], INMET: [1, 1, 1], IAG: [1, 0.77, 0.42] };
export const X = { in0: -2.1, enc: -0.6, dec: 0.6, out1: 1.5 };
// kinds of particle
const K = { STILL: 0, FLOW: 1 };
// groups: what the GRU / HGT switch does to them
const G = { ALWAYS: 0, CROSS: 1, OUT: 2 };

function build(data) {
  const lats = [...data.nodes.lat, ...data.stations.map(s => s.lat)], lons = [...data.nodes.lon, ...data.stations.map(s => s.lon)];
  const mlat = (Math.min(...lats) + Math.max(...lats)) / 2, mlon = (Math.min(...lons) + Math.max(...lons)) / 2;
  const k = Math.cos(23.8 * Math.PI / 180), sc = 0.82;
  const YZ = (lat, lon) => [(lat - mlat) * sc, (lon - mlon) * k * sc];
  const era = data.nodes.lat.map((la, i) => YZ(la, data.nodes.lon[i]));
  const st = data.stations.map(s => ({ ...s, yz: YZ(s.lat, s.lon), c: COL[s.type] }));
  const iag = st.find(s => s.type === 'IAG'), inmet = st.filter(s => s.type === 'INMET');

  const P = []; // { a:[x,y,z], b:[x,y,z], kind, group, phase, speed, s0, s1, c, c2, size, j:[..], gaps }
  const at = (x, yz) => [x, yz[0], yz[1]];
  const flow = (a, b, n, o) => {
    // a message arcs between the planes: its control point is lifted off the line, away from the map's centre
    let m = null;
    if (o.arc) {
      const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], d = Math.hypot(mid[1], mid[2]) || 1, lift = o.arc * (0.6 + rnd() * 0.8);
      m = [mid[0], mid[1] + mid[1] / d * lift + lift * 0.6, mid[2] + mid[2] / d * lift];
    }
    for (let i = 0; i < n; i++) P.push({ a, b, m, kind: K.FLOW, phase: rnd(), j: [gauss() * o.jit, gauss() * o.jit, gauss() * o.jit], ...o });
  };
  const ball = (p, n, r, o) => { for (let i = 0; i < n; i++) P.push({ a: p, b: p, kind: K.STILL, phase: 0, j: [gauss() * r, gauss() * r, gauss() * r], ...o }); };

  // 1. context streams, 48 h, into the encoder plane
  for (const q of era) flow(at(X.in0, q), at(X.enc, q), 7, { group: G.ALWAYS, s0: 0, s1: 0.42, c: COL.ERA5, size: 0.6, speed: 0.11, jit: 0.004 });
  for (const s of inmet) flow(at(X.in0, s.yz), at(X.enc, s.yz), 110, { group: G.ALWAYS, s0: 0, s1: 0.42, c: s.c, size: 1, speed: 0.11, jit: 0.007 });
  // the IAG has temperature only by day since 2023: its stream has gaps
  flow(at(X.in0, iag.yz), at(X.enc, iag.yz), 170, { group: G.ALWAYS, s0: 0, s1: 0.42, c: iag.c, size: 1.1, speed: 0.11, jit: 0.007, gaps: true });

  // 2. encoders: every node of the graph on its map position
  for (const q of era) ball(at(X.enc, q), 16, 0.008, { group: G.ALWAYS, s0: 0.43, s1: 0.43, c: COL.ERA5, size: 1 });
  for (const s of st) ball(at(X.enc, s.yz), s.type === 'IAG' ? 150 : 90, 0.018, { group: G.ALWAYS, s0: 0.43, s1: 0.43, c: s.c, size: 1.35 });

  // 3a. each station to its own decoder: the self loop, in both models
  for (const s of st) flow(at(X.enc, s.yz), at(X.dec, s.yz), 80, { group: G.ALWAYS, s0: 0.44, s1: 0.68, c: s.c, size: 0.95, speed: 0.22, jit: 0.006 });
  // 3b. the graph's cross edges (HGT only): ERA5 -> stations (k = 8), INMET -> IAG, INMET <-> INMET
  const near = (yz, n) => era.map(q => [q, (q[0] - yz[0]) ** 2 + (q[1] - yz[1]) ** 2]).sort((a, b) => a[1] - b[1]).slice(0, n).map(a => a[0]);
  // 3b. the graph's edges (HGT only), straight and dense: ERA5 -> stations (k = 8), INMET -> IAG, INMET <-> INMET
  for (const s of st) for (const q of near(s.yz, 8)) flow(at(X.enc, q), at(X.dec, s.yz), 90, { group: G.CROSS, s0: 0.44, s1: 0.68, c: COL.ERA5, size: 1, speed: 0.16, jit: 0.0025 });
  for (const s of inmet) flow(at(X.enc, s.yz), at(X.dec, iag.yz), 170, { group: G.CROSS, s0: 0.44, s1: 0.68, c: COL.INMET, size: 1.05, speed: 0.16, jit: 0.0025 });
  for (const a of inmet) for (const b of inmet) if (a !== b) flow(at(X.enc, a.yz), at(X.dec, b.yz), 46, { group: G.CROSS, s0: 0.44, s1: 0.68, c: COL.INMET, size: 0.9, speed: 0.16, jit: 0.0025 });

  // 4. decoders: the eight stations
  for (const s of st) ball(at(X.dec, s.yz), s.type === 'IAG' ? 150 : 90, 0.018, { group: G.ALWAYS, s0: 0.69, s1: 0.69, c: s.c, size: 1.35 });

  // 5. 24 h of forecast. GRU: the station's own colour. HGT: the colours of the sources that reached it.
  for (const s of st) {
    const mix = s.type === 'IAG' ? [[COL.ERA5, 0.5], [COL.INMET, 0.3], [s.c, 0.2]] : [[COL.ERA5, 0.6], [COL.INMET, 0.25], [s.c, 0.15]];
    const n = s.type === 'IAG' ? 160 : 110;
    for (let i = 0; i < n; i++) {
      let r = rnd(), c2 = mix[mix.length - 1][0];
      for (const [c, w] of mix) { if (r < w) { c2 = c; break; } r -= w; }
      flow(at(X.dec, s.yz), at(X.out1, s.yz), 1, { group: G.OUT, s0: 0.7, s1: 1, c: s.c, c2, size: 1, speed: 0.16, jit: 0.007 });
    }
  }
  // 6. time rulers under the streams, part of the scene so they follow every angle: a tick every 6 h,
  // taller at the ends. Context: -48 h to t_phi; forecast: t_phi to +24 h.
  RY = Math.min(...era.map(q => q[0]), ...st.map(x => x.yz[0])) - 0.14;
  for (const [x0, x1, hours] of RULERS.map(r => [r.x0, r.x1, r.h])) {
    for (let i = 0; i < 180; i++) { const u = i / 179; P.push({ a: [x0 + (x1 - x0) * u, RY, RZ], b: null, kind: K.STILL, phase: 0, j: [0, gauss() * 0.003, gauss() * 0.003], group: G.ALWAYS, s0: 0.43, s1: 0.43, c: RULE, size: 0.9 }); }
    for (let hh = 0; hh <= hours; hh += 6) {
      const x = x0 + (x1 - x0) * hh / hours, tall = hh === 0 || hh === hours ? 0.13 : 0.06;
      for (let i = 0; i < 16; i++) P.push({ a: [x, RY + tall * i / 15, RZ], b: null, kind: K.STILL, phase: 0, j: [0, 0, 0], group: G.ALWAYS, s0: 0.43, s1: 0.43, c: RULE, size: 1 });
    }
  }
  return { P, n: P.length };
}

// column-major 4x4 helpers
const mul = (a, b) => { const o = new Float32Array(16); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + j] * b[i * 4 + k]; o[i * 4 + j] = s; } return o; };
const persp = (f, ar, n, fa) => { const t = 1 / Math.tan(f / 2); return new Float32Array([t / ar, 0, 0, 0, 0, t, 0, 0, 0, 0, (fa + n) / (n - fa), -1, 0, 0, 2 * fa * n / (n - fa), 0]); };
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = a => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const look = (e, c) => {
  const z = norm(sub(e, c)), x = norm(cross([0, 1, 0], z)), y = cross(z, x);
  return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, e), -dot(y, e), -dot(z, e), 1]);
};

// the rulers' place in the scene and what they say
let RY = -1.1; const RZ = 0;
const RULERS = [
  { x0: X.in0, x1: X.enc, h: 48, t: '48 h de contexto', a: '−48 h', b: 't_φ' },
  { x0: X.dec, x1: X.out1, h: 24, t: '24 h previstas', a: 't_φ', b: '+24 h' },
];

export function startParticles(canvas, data, { reduced, labels, area }) {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: true });
  if (!gl) { canvas.dataset.live = 'none'; return { setShape() {} }; }
  const { P, n: N } = build(data);
  const sh = (t, src) => { const s = gl.createShader(t); gl.shaderSource(s, src); gl.compileShader(s); return s; };
  const prog = gl.createProgram();
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
  gl.bindAttribLocation(prog, 0, 'pos'); gl.bindAttribLocation(prog, 1, 'col'); gl.linkProgram(prog); gl.useProgram(prog);
  const uM = gl.getUniformLocation(prog, 'mvp'), uPx = gl.getUniformLocation(prog, 'px');
  const posBuf = gl.createBuffer(), colBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, colBuf); gl.bufferData(gl.ARRAY_BUFFER, N * 16, gl.DYNAMIC_DRAW);
  gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, posBuf); gl.bufferData(gl.ARRAY_BUFFER, N * 12, gl.DYNAMIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);

  const pos = new Float32Array(N * 3), col = new Float32Array(N * 4), off = new Float32Array(N * 3), vel = new Float32Array(N * 3);
  for (let i = 0; i < N * 3; i++) off[i] = reduced ? 0 : gauss() * 1.2;

  // stage labels (HTML over the canvas)
  const mk = (cls, txt) => { const e = document.createElement('span'); e.className = cls; e.textContent = txt; labels.append(e); return e; };
  const rulerTags = labels ? RULERS.map(r => ({ ...r, name: mk('flow-rule flow-rule--name', r.t), ea: mk('flow-rule', r.a), eb: mk('flow-rule', r.b) })) : [];


  let W = 0, H = 0, dpr = 1;
  let fit = null;
  const resize = () => { dpr = Math.min(2, devicePixelRatio || 1); W = canvas.width = Math.round(canvas.clientWidth * dpr); H = canvas.height = Math.round(canvas.clientHeight * dpr); fit = null; };
  // a clip-space scale and shift that puts the scene's box inside the free rectangle given by area()
  function fitTo(m) {
    const xs = [], ys = [];
    for (const x of [X.in0, X.out1]) for (const y of [-1.4, 1.05]) for (const z of [-1.05, 1.05]) {
      const w = m[3] * x + m[7] * y + m[11] * z + m[15];
      xs.push((m[0] * x + m[4] * y + m[8] * z + m[12]) / w); ys.push((m[1] * x + m[5] * y + m[9] * z + m[13]) / w);
    }
    const c = canvas.getBoundingClientRect(), r = area ? area() : { left: c.left, right: c.right, top: c.top, bottom: c.bottom };
    const nx = v => ((v - c.left) / c.width) * 2 - 1, ny = v => 1 - ((v - c.top) / c.height) * 2;
    const tx0 = nx(r.left), tx1 = nx(r.right), ty0 = ny(r.bottom), ty1 = ny(r.top);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const sc = Math.min((tx1 - tx0) / (x1 - x0), (ty1 - ty0) / (y1 - y0));
    const ox = (tx0 + tx1) / 2 - sc * (x0 + x1) / 2, oy = (ty0 + ty1) / 2 - sc * (y0 + y1) / 2;
    return new Float32Array([sc, 0, 0, 0, 0, sc, 0, 0, 0, 0, 1, 0, ox, oy, 0, 1]);
  }
  resize(); new ResizeObserver(resize).observe(canvas);

  let mouse = null, shape = 1, morph = 1, visible = false, started = reduced;
  const host = canvas.parentElement;
  const at = (x, y) => { const r = canvas.getBoundingClientRect(); mouse = [(x - r.left) * dpr, (y - r.top) * dpr]; };
  host.addEventListener('pointermove', e => { if (e.pointerType === 'mouse') at(e.clientX, e.clientY); }, { passive: true });
  host.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') mouse = null; });
  // a finger: touch events keep coming while the page scrolls under it (pointer events are cancelled then)
  host.addEventListener('touchstart', e => at(e.touches[0].clientX, e.touches[0].clientY), { passive: true });
  host.addEventListener('touchmove', e => at(e.touches[0].clientX, e.touches[0].clientY), { passive: true });
  host.addEventListener('touchend', () => { mouse = null; }, { passive: true });
  host.addEventListener('touchcancel', () => { mouse = null; }, { passive: true });

  const t0 = performance.now(); let prev = t0;
  function frame(now) {
    requestAnimationFrame(frame);
    if (!visible || !W) return;
    const dt = Math.min(0.1, (now - prev) / 1000); prev = now;
    const t = reduced ? 2.2 : (now - t0) / 1000;
    morph += (shape - morph) * (1 - Math.exp(-dt * 3));
    const phone = W / dpr < 1024;

    // a three-quarter view from the front, swaying a little so the depth reads
    const yaw = 0.48 + (reduced ? 0 : Math.sin(t * 0.18) * 0.06), ar = W / H;
    const centre = [-0.3, 0, 0], dist = 5.3;
    const eye = [centre[0] + Math.sin(yaw) * dist, 2.1, centre[2] + Math.cos(yaw) * dist];
    const base = mul(persp(0.72, ar, 0.1, 30), look(eye, centre));
    const right = [base[0], base[4], base[8]], up = [base[1], base[5], base[9]];
    if (!fit) fit = fitTo(mul(persp(0.72, ar, 0.1, 30), look([centre[0] + Math.sin(0.48) * dist, 2.1, centre[2] + Math.cos(0.48) * dist], centre)));
    const mvp = mul(fit, base);
    const rl = Math.hypot(...right), ul = Math.hypot(...up);

    // the inference pulse: a bright band runs along the path every 4.5 s
    const wave = (t / 4.5) % 1.25 - 0.1;
    const R = 120 * dpr, R2 = R * R, spring = started ? 26 : 0, damp = Math.exp(-dt * 7);
    for (let i = 0, j = 0, c4 = 0; i < N; i++, j += 3, c4 += 4) {
      const p = P[i];
      let u = 0, bx, by, bz;
      if (p.kind === K.FLOW) {
        u = (p.phase + t * p.speed) % 1;
        if (p.m) { // quadratic bezier
          const v = 1 - u, A = v * v, B = 2 * v * u, C = u * u;
          bx = A * p.a[0] + B * p.m[0] + C * p.b[0]; by = A * p.a[1] + B * p.m[1] + C * p.b[1]; bz = A * p.a[2] + B * p.m[2] + C * p.b[2];
        } else { bx = p.a[0] + (p.b[0] - p.a[0]) * u; by = p.a[1] + (p.b[1] - p.a[1]) * u; bz = p.a[2] + (p.b[2] - p.a[2]) * u; }
      } else { bx = p.a[0]; by = p.a[1]; bz = p.a[2]; }
      bx += p.j[0]; by += p.j[1]; bz += p.j[2];
      // visibility: the cross edges fade with the switch; the IAG's night hours are missing
      let vis = p.group === G.CROSS ? morph : 1;
      if (p.gaps && ((u * 48 + 2) % 24) > 9) vis = 0;
      const s = p.s0 + (p.s1 - p.s0) * u;
      const glow = Math.exp(-((s - wave) ** 2) / 0.0035);
      let cr = p.c[0], cg = p.c[1], cb = p.c[2];
      if (p.group === G.OUT) { cr += (p.c2[0] - cr) * morph; cg += (p.c2[1] - cg) * morph; cb += (p.c2[2] - cb) * morph; }
      // the ERA5 encoders dim when nothing leaves them (GRU)
      const dim = p.c === COL.ERA5 && p.group === G.ALWAYS && p.s0 > 0.4 ? 0.55 + 0.45 * morph : 1;
      const b = ((p.group === G.CROSS ? 1.05 : 0.6) + 1.1 * glow) * dim;
      col[c4] = cr * b; col[c4 + 1] = cg * b; col[c4 + 2] = cb * b; col[c4 + 3] = p.size * vis;

      const ox = off[j], oy = off[j + 1], oz = off[j + 2];
      if (mouse && !reduced) {
        const x = bx + ox, y = by + oy, z = bz + oz;
        const w = mvp[3] * x + mvp[7] * y + mvp[11] * z + mvp[15];
        const sx = ((mvp[0] * x + mvp[4] * y + mvp[8] * z + mvp[12]) / w * 0.5 + 0.5) * W;
        const sy = (0.5 - (mvp[1] * x + mvp[5] * y + mvp[9] * z + mvp[13]) / w * 0.5) * H;
        const dx = sx - mouse[0], dy = sy - mouse[1], d2 = dx * dx + dy * dy;
        if (d2 < R2) {
          const f = (1 - d2 / R2) * 0.9 / (Math.sqrt(d2) + 8 * dpr), fx = dx * f, fy = -dy * f;
          vel[j] += (right[0] / rl * fx + up[0] / ul * fy) * 1.2 + gauss() * 0.12;
          vel[j + 1] += (right[1] / rl * fx + up[1] / ul * fy) * 1.2 + gauss() * 0.12;
          vel[j + 2] += (right[2] / rl * fx + up[2] / ul * fy) * 1.2 + gauss() * 0.12;
        }
      }
      // a damped spring in seconds, so it settles the same at any frame rate
      vel[j] = (vel[j] - ox * spring * dt) * damp; vel[j + 1] = (vel[j + 1] - oy * spring * dt) * damp; vel[j + 2] = (vel[j + 2] - oz * spring * dt) * damp;
      off[j] = ox + vel[j] * dt; off[j + 1] = oy + vel[j + 1] * dt; off[j + 2] = oz + vel[j + 2] * dt;
      pos[j] = bx + off[j]; pos[j + 1] = by + off[j + 1]; pos[j + 2] = bz + off[j + 2];
    }
    gl.viewport(0, 0, W, H);
    gl.clearColor(0.137, 0.137, 0.137, 1); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.bindBuffer(gl.ARRAY_BUFFER, posBuf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, pos);
    gl.bindBuffer(gl.ARRAY_BUFFER, colBuf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, col);
    gl.uniformMatrix4fv(uM, false, mvp); gl.uniform1f(uPx, (phone ? 6 : 7.5) * dpr * Math.min(1.7, Math.max(0.7, fit[0])));
    gl.drawArrays(gl.POINTS, 0, N);

    const proj = (x, y, z) => { const w = mvp[3] * x + mvp[7] * y + mvp[11] * z + mvp[15]; return [((mvp[0] * x + mvp[4] * y + mvp[8] * z + mvp[12]) / w * 0.5 + 0.5) * W, (0.5 - (mvp[1] * x + mvp[5] * y + mvp[9] * z + mvp[13]) / w * 0.5) * H]; };

    // the rulers' labels, pinned under their 3D ticks
    const place = (e, x, y, z, shift) => { const [sx, sy] = proj(x, y, z); e.style.transform = `translate(${(sx / dpr).toFixed(1)}px, ${(sy / dpr).toFixed(1)}px) ${shift}`; };
    for (const r of rulerTags) {
      place(r.ea, r.x0, RY, RZ, 'translate(calc(-100% - 10px), -50%)');
      place(r.eb, r.x1, RY, RZ, 'translate(10px, -50%)');
      place(r.name, (r.x0 + r.x1) / 2, RY, RZ, 'translate(-50%, 16px)');
    }
  }
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; prev = performance.now(); if (visible) started = true; }, { threshold: 0.2 }).observe(canvas);
  requestAnimationFrame(frame);
  canvas.dataset.live = 'webgl2';
  return { setShape(v) { shape = v; } };
}
