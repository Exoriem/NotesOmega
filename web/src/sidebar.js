import { call } from './host.js';
import { h, fold, ago, basename, debounce } from './util.js';
import { icon, menu, btn, confirmBox, promptBox } from './ui.js';
import { t, plural } from './i18n.js';
import { S, live, allTags, saveSettings, nameOf, fileBook } from './store.js';
import { A } from './app.js';

const NB_COLORS = ['#e5484d', '#f2994a', '#e6b800', '#46a758', '#12a594', '#3e8ef7', '#8e4ec6', '#8b8f98'];
export const swatches = (cur, pick) => h('div.swatches', null, NB_COLORS.map(c => h('button' + (c === cur ? '.on' : ''), { type: 'button', style: { background: c }, 'aria-label': c, onclick: () => pick(c) })));
let el, nav, list, inp, hits = null, limit = 150, hitQ = '';

export function initSidebar(root) {
  el = root;
  inp = h('input', { type: 'search', spellcheck: false, oninput: () => { A.q = inp.value.trim(); limit = 150; if (!A.q) hits = null; renderList(); find(); }, onkeydown: e => { if (e.key === 'Escape' && inp.value) { e.stopPropagation(); clearSearch(); } if (e.key === 'ArrowDown') { e.preventDefault(); list.querySelector('.ni')?.focus(); } if (e.key === 'Enter') list.querySelector('.ni')?.click(); } });
  nav = h('nav.nav'); list = h('div.notes', { onscroll: () => { if (list.scrollTop + list.clientHeight > list.scrollHeight - 400 && list.dataset.more) { limit += 150; renderList(); } } });
  el.append(h('label.search', null, icon('search', 15), inp), nav, h('div.list-head'), list);
  list.addEventListener('pointerdown', e => { if (e.target === list && e.offsetX < list.clientWidth) pickNone(); });
  list.addEventListener('keydown', e => { const a = document.activeElement;
    if (e.ctrlKey && !e.altKey && !e.shiftKey && e.code === 'KeyA' && A.filter.type !== 'files') { e.preventDefault(); picked = new Set(visible().map(n => n.id)); renderList(); return; }
    if (e.key === 'Escape' && picked.size) { e.stopPropagation(); pickNone(); return; } if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); (e.key === 'ArrowDown' ? a.nextElementSibling : a.previousElementSibling || inp)?.focus(); } if (e.key === 'Delete' && a.dataset.path) { A.filter.type === 'files' && !A.q ? A.dropRecent(a.dataset.path) : A.linkFiles([a.dataset.path], null); return; } if (e.key === 'Delete' && a.dataset.id) { const i = [...list.children].indexOf(a); A.trash(group(a.dataset.id)).then(() => { if (!list.contains(document.activeElement)) list.children[Math.min(i, list.children.length - 1)]?.focus(); }); } });
}
export function clearSearch() { inp.value = ''; A.q = ''; hits = null; renderList(); }
export function focusSearch() { inp.focus(); inp.select(); }
const find = debounce(async () => { const q = A.q; if (!q) return; const r = await call('note.search', q); if (q !== A.q) return; hits = new Map(r.map(x => [x.id, x.snippet])); hitQ = q; renderList(); }, 120);

/** Notatki, których nie ma w żadnym notesie. */
const free = () => live().filter(n => !S.notebooks.some(b => b.id === n.notebook));
const fixFilter = () => { const f = A.filter; if (f.type === 'free' && !free().length || f.type === 'nb' && !S.notebooks.some(b => b.id === f.v)) A.filter = { type: 'all' }; };

/* Zaznaczanie kilku notatek: Ctrl dokłada pojedynczo, Shift wszystkie pomiędzy. */
let picked = new Set(), anchor = null;
const openId = () => { const c = A.cur(); return c?.startsWith('n:') ? c.slice(2) : null; };
function pickNone() { if (picked.size) { picked.clear(); renderList(); } }
/** Notatki, których dotyczy działanie na tej jednej: całe zaznaczenie albo tylko ona. */
const group = id => picked.has(id) ? visible().map(n => n.id).filter(x => picked.has(x)) : [id];
function pick(e, n) {
  const ids = visible().map(x => x.id), cur = ids.includes(openId()) ? openId() : null;
  if (e.shiftKey) { const a = picked.size && ids.includes(anchor) ? anchor : cur || (ids.includes(anchor) ? anchor : n.id), [i, j] = [ids.indexOf(a), ids.indexOf(n.id)].sort((x, y) => x - y); if (!e.ctrlKey) picked.clear(); ids.slice(i, j + 1).forEach(x => picked.add(x)); anchor = a; }
  else { if (!picked.size && cur && cur !== n.id) picked.add(cur); picked.has(n.id) ? picked.delete(n.id) : picked.add(n.id); anchor = n.id; }
  renderList();
}
/** Przeciąganie notatki z listy na notes; na nagłówku „Notesy” powstaje nowy. */
function dragNote(e, el, n, path) {
  if (e.button) return; const ids = path ? [fileId(path)] : group(n.id), x0 = e.clientX, y0 = e.clientY; let ghost = null, last = e, over = null, raf = 0;
  const mark = t => { if (over === t) return; over?.classList.remove('drop'); over = t; t?.classList.add('drop'); };
  const step = () => {
    raf = 0; ghost.style.transform = `translate(${last.clientX + 12}px, ${last.clientY + 8}px)`; mark(document.elementFromPoint(last.clientX, last.clientY)?.closest('[data-drop]') || null);
    const b = nav.getBoundingClientRect(), v = last.clientX > b.right ? 0 : Math.abs(last.clientY - b.top) < 22 ? -7 : Math.abs(last.clientY - b.bottom) < 22 ? 7 : 0, was = nav.scrollTop; if (v) { nav.scrollTop += v; if (nav.scrollTop !== was) raf = requestAnimationFrame(step); }
  };
  const mv = m => { last = m; if (!ghost) { if (Math.hypot(m.clientX - x0, m.clientY - y0) < 6) return; ghost = document.body.appendChild(h('div.flying.note-fly', null, icon(path ? 'file' : n.kind === 'code' ? 'code' : 'note', 14), h('span', null, path ? basename(path) : nameOf(n)), ids.length > 1 && h('em', null, ids.length))); document.body.classList.add('dragging', 'drag-note'); for (const x of list.children) if (ids.includes(x.dataset.id)) x.classList.add('lifted'); } raf ||= requestAnimationFrame(step); };
  const end = ok => {
    removeEventListener('pointermove', mv); removeEventListener('pointerup', up); removeEventListener('pointercancel', no); removeEventListener('blur', no); removeEventListener('keydown', esc, true); if (!ghost) return; cancelAnimationFrame(raf); if (ok) step(); cancelAnimationFrame(raf);
    const to = ok && over ? over.dataset.drop : null; mark(null); ghost.remove(); document.body.classList.remove('dragging', 'drag-note'); list.querySelectorAll('.lifted').forEach(x => x.classList.remove('lifted'));
    const kill = c => { c.stopImmediatePropagation(); c.preventDefault(); }; addEventListener('click', kill, { capture: true, once: true }); setTimeout(() => removeEventListener('click', kill, true), ok ? 0 : 400);
    if (to == null) return; if (path) { if (to === 'new') setTimeout(() => A.newNotebook([], [path])); else A.linkFiles([path], to === 'trash' ? null : to || null); return; } if (to === 'new') setTimeout(() => A.newNotebook(ids)); else if (to === 'trash') A.trash(ids); else A.move(ids, to || null); picked.clear(); renderList();
  };
  const up = u => { last = u; end(true); }, no = () => end(false), esc = k => { if (k.key === 'Escape' && ghost) { k.preventDefault(); k.stopPropagation(); no(); } };
  addEventListener('pointermove', mv); addEventListener('pointerup', up); addEventListener('pointercancel', no); addEventListener('blur', no); addEventListener('keydown', esc, true);
}
/* Pliki z dysku: na liście ostatnich, w notesach i w wynikach szukania. */
const fileId = p => 'f:' + p.toLowerCase();
function fileRow(p, extra) {
  const nb = fileBook(p), id = fileId(p), on = A.split ? [A.act, A.alt].includes(id) : A.cur() === id;
  return h('button.ni.fl' + (on ? '.on' : ''), { type: 'button', title: p, 'data-id': id, 'data-path': p, onpointerdown: e => dragNote(e, e.currentTarget, null, p), onclick: () => A.openFile(p), oncontextmenu: e => { e.preventDefault(); pickNone(); A.fileMenu(p, { x: e.clientX, y: e.clientY }, extra); } },
    h('b', null, icon('file', 13), h('span', null, basename(p))), h('span.sn', null, p.replace(/[\\/][^\\/]*$/, '')), nb && !(A.filter.type === 'nb' && !A.q) && h('small', null, h('span.dot', { style: { background: nb.color } }), nb.name));
}
/** Pliki pasujące do tego, co pokazuje lista. */
function filesHere() {
  const f = A.filter, byName = (a, b) => basename(a).localeCompare(basename(b), 'pl', { numeric: true }), linked = S.files.filter(x => fileBook(x.path));
  if (A.q) { const w = fold(A.q).split(/\s+/), m = new Map([...linked.map(x => x.path), ...S.recent].map(p => [p.toLowerCase(), p])); return [...m.values()].filter(p => w.every(x => fold(basename(p)).includes(x))).sort(byName).slice(0, 20); }
  return f.type === 'nb' ? linked.filter(x => x.notebook === f.v).map(x => x.path).sort(byName) : [];
}
function setFilter(type, v) { A.filter = { type, v }; picked.clear(); if (A.q) clearSearch(); limit = 150; list.scrollTop = 0; renderNav(); renderList(); }
export function renderNav() {
  if (!nav) return;
  fixFilter(); inp.placeholder = t('search'); inp.setAttribute('aria-label', t('search'));
  const f = A.filter, all = live(), on = (ty, v) => f.type === ty && f.v === v;
  const row = (ty, v, ic, label, n, ctx) => h('button.nr' + (on(ty, v) ? '.on' : ''), { type: 'button', 'data-drop': ty === 'nb' ? v : ty === 'free' ? '' : ty === 'trash' ? 'trash' : null, onclick: () => setFilter(ty, v), oncontextmenu: ctx && (e => { e.preventDefault(); ctx({ x: e.clientX, y: e.clientY }); }) }, typeof ic === 'string' ? icon(ic, 15) : ic, h('span', null, label), n ? h('small', null, n) : null);
  const cnt = {}; for (const n of all) if (n.notebook) cnt[n.notebook] = (cnt[n.notebook] || 0) + 1; for (const x of S.files) cnt[x.notebook] = (cnt[x.notebook] || 0) + 1;
  const tags = allTags(), trash = S.notes.size - all.length, pins = all.filter(n => n.pinned).length, un = free().length;
  nav.replaceChildren(
    row('all', undefined, 'all', t('allNotes'), all.length), un ? row('free', undefined, 'inbox', t('unassigned'), un) : '',
    pins ? row('pinned', undefined, 'pin', t('pinned'), pins) : '', S.recent.length ? row('files', undefined, 'code', t('recentFiles')) : '', row('trash', undefined, 'trash', t('trash'), trash),
    h('div.nav-h', { 'data-drop': 'new' }, t('notebooks'), btn('plus', t('newNotebook'), () => A.newNotebook())),
    ...S.notebooks.map(b => row('nb', b.id, h('span.dot', { style: { background: b.color } }), b.name, cnt[b.id], at => nbMenu(at, b))),
    ...(tags.length ? [h('div.nav-h', null, t('tags')), h('div.tags', null, tags.slice(0, 40).map(([x, n]) => h('button.chip' + (on('tag', x) ? '.on' : ''), { type: 'button', title: plural(n, 'notesN'), onclick: () => on('tag', x) ? setFilter('all') : setFilter('tag', x) }, '#' + x)))] : []));
  A.paintGlow?.();
}
function nbMenu(at, b) {
  const m = menu(at, [{ icon: 'plus', label: t('newNote'), action: () => A.newNote({ notebook: b.id }) }, { icon: 'file', label: t('fileAdd'), action: () => A.addFiles(b.id) }, { icon: 'edit', label: t('rename'), action: async () => { const v = await promptBox(t('notebookName'), b.name); if (v) A.editBooks('uNbName', () => { b.name = v; }); } }, { icon: 'zip', label: t('expZip'), action: () => A.exportBox(live().filter(n => n.notebook === b.id).map(n => n.id)) }, { el: swatches(b.color, c => { m.close(); A.editBooks('uNbColor', () => { b.color = c; }); }) }, '-',
    { icon: 'trash', label: t('delete'), danger: true, action: async () => { if (!await confirmBox(t('delNotebookQ', { t: b.name }), t('delete'), true)) return; A.editBooks('uNbDel', () => { S.notebooks = S.notebooks.filter(x => x.id !== b.id); }, t('nbDeleted', { t: b.name }), [...S.notes.values()].filter(n => n.notebook === b.id).map(n => n.id), null); } }]);
}
export function visible() {
  const f = A.filter, q = fold(A.q); let a;
  if (q) { const w = q.split(/\s+/); a = live().filter(n => { const s = fold(n.title + ' ' + n.tags.map(x => '#' + x).join(' ')); return w.every(x => s.includes(x)) || (hits?.has(n.id) && hitQ === A.q); }); }
  else a = f.type === 'trash' ? [...S.notes.values()].filter(n => n.trashed) : live().filter(n => f.type === 'pinned' ? n.pinned : f.type === 'free' ? !S.notebooks.some(b => b.id === n.notebook) : f.type === 'nb' ? n.notebook === f.v : f.type === 'tag' ? n.tags.includes(f.v) : true);
  const s = S.set.sort, by = s === 'title' ? (x, y) => (x.title || '\uffff').localeCompare(y.title || '\uffff', 'pl', { numeric: true }) : (x, y) => y[s] - x[s];
  return a.sort((x, y) => (f.type !== 'trash' && y.pinned - x.pinned) || by(x, y));
}
export function renderList() {
  if (!list) return; fixFilter(); const f = A.filter, head = el.querySelector('.list-head');
  if (f.type === 'files' && !A.q) {
    head.replaceChildren(h('span', null, t('recentFiles'))); list.dataset.more = '';
    list.replaceChildren(...S.recent.map(p => fileRow(p, ['-', { icon: 'x', label: t('fileForget'), action: () => A.dropRecent(p) }]))); A.paintGlow?.();
    return;
  }
  const a = visible(), cur = A.cur(); if (picked.size) { const ok = new Set(a.map(n => n.id)); for (const id of picked) if (!ok.has(id)) picked.delete(id); }
  const many = picked.size > 1, alt = A.split ? [A.act, A.alt] : [cur];
  const title = A.q ? t('search') : f.type === 'nb' ? S.notebooks.find(b => b.id === f.v)?.name : f.type === 'tag' ? '#' + f.v : t({ all: 'allNotes', pinned: 'pinned', trash: 'trash', free: 'unassigned' }[f.type]);
  const at = e => { const r = e.currentTarget.getBoundingClientRect(); return { x: r.left, y: r.bottom + 4 }; };
  if (many) head.replaceChildren(h('span', null, t('selNotes', { n: picked.size })), h('span.lh', null, btn('more', t('more'), e => A.noteMenu(group([...picked][0]), at(e))), btn('x', t('selClear'), pickNone)));
  else head.replaceChildren(h('span', null, title), f.type === 'trash' && !A.q ? (a.length ? h('button.lnk', { type: 'button', onclick: () => A.emptyTrash() }, t('emptyTrash')) : '') : h('span.lh', null, btn('export', t('expTitle'), () => A.exportBox(A.q || f.type !== 'all' ? visible().map(n => n.id) : null)), btn('sort', t('sort'), e => menu(e.currentTarget, ['modified', 'created', 'title'].map(k => ({ label: t('sort' + k[0].toUpperCase() + k.slice(1)), checked: S.set.sort === k, action: () => { S.set.sort = k; saveSettings(); renderList(); } })), { icons: false, right: true }))));
  const top = list.scrollTop, foc = list.contains(document.activeElement) && document.activeElement.dataset.id;
  list.dataset.more = a.length > limit ? '1' : '';
  const fs = filesHere().map(p => fileRow(p, fileBook(p) ? ['-', { icon: 'x', label: t('fileOutM'), action: () => A.linkFiles([p], null) }] : []));
  list.replaceChildren(...(A.q ? [] : fs), ...(a.length ? a.slice(0, limit).map(n => {
    const nb = S.notebooks.find(b => b.id === n.notebook), k = 'n:' + n.id;
    return h('button.ni' + (alt.includes(k) ? '.on' : '') + (picked.has(n.id) ? '.multi' : ''), { type: 'button', 'aria-pressed': picked.size ? String(picked.has(n.id)) : null, 'data-id': n.id, onpointerdown: e => dragNote(e, e.currentTarget, n), onclick: e => { if (e.ctrlKey || e.shiftKey) return pick(e, n); picked.clear(); anchor = n.id; if (!n.trashed) return A.openNote(n.id); renderList(); A.noteMenu(n.id, list.querySelector(`[data-id="${n.id}"]`)); }, onauxclick: e => { if (e.button === 1 && !n.trashed) A.openBeside(k); }, oncontextmenu: e => { e.preventDefault(); const ids = group(n.id); if (ids.length < 2) pickNone(); A.noteMenu(ids, { x: e.clientX, y: e.clientY }); } },
      h('b', null, n.pinned && icon('pin', 12), n.kind === 'code' && icon('code', 13), h('span', null, nameOf(n))),
      h('span.sn', null, (A.q && hits?.get(n.id)) || n.snippet || ' '), h('small', null, nb && f.type !== 'nb' && h('span.dot', { style: { background: nb.color } }), ago(n.modified)));
  }) : fs.length ? [] : [h('p.none', null, A.q ? t('emptySearch', { q: A.q }) : f.type === 'all' ? t('emptyAll') : t('emptyList'))]), ...(A.q ? fs : []));
  list.scrollTop = top; if (foc) list.querySelector(`[data-id="${CSS.escape(foc)}"]`)?.focus({ preventScroll: true }); A.paintGlow?.();
}
