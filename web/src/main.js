import { call, callFiles, on } from './host.js';
import { h, uid, debounce, basename, ext, fold, IMG, TEXT } from './util.js';
import { icon, btn, menu, closeMenu, toast, ask, confirmBox, promptBox, dialog, flash as flashEl } from './ui.js';
import { t, setLang, plural, lang } from './i18n.js';
import { applyTheme, onSystemTheme, themeIds } from './themes.js';
import './brand.js';
import { S, boot, setFail, newMeta, writeNote, readNote, patchNote, saveIndex, saveSettings, saveLayouts, saveDrafts, live, docText, nameOf, fileBook, settled } from './store.js';
import { A } from './app.js';
import { Stack, past, swap, changedIds } from './undo.js';
import { NoteView, FileView } from './views.js';
import { initSidebar, renderNav, renderList, focusSearch, swatches } from './sidebar.js';
import { toolbar, langMenu, indentMenu, formatNow } from './toolbar.js';
import { openSettings } from './settings.js';
import * as R from './rich.js';

const $ = {};
const keyN = id => 'n:' + id, keyF = p => 'f:' + p.toLowerCase();
const tab = k => A.tabs.find(x => x.key === k);
A.cur = () => A.pane && A.split ? A.alt : A.act;
A.view = () => tab(A.cur())?.view || null;
A.openView = id => tab(keyN(id))?.view || null;

/* ================= okno ================= */
function shell() {
  document.body.replaceChildren(
    $.bar = h('div.titlebar', null, $.menuB = btn('menu', '', () => mainMenu()), btn('panel', '', () => toggle('sidebar')), $.tabs = h('div.tabs', { role: 'tablist' }), btn('plus', '', e => A.newNote()), $.newMore = btn('down', '', () => newMenu($.newMore), 'slim'), h('div.drag', null, h('div.top-edge', { onmousedown: e => { e.stopPropagation(); call('win.grab', true); } })),
      h('div.win', null, btn('min', '', () => call('win.min')), $.max = btn('max', '', () => call('win.max')), btn('x', '', () => call('win.close'), 'close'))),
    $.lay = h('div.laybar', null, $.chips = h('div.chips'), $.right = h('div.lay-right')),
    $.tool = h('div.toolbar', { hidden: true }),
    $.main = h('div.main', null, $.side = h('aside.side'), $.sideGrip = h('div.vgrip'), $.panes = h('div.panes', null, $.p0 = h('div.pane'), $.pg = h('div.pgrip'), $.p1 = h('div.pane')), $.out = h('aside.outline')),
    $.status = h('div.status', null, $.stL = h('div'), $.stR = h('div')));
  $.bar.addEventListener('mousedown', e => { if (e.button || e.target.closest('button,.tab')) return; e.preventDefault(); closeMenu(); e.detail === 2 ? call('win.max') : call('win.grab', false); });
  initSidebar($.side);
  $.panes.addEventListener('mousedown', e => { const p = $.p1.contains(e.target) ? 1 : $.p0.contains(e.target) ? 0 : A.pane; if (A.split && p !== A.pane) { A.pane = p; refresh(); } }, true);
  $.panes.addEventListener('focusin', e => { const p = $.p1.contains(e.target) ? 1 : 0; if (A.split && p !== A.pane) { A.pane = p; refresh(); } });
  drag($.sideGrip, e => { S.set.sideW = Math.max(190, Math.min(460, e.clientX)); $.side.style.width = S.set.sideW + 'px'; saveSettings(); });
  drag($.pg, e => { const r = $.panes.getBoundingClientRect(); A.ratio = Math.max(.15, Math.min(.85, A.split === 'rows' ? (e.clientY - r.top) / r.height : (e.clientX - r.left) / r.width)); $.panes.style.setProperty('--r', A.ratio); saveSession(); });
  $.tabs.addEventListener('wheel', e => { $.tabs.scrollLeft += e.deltaY; }, { passive: true });
  $.chips.addEventListener('wheel', e => { $.chips.scrollLeft += e.deltaY; }, { passive: true });
}
function labels() {
  const b = $.bar.querySelectorAll('.ib'), set = (e, s) => { e.title = s; e.setAttribute('aria-label', s); };
  set(b[0], t('mMenu')); set(b[1], t('sidebar') + ' (F8)'); set($.tabs.nextSibling, t('newNote') + ' (Ctrl+N)'); set($.newMore, t('more'));
  const w = $.bar.querySelector('.win').children; set(w[0], t('min')); set(w[1], t(A.max ? 'restoreWin' : 'max')); set(w[2], t('close'));
  $.right.replaceChildren(btn('search', t('commands') + ' (Ctrl+P)', () => palette()), $.spl = btn('cols', t('split') + ' (Ctrl+\\)', () => splitMenu()), $.olb = btn('outline', t('outline') + ' (F9)', () => toggle('outline')), $.pinb = btn('pin', t('onTop'), async () => { A.top = !A.top; await call('win.top', A.top); $.pinb.classList.toggle('on', A.top); }), btn('settings', t('settings') + ' (Ctrl+,)', () => openSettings()));
  $.pinb.classList.toggle('on', !!A.top);
}
function drag(el, move) { el.onpointerdown = e => { e.preventDefault(); el.setPointerCapture(e.pointerId); el.classList.add('on'); el.onpointermove = move; el.onpointerup = el.onpointercancel = () => { el.onpointermove = null; el.classList.remove('on'); }; }; }
/** Przeciąganie kart: chwycona leci za kursorem, a pozostałe rozsuwają się, robiąc jej miejsce. */
function sortable(box, el, e, onend) {
  if (e.button || A.dragging) return; const x0 = e.clientX, y0 = e.clientY, slow = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 1; let on = false, ghost, r, last = e, raf = 0;
  const sibs = () => [...box.children].filter(c => c !== el && c.dataset.k && c.classList.contains('pinned') === el.classList.contains('pinned'));
  const step = () => {
    raf = 0; const b = box.getBoundingClientRect(); ghost.style.transform = `translate(${last.clientX - x0}px, ${last.clientY - y0}px) scale(1.03)`;
    const v = last.clientX < b.left + 24 ? -9 : last.clientX > b.right - 24 ? 9 : 0; if (v && box.scrollWidth > box.clientWidth) { box.scrollLeft += v; raf = requestAnimationFrame(step); }
    const mid = r.left + r.width / 2 + last.clientX - x0 - b.left + box.scrollLeft, s = sibs(), next = s.find(c => mid < c.offsetLeft + c.offsetWidth / 2), was = new Map(s.map(c => [c, c.offsetLeft]));
    if (next ? next.previousSibling === el : !s.length || s.at(-1).nextSibling === el) return; next ? box.insertBefore(el, next) : s.at(-1).after(el);
    for (const [c, x] of was) if (c.offsetLeft !== x) c.animate([{ transform: `translateX(${x - c.offsetLeft}px)` }, { transform: 'none' }], { duration: 170 * slow, easing: 'cubic-bezier(.2,.8,.3,1)' });
  };
  const begin = () => {
    on = A.dragging = true; r = el.getBoundingClientRect(); ghost = el.cloneNode(true); ghost.removeAttribute('data-k'); ghost.classList.add('flying'); Object.assign(ghost.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
    document.body.append(ghost); el.classList.add('gap'); document.body.classList.add('dragging'); closeMenu(); try { box.setPointerCapture(e.pointerId); } catch { }
  };
  const mv = m => { last = m; if (!on) { if (Math.hypot(m.clientX - x0, m.clientY - y0) < 5) return; begin(); } raf ||= requestAnimationFrame(step); };
  const up = async () => {
    removeEventListener('pointermove', mv); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); removeEventListener('blur', up); if (!on) return; cancelAnimationFrame(raf);
    document.body.classList.remove('dragging'); const kill = c => { c.stopImmediatePropagation(); c.preventDefault(); }; addEventListener('click', kill, { capture: true, once: true }); setTimeout(() => removeEventListener('click', kill, true));
    const z = el.getBoundingClientRect(); await ghost.animate([{ transform: ghost.style.transform }, { transform: `translate(${z.left - r.left}px, ${z.top - r.top}px)` }], { duration: 160 * slow, easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'forwards' }).finished.catch(() => {});
    ghost.remove(); el.classList.remove('gap'); A.dragging = false; onend([...box.children].map(c => c.dataset.k).filter(Boolean)); drawTabs(); drawLayouts();
  };
  addEventListener('pointermove', mv); addEventListener('pointerup', up); addEventListener('pointercancel', up); addEventListener('blur', up);
}

/* ================= cofanie ================= */
// Ctrl+Z działa tam, gdzie użytkownik ostatnio coś robił: panel z notatkami, pasek układów albo treść karty.
const H = { side: new Stack(), lay: new Stack() }; let zone = 'note', said = null;
const say = (msg, act, ms) => { said?.(); return said = toast(msg, act, ms); };
/** Zapamiętuje zmianę; msg to powiadomienie z przyciskiem „Cofnij”. */
function remember(k, e, msg) { H[k].push(e); zone = k; if (msg) e.close = toast(msg, [t('undo'), () => H[k].revert(e).then(x => x && A.glow(x.marks))]); }
async function travel(k, redo) {
  const e = await H[k][redo ? 'redo' : 'undo'](); if (!e) return false; zone = k; A.glow(e.marks);
  say(t(redo ? 'redone' : 'undone', { t: t(e.label) }), [t(redo ? 'undo' : 'redo'), () => travel(k, !redo)], 4000); return true;
}
A.undoNote = async redo => { const v = A.view(); if (!v || v.broken) return false; zone = 'note'; const r = await past(v).step(!!redo); A.viewState(v); return r; };
/** Pole tekstowe (szukanie, nazwy) ma własne cofanie systemowe. */
const ownUndo = () => { const e = document.activeElement; return !!e?.matches?.('input:not([type=checkbox]),textarea:not(.note-title)') && (zone === 'field' || !e.closest('.side')); };
async function step(redo) {
  const inNote = $.panes.contains(document.activeElement); let k = zone === 'field' ? 'side' : zone; if (k === 'note' && !A.view()) k = 'side';
  if (k !== 'note' && await travel(k, redo) || (k === 'note' || inNote) && await A.undoNote(redo)) return;
  say(t(redo ? 'nothingRedo' : 'nothingUndo'), null, 1600);
}
function zones() {
  document.addEventListener('pointerdown', e => { const c = s => e.target.closest?.(s); zone = c('.side') ? 'side' : c('.chips') ? 'lay' : c('.panes,.toolbar,.tabs,.outline,.status') ? 'note' : zone; }, true);
  document.addEventListener('input', e => { if (e.target.closest?.('.side')) zone = 'field'; }, true);
  document.addEventListener('keydown', e => { if (/^(Control|Shift|Alt|AltGraph|Meta)$/.test(e.key) || (e.ctrlKey && !e.altKey && /^[zy]$/i.test(e.key))) return; if ($.panes.contains(e.target)) zone = 'note'; else if ($.side.contains(e.target) && zone !== 'field') zone = 'side'; }, true);
}
/* Podświetlenie po cofnięciu; lista rysuje się w tym czasie od nowa, więc pamiętamy, od kiedy świeci. */
const lit = new Map();
A.glow = ids => { const now = performance.now(); lit.clear(); for (const id of ids || []) { lit.set(id, now); const n = S.notes.get(id); if (n) lit.set(n.trashed ? 'trash' : S.notebooks.some(b => b.id === n.notebook) ? n.notebook : '', now); } document.querySelectorAll('.side .undone, .laybar .undone').forEach(e => e.classList.remove('undone')); A.paintGlow(); $.side.querySelector('.ni.undone')?.scrollIntoView({ block: 'nearest' }); setTimeout(() => { if ([...lit.values()][0] === now) { lit.clear(); document.querySelectorAll('.side .undone, .laybar .undone').forEach(e => e.classList.remove('undone')); } }, 1700); };
A.paintGlow = () => { const now = performance.now(); for (const [id, t0] of lit) { const q = CSS.escape(id); for (const e of document.querySelectorAll(id ? `.side [data-id="${q}"], .side [data-drop="${q}"], .laybar [data-k="${q}"]` : '.side [data-drop=""]')) if (!e.classList.contains('undone')) { e.style.animationDelay = Math.round(t0 - now) + 'ms'; e.classList.add('undone'); } } };

/** Zmienia opis wielu notatek naraz; te, które idą do kosza, najpierw zamyka. */
async function apply(ids, get) {
  const shut = A.tabs.filter(x => x.type === 'note' && ids.includes(x.ref) && get(x.ref).trashed); if (shut.length) await closeMany(shut);
  const jobs = ids.filter(id => S.notes.has(id) && !(get(id).trashed && tab(keyN(id)))).map(id => { const v = A.openView(id), j = patchNote(id, { ...get(id) }, v); v?.paintMeta(); return j; }); lists(); await Promise.all(jobs);
}
/** Zmiana notatek z cofaniem. Z podaną kartą (v) trafia do historii tej notatki, a bez niej do historii panelu. */
A.edit = async (ids, p, label, msg, v, more) => {
  const ks = Object.keys(p); ids = ids.filter(id => { const n = S.notes.get(id); return n && ks.some(k => JSON.stringify(n[k]) !== JSON.stringify(p[k])); }); if (!ids.length) return;
  const was = new Map(ids.map(id => [id, Object.fromEntries(ks.map(k => [k, S.notes.get(id)[k]]))])), e = { label, marks: ids, undo: async () => { await apply(ids, id => was.get(id)); await more?.undo?.(); }, redo: () => apply(ids, () => p) };
  if (v) { const lightUp = f => async () => { await f(); const m = A.openView(ids[0])?.metaEl; if (m) for (const c of 'tags' in p ? m.querySelectorAll('.tag,.ghost') : m.querySelectorAll('.nb')) flashEl(c); }; e.undo = lightUp(e.undo); e.redo = lightUp(e.redo); const q = past(v); q.add(e); zone = 'note'; if (msg) e.close = toast(msg, [t('undo'), () => q.revert(e).then(() => A.viewState(v))]); A.viewState(v); } else remember('side', e, msg);
  await apply(ids, () => p);
};
/** Notesy: zapisuje różnicę listy, a razem z nią przypisanie podanych notatek. */
A.editBooks = async (label, fn, msg, ids = [], nb) => {
  const a = structuredClone(S.notebooks); fn(); const b = structuredClone(S.notebooks), marks = changedIds(a, b), was = new Map(ids.map(id => [id, { notebook: S.notes.get(id)?.notebook ?? null, trashed: S.notes.get(id)?.trashed || 0 }])), to = { notebook: nb, trashed: 0 }; if (!marks.length) return;
  const done = async (from, into, get) => { S.notebooks = swap(S.notebooks, from, into); saveIndex(); if (ids.length) await apply(ids, get); lists(true); };
  if (nb === null) for (const id of ids) was.get(id).keep = true; // usunięcie notesu nie wyciąga notatek z kosza
  const get = id => { const w = was.get(id); return w.keep ? { notebook: null } : to; }, back = id => { const { keep, ...w } = was.get(id); return keep ? { notebook: w.notebook } : w; };
  remember('side', { label, marks: [...marks, ...ids.slice(0, 200)], undo: () => done(b, a, back), redo: () => done(a, b, get) }, msg);
  saveIndex(); lists(true); if (ids.length) await apply(ids, get);
};
/** Układy: jak wyżej, dla paska układów. */
function editLays(label, fn, msg) {
  const a = structuredClone(S.layouts), ia = A.layout; fn(); const b = structuredClone(S.layouts), ib = A.layout, draw = () => { saveLayouts(); drawLayouts(); saveSession(); }; draw(); if (JSON.stringify(a) === JSON.stringify(b)) { if (msg) toast(msg); return; }
  const go = (from, to, id, cur) => () => { S.layouts = swap(S.layouts, from, to); if (A.layout === cur) A.layout = id; draw(); };
  remember('lay', { label, marks: changedIds(a, b), undo: go(b, a, ia, ib), redo: go(a, b, ib, ia) }, msg);
}
A.dropRecent = p => { const i = S.recent.indexOf(p), draw = () => { saveIndex(); lists(true); }, redo = () => { S.recent = S.recent.filter(x => x !== p); draw(); }; remember('side', { label: 'uRecent', redo, undo: () => { if (!S.recent.includes(p)) S.recent.splice(i, 0, p); draw(); } }); redo(); };
/** Przypisuje pliki z dysku do notesu (nb) albo z niego wyjmuje (null). Sam plik zostaje na swoim miejscu. */
A.linkFiles = (ps, nb) => {
  const low = p => p.toLowerCase(), ks = new Set(ps.map(low)), was = S.files.filter(f => ks.has(low(f.path))), now = nb ? [...ks].map(k => ({ path: ps.find(p => low(p) === k), notebook: nb })) : [];
  if (was.length === now.length && now.every(f => was.some(x => low(x.path) === low(f.path) && x.notebook === f.notebook))) return;
  const put = l => { S.files = [...S.files.filter(f => !ks.has(low(f.path))), ...l]; saveIndex(); lists(true); if (A.view()) A.viewState(A.view()); }, n = ks.size > 1 ? plural(ks.size, 'filesN') : `„${basename(ps[0])}”`;
  remember('side', { label: 'uFile', marks: [...ks].map(k => 'f:' + k), undo: () => put(was), redo: () => put(now) }, nb ? t('fileIn', { f: n, n: S.notebooks.find(b => b.id === nb)?.name }) : t('fileOut', { f: n })); put(now);
};
const bookItems = ps => { const cur = fileBook(ps[0])?.id || null; return [{ label: t('noNotebook'), icon: 'x', checked: !cur, action: () => A.linkFiles(ps, null) }, ...S.notebooks.map(b => ({ label: b.name, swatch: b.color, checked: b.id === cur, action: () => A.linkFiles(ps, b.id) })), '-', { icon: 'plus', label: t('newNotebook'), action: () => A.newNotebook([], ps) }]; };
A.bookMenu = (ps, at) => menu(at, bookItems(ps));
/** Menu pliku z listy; extra: dodatkowe pozycje na końcu. */
A.fileMenu = (p, at, extra = []) => menu(at, [{ icon: 'folder', label: t('open'), action: () => A.openFile(p) }, { icon: 'cols', label: t('openBeside'), action: () => { addTab('file', p); A.openBeside(keyF(p)); } }, '-', { icon: 'notebook', label: t('fileBook'), sub: () => bookItems([p]) }, { icon: 'folder', label: t('reveal'), action: () => call('path.reveal', p) }, { icon: 'copy', label: t('copyPath'), action: () => navigator.clipboard.writeText(p) }, ...extra]);
A.addFiles = async nb => { const ps = await call('open.dialog', null); if (ps.length) A.linkFiles(ps, nb); };
A.imported = ids => { if (ids.length) remember('side', { label: 'uImport', marks: ids, undo: () => apply(ids, () => ({ trashed: Date.now() })), redo: () => apply(ids, () => ({ trashed: 0 })) }); };

/* ================= karty ================= */
const tabName = x => x.type === 'note' ? nameOf(S.notes.get(x.ref)) : basename(x.ref);
function drawTabs() {
  if (A.dragging) return; // po puszczeniu karty rysujemy od nowa
  const cur = A.cur();
  $.tabs.replaceChildren(...A.tabs.map(x => {
    const on = x.key === A.act || (A.split && x.key === A.alt), dirty = x.type === 'file' && (x.view ? x.view.dirty : !!S.drafts[x.ref.toLowerCase()]);
    const el = h('div.tab' + (on ? '.on' : '') + (x.key === cur ? '.cur' : '') + (x.pinned ? '.pinned' : '') + (dirty ? '.dirty' : ''), { role: 'tab', 'aria-selected': String(x.key === cur), 'data-k': x.key, title: x.type === 'file' ? x.ref : tabName(x), onclick: () => activate(x.key), onauxclick: e => { if (e.button === 1) closeTab(x.key); }, onmousedown: e => { if (e.button === 1) e.preventDefault(); }, onpointerdown: e => { if (!e.target.closest('button')) sortable($.tabs, el, e, o => { A.tabs.sort((a, b) => o.indexOf(a.key) - o.indexOf(b.key)); changedTabs(); }); }, oncontextmenu: e => { e.preventDefault(); tabMenu(x, { x: e.clientX, y: e.clientY }); } },
      icon(x.pinned ? 'pin' : x.type === 'file' || S.notes.get(x.ref)?.kind === 'code' ? 'code' : 'note', 14), h('span', null, tabName(x)), !x.pinned && h('button.tx', { type: 'button', title: t('closeTab') + ' (Ctrl+W)', 'aria-label': t('closeTab'), onclick: e => { e.stopPropagation(); closeTab(x.key); } }, icon('x', 13)));
    return el;
  }));
  $.tabs.querySelector('.cur')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
function tabMenu(x, at) {
  const i = A.tabs.indexOf(x);
  menu(at, [
    { icon: x.pinned ? 'unpin' : 'pin', label: t(x.pinned ? 'unpinTab' : 'pinTab'), action: () => { x.pinned = !x.pinned; A.tabs.sort((a, b) => !!b.pinned - !!a.pinned); changedTabs(); } },
    { icon: 'cols', label: t('openBeside'), disabled: A.tabs.length < 2 && !A.split, action: () => A.openBeside(x.key) },
    ...(x.type === 'file' ? ['-', { icon: 'folder', label: t('reveal'), action: () => call('path.reveal', x.ref) }, { icon: 'copy', label: t('copyPath'), action: () => navigator.clipboard.writeText(x.ref) }, { icon: 'notebook', label: t('fileBook'), sub: () => bookItems([x.ref]) }, { icon: 'note', label: t('toNote'), action: async () => { const v = await ensure(x); if (v) A.newNote({ kind: 'code', title: v.name, lang: v.code.opts.lang || 'plain' }, { code: v.text() }); } }] : ['-', { icon: 'more', label: t('more'), action: () => setTimeout(() => A.noteMenu(x.ref, at)) }]), '-',
    { icon: 'x', label: t('closeTab'), key: 'Ctrl+W', action: () => closeTab(x.key) }, { label: t('closeOthers'), disabled: A.tabs.length < 2, action: () => closeMany(A.tabs.filter(y => y !== x && !y.pinned)) }, { label: t('closeRight'), disabled: i === A.tabs.length - 1, action: () => closeMany(A.tabs.slice(i + 1).filter(y => !y.pinned)) },
    { icon: 'undoTrash', label: t('reopen'), key: 'Ctrl+Shift+T', disabled: !A.closed.length, action: reopen }]);
}
function addTab(type, ref, near = true) {
  const key = type === 'note' ? keyN(ref) : keyF(ref); let x = tab(key);
  if (!x) { x = { key, type, ref, pinned: false, view: null }; const i = near ? A.tabs.findIndex(y => y.key === A.cur()) : -1, pins = A.tabs.filter(y => y.pinned).length; A.tabs.splice(i < 0 ? A.tabs.length : Math.max(i + 1, pins), 0, x); }
  return x;
}
async function ensure(x) {
  if (x.view) { await x.loading; return x.view; }
  const v = x.type === 'note' ? (S.notes.has(x.ref) ? new NoteView(x.ref) : null) : new FileView(x.ref);
  if (!v) { drop(x); return null; }
  x.view = v; x.loading = v.load();
  try { await x.loading; } catch (e) { x.view = null; drop(x); toast(t('openErr', { n: tabName(x), e: e.message })); return null; }
  if (v.reject) {
    x.view = null; drop(x); const n = basename(x.ref);
    if (IMG.test(ext(n)) || await ask(t(v.reject, { n }), [[true, t('attach'), 'primary']])) attachNew(await R.attPaths([x.ref]));
    return null;
  }
  if (!tab(x.key)) { v.destroy(); return null; }
  return v;
}
function drop(x) { A.tabs = A.tabs.filter(y => y !== x); if (A.act === x.key) A.act = null; if (A.alt === x.key) A.alt = null; if (!A.act && !A.alt && A.tabs.length) A.act = A.tabs.at(-1).key; changedTabs(); show(); }
async function activate(key, focus = true) {
  const x = tab(key); if (!x) return;
  if (A.split && key === A.act) A.pane = 0; else if (A.split && key === A.alt) A.pane = 1; else if (A.split && A.pane) A.alt = key; else A.act = key;
  x.used = Date.now(); changedTabs();
  await show(); if (focus && A.cur() === key) x.view?.focus();
}
/** Pokazuje aktywne karty w panelach; edytory są tworzone dopiero, gdy są potrzebne. */
async function show() {
  const want = [A.act, A.split ? A.alt : null], pane = [$.p0, $.p1];
  $.panes.dataset.split = A.split; $.panes.style.setProperty('--r', A.ratio);
  await Promise.all(want.map(async (k, i) => {
    const x = k && tab(k), v = x && await ensure(x);
    if ([A.act, A.split ? A.alt : null][i] !== k) return;
    for (const c of [...pane[i].children]) if (c !== v?.el) { const o = A.tabs.find(y => y.view?.el === c); if (o) keepScroll(o.view); c.remove(); }
    if (v) { if (v.el.parentElement !== pane[i]) { keepScroll(v); pane[i].append(v.el); restoreScroll(v); v.fit?.(); } }
    else if (!k) pane[i].append(i ? h('div.empty', null, h('p', null, t('splitEmpty'))) : home());
  }));
  // Dawno nieużywane edytory zwalniają pamięć.
  const idle = A.tabs.filter(x => x.view && !want.includes(x.key) && !(x.type === 'file' && x.view.dirty)).sort((a, b) => b.used - a.used).slice(10);
  for (const x of idle) if (await x.view?.save()) { x.view.destroy(); x.view = null; }
  refresh();
}
const scr = v => v.scroller || v.el.querySelector('.cm-scroller');
const keepScroll = v => { const s = scr(v); if (s?.isConnected) v.top = s.scrollTop; };
const restoreScroll = v => { const s = scr(v); if (s && v.top) { s.scrollTop = v.top; requestAnimationFrame(() => { s.scrollTop = v.top; }); } };
function refresh() {
  $.p0.classList.toggle('cur', !A.split || !A.pane); $.p1.classList.toggle('cur', !!A.split && !!A.pane);
  drawTabs(); drawLayouts(); renderList(); $.spl?.classList.toggle('on', !!A.split); viewState.flush(); viewState(); outline(); toolbar($.tool, A.view());
  document.title = (A.cur() ? tabName(tab(A.cur()) || { type: 'file', ref: '' }) + ' - ' : '') + 'NotesOmega';
}
const changedTabs = () => { drawTabs(); drawLayouts(); saveSession(); };
async function closeTab(key, quiet) {
  const x = tab(key); if (!x) return true;
  if (x.type === 'file' && (x.view?.dirty || S.drafts[x.ref.toLowerCase()])) {
    const v = await ensure(x); if (!v) return true; await activate(key, false);
    const r = await ask(t('closeDirty', { n: v.name }), [['save', t('save'), 'primary'], ['no', t('dontSave')]]);
    if (!r) return false; if (r === 'save' && !await v.save(true)) return false;
    if (r === 'no') { v.dirty = false; v.check.cancel(); delete S.drafts[v.key]; saveDrafts(); }
  } else if (x.view && !await x.view.save()) return false;
  const i = A.tabs.indexOf(x); A.tabs.splice(i, 1);
  // Pustej, nigdy niewypełnionej notatki nie ma po co trzymać.
  const m = x.type === 'note' && S.notes.get(x.ref), blank = m && !m.title && !m.snippet && !m.tags.length && x.view && !x.view.broken && !x.view.text().trim();
  x.view?.destroy(); x.view = null;
  if (blank) { S.notes.delete(m.id); saveIndex(); call('note.purge', [m.id]).catch(() => {}); lists(); } else { A.closed.push({ type: x.type, ref: x.ref, i }); A.closed = A.closed.slice(-30); }
  const free = A.tabs.filter(y => y.key !== A.act && y.key !== A.alt), next = (A.tabs[i] && free.includes(A.tabs[i]) ? A.tabs[i] : free[Math.min(i, free.length) - 1] || free[0])?.key || null;
  if (A.alt === key) { A.alt = next; } else if (A.act === key) { if (!next && A.split && A.alt) { A.act = A.alt; A.alt = null; } else A.act = next; }
  if (A.split && !A.alt && !quiet) { A.split = ''; A.pane = 0; }
  if (!quiet) { changedTabs(); await show(); A.view()?.focus(); }
  return true;
}
async function closeMany(a) { for (const x of [...a]) if (!await closeTab(x.key, true)) break; if (A.split && !A.alt) { A.split = ''; A.pane = 0; } changedTabs(); await show(); }
async function reopen() { let c; while ((c = A.closed.pop())) { if (c.type === 'note' && (!S.notes.has(c.ref) || S.notes.get(c.ref).trashed)) continue; return activate(addTab(c.type, c.ref).key); } }
const cycle = d => { const i = A.tabs.findIndex(x => x.key === A.cur()), n = A.tabs.length; if (n) activate(A.tabs[(i + d + n) % n].key); };

/* ================= podział widoku ================= */
function setSplit(s) { if (s && !A.split) { A.split = s; const o = A.tabs.filter(x => x.key !== A.act).sort((a, b) => (b.used || 0) - (a.used || 0))[0]; A.alt = o?.key || null; A.pane = o ? 0 : 1; } else if (!s) { if (A.pane && A.alt) A.act = A.alt; A.alt = null; A.pane = 0; A.split = ''; } else A.split = s; changedTabs(); show(); }
const splitMenu = () => menu($.spl, [{ icon: 'cols', label: t('splitRight'), checked: A.split === 'cols', action: () => setSplit('cols') }, { icon: 'rows', label: t('splitDown'), checked: A.split === 'rows', action: () => setSplit('rows') }, A.split && { icon: 'x', label: t('splitOff'), action: () => setSplit('') }]);
A.openBeside = async key => {
  if (key.startsWith('n:')) addTab('note', key.slice(2));
  if (!A.split) { if (A.act === key) A.act = A.tabs.find(x => x.key !== key)?.key || null; A.split = 'cols'; } else if (A.act === key) { [A.act, A.alt] = [A.alt, A.act]; }
  if (A.alt !== key) A.alt = key; if (A.act === A.alt) A.act = null; A.pane = 1; changedTabs(); await show(); A.view()?.focus();
};

/* ================= układy (zakładki) ================= */
const snap = () => ({ tabs: A.tabs.map(x => ({ type: x.type, ref: x.ref, pinned: !!x.pinned })), act: A.act, alt: A.alt, split: A.split, ratio: A.ratio });
const sig = s => JSON.stringify([s.tabs.map(x => [x.type, x.ref, !!x.pinned]), s.split || '']);
function drawLayouts() {
  if (!$.chips || A.dragging) return; const cur = S.layouts.find(l => l.id === A.layout), dif = cur && sig(cur) !== sig(snap());
  $.chips.replaceChildren(btn('star', t('saveLayoutTip'), saveLayout), ...(S.layouts.length ? S.layouts.map(l => {
    const el = h('button.lay' + (l.id === A.layout ? '.on' : ''), { type: 'button', 'data-k': l.id, title: l.tabs.map(x => tabName(x)).slice(0, 12).join('\n') + (l.id === A.layout && dif ? '\n\n' + t('layoutChanged') : ''), onclick: () => openLayout(l), onauxclick: e => { if (e.button === 1) openLayout(l, true); }, onpointerdown: e => sortable($.chips, el, e, o => editLays('uLayOrder', () => { S.layouts.sort((a, b) => o.indexOf(a.id) - o.indexOf(b.id)); })), oncontextmenu: e => { e.preventDefault(); layoutMenu(l, { x: e.clientX, y: e.clientY }); } },
      h('span.dot', { style: { background: l.color } }), h('span', null, l.name), l.id === A.layout && dif && h('i.mod'));
    return el;
  }) : [h('span.lay-hint', null, t('layoutHint'))])); A.paintGlow();
}
async function saveLayout() {
  if (!A.tabs.length) return toast(t('nothingOpen'));
  const name = await promptBox(t('layoutName'), S.notebooks.find(b => b.id === S.notes.get(A.act?.slice(2))?.notebook)?.name || ''); if (!name) return;
  const pal = ['#e5484d', '#3e8ef7', '#46a758', '#f2994a', '#8e4ec6', '#12a594', '#e6b800'], l = { id: uid(), name, color: pal[S.layouts.length % pal.length], ...snap() };
  editLays('uLayNew', () => { S.layouts.push(l); A.layout = l.id; }, t('layoutSaved', { t: name }));
}
function layoutMenu(l, at) {
  const m = menu(at, [{ icon: 'layers', label: t('layoutOpen'), action: () => openLayout(l) }, { icon: 'plus', label: t('layoutAdd'), action: () => openLayout(l, true) }, { icon: 'save', label: t('layoutUpdate'), disabled: !A.tabs.length, action: () => editLays('uLaySave', () => { Object.assign(l, snap()); A.layout = l.id; }, t('layoutSaved', { t: l.name })) }, { icon: 'edit', label: t('rename'), action: async () => { const v = await promptBox(t('layoutName'), l.name); if (v) editLays('uLayName', () => { l.name = v; }); } },
    { el: swatches(l.color, c => { m.close(); editLays('uLayColor', () => { l.color = c; }); }) }, '-', { icon: 'trash', label: t('layoutDel'), danger: true, action: () => editLays('uLayDel', () => { S.layouts = S.layouts.filter(x => x.id !== l.id); }, t('layoutDeleted', { t: l.name })) }]);
}
const okRef = x => x.type === 'file' || (S.notes.has(x.ref) && !S.notes.get(x.ref).trashed);
async function setTabs(s) {
  for (const x of A.tabs) if (x.view && !s.tabs.some(y => (y.type === 'note' ? keyN(y.ref) : keyF(y.ref)) === x.key)) { if (!await x.view.save()) return false; x.view.destroy(); x.view = null; }
  const old = A.tabs, tabs = s.tabs.filter(okRef);
  A.tabs = tabs.map(x => { const key = x.type === 'note' ? keyN(x.ref) : keyF(x.ref); return old.find(y => y.key === key && ((y.pinned = !!x.pinned), true)) || { key, type: x.type, ref: x.ref, pinned: !!x.pinned, view: null }; });
  const has = k => A.tabs.some(x => x.key === k) ? k : null;
  A.act = has(s.act) || A.tabs[0]?.key || null; A.alt = has(s.alt); A.split = A.alt && A.alt !== A.act ? s.split || '' : ''; if (!A.split) A.alt = null; A.ratio = s.ratio || .5; A.pane = 0;
  changedTabs(); await show(); A.view()?.focus(); return tabs.length === s.tabs.length;
}
async function openLayout(l, add) {
  if (add) { for (const x of l.tabs.filter(okRef)) addTab(x.type, x.ref, false); if (!A.act) A.act = A.tabs[0]?.key; changedTabs(); return show(); }
  const before = { ...snap(), id: A.layout }, same = sig(before) === sig(l); A.layout = l.id;
  const all = await setTabs(l);
  if (!all) toast(t('layoutMissing'));
  // Karty z niezapisanymi plikami nie giną: szkice zostają na dysku, a do poprzednich kart można wrócić.
  if (same || !before.tabs.length) return; let after = null;
  const e = { label: 'uLayOpen', undo: () => { after = snap(); A.layout = before.id; return setTabs(before); }, redo: () => { A.layout = l.id; return setTabs(after); } }; H.lay.push(e); zone = 'lay';
  if (!S.layouts.some(x => sig(x) === sig(before))) e.close = toast(t('layoutOpened', { t: l.name }), [t('layoutBack'), () => H.lay.revert(e)]);
}
const saveSession = debounce(() => call('doc.write', 'session', JSON.stringify({ ...snap(), layout: A.layout })).catch(A.saveFailed), 400);

/* ================= notatki ================= */
const TPL = {
  tplTodo: () => ({ h: t('todoH'), k: () => task() }), tplMeet: () => ({ h: t('meetH'), k: i => i === 2 ? task() : bul(), d: 1 }), tplJournal: () => ({ h: t('jourH'), k: () => par(), d: 1 }), tplProject: () => ({ h: t('projH'), k: i => i === 1 ? task() : i === 3 ? bul() : par() }),
};
const par = s => ({ type: 'paragraph', ...(s ? { content: [{ type: 'text', text: s }] } : {}) }), bul = () => ({ type: 'bulletList', content: [{ type: 'listItem', content: [par()] }] }), task = () => ({ type: 'taskList', content: [{ type: 'taskItem', attrs: { checked: false }, content: [par()] }] });
const tplDoc = k => { const x = TPL[k](); return { type: 'doc', content: x.h.split('|').flatMap((s, i) => [{ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: s }] }, x.k(i)]) }; };
A.newNote = async (p = {}, body) => {
  const f = A.filter, m = newMeta({ notebook: f.type === 'nb' ? f.v : null, tags: f.type === 'tag' ? [f.v] : [], ...p });
  if (m.kind === 'code' && !m.lang) m.lang = 'auto';
  await writeNote(m, body || (m.kind === 'code' ? { code: '' } : { doc: R.emptyDoc() }), false);
  const x = addTab('note', m.id); await activate(x.key, false); if (f.type === 'trash' || f.type === 'files') A.filter = { type: 'all' }; lists(); x.view?.focus(); return x.view;
};
const newMenu = at => menu(at, [{ icon: 'note', label: t('newNote'), key: 'Ctrl+N', action: () => A.newNote() }, { icon: 'code', label: t('newCode'), key: 'Ctrl+Shift+N', action: () => A.newNote({ kind: 'code' }) }, { icon: 'folder', label: t('openFile'), key: 'Ctrl+O', action: openDialog }, { icon: 'export', label: t('importMd'), action: importFile }, { icon: 'zip', label: t('impZip'), action: A.importPack }, { icon: 'export', label: t('expZip'), action: () => A.exportBox() }, '-', { head: t('newFrom') }, ...Object.keys(TPL).map(k => ({ icon: 'tpl', label: t(k), action: () => fromTpl(k) }))]);
const saveAs = async () => { const v = A.view(); if (!v || v.broken) return; (await import('./saveas.js')).saveAsBox(v); };
/** Główne menu programu, jak w innych edytorach. */
function mainMenu() {
  const v = A.view(), ok = v && !v.broken, q = v && past(v), flag = (k, label, key) => ({ label: t(label), key, checked: !!S.set[k], action: () => toggle(k) }), lines = (label, sub, icon, subIcons) => ({ label: t(label), sub, icon, subIcons });
  const file = () => [{ icon: 'note', label: t('newNote'), key: 'Ctrl+N', action: () => A.newNote() }, { icon: 'code', label: t('newCode'), key: 'Ctrl+Shift+N', action: () => A.newNote({ kind: 'code' }) }, lines('newFrom', () => Object.keys(TPL).map(k => ({ icon: 'tpl', label: t(k), action: () => fromTpl(k) })), 'tpl'), '-',
    { icon: 'folder', label: t('openFile'), key: 'Ctrl+O', action: openDialog }, { ...lines('recentFiles', () => S.recent.slice(0, 15).map(p => ({ icon: 'code', label: basename(p), tip: p, action: () => A.openFile(p) })), 'history'), disabled: !S.recent.length }, { icon: 'zip', label: t('impZip'), action: A.importPack }, '-',
    { icon: 'save', label: t('kSaveFile'), key: 'Ctrl+S', disabled: !ok, action: A.save }, { icon: 'save', label: t('saveAs'), key: 'F12', disabled: !ok, action: saveAs }, { icon: 'zip', label: t('expZip'), action: () => A.exportBox() }, '-',
    v?.kind === 'file' && lines('fileBook', () => bookItems([v.path]), 'notebook'), v?.meta && { icon: 'notebook', label: t('moveTo'), action: () => setTimeout(() => A.moveMenu(v.id, $.menuB, v)) }, { icon: 'x', label: t('closeTab'), key: 'Ctrl+W', disabled: !v, action: () => closeTab(A.cur()) }, { icon: 'undoTrash', label: t('reopen'), key: 'Ctrl+Shift+T', disabled: !A.closed.length, action: reopen }, { icon: 'x', label: t('mClose'), action: () => call('win.close') }];
  const edit = () => [{ icon: 'undo', label: t('undo'), key: 'Ctrl+Z', disabled: !q?.can(), action: () => A.undoNote() }, { icon: 'redo', label: t('redo'), key: 'Ctrl+Shift+Z', disabled: !q?.can(true), action: () => A.undoNote(true) }, '-', { icon: 'search', label: t('find'), key: 'Ctrl+F', disabled: !ok, action: () => findBar() }, { label: t('replace'), key: 'Ctrl+H', disabled: !ok, action: () => findBar(true) }, { label: t('kSearchAll'), key: 'Ctrl+Shift+F', action: searchAll }, '-', { icon: 'date', label: t('datetime'), key: 'F5', disabled: !ok, action: putDate }];
  const view = () => [flag('sidebar', 'sidebar', 'F8'), flag('outline', 'outline', 'F9'), flag('minimap', 'minimap'), flag('toolbar', 'toolbar'), flag('layoutBar', 'layoutBar'), flag('statusBar', 'statusBar'), '-', { label: t('splitRight'), key: 'Ctrl+\\', checked: A.split === 'cols', action: () => setSplit(A.split === 'cols' ? '' : 'cols') }, { label: t('splitDown'), checked: A.split === 'rows', action: () => setSplit(A.split === 'rows' ? '' : 'rows') }, { label: t('focusMode'), key: 'F11', action: focusMode }, '-',
    { label: t('mBigger'), key: 'Ctrl +', action: () => zoom(1) }, { label: t('mSmaller'), key: 'Ctrl −', action: () => zoom(-1) }, lines('theme', () => ['system', ...themeIds].map(x => ({ label: x === 'system' ? t('themeSystem') : t('th_' + x), checked: S.set.theme === x, action: () => { S.set.theme = x; saveSettings(); A.apply('theme'); } })), null, false)];
  const tools = () => [{ icon: 'cmd', label: t('commands'), key: 'Ctrl+P', action: palette }, v?.code && { icon: 'wand', label: t('formatDoc'), key: 'Alt+Shift+F', action: formatNow }, v?.meta && { icon: 'history', label: t('history'), action: () => historyBox(v.id) }, { icon: 'star', label: t('saveLayout'), key: 'Ctrl+Shift+D', action: saveLayout }, '-', { icon: 'data', label: t('sData'), action: () => openSettings('data') }, { icon: 'settings', label: t('settings'), key: 'Ctrl+,', action: () => openSettings() }];
  const help = () => [{ icon: 'keys', label: t('shortcuts'), key: 'F1', action: () => openSettings('keys') }, { icon: 'info', label: t('sAbout'), action: () => openSettings('about') }];
  menu($.menuB, [lines('mFile', file), lines('mEdit', edit), lines('mView', view, null, false), lines('mTools', tools), lines('mHelp', help)], { icons: false });
}
const fromTpl = k => A.newNote({ title: t(k) + (TPL[k]().d ? ' ' + new Date().toLocaleDateString(lang(), { day: 'numeric', month: 'long' }) : '') }, { doc: tplDoc(k) });
A.openNote = id => { const n = S.notes.get(id); if (n && !n.trashed) return activate(addTab('note', id).key); };
async function attachNew(atts) { if (!atts.length) return; const v = await A.newNote({ title: atts.length === 1 ? atts[0].name.replace(/\.[^.]+$/, '') : '' }); R.insertAtts(v.ed, atts); }
/** Nowy notes, od razu z podanymi notatkami. */
A.newNotebook = async (ids = [], files = []) => { const n = await promptBox(t('notebookName'), ''); if (!n) return; const pal = ['#3e8ef7', '#46a758', '#f2994a', '#8e4ec6', '#e5484d', '#12a594', '#e6b800'], b = { id: uid(), name: n, color: pal[S.notebooks.length % pal.length] }; await A.editBooks('uNbNew', () => { S.notebooks.push(b); }, ids.length ? moved(ids, n) : null, ids, b.id); if (files.length) A.linkFiles(files, b.id); };
const moved = (ids, name) => ids.length > 1 ? t(name ? 'movedToN' : 'movedOutN', { c: plural(ids.length, 'notesN'), n: name }) : t(name ? 'movedTo' : 'movedOut', { n: name });
A.move = (ids, nb, v) => A.edit(ids, ids.some(id => S.notes.get(id)?.trashed) ? { notebook: nb, trashed: 0 } : { notebook: nb }, 'uMove', moved(ids, nb && S.notebooks.find(b => b.id === nb)?.name), v);
A.moveMenu = (ids, at, v) => { ids = [ids].flat(); const cur = S.notes.get(ids[0])?.notebook || null, all = ids.every(id => (S.notes.get(id)?.notebook || null) === cur); menu(at, [{ label: t('noNotebook'), icon: 'x', checked: all && !cur, action: () => A.move(ids, null, v) }, ...S.notebooks.map(b => ({ label: b.name, swatch: b.color, checked: all && b.id === cur, action: () => A.move(ids, b.id, v) })), '-', { icon: 'plus', label: t('newNotebook'), action: () => A.newNotebook(ids) }]); };
A.trash = async ids => {
  ids = [ids].flat().filter(id => S.notes.has(id) && !S.notes.get(id).trashed); if (!ids.length) return; const open = A.tabs.filter(x => x.type === 'note' && ids.includes(x.ref)).map(x => x.ref), act = A.cur()?.slice(2);
  await closeMany(A.tabs.filter(x => x.type === 'note' && ids.includes(x.ref))); ids = ids.filter(id => S.notes.has(id) && !tab(keyN(id))); if (!ids.length) return; // puste notatki znikają przy zamykaniu
  const reopen = async () => { const a = open.filter(id => S.notes.get(id) && !S.notes.get(id).trashed); for (const id of a) addTab('note', id, false); if (a.includes(act) || a.length && !A.cur()) await activate(keyN(a.includes(act) ? act : a[0]), false); else changedTabs(); }; // karta wraca, ale nie zabiera miejsca tej, którą się teraz czyta
  await A.edit(ids, { trashed: Date.now(), pinned: false }, 'uTrash', ids.length > 1 ? t('trashedN', { c: plural(ids.length, 'notesN') }) : t('trashed', { t: nameOf(S.notes.get(ids[0])) }), null, { undo: reopen });
};
A.restore = ids => A.edit(ids, { trashed: 0 }, 'uRestore', ids.length > 1 ? t('restoredN', { c: plural(ids.length, 'notesN') }) : null);
/** Usunięte na zawsze znikają z dysku dopiero przy zamykaniu programu, więc do tego czasu można je cofnąć. */
function purge(ids) {
  const it = ids.map(id => S.notes.get(id)).filter(Boolean), redo = () => { for (const n of it) { S.notes.delete(n.id); S.gone.set(n.id, n); } saveIndex(); lists(); };
  remember('side', { label: 'uPurge', purge: true, marks: ids, redo, undo: () => { for (const n of it) if (S.gone.delete(n.id)) S.notes.set(n.id, n); saveIndex(); lists(); }, drop: () => erase(it.map(n => n.id)) }, t('purged', { c: plural(it.length, 'notesN') })); redo();
}
async function erase(ids) { if (!ids.length) return; await call('note.purge', ids); for (const id of ids) S.gone.delete(id); saveIndex(); }
A.forget = async () => { H.side.forget(e => e.purge); await erase([...S.gone.keys()]).catch(() => {}); };
A.emptyTrash = async () => { const a = [...S.notes.values()].filter(n => n.trashed); if (await confirmBox(t('emptyTrashQ', { n: a.length }), t('emptyTrash'), true)) purge(a.map(n => n.id)); };
function manyMenu(ids, at) {
  const ns = ids.map(id => S.notes.get(id)).filter(Boolean), pin = ns.some(n => !n.pinned), c = plural(ns.length, 'notesN');
  if (ns[0]?.trashed) return menu(at, [{ head: c }, { icon: 'undoTrash', label: t('restore'), action: () => A.restore(ids) }, { icon: 'trash', label: t('purge'), danger: true, action: async () => { if (await confirmBox(t('purgeNQ', { c }), t('purge'), true)) purge(ids); } }]);
  menu(at, [{ head: c }, { icon: pin ? 'pin' : 'unpin', label: t(pin ? 'pin' : 'unpin'), action: () => A.edit(ids, { pinned: pin }, 'uPin') }, { icon: 'notebook', label: t('moveTo'), action: () => setTimeout(() => A.moveMenu(ids, at)) }, { icon: 'zip', label: t('expZip'), action: () => A.exportBox(ids) }, '-', { icon: 'trash', label: t('toTrash'), key: 'Del', danger: true, action: () => A.trash(ids) }]);
}
A.noteMenu = (id, at) => {
  if (Array.isArray(id)) { if (id.length > 1) return manyMenu(id, at); id = id[0]; }
  const n = S.notes.get(id); if (!n) return;
  if (n.trashed) return menu(at, [{ icon: 'undoTrash', label: t('restore'), action: async () => { await A.restore([id]); A.openNote(id); } }, { icon: 'trash', label: t('purge'), danger: true, action: async () => { if (await confirmBox(t('purgeQ', { t: nameOf(n) }), t('purge'), true)) purge([id]); } }]);
  menu(at, [{ icon: 'note', label: t('open'), action: () => A.openNote(id) }, { icon: 'cols', label: t('openBeside'), action: () => A.openBeside(keyN(id)) }, '-', { icon: n.pinned ? 'unpin' : 'pin', label: t(n.pinned ? 'unpin' : 'pin'), action: () => A.edit([id], { pinned: !n.pinned }, 'uPin') }, { icon: 'notebook', label: t('moveTo'), action: () => setTimeout(() => A.moveMenu(id, at)) }, { icon: 'copy', label: t('duplicate'), action: () => duplicate(id) }, { icon: 'history', label: t('history'), action: () => historyBox(id) }, { icon: 'save', label: t('saveAs'), action: async () => { await A.openNote(id); saveAs(); } }, { icon: 'export', label: t('export'), action: () => setTimeout(async () => { await A.openNote(id); exportMenu(at); }) }, { icon: 'zip', label: t('expZip'), action: () => A.exportBox([id]) }, '-', { icon: 'trash', label: t('toTrash'), danger: true, action: () => A.trash(id) }]);
};
async function duplicate(id) { await A.openView(id)?.save(); const n = await readNote(id), m = S.notes.get(id); await A.newNote({ kind: m.kind, lang: m.lang, title: t('copyOf', { t: nameOf(m) }), notebook: m.notebook, tags: [...m.tags] }, m.kind === 'code' ? { code: n.code } : { doc: n.doc }); }

A.exportBox = async pre => (await import('./transfer.js')).exportBox(pre);
A.importPack = async () => (await import('./transfer.js')).importPack();
/** Łączy powtórzone pliki; otwarte notatki wczytują się potem od nowa. */
A.dedupe = async () => { if (!await A.flush()) return null; const r = await call('att.dedupe', 0); if (r.count) { for (const x of A.tabs) if (x.type === 'note' && x.view) { x.view.destroy(); x.view = null; } await show(); } return r; };
async function historyBox(id) {
  await A.openView(id)?.save(); const m = S.notes.get(id), put = async b => { const v = A.openView(id); if (v) { v.dirty = true; if (v.code) { v.code.seal(); v.code.setText(b.code || ''); v.code.seal(); } else R.setDoc(v.ed, b.doc); await v.save(); } else await writeNote(m, m.kind === 'code' ? { code: b.code } : { doc: b.doc }); lists(); }, list = await call('history.list', id); let ed = null, cur = null;
  dialog('history', close => {
    const prev = h('div.h-prev'), ok = h('button.b.primary', { type: 'button', disabled: true, onclick: async () => { close(); const old = await readNote(id), now = cur; await put(now); const msg = t('historyDone', { d: ok.dataset.d }); if (A.openView(id)) { zone = 'note'; toast(msg, [t('undo'), () => put(old)]); } else remember('side', { label: 'uVersion', marks: [id], undo: () => put(old), redo: () => put(now) }, msg); } }, t('historyRestore'));
    const sel = async (x, b) => { b.parentElement.querySelector('.on')?.classList.remove('on'); b.classList.add('on'); ed?.destroy(); ed = null; prev.replaceChildren(); cur = JSON.parse(await call('history.read', id, x.id)); ok.disabled = false; ok.dataset.d = b.textContent; if (m.kind === 'code') prev.append(h('pre', null, cur.code)); else { const box = prev.appendChild(h('div.prose-host')); ed = R.createRich(box, { doc: cur.doc, scroller: prev }); ed.setEditable(false); } };
    const items = list.map(x => { const b = h('button', { type: 'button', onclick: () => sel(x, b) }, new Date(x.time).toLocaleString(lang(), { dateStyle: 'medium', timeStyle: 'short' })); return b; });
    if (items[0]) setTimeout(() => items[0].click());
    return [h('header', null, h('h2', null, t('history')), h('button.ib', { type: 'button', title: t('close'), onclick: () => close() }, icon('x'))), items.length ? h('div.h-body', null, h('div.h-list', null, items), prev) : h('p.none', null, t('historyEmpty')), items.length ? h('div.row-end', null, ok) : ''];
  }, () => ed?.destroy());
}

/* ================= pliki z dysku ================= */
A.openFile = async path => { S.recent = [path, ...S.recent.filter(x => x.toLowerCase() !== path.toLowerCase())].slice(0, 25); saveIndex(); const x = addTab('file', path); await activate(x.key); renderNav(); return x.view; };
R.setOpenAsTab(A.openFile);
async function openPaths(ps) { const bin = []; for (const p of ps) IMG.test(ext(p)) && ext(p) !== 'svg' ? bin.push(p) : await A.openFile(p); if (bin.length) attachNew(await R.attPaths(bin)); }
async function openDialog() { openPaths(await call('open.dialog', null)); }
A.repath = (v, p) => { const x = A.tabs.find(y => y.view === v); A.tabs = A.tabs.filter(y => y === x || y.key !== keyF(p)); if (A.act === x.key) A.act = keyF(p); if (A.alt === x.key) A.alt = keyF(p); x.ref = v.path = p; x.key = keyF(p); S.recent = [p, ...S.recent.filter(y => y.toLowerCase() !== p.toLowerCase())]; saveIndex(); changedTabs(); };
A.checkDisk = checkDisk;
async function checkDisk() { const f = A.tabs.filter(x => x.type === 'file' && x.view?.code); if (!f.length) return; const s = await call('file.stat', f.map(x => x.ref)); for (let i = 0; i < f.length; i++) await f[i].view?.extCheck(s[i]); }
async function importFile() {
  const ps = await call('open.dialog', 'Markdown, HTML, TXT|*.md;*.markdown;*.html;*.htm;*.txt');
  for (const p of ps) try {
    const f = await call('file.read', p, null); if (f.text == null) continue; const e = ext(p), { importDoc } = await import('./import.js');
    await A.newNote({ title: f.name.replace(/\.[^.]+$/, '') }, { doc: await importDoc(f.text, e, p.replace(/[^\\/]*$/, '')) }); 
  } catch (e) { toast(t('openErr', { n: basename(p), e: e.message })); }
}

/* ================= zapis, eksport ================= */
A.save = async () => { const v = A.view(); if (v && await v.save(true)) flash(t('saved')); };
async function exportMenu(at) {
  const v = A.view(); if (!v || v.broken) return; const name = (v.name || 'notatka').replace(/\.[^.]{1,6}$/, '');
  const out = async (ext, label, make) => { const p = await call('save.dialog', name + '.' + ext, `${label}|*.${ext}`); if (!p) return; const done = toast(t('working'), null, 0); try { await make(p); toast(t('exported'), [t('reveal'), () => call('path.reveal', p)]); } catch (e) { toast(t('saveErr', { e: e.message }), null, 6000); } finally { done(); } };
  const as = (e, label) => ({ icon: 'export', label, action: () => out(e, label, async p => (await import('./saveas.js')).writeAs(v, e === 'txt' ? 'text' : e, p, e)) });
  const items = [as('pdf', 'PDF')]; if (v.ed) items.push(as('html', 'HTML'), as('md', 'Markdown'), as('txt', 'TXT'));
  items.push('-', { icon: 'save', label: t('saveAs'), key: 'F12', action: saveAs });
  menu(at, items);
}
A.print = print;
async function print(v, path) {
  const p = h('div#print', null, !v.ed || v.meta.title ? h('h1.doc-title', null, v.name) : null, v.ed ? (await import('./export.js')).flowDom(v) : h('pre.print-code', null, v.text())); p.id = 'print';
  p.querySelectorAll('.cb-bar').forEach(e => e.remove()); const im = [...p.querySelectorAll('img')]; im.forEach(i => { i.loading = 'eager'; });
  const src = v.ed ? v.ed.view.dom.querySelectorAll('input[type=checkbox]') : []; p.querySelectorAll('input[type=checkbox]').forEach((c, i) => { c.checked = src[i]?.checked; });
  document.body.append(p); try { await Promise.all(im.map(i => i.decode().catch(() => {}))); if (!await call('pdf', path)) throw new Error('PDF'); } finally { p.remove(); }
}
A.flush = async () => { let ok = true; await settled(); for (const x of A.tabs) if (x.view) ok = await x.view.save() && ok; saveSession(); await Promise.all([saveIndex.flush(), saveSettings.flush(), saveLayouts.flush(), saveDrafts.flush(), saveSession.flush()]); return ok; };
let failed = 0;
A.saveFailed = e => { if (Date.now() - failed > 5000) { failed = Date.now(); toast(t('saveErr', { e: e.message }), null, 8000); } state('unsaved'); };
setFail(A.saveFailed);

/* ================= stan, spis treści ================= */
let stTxt = '', stTimer;
const state = k => { stTxt = k; const e = $.stL?.querySelector('.st'); if (e) e.textContent = t(k); };
const flash = s => { const e = $.stL.querySelector('.st'); if (e) { e.textContent = s; e.classList.remove('pop'); void e.offsetWidth; e.classList.add('pop'); } };
A.changed = v => { if (v === A.view()) state(v.kind === 'file' ? v.dirty ? 'unsaved' : 'saved' : 'saving'); if (v.kind === 'file') { const el = $.tabs.querySelector(`[data-k="${CSS.escape(keyF(v.path))}"]`); el?.classList.toggle('dirty', v.dirty); if (v === A.view()) toolbar($.tool, v); } else outlineSoon(); };
A.saved = v => { if (v === A.view()) state('saved'); if (v.kind === 'file') { drawTabs(); toolbar($.tool, A.view()); } else { v.paintMeta(); listSoon(); } };
A.renameTab = id => { const x = tab(keyN(id)), el = $.tabs.querySelector(`[data-k="${x?.key}"]`); if (el) { el.children[1].textContent = tabName(x); el.title = tabName(x); } };
let raf = 0; A.viewState = v => { if (v !== A.view() || raf) return; raf = requestAnimationFrame(() => { raf = 0; const x = A.view(); toolbar($.tool, x); if (x?.code) codeStatus(x); else viewState(); }); };
const viewState = debounce(() => {
  const v = A.view(); if (!v || v.broken) { $.stL.replaceChildren(h('span', null, S.notes.size ? plural(live().length, 'notesN') : '')); return void $.stR.replaceChildren(); }
  if (v.code) return codeStatus(v); if (!v.ed || v.ed.isDestroyed) return;
  const s = v.ed.state, txt = s.doc.textBetween(0, s.doc.content.size, '\n', ' '), w = (txt.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) || []).length, sel = s.selection.empty ? '' : s.doc.textBetween(s.selection.from, s.selection.to, '\n', ' ');
  $.stL.replaceChildren(h('span.st', null, t(v.dirty ? 'saving' : 'saved')), h('span', null, plural(w, 'words')), h('span', null, plural(txt.replace(/\n/g, '').length, 'chars')), w > 250 ? h('span', null, t('readMin', { n: Math.max(1, Math.round(w / 200)) })) : '', sel ? h('span', null, t('selN', { n: sel.length })) : '');
  $.stR.replaceChildren(h('button', { type: 'button', onclick: () => historyBox(v.id) }, t('history')), h('button', { type: 'button', onclick: e => exportMenu(e.currentTarget) }, t('export')));
}, 180);
const ENC = [['utf-8', 'UTF-8'], ['utf-8-bom', 'UTF-8 BOM'], ['utf-16le', 'UTF-16 LE'], ['utf-16be', 'UTF-16 BE'], ['windows-1250', 'Windows-1250'], ['iso-8859-2', 'ISO-8859-2'], ['windows-1252', 'Windows-1252']];
function codeStatus(v) {
  const s = v.code.stats(), o = v.code.opts, f = v.info, put = (k, x) => { f[k] = x; v.sync(); if (v === A.view()) codeStatus(v); }, fileOpt = (k, x) => { const was = f[k]; if (was === x) return; put(k, x); past(v).add({ undo: () => put(k, was), redo: () => put(k, x) }); A.viewState(v); };
  $.stL.replaceChildren(h('span.st', null, t(v.kind === 'file' ? v.dirty ? 'unsaved' : 'saved' : v.dirty ? 'saving' : 'saved')), h('span', null, t('pos', { l: s.line, c: s.col })), h('span', null, plural(s.lines, 'linesN')), s.sel ? h('span', null, t('selN', { n: s.sel })) : '');
  const b = (l, title, fn) => h('button', { type: 'button', title, onclick: e => fn(e.currentTarget) }, l);
  $.stR.replaceChildren(...[!f && b(t('history'), '', () => historyBox(v.id)), b(t('export'), '', exportMenu), b(t(o.tabs ? 'tabsI' : 'spaces', { n: o.size }), t('indent'), indentMenu),
    f && b(f.eol, t('eol'), at => menu(at, ['CRLF', 'LF'].map(x => ({ label: x === 'CRLF' ? 'CRLF (Windows)' : 'LF (Linux, macOS)', checked: f.eol === x, action: () => fileOpt('eol', x) })), { icons: false })),
    f && b(ENC.find(x => x[0] === f.encoding)?.[1] || f.encoding, t('encoding'), at => menu(at, [{ head: t('saveEnc') }, ...ENC.map(([k, l]) => ({ label: l, checked: f.encoding === k, action: () => fileOpt('encoding', k) })), '-', { head: t('reopenEnc') }, ...ENC.map(([k, l]) => ({ label: l, disabled: v.dirty, action: async () => { await v.reload(k); codeStatus(v); } }))], { icons: false })),
    b((o.lang || t('plain')) + (o.auto ? ' (auto)' : ''), t('language'), langMenu)].filter(Boolean));
}
function outline() {
  $.out.hidden = !S.set.outline; $.olb?.classList.toggle('on', S.set.outline); if (!S.set.outline) return;
  const ed = A.view()?.ed, hs = []; ed?.state.doc.descendants((n, p) => { if (n.type.name === 'heading') hs.push([n.attrs.level, n.textContent, p]); return !n.isTextblock; });
  $.out.replaceChildren(h('div.nav-h', null, t('outline')), ...(hs.length ? hs.map(([l, s, p]) => h('button.ol', { type: 'button', style: { paddingLeft: 12 + (l - 1) * 12 + 'px' }, onclick: () => { const d = ed.view.nodeDOM(p); d?.scrollIntoView({ block: 'start', behavior: 'smooth' }); ed.commands.setTextSelection(p + 1); ed.view.focus(); } }, s || '…')) : [h('p.none', null, t('noHeadings'))]));
}
const outlineSoon = debounce(outline, 300), listSoon = debounce(() => { renderList(); renderNav(); }, 250);
const lists = A.lists = all => { renderNav(); renderList(); drawTabs(); drawLayouts(); if (all) for (const x of A.tabs) x.view?.paintMeta(); };

/* ================= pusty ekran ================= */
function home() {
  const rec = live().sort((a, b) => b.modified - a.modified).slice(0, 8);
  return h('div.home', null, Brand.start({
    logo: 'logo.svg', name: 'NotesOmega', tagline: t('homeTitle'), drop: t('homeDrop'), recentTitle: t('recent'), recentEmpty: t('homeNone'),
    cards: [{ icon: 'note', label: t('newNote'), key: 'Ctrl+N', fn: () => A.newNote() }, { icon: 'code', label: t('newCode'), key: 'Ctrl+Shift+N', fn: () => A.newNote({ kind: 'code' }) }, { icon: 'folder', label: t('openFile'), key: 'Ctrl+O', fn: openDialog }],
    recent: rec.map(n => ({ icon: n.kind === 'code' ? 'code' : 'note', name: nameOf(n), dir: n.snippet, time: Brand.when(n.modified), open: () => A.openNote(n.id) })),
  }).el);
}

/* ================= paleta poleceń ================= */
function commands() {
  const v = A.view(), c = (ic, label, fn, key) => ({ ic, label, fn, key });
  return [c('note', t('newNote'), () => A.newNote(), 'Ctrl+N'), c('code', t('newCode'), () => A.newNote({ kind: 'code' }), 'Ctrl+Shift+N'), c('folder', t('openFile'), openDialog, 'Ctrl+O'), c('export', t('importMd'), importFile), c('zip', t('impZip'), A.importPack), c('export', t('expZip'), () => A.exportBox()), ...Object.keys(TPL).map(k => c('tpl', `${t('newFrom')}: ${t(k)}`, () => fromTpl(k))), c('star', t('saveLayout'), saveLayout, 'Ctrl+Shift+D'), ...S.layouts.map(l => c('layers', `${t('layoutOpen')}: ${l.name}`, () => openLayout(l))),
    v && c('save', t('saveAs'), saveAs, 'F12'), v && c('export', t('export'), () => exportMenu($.stR)), v?.meta && c('history', t('history'), () => historyBox(v.id)), v?.code && c('wand', t('formatDoc'), formatNow, 'Alt+Shift+F'), c('undoTrash', t('reopen'), reopen, 'Ctrl+Shift+T'), c('cols', t('splitRight'), () => setSplit('cols'), 'Ctrl+\\'), c('rows', t('splitDown'), () => setSplit('rows')), A.split && c('x', t('splitOff'), () => setSplit('')),
    c('panel', t('sidebar'), () => toggle('sidebar'), 'F8'), c('outline', t('outline'), () => toggle('outline'), 'F9'), c('focus', t('focusMode'), focusMode, 'F11'), ...['system', ...themeIds].map(x => c('palette', `${t('theme')}: ${x === 'system' ? t('themeSystem') : t('th_' + x)}`, () => { S.set.theme = x; saveSettings(); A.apply('theme'); })), c('settings', t('settings'), () => openSettings(), 'Ctrl+,'), c('keys', t('shortcuts'), () => openSettings('keys'), 'F1'), c('info', t('sAbout'), () => openSettings('about'))].filter(Boolean);
}
function palette() {
  let rows = [], cur = 0, seq = 0;
  dialog('palette', close => {
    const list = h('div.pl'), inp = h('input', { type: 'text', placeholder: t('palettePh'), 'aria-label': t('commands'), spellcheck: false, autofocus: true });
    const mark = i => { list.children[cur]?.classList.remove('on'); cur = i; list.children[i]?.classList.add('on'); list.children[i]?.scrollIntoView({ block: 'nearest' }); }, go = i => { const r = rows[i]; if (r) { close(); r.fn(); } };
    const draw = () => { list.replaceChildren(...rows.map((r, i) => h('button.mi' + (i === cur ? '.on' : ''), { type: 'button', onclick: () => go(i), onmousemove: () => { if (i !== cur) mark(i); } }, icon(r.ic), h('span.ml', null, r.label, r.sub && h('small', null, r.sub)), r.key ? h('kbd', null, r.key) : ''))); if (!rows.length) list.append(h('p.none', null, t('noMatch'))); };
    const upd = async () => {
      const q = fold(inp.value.trim()), my = ++seq, w = q.split(/\s+/), hit = s => w.every(x => fold(s).includes(x)); cur = 0;
      const nt = n => ({ ic: n.kind === 'code' ? 'code' : 'note', label: nameOf(n), sub: S.notebooks.find(b => b.id === n.notebook)?.name, fn: () => A.openNote(n.id), id: n.id });
      const ns = live().filter(n => !q || hit(n.title + ' ' + n.tags.map(x => '#' + x).join(' '))).sort((a, b) => (q && fold(b.title).startsWith(q) - fold(a.title).startsWith(q)) || b.modified - a.modified).slice(0, q ? 12 : 7).map(nt);
      const fs = q ? [...new Map([...S.files.map(f => f.path), ...S.recent].map(p => [p.toLowerCase(), p])).values()].filter(p => hit(basename(p) + ' ' + (fileBook(p)?.name || ''))).slice(0, 6).map(p => ({ ic: 'code', label: basename(p), sub: p, fn: () => A.openFile(p) })) : [];
      rows = [...ns, ...fs, ...commands().filter(c => !q || hit(c.label)).slice(0, q ? 12 : 40)]; draw();
      if (q.length > 1) { const r = await call('note.search', inp.value.trim()); if (my !== seq) return; const more = r.filter(x => S.notes.has(x.id) && !S.notes.get(x.id).trashed && !ns.some(n => n.id === x.id)).slice(0, 12).map(x => ({ ...nt(S.notes.get(x.id)), sub: x.snippet })); if (more.length) { rows = [...ns, ...more, ...rows.slice(ns.length)]; draw(); } }
    };
    inp.oninput = upd; inp.onkeydown = e => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (rows.length) mark((cur + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length); } if (e.key === 'Enter') { e.preventDefault(); go(cur); } };
    upd(); return [h('label.search', null, icon('search'), inp), list];
  });
}

/* ================= szukanie w notatce ================= */
let fbar = null;
function findBar(rep) {
  const v = A.view(); if (!v) return; if (v.code) return v.code.find(); if (!v.ed) return;
  fbar?.close(); const ed = v.ed, f = R.finder(ed), { from, to } = ed.state.selection, sel = ed.state.doc.textBetween(from, to, ' ');
  const q = h('input.in', { type: 'text', placeholder: t('find'), 'aria-label': t('find'), spellcheck: false, value: sel.length < 80 ? sel : '' }), r = h('input.in', { type: 'text', placeholder: t('replaceWith'), 'aria-label': t('replaceWith'), spellcheck: false }), n = h('small');
  const cnt = s => { n.textContent = !q.value ? '' : s.hits.length ? `${s.i + 1}/${s.hits.length}` : t('noMatch'); }, go = d => cnt(f.go(q.value, f.state().i + d));
  const close = () => { if (!ed.isDestroyed) { f.go('', 0, false); ed.view.focus(); } el.remove(); fbar = null; };
  const el = h('div.findbar', { onkeydown: e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } if (e.key === 'Enter') { e.preventDefault(); if (e.target === r) { f.replace(r.value); go(0); } else if (e.target === q) go(e.shiftKey ? -1 : 1); } } }, h('div', null, q, n, btn('up', t('prev'), () => go(-1)), btn('down', t('next'), () => go(1)), btn('x', t('close'), close)), h('div', null, r, h('button.b.small', { type: 'button', onclick: () => { f.replace(r.value); go(0); } }, t('replace')), h('button.b.small', { type: 'button', onclick: () => { f.replace(r.value, true); go(0); } }, t('replaceAll'))));
  q.oninput = () => cnt(f.go(q.value, 0)); v.el.append(el); fbar = { close }; cnt(f.go(q.value, 0, !!q.value)); (rep && q.value ? r : q).focus(); q.select();
}

/* ================= ustawienia na żywo ================= */
function theme() { const back = applyTheme(S.set.theme, S.set.accent); call('win.back', back, S.set.lang); }
A.apply = k => {
  const s = S.set, st = document.documentElement.style, q = f => f ? `"${f}", ` : '';
  if (!k || k === 'lang') { setLang(s.lang); Brand.setLang(s.lang); }
  if (!k || k === 'theme' || k === 'accent' || k === 'lang') theme();
  if (!k || k === 'uiScale') call('zoom', s.uiScale);
  st.setProperty('--ui-font', q(s.uiFont) + '"Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif'); st.setProperty('--note-font', q(s.noteFont) + 'var(--ui-font)'); st.setProperty('--note-size', s.noteSize + 'px'); st.setProperty('--lh', s.lineHeight);
  st.setProperty('--code-font', q(s.codeFont) + 'Consolas, monospace'); st.setProperty('--code-size', s.codeSize + 'px'); st.setProperty('--lig', s.ligatures ? 'normal' : 'none'); st.setProperty('--page', { narrow: '640px', medium: '800px', wide: '1080px', full: '100%' }[s.width]);
  const d = document.body.classList; d.toggle('no-side', !s.sidebar); d.toggle('no-lay', !s.layoutBar); d.toggle('no-status', !s.statusBar); d.toggle('map-on', s.minimap); $.side.style.width = s.sideW + 'px';
  for (const x of A.tabs) { if (/^(lineNumbers|code|lig)/.test(k || '')) x.view?.code?.refresh(); if (k === 'spell') x.view?.ed?.view.dom.setAttribute('spellcheck', String(s.spell)); if (/^(note|ui|width)/i.test(k || '')) x.view?.fit?.(); x.view?.map?.soon(); }
  if (k === 'lang') { labels(); lists(true); for (const p of [$.p0, $.p1]) if (p.querySelector('.home,.empty')) { p.replaceChildren(); } show(); }
  if (k === 'toolbar') toolbar($.tool, A.view());
};
const toggle = k => { S.set[k] = !S.set[k]; saveSettings(); A.apply(k); outline(); };
const searchAll = () => { if (!S.set.sidebar) toggle('sidebar'); focusSearch(); }, putDate = () => { const v = A.view(); if (v?.ed) v.ed.chain().focus().insertContent(R.nowText()).run(); else v?.code?.insert(R.nowText()); };
const focusMode = () => { document.body.classList.toggle('focus'); };
const zoom = d => { const k = A.view()?.code ? 'codeSize' : 'noteSize', def = k === 'codeSize' ? 14 : 16; S.set[k] = d ? Math.max(9, Math.min(40, S.set[k] + d)) : def; saveSettings(); A.apply(k); flash(S.set[k] + ' px'); };

/* ================= skróty ================= */
function keys(e) {
  if (document.querySelector('dialog[open]')) return;
  const c = e.ctrlKey && !e.altKey, k = e.key.toLowerCase(), s = e.shiftKey, code = e.code; let f = null;
  if (e.getModifierState('AltGraph')) return; // polskie znaki
  if (c && !s) f = { KeyN: () => A.newNote(), KeyT: () => A.newNote(), KeyO: openDialog, KeyS: A.save, KeyW: () => A.cur() ? closeTab(A.cur()) : null, KeyP: palette, KeyF: () => findBar(), KeyH: () => findBar(true), Tab: () => cycle(1), Comma: () => openSettings(), Backslash: () => setSplit(A.split ? '' : 'cols'), Equal: () => zoom(1), NumpadAdd: () => zoom(1), Minus: () => zoom(-1), NumpadSubtract: () => zoom(-1), Digit0: () => zoom(0), Numpad0: () => zoom(0) }[code] || (/^Digit[1-9]$/.test(code) ? () => { const x = code === 'Digit9' ? A.tabs.at(-1) : A.tabs[+code[5] - 1]; if (x) activate(x.key); } : code === 'KeyK' && A.view()?.ed?.isFocused ? () => R.editLink(A.view().ed) : null);
  else if (c && s) f = { KeyN: () => A.newNote({ kind: 'code' }), KeyT: reopen, KeyF: searchAll, KeyD: saveLayout, Tab: () => cycle(-1), Equal: () => zoom(1), KeyS: A.view()?.kind === 'file' ? saveAs : null }[code];
  else if (e.altKey && s && !e.ctrlKey && code === 'KeyF') f = formatNow;
  else if (!e.altKey && !c && !s) f = { F1: () => openSettings('keys'), F5: putDate, F8: () => toggle('sidebar'), F9: () => toggle('outline'), F11: focusMode, F12: saveAs, Escape: document.body.classList.contains('focus') && !document.querySelector('.menu,.cm-panel,.findbar') ? focusMode : null }[k === 'escape' ? 'Escape' : code];
  if (c && (k === 'z' || k === 'y' && !s) && !ownUndo() && !e.target.closest?.('.menu')) f = () => step(s || k === 'y');
  if (f) { e.preventDefault(); e.stopPropagation(); closeMenu(); f(); }
}

/* ================= upuszczanie i wklejanie poza edytorem ================= */
function dnd() {
  let depth = 0; const has = e => e.dataTransfer?.types.includes('Files');
  addEventListener('dragenter', e => { if (has(e)) { depth++; document.body.classList.add('dropping'); } }); addEventListener('dragleave', e => { if (has(e) && --depth <= 0) { depth = 0; document.body.classList.remove('dropping'); } });
  addEventListener('drop', () => { depth = 0; document.body.classList.remove('dropping'); }, true);
  addEventListener('dragover', e => { if (has(e)) e.preventDefault(); });
  document.addEventListener('drop', async e => {
    if (!has(e) || e.defaultPrevented) return; e.preventDefault(); const files = e.dataTransfer.files, pt = { x: e.clientX, y: e.clientY }, v = A.tabs.find(x => x.view?.el.contains(e.target))?.view;
    if (v?.ed) return R.insertAtts(v.ed, await R.droppedAtts(files), pt);
    const all = [...files]; let ps; try { ps = (await callFiles('drop.paths', all)).filter(Boolean); } catch { return attachNew(await R.droppedAtts(all)); }
    const txt = ps.filter(p => TEXT.test(ext(p)) || !ext(basename(p))), rest = ps.filter(p => !txt.includes(p)); if (rest.length) attachNew(await R.attPaths(rest)); for (const p of txt) await A.openFile(p);
  });
  // Upuszczenie pliku na edytor kodu ma go otworzyć, a nie wkleić.
  document.addEventListener('drop', e => { if (has(e) && e.target.closest?.('.cm-editor')) { e.stopPropagation(); e.preventDefault(); callFiles('drop.paths', e.dataTransfer.files).then(p => openPaths(p.filter(Boolean)), () => {}); } }, true);
  document.addEventListener('paste', async e => { if (e.defaultPrevented || e.target.closest?.('input,textarea,.ProseMirror,.cm-editor,dialog') || document.querySelector('dialog[open]')) return; const cd = e.clipboardData, files = [...cd.files], txt = cd.getData('text/plain'), cur = A.view(); if (cur?.ed && e.target.closest?.('.ob')) { if (R.plainPasteWanted(cd)) R.insertAtts(cur.ed, await R.pastedAtts(files)); else if (txt) { cur.ed.view.focus(); cur.ed.view.pasteText(txt); } return; } if (R.plainPasteWanted(cd)) attachNew(await R.pastedAtts(files)); else if (txt.trim()) { const v = await A.newNote(); v.ed.commands.focus('start'); v.ed.view.pasteText(txt); } });
}

/* ================= start ================= */
async function start() {
  const { session, rebuilt } = await boot();
  shell(); A.top = S.env.top; A.max = S.env.max; A.apply(); labels(); setMax(A.max);
  if (S.set.trashDays) { const old = [...S.notes.values()].filter(n => n.trashed && n.trashed < Date.now() - S.set.trashDays * 864e5).map(n => n.id); if (old.length) { for (const id of old) S.notes.delete(id); erase(old).catch(A.saveFailed); } }
  if (S.gone.size) erase([...S.gone.keys()]).catch(() => {});
  A.layout = session?.layout || null; renderNav();
  if (S.set.start === 'last' && session?.tabs?.length) await setTabs(session); else await show();
  zones(); document.addEventListener('keydown', keys, true); dnd();
  document.addEventListener('contextmenu', e => { if (!e.target.closest('.ProseMirror,.cm-content,input,textarea')) e.preventDefault(); });
  onSystemTheme(() => { if (S.set.theme === 'system') theme(); });
  on('open', openPaths); on('quick', () => { if (document.querySelector('dialog[open]')) return; A.newNote({ notebook: null, tags: [] }); }); on('flush', () => A.flush());
  on('closing', async () => { if (await A.flush().catch(() => false)) { if (S.gone.size) { await A.forget(); await saveIndex.flush(); } call('exit'); } else { call('exit.cancel'); } });
  on('focus', f => { document.body.classList.toggle('inactive', !f); if (f) checkDisk(); }); on('max', setMax);
  call('ready'); if (rebuilt) toast(t('indexBroken'), null, 8000);
  if (S.env.files.length) openPaths(S.env.files);
}
function setMax(m) { A.max = m; document.body.classList.toggle('maxed', !!m); $.max.replaceChildren(icon(m ? 'restore' : 'max', m ? 14 : 13)); $.max.title = t(m ? 'restoreWin' : 'max'); }
start();
