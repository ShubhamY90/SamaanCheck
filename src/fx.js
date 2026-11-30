// Visual effects only. The app works the same if this file fails to load.
import { SAMPLE_COMMAND } from './data.js';

const $ = (id) => document.getElementById(id);
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

// Reveal cards as they scroll into view.
const reveal = new IntersectionObserver((entries) => {
  for (const entry of entries) {
    if (!entry.isIntersecting) continue;
    entry.target.classList.add('in');
    reveal.unobserve(entry.target);
  }
}, { rootMargin: '0px 0px -40px' });
document.querySelectorAll('.card').forEach((card) => reveal.observe(card));
document.documentElement.classList.add('js');

addEventListener('scroll', () => {
  const max = document.documentElement.scrollHeight - innerHeight;
  document.documentElement.style.setProperty('--scroll', max > 0 ? scrollY / max : 0);
}, { passive: true });

// Pointer effects: card spotlight, hero tilt, magnetic buttons.
if (!calm && matchMedia('(pointer: fine)').matches) {
  const offset = (node, event) => {
    const box = node.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top, w: box.width, h: box.height };
  };
  document.querySelectorAll('.card, .preview').forEach((node) => node.addEventListener('pointermove', (e) => {
    const { x, y } = offset(node, e);
    node.style.setProperty('--mx', `${x}px`);
    node.style.setProperty('--my', `${y}px`);
  }));
  const follow = (node, move, rest) => {
    node.addEventListener('pointermove', (e) => move(offset(node, e)));
    node.addEventListener('pointerleave', rest);
  };
  const set = (node, values) => Object.entries(values).forEach(([k, v]) => node.style.setProperty(k, v));
  document.querySelectorAll('[data-tilt]').forEach((node) => follow(node,
    ({ x, y, w, h }) => set(node, { '--ry': `${(x / w - 0.5) * 12}deg`, '--rx': `${(0.5 - y / h) * 12}deg` }),
    () => set(node, { '--rx': '0deg', '--ry': '0deg' })));
  document.querySelectorAll('[data-magnetic]').forEach((node) => follow(node,
    ({ x, y, w, h }) => set(node, { '--tx': `${(x - w / 2) * 0.12}px`, '--ty': `${(y - h / 2) * 0.18}px` }),
    () => set(node, { '--tx': '0px', '--ty': '0px' })));
}

// Typewriter in the hero.
const typed = $('typed');
if (calm) typed.textContent = SAMPLE_COMMAND;
else {
  let i = 0;
  const type = () => {
    typed.textContent = SAMPLE_COMMAND.slice(0, ++i);
    if (i < SAMPLE_COMMAND.length) return setTimeout(type, 34);
    setTimeout(() => { i = 0; type(); }, 4000);
  };
  type();
}

// Reflect app state: listening and thinking.
const mic = $('mic');
new MutationObserver(() => $('speak').classList.toggle('listening', mic.textContent.includes('Stop')))
  .observe(mic, { childList: true });
const run = $('process');
new MutationObserver(() => $('speak').classList.toggle('busy', run.disabled))
  .observe(run, { attributeFilter: ['disabled'] });

// Count numbers up or down when the app changes a total.
function countTo(node, target) {
  const from = Number(node.textContent) || 0;
  cancelAnimationFrame(node.frame);
  if (calm || from === target) { node.textContent = target; return; }
  const start = performance.now();
  const tick = (now) => {
    const t = Math.min(1, (now - start) / 700);
    node.textContent = Math.round(from + (target - from) * (1 - (1 - t) ** 3));
    if (t < 1) node.frame = requestAnimationFrame(tick);
  };
  node.frame = requestAnimationFrame(tick);
}
document.addEventListener('totals', (e) => {
  for (const [key, value] of Object.entries(e.detail)) countTo($(`stat-${key}`), value);
});

// Bring results into view after a check.
new MutationObserver(() => {
  if (!$('review').hidden) $('review').scrollIntoView({ block: 'start' });
}).observe($('rows'), { childList: true });

// Dropping a file onto the invoice zone behaves like choosing it.
const zone = document.querySelector('.drop');
for (const type of ['dragenter', 'dragover']) {
  zone.addEventListener(type, (e) => { e.preventDefault(); zone.classList.add('over'); });
}
zone.addEventListener('dragleave', () => zone.classList.remove('over'));
zone.addEventListener('drop', (e) => {
  e.preventDefault();
  zone.classList.remove('over');
  if (!e.dataTransfer.files.length) return;
  $('invoice-file').files = e.dataTransfer.files;
  $('invoice-file').dispatchEvent(new Event('change'));
});

// Confetti on approval.
document.addEventListener('approved', () => {
  if (calm) return;
  const canvas = $('confetti');
  const ctx = canvas.getContext('2d');
  canvas.width = innerWidth;
  canvas.height = innerHeight;
  const colors = ['#ffffff', '#d4d4d4', '#a3a3a3', '#737373'];
  const bits = Array.from({ length: 160 }, (_, i) => ({
    x: innerWidth / 2, y: innerHeight * 0.65,
    vx: (Math.random() - 0.5) * 17, vy: -Math.random() * 18 - 4,
    size: Math.random() * 7 + 4, color: colors[i % colors.length], spin: Math.random() * 6,
  }));
  let frames = 0;
  const draw = () => {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (++frames > 150) return;
    for (const b of bits) {
      b.x += b.vx; b.y += b.vy; b.vy += 0.45; b.vx *= 0.98; b.spin += 0.2;
      ctx.fillStyle = b.color;
      ctx.globalAlpha = Math.min(1, (150 - frames) / 40);
      ctx.fillRect(b.x, b.y, b.size, b.size * Math.abs(Math.cos(b.spin)));
    }
    requestAnimationFrame(draw);
  };
  draw();
});
