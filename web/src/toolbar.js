import { call } from './host.js';
import { h, ext } from './util.js';
import { icon, menu, btn, toast } from './ui.js';
import { t } from './i18n.js';
import { past } from './undo.js';
import { S, fileBook } from './store.js';
import { A } from './app.js';
import { pickColor } from './color.js';
import { editLink, pickFiles, nowText } from './rich.js';

const COLORS = ['red', 'orange', 'yellow', 'green', 'teal', 'blue', 'purple', 'gray'];
export let fonts = null;
export const getFonts = async () => fonts ||= (await call('fonts')).sort((a, b) => a.localeCompare(b));
export const fontMenu = async (at, cur, pick, def) => { const f = await getFonts(); menu(at, [{ label: def, checked: !cur, action: () => pick('') }, '-', ...f.map(x => ({ label: x, font: `"${x}"`, checked: x === cur, action: () => pick(x) }))], { filter: t('font'), icons: false }); };
const clean = f => (f || '').split(',')[0].replace(/["']/g, '').trim();

let paint = () => {}, shownFor = null;
export function toolbar(el, v) {
  const kind = !v || v.broken || !(v.ed || v.code) ? '' : v.ed ? 'rich' : 'code';
  el.hidden = !kind || (kind === 'rich' && !S.set.toolbar);
  if (shownFor !== kind + document.documentElement.lang) { shownFor = kind + document.documentElement.lang; el.replaceChildren(); paint = kind === 'rich' ? rich(el) : kind === 'code' ? code(el) : () => {}; }
  if (!el.hidden) paint(v);
}
const E = () => A.view()?.ed;
const drop = (label, title, fn, cls = '') => { const s = h('span', null, label); const b = h('button.tdrop' + cls, { type: 'button', title, onmousedown: e => e.preventDefault(), onclick: () => fn(b) }, s, icon('down', 13)); b.set = x => { if (s.textContent !== x) s.textContent = x; }; return b; };
const sep = () => h('span.tsep');

function colorMenu(at, kind) {
  const ed = E(), hl = kind === 'hl', pre = hl ? '--hl-' : '--tc-', cur = hl ? ed.getAttributes('highlight').color : ed.getAttributes('textStyle').color;
  const set = c => { const k = ed.chain().focus(); (hl ? c ? k.setHighlight({ color: c }) : k.unsetHighlight() : c ? k.setColor(c) : k.unsetColor()).run(); };
  menu(at, [{ label: t(hl ? 'noHl' : 'defColor'), checked: !cur, action: () => set(null) }, '-', ...COLORS.map(c => ({ label: t('c_' + c), swatch: `var(${pre}${c})`, checked: cur === `var(${pre}${c})`, action: () => set(`var(${pre}${c})`) })), '-', { label: t('custom'), icon: 'palette', action: async () => { const c = await pickColor(cur); if (c && !ed.isDestroyed) set(c); } }]);
}
function rich(el) {
  const run = f => () => { const ed = E(); if (ed) f(ed.chain().focus()).run(); };
  const tg = {}, tb = (k, tip, f, act) => { const b = btn(k, tip, run(f)); tg[k] = [b, act]; return b; };
  const blocks = [['paragraph', 'paragraph', c => c.setParagraph()], ...[1, 2, 3, 4].map(l => ['h' + l, 'h' + l, c => c.setHeading({ level: l })]), ['quote', 'quote', c => c.toggleBlockquote()], ['codeBlock', 'codeBlock', c => c.toggleCodeBlock()]];
  const which = ed => ed.isActive('codeBlock') ? 'codeBlock' : [1, 2, 3, 4].map(l => ed.isActive('heading', { level: l }) && 'h' + l).find(Boolean) || (ed.isActive('blockquote') ? 'quote' : 'paragraph');
  const st = drop('', t('style'), b => menu(b, blocks.map(([k, l, f]) => ({ label: t(l), checked: which(E()) === k, action: run(f) })), { icons: false }), '.w1');
  const ff = drop('', t('font'), b => fontMenu(b, clean(E().getAttributes('textStyle').fontFamily), f => run(c => f ? c.setFontFamily(`"${f}"`) : c.unsetFontFamily())(), t('defFont')), '.w2');
  const fs = drop('', t('size'), b => menu(b, [{ label: t('defSize'), action: run(c => c.unsetFontSize()) }, '-', ...[10, 12, 14, 16, 18, 20, 24, 28, 32, 40, 48, 64].map(n => ({ label: String(n), checked: parseInt(E().getAttributes('textStyle').fontSize) === n, action: run(c => c.setFontSize(n + 'px')) }))], { icons: false }), '.w3');
  const al = btn('left', t('align'), () => menu(al, ['left', 'center', 'right', 'justify'].map(a => ({ icon: a, label: t(a), checked: E().isActive({ textAlign: a }), action: run(c => c.setTextAlign(a)) }))), 'drop');
  const more = btn('more', t('more'), () => menu(more, [
    { icon: 'sup', label: t('sup'), checked: E().isActive('superscript'), action: run(c => c.toggleSuperscript()) }, { icon: 'sub', label: t('sub'), checked: E().isActive('subscript'), action: run(c => c.toggleSubscript()) }, { icon: 'inlineCode', label: t('inlineCode'), key: 'Ctrl+E', checked: E().isActive('code'), action: run(c => c.toggleCode()) },
    '-', { icon: 'hr', label: t('hr'), action: run(c => c.setHorizontalRule()) }, { icon: 'date', label: t('datetime'), key: 'F5', action: run(c => c.insertContent(nowText())) },
    '-', { icon: 'clear', label: t('clearFmt'), action: run(c => c.unsetAllMarks().clearNodes()) }]));
  const col = btn('color', t('textColor'), () => colorMenu(col, 'tc')), hl = btn('hl', t('highlight'), () => colorMenu(hl, 'hl'));
  const tab = btn('table', t('table'), () => {
    const ed = E(); if (!ed.isActive('table')) return run(c => c.insertTable({ rows: 3, cols: 3, withHeaderRow: true }))();
    const m = (k, cmd, d) => ({ label: t(k), danger: d, action: run(c => c[cmd]()) });
    menu(tab, [m('tRowB', 'addRowBefore'), m('tRowA', 'addRowAfter'), m('tColB', 'addColumnBefore'), m('tColA', 'addColumnAfter'), '-', m('tHead', 'toggleHeaderRow'), m('tMerge', 'mergeOrSplit'), '-', m('tRowD', 'deleteRow'), m('tColD', 'deleteColumn'), m('tDel', 'deleteTable', true)], { icons: false });
  });
  const un = btn('undo', t('undo') + ' (Ctrl+Z)', () => A.undoNote()), re = btn('redo', t('redo') + ' (Ctrl+Y)', () => A.undoNote(true));
  el.append(un, re, sep(), st, ff, fs, sep(),
    tb('bold', t('bold') + ' (Ctrl+B)', c => c.toggleBold(), 'bold'), tb('italic', t('italic') + ' (Ctrl+I)', c => c.toggleItalic(), 'italic'), tb('underline', t('underline') + ' (Ctrl+U)', c => c.toggleUnderline(), 'underline'), tb('strike', t('strike') + ' (Ctrl+Shift+S)', c => c.toggleStrike(), 'strike'), col, hl, sep(),
    al, tb('bullets', t('bullets'), c => c.toggleBulletList(), 'bulletList'), tb('numbers', t('numbers'), c => c.toggleOrderedList(), 'orderedList'), tb('tasks', t('tasks'), c => c.toggleTaskList(), 'taskList'), sep(),
    btn('link', t('link') + ' (Ctrl+K)', () => editLink(E())), btn('image', t('image'), () => pickFiles(E(), true)), btn('clip', t('file'), () => pickFiles(E(), false)), tab, tb('codeBlock', t('codeBlock') + ' (Ctrl+Shift+K)', c => c.toggleCodeBlock(), 'codeBlock'), more);
  return v => {
    const ed = v.ed; if (!ed || ed.isDestroyed) return;
    for (const k in tg) tg[k][0].classList.toggle('on', ed.isActive(tg[k][1]));
    st.set(t(which(ed))); const a = ed.getAttributes('textStyle'); ff.set(clean(a.fontFamily) || t('defFont')); fs.set(a.fontSize ? String(parseInt(a.fontSize)) : String(S.set.noteSize));
    col.style.setProperty('--mark', a.color || 'transparent'); hl.style.setProperty('--mark', ed.getAttributes('highlight').color || 'transparent'); col.classList.toggle('mk', !!a.color); hl.classList.toggle('mk', ed.isActive('highlight'));
    tab.classList.toggle('on', ed.isActive('table')); un.disabled = !past(v).can(); re.disabled = !past(v).can(true);
    const x = ['center', 'right', 'justify'].find(x => ed.isActive({ textAlign: x })) || 'left'; if (al.dataset.a !== x) { al.dataset.a = x; al.replaceChildren(icon(x)); }
  };
}
export async function langMenu(at) {
  const { langNames } = await import('./code.js'), v = A.view(), o = v.code.opts, use = n => { v.code.chooseLang(n); if (v.meta) { v.meta.lang = n; v.save(true); } }, pick = n => { const was = o.auto ? 'auto' : o.lang || 'plain'; if (was === n) return; use(n); past(v).add({ undo: () => use(was), redo: () => use(n) }); };
  menu(at, [{ label: t('autoLang'), checked: o.auto, action: () => pick('auto') }, { label: t('plain'), checked: !o.auto && !o.lang, action: () => pick('plain') }, '-', ...langNames.map(n => ({ label: n, checked: !o.auto && o.lang === n, action: () => pick(n) }))], { filter: t('pickLang'), icons: false });
}
export function indentMenu(at) {
  const c = A.view().code, o = c.opts, m = (tabs, n) => ({ label: t(tabs ? 'tabsI' : 'spaces', { n }), checked: !!o.tabs === tabs && o.size === n, action: () => c.set({ tabs, size: n }) });
  menu(at, [2, 4, 8].map(n => m(false, n)).concat('-', [2, 4, 8].map(n => m(true, n))), { icons: false });
}
export async function formatNow() {
  const v = A.view(); if (!v?.code) return;
  try { const r = await v.code.format(); toast(t(r.how === 'trim' ? 'formatNA' : 'formatted')); } catch (e) { toast(t('formatErr', { e: e.message.split('\n')[0] }), null, 6000); }
}
function code(el) {
  const v = () => A.view()?.code, lg = drop('', t('language'), langMenu, '.w2'), wr = btn('wrap', t('wrap'), () => { v().set({ wrap: !v().opts.wrap }); A.viewState(A.view()); }), ind = drop('', t('indent'), indentMenu);
  const nb = drop('', t('fileBook'), at => A.bookMenu([A.view().path], at), '.w2.nbk'); nb.prepend(icon('notebook', 14));
  const sv = h('button.b.small', { type: 'button', onmousedown: e => e.preventDefault(), onclick: () => A.save() }, icon('save', 14), t('save'));
  el.append(btn('undo', t('undo') + ' (Ctrl+Z)', () => A.undoNote()), btn('redo', t('redo') + ' (Ctrl+Y)', () => A.undoNote(true)), sep(), lg, ind, wr, btn('search', t('find') + ' (Ctrl+F)', () => v().find()), sep(), h('button.b.small', { type: 'button', title: t('formatDocTip'), onmousedown: e => e.preventDefault(), onclick: formatNow }, icon('wand', 14), t('formatDoc')), h('span.grow'), nb, sv);
  return x => { const o = x.code.opts; lg.set((o.lang || t('plain')) + (o.auto ? ' (auto)' : '')); ind.set(t(o.tabs ? 'tabsI' : 'spaces', { n: o.size })); wr.classList.toggle('on', !!o.wrap); sv.hidden = nb.hidden = x.kind !== 'file'; if (!nb.hidden) nb.set(fileBook(x.path)?.name || t('noNotebook')); sv.classList.toggle('primary', !!x.dirty); };
}
