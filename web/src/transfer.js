// Eksport wybranych notatek do ZIP i ich import.
import { call } from './host.js';
import { h, fold, uid, ago } from './util.js';
import { icon, dialog, toast } from './ui.js';
import { t, plural } from './i18n.js';
import { S, live, nameOf, writeNote, saveIndex } from './store.js';
import { A } from './app.js';

/** Okno z listą notatek do zaznaczenia, wspólne dla eksportu i importu. go(ids, close) dostaje zaznaczone. */
function pickBox({ title, label, ic, all, books, pre, hint, go }) {
  const on = new Set(pre || all.map(n => n.id));
  dialog('transfer', close => {
    const list = h('div.tr-list'), cnt = h('span.tr-c'), q = h('input', { type: 'text', placeholder: t('search'), 'aria-label': t('search'), spellcheck: false, oninput: () => draw() });
    const ok = h('button.b.primary', { type: 'button', onclick: () => go([...on], close) }, icon(ic, 15), label), allB = h('input', { type: 'checkbox', 'aria-label': t('selAll'), onchange: () => { for (const n of vis()) allB.checked ? on.add(n.id) : on.delete(n.id); draw(); } });
    const vis = () => { const f = fold(q.value.trim()); return all.filter(n => !f || fold(nameOf(n) + ' ' + n.tags.join(' ')).includes(f)); };
    const state = () => { const v = vis(), k = v.filter(n => on.has(n.id)).length; allB.checked = !!k && k === v.length; allB.indeterminate = !!k && k < v.length; cnt.textContent = t('selCount', { n: on.size, m: all.length }); ok.disabled = !on.size; };
    const row = n => h('label.tr-r', null, h('input', { type: 'checkbox', checked: on.has(n.id), onchange: e => { e.target.checked ? on.add(n.id) : on.delete(n.id); draw(); } }), icon(n.kind === 'code' ? 'code' : 'note', 14), h('span', null, nameOf(n)), hint?.(n) && h('em', null, hint(n)), h('small', null, n.modified ? ago(n.modified) : ''));
    function draw() {
      const v = vis(), top = list.scrollTop, g = [...books, { id: null, name: t('noNotebook'), color: '#8b8f98' }].map(b => [b, v.filter(n => (books.some(x => x.id === n.notebook) ? n.notebook : null) === b.id)]).filter(x => x[1].length);
      list.replaceChildren(...g.flatMap(([b, ns]) => { const k = ns.filter(n => on.has(n.id)).length, c = h('input', { type: 'checkbox', checked: k === ns.length, onchange: () => { for (const n of ns) k === ns.length ? on.delete(n.id) : on.add(n.id); draw(); } }); c.indeterminate = !!k && k < ns.length; return [h('label.tr-r.tr-g', null, c, h('span.dot', { style: { background: b.color } }), h('span', null, b.name), h('small', null, `${k}/${ns.length}`)), ...ns.map(row)]; })); if (!g.length) list.append(h('p.none', null, t('noMatch'))); list.scrollTop = top; state();
    }
    draw();
    return [h('header', null, h('h2', null, title), h('button.ib', { type: 'button', title: t('close'), onclick: () => close() }, icon('x'))), h('div.tr-top', null, h('label.tr-r', null, allB, h('span', null, t('selAll'))), h('label.search', null, icon('search', 15), q)), list, h('footer', null, cnt, h('button.b', { type: 'button', onclick: () => close() }, t('cancel')), ok)];
  });
}

export async function exportBox(pre) {
  await A.flush(); const all = live().sort((a, b) => b.modified - a.modified); if (!all.length) return toast(t('emptyList'));
  pickBox({ title: t('expTitle'), label: t('expGo'), ic: 'export', all, books: S.notebooks, pre, go: async (ids, close) => {
    const p = await call('save.dialog', `NotesOmega-${plural(ids.length, 'notesN')}-${new Date().toLocaleDateString('sv')}.zip`, 'ZIP|*.zip'); if (!p) return; close(); const done = toast(t('working'), null, 0);
    try { const ns = ids.map(i => S.notes.get(i)).filter(Boolean), used = new Set(ns.map(n => n.notebook)); await call('pack.write', ids, p, JSON.stringify({ v: 1, notebooks: S.notebooks.filter(b => used.has(b.id)), notes: ns })); toast(t('expDone', { n: plural(ids.length, 'notesN') }), [t('reveal'), () => call('path.reveal', p)]); } catch (e) { toast(t('saveErr', { e: e.message }), null, 8000); } finally { done(); }
  } });
}

const body = n => n.kind === 'code' ? n.code || '' : JSON.stringify([n.doc?.content || [], (n.doc?.attrs?.objects || []).map(({ id, ...o }) => Object.entries(o).sort())]);
const base = s => s.replace(/_\d{1,3}$/, '');
export async function importPack() {
  const [p] = await call('open.dialog', 'NotesOmega ZIP|*.zip', true); if (!p) return; const done = toast(t('working'), null, 0), have = new Map();
  try {
    await A.flush(); const pack = await call('pack.list', p); let ix = {}; try { ix = JSON.parse(pack.index) || {}; } catch { }
    // Porównujemy tytuł i pełną treść razem z załącznikami.
    for (const m of live()) { try { put(have, JSON.parse(await call('note.read', m.id)), m.title); } catch { } }
    const books = [...(ix.notebooks || [])], all = [], twins = new Set();
    pack.notes.forEach((raw, i) => {
      let n; try { n = JSON.parse(raw); } catch { return; } if (!n?.id || n.trashed) return;
      if (n.notebook && !books.some(b => b.id === n.notebook)) books.push({ id: n.notebook, name: n.notebookName || t('notebooks'), color: '#3e8ef7' });
      const id = pack.names[i]; if (twin(have, n)) twins.add(id); all.push({ id, title: n.title || '', snippet: n.snippet, kind: n.kind, notebook: n.notebook, tags: n.tags || [], modified: n.modified });
    });
    if (!all.length) throw new Error('NOT_A_BACKUP');
    all.sort((a, b) => b.modified - a.modified);
    pickBox({ title: t('impPick'), label: t('impGo'), ic: 'zip', all, books, hint: n => twins.has(n.id) && t('impHave'), go: (names, close) => { close(); addNotes(p, names, ix, have); } });
  } catch (e) { failed(p, e); } finally { done(); }
}
const put = (have, n, title) => { const k = n.kind + '\0' + body(n); (have.get(k) || have.set(k, []).get(k)).push(title); };
/** Czy identyczna notatka już jest: ta sama treść i ta sama nazwa (z pominięciem dopisanego numeru). */
const twin = (have, n) => !!have.get(n.kind + '\0' + body(n))?.some(x => x === (n.title || '') || base(x) === base(n.title || ''));
const failed = (p, e) => toast(e.message.includes('NOT_A_BACKUP') ? t('packBad') : t('openErr', { n: p.split('\\').pop(), e: e.message }), null, 8000);

async function addNotes(p, picked, ix, have) {
  const done = toast(t('working'), null, 0), added = [], same = [], renamed = [], ids = [], names = new Set(live().map(n => n.title.toLowerCase()));
  try {
    const notes = await call('pack.read', p, picked);
    for (const raw of notes) {
      let n; try { n = JSON.parse(raw); } catch { continue; } if (!n?.id || n.trashed) continue; const title = n.title || '';
      if (twin(have, n)) { same.push(nameOf(n)); continue; }
      let name = title; if (title && names.has(title.toLowerCase())) { const b = names.has(base(title).toLowerCase()) ? base(title) : title; let i = 2; while (names.has(`${b}_${i}`.toLowerCase())) i++; name = `${b}_${i}`; renamed.push([title, name]); }
      let nb = null; if (n.notebook) { const o = ix.notebooks?.find(b => b.id === n.notebook) || { name: n.notebookName || t('notebooks') }; nb = S.notebooks.find(b => b.name === o.name); if (!nb) { nb = { id: S.notebooks.some(b => b.id === n.notebook) ? uid() : n.notebook, name: o.name, color: o.color || '#3e8ef7' }; S.notebooks.push(nb); } }
      const { doc, code, notebookName, ...m } = n; Object.assign(m, { id: S.notes.has(n.id) || S.gone.has(n.id) || !/^[\w-]{1,64}$/.test(n.id) ? uid() : n.id, title: name, notebook: nb?.id || null, tags: n.tags || [], trashed: 0 });
      await writeNote(m, m.kind === 'code' ? { code: code || '' } : { doc }, false); names.add(name.toLowerCase()); put(have, n, name); added.push(name || nameOf(m)); ids.push(m.id);
    }
    saveIndex(); A.lists(true); A.imported(ids);
  } catch (e) { done(); return failed(p, e); }
  done();
  dialog('ask.wide', close => [h('h2', null, t('impTitle')), h('p', null, t('impAdded', { n: plural(added.length, 'notesN') })),
    renamed.length ? h('div.imp', null, h('b', null, t('impRen')), h('ul', null, renamed.map(([a, b]) => h('li', null, `${a} → ${b}`)))) : '', same.length ? h('div.imp', null, h('b', null, t('impSame', { n: plural(same.length, 'notesN') })), h('ul', null, same.map(x => h('li', null, x)))) : '', h('div.row-end', null, h('button.b.primary', { type: 'button', autofocus: true, onclick: () => close() }, t('ok')))]);
}
