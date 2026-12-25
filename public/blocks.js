// An article is a list of blocks: { id, type: 'h' | 'p' | 'q' | 'li', runs: [{ t, b?, i?, a? }] }
import { h } from './dom.js';

export const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(5)), (b) => b.toString(36).padStart(2, '0')).join('').slice(0, 9);
export const textOf = (b) => b.runs.map((r) => r.t).join('');
export const wordsIn = (b) => (textOf(b).match(/\S+/g) || []).length;
export const isText = (b) => b.type !== 'h';

const BLOCK_TAGS = new Set(['P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'LI', 'BLOCKQUOTE', 'UL', 'OL', 'SECTION', 'ARTICLE', 'TR', 'TD', 'TH', 'TABLE', 'HR', 'FIGURE', 'PRE']);
const SKIP = new Set(['STYLE', 'SCRIPT', 'HEAD', 'META', 'LINK', 'TITLE', 'TEMPLATE', 'NOSCRIPT']);

function cleanUrl(href) {
  try {
    let u = new URL(href);
    if (/(^|\.)google\.[a-z.]+$/.test(u.hostname) && u.pathname === '/url' && u.searchParams.get('q')) u = new URL(u.searchParams.get('q'));
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : null;
  } catch { return null; }
}

// Reads any DOM (a Google Docs or Word paste, or our own editor) into blocks.
export function readBlocks(root) {
  const out = [];
  let cur = null, images = 0;
  const flush = () => {
    if (!cur) return;
    const runs = [];
    for (const r of cur.runs) {
      const last = runs[runs.length - 1];
      let t = r.t;
      if ((!last && !runs.length) || /\s$/.test(last?.t || '')) t = t.replace(/^\s+/, '');
      if (!t) continue;
      if (last && last.b === r.b && last.i === r.i && last.a === r.a) last.t += t;
      else runs.push({ ...r, t });
    }
    while (runs.length && !(runs[runs.length - 1].t = runs[runs.length - 1].t.replace(/\s+$/, ''))) runs.pop();
    if (runs.length) {
      let type = cur.type;
      const text = runs.map((r) => r.t).join('');
      // Many drafts use a short, fully bold line as a heading.
      if (type === 'p' && runs.every((r) => r.b) && text.split(/\s+/).length <= 12 && !/[.,;:]$/.test(text)) type = 'h';
      out.push({ id: cur.id, type, runs: type === 'h' ? [{ t: text }] : runs.map((r) => ({ t: r.t, ...(r.b && { b: 1 }), ...(r.i && { i: 1 }), ...(r.a && { a: r.a }) })) });
    }
    cur = null;
  };
  const open = (type, id) => { flush(); cur = { type, id, runs: [] }; };
  const walk = (node, ctx) => {
    if (node.nodeType === 3) {
      const t = node.nodeValue.replace(/[\s\u00a0]+/g, ' ');
      if (!t.trim() && !cur) return;
      cur ??= { type: ctx.type, id: ctx.id, runs: [] };
      cur.runs.push({ t, b: ctx.b, i: ctx.i, a: ctx.a });
      return;
    }
    if (node.nodeType !== 1 || SKIP.has(node.tagName)) return;
    const tag = node.tagName;
    if (tag === 'IMG') { images++; return; }
    if (tag === 'BR') { if (cur?.runs.length) { const { type } = cur; flush(); cur = { type, id: undefined, runs: [] }; } return; }
    const next = { ...ctx };
    // Read the attribute itself: the site's security policy blanks node.style in pasted HTML.
    const css = node.getAttribute('style') || '';
    const w = css.match(/(?:^|;)\s*font-weight:\s*([\w]+)/i)?.[1], st = css.match(/(?:^|;)\s*font-style:\s*(\w+)/i)?.[1];
    if (tag === 'B' || tag === 'STRONG') next.b = true;
    if (w) next.b = w === 'bold' || w === 'bolder' || +w >= 600;
    if (tag === 'I' || tag === 'EM') next.i = true;
    if (st) next.i = st === 'italic' || st === 'oblique';
    if (tag === 'A') next.a = cleanUrl(node.getAttribute('href')) || undefined;
    if (!BLOCK_TAGS.has(tag)) { for (const c of node.childNodes) walk(c, next); return; }
    if (/^H[1-6]$/.test(tag)) next.type = 'h';
    else if (tag === 'LI') next.type = 'li';
    else if (tag === 'BLOCKQUOTE') next.type = 'q';
    else if (tag === 'P' && ctx.type === 'h') next.type = 'p';
    next.id = node.dataset?.id;
    open(next.type, next.id);
    for (const c of node.childNodes) walk(c, next);
    flush();
  };
  for (const c of root.childNodes) walk(c, { type: 'p' });
  flush();
  // Splitting a paragraph copies its id in the browser; the second copy gets a new one.
  const seen = new Set();
  for (const b of out) { if (!b.id || seen.has(b.id)) b.id = newId(); seen.add(b.id); }
  return { blocks: out, images };
}

export function readPaste(data) {
  const html = data.getData('text/html');
  if (html) {
    const res = readBlocks(new DOMParser().parseFromString(html, 'text/html').body);
    if (res.blocks.length) return res;
  }
  const text = data.getData('text/plain').replace(/\r/g, '');
  const parts = /\n\s*\n/.test(text) ? text.split(/\n\s*\n/) : text.split('\n');
  return { images: 0, blocks: parts.map((t) => t.replace(/\s+/g, ' ').trim()).filter(Boolean).map((t) => ({ id: newId(), type: 'p', runs: [{ t }] })) };
}

const runNode = (r) => {
  let n = document.createTextNode(r.t);
  if (r.i) n = h('em', {}, n);
  if (r.b) n = h('strong', {}, n);
  if (r.a) n = h('a', { href: r.a, target: '_blank', rel: 'noopener noreferrer' }, n);
  return n;
};
const TAGS = { h: 'h2', p: 'p', q: 'blockquote', li: 'li' };

export function renderBlocks(blocks) {
  const out = [];
  let ul = null;
  for (const b of blocks) {
    const el = h(TAGS[b.type] || 'p', { 'data-id': b.id }, b.runs.map(runNode));
    if (b.type === 'li') { if (!ul) out.push((ul = h('ul'))); ul.append(el); } else { ul = null; out.push(el); }
  }
  return out;
}

// Sections come from the headings. Without headings, split into roughly equal parts,
// named by paragraph number and shown with their opening words.
export function sectionsOf(blocks) {
  const text = blocks.filter(isText);
  const secs = [];
  for (const b of blocks) {
    if (b.type === 'h') secs.push({ name: textOf(b), blocks: [] });
    else { if (!secs.length) secs.push({ name: 'Opening', blocks: [] }); secs[secs.length - 1].blocks.push(b); }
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
