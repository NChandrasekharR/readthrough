import { config } from './config.js';
import { live } from './api.js';
import { demo } from './demo.js';
import { h, copy, icon, toast, plural } from './dom.js';
import { ball, bigBall, glub, hop } from './ball.js';
import { isHeading, isStrayHeading, newId, readPaste, renderBlocks, wordsIn } from './blocks.js';
import { passwordScreen, articleScreen, articleHead } from './reader.js';
import { analyse, resultsView, STATE } from './results.js';

const api = config.demo ? demo : live;
const app = document.getElementById('app');
const device = () => (matchMedia('(max-width: 700px), (pointer: coarse)').matches ? 'phone' : 'desktop');
const store = {
  get: (k) => { try { return sessionStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { v == null ? sessionStorage.removeItem(k) : sessionStorage.setItem(k, v); } catch { /* private mode */ } },
};

/* ------------------------------------------------------------ reader */

async function readerPage(token, onExit) {
  const key = 'reading:' + token;
  let screen = null;
  const show = (article) => {
    store.set(key, article.session);
    screen?.destroy?.();
    screen = articleScreen({
      article,
      record: (totals, leaving) => api.recordReading(article.session, totals, leaving),
      stop: (kind, block, note) => api.recordStop(article.session, kind, block, note),
      undo: () => api.undoStop(article.session),
    });
    app.replaceChildren(...(onExit ? [demoBar('You’re reading as a test reader. Your time is being recorded.', 'Back to the editor', () => { screen.destroy(); onExit(); })] : []), screen);
  };
  const saved = !onExit && store.get(key);
  if (saved) {
    try {
      const a = await api.resume(saved);
      if (!a.error) return show(a);
    } catch { /* fall through to the password */ }
    store.set(key, null);
  }
  const gate = passwordScreen({ onOpen: async (pw) => { const a = await api.open(token, pw, device()); if (a.error) return a; scrollTo(0, 0); show(a); } });
  app.replaceChildren(...(onExit ? [demoBar('This is what a reader sees when they open their link.', 'Back to the editor', onExit)] : []), gate);
  document.getElementById('pw')?.focus();
}

/* ------------------------------------------------------------ shared report */

function reportPage(token, onExit) {
  const bar = (text) => (onExit ? [demoBar(text, 'Back to the editor', onExit)] : []);
  app.replaceChildren(...bar('This is what someone sees when they open the report link.'), passwordScreen({
    words: { title: 'See where readers bounced', lead: 'Someone shared a reading report with you.', action: 'Open the report', note: 'The report includes text from a private draft, so please don’t pass it on.' },
    onOpen: async (pw) => {
      const r = await api.openReport(token, pw);
      if (r.error) return r;
      const b = ball(20);
      app.replaceChildren(...bar('This is the shared report. It’s read-only.'),
        h('header.top', {}, h('button.brand', { type: 'button', 'aria-label': 'Bounce the ball', onclick: () => { glub(1.2, 0.6); hop(b, 10); } }, b, 'Bounce'), h('span.crumb', {}, r.title || 'Untitled'),
          r.number > 1 && h('span.muted.nowrap', {}, `Version ${r.number}`)),
        h('main.page.report', {}, r.readers.length ? resultsView(r, r.readers) : h('div.empty', {}, h('h1', {}, 'No readers yet'), h('p.muted', {}, 'Check back once a few people have read it.'))));
      scrollTo(0, 0);
    },
  }));
  document.getElementById('pw')?.focus();
}

function sharePanel({ v, link, back }) {
  const box = h('div.share');
  const save = async (on, names) => {
    try { link = await api.setReportLink(v.id, on, names); draw(true); return true; } catch { toast('That didn’t save. Try again.'); draw(true); }
  };
  const url = () => `${location.origin}${location.pathname}?s=${link.token}`;
  const draw = (open) => {
    if (!open || !link) {
      return box.replaceChildren(h('button.btn', { type: 'button', async onclick(e) { e.currentTarget.disabled = true; if (await save(true, false)) toast('Report link ready'); } }, 'Share report'));
    }
    const names = h('input', { type: 'checkbox', id: 'names-on', checked: link.show_names, onchange: (e) => save(true, e.target.checked) });
    box.replaceChildren(h('div.notice', {},
      h('div.grow', {}, h('p', {}, 'Anyone with this link and the article password can see this report. It stays up to date, and they can’t change anything.'),
        h('label.check', { for: 'names-on' }, names, 'Show readers’ names')),
      h('div.row', {}, h('button.link.muted', { type: 'button', async onclick() { if (await save(false, false)) toast('Report link turned off'); } }, 'Turn off'),
        config.demo ? h('button.btn.primary', { type: 'button', onclick: () => reportPage(link.token, back) }, 'Open as them')
          : h('button.btn.primary', { type: 'button', onclick: () => copy(url(), 'Report link copied') }, 'Copy link'))));
  };
  draw(true);
  return box;
}

const demoBar = (text, action, fn) => h('div.demobar', {}, h('span', {}, text), action && h('button.link', { type: 'button', onclick: fn }, action));

/* ------------------------------------------------------------ editor shell */

let me = null, leave = null, saveNow = null, unsaved = () => false;
// Saves first, then works out where to go: a new article only gets its address once it's saved.
const go = async (to) => {
  try { await leave?.(); } catch { toast('Your last change didn’t save.'); }
  leave = null;
  const route = typeof to === 'function' ? to() : to;
  if (!config.demo) history.pushState(null, '', route.id ? `#/${route.id}/${route.tab || 'write'}` : location.pathname);
  draw(route);
};
const fromUrl = () => { const [, id, tab] = location.hash.split('/'); return id ? { id, tab } : {}; };

function shell(crumb, ...content) {
  app.replaceChildren(...[
    config.demo && demoBar('Demo with a sample article and made-up readers. Nothing is saved.'),
    h('header.top', {}, h('button.brand', { type: 'button', async onclick(e) { glub(1.2, 0.6); hop(e.currentTarget.querySelector('.ball'), 10); await new Promise((ok) => setTimeout(ok, 260)); go({}); } }, ball(20), 'Bounce'), crumb && h('span.crumb', {}, crumb),
      h('span.grow'), !config.demo && h('button.link.muted', { type: 'button', title: me?.username, async onclick() { await api.signOut(); boot(); } }, 'Sign out')),
    h('main.page', {}, content)].filter(Boolean));
}
const problem = (e, again) => h('div.empty', {}, h('p', {}, e.message === 'signed_out' ? 'You’ve been signed out.' : e.message === 'not_ready' ? 'Bounce isn’t connected to its database yet.' : 'That didn’t load. Check your connection and try again.'), h('button.btn', { type: 'button', onclick: again }, 'Try again'));

async function draw(route) {
  try { await (route.id ? articlePage(route) : listPage()); } catch (e) { shell(null, problem(e, () => (e.message === 'signed_out' ? boot() : draw(route)))); }
}

const when = (iso) => {
  const d = new Date(iso), mins = (Date.now() - d) / 60000;
  if (mins < 1) return 'just now';
  if (mins < 60) return `${Math.round(mins)} min ago`;
  if (mins < 60 * 20) return `${plural(Math.round(mins / 60), 'hour')} ago`;
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
};

async function listPage() {
  const list = await api.listArticles();
  const add = h('button.btn.primary', { type: 'button', onclick: () => go({ id: 'new', tab: 'write' }) }, 'New article');
  if (!list.length) return shell(null, h('div.empty', {}, bigBall(), h('h1', {}, 'No articles yet'), h('p.muted', {}, 'Paste a draft, send private links, and see where people bounce.'), add));
  shell(null, h('div.row.head', {}, h('h1.grow', {}, 'Articles'), add),
    h('div.list', {}, list.map((a) => h('button.list-row', { type: 'button', onclick: () => go({ id: a.id, tab: a.opened ? 'results' : 'write' }) },
      h('span.list-title', {}, a.title || 'Untitled'),
      h('span.muted', {}, a.readers ? `${a.opened} of ${plural(a.readers, 'reader')} opened it${a.finished ? `, ${a.finished} finished` : ''}` : 'No readers yet'),
      h('span.muted.list-when', {}, when(a.updated_at))))));
}

/* ------------------------------------------------------------ one article */

const WORDS = 'amber anchor basil birch canal cedar cobalt coral delta ember fennel garnet harbour indigo jasmine juniper lantern lotus maple marble meadow monsoon neem ochre olive orchid paddy pepper quartz river saffron sandal sesame silver teak thistle tidal tulsi velvet walnut'.split(' ');
const makePassword = () => {
  const [a, b, n] = crypto.getRandomValues(new Uint32Array(3));
  return `${WORDS[a % WORDS.length]}-${WORDS[b % WORDS.length]}-${10 + (n % 90)}`;
};

async function articlePage({ id, tab = 'write', version }) {
  const fresh = id === 'new';
  const article = fresh ? { id: null, password: makePassword(), versions: [{ id: null, number: 1, title: '', standfirst: '', blocks: [], readers: 0 }] } : await api.getArticle(id);
  if (!article) return go({});
  const v = article.versions.find((x) => x.id === version) || article.versions[0];
  const latest = v === article.versions[0];
  const words = v.blocks.reduce((n, b) => n + wordsIn(b), 0);
  const ready = words > 0;
  const to = (t, ver) => go(() => ({ id: article.id || 'new', tab: t, version: ver || v.id }));

  const crumb = h('span', {}, v.title || 'Untitled');
  const tabs = h('nav.tabs', { 'aria-label': 'Article' }, [['write', 'Write'], ['preview', 'Preview'], ['readers', 'Readers'], ['results', 'Results']].map(([k, name]) =>
    h('button', { type: 'button', 'aria-current': k === tab ? 'page' : null, onclick: () => to(k) }, name)),
  article.versions.length > 1 && h('select.version', { 'aria-label': 'Version', onchange: (e) => to(tab, e.target.value) },
    article.versions.map((x) => h('option', { value: x.id, selected: x === v }, `Version ${x.number}`))));
  const page = (...c) => shell(crumb, tabs, ...c);

  if (tab === 'write') {
    if (!latest || v.readers) return page(h('div.notice', {},
      h('p', {}, latest ? `Version ${v.number} has readers, so its text is fixed. That keeps the results matched to what they read.` : `This is an earlier version. Version ${article.versions[0].number} is the latest.`),
      latest ? h('button.btn', { type: 'button', async onclick(e) { e.target.disabled = true; const n = await api.newVersion(article.id); to('write', n); } }, `Edit as version ${v.number + 1}`)
        : h('button.btn', { type: 'button', onclick: () => to('write', article.versions[0].id) }, 'Go to the latest')),
    h('article.fixed', {}, articleHead(v), h('div.prose', {}, renderBlocks(v.blocks))));
    return writeTab({ article, v, page, crumb, fresh });
  }
  if (!ready) return page(h('div.empty', {}, h('h1', {}, 'Nothing to show yet'), h('p.muted', {}, 'Paste the article first.'), h('button.btn.primary', { type: 'button', onclick: () => to('write') }, 'Go to Write')));
  if (tab === 'preview') return previewTab({ v, page });
  const readers = await api.getResults(v.id);
  if (tab === 'readers') return readersTab({ article, v, readers, page, again: () => draw({ id: article.id, tab, version: v.id }) });
  if (readers.length) {
    const link = await api.getReportLink(v.id);
    return page(sharePanel({ v, link, back: () => draw({ id: article.id, tab, version: v.id }) }), resultsView(v, readers));
  }
  page( h('div.empty', {}, h('h1', {}, 'No readers yet'), h('p.muted', {}, 'Add a few readers and send each one their link.'), h('button.btn.primary', { type: 'button', onclick: () => to('readers') }, 'Add readers')));
}

const MAC = /Mac|iPhone|iPad/.test(navigator.platform || '');
const keys = (k) => (MAC ? `⌘${k}` : `Ctrl+${k}`).replace('Shift+', MAC ? '⇧' : 'Shift+').replace('Alt+', MAC ? '⌥' : 'Alt+');
const EDIT_ICONS = {
  bullets: 'M6 4h7.500M6 8h7.500M6 12h7.500M2.500 4h.01M2.500 8h.01M2.500 12h.01', numbers: 'M7 4h6.500M7 8h6.500M7 12h6.500M2 3l1.200-.8V6M2 9.800c.3-.9 2-.9 2 .2 0 .8-2 1.500-2 2.500h2.200',
  link: 'M6.500 9.500l3-3M7 4.500l1.200-1.200a2.700 2.700 0 0 1 3.800 3.800L10.800 8.300M9 11.500l-1.200 1.200A2.700 2.700 0 0 1 4 8.900l1.200-1.200', rule: 'M2 8h12',
  undo: 'M5.500 3L2.500 6l3 3M2.500 6H10a3.500 3.500 0 0 1 0 7H6', redo: 'M10.500 3l3 3-3 3M13.500 6H6a3.500 3.500 0 0 0 0 7h4', clear: 'M4 3.500h8M8 3.500v5M3 13L13 3M6.500 12.500h3', quote: 'M3 4v8M6.500 5h7M6.500 8h7M6.500 11h4.500',
};

async function writeTab({ article, v, page, crumb }) {
  const { createEditor } = await import('./vendor-editor.js');
  const status = h('span.small.muted', { role: 'status' }), count = h('span.small.muted');
  const title = h('textarea.t-title', { id: 'title', rows: 1, placeholder: 'Title', maxlength: 300, 'aria-label': 'Title', value: v.title });
  const stand = h('textarea.t-stand', { id: 'standfirst', rows: 1, placeholder: 'Standfirst (optional)', maxlength: 1000, 'aria-label': 'Standfirst', value: v.standfirst });
  const surface = h('div.surface', { 'data-empty': 'Write here, or paste from Google Docs or Word.' });
  const note = h('div');
  const say = (text, ...buttons) => note.replaceChildren(h('div.notice', { role: 'status' }, h('p', {}, text), h('div.row', {}, buttons)));
  const hush = () => note.replaceChildren();

  const grow = (t) => { t.style.height = 'auto'; t.style.height = t.scrollHeight + 'px'; };
  const read = () => ({ title: title.value.trim(), standfirst: stand.value.trim(), blocks: ed.blocks() });
  const tally = () => {
    const blocks = ed.blocks(), n = blocks.reduce((s, b) => s + wordsIn(b), 0), heads = blocks.filter(isHeading).length;
    count.textContent = n ? `${n.toLocaleString()} words, ${plural(heads, 'heading')}` : '';
    surface.classList.toggle('is-empty', ed.isEmpty());
  };
  let timer, busy = null, dirty = false;
  const save = async () => {
    clearTimeout(timer);
    if (busy) await busy;
    if (!dirty) return;
    const a = read();
    if (!v.id && !a.title && !a.blocks.length) return;
    dirty = false;
    status.textContent = 'Saving…';
    busy = (async () => {
      try {
        if (v.id) await api.saveVersion(v.id, a);
        else {
          article.id = await api.createArticle({ ...a, password: article.password });
          const made = await api.getArticle(article.id);
          v.id = made.versions[0].id;
          if (!config.demo) history.replaceState(null, '', `#/${article.id}/write`);
        }
        status.textContent = 'Saved';
      } catch (e) {
        dirty = true;
        status.textContent = e.message === 'version_locked' ? 'Not saved: this version now has readers. Reload to start a new one.' : e.message === 'signed_out' ? 'Not saved: you’ve been signed out. Sign in in another tab, then edit again.' : 'Not saved. Retrying…';
        if (!['version_locked', 'signed_out'].includes(e.message)) timer = setTimeout(() => save().catch(() => {}), 4000);
      } finally { busy = null; }
    })();
    await busy;
    if (dirty) throw new Error('unsaved');
  };
  const changed = () => { dirty = true; tally(); crumb.textContent = title.value.trim() || 'Untitled'; clearTimeout(timer); timer = setTimeout(() => save().catch(() => {}), 900); };

  // What came in, and what was tidied on the way. Only speaks up when there's something to check.
  const pasted = (res, wasEmpty) => {
    if (!res.blocks.length && !res.title) { toast('There was no text to paste.'); return []; }
    let { blocks } = res;
    const lead = [];
    if (res.title) { if (wasEmpty && !title.value.trim()) { title.value = res.title; grow(title); } else lead.push({ id: newId(), type: 'h1', runs: [{ t: res.title }] }); }
    if (res.standfirst) { if (wasEmpty && !stand.value.trim()) { stand.value = res.standfirst; grow(stand); } else lead.push({ id: newId(), type: 'p', runs: [{ t: res.standfirst }] }); }
    blocks = [...lead, ...blocks];
    const bits = [];
    if (res.plain && blocks.length > 1) bits.push('This arrived as plain text, so any bold, italics and links were already gone.');
    if (res.strays) bits.push(`${plural(res.strays, 'long paragraph')} ${res.strays === 1 ? 'was' : 'were'} styled as ${res.strays === 1 ? 'a heading' : 'headings'}, so ${res.strays === 1 ? 'it’s' : 'they’re'} now body text.`);
    if (res.guessed) bits.push(`${plural(res.guessed, 'short line')} looked like ${res.guessed === 1 ? 'a heading' : 'headings'} and ${res.guessed === 1 ? 'is' : 'are'} now H2.`);
    if (res.images) bits.push(`${plural(res.images, 'image')} left out, because only text comes across.`);
    if (bits.length) say(bits.join(' '), h('button.btn', { type: 'button', onclick: () => { ed.undo(); hush(); } }, 'Undo paste'), h('button.btn', { type: 'button', onclick: hush }, 'OK'));
    else hush();
    if (!blocks.length) changed();
    return blocks;
  };

  const tools = [];
  const ed = createEditor({ element: surface, blocks: v.blocks, label: 'Article text', parse: readPaste, onPaste: pasted, onChange: changed, onState: () => tools.forEach((t) => t.sync()) });

  const tool = (face, name, act, on, can) => {
    const el = h('button.tool', { type: 'button', title: name, 'aria-label': name.replace(/ \(.*/, ''), onmousedown: (e) => e.preventDefault(), onclick: act }, face);
    tools.push({ sync: () => { if (on) el.setAttribute('aria-pressed', String(!!on())); if (can) el.disabled = !can(); } });
    return el;
  };
  const pic = (k) => icon(EDIT_ICONS[k]);
  const url = h('input.input', { id: 'link-url', type: 'text', inputmode: 'url', placeholder: 'https://', autocapitalize: 'none', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Link address' });
  const linkRow = h('form.linkrow', {
    hidden: true, onkeydown: (e) => { if (e.key === 'Escape') { linkRow.hidden = true; ed.focus(); } },
    onsubmit: (e) => {
      e.preventDefault();
      const typed = url.value.trim();
      try {
        const u = new URL(/^[a-z]+:/i.test(typed) ? typed : 'https://' + typed);
        if (!/^https?:$/.test(u.protocol) || !u.hostname.includes('.')) throw 0;
        ed.setLink(u.href);
        linkRow.hidden = true;
      } catch { toast('That doesn’t look like a web address.'); }
    },
  }, url, h('button.btn.primary', { type: 'submit' }, 'Apply'), h('button.btn', { type: 'button', onclick: () => { ed.setLink(null); linkRow.hidden = true; } }, 'Remove'));
  const openLink = () => {
    if (!linkRow.hidden) { linkRow.hidden = true; return; }
    if (!ed.hasSelection() && !ed.linkHref()) return toast('Select the words to link first.');
    url.value = ed.linkHref();
    linkRow.hidden = false;
    url.focus();
  };
  const gap = () => h('i.sep', { 'aria-hidden': 'true' });
  const bar = h('div.tools', { role: 'toolbar', 'aria-label': 'Formatting' },
    tool('Body', `Body text (${keys('Alt+0')})`, ed.body, () => ed.is('paragraph') && !ed.is('listItem') && !ed.is('blockquote')),
    [1, 2, 3].map((n) => tool(`H${n}`, `Heading ${n} (${keys('Alt+' + n)})`, () => ed.heading(n), () => ed.is('heading', { level: n }))), gap(),
    tool(h('b', {}, 'B'), `Bold (${keys('B')})`, ed.bold, () => ed.is('bold')), tool(h('i', {}, 'I'), `Italic (${keys('I')})`, ed.italic, () => ed.is('italic')),
    tool(h('u', {}, 'U'), `Underline (${keys('U')})`, ed.underline, () => ed.is('underline')), tool(h('s', {}, 'S'), `Strikethrough (${keys('Shift+S')})`, ed.strike, () => ed.is('strike')),
    tool(pic('link'), 'Link', openLink, () => ed.is('link')), gap(),
    tool(pic('bullets'), `Bulleted list (${keys('Shift+8')})`, ed.bullets, () => ed.is('bulletList')), tool(pic('numbers'), `Numbered list (${keys('Shift+7')})`, ed.numbers, () => ed.is('orderedList')),
    tool(pic('quote'), `Quote (${keys('Shift+B')})`, ed.quote, () => ed.is('blockquote')), tool(pic('rule'), 'Section break', ed.rule), tool(pic('clear'), 'Clear formatting', ed.clear), gap(),
    tool(pic('undo'), `Undo (${keys('Z')})`, ed.undo, null, () => ed.can('undo')), tool(pic('redo'), `Redo (${keys('Shift+Z')})`, ed.redo, null, () => ed.can('redo')));

  for (const t of [title, stand]) {
    t.addEventListener('input', () => { t.value = t.value.replace(/\n/g, ' '); grow(t); changed(); });
    t.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); if (t === title) stand.focus(); else ed.focus(); } });
  }
  leave = async () => { try { await save(); } finally { saveNow = null; ed.destroy(); } };
  saveNow = save;
  unsaved = () => (dirty || !!busy) && surface.isConnected && !config.demo;

  page(h('div.toolbar', {}, bar, linkRow, note), h('div.row.counts', {}, count, h('span.grow'), status),
    h('div.editor', {}, title, stand, surface),
    h('div.foot', {}, article.id && h('button.link.danger', { type: 'button', onclick: (e) => confirmDelete(e.target, article) }, 'Delete article')));
  [title, stand].forEach(grow);
  tools.forEach((t) => t.sync());
  tally();
  const strays = v.blocks.filter(isStrayHeading).map((b) => b.id);
  if (strays.length) say(`${plural(strays.length, 'long paragraph')} ${strays.length === 1 ? 'is set as a heading' : 'are set as headings'}. That usually happens when Google Docs text is pasted in, and it splits up the results in odd places.`,
    h('button.btn.primary', { type: 'button', onclick: () => { ed.toBody(strays); hush(); toast('Fixed. Undo brings them back.'); } }, 'Make body text'), h('button.btn', { type: 'button', onclick: hush }, 'Leave as is'));
  if (!v.title && !v.blocks.length) ed.focus();
}

function confirmDelete(btn, article) {
  btn.replaceWith(h('div.row.wrap', {}, h('span', {}, 'Delete the draft, every link and all results? This can’t be undone.'),
    h('button.btn.red', { type: 'button', async onclick() { leave = saveNow = null; try { await api.deleteArticle(article.id); go({}); toast('Article deleted'); } catch { toast('That didn’t delete. Try again.'); } } }, 'Delete'),
    h('button.btn', { type: 'button', onclick: () => draw({ id: article.id, tab: 'write' }) }, 'Cancel')));
}

function previewTab({ v, page }) {
  const small = matchMedia('(max-width: 700px)').matches;
  let size = 'phone', step = 'article';
  const frame = h('div.frame'), sizes = h('div.seg', { role: 'group', 'aria-label': 'Screen size' }), steps = h('div.seg', { role: 'group', 'aria-label': 'Screen' });
  const render = () => {
    const seg = (el, opts, val, set) => el.replaceChildren(...opts.map(([k, n]) => h('button', { type: 'button', 'aria-pressed': String(k === val), onclick: () => { set(k); render(); } }, n)));
    seg(sizes, [['phone', 'Phone'], ['desktop', 'Desktop']], size, (k) => { size = k; });
    seg(steps, [['password', 'Password'], ['article', 'Article']], step, (k) => { step = k; });
    frame.className = `frame ${small ? 'full' : size}`;
    const scroller = h('div.scroller', { tabindex: 0 });
    frame.replaceChildren(scroller);
    if (step === 'password') scroller.append(passwordScreen({ onOpen: async () => { step = 'article'; render(); } }));
    else {
      const s = articleScreen({ article: { ...v, reader: 'a reader', times: {}, ended: null, last_block: null }, scroller, preview: true, stop: async () => true, undo: async () => true });
      s.classList.add('contained');
      frame.replaceChildren(s);
      // In a frame, only the article scrolls; the button and sheet stay put.
      const place = () => { const art = s.querySelector(':scope > article, :scope > .gate'); if (art && art.parentElement !== scroller) { scroller.replaceChildren(art); s.prepend(scroller); } };
      place();
      new MutationObserver(place).observe(s, { childList: true });
    }
  };
  page(h('div.row.wrap.bar-top', {}, !small && sizes, steps, h('span.grow'), h('span.small.muted', {}, 'Nothing you do here is recorded.')), frame);
  render();
}

function readersTab({ article, v, readers, page, again }) {
  const link = (r) => `${location.origin}${location.pathname}?r=${r.token}`;
  const names = h('input.input', { id: 'names', placeholder: 'Names, separated by commas', autocomplete: 'off', 'aria-label': 'Reader names' });
  const pw = h('input.input.pw', { id: 'password', value: article.password, maxlength: 100, autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', 'aria-label': 'Password',
    async onchange(e) {
      const val = e.target.value.trim();
      if (val.length < 6) { e.target.value = article.password; return toast('Use at least 6 characters.'); }
      try { await api.setPassword(article.id, val); article.password = val; toast('Password changed'); } catch { e.target.value = article.password; toast('That didn’t save. Try again.'); }
    } });
  const state = new Map(analyse(v, readers).people.map((p) => [p.id, p.state]));
  const closed = (r) => r.revoked_at || new Date(r.expires_at) < new Date();
  page(
    h('section.pair', {}, h('div', {}, h('label', { for: 'password' }, 'Password for every reader'), h('div.row', {}, pw, h('button.btn', { type: 'button', onclick: () => copy(article.password, 'Password copied') }, 'Copy')),
      h('p.small.muted', {}, 'Send it separately from the link.')),
    h('form', { async onsubmit(e) {
      e.preventDefault();
      const list = names.value.split(/[,\n]/).map((s) => s.trim()).filter(Boolean);
      if (!list.length) return names.focus();
      try { await api.addReaders(v.id, list); await again(); document.getElementById('names')?.focus(); } catch { toast('Those readers weren’t added. Try again.'); }
    } }, h('label', { for: 'names' }, 'Add readers'), h('div.row', {}, names, h('button.btn.primary', { type: 'submit' }, 'Add')),
    h('p.small.muted', {}, readers.length ? 'Each person gets their own link.' : `Each person gets their own link. Adding the first one fixes the text of version ${v.number}.`))),
    readers.length > 0 && h('div.list', {}, readers.map((r) => h('div.reader', {},
      h('span.reader-name', {}, r.name),
      h('span.muted.reader-state', {}, closed(r) ? (r.revoked_at ? 'Link off' : 'Link expired') : STATE[state.get(r.id)] + (r.last_seen_at ? `, ${when(r.last_seen_at)}` : '')),
      h('span.reader-acts', {},
        h('button.link.muted', { type: 'button', async onclick() { try { await api.setReaderActive(r.id, !!closed(r)); await again(); } catch { toast('That didn’t save. Try again.'); } } }, closed(r) ? 'Turn on' : 'Turn off'),
        !closed(r) && (config.demo ? !['stopped', 'finished'].includes(state.get(r.id)) && h('button.btn', { type: 'button', onclick: () => readerPage(r.id, () => draw({ id: article.id, tab: 'results', version: v.id })) }, 'Open as them')
          : h('button.btn', { type: 'button', onclick: () => copy(link(r), `${r.name}’s link copied`) }, 'Copy link')))))),
    readers.length > 0 && h('p.small.muted', {}, 'Links stop working after 14 days.'));
}

/* ------------------------------------------------------------ start */

// A splash with a form in it, for signing in and for choosing a password.
function accountPage({ title, lead, fields, action, submit, foot }) {
  const err = h('p.error', { role: 'alert' }), btn = h('button.btn.primary.wide', { type: 'submit' }, action);
  const said = {
    wrong_login: "That username and password don't match. Try again.",
    locked: 'Too many wrong tries. Wait 15 minutes, then try again.',
    setup_closed: 'This setup link has been used or has expired. Ask for a new one.',
    password_length: 'Use at least 10 characters.',
  };
  app.replaceChildren(h('main.gate.splash', {}, h('form', {
    async onsubmit(e) {
      e.preventDefault();
      btn.disabled = true;
      err.textContent = '';
      glub();
      try {
        const res = await submit(e.target);
        if (res?.error) err.textContent = said[res.error] || said.wrong_login;
        else { history.replaceState(null, '', '/'); return boot(); }
      } catch (x) { err.textContent = x.message === 'not_ready' ? 'Bounce isn’t connected to its database yet.' : "Couldn't reach the server. Check your connection and try again."; }
      btn.disabled = false;
    },
  }, bigBall(), h('h1', {}, title), h('p.muted', {}, lead), fields, err, btn, foot)));
  app.querySelector('input:not([readonly])')?.focus();
}
const plain = { autocapitalize: 'none', autocorrect: 'off', spellcheck: 'false', required: true };

function signInPage() {
  accountPage({
    title: 'Bounce', lead: 'Find out where readers bounce, before you publish.', action: 'Sign in',
    fields: [h('label', { for: 'user' }, 'Username'), h('input.input', { id: 'user', name: 'username', autocomplete: 'username', ...plain }),
      h('label', { for: 'pass' }, 'Password'), h('input.input', { id: 'pass', name: 'password', type: 'password', autocomplete: 'current-password', ...plain })],
    submit: (f) => api.signIn(f.username.value, f.password.value),
    // People who came from the landing page land on /login. A writer's own device skips it and never sees that link.
    foot: location.pathname === '/login' ? h('a.small.muted', { href: '/home#waitlist' }, 'No login yet? Join the waitlist') : h('a.small.muted', { href: '/?demo=1' }, 'Just looking? Try the demo'),
  });
}

async function setupPage(code) {
  const who = await api.setupInfo(code);
  if (who.error) return app.replaceChildren(h('main.gate.splash', {}, h('div', {}, bigBall(), h('h1', {}, 'This link is out of bounce'), h('p.muted', {}, 'It has been used already, or it’s more than a week old. Ask for a new one.'), h('a.btn', { href: '/login' }, 'Go to sign in'))));
  accountPage({
    title: `Hello, ${who.username}`, lead: 'Choose a password and you’re in. This link only works once.', action: 'Save and sign in',
    fields: [h('label', { for: 'user' }, 'Username'), h('input.input', { id: 'user', name: 'username', autocomplete: 'username', readonly: true, value: who.username }),
      h('label', { for: 'pass' }, 'New password'), h('input.input', { id: 'pass', name: 'password', type: 'password', autocomplete: 'new-password', minlength: 10, ...plain }),
      h('label.check', { for: 'peek' }, h('input', { id: 'peek', type: 'checkbox', onchange: (e) => { document.getElementById('pass').type = e.target.checked ? 'text' : 'password'; } }), 'Show it'),
      h('p.small.muted', {}, 'At least 10 characters. Don’t reuse one from somewhere else.')],
    submit: (f) => api.finishSetup(code, f.password.value),
  });
}

async function boot() {
  const query = new URLSearchParams(location.search);
  if (!config.demo && query.get('r')) return readerPage(query.get('r'));
  if (!config.demo && query.get('s')) return reportPage(query.get('s'));
  try {
    if (!config.demo && query.get('setup')) return await setupPage(query.get('setup'));
    me = await api.whoami();
    if (!me) return signInPage();
    if (!config.demo && location.pathname !== '/') history.replaceState(null, '', '/' + location.hash);
    draw(config.demo ? {} : fromUrl());
  } catch (e) { app.replaceChildren(h('main.gate', {}, problem(e, boot))); }
}
window.addEventListener('popstate', async () => { if (config.demo || /[?&][rs]=/.test(location.search)) return; try { await leave?.(); } catch { /* shown */ } leave = null; draw(fromUrl()); });
window.addEventListener('beforeunload', (e) => { if (unsaved()) e.preventDefault(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) saveNow?.().catch(() => {}); });
boot();
