// Fluid reveal: a small stable-fluids solver (Stam 1999, in the shape of the well-known WebGL fluid demos)
// whose dye is used as a mask. The pointer stirs the fluid; where dye is, picture B shows through picture A.

const VS = `#version 300 es
in vec2 p; out vec2 uv; out vec2 L; out vec2 R; out vec2 T; out vec2 B; uniform vec2 tx;
void main(){ uv=p*.5+.5; L=uv-vec2(tx.x,0.); R=uv+vec2(tx.x,0.); T=uv+vec2(0.,tx.y); B=uv-vec2(0.,tx.y); gl_Position=vec4(p,0.,1.); }`;

const FS = {
  splat: `uniform sampler2D tgt; uniform float aspect; uniform vec3 color; uniform vec2 pt; uniform float r;
    void main(){ vec2 d=uv-pt; d.x*=aspect; vec3 s=exp(-dot(d,d)/r)*color; o=vec4(texture(tgt,uv).xyz+s,1.); }`,
  advect: `uniform sampler2D vel; uniform sampler2D src; uniform vec2 tx; uniform float dt; uniform float diss;
    void main(){ vec2 c=uv-dt*texture(vel,uv).xy*tx; o=texture(src,c)/(1.+diss*dt); o.a=1.; }`,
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
  show: `uniform sampler2D dye; uniform sampler2D A; uniform sampler2D Bt; uniform vec3 rim;
    void main(){ float m=clamp(texture(dye,uv).r,0.,1.5); vec2 q=vec2(uv.x,1.-uv.y);
      float rv=smoothstep(.06,.42,m); vec3 a=texture(A,q).rgb, b=texture(Bt,q).rgb;
      float edge=smoothstep(.02,.1,m)-smoothstep(.1,.3,m);
      o=vec4(mix(a,b,rv)+rim*edge*.55,1.); }`,
};

export function startFluid(canvas, picA, picB, { reduced }) {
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
    bind(P.u.vel, 0, vel.r.t); bind(P.u.src, 1, vel.r.t); gl.uniform1f(P.u.diss, 0.25); run(P, vel.w, vel.wd, vel.ht); vel.swap();
    gl.useProgram(P.p); gl.uniform2f(P.u.tx, 1 / vel.wd, 1 / vel.ht);
    bind(P.u.vel, 0, vel.r.t); bind(P.u.src, 1, dye.r.t); gl.uniform1f(P.u.diss, 0.55);
    gl.bindFramebuffer(gl.FRAMEBUFFER, dye.w.f); gl.viewport(0, 0, dye.wd, dye.ht); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); dye.swap();
  }

  function show() {
    const P = prog.show; gl.useProgram(P.p);
    bind(P.u.dye, 0, dye.r.t); bind(P.u.A, 1, texA); bind(P.u.Bt, 2, texB); gl.uniform3f(P.u.rim, 0.63, 1, 0.8);
    run(P, null, W, H);
  }

  // pointer: listen on the whole hero (the words lie over the canvas)
  const host = canvas.parentElement;
  let last = null, idle = 0;
  const move = e => {
    const r = canvas.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width, y = 1 - (e.clientY - r.top) / r.height;
    if (last) {
      const dx = x - last[0], dy = y - last[1];
      if (dx || dy) splat(x, y, dx * 5200, dy * 5200, 0.9);
    }
    last = [x, y]; idle = 0;
  };
  host.addEventListener('pointermove', e => { if (e.pointerType === 'mouse') move(e); }, { passive: true });
  host.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') last = null; });
  // a finger stirs the fluid while it scrolls the page too (pointer events stop once a scroll starts)
  host.addEventListener('touchstart', e => { last = null; move(e.touches[0]); }, { passive: true });
  host.addEventListener('touchmove', e => move(e.touches[0]), { passive: true });
  host.addEventListener('touchend', () => { last = null; }, { passive: true });

  // the intro: one stroke across the map so the first screen already shows both pictures
  let intro = 0;
  const introPath = t => [0.48 + 0.34 * t, 0.5 + 0.16 * Math.sin(t * Math.PI * 1.6)];

  let raf = 0, prev = performance.now(), visible = true;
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
      splat(x, y, -Math.sin(t * 0.37) * 4, Math.cos(t * 0.53) * 6, 0.35, 0.0014);
    }
    step(dt);
    show();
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
