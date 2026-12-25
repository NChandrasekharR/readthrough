// The writing surface: TipTap, with our flat blocks going in and coming out. Built into public/vendor-editor.js by `npm run editor`.
import { Editor, Extension } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { Blockquote } from '@tiptap/extension-blockquote';
import { ListItem } from '@tiptap/extension-list-item';
import { Plugin, Selection } from '@tiptap/pm/state';
import { Fragment, Slice } from '@tiptap/pm/model';
import { grouped, isHeading, kind, nest, newId, tidyRuns } from '../public/blocks.js';

/* blocks to editor */
const MARK = { b: 'bold', i: 'italic', u: 'underline', s: 'strike' };
const inline = (runs) => runs.flatMap((r) => r.t.split('\n').flatMap((text, i) => [
  i ? { type: 'hardBreak' } : null,
  text ? { type: 'text', text, marks: [...Object.keys(MARK).filter((m) => r[m]).map((m) => ({ type: MARK[m] })), ...(r.a ? [{ type: 'link', attrs: { href: r.a } }] : [])] } : null,
])).filter(Boolean);
const para = (b) => ({ type: 'paragraph', attrs: { id: b.id }, content: inline(b.runs) });
const toDoc = (blocks) => {
  const content = grouped(blocks, {
    one: (b) => (b.type === 'hr' ? { type: 'horizontalRule', attrs: { id: b.id } } : isHeading(b) ? { type: 'heading', attrs: { id: b.id, level: +kind(b)[1] }, content: inline(b.runs) } : para(b)),
    list: (run) => nest(run, { list: (ol, kids) => ({ type: ol ? 'orderedList' : 'bulletList', content: kids }), item: (b, subs) => ({ type: 'listItem', content: [para(b), ...subs] }) }),
    quote: (run) => ({ type: 'blockquote', content: run.map(para) }),
  });
  return { type: 'doc', content: content.length ? content : [{ type: 'paragraph' }] };
};

/* editor to blocks */
const NAME = Object.fromEntries(Object.entries(MARK).map(([k, v]) => [v, k]));
function fromDoc(doc) {
  const out = [];
  const add = (node, type, more) => {
    const runs = [];
    node.forEach((n) => {
      if (n.type.name === 'hardBreak') { runs.push({ t: '\n' }); return; }
      const r = { t: n.text || '' };
      for (const m of n.marks) { if (m.type.name === 'link') r.a = m.attrs.href; else if (NAME[m.type.name]) r[NAME[m.type.name]] = 1; }
      runs.push(r);
    });
    const tidy = tidyRuns(runs);
    if (tidy.length) { tidy[0].t = tidy[0].t.replace(/^\s+/, ''); tidy[tidy.length - 1].t = tidy[tidy.length - 1].t.replace(/\s+$/, ''); }
    const kept = tidy.filter((r) => r.t);
    if (kept.length) out.push({ id: node.attrs.id || newId(), type, runs: kept, ...more });
  };
  const list = (node, d) => node.forEach((item) => item.forEach((n) => (n.type.name === 'paragraph'
    ? add(n, 'li', { ...(node.type.name === 'orderedList' && { ol: 1 }), ...(d && { d }) }) : list(n, d + 1))));
  doc.forEach((n) => {
    const t = n.type.name;
    if (t === 'heading') add(n, 'h' + n.attrs.level);
    else if (t === 'paragraph') add(n, 'p');
    else if (t === 'blockquote') n.forEach((p) => add(p, 'q'));
    else if (t === 'horizontalRule') out.push({ id: n.attrs.id || newId(), type: 'hr', runs: [] });
    else list(n, 0);
  });
  return out;
}

// Every paragraph keeps its id through edits, so versions can be compared. New and copied ones get a fresh id.
const KEYED = ['paragraph', 'heading', 'horizontalRule'];
const Ids = Extension.create({
  name: 'ids',
  addGlobalAttributes: () => [{ types: KEYED, attributes: { id: { default: null, keepOnSplit: false, parseHTML: (e) => e.getAttribute('data-id'), renderHTML: (a) => (a.id ? { 'data-id': a.id } : {}) } } }],
  addProseMirrorPlugins: () => [new Plugin({
    appendTransaction(trs, _, state) {
      if (!trs.some((t) => t.docChanged)) return null;
      const seen = new Set(), tr = state.tr;
      state.doc.descendants((n, pos) => {
        if (!KEYED.includes(n.type.name)) return;
        if (!n.attrs.id || seen.has(n.attrs.id)) tr.setNodeAttribute(pos, 'id', newId()); else seen.add(n.attrs.id);
      });
      return tr.docChanged ? tr.setMeta('addToHistory', false) : null;
    },
  })],
});

export function createEditor({ element, blocks, label, parse, onPaste, onChange, onState }) {
  const editor = new Editor({
    element, injectCSS: false, content: toDoc(blocks),
    extensions: [
      StarterKit.configure({ heading: { levels: [1, 2, 3] }, blockquote: false, listItem: false, code: false, codeBlock: false, gapcursor: false, dropcursor: false, trailingNode: false,
        link: { openOnClick: false, autolink: true, defaultProtocol: 'https', protocols: ['http', 'https'], HTMLAttributes: { rel: 'noopener noreferrer', target: null } } }),
      Blockquote.extend({ content: 'paragraph+' }), ListItem.extend({ content: 'paragraph (bulletList | orderedList)*' }), Ids,
    ],
    editorProps: {
      attributes: { class: 'prose edit', role: 'textbox', 'aria-multiline': 'true', 'aria-label': label },
      // Our own parser reads pastes from elsewhere, so the editor's doesn't need to.
      transformPastedHTML: (html) => (html.includes('data-pm-slice') ? html : ''),
      handleDrop: (_, e, __, moved) => { if (!moved) e.preventDefault(); return !moved; },
      handlePaste(view, event) {
        if (event.clipboardData.getData('text/html').includes('data-pm-slice')) return false; // copied from this editor
        const wasEmpty = editor.isEmpty, res = onPaste(parse(event.clipboardData), wasEmpty);
        if (!res.length) return true;
        const doc = editor.schema.nodeFromJSON(toDoc(res));
        const tr = view.state.tr;
        if (wasEmpty) { tr.replaceWith(0, view.state.doc.content.size, doc.content); tr.setSelection(Selection.atStart(tr.doc)); } else tr.replaceSelection(Slice.maxOpen(Fragment.from(doc.content))).scrollIntoView();
        view.dispatch(tr.setMeta('paste', true));
        return true;
      },
    },
    onUpdate: () => onChange(),
    onTransaction: () => onState?.(),
  });
  const run = (f) => f(editor.chain().focus()).run();
  return {
    blocks: () => fromDoc(editor.state.doc),
    isEmpty: () => editor.isEmpty,
    focus: () => editor.commands.focus('start'),
    destroy: () => editor.destroy(),
    is: (name, attrs) => editor.isActive(name, attrs),
    can: (what) => editor.can()[what](),
    hasSelection: () => !editor.state.selection.empty,
    linkHref: () => editor.getAttributes('link').href || '',
    // Leaves the cursor after the link, so typing on doesn't replace the linked words.
    setLink: (href) => run((c) => (href ? c.extendMarkRange('link').setLink({ href }) : c.extendMarkRange('link').unsetLink())
      .command(({ tr }) => { tr.setSelection(Selection.near(tr.doc.resolve(tr.selection.to), -1)); return true; })),
    // Changes the type of particular paragraphs in one undoable step.
    toBody(ids) {
      const { state, view } = editor, tr = state.tr, p = state.schema.nodes.paragraph;
      state.doc.descendants((n, pos) => { if (n.type.name === 'heading' && ids.includes(n.attrs.id)) tr.setNodeMarkup(pos, p, { id: n.attrs.id }); });
      view.dispatch(tr);
    },
    body: () => run((c) => c.clearNodes()),
    heading: (level) => run((c) => c.toggleHeading({ level })),
    bold: () => run((c) => c.toggleBold()), italic: () => run((c) => c.toggleItalic()), underline: () => run((c) => c.toggleUnderline()), strike: () => run((c) => c.toggleStrike()),
    bullets: () => run((c) => c.toggleBulletList()), numbers: () => run((c) => c.toggleOrderedList()), quote: () => run((c) => c.toggleBlockquote()),
    rule: () => run((c) => c.setHorizontalRule()), clear: () => run((c) => c.unsetAllMarks().clearNodes()),
    undo: () => run((c) => c.undo()), redo: () => run((c) => c.redo()),
  };
}
