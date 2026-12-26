import { createElement, Plus, X, Minus, Square, Copy, PanelLeft, Search, Settings, Star, Columns2, Rows2, Pin, PinOff, ListTree, FileText, FileCode, FolderOpen, Trash2, RotateCcw, Tag, NotebookText, Notebook, Undo2, Redo2, Bold, Italic, Underline, Strikethrough, Code, SquareCode, Superscript, Subscript, Baseline, Highlighter, TextAlignStart, TextAlignCenter, TextAlignEnd, TextAlignJustify, List, ListOrdered, ListTodo, Link, Image, Paperclip, Table, CalendarClock, RemoveFormatting, ChevronDown, ChevronUp, ChevronRight, Check, Ellipsis, History, Download, WandSparkles, WrapText, Quote, Save, ArrowUpDown, File, FileArchive, FileImage, FileMusic, FileVideoCamera, FileSpreadsheet, ExternalLink, Eye, Palette, Type, Database, Monitor, Keyboard, Info, Layers, Focus, Heading1, Heading2, Heading3, SeparatorHorizontal, LayoutTemplate, SquarePen, Command, Play, Pause, Inbox } from 'lucide';
import { h, fold } from './util.js';
import { t } from './i18n.js';
import { A } from './app.js';

const I = { plus: Plus, x: X, min: Minus, max: Square, restore: Copy, copy: Copy, panel: PanelLeft, search: Search, settings: Settings, star: Star, cols: Columns2, rows: Rows2, pin: Pin, unpin: PinOff, outline: ListTree, note: FileText, code: FileCode, folder: FolderOpen, trash: Trash2, undoTrash: RotateCcw, tag: Tag, notebook: Notebook, all: NotebookText, undo: Undo2, redo: Redo2, bold: Bold, italic: Italic, underline: Underline, strike: Strikethrough, inlineCode: Code, codeBlock: SquareCode, sup: Superscript, sub: Subscript, color: Baseline, hl: Highlighter, left: TextAlignStart, center: TextAlignCenter, right: TextAlignEnd, justify: TextAlignJustify, bullets: List, numbers: ListOrdered, tasks: ListTodo, link: Link, image: Image, clip: Paperclip, table: Table, date: CalendarClock, clear: RemoveFormatting, down: ChevronDown, up: ChevronUp, chev: ChevronRight, check: Check, more: Ellipsis, history: History, export: Download, wand: WandSparkles, wrap: WrapText, quote: Quote, save: Save, sort: ArrowUpDown, file: File, zip: FileArchive, fimg: FileImage, audio: FileMusic, video: FileVideoCamera, sheet: FileSpreadsheet, ext: ExternalLink, eye: Eye, palette: Palette, type: Type, data: Database, system: Monitor, keys: Keyboard, info: Info, layers: Layers, focus: Focus, h1: Heading1, h2: Heading2, h3: Heading3, hr: SeparatorHorizontal, tpl: LayoutTemplate, edit: SquarePen, cmd: Command, play: Play, pause: Pause, inbox: Inbox };
const cache = {};
export const icon = (n, size = 16) => { const s = (cache[n] ||= createElement(I[n] || File, { 'aria-hidden': 'true', 'stroke-width': 1.8 })).cloneNode(true); s.setAttribute('width', size); s.setAttribute('height', size); return s; };
export const btn = (ic, title, onclick, cls = '') => h('button.ib' + (cls && '.' + cls), { type: 'button', title, 'aria-label': title, onclick, onmousedown: e => e.preventDefault() }, icon(ic));

/* ---------- menu ---------- */
let open = null;
export const closeMenu = () => { open?.close(); };
/** items: {label, icon, key, hint, checked, danger, disabled, swatch, font, action} | '-' | {head} | {el} */
export function menu(at, items, opt = {}) {
  closeMenu();
  const prev = document.activeElement, box = h('div.menu', { role: 'menu', tabindex: -1 }), list = h('div.menu-list');
  let shown = [], cur = -1;
  const close = () => { if (open !== me) return; open = null; box.remove(); document.removeEventListener('mousedown', out, true); removeEventListener('blur', close); opt.onclose?.(); };
  const out = e => { if (!box.contains(e.target)) { close(); if (at instanceof Element && at.contains(e.target)) { e.stopPropagation(); at.addEventListener('click', c => c.stopImmediatePropagation(), { capture: true, once: true }); } } };
  const run = it => { if (it.disabled) return; close(); if (prev?.isConnected && !opt.keepFocus) prev.focus({ preventScroll: true }); it.action?.(); };
  const mark = i => { shown[cur]?.el.classList.remove('on'); cur = i; const s = shown[cur]; if (s) { s.el.classList.add('on'); s.el.scrollIntoView({ block: 'nearest' }); } };
  function render(q) {
    list.textContent = ''; shown = []; cur = -1;
    const f = fold(q || '');
    for (const it of items) {
      if (!it) continue;
      if (it === '-') { if (!f && list.lastChild && list.lastChild.className !== 'sep') list.append(h('div.sep')); continue; }
      if (it.head) { if (!f) list.append(h('div.menu-head', null, it.head)); continue; }
      if (it.el) { list.append(it.el); continue; }
      if (f && !fold(it.label + ' ' + (it.alias || '')).includes(f)) continue;
      const el = h('button.mi' + (it.danger ? '.danger' : ''), { type: 'button', role: 'menuitem', disabled: it.disabled, onclick: () => run(it), onmousemove: () => { const i = shown.findIndex(s => s.el === el); if (i !== cur) mark(i); } },
        it.swatch ? h('span.sw', { style: { background: it.swatch } }) : it.icon ? icon(it.icon) : opt.icons === false ? null : h('span.noic'),
        h('span.ml', { style: it.font ? { fontFamily: it.font } : null }, it.label), it.hint && h('span.mh', null, it.hint), it.key && h('kbd', null, it.key), it.checked && icon('check', 14));
      if (it.disabled) el.classList.add('dis'); else shown.push({ el, it });
      list.append(el);
    }
    if (list.lastChild?.className === 'sep') list.lastChild.remove();
    if (!shown.length && f) list.append(h('div.menu-head', null, t('noMatch')));
    if (f) mark(0);
  }
  const inp = opt.filter && h('input.menu-filter', { type: 'text', placeholder: opt.filter === true ? t('find') : opt.filter, spellcheck: false, oninput: () => render(inp.value) });
  box.append(...[inp, list].filter(Boolean));
  box.addEventListener('keydown', e => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); prev?.focus?.({ preventScroll: true }); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (shown.length) mark((cur + (e.key === 'ArrowDown' ? 1 : -1) + shown.length) % shown.length); }
    else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); if (shown[cur]) run(shown[cur].it); }
    else if (e.key === 'Tab') close();
  });
  render('');
  const me = open = { close };
  ([...document.querySelectorAll('dialog[open]')].at(-1) || document.body).append(box); // okno dialogowe jest zawsze na wierzchu
  const z = 1;
  const r = at instanceof Element ? at.getBoundingClientRect() : { left: at.x, right: at.x, top: at.y, bottom: at.y };
  const W = innerWidth, H = innerHeight, b = box.getBoundingClientRect();
  const below = H - r.bottom - 10, above = r.top - 10, up = b.height > below && above > below;
  box.style.maxHeight = Math.max(120, up ? above : below) / z + 'px';
  const hh = Math.min(b.height, up ? above : below);
  box.style.left = Math.max(6, Math.min(opt.right ? r.right - b.width : r.left, W - b.width - 6)) / z + 'px';
  box.style.top = (up ? r.top - hh - 4 : r.bottom + (at instanceof Element ? 4 : 0)) / z + 'px';
  setTimeout(() => { if (open === me) { document.addEventListener('mousedown', out, true); addEventListener('blur', close); } });
  (inp || box).focus({ preventScroll: true });
  list.querySelector('.mi svg:last-child.lucide-check')?.closest('.mi').scrollIntoView({ block: 'center' });
  return me;
}

/* ---------- okna dialogowe ---------- */
export function dialog(cls, build, onclose) {
  closeMenu();
  const prev = document.activeElement, d = h('dialog.' + cls);
  const close = v => { if (!d.isConnected) return; d.close(); d.remove(); if (prev?.isConnected && prev !== document.body) prev.focus({ preventScroll: true }); else A.view?.()?.focus(); onclose?.(v); };
  d.append(...[build(close)].flat().filter(Boolean));
  d.addEventListener('cancel', e => { e.preventDefault(); close(null); });
  d.addEventListener('mousedown', e => { if (e.target === d && cls !== 'settings') close(null); });
  document.body.append(d); d.showModal();
  return close;
}
/** buttons: [[wartość, etykieta, klasa]] - pierwszy jest domyślny */
export const ask = (msg, buttons) => new Promise(res => dialog('ask', close => [
  h('p', null, msg),
  h('div.row-end', null, h('button.b', { onclick: () => close(null) }, t('cancel')), [...buttons].reverse().map(([v, l, c], i, a) => h('button.b' + (c ? '.' + c : ''), { onclick: () => close(v), autofocus: i === a.length - 1 }, l))),
], res));
export const confirmBox = (msg, label, danger) => ask(msg, [[true, label || t('ok'), danger ? 'danger' : 'primary']]);
export const promptBox = (label, value = '', okLabel) => new Promise(res => dialog('ask', close => {
  const i = h('input.in', { type: 'text', value, spellcheck: false, autofocus: true });
  const f = h('form', { onsubmit: e => { e.preventDefault(); const v = i.value.trim(); if (v) close(v); } }, h('label', null, h('span', null, label), i),
    h('div.row-end', null, h('button.b', { type: 'button', onclick: () => close(null) }, t('cancel')), h('button.b.primary', { type: 'submit' }, okLabel || t('save'))));
  setTimeout(() => i.select()); return f;
}, res));

/** Krótkie podświetlenie miejsca, w którym coś się zmieniło. */
export function flash(el) { el.classList.remove('undone'); void el.offsetWidth; el.classList.add('undone'); setTimeout(() => el.classList.remove('undone'), 1700); }

/* ---------- powiadomienia ---------- */
let toasts;
export function toast(msg, act, ms = act ? 7000 : 2800) {
  toasts ||= document.body.appendChild(h('div.toasts', { role: 'status', popover: 'manual' }));
  if (toasts.children.length > 2) toasts.firstChild.remove();
  const el = h('div.toast', null, h('span', null, msg), act && h('button.tb', { onclick: () => { el.remove(); act[1](); } }, act[0]), h('button.ib', { onclick: () => el.remove(), 'aria-label': t('close') }, icon('x', 14)));
  toasts.append(el); if (toasts.matches(':popover-open')) toasts.hidePopover(); toasts.showPopover();
  if (ms) setTimeout(() => el.remove(), ms);
  return () => el.remove();
}
