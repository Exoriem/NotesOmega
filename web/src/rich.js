// Edytor notatek (Tiptap / ProseMirror).
import { Editor, Node, Extension, InputRule, mergeAttributes, getSchema } from '@tiptap/core';
import { Plugin, PluginKey, Selection, TextSelection, NodeSelection } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { Fragment, Slice } from '@tiptap/pm/model';
import { closeHistory } from '@tiptap/pm/history';
import { StarterKit } from '@tiptap/starter-kit';
import { TextStyle, Color, FontFamily, FontSize } from '@tiptap/extension-text-style';
import { Highlight } from '@tiptap/extension-highlight';
import { TextAlign } from '@tiptap/extension-text-align';
import { TableKit } from '@tiptap/extension-table';
import { TaskList, TaskItem } from '@tiptap/extension-list';
import { Subscript } from '@tiptap/extension-subscript';
import { Superscript } from '@tiptap/extension-superscript';
import { CodeBlockLowlight } from '@tiptap/extension-code-block-lowlight';
import { Placeholder } from '@tiptap/extensions';
import { call, callFiles } from './host.js';
import { h, ext, bytes, fold, debounce, IMG, AUDIO, VIDEO, TEXT, RISKY } from './util.js';
import { icon, menu, toast, confirmBox, dialog, promptBox } from './ui.js';
import { t, lang } from './i18n.js';
import { lowlight, LANGS, normLang, langLabel, detect } from './lang.js';
import { S, saveSettings } from './store.js';
import { Objects, fileIcon, unload } from './objects.js';

export const FILES = 'https://files.notesomega.example/';
let openAsTab = () => {};
export const setOpenAsTab = f => { openAsTab = f; };

/* ---------- działania na załącznikach ---------- */
const fail = e => toast(e.message);
export const saveAtt = (src, name) => call('att.export', src, name || '').then(r => r && toast(t('exported')), fail);
export async function openAtt(src, name) {
  if (RISKY.test(ext(name)) && !await confirmBox(t('riskyQ', { n: name }), t('run'), true)) return;
  call('att.open', src).catch(fail);
}
export function lightbox(src, name) {
  const film = VIDEO.test(ext(name)) && h('video', { src, controls: true, autoplay: true });
  dialog('lightbox', close => [h('div.lb-bar', null, h('span', null, name), h('button.ib', { onclick: () => saveAtt(src, name), title: t('saveAs') }, icon('export')), h('button.ib', { onclick: () => close(), title: t('close') }, icon('x'))),
    ext(name) === 'pdf' ? h('iframe', { src }) : film ? h('div.lb-img', null, film) : h('div.lb-img', { onclick: () => close() }, h('img', { src, alt: name, onclick: e => { e.stopPropagation(); e.target.classList.toggle('full'); } }))], () => film && unload(film));
}

/* ---------- obrazki i pliki ---------- */
const act = {
  open: o => { const e = ext(o.name); return TEXT.test(e) ? call('att.path', o.src).then(openAsTab, fail) : e === 'pdf' || IMG.test(e) || VIDEO.test(e) ? lightbox(o.src, o.name) : openAtt(o.src, o.name); },
  lightbox, save: saveAtt, external: openAtt,
};
const Doc = Node.create({ name: 'doc', topNode: true, content: 'block+', addAttributes: () => ({ objects: { default: null, rendered: false } }) });
// Węzły w tekście istnieją tylko przejściowo: starsze notatki, import i wklejone strony. Objects.adopt() zamienia je na swobodne.
const ImageNode = Node.create({
  name: 'image', group: 'block', atom: true,
  addAttributes() {
    const css = (k, f) => ({ default: null, parseHTML: f, renderHTML: a => a[k] ? { ['data-' + k]: a[k] } : {} });
    return { src: { default: null }, alt: { default: null }, name: css('name', e => e.dataset.name || null), width: css('width', e => +e.dataset.width || null), align: css('align', e => e.dataset.align || null) };
  },
  parseHTML: () => [{ tag: 'img[src]' }], renderHTML: ({ HTMLAttributes }) => ['img', HTMLAttributes],
  addNodeView: () => ({ node: { attrs: a } }) => { const local = a.src?.startsWith(FILES); return { dom: h('img.inl' + (/^f[lr]$/.test(a.align) ? '.' + a.align : ''), { 'data-in': local ? '1' : null, src: local ? a.src : null, alt: a.alt || a.name || '', style: a.width ? { width: a.width + '%' } : null }) }; },
});
const FileNode = Node.create({
  name: 'file', group: 'block', atom: true,
  addAttributes: () => ({ src: { default: null, parseHTML: e => e.dataset.src, renderHTML: a => ({ 'data-src': a.src }) }, name: { default: '', parseHTML: e => e.dataset.name, renderHTML: a => ({ 'data-name': a.name }) }, size: { default: 0, parseHTML: e => +e.dataset.size || 0, renderHTML: a => ({ 'data-size': a.size }) } }),
  parseHTML: () => [{ tag: 'div[data-file]' }], renderHTML: ({ node, HTMLAttributes }) => ['div', mergeAttributes({ 'data-file': '' }, HTMLAttributes), node.attrs.name],
  addNodeView: () => ({ node: { attrs: a } }) => ({ dom: h('div.file-card', null, icon(fileIcon(ext(a.name)), 22), h('b', null, a.name)) }),
});

/* ---------- blok kodu ---------- */
export const langItems = (cur, pick) => [{ label: t('autoLang'), checked: !cur, action: () => pick(null) }, { label: t('plain'), checked: cur === 'plaintext', action: () => pick('plaintext') }, '-', ...Object.entries(LANGS).map(([id, [l]]) => ({ label: l, alias: id, checked: cur === id, action: () => pick(id) }))];
/** Zaznaczone linijki: bloki tekstu, których dotyka zaznaczenie. */
function linesIn(doc, { from, to }) {
  const out = []; doc.nodesBetween(from, to, (n, pos) => { if (!n.isTextblock) return true; if (!out.length || to > pos + 1 || from === to) out.push({ n, pos }); return false; }); return out;
}
/** Wszystkie zaznaczone linijki trafiają do jednego bloku kodu; z listy znikają tylko zaznaczone punkty. */
function toCode(tr, type, attrs) {
  const doc = tr.doc, ls = linesIn(doc, tr.selection); if (!ls.length) return false;
  const $a = doc.resolve(ls[0].pos + 1), $z = doc.resolve(ls.at(-1).pos + 1), end = ls.at(-1).pos + ls.at(-1).n.nodeSize;
  let d = Math.min($a.sharedDepth($z.pos), $a.depth - 1); while (d > 0 && !$a.node(d).canReplaceWith($a.index(d), $z.index(d) + 1, type)) d--;
  for (const $p of [$a, $z]) for (let k = d + 1; k < $p.depth; k++) if ($p.node(k).type.spec.tableRole) return false; // kilka komórek tabeli zostaje po staremu
  /** Kopia węzła bez zaznaczonych linijek; null, gdy nic nie zostało. */
  const rest = (n, pos, keep) => {
    if (n.isTextblock || n.isLeaf) return keep(pos, pos + n.nodeSize) ? n : null;
    const kids = []; let first = -1; n.forEach((c, off, i) => { const x = rest(c, pos + 1 + off, keep); if (x) { if (first < 0) first = i; kids.push(x); } });
    return kids.length ? n.type.createAndFill(n.type.name === 'orderedList' ? { ...n.attrs, start: (n.attrs.start || 1) + first } : n.attrs, kids) : null;
  };
  const A = $a.posAtIndex($a.index(d), d), Z = $z.posAtIndex($z.index(d) + 1, d), text = ls.map(({ n }) => n.textBetween(0, n.content.size, null, x => x.type.name === 'hardBreak' ? '\n' : '')).join('\n');
  const before = rest($a.node(d).child($a.index(d)), A, (p, e) => e <= ls[0].pos), after = rest($z.node(d).child($z.index(d)), $z.posAtIndex($z.index(d), d), p => p >= end);
  closeHistory(tr).replaceWith(A, Z, [before, type.create(attrs, text ? type.schema.text(text) : null), after].filter(Boolean));
  tr.setSelection(TextSelection.create(tr.doc, A + (before?.nodeSize || 0) + 1 + text.length)); return true;
}
/** Odwrotnie: każda linijka kodu to znowu osobny akapit. */
function fromCode(tr, ls) {
  const { paragraph } = tr.doc.type.schema.nodes, z = ls.at(-1), from = tr.steps.length;
  closeHistory(tr); for (const { n, pos } of [...ls].reverse()) tr.replaceWith(pos, pos + n.nodeSize, n.textContent.split('\n').map(l => paragraph.create(null, l ? paragraph.schema.text(l) : null)));
  tr.setSelection(Selection.near(tr.doc.resolve(tr.mapping.slice(from).map(z.pos + z.n.nodeSize)), -1)); return true;
}
const Code = CodeBlockLowlight.extend({
  addCommands() {
    const set = (attrs, can, tr, commands) => { if (!can) return true; return toCode(tr, this.type, attrs) || commands.setNode(this.name, attrs); };
    return {
      setCodeBlock: attrs => ({ tr, dispatch, commands }) => set(attrs, dispatch, tr, commands),
      toggleCodeBlock: attrs => ({ tr, dispatch, commands }) => { const ls = linesIn(tr.doc, tr.selection); return ls.length && ls.every(l => l.n.type === this.type) ? !dispatch || fromCode(tr, ls) : set(attrs, dispatch, tr, commands); },
    };
  },
  addKeyboardShortcuts() { const p = this.parent?.(); if (p) delete p['Mod-Alt-c']; return { ...p, 'Mod-Shift-k': () => this.editor.commands.toggleCodeBlock() }; },
  addNodeView() {
    return ({ node, editor, getPos }) => {
      const code = h('code', { spellcheck: false }), lb = h('button.cb-lang', { type: 'button', title: t('language') }), cp = h('button.ib', { type: 'button', title: t('copy') }, icon('copy', 14));
      const dom = h('div.cb', null, h('div.cb-bar', { contenteditable: 'false' }, lb, cp), h('pre', null, code)), bar = dom.firstChild;
      const paint = () => { const l = normLang(node.attrs.language); lb.textContent = l ? l === 'plaintext' ? t('plain') : langLabel(l) : (x => x ? langLabel(x) + ' (auto)' : 'auto')(detect(node.textContent)); };
      bar.onmousedown = e => { e.preventDefault(); const p = getPos(); if (p != null && !lb.contains(e.target) && !cp.contains(e.target)) { editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, p + 1))); editor.view.focus(); } };
      lb.onclick = () => menu(lb, langItems(normLang(node.attrs.language), l => { const p = getPos(); if (p != null) editor.view.dispatch(editor.state.tr.setNodeMarkup(p, null, { language: l })); }), { filter: t('pickLang'), icons: false });
      cp.onclick = () => navigator.clipboard.writeText(node.textContent).then(() => toast(t('copied')));
      paint();
      return { dom, contentDOM: code, update: n => { if (n.type !== node.type) return false; node = n; paint(); return true; }, stopEvent: e => bar.contains(e.target),
        // Pomijamy tylko pasek i własne atrybuty. Gdy przeglądarka dopisze coś obok <code>, edytor musi to zobaczyć i naprawić, inaczej blok przestaje reagować na pisanie.
        ignoreMutation: m => m.type !== 'selection' && (bar.contains(m.target) || m.type === 'attributes' && !code.contains(m.target)) };
    };
  },
});

/* Blok kodu to osobna przestrzeń: kursor i zaznaczenie nie przechodzą przez jego granicę (wychodzi się kliknięciem), a tekst z obu stron się nie łączy. */
const isCode = n => n?.type.name === 'codeBlock', codeAt = $p => isCode($p.parent) ? $p.before() : null;
/** Najbliższe miejsce na kursor poza blokami kodu. */
function outside(doc, pos, dir) {
  for (let p = pos; p >= 0 && p <= doc.content.size;) { const s = Selection.findFrom(doc.resolve(p), dir, true); if (!s) return null; const c = codeAt(s.$head); if (c == null) return s.head; p = dir > 0 ? c + s.$head.parent.nodeSize : c; }
  return null;
}
/** Miejsce na tekst przed blokiem kodu, nad którym nic nie ma. */
export function roomAbove(ed, pos = 0) { const { state, view } = ed; if (!isCode(state.doc.nodeAt(pos))) return false; const tr = state.tr.insert(pos, state.schema.nodes.paragraph.create()); view.dispatch(tr.setSelection(TextSelection.create(tr.doc, pos + 1))); return true; }
const Island = Extension.create({
  name: 'codeIsland', priority: 1000,
  addProseMirrorPlugins() {
    const ed = this.editor; let keys = false, drag = false;
    // Podczas ciągnięcia myszą zaznacza przeglądarka, a granicę bloku wyrównujemy po puszczeniu przycisku.
    const press = (view, e) => {
      drag = true; const own = e.target.closest?.('.cb'); if (own) { own.classList.add('own'); view.dom.classList.add('cb-drag'); }
      addEventListener('mouseup', () => {
        drag = false; own?.classList.remove('own'); view.dom.classList.remove('cb-drag');
        setTimeout(() => { if (view.isDestroyed || drag) return; const { selection: s, tr } = view.state, f = s instanceof TextSelection && !s.empty && fix(view, s.$anchor, s.$head); if (f && !f.eq(s)) view.dispatch(tr.setSelection(f)); }, 30);
      }, { capture: true, once: true });
    };
    const fix = (view, $a, $h) => {
        if (drag) return null;
        const { doc, selection: cur } = view.state; if ($a.doc !== doc || !(cur instanceof TextSelection)) return null;
        const at = p => TextSelection.create(doc, p), a = codeAt($a), b = codeAt($h), was = codeAt(cur.$anchor), edge = (c, p) => p <= c ? c + 1 : c + doc.nodeAt(c).nodeSize - 1;
        const past = (c, dir) => outside(doc, dir > 0 ? c + doc.nodeAt(c).nodeSize : c, dir);
        if ($a.pos === $h.pos) {
          if (!keys || b === was) return null;
          if (was != null) return at(edge(was, $h.pos));
          return at(past(b, $h.pos > cur.head ? 1 : -1) ?? cur.head);
        }
        if (a != null) return a === b ? null : TextSelection.create(doc, $a.pos, edge(a, $h.pos));
        if (b == null) return null;
        const fwd = $h.pos > $a.pos, p = keys ? past(b, $h.pos > cur.head ? 1 : -1) : past(b, fwd ? -1 : 1);
        return TextSelection.create(doc, $a.pos, p == null ? keys ? cur.head : $a.pos : keys || (fwd ? p >= $a.pos : p <= $a.pos) ? p : $a.pos);
    };
    return [new Plugin({ props: {
      createSelectionBetween: fix,
      handleKeyDown(view, e) {
        const { state } = view, { $from, empty, $anchor, $head } = state.selection, c = codeAt($from), mod = (e.ctrlKey || e.metaKey) && !e.altKey;
        if (mod && !e.shiftKey && e.code === 'KeyA' && c != null && codeAt($head) === c && codeAt($anchor) === c) { view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, $from.start(), $from.end()))); return true; }
        const del = e.key === 'Delete', dir = del ? 1 : -1; if (!del && e.key !== 'Backspace' || !empty || !$from.parent.isTextblock) return false;
        if ($from.parentOffset !== (del ? $from.parent.content.size : 0)) return false;
        if (c != null) return del || $from.parent.content.size > 0; // pusty blok Backspace zamienia w zwykły tekst
        if (!$from.depth) return false;
        const p = del ? $from.after() : $from.before(), $p = state.doc.resolve(p); if (!isCode(del ? $p.nodeAfter : $p.nodeBefore)) return false;
        const other = del ? $from.before() : $from.after(), to = outside(state.doc, other, -dir); // pusty wiersz przy bloku znika, a kursor zostaje po tej samej stronie
        if (!$from.parent.content.size && to != null && $p.parent.childCount > 1) { const tr = state.tr.delete($from.before(), $from.after()); view.dispatch(tr.setSelection(TextSelection.create(tr.doc, tr.mapping.map(to))).scrollIntoView()); }
        return true;
      },
      handleDrop(view, e, slice) {
        const to = view.posAtCoords({ left: e.clientX, top: e.clientY }); if (!to) return false; const c = codeAt(view.state.doc.resolve(to.pos));
        if (view.dragging) return codeAt(view.state.selection.$from) !== c; // przeciąganie przez granicę bloku nic nie robi
        const txt = e.dataTransfer?.getData('text/plain'); if (c == null || !txt || e.dataTransfer.files.length) return false;
        view.dispatch(view.state.tr.insertText(txt.replace(/\r\n?/g, '\n'), to.pos)); return true;
      },
      handleDOMEvents: {
        keydown() { keys = true; drag = false; return false; },
        mousedown(view, e) {
          keys = false; if (!e.button) press(view, e); if (e.target !== view.dom || e.button) return false; // klik w pusty odstęp nad blokiem kodu, przed którym nie ma tekstu
          let hit = null; view.state.doc.forEach((n, pos, i) => { const r = view.nodeDOM(pos)?.getBoundingClientRect?.(); if (r && isCode(n) && e.clientY < r.top && (i === 0 || isCode(view.state.doc.child(i - 1)) && e.clientY > view.nodeDOM(pos - view.state.doc.child(i - 1).nodeSize).getBoundingClientRect().bottom)) hit ??= pos; });
          if (hit == null) return false; e.preventDefault(); roomAbove(ed, hit); view.focus(); return true;
        },
      },
    } })];
  },
});

/* ---------- szukanie w notatce ---------- */
const findKey = new PluginKey('find');
const Find = Extension.create({
  name: 'find',
  addProseMirrorPlugins: () => [new Plugin({
    key: findKey,
    state: {
      init: () => ({ q: '', hits: [], i: 0, deco: DecorationSet.empty }),
      apply(tr, s) {
        const m = tr.getMeta(findKey); if (!m && (!tr.docChanged || !s.q)) return s;
        const q = m?.q ?? s.q, hits = q ? scan(tr.doc, q) : []; let i = m?.i ?? s.i; if (hits.length) i = (i % hits.length + hits.length) % hits.length; else i = 0;
        return { q, hits, i, deco: DecorationSet.create(tr.doc, hits.map((x, k) => Decoration.inline(x.from, x.to, { class: k === i ? 'hit cur' : 'hit' }))) };
      },
    },
    props: { decorations(s) { return this.getState(s).deco; } },
  })],
});
function scan(doc, q) {
  const f = q.toLowerCase(), out = [];
  doc.descendants((n, pos) => {
    if (!n.isTextblock) return;
    let s = ''; n.forEach(c => { s += c.isText ? c.text : '\ufffc'.repeat(c.nodeSize); });
    const low = s.toLowerCase(); if (low.length !== s.length) return false;
    for (let i = low.indexOf(f); i >= 0 && out.length < 5000; i = low.indexOf(f, i + f.length)) out.push({ from: pos + 1 + i, to: pos + 1 + i + q.length });
    return false;
  });
  return out;
}
export const finder = ed => ({
  state: () => findKey.getState(ed.state),
  go(q, i, scroll = true) { ed.view.dispatch(ed.state.tr.setMeta(findKey, { q, i })); const s = this.state(); if (scroll && s.hits[s.i]) { const d = ed.view.domAtPos(s.hits[s.i].from).node; (d.nodeType === 3 ? d.parentElement : d).scrollIntoView({ block: 'center' }); } return s; },
  replace(txt, all) {
    const s = this.state(); if (!s.hits.length) return 0; const list = all ? [...s.hits].reverse() : [s.hits[s.i]], tr = ed.state.tr;
    for (const x of list) txt ? tr.insertText(txt, x.from, x.to) : tr.delete(x.from, x.to);
    ed.view.dispatch(tr); return list.length;
  },
});

/* ---------- menu „/” ---------- */
const slashItems = () => [
  ['h1', 'h1', c => c.setHeading({ level: 1 })], ['h2', 'h2', c => c.setHeading({ level: 2 })], ['h3', 'h3', c => c.setHeading({ level: 3 })], ['bullets', 'bullets', c => c.toggleBulletList()], ['numbers', 'numbers', c => c.toggleOrderedList()], ['tasks', 'tasks', c => c.toggleTaskList()],
  ['codeBlock', 'codeBlock', c => c.setCodeBlock()], ['quote', 'quote', c => c.toggleBlockquote()], ['image', 'image', null, ed => pickFiles(ed, true)], ['clip', 'file', null, ed => pickFiles(ed, false)], ['table', 'table', c => c.insertTable({ rows: 3, cols: 3, withHeaderRow: true })], ['hr', 'hr', c => c.setHorizontalRule()], ['date', 'datetime', c => c.insertContent(nowText())],
];
export const nowText = () => new Date().toLocaleString(lang(), { dateStyle: 'medium', timeStyle: 'short' }) + ' ';
const Slash = Extension.create({
  name: 'slash',
  addProseMirrorPlugins() {
    const ed = this.editor; let box = null, items = [], cur = 0, range = null, dead = -1;
    const hide = () => { box?.remove(); box = null; };
    const run = i => { const it = items[i], r = range; hide(); if (!it) return; const c = ed.chain().focus().deleteRange(r); if (it[2]) it[2](c).run(); else { c.run(); it[3](ed); } };
    const draw = () => { box.textContent = ''; items.forEach((it, i) => box.append(h('button.mi' + (i === cur ? '.on' : ''), { type: 'button', onmousedown: e => { e.preventDefault(); run(i); }, onmousemove: () => { if (cur !== i) { box.children[cur]?.classList.remove('on'); cur = i; box.children[i].classList.add('on'); } } }, icon(it[0]), h('span.ml', null, t(it[1]))))); box.children[cur]?.scrollIntoView({ block: 'nearest' }); };
    return [new Plugin({
      view: () => ({
        update(view, prev) {
          if (prev.doc.eq(view.state.doc) && prev.selection.eq(view.state.selection)) return;
          const { $from, empty } = view.state.selection, par = $from.parent;
          const m = empty && !par.type.spec.code && par.isTextblock && /(?:^|\s)\/([\p{L}\d ]{0,16})$/u.exec(par.textBetween(0, $from.parentOffset, null, '\ufffc'));
          if (!m) { dead = -1; return hide(); }
          const start = $from.pos - m[1].length - 1; if (dead === start) return;
          const was = range?.from; range = { from: start, to: $from.pos };
          items = slashItems().filter(x => fold(t(x[1])).split(' ').some(w => w.startsWith(fold(m[1]))) || fold(t(x[1])).startsWith(fold(m[1])));
          if (!items.length || !view.hasFocus()) return hide();
          if (!box || was !== start) cur = 0; cur = Math.min(cur, items.length - 1);
          box ||= document.body.appendChild(h('div.menu.slash')); draw();
          const c = view.coordsAtPos(start), hh = box.offsetHeight; box.style.left = Math.min(c.left, innerWidth - 250) + 'px'; box.style.top = (c.bottom + hh + 8 > innerHeight ? c.top - hh - 4 : c.bottom + 4) + 'px';
        },
        destroy: hide,
      }),
      props: {
        handleKeyDown(_, e) {
          if (!box) return false;
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { cur = (cur + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length; draw(); return true; }
          if (e.key === 'Enter' || e.key === 'Tab') { run(cur); return true; }
          if (e.key === 'Escape') { dead = range.from; hide(); e.stopPropagation(); return true; }
          return false;
        },
        handleDOMEvents: { blur: () => { hide(); return false; } },
      },
    })];
  },
});

/* ---------- wklejanie i upuszczanie ---------- */
export function cleanHTML(html) {
  if (html.includes('data-pm-slice')) return html;
  const d = new DOMParser().parseFromString(html, 'text/html');
  // Kolory i czcionki obcych stron psują czytelność w ciemnym motywie; pogrubienia, listy i tabele zostają.
  d.querySelectorAll('style,script,meta,title').forEach(e => e.remove());
  d.querySelectorAll('b').forEach(b => { if (/normal|400/.test(b.style.fontWeight)) b.replaceWith(...b.childNodes); });
  d.querySelectorAll('[style]').forEach(e => { for (const p of ['color', 'background', 'background-color', 'font-family', 'font-size', 'line-height']) e.style.removeProperty(p); });
  d.querySelectorAll('img').forEach(i => { const w = +i.getAttribute('width'), hh = +i.getAttribute('height'); if ((w && w < 3) || (hh && hh < 3)) i.remove(); i.removeAttribute('data-width'); });
  blankLines(d);
  return d.body.innerHTML;
}
/** Pusta linia w innych programach to blok z samym <br> albo luźny <br> między blokami; tutaj to pusty akapit. */
function blankLines(d) {
  const BLOCK = /^(DIV|P|H[1-6]|UL|OL|TABLE|PRE|BLOCKQUOTE|HR|SECTION|ARTICLE)$/, next = (n, k) => { do n = n[k]; while (n && (n.nodeName === 'BR' || n.nodeName === '#comment' || n.nodeType === 3 && !n.data.trim())); return n; };
  d.querySelectorAll('br.Apple-interchange-newline').forEach(b => b.remove());
  d.querySelectorAll('div,p,h1,h2,h3,h4,h5,h6').forEach(e => { if (e.children.length === 1 && !e.textContent.trim() && !e.textContent.includes('\u00a0') && (e.firstElementChild.nodeName === 'BR' || e.firstElementChild.matches('span,b,i,font') && e.firstElementChild.innerHTML === '<br>')) e.replaceWith(d.createElement('p')); });
  const loose = [...d.querySelectorAll('br')].filter(b => { const p = next(b, 'previousSibling'), n = next(b, 'nextSibling'); return (p || n) && (!p || BLOCK.test(p.nodeName)) && (!n || BLOCK.test(n.nodeName)); });
  loose.forEach(b => b.replaceWith(d.createElement('p')));
}
/** pt: miejsce upuszczenia w oknie; bez niego plik staje obok kursora. */
export const insertAtts = (ed, atts, pt) => ed.objs.add(atts, pt);
const BIG = 100 * 1024 * 1024;
/** Przy dużych plikach uprzedza, że powstanie ich kopia. */
const bigOk = sizes => S.set.bigQuiet || !sizes.some(s => s > BIG) ? true : new Promise(res => dialog('ask', close => {
  const c = h('input', { type: 'checkbox' }), big = sizes.filter(s => s > BIG);
  return [h('h2', null, t('bigTitle')), h('p', null, t('bigText', { b: bytes(big.reduce((a, b) => a + b, 0)) })), h('label.check', null, c, h('span', null, t('dontAsk'))),
    h('div.row-end', null, h('button.b', { type: 'button', onclick: () => close(false) }, t('cancel')), h('button.b.primary', { type: 'button', autofocus: true, onclick: () => { if (c.checked) { S.set.bigQuiet = true; saveSettings(); } close(true); } }, t('ok')))];
}, v => res(!!v)));
/** Dodaje pliki z dysku do danych programu. */
export const attPaths = async ps => ps.length && await bigOk(await call('path.sizes', ps)) ? adding(call('att.paths', ps)) : [];
const b64 = f => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result.slice(r.result.indexOf(',') + 1)); r.onerror = () => rej(r.error); r.readAsDataURL(f); });
async function attsFromData(files) {
  const out = [];
  for (const f of files) { const st = new Date(); const nm = f.name && f.name !== 'image.png' ? f.name : `${t('image').toLowerCase()}-${st.toLocaleDateString('sv')}-${st.toTimeString().slice(0, 8).replaceAll(':', '')}.${(f.type.split('/')[1] || 'png').replace('jpeg', 'jpg').replace(/\+.*/, '')}`; out.push(await call('att.bytes', nm, await b64(f))); }
  return out;
}
const adding = async p => { const id = setTimeout(() => { done = toast(t('adding'), null, 0); }, 400); let done; try { return await p; } catch (e) { toast(t('addFail', { e: e.message })); return []; } finally { clearTimeout(id); done?.(); } };
const fromData = async f => await bigOk(f.map(x => x.size)) ? adding(attsFromData(f)) : [];
export async function pastedAtts(files) { const f = [...files], ps = await call('clip.paths'); return ps.length ? attPaths(ps) : fromData(f); }
// Obrazek przeciągnięty z przeglądarki nie istnieje na dysku - wtedy przesyłamy samą zawartość.
export async function droppedAtts(files) {
  const f = [...files]; let ps; try { ps = (await callFiles('drop.paths', f)).filter(Boolean); } catch (e) { if (!/not a file on the disk/i.test(e.message)) { toast(t('addFail', { e: e.message })); return []; } }
  return ps?.length ? attPaths(ps) : fromData(f);
}
export async function pickFiles(ed, img) {
  const p = await call('open.dialog', img ? `${t('image')}|*.png;*.jpg;*.jpeg;*.gif;*.webp;*.bmp;*.svg;*.avif` : null), a = await attPaths(p); if (!ed.isDestroyed) insertAtts(ed, a);
}
export const plainPasteWanted = cd => { const html = cd.getData('text/html'); return cd.files.length && (!html || !new DOMParser().parseFromString(html, 'text/html').body.textContent.trim()); };
/** Obrazki ze stron i osadzone w tekście zapisuje jako pliki obok notatek. */
async function localize(ed) {
  const src = new Set(); ed.state.doc.descendants(n => { if (n.type.name === 'image' && !n.attrs.src?.startsWith(FILES)) src.add(n.attrs.src || ''); });
  let bad = false;
  await Promise.all([...src].map(async s => {
    let a = null;
    try { a = s.startsWith('data:image/') ? await call('att.bytes', 'obraz.' + /^data:image\/(\w+)/.exec(s)[1].replace('jpeg', 'jpg'), /;base64,/.test(s) ? s.slice(s.indexOf(',') + 1) : btoa(unescape(encodeURIComponent(decodeURIComponent(s.slice(s.indexOf(',') + 1)))))) : /^https?:/.test(s) ? await call('att.fetch', s) : null; } catch { }
    if (ed.isDestroyed) return;
    if (!a) bad = true;
    const tr = ed.state.tr.setMeta('addToHistory', false), at = []; ed.state.doc.descendants((n, p) => { if (n.type.name === 'image' && (n.attrs.src || '') === s) at.push([p, n]); });
    for (const [p, n] of at.reverse()) a ? tr.setNodeMarkup(p, null, { ...n.attrs, src: a.src, name: a.name }) : tr.delete(p, p + n.nodeSize);
    ed.view.dispatch(tr);
  }));
  if (bad) toast(t('imgLocalFail'));
}

/** Po wczytaniu, wklejeniu lub imporcie: pobiera obrazki i odczepia je od tekstu. */
export async function settle(ed, silent) { await localize(ed); if (!ed.isDestroyed) await ed.objs.adopt(silent); }
/** Podmienia całą treść razem z obrazkami (historia wersji). */
export function setDoc(ed, doc) { const n = ed.schema.nodeFromJSON(doc), tr = closeHistory(ed.state.tr); tr.replaceWith(0, tr.doc.content.size, n.content).setDocAttribute('objects', doc.attrs?.objects || null); ed.view.dispatch(tr); settle(ed); } // jeden krok cofania

/** „- [ ] ” jak w Markdownie: po „- ” jest już punkt listy, więc „[ ] ” zamienia ten punkt na zadanie (sam TaskItem działa tylko w zwykłym akapicie). */
const Task = TaskItem.extend({
  addInputRules() {
    return [...this.parent(), new InputRule({ find: /^\s*\[([ xX]?)\]\s$/, handler: ({ state, range, match }) => {
      const { tr } = state, $f = tr.doc.resolve(range.from), d = $f.depth - 1, { listItem, taskList } = state.schema.nodes;
      if (d < 1 || $f.node(d).type !== listItem || $f.index(d) !== 0) return null;
      const list = $f.node(d - 1), i = $f.index(d - 1), at = $f.before(d - 1), before = [], after = [];
      list.forEach((n, _, k) => { if (k < i) before.push(n); else if (k > i) after.push(n); });
      tr.delete(range.from, range.to);
      const item = this.type.create({ checked: /x/i.test(match[1]) }, tr.doc.resolve(range.from).node(d).content), out = [taskList.create(null, item)];
      if (before.length) out.unshift(list.copy(Fragment.from(before)));
      if (after.length) out.push(list.type.create(list.type.name === 'orderedList' ? { ...list.attrs, start: (list.attrs.start || 1) + i + 1 } : list.attrs, after));
      tr.replaceWith(at, at + tr.doc.nodeAt(at).nodeSize, out);
      const pos = at + (before.length ? out[0].nodeSize : 0);
      tr.setSelection(TextSelection.create(tr.doc, pos + 3)); // lista → zadanie → akapit
      for (const p of [pos + out[before.length ? 1 : 0].nodeSize, pos]) { const $p = tr.doc.resolve(p); if ($p.nodeBefore?.type === taskList && $p.nodeAfter?.type === taskList) tr.join(p); } // sąsiednie zadania w jedną listę
    } })];
  },
});

const safeHref = u => /^(https?:|mailto:)/i.test(u);
const extensions = () => [
  Doc, StarterKit.configure({ document: false, codeBlock: false, heading: { levels: [1, 2, 3, 4] }, link: { openOnClick: false, autolink: true, linkOnPaste: true, defaultProtocol: 'https', HTMLAttributes: { rel: 'noopener', target: null } }, dropcursor: { color: 'var(--accent)', width: 2 } }),
  TextStyle, Color, FontFamily, FontSize, Highlight.configure({ multicolor: true }), TextAlign.configure({ types: ['heading', 'paragraph'] }), Subscript, Superscript, TaskList, Task.configure({ nested: true, a11y: { checkboxLabel: () => t('task') } }),
  TableKit.configure({ table: { resizable: true, cellMinWidth: 60 } }), Code.configure({ lowlight, enableTabIndentation: true, tabSize: 2, exitOnTripleEnter: false, exitOnArrowDown: false, exitOnArrowUp: false }), Island,
  ImageNode, FileNode, Find, Slash, Placeholder.configure({ placeholder: () => t('startWriting') }),
];
let schema;
export const noteSchema = () => schema ||= getSchema(extensions());
export function checkDoc(doc) { noteSchema().nodeFromJSON(doc).check(); }
export const emptyDoc = () => ({ type: 'doc', content: [{ type: 'paragraph' }] });

/** el: płótno, na którym leży tekst i swobodne obiekty. */
export function createRich(el, { doc, scroller, onchange, onstate }) {
  const later = debounce(() => { if (!ed.isDestroyed) settle(ed); }, 30);
  let ed = null; ed = new Editor({
    element: el, extensions: extensions(), content: doc || emptyDoc(),
    editorProps: {
      attributes: { spellcheck: String(S.set.spell), class: 'prose' },
      transformPastedHTML: cleanHTML,
      // Każda linia to osobny akapit, także pusta; domyślnie edytor skleja kilka enterów w jeden.
      clipboardTextParser: (text, $c) => { const s = $c.doc.type.schema, m = $c.marks(); return Slice.maxOpen(Fragment.from(text.split(/\r\n?|\n/).map(l => s.nodes.paragraph.create(null, l ? s.text(l, m) : null)))); },
      clipboardTextSerializer: x => x.content.textBetween(0, x.content.size, '\n', n => n.type.name === 'hardBreak' ? '\n' : n.attrs.name || ''),
      handlePaste(view, e) {
        const cd = e.clipboardData; if (!cd || !plainPasteWanted(cd)) { later(); return false; }
        const files = [...cd.files]; pastedAtts(files).then(a => insertAtts(ed, a)); return true;
      },
      handleDrop(view, e, slice, moved) {
        const f = e.dataTransfer?.files; if (moved || !f?.length) { later(); return false; }
        e.preventDefault(); e.stopPropagation();
        const pt = { x: e.clientX, y: e.clientY }; droppedAtts(f).then(a => { if (!ed.isDestroyed) insertAtts(ed, a, pt); }); return true;
      },
      handleClick(view, pos, e) {
        const a = e.target.closest?.('a[href]'); if (!a) return false;
        if (e.ctrlKey || e.metaKey) { if (safeHref(a.href)) call('url', a.href); return true; }
        setTimeout(() => linkMenu(ed, a)); return false;
      },
    },
    onUpdate: ({ transaction: tr }) => { onchange?.(!!tr.getMeta('quiet')); }, onTransaction: () => { ed?.objs?.update(); onstate?.(); }, onDestroy: () => ed?.objs?.destroy(),
  });
  ed.objs = new Objects(ed, el, scroller || el, act);
  return ed;
}
function linkMenu(ed, a) {
  if (!ed.isActive('link') || !ed.state.selection.empty) return;
  const u = ed.getAttributes('link').href; if (!u) return;
  menu(a, [{ head: u.length > 60 ? u.slice(0, 60) + '…' : u }, { icon: 'ext', label: t('linkOpen'), key: 'Ctrl+klik'.replace('klik', lang() === 'pl' ? 'klik' : 'click'), action: () => safeHref(u) && call('url', u) }, { icon: 'copy', label: t('linkCopy'), action: () => navigator.clipboard.writeText(u) }, { icon: 'edit', label: t('linkEdit'), action: () => editLink(ed) }, { icon: 'x', label: t('linkDel'), action: () => ed.chain().focus().extendMarkRange('link').unsetLink().run() }]);
}
export async function editLink(ed) {
  const cur = ed.getAttributes('link').href || '', { from, to } = ed.state.selection;
  let u = await promptBox(t('linkPh'), cur); if (!u) return;
  if (!/^[a-z][\w+.-]*:/i.test(u)) u = (/^[^\s/@]+@[^\s/@]+\.\w+$/.test(u) ? 'mailto:' : 'https://') + u;
  if (!safeHref(u)) return;
  const c = ed.chain().focus();
  if (cur) c.extendMarkRange('link').setLink({ href: u }).run();
  else if (from === to) c.insertContent([{ type: 'text', text: u.replace(/^(https:\/\/|mailto:)/, ''), marks: [{ type: 'link', attrs: { href: u } }] }, { type: 'text', text: ' ' }]).run();
  else c.setLink({ href: u }).run();
}
export { TextSelection, NodeSelection };
