// The cursor crew: inside a detail sheet the three authors build the text together as it scrolls into view.
//   André    structure: frames every block ahead of the others, types the headings, circles the winners
//   Giovani  prose: types the paragraphs line by line and writes the bullet lists
//   Matheus  numbers: fills tables row by row, numbers the steps, highlights key figures, greys out rejected rows
// A block can carry a script: data-say="André: …|Matheus: …" (lines said when its work starts),
// data-circle="<selector>" (André circles it), data-dim="<selector>" (Matheus greys it), [data-k] inside a
// paragraph (Matheus highlights it). Blocks scrolled past are finished at once. When everything is built the
// crew says goodbye and leaves the page, so the text can be read alone.

const CREW = {
  'André': { color: '#13a36b' },
  'Giovani': { color: '#2f6fdb' },
  'Matheus': { color: '#e5484d' },
};
const ARROW = c => `<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 2l13 7.2-5.8 1.4L7.6 16.6z" fill="${c}" stroke="#fff" stroke-width="1.4" stroke-linejoin="round"/></svg>`;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const K = 0.65; // pace: every move, typing and highlight takes K of its nominal time
const kindOf = b => b.matches('h2, h3') ? 'head' : b.matches('.table-wrap') ? 'table' : b.matches('ol') ? 'steps' : b.matches('ul') ? 'list' : 'prose';
const OWNER = { head: 'André', prose: 'Giovani', list: 'Giovani', table: 'Matheus', steps: 'Matheus' };
const HELP = { 'André': 'ajudo no texto', 'Giovani': 'pego o próximo', 'Matheus': 'reforço no texto' };
const TAG = { head: 'título', prose: 'parágrafo', list: 'lista', table: 'tabela', steps: 'passos' };

export function armSwarm(dialog, reduced, onDone) {
  const article = dialog.querySelector('.build');
  const scroller = dialog.querySelector('.sheet__scroll');
  if (!article || article.dataset.swarm) return null;
  article.dataset.swarm = '1';
  const blocks = [...article.children].filter(b => !b.matches('.swarm-layer'));
  blocks.forEach(b => { b.classList.add('bk'); b.dataset.kind = kindOf(b); });
  const finishMarks = b => {
    b.querySelectorAll('[data-k]').forEach(k => k.classList.add('k-on'));
    if (b.dataset.dim) b.querySelectorAll(b.dataset.dim).forEach(e => e.classList.add('is-dim'));
    if (b.dataset.circle) b.querySelectorAll(b.dataset.circle).forEach(e => e.classList.add('is-circled'));
  };
  if (reduced) { blocks.forEach(b => { b.classList.add('is-built'); finishMarks(b); }); onDone?.(); return { finishAll() {} }; }

  const layer = document.createElement('div');
  layer.className = 'swarm-layer';
  article.append(layer);
  article.classList.add('is-armed');

  // ---------------------------------------------------------------- the crew
  const crew = Object.entries(CREW).map(([name, c], i) => {
    const el = document.createElement('div');
    el.className = 'cur';
    el.innerHTML = `${ARROW(c.color)}<span class="cur__name" style="background:${c.color}">${name}</span><span class="cur__say" style="--c:${c.color}"></span>`;
    layer.append(el);
    const s = { name, ...c, el, say: el.querySelector('.cur__say'), x: article.clientWidth * (0.2 + i * 0.25), y: 4, busy: false, gone: false };
    el.style.transform = `translate(${s.x}px, ${s.y}px)`;
    return s;
  });
  const who = n => crew.find(c => c.name === n);
  const clampX = x => Math.max(-8, Math.min(x, article.clientWidth - 40));
  const fly = (c, x, y, ms = 380) => {
    x = clampX(x);
    const mx = (c.x + x) / 2 + (y - c.y) * 0.12, my = (c.y + y) / 2 - Math.min(60, Math.abs(x - c.x) * 0.15);
    const a = c.el.animate([{ transform: `translate(${c.x}px, ${c.y}px)` }, { transform: `translate(${mx}px, ${my}px)`, offset: 0.5 }, { transform: `translate(${x}px, ${y}px)` }],
      { duration: ms * K, easing: 'cubic-bezier(.45,0,.25,1)', fill: 'forwards' });
    c.x = x; c.y = y;
    return a.finished.catch(() => {});
  };
  const ride = (c, x, y) => { c.x = clampX(x); c.y = y; c.el.getAnimations().forEach(a => a.cancel()); c.el.style.transform = `translate(${c.x}px, ${y}px)`; };
  const timers = new Map();
  const say = (c, text, ms = 1900) => {
    if (!c || !text || c.gone) return;
    c.say.textContent = text; c.say.classList.add('on');
    clearTimeout(timers.get(c)); timers.set(c, setTimeout(() => c.say.classList.remove('on'), ms));
  };

  // ---------------------------------------------------------------- geometry
  const rel = el => { const a = article.getBoundingClientRect(), r = el.getBoundingClientRect(); return { x: r.left - a.left, y: r.top - a.top, w: r.width, h: r.height }; };
  const lines = el => {
    const r = document.createRange(); r.selectNodeContents(el);
    const box = el.getBoundingClientRect(), out = [];
    for (const q of r.getClientRects()) {
      if (q.width < 1) continue;
      const top = q.top - box.top, bot = q.bottom - box.top, last = out[out.length - 1];
      if (last && Math.abs(last.top - top) < 4) { last.r = Math.max(last.r, q.right - box.left); last.bot = Math.max(last.bot, bot); }
      else out.push({ top, bot, r: q.right - box.left });
    }
    return out;
  };

  // types an element line by line (its inline markup kept): a clip grows across each line with the cursor on its tip
  async function type(c, el, pxPerS) {
    const L = lines(el), base = rel(el), W = base.w + 40;
    if (!L.length) { el.style.clipPath = ''; return; }
    await fly(c, base.x, base.y + L[0].bot - 4, 240);
    for (const ln of L) {
      const dur = Math.max(40, ln.r / pxPerS * 1000 * K), t0 = performance.now();
      await new Promise(res => {
        const step = now => {
          if (el.closest('[data-done]')) return res();
          const f = Math.min(1, (now - t0) / dur), x = ln.r * f;
          el.style.clipPath = `polygon(-20px -20px, ${W}px -20px, ${W}px ${ln.top}px, ${x}px ${ln.top}px, ${x}px ${ln.bot + 4}px, -20px ${ln.bot + 4}px)`;
          ride(c, base.x + x, base.y + ln.bot - 6);
          f < 1 ? requestAnimationFrame(step) : res();
        };
        requestAnimationFrame(step);
      });
    }
    el.style.clipPath = '';
  }

  // ---------------------------------------------------------------- the work, by kind
  const done = new Set(), framed = new Set(), filling = new Set();
  // every trace of a half-written block goes: clips, hidden rows, the frame
  function reveal(b) {
    for (const e of [b, ...b.querySelectorAll('*')]) { if (e.style.clipPath) e.style.clipPath = ''; if (e.style.opacity) e.style.opacity = ''; }
  }
  const written = b => [b, ...b.querySelectorAll('*')].every(e => !e.style.clipPath && !e.style.opacity) && b.classList.contains('is-built');
  function finish(b) {
    if (done.has(b)) return;
    done.add(b); framed.add(b); filling.add(b);
    b.dataset.done = '1';
    b.getAnimations({ subtree: true }).forEach(a => a.finish());
    reveal(b);
    b._frame?.remove();
    finishMarks(b);
    b.classList.remove('is-framed', 'is-filling');
    b.classList.add('is-built');
  }

  async function frame(c, b) {
    const box = rel(b);
    await fly(c, box.x - 6, box.y - 6, 220);
    if (done.has(b)) return;
    const f = document.createElement('i');
    f.className = 'bk__frame';
    f.style.setProperty('--fc', CREW[OWNER[b.dataset.kind]].color);
    f.innerHTML = `<span class="bk__tag">${TAG[b.dataset.kind]} · ${OWNER[b.dataset.kind]}</span>`;
    Object.assign(f.style, { left: box.x - 12 + 'px', top: box.y - 10 + 'px', width: box.w + 24 + 'px', height: box.h + 20 + 'px' });
    layer.append(f); b._frame = f;
    b.classList.add('is-framed');
    f.animate([{ clipPath: 'inset(-20px 100% 100% -4px)' }, { clipPath: 'inset(-20px -4px -4px -4px)' }], { duration: 260 * K, easing: 'ease-out', fill: 'forwards' });
    await fly(c, box.x + box.w - 12, box.y + box.h, 200);
  }

  async function fill(c, b) {
    if (done.has(b)) return;
    b.classList.add('is-filling');
    const script = (b.dataset.say || '').split('|').map(s => s.split(':')).filter(p => p.length > 1);
    script.forEach(([n, ...t], i) => setTimeout(() => say(who(n.trim()), t.join(':').trim(), 2300), i * 1000));
    const k = b.dataset.kind;
    if (k === 'head') { b.style.clipPath = 'inset(0 100% 0 0)'; await type(c, b, 1000); }
    else if (k === 'prose') { b.style.clipPath = 'inset(0 0 100% 0)'; await type(c, b, 1500); }
    else if (k === 'list' || k === 'steps') {
      const items = [...b.children].filter(e => e.tagName === 'LI');
      items.forEach(li => { li.style.clipPath = 'inset(0 100% 100% 0)'; });
      for (const li of items) { if (done.has(b)) break; await type(c, li, 1600); }
    } else if (k === 'table') {
      const rows = [...b.querySelectorAll('tr')];
      rows.forEach(r => { r.style.opacity = '0'; });
      if (!script.length) say(c, 'conferindo os números', 1500);
      for (const r of rows) {
        if (done.has(b)) break;
        const box = rel(r);
        await fly(c, box.x + 8, box.y + box.h * 0.6, 110);
        r.style.opacity = '';
        r.animate([{ opacity: 0, transform: 'translateY(4px)' }, { opacity: 1, transform: 'none' }], { duration: 220, easing: 'ease-out' });
        await fly(c, box.x + Math.min(box.w - 40, 420), box.y + box.h * 0.6, 140);
      }
    }
    b._frame?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 220, fill: 'forwards' });
    if (done.has(b)) reveal(b);
  }

  const waitFree = async c => { while (c.busy && !c.gone) await sleep(60); };
  // Matheus highlights the key figures and greys the rejected rows; André circles a winner
  async function annotate(b) {
    const m = who('Matheus'), a = who('André'), jobs = [];
    const ks = [...b.querySelectorAll('[data-k]')];
    if (ks.length || b.dataset.dim) jobs.push((async () => {
      await waitFree(m); m.busy = true;
      for (const k of ks) { if (done.has(b)) break; const r = rel(k); await fly(m, r.x - 4, r.y + r.h - 4, 240); k.classList.add('k-on'); await fly(m, r.x + r.w, r.y + r.h - 4, 320); }
      if (b.dataset.dim) for (const e of b.querySelectorAll(b.dataset.dim)) { if (done.has(b)) break; const r = rel(e); await fly(m, r.x + Math.min(r.w - 60, 360), r.y + r.h / 2, 200); e.classList.add('is-dim'); await sleep(120 * K); }
      m.busy = false;
    })());
    if (b.dataset.circle) jobs.push((async () => {
      await waitFree(a); a.busy = true;
      for (const e of b.querySelectorAll(b.dataset.circle)) {
        if (done.has(b)) break;
        const r = rel(e);
        await fly(a, r.x - 10, r.y + r.h / 2, 260);
        e.classList.add('is-circled');
        await fly(a, r.x + r.w * 0.5, r.y - 8, 220); await fly(a, r.x + r.w - 30, r.y + r.h / 2, 220); await fly(a, r.x + r.w * 0.5, r.y + r.h + 6, 220);
      }
      a.busy = false;
    })());
    await Promise.all(jobs);
  }

  // ---------------------------------------------------------------- the scheduler
  const visible = new Set();
  let alive = true;
  async function loop() {
    while (alive) {
      const top = scroller.getBoundingClientRect().top;
      for (const b of blocks) if (!done.has(b) && b.getBoundingClientRect().bottom < top + 24) finish(b);
      if (blocks.every(b => done.has(b))) return goodbye();
      const order = blocks.filter(b => visible.has(b) && !done.has(b));
      // each one takes the first free block of its own kind; whoever is idle takes the next text block
      // (a heading, a paragraph or a list) as a reinforcement. A taken block is locked to whoever took it;
      // a block nobody framed yet is framed by whoever takes it.
      const first = order.find(x => !filling.has(x));
      const free = x => !filling.has(x) && !(framed.has(x) && !x.classList.contains('is-framed'));
      const TEXT = ['prose', 'list', 'head'];
      for (const c of crew) {
        if (c.busy) continue;
        let b = order.find(x => free(x) && OWNER[x.dataset.kind] === c.name);
        let help = false;
        if (!b) { b = order.find(x => free(x) && TEXT.includes(x.dataset.kind)); help = !!b; }
        if (!b || (first && blocks.indexOf(b) > blocks.indexOf(first) + 3)) continue;
        c.busy = true; filling.add(b);
        if (help && !c.helped) { c.helped = true; say(c, HELP[c.name], 1700); }
        const go = framed.has(b) ? Promise.resolve() : (framed.add(b), frame(c, b));
        go.then(() => {
          if (help && b._frame) { b._frame.style.setProperty('--fc', c.color); b._frame.querySelector('.bk__tag').textContent = `${TAG[b.dataset.kind]} · ${c.name}`; }
          return fill(c, b);
        }).then(() => { c.busy = false; return annotate(b); }).then(() => finish(b)).catch(() => { c.busy = false; finish(b); });
      }
      // André frames up to three blocks ahead of the writing (he also writes the headings)
      const andre = who('André');
      const ahead = blocks.filter(b => framed.has(b) && !filling.has(b)).length;
      if (!andre.busy && ahead < 3) {
        const b = order.find(x => !framed.has(x));
        if (b) { andre.busy = true; framed.add(b); frame(andre, b).finally(() => { andre.busy = false; }); }
      }
      await sleep(70);
    }
  }

  async function goodbye() {
    alive = false;
    if (crew.some(c => c.gone)) return;
    // nobody leaves before the whole text is on the page
    for (let tries = 0; tries < 40 && crew.some(c => c.busy); tries++) await sleep(100);
    blocks.forEach(b => { if (!written(b)) { done.delete(b); finish(b); } });
    crew.forEach(c => { c.busy = true; });
    const a = article.getBoundingClientRect(), s = scroller.getBoundingClientRect();
    const y = s.top - a.top + s.height * 0.62, x0 = article.clientWidth * 0.5;
    await Promise.all(crew.map((c, i) => fly(c, x0 + i * 52, y + (i % 2) * 24, 520)));
    say(who('André'), 'pronto, boa leitura', 1700);
    await sleep(350); say(who('Giovani'), 'texto revisado', 1400);
    await sleep(350); say(who('Matheus'), 'números conferidos', 1300);
    await sleep(1200);
    await Promise.all(crew.map((c, i) => c.el.animate([{ transform: `translate(${c.x}px, ${c.y}px) rotate(0)` }, { transform: `translate(${c.x}px, ${c.y - 12}px) rotate(-16deg)` }, { transform: `translate(${c.x}px, ${c.y}px) rotate(0)` }], { duration: 420, delay: i * 80, easing: 'ease-in-out' }).finished));
    await Promise.all(crew.map((c, i) => {
      c.gone = true;
      c.say.classList.remove('on');
      return c.el.animate([{ transform: `translate(${c.x}px, ${c.y}px)`, opacity: 1 }, { transform: `translate(${article.clientWidth + 300 + i * 40}px, ${c.y - 90 - i * 30}px)`, opacity: 0 }],
        { duration: 720 + i * 120, delay: i * 90, easing: 'cubic-bezier(.55,0,.8,.3)', fill: 'forwards' }).finished;
    }));
    layer.remove();
    article.classList.remove('is-armed');
    onDone?.();
  }

  const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) visible.add(e.target); }), { root: scroller, rootMargin: '0px 0px -8% 0px' });
  blocks.forEach(b => io.observe(b));
  say(who('André'), 'eu monto a estrutura', 1700);
  setTimeout(() => say(who('Giovani'), 'eu escrevo o texto', 1700), 450);
  setTimeout(() => say(who('Matheus'), 'e eu cuido dos números', 1700), 900);
  setTimeout(loop, 600);

  return { finishAll() { blocks.forEach(finish); } };
}
