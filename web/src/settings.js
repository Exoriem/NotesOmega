import { call } from './host.js';
import { pickColor } from './color.js';
import { h, bytes, debounce } from './util.js';
import { Stack } from './undo.js';
import { icon, dialog, menu, toast, confirmBox, flash, btn } from './ui.js';
import { t, plural } from './i18n.js';
import { S, DEFAULTS, saveSettings, addFromFile, saveIndex } from './store.js';
import { themes, themeIds, resolveTheme } from './themes.js';
import { fontMenu } from './toolbar.js';
import { A } from './app.js';

/* Historia zmian do zamknięcia ustawień: Ctrl+Z cofa, a zmieniony wiersz się podświetla. */
let hist = null, page = 'look', go = null, paintHist = () => {};
const put = (k, v) => { S.set[k] = v; saveSettings(); A.apply(k); };
/** live: przeciąganie suwaka, czyli jeden krok od chwycenia do puszczenia. */
function note(k, a, b, use, live) { if (!hist) return; const e = hist.done.at(-1); if (e?.live && e.k === k) e.b = b; else { const n = { k, page, a, b, live, undo: () => use(n.a), redo: () => use(n.b) }; hist.push(n); } paintHist(); }
const set = (k, v, live) => { const was = S.set[k]; if (was !== v) { put(k, v); note(k, was, v, x => put(k, x), live); } if (!live) { const e = hist?.done.at(-1); if (e?.k === k) e.live = false; } };
async function back(redo) {
  const e = await hist?.[redo ? 'redo' : 'undo'](); if (!e || !go) return; go(e.page, true); const d = document.querySelector('.set-body'); if (!d.closest('dialog').contains(document.activeElement)) d.focus({ preventScroll: true });
  const find = () => document.querySelector(`.set-body [data-h="${CSS.escape(e.k)}"]`); let el = find(); for (let i = 0; !el && i < 20; i++) { await new Promise(r => setTimeout(r, 30)); el = find(); }
  el ||= document.querySelector('.set-body .tbl'); if (el) { el.scrollIntoView({ block: 'nearest' }); flash(el); }
}
const row = (label, ctl, desc, k) => h('div.b-row', { 'data-h': k }, h('div.b-lab', null, h('span', null, label), desc && h('small', null, desc)), h('div.b-ctl', null, ctl));
const sw = (on, fn, label) => { const b = h('button.switch', { type: 'button', role: 'switch', 'aria-checked': String(!!on), 'aria-label': label, onclick: async () => { const v = b.getAttribute('aria-checked') !== 'true', r = await fn(v); b.setAttribute('aria-checked', String(typeof r === 'boolean' ? r : v)); } }); return b; };
const toggle = (k, label, desc) => row(t(label), sw(S.set[k], v => { set(k, v); }, t(label)), desc && t(desc), k);
const pick = (items, cur, fn) => { const lab = v => items.find(i => i[0] === v)?.[1] ?? items[0][1], b = h('button.sel', { type: 'button', onclick: () => menu(b, items.map(([v, l]) => ({ label: l, checked: v === cur, action: () => { cur = v; b.firstChild.textContent = l; fn(v); } })), { icons: false, right: true }) }, h('span', null, lab(cur)), icon('down', 14)); return b; };
const fontPick = (k, def) => { const b = h('button.sel', { type: 'button', onclick: () => fontMenu(b, S.set[k], f => { set(k, f); b.firstChild.textContent = f || def; }, def) }, h('span', null, S.set[k] || def), icon('down', 14)); return b; };
const range = (k, min, max, step, fmt) => { const o = h('output', null, fmt(S.set[k])); return h('div.b-rng', null, h('input', { type: 'range', min: String(min), max: String(max), step: String(step), value: String(S.set[k]), oninput: e => { o.textContent = fmt(+e.target.value); if (k !== 'uiScale') set(k, +e.target.value, true); }, onchange: e => set(k, +e.target.value) }), o); };

const PAGES = {
  look: ['palette', 'sLook', () => {
    const grid = h('div.b-themes', { 'data-h': 'theme' }), paint = () => grid.replaceChildren(...['system', ...themeIds].map(id => {
      const c = themes[resolveTheme(id)], u = c.ui;
      return h('button.b-th' + (S.set.theme === id ? '.on' : ''), { type: 'button', 'aria-pressed': String(S.set.theme === id), onclick: () => { set('theme', id); paint(); acc(); } },
        h('span.th-p', { style: { background: u[2] } }, h('i', { style: { background: u[0] } }, h('b', { style: { background: u[5] } }), h('b', { style: { background: u[6], width: '80%' } }), h('b', { style: { background: c.code[1], width: '45%' } })), h('em', { style: { background: S.set.accent || u[8] } })), h('span', null, id === 'system' ? t('themeSystem') : t('th_' + id)));
    }));
    const box = h('div.b-accs'), acc = () => { const def = themes[resolveTheme(S.set.theme)].ui[8], own = S.set.accent, pal = [['', t('accentDef')], ...Brand.PALETTE.map(([c, pl, en]) => [c, Brand.L(pl, en)])];
      const inp = h('input', { type: 'color', value: own || def, title: t('custom'), onclick: async e => { e.preventDefault(); const c = await pickColor(own || def); if (c) { set('accent', c); acc(); paint(); } } });
      box.replaceChildren(...pal.map(([c, name]) => h('button' + (own === c ? '.on' : '') + (c ? '' : '.auto'), { type: 'button', title: name, 'aria-label': name, style: { background: c || def }, onclick: () => { set('accent', c); acc(); paint(); } })), h('label' + (own && !pal.some(p => p[0] === own) ? '.on' : ''), { title: t('custom') }, inp)); };
    paint(); acc();
    return [h('h3', null, t('theme')), grid, row(t('accent'), box, null, 'accent'), row(t('langUi'), pick([['pl', 'Polski'], ['en', 'English']], S.set.lang, v => { set('lang', v); go('look', true); }), null, 'lang'), row(t('uiFont'), fontPick('uiFont', t('sysFont')), null, 'uiFont'), row(t('uiScale'), range('uiScale', .8, 1.5, .05, v => Math.round(v * 100) + '%'), null, 'uiScale'), toggle('toolbar', 'toolbar'), toggle('layoutBar', 'layoutBar'), toggle('statusBar', 'statusBar')];
  }],
  editor: ['type', 'sEditor', () => [row(t('noteFont'), fontPick('noteFont', t('sysFont')), null, 'noteFont'), row(t('noteSize'), range('noteSize', 11, 28, 1, v => v + ' px'), null, 'noteSize'), row(t('lineHeight'), range('lineHeight', 1.2, 2.2, .1, v => v.toFixed(1)), null, 'lineHeight'),
    row(t('width'), pick([['narrow', t('wNarrow')], ['medium', t('wMedium')], ['wide', t('wWide')], ['full', t('wFull')]], S.set.width, v => set('width', v)), null, 'width'), toggle('minimap', 'minimap', 'minimapD'), row(t('bigTitle'), sw(!S.set.bigQuiet, v => { set('bigQuiet', !v); }, t('bigTitle')), t('bigSetD'), 'bigQuiet'), toggle('spell', 'spell', 'spellD')]],
  code: ['code', 'sCode', () => {
    const tb = h('tbody'), LS = S.set.langs, D = S.set.langDef;
    const num = (o, k, min, max, ph) => h('input.in.num', { type: 'number', oninput: e => { e.target.dataset.typing = '1'; }, min: String(min), max: String(max), value: o[k] ?? '', placeholder: String(ph), onchange: e => { delete e.target.dataset.typing; const v = Math.round(+e.target.value); if (v >= min && v <= max) o[k] = v; else delete o[k]; e.target.value = o[k] ?? ''; save(); } });
    const chk = (o, k, def) => h('input', { type: 'checkbox', checked: !!(o[k] ?? def), onchange: e => { o[k] = e.target.checked; save(); } });
    const shot = () => structuredClone({ langs: LS, langDef: D, wrap: S.set.wrap }), use = x => { Object.assign(S.set, structuredClone(x)); saveSettings(); }; let last = shot();
    const save = () => { S.set.langs = LS; S.set.langDef = D; saveSettings(); const now = shot(), J = JSON.stringify, was = last; if (J(now) === J(was)) return; last = now; const n = [...new Set([...Object.keys(was.langs), ...Object.keys(now.langs)])].find(x => J(was.langs[x]) !== J(now.langs[x])); note('lang:' + (n || ''), was, now, use); };
    const paint = () => tb.replaceChildren(...Object.keys(LS).sort((a, b) => a.localeCompare(b)).map(n => { const o = LS[n]; return h('tr', { 'data-h': 'lang:' + n }, h('td', null, n), h('td', null, num(o, 'size', 1, 12, D.size)), h('td', null, chk(o, 'tabs', D.tabs)), h('td', null, chk(o, 'wrap', S.set.wrap)), h('td', null, num(o, 'width', 40, 240, D.width)), h('td', null, h('button.ib', { type: 'button', title: t('delete'), onclick: () => { delete LS[n]; save(); paint(); } }, icon('x', 14)))); }),
      h('tr.def', { 'data-h': 'lang:' }, h('td', null, t('defaults')), h('td', null, num(D, 'size', 1, 12, 4)), h('td', null, chk(D, 'tabs')), h('td', null, h('input', { type: 'checkbox', checked: S.set.wrap, onchange: e => { S.set.wrap = e.target.checked; save(); paint(); } })), h('td', null, num(D, 'width', 40, 240, 80)), h('td')));
    paint();
    const add = h('button.b.small', { type: 'button', onclick: async () => { const { langNames } = await import('./code.js'); menu(add, langNames.filter(n => !LS[n]).map(n => ({ label: n, action: () => { LS[n] = { size: D.size }; save(); paint(); } })), { filter: t('pickLang'), icons: false }); } }, icon('plus', 14), t('addLang'));
    return [row(t('codeFont'), fontPick('codeFont', 'Consolas'), null, 'codeFont'), row(t('codeSize'), range('codeSize', 10, 26, 1, v => v + ' px'), null, 'codeSize'), toggle('ligatures', 'ligatures', 'ligaturesD'), toggle('lineNumbers', 'lineNums'), toggle('fmtOnSave', 'fmtOnSave', 'fmtOnSaveD'),
      h('h3', null, t('perLang')), h('p.note', null, t('perLangD')), h('div.tbl', null, h('table', null, h('thead', null, h('tr', null, ['thLang', 'thIndent', 'thTabs', 'thWrap', 'thWidth'].map(k => h('th', null, t(k))), h('th'))), tb)), add,
      h('h3', null, t('jsStyle')), toggle('singleQuote', 'quotes'), toggle('semi', 'semi')];
  }],
  data: ['data', 'sData', () => {
    const sp = h('small', null, '…'), stats = () => call('att.stats').then(s => { sp.textContent = `${bytes(s.bytes)}, ${plural(s.files, 'filesN')}`; }); stats();
    const err = e => toast(e.message, null, 6000);
    return [
      row(t('folder'), h('div.btns', null, h('button.b.small', { type: 'button', onclick: () => call('data.reveal') }, t('open')), !S.env.portable && h('button.b.small', { type: 'button', onclick: async () => { try { await A.flush(); const p = await call('data.change'); if (p && await confirmBox(t('switchQ', { p }), t('restart'))) { await A.flush(); await call('data.switch', p); } } catch (e) { err(e); } } }, t('change'))), S.env.dataDir),
      row(t('backup'), h('div.btns', null,
        h('button.b.small.primary', { type: 'button', onclick: async () => { const p = await call('save.dialog', `NotesOmega-${new Date().toLocaleDateString('sv')}.zip`, 'ZIP|*.zip'); if (!p) return; const done = toast(t('working'), null, 0); try { await A.flush(); await call('backup', p); toast(t('backupDone'), [t('reveal'), () => call('path.reveal', p)]); } catch (e) { err(e); } finally { done(); } } }, t('backupMake')),
        h('button.b.small', { type: 'button', onclick: async () => { const [p] = await call('open.dialog', 'ZIP|*.zip', true); if (!p) return; const done = toast(t('working'), null, 0); try { await A.forget(); const r = await call('restore', p); let nbs = []; try { nbs = JSON.parse(r.index)?.notebooks || []; } catch { } const n = r.added.filter(x => addFromFile(x, nbs)).length; saveIndex(); A.lists(true); toast(t('restored', { n: plural(n, 'notesN') })); stats(); } catch (e) { e.message.includes('NOT_A_BACKUP') ? toast(t('backupBad')) : err(e); } finally { done(); } } }, t('backupRestore'))), t('backupD')),
      row(t('transfer'), h('div.btns', null, h('button.b.small.primary', { type: 'button', onclick: () => { close?.('ok'); A.exportBox(); } }, t('expZip')), h('button.b.small', { type: 'button', onclick: () => { close?.('ok'); A.importPack(); } }, t('impZip'))), t('transferD')),
      row(t('dupes'), h('button.b.small', { type: 'button', onclick: async () => { const done = toast(t('working'), null, 0); try { const r = await A.dedupe(); if (r) toast(r.count ? t('dupesDone', { n: plural(r.count, 'filesN'), b: bytes(r.bytes) }) : t('dupesNone')); stats(); } catch (e) { err(e); } finally { done(); } } }, t('dupesGo')), t('dupesD')),
      h('div.b-row', null, h('div.b-lab', null, h('span', null, t('space')), sp), h('div.b-ctl', null, h('button.b.small', { type: 'button', onclick: async () => { await A.forget(); await A.flush(); const u = await call('att.unused', false); if (!u.count) return toast(t('cleanNone')); const n = plural(u.count, 'filesN'); if (!await confirmBox(t('cleanQ', { n, b: bytes(u.bytes) }), t('delete'), true)) return; const r = await call('att.unused', true); toast(t('cleaned', { n: plural(r.count, 'filesN'), b: bytes(r.bytes) })); stats(); } }, t('clean')))),
      row(t('trashDays'), pick([[0, t('never')], ...[7, 30, 90].map(n => [n, t('after', { n })])], S.set.trashDays, v => set('trashDays', v)), null, 'trashDays')];
  }],
  system: ['system', 'sSystem', () => {
    const hk = h('button.sel', { type: 'button' }), draw = () => { hk.textContent = S.env.hotkey || t('off'); }; draw();
    hk.onclick = () => { hk.textContent = t('hotkeyPress'); hk.classList.add('rec'); };
    const useKey = async v => { await call('hotkey', v || ''); S.env.hotkey = v; };
    const stop = () => { hk.classList.remove('rec'); draw(); };
    hk.onblur = stop;
    hk.onkeydown = async e => {
      if (!hk.classList.contains('rec')) return; e.preventDefault(); e.stopPropagation();
      if (e.key === 'Escape') return stop();
      if (/^(Control|Alt|Shift|Meta|AltGraph)$/.test(e.key)) return;
      const k = /^Key/.test(e.code) ? e.code.slice(3) : /^Digit/.test(e.code) ? e.code.slice(5) : /^F\d+$/.test(e.code) ? e.code : e.code === 'Space' ? 'Space' : null; if (!k) return;
      const mods = [e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift', e.metaKey && 'Win'].filter(Boolean); if (!mods.length && !/^F\d/.test(k)) return;
      const old = S.env.hotkey, v = [...mods, k].join('+'); if (await call('hotkey', v)) { S.env.hotkey = v; note('hotkey', old, v, useKey); } else { await call('hotkey', old); toast(t('hotkeyBusy')); } stop();
    };
    const off = h('button.ib', { type: 'button', title: t('off'), onclick: async () => { const old = S.env.hotkey; if (!old) return; await useKey(''); draw(); note('hotkey', old, '', useKey); } }, icon('x', 14));
    const useTray = v => { S.env.tray = v; return call('tray', v); }, shell = (k, on) => sw(on, async v => { const r = await call('shell.' + k, v), now = typeof r === 'boolean' ? r : v; if (now === v) note('shell.' + k, !v, v, x => call('shell.' + k, x)); return r; }, t(k === 'auto' ? 'autostart' : 'shellMenu'));
    const out = [row(t('onStart'), pick([['last', t('startLast')], ['empty', t('startEmpty')]], S.set.start, v => set('start', v)), null, 'start'), row(t('hotkey'), h('div.btns', null, hk, off), t('hotkeyD'), 'hotkey'), row(t('trayS'), sw(S.env.tray, v => { useTray(v); note('tray', !v, v, useTray); }, t('trayS')), t('trayD'), 'tray')], auto = h('div'), box = h('div'); out.push(auto, box);
    call('shell.get').then(s => { auto.append(row(t('autostart'), shell('auto', s.auto), t('autostartD'), 'shell.auto')); box.append(row(t('shellMenu'), shell('menu', s.menu), t('shellMenuD'), 'shell.menu')); });
    return out;
  }],
  keys: ['keys', 'sKeys', () => {
    const g = (k, rows) => [h('h3', null, t(k)), h('dl.keys', null, rows.map(([l, ...k]) => h('div', null, h('dt', null, t(l)), h('dd', null, k.map(x => h('kbd', null, x))))))];
    return [...g('grpNotes', [['newNote', 'Ctrl+N'], ['newCode', 'Ctrl+Shift+N'], ['openFile', 'Ctrl+O'], ['kSaveFile', 'Ctrl+S'], ['saveAs', 'F12'], ['closeTab', 'Ctrl+W'], ['undo', 'Ctrl+Z'], ['redo', 'Ctrl+Shift+Z'], ['kPick', 'Ctrl'], ['kRange', 'Shift'], ['reopen', 'Ctrl+Shift+T'], ['kNext', 'Ctrl+Tab'], ['kNth', 'Ctrl+1…9'], ['saveLayout', 'Ctrl+Shift+D'], ['commands', 'Ctrl+P'], ['kSearchAll', 'Ctrl+Shift+F']]),
      ...g('grpText', [['find', 'Ctrl+F'], ['replace', 'Ctrl+H'], ['bold', 'Ctrl+B'], ['italic', 'Ctrl+I'], ['underline', 'Ctrl+U'], ['link', 'Ctrl+K'], ['codeBlock', 'Ctrl+Shift+K'], ['kPlain', 'Ctrl+Shift+V'], ['datetime', 'F5'], ['kSlash', '/'], ['formatDocTip', 'Alt+Shift+F']]), h('p.note', null, t('kMd')),
      ...g('grpFiles', [['kFree', 'Alt'], ['kMagnet', 'Shift']]),
      ...g('grpView', [['split', 'Ctrl+\\'], ['sidebar', 'F8'], ['outline', 'F9'], ['focusMode', 'F11'], ['kZoom', 'Ctrl +', 'Ctrl −', 'Ctrl 0'], ['settings', 'Ctrl+,'], ['shortcuts', 'F1']])];
  }],
  about: ['info', 'sAbout', () => Brand.about({ logo: 'logo.svg', name: 'NotesOmega', version: S.env.version, text: t('about'), built: t('builtOn'), open: () => call('url', 'https://github.com/Exoriem'), openRepo: () => call('url', 'https://github.com/Exoriem/NotesOmega') })],
};
// „Przywróć domyślne” jest jednym krokiem historii; układ okna, język i dane zostają
const RESET = Object.keys(DEFAULTS).filter(k => !['lang', 'sidebar', 'sideW', 'outline', 'sort'].includes(k)), snap = o => structuredClone(Object.fromEntries(RESET.map(k => [k, o[k]])));
const useAll = o => { for (const [k, v] of Object.entries(structuredClone(o))) if (JSON.stringify(S.set[k]) !== JSON.stringify(v)) put(k, v); };

let close = null, offKeys = null;
export function openSettings(p0 = 'look') {
  close?.('ok'); hist = new Stack(5000); const mine = hist;
  close = dialog('settings', cl => {
    const body = h('div.set-body.b-body', { tabindex: -1 }), title = h('h2'), nav = h('nav.b-nav'), un = btn('undo', '', () => back()), re = btn('redo', '', () => back(true));
    paintHist = () => { un.disabled = !hist?.done.length; re.disabled = !hist?.undone.length; un.title = t('undo') + ' (Ctrl+Z)'; re.title = t('redo') + ' (Ctrl+Shift+Z)'; };
    go = (p, keep) => { const top = keep && p === page ? body.scrollTop : 0; page = p; title.textContent = t(PAGES[p][1]); body.replaceChildren(...[PAGES[p][2]()].flat()); body.scrollTop = top; nav.replaceChildren(...Object.entries(PAGES).map(([k, [ic, l]]) => h('button' + (k === p ? '.on' : ''), { type: 'button', 'aria-current': k === p ? 'page' : null, onclick: () => { go(k); nav.querySelector('.on').focus(); } }, icon(ic), h('span', null, t(l))))); paintHist(); };
    go(p0); const keys = e => { const k = e.key.toLowerCase(); if (!body.isConnected || [...document.querySelectorAll('dialog[open]')].at(-1) !== body.closest('dialog') || !e.ctrlKey || e.altKey || !(k === 'z' || k === 'y') || e.target.closest?.('.menu,.rec') || e.target.dataset?.typing) return; e.preventDefault(); e.stopPropagation(); back(e.shiftKey || k === 'y'); };
    document.addEventListener('keydown', keys, true); offKeys = () => document.removeEventListener('keydown', keys, true); // na dokumencie, bo po odświeżeniu strony ustawień fokus bywa poza oknem
    const reset = () => { const was = snap(S.set), def = snap(DEFAULTS); useAll(def); note('reset', was, def, useAll); go(page, true); };
    return [nav, h('div.b-main', null, h('div.b-head', null, title, h('span.set-u', null, un, re, h('button.b-x', { type: 'button', title: t('cancel'), 'aria-label': t('cancel'), onclick: () => cl() }, icon('x', 18)))), body,
      h('div.b-foot', null, h('button.b-btn.ghost', { type: 'button', onclick: reset }, t('restoreDef')), h('button.b-btn', { type: 'button', onclick: () => cl() }, t('cancel')), h('button.b-btn.primary', { type: 'button', onclick: () => { document.activeElement?.blur(); cl('ok'); } }, t('ok'))))];
  }, async v => { close = hist = go = null; offKeys?.(); if (v !== 'ok') while (await mine.undo()); }); // Anuluj cofa wszystko, co zmieniono w tym oknie
}
