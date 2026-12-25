// The landing page. It measures its own reader with the same code real articles use, and keeps the result in this tab.
import { h, icon } from './dom.js';
import { ball, bounceAway, glub, hop, sound } from './ball.js';
import { Tracker } from './reader.js';
import { analyse, resultsView } from './results.js';
import { live } from './api.js';

const $ = (id) => document.getElementById(id);
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

// A writer who is signed in here goes to their articles. The server normally sorts this out first.
if (location.pathname !== '/home') live.whoami().then((me) => me && location.replace('/login')).catch(() => {});

/* ------------------------------------------------------------ sound */

const saved = (v) => { try { return v === undefined ? localStorage.getItem('bounce-sound') : localStorage.setItem('bounce-sound', v); } catch { return null; } };
sound.on = saved() !== 'off';
const SPEAKER = 'M2 6v4h2.5L8 13V3L4.500 6z';
const label = () => {
  const b = $('sound'), said = sound.on ? 'Turn sound off' : 'Turn sound on';
  b.replaceChildren(icon(SPEAKER + (sound.on ? 'M10.500 6a3 3 0 0 1 0 4M12.500 4a6 6 0 0 1 0 8' : 'M11 6.500l3 3M14 6.500l-3 3'), 18));
  b.setAttribute('aria-label', said);
  b.title = said;
};
$('sound').hidden = false;
$('sound').onclick = () => { sound.on = !sound.on; saved(sound.on ? 'on' : 'off'); label(); glub(1.3); };
label();
const small = ball(20);
$('brand').prepend(small);
$('brand').onclick = () => { glub(1.2, 0.6); hop(small, 10); };

/* ------------------------------------------------------------ follow the bouncing ball */

const line = $('line');
const size = () => (innerWidth < 700 ? 26 : 38);
const up = h('span'), hopper = h('button.hopper', { type: 'button', 'aria-label': 'Bounce the ball along the headline' }, up);
let moves = [];

// The top middle of every word, so the ball can land on it.
function landings() {
  const text = line.firstChild, box = line.getBoundingClientRect(), s = size(), px = parseFloat(getComputedStyle(line).fontSize);
  return [...text.data.matchAll(/\S+/g)].map((m) => {
    const r = document.createRange();
    r.setStart(text, m.index);
    r.setEnd(text, m.index + m[0].length);
    const b = r.getBoundingClientRect();
    return { x: b.left - box.left + Math.min(b.width / 2, px * 1.6) - s / 2, y: b.top - box.top + px * 0.27 - s };
  });
}
function rest() {
  moves.forEach((a) => a.cancel());
  moves = [];
  const [p] = landings();
  up.replaceChildren(ball(size()));
  hopper.style.setProperty('transform', `translate(${p.x}px, ${p.y}px)`);
}
// Hops from word to word, falls off the end, then drops back in at the start.
async function sing(loud) {
  rest();
  if (calm || !hopper.animate) return loud && glub();
  const at = landings(), s = size(), step = 330, width = document.documentElement.clientWidth - line.getBoundingClientRect().left;
  const stops = [...at, { x: Math.max(width + s, at.at(-1).x + 200), y: at.at(-1).y + 90 }];
  const time = step * (stops.length - 1), across = [], hops = [];
  stops.forEach((p, i) => {
    const t = i / (stops.length - 1), next = stops[i + 1];
    across.push({ offset: t, transform: `translateX(${p.x}px)` });
    hops.push({ offset: t, transform: `translateY(${p.y}px) scale(1.16, .82) rotate(${i * 110}deg)`, easing: 'cubic-bezier(.2, .7, .4, 1)' });
    if (next) hops.push({ offset: t + 0.46 / (stops.length - 1), transform: `translateY(${Math.min(p.y, next.y) - s * 0.95}px) scale(.97, 1.04) rotate(${i * 110 + 55}deg)`, easing: 'cubic-bezier(.6, 0, .8, .4)' });
    if (loud && next) glub(0.9 + i * 0.09, 0.8, (i * step) / 1000);
  });
  hopper.style.setProperty('transform', 'none');
  const run = [hopper.animate(across, { duration: time, fill: 'forwards' }), up.animate(hops, { duration: time, fill: 'forwards' })];
  moves = run;
  try { await run[0].finished; } catch { return; }
  await new Promise((ok) => setTimeout(ok, 500));
  if (moves !== run) return;
  rest();
  if (loud) glub(1, 0.6, 0.3);
  const fall = -(line.getBoundingClientRect().top + at[0].y + s + 20);
  moves = [up.animate([
    { transform: `translateY(${fall}px)`, easing: 'cubic-bezier(.5, 0, .9, .5)' },
    { offset: 0.5, transform: 'translateY(0) scale(1.18, .8)', easing: 'cubic-bezier(.2, .7, .4, 1)' },
    { offset: 0.68, transform: `translateY(${-s * 0.6}px)`, easing: 'cubic-bezier(.6, 0, .8, .4)' },
    { offset: 0.86, transform: 'translateY(0) scale(1.08, .92)' },
    { transform: 'translateY(0)' },
  ], { duration: 640 })];
}
document.fonts.ready.then(() => {
  line.append(hopper);
  rest();
  hopper.onclick = () => sing(true);
  if (!calm && scrollY < 80) setTimeout(() => sing(false), 500);
  let wide = innerWidth;
  addEventListener('resize', () => { if (innerWidth !== wide) { wide = innerWidth; rest(); } });
});

/* ------------------------------------------------------------ reading this page */

const lines = $('lines');
const parts = [...lines.querySelectorAll('[data-id]')];
const blocks = parts.map((e) => ({ id: e.dataset.id, type: e.tagName === 'H2' ? 'h2' : 'p', runs: [{ t: e.textContent }] }));
const texts = blocks.filter((b) => b.type === 'p');
const words = (b) => b.runs[0].t.split(/\s+/).length;
// What to call a paragraph: its bold opening if it has one, or its first few words.
const nameOf = (b) => { const bold = lines.querySelector(`[data-id=${b.id}] b`); return bold ? bold.textContent.replace(/^\d\. |\.$/g, '') : b.runs[0].t.split(' ').slice(0, 4).join(' ') + '…'; };

// [name, last paragraph, first one they skim, how it ended, what they said]
const made = [
  ['Asha', 8, 99, 'finished', ''],
  ['Ben', 1, 99, 'stopped', 'Fine, I believe you. How does it work?'],
  ['Chitra', 8, 6, 'finished', ''],
  ['Dmitri', 6, 99, 'stopped', ''],
  ['Esi', 7, 4, 'stopped', 'Nobody asked for the disclaimers.'],
  ['Farid', 7, 99, 'quiet', ''],
  ['Grace', 8, 99, 'finished', 'The disclaimers are the best bit.'],
].map(([name, end, skim, how, comment]) => ({
  id: name, name, visits: 1, last_seen_at: 0,
  times: Object.fromEntries(texts.map((b, i) => [b.id, i > end ? 0 : (words(b) / 240) * 60000 * (i >= skim ? 0.25 : 0.9)])),
  stops: how === 'quiet' ? [] : [{ kind: how, block: texts[end].id, comment, resumed: false }],
}));
const you = { id: 'you', name: 'You', visits: 1, last_seen_at: 0, times: {}, stops: [] };
const people = analyse({ blocks }, made).people;

// One cell per reader beside every paragraph.
const mine = [];
lines.querySelector('.first').append(h('div.cols.names', { 'aria-hidden': 'true' }, made.map((p) => h('span', {}, p.name)), h('span.me', {}, 'You')));
for (const e of parts) {
  const i = texts.findIndex((t) => t.id === e.dataset.id);
  const cells = i < 0 ? h('div') : h('div.cols', { 'aria-hidden': 'true' }, people.map((p) => h(`i.l${p.levels[i]}${p.end !== i || p.state === 'finished' ? '' : p.state === 'stopped' ? '.stop' : '.quiet'}`)), (mine[i] = h('i.me.l0')));
  e.parentElement.append(cells);
}

const tracker = new Tracker({
  blocks, els: new Map(parts.map((e) => [e.dataset.id, e])), box: () => ({ top: 0, bottom: innerHeight }), totals: {}, send: async () => {},
});
const me = () => { you.times = tracker.totals; return analyse({ blocks }, [you]).people[0]; };
let bouncedAt = null;
const paint = () => {
  const shares = texts.map((b) => (tracker.totals[b.id] || 0) / ((words(b) / 240) * 60000));
  mine.forEach((c, i) => {
    const level = bouncedAt !== null && i > bouncedAt ? 0 : shares[i] >= 0.4 ? 2 : shares[i] >= 0.06 ? 1 : 0;
    c.className = `me l${level}${bouncedAt === i ? ' stop' : ''}`;
  });
};
const painting = setInterval(paint, 500);

/* ------------------------------------------------------------ your report */

const report = $('report');
function verdict() {
  const m = me(), read = m.levels.filter((l) => l === 2).length;
  if (m.state === 'stopped') return `You bounced at “${nameOf(texts[m.end])}”. No hard feelings.`;
  if (!m.levels.some(Boolean)) return 'You skipped the whole thing. That counts as a bounce too.';
  if (m.state === 'finished') return read === texts.length ? 'You read every word. Nothing but net.' : 'You made it to the end, with a bit of skimming.';
  return `You got as far as paragraph ${m.end + 1} of ${texts.length}, then skipped ahead. Bounce noticed.`;
}
// Drawn once at the start, so the page keeps its height, and again with the visitor's own reading in it.
function drawReport() {
  const view = resultsView({ blocks }, [...made, you]);
  view.querySelector('h1').setAttribute('aria-level', '3');
  $('results').replaceChildren(view);
}
function finish() {
  clearInterval(painting);
  tracker.tick();
  tracker.stop();
  paint();
  $('verdict').textContent = verdict();
  drawReport();
  bar.hidden = true;
}
report.hidden = false;
$('verdict').textContent = 'Your report on this page';
drawReport();

const btnBall = ball(20);
const btn = h('button.btn.raised', { type: 'button', async onclick() {
  if (bouncedAt !== null) return;
  const mid = innerHeight * 0.4;
  const gap = (e) => { const r = e.getBoundingClientRect(); return r.top > mid ? r.top - mid : r.bottom < mid ? mid - r.bottom : 0; };
  const els = parts.filter((e) => e.tagName === 'P');
  bouncedAt = els.reduce((best, e, i) => (gap(e) < gap(els[best]) ? i : best), 0);
  you.stops = [{ kind: 'stopped', block: texts[bouncedAt].id, comment: '', resumed: false }];
  watch.disconnect();
  clearTimeout(looking);
  finish();
  bar.hidden = false;
  btn.style.setProperty('visibility', 'hidden');
  await bounceAway(document.body, btn);
  bar.hidden = true;
  report.scrollIntoView({ behavior: calm ? 'instant' : 'smooth' });
  $('verdict').focus({ preventScroll: true });
} }, btnBall, 'I’mma bounce');
const bar = h('div.stopbar.away', {}, btn);
document.body.append(bar);

// The button is there while there's something to bounce from. Stopping at the report ends the reading; scrolling past it doesn't.
new IntersectionObserver(([e]) => bar.classList.toggle('away', !e.isIntersecting), { rootMargin: '-35% 0px -50% 0px' }).observe(lines);
let looking;
const watch = new IntersectionObserver(([e]) => {
  clearTimeout(looking);
  if (e.isIntersecting) looking = setTimeout(() => { watch.disconnect(); finish(); }, 500);
}, { rootMargin: '0px 0px -20% 0px' });
watch.observe($('verdict'));

/* ------------------------------------------------------------ the waitlist */

function hoop() {
  const svg = (body) => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('width', 120); s.setAttribute('height', 150); s.setAttribute('aria-hidden', 'true');
    for (const [cls, d] of body) { const p = document.createElementNS(s.namespaceURI, 'path'); p.setAttribute('class', cls); p.setAttribute('d', d); s.append(p); } return s; };
  const b = h('span.drop', {}, ball(52)), box = h('div.hoop', {}, svg([['rim', 'M12 62a48 13 0 0 1 96 0']]), b,
    svg([['net', 'M14 66 34 118 M34 72 46 124 M60 75v50 M86 72 74 124 M106 66 86 118 M34 72 28 100 M34 72 60 104 M60 75 40 108 M60 75 80 108 M86 72 60 104 M86 72 92 100'], ['rim', 'M12 62a48 13 0 0 0 96 0']]));
  const end = 'translate(34px, 98px)';
  b.style.setProperty('transform', end);
  if (!calm && b.animate) {
    b.animate([
      { transform: 'translate(150px, 40px)', easing: 'cubic-bezier(.2, .6, .5, 1)' },
      { offset: 0.42, transform: 'translate(80px, -76px) rotate(-120deg)', easing: 'cubic-bezier(.5, 0, .9, .5)' },
      { offset: 0.66, transform: 'translate(34px, 30px) rotate(-200deg)' },
      { offset: 0.86, transform: 'translate(34px, 98px) scale(1.12, .86) rotate(-240deg)', easing: 'ease-out' },
      { transform: end + ' rotate(-240deg)' },
    ], { duration: 1050, fill: 'forwards' });
  }
  glub(1.4, 0.8, calm ? 0 : 0.68);
  glub(1, 0.5, calm ? 0.2 : 0.9);
  return box;
}

$('join').onsubmit = async (e) => {
  e.preventDefault();
  const f = e.target, err = $('join-error'), send = f.querySelector('[type=submit]');
  err.textContent = '';
  if (!f.email.value.trim() || !f.email.checkValidity()) { err.textContent = 'That doesn’t look like an email address. Check it and try again.'; return f.email.focus(); }
  send.disabled = true;
  try {
    const r = await live.joinWaitlist(f.email.value, f.writes.value, f.website.value);
    if (r.joined) {
      const said = h('h2', { tabindex: -1 }, 'You’re on the list');
      f.replaceWith(h('div.done', {}, hoop(), said, h('p.muted', {}, 'You’ll get an email when there’s room.')));
      return said.focus({ preventScroll: true });
    }
    err.textContent = r.error === 'email' ? 'That doesn’t look like an email address. Check it and try again.' : 'A lot of people are joining from your network. Try again in an hour.';
  } catch { err.textContent = 'That didn’t send. Check your connection and try again.'; }
  send.disabled = false;
};

// The page is taller now than when the browser first jumped here.
if (location.hash === '#waitlist') $('waitlist').scrollIntoView({ behavior: 'instant' });
