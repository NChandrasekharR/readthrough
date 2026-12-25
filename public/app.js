import { config } from './config.js';
import { live } from './api.js';
import { demo } from './demo.js';
import { h, copy, toast, plural } from './dom.js';
import { ball, bigBall, glub, hop } from './ball.js';
import { readBlocks, readPaste, renderBlocks, wordsIn, isText } from './blocks.js';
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

let me = null, leave = null, unsaved = () => false;
const go = async (route) => {
  try { await leave?.(); } catch { /* the save message already says so */ }
  leave = null;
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
  const to = (t, ver = v.id) => go({ id: article.id || 'new', tab: t, version: ver });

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

function writeTab({ article, v, page, crumb }) {
  const status = h('span.small.muted', { role: 'status' }), count = h('span.small.muted');
  const title = h('textarea.t-title', { id: 'title', rows: 1, placeholder: 'Title', maxlength: 300, 'aria-label': 'Title', value: v.title });
  const stand = h('textarea.t-stand', { id: 'standfirst', rows: 1, placeholder: 'Standfirst (optional)', maxlength: 1000, 'aria-label': 'Standfirst', value: v.standfirst });
  const body = h('div.prose.edit', { contenteditable: 'true', role: 'textbox', 'aria-multiline': 'true', 'aria-label': 'Article text',
    'data-empty': 'Paste the article here. Headings, bold, italics, quotes and links come across from Google Docs.' }, renderBlocks(v.blocks));

  const grow = (t) => { t.style.height = 'auto'; t.style.height = t.scrollHeight + 'px'; };
  const read = () => ({ title: title.value.trim(), standfirst: stand.value.trim(), blocks: readBlocks(body).blocks });
  const tally = () => {
    const { blocks } = readBlocks(body), n = blocks.reduce((s, b) => s + wordsIn(b), 0), secs = blocks.filter((b) => !isText(b)).length;
    count.textContent = n ? `${n.toLocaleString()} words, ${plural(secs, 'heading')}` : '';
    body.classList.toggle('is-empty', !body.textContent.trim());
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
        status.textContent = e.message === 'version_locked' ? 'Not saved: this version now has readers. Reload to start a new one.' : 'Not saved. Retrying…';
        if (e.message !== 'version_locked') timer = setTimeout(save, 4000);
        throw e;
      } finally { busy = null; }
    })();
    await busy.catch(() => {});
    if (dirty) throw new Error('unsaved');
  };
  const changed = () => { dirty = true; tally(); crumb.textContent = title.value.trim() || 'Untitled'; clearTimeout(timer); timer = setTimeout(() => save().catch(() => {}), 900); };
  leave = save;
  unsaved = () => (dirty || !!busy) && body.isConnected && !config.demo;

  for (const t of [title, stand]) {
    t.addEventListener('input', () => { t.value = t.value.replace(/\n/g, ' '); grow(t); changed(); });
    t.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); (t === title ? stand : body).focus(); } });
  }
  body.addEventListener('input', changed);
  body.addEventListener('paste', (e) => {
    e.preventDefault();
    const { blocks, images } = readPaste(e.clipboardData);
    if (!blocks.length) return toast('There was no text to paste.');
    const empty = !body.textContent.trim();
    if (empty && !title.value.trim() && blocks.length > 1 && blocks[0].type === 'h') { title.value = blocks.shift().runs[0].t; grow(title); }
    if (blocks.length === 1 && blocks[0].type === 'p' && !empty) document.execCommand('insertText', false, blocks[0].runs.map((r) => r.t).join(''));
    else if (empty) body.replaceChildren(...renderBlocks(blocks));
    else {
      const box = h('div', {}, renderBlocks(blocks));
      document.execCommand('insertHTML', false, box.innerHTML);
    }
    if (images) toast(`${plural(images, 'image')} left out. Only text comes across.`);
    changed();
  });
  body.addEventListener('drop', (e) => e.preventDefault());

  const cmd = (label, name, ...args) => h('button.tool', { type: 'button', title: name, 'aria-label': name, onmousedown: (e) => e.preventDefault(), onclick: () => { body.focus(); args[0](); changed(); } }, label);
  const block = (tag) => () => {
    const at = getSelection().anchorNode, inside = (at?.nodeType === 1 ? at : at?.parentElement)?.closest(tag);
    document.execCommand('formatBlock', false, inside && body.contains(inside) ? 'p' : tag);
  };
  document.execCommand('defaultParagraphSeparator', false, 'p');
  page(h('div.toolbar', {}, cmd('Heading', 'Heading', block('h2')), cmd('Quote', 'Quote', block('blockquote')),
    cmd(h('b', {}, 'B'), 'Bold', () => document.execCommand('bold')), cmd(h('i', {}, 'I'), 'Italic', () => document.execCommand('italic')),
    h('span.grow'), count, status),
  h('div.editor', {}, title, stand, body),
  h('div.foot', {}, article.id && h('button.link.danger', { type: 'button', onclick: (e) => confirmDelete(e.target, article) }, 'Delete article')));
  [title, stand].forEach(grow);
  tally();
  if (!v.title && !v.blocks.length) body.focus();
}

function confirmDelete(btn, article) {
  btn.replaceWith(h('div.row.wrap', {}, h('span', {}, 'Delete the draft, every link and all results? This can’t be undone.'),
    h('button.btn.red', { type: 'button', async onclick() { leave = null; try { await api.deleteArticle(article.id); go({}); toast('Article deleted'); } catch { toast('That didn’t delete. Try again.'); } } }, 'Delete'),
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
        else { history.replaceState(null, '', location.pathname); return boot(); }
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
    foot: h('a.small.muted', { href: '?demo' }, 'Just looking? Try the demo'),
  });
}

async function setupPage(code) {
  const who = await api.setupInfo(code);
  if (who.error) return app.replaceChildren(h('main.gate.splash', {}, h('div', {}, bigBall(), h('h1', {}, 'This link is out of bounce'), h('p.muted', {}, 'It has been used already, or it’s more than a week old. Ask for a new one.'), h('a.btn', { href: location.pathname }, 'Go to sign in'))));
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
    draw(config.demo ? {} : fromUrl());
  } catch (e) { app.replaceChildren(h('main.gate', {}, problem(e, boot))); }
}
window.addEventListener('popstate', async () => { if (config.demo || /[?&][rs]=/.test(location.search)) return; try { await leave?.(); } catch { /* shown */ } leave = null; draw(fromUrl()); });
window.addEventListener('beforeunload', (e) => { if (unsaved()) e.preventDefault(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) leave?.().catch(() => {}); });
boot();
