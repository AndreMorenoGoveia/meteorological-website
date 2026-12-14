// Fluid reveal: a small stable-fluids solver (Stam 1999, in the shape of the well-known WebGL fluid demos)
// whose dye is used as a mask. Two cloud layers ride the same wind: a light one, a procedural cloud field
// drifting east, that lets the graph show faintly, and a dense one (the dye) left by the pointer, a finger or
// a tap, under which picture B shows through picture A in full.

const VS = `#version 300 es
in vec2 p; out vec2 uv; out vec2 L; out vec2 R; out vec2 T; out vec2 B; uniform vec2 tx;
void main(){ uv=p*.5+.5; L=uv-vec2(tx.x,0.); R=uv+vec2(tx.x,0.); T=uv+vec2(0.,tx.y); B=uv-vec2(0.,tx.y); gl_Position=vec4(p,0.,1.); }`;

const FS = {
  splat: `uniform sampler2D tgt; uniform float aspect; uniform vec3 color; uniform vec2 pt; uniform float r;
    void main(){ vec2 d=uv-pt; d.x*=aspect; vec3 s=exp(-dot(d,d)/r)*color; o=vec4(texture(tgt,uv).xyz+s,1.); }`,
  advect: `uniform sampler2D vel; uniform sampler2D src; uniform vec2 tx; uniform float dt; uniform float diss; uniform vec2 wind;
    void main(){ vec2 c=uv-dt*(texture(vel,uv).xy+wind)*tx; o=texture(src,c)/(1.+diss*dt); o.a=1.; }`,
  div: `uniform sampler2D vel;
    void main(){ float l=texture(vel,L).x, r=texture(vel,R).x, t=texture(vel,T).y, b=texture(vel,B).y;
      vec2 c=texture(vel,uv).xy; if(L.x<0.)l=-c.x; if(R.x>1.)r=-c.x; if(T.y>1.)t=-c.y; if(B.y<0.)b=-c.y;
      o=vec4(.5*(r-l+t-b),0.,0.,1.); }`,
  curl: `uniform sampler2D vel;
    void main(){ o=vec4(.5*(texture(vel,R).y-texture(vel,L).y-texture(vel,T).x+texture(vel,B).x),0.,0.,1.); }`,
  vort: `uniform sampler2D vel; uniform sampler2D curl; uniform float k; uniform float dt;
    void main(){ float l=texture(curl,L).x, r=texture(curl,R).x, t=texture(curl,T).x, b=texture(curl,B).x, c=texture(curl,uv).x;
      vec2 f=.5*vec2(abs(t)-abs(b),abs(r)-abs(l)); f/=length(f)+1e-4; f*=k*c; f.y*=-1.;
      o=vec4(texture(vel,uv).xy+f*dt,0.,1.); }`,
  press: `uniform sampler2D pr; uniform sampler2D dv;
    void main(){ o=vec4((texture(pr,L).x+texture(pr,R).x+texture(pr,B).x+texture(pr,T).x-texture(dv,uv).x)*.25,0.,0.,1.); }`,
  grad: `uniform sampler2D pr; uniform sampler2D vel;
    void main(){ vec2 v=texture(vel,uv).xy-vec2(texture(pr,R).x-texture(pr,L).x,texture(pr,T).x-texture(pr,B).x); o=vec4(v,0.,1.); }`,
  scale: `uniform sampler2D src; uniform float v; void main(){ o=v*texture(src,uv); }`,
  show: `uniform sampler2D dye; uniform sampler2D A; uniform sampler2D Bt; uniform sampler2D sky; uniform vec3 rim; uniform float time; uniform float aspect; uniform vec3 flash;
    float h(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
    float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
      return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
    float fbm(vec2 p){ float a=.5, s=0.; for(int i=0;i<5;i++){ s+=a*vn(p); p=p*2.03+vec2(1.7,9.2); a*=.5; } return s; }
    void main(){ vec4 d=texture(dye,uv); vec2 q=vec2(uv.x,1.-uv.y);
      vec2 w=uv*vec2(aspect,1.)*3.2; float n=fbm(w+vec2(time*.035,time*.012));
      // the light layer: a field of cloud the wind carries slowly to the east, its shapes changing as it goes
      // (computed on the CPU, cloudAt, and uploaded each frame: the lightning reads the very same field)
      float l=texture(sky,uv).r*1.2;
      float m=clamp(d.r,0.,1.6)*(.65+.7*n);
      float rv=smoothstep(.07,.45,m), haze=smoothstep(.06,.55,l);
      vec3 a=texture(A,q).rgb, b=texture(Bt,q).rgb;
      vec3 c=mix(a,b,max(rv,haze*.42));
      c+=vec3(.82,1.,.92)*(haze*.24*(1.-rv)+smoothstep(.15,1.,m)*(.55+.45*n)*.16);
      // lightning: the cloud round the strike turns to its own white for an instant, the map under it stays dark
      vec2 fd=(uv-flash.xy)*vec2(aspect,1.); float g=flash.z*exp(-dot(fd,fd)/.0025);
      float cm=max(smoothstep(.25,.75,l),smoothstep(.15,.8,m))*(.7+.6*n);
      c=mix(c,vec3(.88,.93,1.),clamp(g*cm,0.,.85));
      float edge=smoothstep(.03,.12,m)-smoothstep(.12,.34,m);
      o=vec4(c+rim*edge*.5,1.); }`,
};

// the light cloud layer of the show shader, on the CPU (same hash, same noise): where to strike
const fr = x => x - Math.floor(x);
function hash(x, y) {
  let a = fr(x * 0.1031), b = fr(y * 0.1031), c = fr(x * 0.1031);
  const d = a * (b + 33.33) + b * (c + 33.33) + c * (a + 33.33); a += d; b += d; c += d;
  return fr((a + b) * c);
}
function vnoise(x, y) {
  const ix = Math.floor(x), iy = Math.floor(y); let fx = x - ix, fy = y - iy;
  fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
  const a = hash(ix, iy), b = hash(ix + 1, iy), c = hash(ix, iy + 1), d = hash(ix + 1, iy + 1);
  return (a + (b - a) * fx) + ((c + (d - c) * fx) - (a + (b - a) * fx)) * fy;
}
function fbm(x, y) { let a = 0.5, s = 0; for (let i = 0; i < 5; i++) { s += a * vnoise(x, y); x = x * 2.03 + 1.7; y = y * 2.03 + 9.2; a *= 0.5; } return s; }
const smooth = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
function cloudAt(u, v, t, aspect) {
  let px = u * aspect * 1.5 - t * 0.018, py = v * 1.5 - t * 0.004;
  const wx = fbm(px, py + t * 0.013), wy = fbm(px + 5.2 - t * 0.011, py + 1.3 - t * 0.011);
  px += 0.55 * wx; py += 0.55 * wy;
  return smooth(0.5, 0.85, fbm(px, py)) * 1.1;
}

export function startFluid(canvas, picA, picB, { reduced, focus }) {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, premultipliedAlpha: false, preserveDrawingBuffer: false });
  if (!gl || !gl.getExtension('EXT_color_buffer_float') || reduced) return startStill(canvas, picA, picB);
  gl.getExtension('OES_texture_float_linear');

  const prog = {};
  const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
  const vs = sh(gl.VERTEX_SHADER, VS);
  for (const [k, body] of Object.entries(FS)) {
    const p = gl.createProgram();
    gl.attachShader(p, vs);
    gl.attachShader(p, sh(gl.FRAGMENT_SHADER, `#version 300 es\nprecision highp float; precision highp sampler2D;\nin vec2 uv; in vec2 L; in vec2 R; in vec2 T; in vec2 B; out vec4 o;\n${body}`));
    gl.bindAttribLocation(p, 0, 'p'); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const u = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) { const name = gl.getActiveUniform(p, i).name; u[name] = gl.getUniformLocation(p, name); }
    prog[k] = { p, u };
  }
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  const fbo = (w, h, ifmt, fmt) => {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.texImage2D(gl.TEXTURE_2D, 0, ifmt, w, h, 0, fmt, gl.HALF_FLOAT, null);
    const f = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT);
    return { t, f, w, h };
  };
  const pair = (w, h, i, f) => { let a = fbo(w, h, i, f), b = fbo(w, h, i, f); return { get r() { return a; }, get w() { return b; }, swap() { [a, b] = [b, a]; }, wd: w, ht: h }; };
  const imgTex = img => {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img); return t;
  };

  let vel, dye, dv, cu, pr, texA, texB, W = 0, H = 0;
  function resize() {
    const dpr = Math.min(1.5, devicePixelRatio || 1);
    W = Math.round(canvas.clientWidth * dpr); H = Math.round(canvas.clientHeight * dpr);
    if (!W || !H) return;
    canvas.width = W; canvas.height = H;
    const sim = 128, dres = 512, ar = W / H;
    const sw = ar > 1 ? Math.round(sim * ar) : sim, sh2 = ar > 1 ? sim : Math.round(sim / ar);
    const dw = ar > 1 ? Math.round(dres * ar) : dres, dh = ar > 1 ? dres : Math.round(dres / ar);
    vel = pair(sw, sh2, gl.RG16F, gl.RG); dye = pair(dw, dh, gl.RGBA16F, gl.RGBA);
    dv = fbo(sw, sh2, gl.R16F, gl.RED); cu = fbo(sw, sh2, gl.R16F, gl.RED); pr = pair(sw, sh2, gl.R16F, gl.RED);
    texA = imgTex(picA(W, H, dpr)); texB = imgTex(picB(W, H, dpr));
  }

  const bind = (u, unit, tex) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, tex); gl.uniform1i(u, unit); };
  const run = (P, target, w, h) => {
    gl.useProgram(P.p);
    if (P.u.tx) gl.uniform2f(P.u.tx, 1 / w, 1 / h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target ? target.f : null);
    gl.viewport(0, 0, w, h);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  };

  function splat(x, y, dx, dy, amount = 1, radius = 0.0022) {
    const P = prog.splat; gl.useProgram(P.p);
    gl.uniform1f(P.u.aspect, W / H); gl.uniform2f(P.u.pt, x, y); gl.uniform1f(P.u.r, radius);
    bind(P.u.tgt, 0, vel.r.t); gl.uniform3f(P.u.color, dx, dy, 0); run(P, vel.w, vel.wd, vel.ht); vel.swap();
    gl.useProgram(P.p); bind(P.u.tgt, 0, dye.r.t); gl.uniform3f(P.u.color, amount, amount, amount); gl.uniform1f(P.u.r, radius * 1.6);
    run(P, dye.w, dye.wd, dye.ht); dye.swap();
  }

  function step(dt) {
    let P = prog.curl; gl.useProgram(P.p); bind(P.u.vel, 0, vel.r.t); run(P, cu, vel.wd, vel.ht);
    P = prog.vort; gl.useProgram(P.p); bind(P.u.vel, 0, vel.r.t); bind(P.u.curl, 1, cu.t); gl.uniform1f(P.u.k, 18); gl.uniform1f(P.u.dt, dt); run(P, vel.w, vel.wd, vel.ht); vel.swap();
    P = prog.div; gl.useProgram(P.p); bind(P.u.vel, 0, vel.r.t); run(P, dv, vel.wd, vel.ht);
    P = prog.scale; gl.useProgram(P.p); bind(P.u.src, 0, pr.r.t); gl.uniform1f(P.u.v, 0.8); run(P, pr.w, vel.wd, vel.ht); pr.swap();
    P = prog.press; gl.useProgram(P.p); bind(P.u.dv, 1, dv.t);
    for (let i = 0; i < 20; i++) { bind(P.u.pr, 0, pr.r.t); run(P, pr.w, vel.wd, vel.ht); pr.swap(); }
    P = prog.grad; gl.useProgram(P.p); bind(P.u.pr, 0, pr.r.t); bind(P.u.vel, 1, vel.r.t); run(P, vel.w, vel.wd, vel.ht); vel.swap();
    P = prog.advect; gl.useProgram(P.p); gl.uniform1f(P.u.dt, dt);
    gl.uniform2f(P.u.wind, 0, 0); bind(P.u.vel, 0, vel.r.t); bind(P.u.src, 1, vel.r.t); gl.uniform1f(P.u.diss, 0.25); run(P, vel.w, vel.wd, vel.ht); vel.swap();
    gl.useProgram(P.p); gl.uniform2f(P.u.tx, 1 / vel.wd, 1 / vel.ht);
    gl.uniform2f(P.u.wind, WIND[0], WIND[1]); bind(P.u.vel, 0, vel.r.t); bind(P.u.src, 1, dye.r.t); gl.uniform1f(P.u.diss, 0.4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, dye.w.f); gl.viewport(0, 0, dye.wd, dye.ht); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); dye.swap();
  }

  // the light cloud layer, NX x NY cells over the canvas, refreshed every frame
  const NX = 72, cloudTex = gl.createTexture();
  let NY = 45, cloud = new Float32Array(NX * NY), bytes = new Uint8Array(NX * NY);
  gl.bindTexture(gl.TEXTURE_2D, cloudTex);
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  function updateCloud(t) {
    const ny = Math.max(8, Math.round(NX * H / W));
    if (ny !== NY) { NY = ny; cloud = new Float32Array(NX * NY); bytes = new Uint8Array(NX * NY); }
    for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
      const l = cloudAt((i + 0.5) / NX, (j + 0.5) / NY, t, W / H);
      cloud[j * NX + i] = l; bytes[j * NX + i] = Math.min(255, Math.round(l / 1.2 * 255));
    }
    gl.bindTexture(gl.TEXTURE_2D, cloudTex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, NX, NY, 0, gl.RED, gl.UNSIGNED_BYTE, bytes);
  }
  // the cloud at (u, v), v from the bottom, read from the same grid the shader shows (bilinear)
  function cloudHere(u, v) {
    const x = Math.min(NX - 1.001, Math.max(0, u * NX - 0.5)), y = Math.min(NY - 1.001, Math.max(0, v * NY - 0.5));
    const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j, c = (a, b) => cloud[b * NX + a];
    return (c(i, j) * (1 - fx) + c(i + 1, j) * fx) * (1 - fy) + (c(i, j + 1) * (1 - fx) + c(i + 1, j + 1) * fx) * fy;
  }

  function show(now) {
    updateCloud(now / 1000);
    const P = prog.show; gl.useProgram(P.p);
    bind(P.u.dye, 0, dye.r.t); bind(P.u.A, 1, texA); bind(P.u.Bt, 2, texB); bind(P.u.sky, 3, cloudTex); gl.uniform3f(P.u.rim, 0.63, 1, 0.8);
    gl.uniform1f(P.u.time, now / 1000); gl.uniform1f(P.u.aspect, W / H);
    gl.uniform3f(P.u.flash, bolt.x, bolt.y, boltLight(now));
    run(P, null, W, H);
  }

  // pointer: listen on the whole hero (the words lie over the canvas)
  const host = canvas.parentElement;
  let last = null, idle = 0;
  // a finger is a much gentler stirrer than the mouse: on the phone the map is zoomed in, so a full-size
  // stroke would tear the clouds wide open
  const move = (e, f = 1) => {
    const r = canvas.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width, y = 1 - (e.clientY - r.top) / r.height;
    if (last) {
      const dx = x - last[0], dy = y - last[1];
      if (dx || dy) splat(x, y, dx * 5200 * f, dy * 5200 * f, 1.2 * f, 0.0034 * f);
    }
    last = [x, y]; idle = 0;
  };
  host.addEventListener('pointermove', e => { if (e.pointerType === 'mouse') move(e); }, { passive: true });
  host.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') last = null; });
  // a finger stirs the fluid while it scrolls the page too (pointer events stop once a scroll starts)
  const burst = e => {
    const r = canvas.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = 1 - (e.clientY - r.top) / r.height;
    for (let k = 0; k < 3; k++) { const a = k / 3 * Math.PI * 2 + Math.random(); splat(x, y, Math.cos(a) * 90, Math.sin(a) * 90, 0.3, 0.0016); }
  };
  host.addEventListener('touchstart', e => { last = null; burst(e.touches[0]); move(e.touches[0], 0.35); host.querySelector('.hero-tap')?.classList.add('is-gone'); }, { passive: true });
  host.addEventListener('touchmove', e => move(e.touches[0], 0.35), { passive: true });
  host.addEventListener('touchend', () => { last = null; }, { passive: true });

  // the intro: one stroke across the map so the first screen already shows both pictures
  let intro = 0;
  const introPath = t => [0.48 + 0.34 * t, 0.5 + 0.16 * Math.sin(t * Math.PI * 1.6)];

  let raf = 0, prev = performance.now(), visible = true;
  // lightning: every 1.5 to 4.5 s, a strike from a thick part of the cloud layer (read from the grid the shader
  // shows, so it is born inside the cloud), mostly round the city of São Paulo. A fractal channel with random branches, one to three return strokes on the same
  // path, each a few tens of milliseconds, and the cloud round it lit for as long.
  const sky = document.createElement('canvas');
  sky.className = 'fluid fluid--bolt'; sky.setAttribute('aria-hidden', 'true');
  canvas.after(sky);
  const sc = sky.getContext('2d');
  const bolt = { x: 0, y: 0, t: performance.now() + 1500, pulses: [], path: [] };
  function strike(now) {
    bolt.t = now + 1500 + Math.random() * 3000;
    // two strikes in three are drawn round the city of São Paulo, the rest anywhere over the map
    const f = focus?.(W, H), near = f && Math.random() < 0.67;
    let best = null;
    for (let i = 0; i < 80; i++) {
      const g = () => (Math.random() + Math.random() + Math.random() - 1.5) * 0.09;
      const x = near ? f[0] + g() : 0.42 + Math.random() * 0.55, y = near ? f[1] + g() * W / H : 0.3 + Math.random() * 0.6;
      const l = cloudHere(x, y);
      if (!best || l > best[2]) best = [x, y, l];
    }
    if (best[2] < 0.55) { bolt.t = now + 400; return; } // no thick cloud there: try again soon
    [bolt.x, bolt.y] = best;
    const cw = sky.clientWidth, ch = sky.clientHeight, x0 = bolt.x * cw, y0 = (1 - bolt.y) * ch;
    const ang = Math.PI / 2 + (Math.random() - 0.5) * 1.6, len = 22 + Math.random() * 26; // a few km at this scale
    bolt.path = [];
    channel(x0, y0, ang, len, 1.3, 0);
    // the channel shows only inside the cloud: each point is as bright as the cloud is thick there
    for (const c of bolt.path) c.a = c.pts.map(([x, y]) => smooth(0.4, 0.7, cloudHere(x / cw, 1 - y / ch)));
    const n = 1 + Math.floor(Math.random() * 3);
    bolt.pulses = Array.from({ length: n }, (_, i) => [now + i * (110 + Math.random() * 120), i ? 0.55 + Math.random() * 0.35 : 1]);
  }
  // a channel: a jagged line by midpoint displacement, with branches off it (and branches of branches)
  function channel(x, y, ang, len, w, level) {
    let pts = [[x, y], [x + Math.cos(ang) * len, y + Math.sin(ang) * len]];
    for (let k = 0, d = len * 0.34; k < 4; k++, d *= 0.55) {
      const out = [pts[0]];
      for (let i = 1; i < pts.length; i++) {
        const [ax, ay] = pts[i - 1], [bx, by] = pts[i], dx = bx - ax, dy = by - ay, r = Math.hypot(dx, dy) || 1, o = (Math.random() - 0.5) * d;
        out.push([(ax + bx) / 2 - dy / r * o, (ay + by) / 2 + dx / r * o], [bx, by]);
      }
      pts = out;
    }
    bolt.path.push({ pts, w });
    if (level > 1) return;
    for (let i = 2; i < pts.length - 2; i += 2) {
      if (Math.random() > (level ? 0.12 : 0.3)) continue;
      const side = Math.random() < 0.5 ? -1 : 1, rest = len * (1 - i / pts.length);
      channel(pts[i][0], pts[i][1], ang + side * (0.35 + Math.random() * 0.6), rest * (0.3 + Math.random() * 0.4), w * 0.5, level + 1);
    }
  }
  function boltLight(now) {
    if (now > bolt.t) strike(now);
    let v = 0;
    for (const [t0, a] of bolt.pulses) { const d = now - t0; if (d >= 0 && d < 260) v = Math.max(v, a * (d < 60 ? 1 : Math.exp(-(d - 60) / 35))); }
    // the channel itself
    const dpr = Math.min(1.5, devicePixelRatio || 1), cw = sky.clientWidth, ch = sky.clientHeight;
    if (sky.width !== Math.round(cw * dpr)) { sky.width = Math.round(cw * dpr); sky.height = Math.round(ch * dpr); }
    if (v > 0.03 || sky._on) {
      sc.setTransform(dpr, 0, 0, dpr, 0, 0); sc.clearRect(0, 0, cw, ch); sky._on = v > 0.03;
      if (sky._on) {
        sc.globalCompositeOperation = 'lighter'; sc.lineJoin = sc.lineCap = 'round';
        for (const { pts, w, a } of bolt.path) for (let i = 1; i < pts.length; i++) {
          const k = v * Math.min(a[i - 1], a[i]);
          if (k < 0.02) continue;
          const seg = () => { sc.beginPath(); sc.moveTo(...pts[i - 1]); sc.lineTo(...pts[i]); sc.stroke(); };
          sc.strokeStyle = `rgba(150,185,255,${0.16 * k})`; sc.lineWidth = w * 4; seg();
          sc.strokeStyle = `rgba(235,242,255,${k})`; sc.lineWidth = w; seg();
        }
      }
    }
    return v;
  }
  const WIND = [14, 2]; // the breeze that carries the dense layer across the map (sim cells per second)
  function frame(now) {
    raf = requestAnimationFrame(frame);
    if (!visible || !W) return;
    const dt = Math.min(0.025, (now - prev) / 1000); prev = now;
    if (intro < 1) {
      const a = introPath(intro), b = introPath(Math.min(1, intro + dt * 0.55));
      splat(b[0], b[1], (b[0] - a[0]) * 5000, (b[1] - a[1]) * 5000, 1.1);
      intro += dt * 0.55;
    }
    // after a long pause, a slow wander keeps the hint alive
    idle += dt;
    if (idle > 5 && intro >= 1) {
      const t = now / 1000;
      const x = 0.66 + 0.18 * Math.cos(t * 0.37), y = 0.5 + 0.22 * Math.sin(t * 0.53);
      splat(x, y, -Math.sin(t * 0.37) * 4, Math.cos(t * 0.53) * 6, 0.5, 0.0024);
    }
    step(dt);
    show(now);
  }

  resize();
  new ResizeObserver(() => resize()).observe(canvas);
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; prev = performance.now(); }).observe(canvas);
  document.addEventListener('visibilitychange', () => { visible = !document.hidden; prev = performance.now(); });
  raf = requestAnimationFrame(frame);
  canvas.dataset.live = 'webgl2';
}

// No WebGL2 float targets, or reduced motion: one still picture, the graph shown in a soft disc round the IAG.
function startStill(canvas, picA, picB) {
  const paint = () => {
    const dpr = Math.min(1.5, devicePixelRatio || 1);
    const W = canvas.width = Math.round(canvas.clientWidth * dpr), H = canvas.height = Math.round(canvas.clientHeight * dpr);
    if (!W || !H) return;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(picA(W, H, dpr), 0, 0);
    const b = picB(W, H, dpr), m = document.createElement('canvas'); m.width = W; m.height = H;
    const mc = m.getContext('2d'); mc.drawImage(b, 0, 0);
    const cx = W * (W < 760 ? 0.5 : 0.7), cy = H * (W < 760 ? 0.68 : 0.55), r = Math.min(W, H) * 0.34;
    const g = mc.createRadialGradient(cx, cy, r * 0.6, cx, cy, r);
    g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    mc.globalCompositeOperation = 'destination-in'; mc.fillStyle = g; mc.fillRect(0, 0, W, H);
    ctx.drawImage(m, 0, 0);
  };
  paint();
  new ResizeObserver(paint).observe(canvas);
  canvas.dataset.live = 'still';
}
