// The landing page. It measures its own reader with the same code real articles use, and keeps the result in this tab.
import { h, icon } from './dom.js';
import { ball, bounceAway, glub, hop, sound } from './ball.js';
import { court, swish } from './court.js';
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

document.fonts.ready.then(() => court({ hero: $('hero'), line: $('line'), root: $('arena') }));

/* ------------------------------------------------------------ reading this page */

const lines = $('lines');
const parts = [...lines.querySelectorAll('[data-id]')];
const blocks = parts.map((e) => ({ id: e.dataset.id, type: e.tagName === 'H2' ? 'h2' : 'p', runs: [{ t: e.textContent }] }));
const texts = blocks.filter((b) => b.type === 'p');
const words = (b) => b.runs[0].t.split(/\s+/).length;
// What to call a paragraph: its bold opening if it has one, or its first few words.
const nameOf = (b) => { const bold = lines.querySelector(`[data-id=${b.id}] b`); return bold ? bold.textContent.replace(/^\d\. |\.$/g, '') : b.runs[0].t.split(' ').slice(0, 4).join(' ').replace(/[.,]$/, '') + '…'; };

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

// A line down the side of the text that fills in as each paragraph gets read.
const mine = texts.map((b) => { const e = parts.find((p) => p.dataset.id === b.id), c = h('i.me.l0', { 'aria-hidden': 'true' }); e.append(c); return c; });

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
      f.replaceWith(h('div.done', {}, swish(), said, h('p.muted', {}, 'You’ll get an email when there’s room.')));
      return said.focus({ preventScroll: true });
    }
    err.textContent = r.error === 'email' ? 'That doesn’t look like an email address. Check it and try again.' : 'A lot of people are joining from your network. Try again in an hour.';
  } catch { err.textContent = 'That didn’t send. Check your connection and try again.'; }
  send.disabled = false;
};

// The page is taller now than when the browser first jumped here.
if (location.hash === '#waitlist') $('waitlist').scrollIntoView({ behavior: 'instant' });
