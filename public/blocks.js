// An article is a flat list of blocks, so each one can be timed on its own:
//   { id, type, runs: [{ t, b?, i?, u?, s?, a? }], ol?, d? }
// type is h1, h2, h3, p, q (quote), li (list item; ol for numbered, d for depth) or hr. A line break is "\n" in a run.
// Drafts saved by the first version used plain "h"; those are read as h2.
import { h } from './dom.js';

export const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(5)), (b) => b.toString(36).padStart(2, '0')).join('').slice(0, 9);
export const textOf = (b) => b.runs.map((r) => r.t).join('').replace(/\n/g, ' ');
export const countWords = (t) => (t.match(/\S+/g) || []).length;
export const wordsIn = (b) => countWords(textOf(b));
export const isHeading = (b) => /^h[1-3]?$/.test(b.type);
export const isText = (b) => !isHeading(b) && b.type !== 'hr';
export const kind = (b) => (b.type === 'h' ? 'h2' : b.type);

// Nobody writes a 60-word heading. In Google Docs it's a paragraph that picked up a heading style by accident.
export const tooLongForHeading = (t) => { const n = countWords(t); return n > 15 || (n > 10 && /[.…]["”’)]?$/.test(t.trim())); };
export const isStrayHeading = (b) => isHeading(b) && tooLongForHeading(textOf(b));

/* ------------------------------------------------------------ reading what people paste */

const BLOCK_TAGS = new Set(['P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'LI', 'BLOCKQUOTE', 'UL', 'OL', 'SECTION', 'ARTICLE', 'TR', 'TD', 'TH', 'TABLE', 'FIGURE', 'PRE']);
const SKIP = new Set(['STYLE', 'SCRIPT', 'HEAD', 'META', 'LINK', 'TITLE', 'TEMPLATE', 'NOSCRIPT']);
const MARKS = ['b', 'i', 'u', 's', 'a'];

function cleanUrl(href) {
  try {
    let u = new URL(href);
    if (/(^|\.)google\.[a-z.]+$/.test(u.hostname) && u.pathname === '/url' && u.searchParams.get('q')) u = new URL(u.searchParams.get('q'));
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : null;
  } catch { return null; }
}
// The site's security policy blocks inline styles, so pasted ones are kept as plain data and read by hand. The last one wins.
const STYLE = 'data-pasted-style';
const css = (node, name) => [...(node.getAttribute(STYLE) || '').matchAll(new RegExp(`(?:^|;)\\s*${name}\\s*:\\s*([^;]+)`, 'gi'))].pop()?.[1].trim().toLowerCase();
const points = (v) => { const m = v?.match(/^([\d.]+)(pt|px)$/); return m ? +m[1] * (m[2] === 'px' ? 0.75 : 1) : 0; };

const sameMarks = (a, b) => MARKS.every((m) => (a[m] || 0) === (b[m] || 0));
export function tidyRuns(runs) {
  const out = [];
  for (const r of runs) {
    if (!r.t) continue;
    const last = out[out.length - 1];
    if (last && sameMarks(last, r)) last.t += r.t;
    else out.push({ t: r.t, ...Object.fromEntries(MARKS.filter((m) => r[m]).map((m) => [m, m === 'a' ? r.a : 1])) });
  }
  return out;
}
// Collapses spaces across runs, and trims both ends and around line breaks.
function squeeze(runs) {
  let prev = '\n';
  const out = runs.map((r) => {
    let t = '';
    for (const c of r.t) { if (c === ' ' && (prev === ' ' || prev === '\n')) continue; t += c; prev = c; }
    return { ...r, t };
  });
  for (let i = out.length - 1; i >= 0; i--) { out[i].t = out[i].t.replace(/[\s]+$/, ''); if (out[i].t) break; }
  return tidyRuns(out.map((r, i) => ({ ...r, t: r.t.replace(/ +\n/g, '\n') })));
}
// Cuts runs at line breaks into separate lists.
function splitLines(runs, at) {
  const parts = [[]];
  for (const r of runs) r.t.split(at).forEach((t, i) => { if (i) parts.push([]); if (t) parts[parts.length - 1].push({ ...r, t }); });
  return parts.map(squeeze).filter((p) => p.length);
}

export function readBlocks(root) {
  const raw = [];
  let cur = null, images = 0;
  const flush = () => { if (cur) raw.push(cur); cur = null; };
  const open = (c) => { flush(); cur = { type: c.type, hint: c.hint, ol: c.ol, d: c.d, runs: [] }; };
  const walk = (node, ctx) => {
    if (node.nodeType === 3) {
      const t = node.nodeValue.replace(/[\s\u00a0]+/g, ' ');
      if (!t.trim() && !cur) return;
      if (!cur) open(ctx);
      cur.runs.push({ t, b: ctx.b, i: ctx.i, u: ctx.u && !ctx.a, s: ctx.s, a: ctx.a, size: ctx.size, grey: ctx.grey });
      return;
    }
    if (node.nodeType !== 1 || SKIP.has(node.tagName)) return;
    const tag = node.tagName;
    if (tag === 'IMG') { images++; return; }
    if (tag === 'BR') { cur?.runs.push({ t: '\n' }); return; }
    if (tag === 'HR') { flush(); raw.push({ type: 'hr', runs: [] }); return; }
    const list = css(node, 'mso-list');
    if (list === 'ignore') { if (cur && /\w[.)]/.test(node.textContent)) cur.ol = 1; return; } // Word's typed-in bullet or number
    const c = { ...ctx }, weight = css(node, 'font-weight'), slant = css(node, 'font-style'), line = css(node, 'text-decoration') || css(node, 'text-decoration-line');
    if (tag === 'B' || tag === 'STRONG') c.b = 1;
    if (weight) c.b = weight === 'bold' || weight === 'bolder' || +weight >= 600 ? 1 : 0;
    if (tag === 'I' || tag === 'EM') c.i = 1;
    if (slant) c.i = /italic|oblique/.test(slant) ? 1 : 0;
    if (tag === 'U') c.u = 1;
    if (tag === 'S' || tag === 'STRIKE' || tag === 'DEL') c.s = 1;
    if (line) { if (/underline/.test(line)) c.u = 1; if (/line-through/.test(line)) c.s = 1; if (/^none/.test(line)) c.u = c.s = 0; }
    if (tag === 'A') c.a = cleanUrl(node.getAttribute('href')) || undefined;
    c.size = points(css(node, 'font-size')) || ctx.size;
    if (css(node, 'color')) c.grey = /^(#666666|#666|rgb\(102, ?102, ?102\))$/.test(css(node, 'color'));
    if (!BLOCK_TAGS.has(tag)) { for (const k of node.childNodes) walk(k, c); return; }

    const cls = node.getAttribute('class') || '';
    if (/^H[1-6]$/.test(tag)) c.type = 'h' + Math.min(3, +tag[1]);
    else if (tag === 'UL' || tag === 'OL') { c.d = (ctx.d ?? -1) + 1; c.ol = tag === 'OL' ? 1 : 0; }
    else if (tag === 'LI') c.type = 'li';
    else if (tag === 'BLOCKQUOTE') c.type = 'q';
    if (list) { c.type = 'li'; c.d = Math.max(0, (+list.match(/level(\d+)/)?.[1] || 1) - 1); c.ol = 0; }
    if (/MsoTitle/.test(cls)) c.hint = 'title';
    if (/MsoSubtitle/.test(cls)) c.hint = 'subtitle';
    open(c);
    for (const k of node.childNodes) walk(k, c);
    flush();
  };
  for (const k of root.childNodes) walk(k, { type: 'p' });
  flush();
  return { blocks: raw, images };
}

// Turns raw paste into a clean article, and says what it changed.
function cleanUp({ blocks: raw, images }) {
  const sizes = new Map();
  for (const b of raw) for (const r of b.runs) if (r.size && b.type === 'p') sizes.set(r.size, (sizes.get(r.size) || 0) + r.t.length);
  const body = [...sizes].sort((a, b) => b[1] - a[1])[0]?.[0] || 11;
  const out = [], did = { strays: 0, guessed: 0, images };
  let title = '', standfirst = '';

  for (const b of raw) {
    if (b.type === 'hr') { if (out.length && out[out.length - 1].type !== 'hr') out.push({ id: newId(), type: 'hr', runs: [] }); continue; }
    const solid = b.runs.filter((r) => r.t.trim());
    if (!solid.length) continue;
    const smallest = Math.min(...solid.map((r) => r.size || body)), allBold = solid.every((r) => r.b), grey = solid.every((r) => r.grey);
    let parts = splitLines(b.runs, /\n[ \n]*\n/);
    // One paragraph holding several, joined by single line breaks. Short lines, like verse or an address, stay together.
    parts = parts.flatMap((p) => { const lines = splitLines(p, /\n/); return lines.length > 1 && lines.every((l) => countWords(l.map((r) => r.t).join('')) >= 12) ? lines : [p]; });
    for (const runs of parts) {
      const text = runs.map((r) => r.t).join('').replace(/\n/g, ' '), words = countWords(text);
      let type = b.type;
      if (!out.length && !title && words <= 25 && (b.hint === 'title' || type === 'h1' || (type === 'p' && smallest >= Math.max(20, body * 1.6)))) { title = text; continue; }
      if (!out.length && title && !standfirst && type === 'p' && words <= 80 && (b.hint === 'subtitle' || (grey && smallest > body))) { standfirst = text; continue; }
      if (/^h/.test(type) && tooLongForHeading(text)) { type = 'p'; did.strays++; } else if (type === 'p' && words <= 12 && !/[.,;:]["”’)]?$/.test(text) && !runs.some((r) => r.t.includes('\n')) && (allBold || smallest >= body * 1.25)) { type = 'h2'; did.guessed++; }
      const plain = /^h/.test(type);
      out.push({ id: newId(), type, runs: plain ? tidyRuns(runs.map((r) => ({ ...r, b: 0, u: 0 }))) : tidyRuns(runs), ...(type === 'li' && { ...(b.ol && { ol: 1 }), ...(b.d > 0 && { d: Math.min(b.d, 5) }) }) });
    }
  }
  while (out.length && out[out.length - 1].type === 'hr') out.pop();
  return { blocks: out, title, standfirst, ...did };
}

export const readHtml = (html) => cleanUp(readBlocks(new DOMParser().parseFromString(html.replace(/<[a-z][^>]*>/gi, (tag) => tag.replace(/\sstyle\s*=/gi, ` ${STYLE}=`)), 'text/html').body));

// Phones often hand over plain text with every style stripped, so look for the shape of headings and lists.
export function readPlain(input) {
  const text = input.replace(/\r/g, ''), loose = /\n\s*\n/.test(text);
  const lines = text.split(loose ? /\n\s*\n/ : '\n').flatMap((p) => (loose && /^\s*([-*•]|\d+[.)])\s/m.test(p) ? p.split('\n') : [p])).map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  let guessed = 0;
  const blocks = lines.map((line, i) => {
    const make = (type, t, more) => ({ id: newId(), type, runs: [{ t }], ...more });
    let m;
    if ((m = line.match(/^(#{1,3}) (.+)$/))) return make('h' + m[1].length, m[2]);
    if ((m = line.match(/^[-*•] (.+)$/))) return make('li', m[1]);
    if ((m = line.match(/^\d{1,2}[.)] (.+)$/)) && (/^\d{1,2}[.)] /.test(lines[i - 1] || '') || /^\d{1,2}[.)] /.test(lines[i + 1] || ''))) return make('li', m[1], { ol: 1 });
    if ((m = line.match(/^> (.+)$/))) return make('q', m[1]);
    if (/^([-*_] ?){3,}$/.test(line)) return { id: newId(), type: 'hr', runs: [] };
    if (countWords(line) <= 8 && !/[.,;:!"”’)]$/.test(line) && countWords(lines[i + 1] || '') >= 20) { guessed++; return make('h2', line); }
    return make('p', line);
  });
  let title = '';
  const first = blocks[0];
  if (blocks.length > 2 && (first.type === 'p' || isHeading(first)) && wordsIn(first) <= 14 && !/[.,;:]$/.test(textOf(first))) {
    if (first.type === 'h2' && !lines[0].startsWith('#')) guessed--;
    title = textOf(blocks.shift());
  }
  return { blocks, title, standfirst: '', strays: 0, guessed, images: 0, plain: true };
}

export function readPaste(data) {
  const html = data.getData('text/html');
  if (html) { const res = readHtml(html); if (res.blocks.length || res.title) return res; }
  return readPlain(data.getData('text/plain'));
}

/* ------------------------------------------------------------ drawing an article */

const marked = (r, n) => {
  if (r.s) n = h('s', {}, n);
  if (r.u) n = h('u', {}, n);
  if (r.i) n = h('em', {}, n);
  if (r.b) n = h('strong', {}, n);
  if (r.a) n = h('a', { href: r.a, target: '_blank', rel: 'noopener noreferrer' }, n);
  return n;
};
const runNodes = (r) => r.t.split('\n').flatMap((t, i) => [i ? h('br') : null, t ? marked(r, document.createTextNode(t)) : null]).filter(Boolean);

// Rebuilds nested lists from flat items. make.list(ordered, items) and make.item(block, sublists) build whatever is needed.
export function nest(items, make) {
  const out = [];
  let i = 0;
  while (i < items.length) {
    const depth = items[i].d || 0, ol = !!items[i].ol, kids = [];
    while (i < items.length && (items[i].d || 0) === depth && !!items[i].ol === ol) {
      let j = i + 1;
      while (j < items.length && (items[j].d || 0) > depth) j++;
      kids.push(make.item(items[i], nest(items.slice(i + 1, j), make)));
      i = j;
    }
    out.push(make.list(ol, kids));
  }
  return out;
}
// Walks the blocks with neighbouring list items, and neighbouring quotes, handed over together.
export function grouped(blocks, { one, list, quote }) {
  const out = [];
  for (let i = 0; i < blocks.length;) {
    const type = blocks[i].type;
    if (type !== 'li' && type !== 'q') { out.push(one(blocks[i++])); continue; }
    let j = i;
    while (j < blocks.length && blocks[j].type === type) j++;
    const run = blocks.slice(i, j);
    out.push(...(type === 'li' ? list(run) : [quote(run)]));
    i = j;
  }
  return out;
}
export function renderBlocks(blocks) {
  const line = (tag, b) => h(tag, { 'data-id': b.id }, b.runs.map(runNodes));
  return grouped(blocks, {
    one: (b) => (b.type === 'hr' ? h('hr') : line(isHeading(b) ? kind(b) : 'p', b)),
    list: (run) => nest(run, { list: (ol, kids) => h(ol ? 'ol' : 'ul', {}, kids), item: (b, subs) => h('li', {}, line('p', b), subs) }),
    quote: (run) => h('blockquote', {}, run.map((b) => line('p', b))),
  });
}

/* ------------------------------------------------------------ sections for the results */

// H1 and H2 start a section. H3 only does if there's nothing bigger. Without headings, split into roughly equal parts,
// named by paragraph number and shown with their opening words.
export function sectionsOf(blocks) {
  const text = blocks.filter(isText), big = blocks.some((b) => isHeading(b) && kind(b) !== 'h3');
  const secs = [];
  for (const b of blocks) {
    if (isHeading(b)) { if (!big || kind(b) !== 'h3') secs.push({ name: textOf(b), blocks: [] }); } else if (isText(b)) {
      if (!secs.length) secs.push({ name: 'Opening', blocks: [] });
      secs[secs.length - 1].blocks.push(b);
    }
  }
  const real = secs.filter((s) => s.blocks.length);
  if (real.length > 1 || !text.length) return real;
  const total = text.reduce((n, b) => n + wordsIn(b), 0), parts = text.length < 6 ? text.length : Math.min(6, Math.floor(text.length / 2));
  const cut = [];
  let run = 0;
  text.forEach((b) => {
    const at = Math.min(parts - 1, Math.floor((run / total) * parts));
    (cut[at] ??= { blocks: [] }).blocks.push(b);
    run += wordsIn(b);
  });
  let n = 1;
  return cut.filter(Boolean).map((s) => {
    const from = n, to = (n += s.blocks.length) - 1;
    return { ...s, name: from === to ? `Paragraph ${from}` : `Paragraphs ${from} to ${to}`, lead: textOf(s.blocks[0]).split(' ').slice(0, 5).join(' ') + '…' };
  });
}
