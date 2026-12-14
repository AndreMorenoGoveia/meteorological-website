import { drawGrid, drawGraph, layout } from './field.js';
import { startFluid } from './fluid.js';
import { startParticles } from './particles.js';
import { armSwarm } from './swarm.js';
import { costRace, mapAndWindow, modelChoice, pareto, strategies } from './charts.js';

const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const safe = (name, fn) => { try { fn(); } catch (e) { console.warn(name, e); } };

// in-page links glide instead of jumping: an eased scroll whose length follows the distance, stopped as soon as
// the reader scrolls by hand. The address keeps no #hash.
let glide = 0;
function scrollToY(y) {
  cancelAnimationFrame(glide);
  const from = scrollY, d = y - from;
  if (reduced || Math.abs(d) < 2) return scrollTo(0, y);
  const ms = Math.min(1600, 500 + Math.sqrt(Math.abs(d)) * 14), t0 = performance.now();
  const ease = t => t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
  const stop = () => { cancelAnimationFrame(glide); off(); };
  const off = () => ['wheel', 'touchstart', 'keydown'].forEach(e => removeEventListener(e, stop));
  ['wheel', 'touchstart', 'keydown'].forEach(e => addEventListener(e, stop, { passive: true, once: true }));
  const step = now => { const t = Math.min(1, (now - t0) / ms); scrollTo(0, from + d * ease(t)); if (t < 1) glide = requestAnimationFrame(step); else off(); };
  glide = requestAnimationFrame(step);
}
document.addEventListener('click', e => {
  const a = e.target.closest('a[href^="#"]');
  if (!a || a.closest('dialog') || e.defaultPrevented || e.metaKey || e.ctrlKey) return;
  const id = a.getAttribute('href').slice(1), target = id === 'top' || !id ? null : document.getElementById(id);
  if (id && id !== 'top' && !target) return;
  e.preventDefault();
  scrollToY(target ? target.getBoundingClientRect().top + scrollY : 0);
  // the skip link still moves the keyboard: focus lands on the section, without a second jump
  if (a.classList.contains('skip-link') && target) { target.setAttribute('tabindex', '-1'); target.focus({ preventScroll: true }); }
});

// detail sheets: a large modal. The side arrows open it; Esc, the close button or a click on the shade closes it.
function prepare(d) {
  if (d.dataset.ready) return;
  d.dataset.ready = '1';
  const scroll = d.querySelector('.sheet__scroll'), article = d.querySelector('.build'), bar = d.querySelector('.sheet__bar');
  // contents rail from the h3s
  const toc = document.createElement('nav');
  toc.className = 'sheet__toc'; toc.setAttribute('aria-label', 'Nesta seção');
  toc.innerHTML = '<p>Nesta seção</p>';
  const heads = [...article.querySelectorAll('h3')];
  heads.forEach((h, i) => { h.id ||= `${d.id}-${i}`; const a = document.createElement('a'); a.href = `#${h.id}`; a.textContent = h.textContent; a.addEventListener('click', e => { e.preventDefault(); h.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth' }); }); toc.append(a); });
  scroll.prepend(toc);
  // reading progress and the current part
  const prog = document.createElement('i'); prog.className = 'sheet__progress'; bar.append(prog);
  const links = [...toc.querySelectorAll('a')];
  scroll.addEventListener('scroll', () => {
    const max = scroll.scrollHeight - scroll.clientHeight;
    prog.style.transform = `scaleX(${max > 0 ? scroll.scrollTop / max : 1})`;
    const top = scroll.getBoundingClientRect().top + 120;
    let on = 0; heads.forEach((h, i) => { if (h.getBoundingClientRect().top < top) on = i; });
    if (scroll.scrollTop >= max - 4) on = heads.length - 1;
    links.forEach((l, i) => l.classList.toggle('is-on', i === on));
  }, { passive: true });
  links[0]?.classList.add('is-on');
  // skip the crew
  const skip = document.createElement('button');
  skip.type = 'button'; skip.className = 'sheet__skip'; skip.textContent = 'Mostrar o texto todo';
  bar.querySelector('.sheet__close').before(skip);
  d._skip = skip;
}
for (const btn of $$('[data-sheet]')) {
  const d = document.getElementById(btn.dataset.sheet);
  btn.addEventListener('click', () => {
    prepare(d);
    d.showModal();
    d.querySelector('.sheet__scroll').scrollTop = 0;
    const crew = armSwarm(d, reduced, () => { d._skip.hidden = true; });
    if (crew) d._skip.onclick = () => crew.finishAll();
  });
}
for (const d of $$('dialog.sheet')) {
  d.querySelector('[data-close]').addEventListener('click', () => d.close());
  d.addEventListener('click', e => { if (e.target === d) d.close(); });
}
// the close button keeps the focus ring off the first click
document.addEventListener('keydown', e => { if (e.key === 'ArrowRight' && !document.querySelector('dialog[open]')) {
  const sec = $$('main > section.chapter, footer.closing').find(s => { const r = s.getBoundingClientRect(); return r.top < innerHeight / 2 && r.bottom > innerHeight / 2; });
  sec?.querySelector('[data-sheet]')?.click();
} });

safe('race', () => costRace($('#viz-custo'), $('[data-race]'), reduced));
safe('choice', () => modelChoice($('#viz-escolha'), $$('[data-drop]')));
safe('pareto', () => pareto($('#viz-fisicos'), $$('[data-var]')));
safe('arms', () => strategies($('#viz-continuo'), $$('[data-metric]')));

const data = await fetch('data/snapshot.json').then(r => r.json());
safe('map', () => mapAndWindow($('#viz-map'), $('#viz-series'), data));
safe('fluid', () => startFluid($('#fluid'), (W, H, dpr) => drawGrid(data, W, H, dpr), (W, H, dpr) => drawGraph(data, W, H, dpr), {
  reduced,
  // the city of São Paulo (Praça da Sé) in canvas uv, v from the bottom: the lightning favours it
  focus: (W, H) => { const [x, y] = layout(data, W, H).px(-46.634, -23.551); return [x / W, 1 - y / H]; },
}));
safe('particles', () => {
  const sec = $('#arquitetura'), copy = sec.querySelector('.chapter__copy'), arrow = sec.querySelector('.side-arrow');
  // the free rectangle: right of the words and left of the arrow on a desktop, under the words on a phone
  const area = () => {
    const s = sec.getBoundingClientRect(), c = copy.getBoundingClientRect(), a = arrow.getBoundingClientRect();
    return innerWidth >= 1024
      ? { left: c.right + 16, right: a.left - 36, top: s.top + s.height * 0.16, bottom: s.bottom - s.height * 0.1 }
      : { left: s.left + 16, right: s.right - 16, top: c.bottom + 48, bottom: a.top - 40 };
  };
  const p = startParticles($('#particles'), data, { reduced, labels: $('#flow-labels'), area });
  const tabs = $$('[data-shape]'), note = $('[data-shape-note]');
  const NOTES = ['Sem o grafo, cada estação usa apenas o próprio histórico, e o ERA5 não chega à previsão.', 'Com o HGT, a previsão de cada estação combina as cores das fontes que a alcançaram.'];
  tabs.forEach(t => t.addEventListener('click', () => { tabs.forEach(x => x.setAttribute('aria-selected', x === t)); p.setShape(+t.dataset.shape); note.textContent = NOTES[+t.dataset.shape]; }));
});
