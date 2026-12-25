// The reading experience: password, article, stop, thank you. Preview uses the same code with recording off.
import { h, icon, icons } from './dom.js';
import { ball, bigBall, bounceAway, glub, hop } from './ball.js';
import { renderBlocks, wordsIn, textOf, isText } from './blocks.js';

const TICK = 500, FLUSH = 8000;

// Shares reading time between the paragraphs on screen, by how many of their words are visible.
// Pauses when the tab is hidden, or when nobody has scrolled or touched for longer than the visible text could take.
export class Tracker {
  constructor({ blocks, els, box, totals, send }) {
    Object.assign(this, { els, box, send, totals: { ...totals } });
    this.items = blocks.filter(isText).map((b) => ({ id: b.id, words: Math.max(1, wordsIn(b)) }));
    this.active = performance.now();
    this.last = this.active;
    this.sent = this.active;
    this.dirty = false;
    this.paused = false;
    this.off = new AbortController();
    const poke = () => { this.active = performance.now(); };
    for (const e of ['scroll', 'pointerdown', 'pointermove', 'touchmove', 'wheel', 'keydown'])
      window.addEventListener(e, poke, { passive: true, capture: true, signal: this.off.signal });
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.flush(true); else poke(); }, { signal: this.off.signal });
    window.addEventListener('pagehide', () => this.flush(true), { signal: this.off.signal });
    this.timer = setInterval(() => this.tick(), TICK);
  }
  tick() {
    const now = performance.now(), dt = Math.min(now - this.last, TICK * 2);
    this.last = now;
    if (!document.hidden && !this.paused) {
      const { top, bottom } = this.box();
      let sum = 0;
      const seen = [];
      for (const it of this.items) {
        const r = this.els.get(it.id).getBoundingClientRect();
        const part = Math.min(r.bottom, bottom) - Math.max(r.top, top);
        if (part <= 0) continue;
        const w = (it.words * part) / r.height;
        seen.push([it.id, w]);
        sum += w;
      }
      if (sum && now - this.active < (sum / 120) * 60000 + 8000) {
        for (const [id, w] of seen) this.totals[id] = (this.totals[id] || 0) + (dt * w) / sum;
        this.dirty = true;
      }
    }
    if (now - this.sent > FLUSH) this.flush();
  }
  async flush(leaving) {
    this.sent = performance.now();
    if (!this.dirty) return;
    this.dirty = false;
    const totals = Object.fromEntries(Object.entries(this.totals).map(([k, v]) => [k, Math.round(v)]));
    try { await this.send(totals, leaving); } catch { this.dirty = true; }
  }
  stop() { clearInterval(this.timer); this.off.abort(); }
}

const READER_WORDS = {
  title: 'Read this article and tell us where you bounced from',
  lead: 'Read it like you would any other. The second you’d wander off, wander off.',
  action: 'Start reading',
  note: 'The writer, and anyone they share the results with, sees how long you spend on each paragraph, where you bounce and any comment you leave. It’s a private draft, so please don’t share or copy it.',
};

export function passwordScreen({ onOpen, words = READER_WORDS }) {
  const err = h('p.error', { role: 'alert' });
  const input = h('input.input', { id: 'pw', type: 'text', autocomplete: 'off', autocapitalize: 'none', autocorrect: 'off', spellcheck: 'false', required: true });
  const btn = h('button.btn.primary.wide', { type: 'submit' }, words.action);
  const said = {
    wrong_password: "That password doesn't match. Check it and try again.",
    locked: 'Too many wrong tries. This link opens again in 15 minutes.',
    link_closed: "This link isn't active any more. Ask the person who sent it for a new one.",
  };
  return h('main.gate.splash', {}, h('form', {
    async onsubmit(e) {
      e.preventDefault();
      btn.disabled = true;
      err.textContent = '';
      glub();
      try {
        const res = await onOpen(input.value);
        if (res?.error) { err.textContent = said[res.error] || said.link_closed; input.select(); }
      } catch { err.textContent = "Couldn't reach the server. Check your connection and try again."; }
      btn.disabled = false;
    },
  },
  bigBall(),
  h('h1', {}, words.title),
  h('p.muted', {}, words.lead),
  h('label', { for: 'pw' }, 'Password'), input, err, btn,
  h('p.small.muted', {}, words.note)));
}

export function articleHead(a) {
  return [h('h1', {}, a.title || 'Untitled'), a.standfirst && h('p.standfirst', {}, a.standfirst)];
}

// opts: { article, scroller, record(totals, leaving), stop(kind, block, comment), undo(), preview }
export function articleScreen(opts) {
  const { article } = opts;
  const text = article.blocks.filter(isText);
  const body = h('div.prose', {}, renderBlocks(article.blocks));
  const els = new Map([...body.querySelectorAll('[data-id]')].map((e) => [e.dataset.id, e]));
  const root = h('div.reading');
  let tracker = null, at = 0;

  const box = () => {
    if (!opts.scroller) return { top: 0, bottom: window.innerHeight };
    const r = opts.scroller.getBoundingClientRect();
    return { top: r.top, bottom: r.bottom };
  };
  const scrollTo = (el, share, smooth = true) => {
    const b = box(), y = el.getBoundingClientRect().top - b.top - (b.bottom - b.top) * share;
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    (opts.scroller || window).scrollBy({ top: y, behavior: smooth && !calm ? 'smooth' : 'instant' });
  };
  const start = () => {
    tracker?.stop();
    tracker = opts.preview ? null : new Tracker({ blocks: article.blocks, els, box, totals: tracker?.totals || article.times, send: opts.record });
  };

  // ---- the stop sheet
  const where = h('p.where');
  const comment = h('textarea.input', { id: 'why', rows: 3, maxlength: 4000 });
  const sheetErr = h('p.error', { role: 'alert' });
  const mark = (i, scroll) => {
    at = Math.max(0, Math.min(text.length - 1, i));
    els.forEach((e) => e.classList.remove('marked'));
    const el = els.get(text[at].id);
    el.classList.add('marked');
    where.textContent = textOf(text[at]);
    upBtn.disabled = at === 0;
    downBtn.disabled = at === text.length - 1;
    if (scroll) scrollTo(el, 0.12);
  };
  const upBtn = h('button.btn.square', { type: 'button', 'aria-label': 'Move up a paragraph', onclick: () => mark(at - 1, true) }, icon(icons.up));
  const downBtn = h('button.btn.square', { type: 'button', 'aria-label': 'Move down a paragraph', onclick: () => mark(at + 1, true) }, icon(icons.down));
  const stopBtn = h('button.btn.primary', { type: 'submit' }, 'Bounce');
  const sheet = h('form.sheet', {
    role: 'dialog', 'aria-label': 'Bounce from here', hidden: true,
    onkeydown: (e) => { if (e.key === 'Escape') close(); },
    onsubmit: (e) => { e.preventDefault(); end('stopped', text[at].id, comment.value, stopBtn, sheetErr); },
  },
  h('div.row', {}, h('div.grow', {}, h('h2', {}, 'You’re bouncing from here'), where), upBtn, downBtn),
  h('label', { for: 'why' }, 'What made you bounce? (optional)'), comment, sheetErr,
  h('div.row.end', {}, h('button.btn', { type: 'button', onclick: () => close() }, 'Wait, I’ll stay'), stopBtn));

  const openSheet = () => {
    if (tracker) { tracker.tick(); tracker.paused = true; }
    const b = box(), line = b.top + (b.bottom - b.top) * 0.4;
    let best = 0, dist = Infinity;
    text.forEach((t, i) => {
      const r = els.get(t.id).getBoundingClientRect();
      const d = r.top > line ? r.top - line : r.bottom < line ? line - r.bottom : 0;
      if (d < dist) { dist = d; best = i; }
    });
    sheet.hidden = false;
    bar.hidden = true;
    root.classList.add('sheet-open');
    mark(best, true);
    upBtn.focus({ preventScroll: true });
  };
  const close = () => {
    sheet.hidden = true;
    bar.hidden = false;
    root.classList.remove('sheet-open');
    els.forEach((e) => e.classList.remove('marked'));
    if (tracker) { tracker.paused = false; tracker.active = performance.now(); }
    openBtn.focus({ preventScroll: true });
  };
  const btnBall = ball(20);
  const openBtn = h('button.btn.raised', { type: 'button', onclick: () => { glub(); hop(btnBall); setTimeout(openSheet, 180); } }, btnBall, 'I’mma bounce');
  const bar = h('div.stopbar', {}, openBtn);

  // ---- the end of the article
  const endNote = h('textarea.input', { id: 'endnote', rows: 3, maxlength: 4000 });
  const endErr = h('p.error', { role: 'alert' });
  const doneBtn = h('button.btn.primary', { type: 'submit' }, 'Done');
  const theEnd = h('form.theend', {
    onsubmit: (e) => { e.preventDefault(); end('finished', text[text.length - 1]?.id, endNote.value, doneBtn, endErr); },
  }, h('h2', {}, 'You made it to the end'),
  h('label', { for: 'endnote' }, 'Anything you’d tell the writer? (optional)'), endNote, endErr, doneBtn);
  new IntersectionObserver(([e]) => { bar.classList.toggle('away', e.isIntersecting); }, { root: opts.scroller || null }).observe(theEnd);

  async function end(kind, block, note, btn, err) {
    btn.disabled = true;
    err.textContent = '';
    try {
      if (tracker) await tracker.flush();
      if ((await opts.stop(kind, block, note)) === false) throw 0;
      tracker?.stop();
      if (kind === 'stopped') await bounceAway(root, btn); else { glub(1); glub(1.3, 0.8, 0.14); }
      thanks(kind);
    } catch { err.textContent = "That didn't save. Check your connection and try again."; }
    btn.disabled = false;
  }
  const thanks = (kind) => {
    root.replaceChildren(h('div.gate.splash', {}, h('div', {}, bigBall(), h('h1', {}, kind === 'finished' ? 'Nothing but net' : 'And you’re off'),
      h('p.muted', {}, kind === 'finished' ? 'You read the whole thing. Thank you. You can close this page.' : 'No hard feelings. The writer will see where you bounced, and that helps. You can close this page.'),
      h('button.btn', { type: 'button', async onclick(e) {
        e.target.disabled = true;
        try { await opts.undo(); show(); } catch { e.target.disabled = false; }
      } }, kind === 'finished' ? 'Go back to the draft' : 'Bounce back in'))));
    (opts.scroller || window).scrollTo(0, 0);
  };
  const show = (backTo) => {
    sheet.hidden = true;
    bar.hidden = false;
    root.classList.remove('sheet-open');
    els.forEach((e) => e.classList.remove('marked'));
    root.replaceChildren(h('article', {}, articleHead(article), body, theEnd,
      article.reader && h('p.small.muted.shared', {}, `Shared privately with ${article.reader}`)), bar, sheet);
    start();
    const el = els.get(backTo || text[at]?.id);
    if (el && (backTo || at > 0)) requestAnimationFrame(() => scrollTo(el, 0.25, false));
  };
  if (article.ended) { at = Math.max(0, text.findIndex((t) => t.id === article.last_block)); thanks(article.ended); } else show(article.last_block);
  root.destroy = () => tracker?.stop();
  return root;
}
