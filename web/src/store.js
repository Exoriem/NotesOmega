import { call } from './host.js';
import { debounce, uid } from './util.js';
import { t } from './i18n.js';

export const DEFAULTS = {
  lang: 'pl', theme: 'ciemny', accent: '', uiFont: '', uiScale: 1,
  noteFont: '', noteSize: 16, lineHeight: 1.6, width: 'full', minimap: true, bigQuiet: false, spell: true, toolbar: true, layoutBar: true, statusBar: true,
  codeFont: 'Cascadia Code', codeSize: 14, ligatures: false, lineNumbers: true, wrap: false, fmtOnSave: false,
  langs: { JavaScript: { size: 2 }, TypeScript: { size: 2 }, HTML: { size: 2 }, CSS: { size: 2 }, JSON: { size: 2 }, YAML: { size: 2 }, Markdown: { size: 2, wrap: true }, Python: { size: 4 }, Java: { size: 4 }, 'C#': { size: 4 }, 'C++': { size: 4 }, PHP: { size: 4 }, Go: { size: 4, tabs: true }, Rust: { size: 4 }, Lua: { size: 4, tabs: true }, SQL: { size: 4 } },
  langDef: { size: 4, tabs: false, width: 80 }, singleQuote: false, semi: true,
  trashDays: 30, start: 'last', sidebar: true, sideW: 268, outline: false, sort: 'modified',
};
export const S = { set: { ...DEFAULTS }, notes: new Map(), notebooks: [], layouts: [], recent: [], files: [], drafts: {}, env: {}, gone: new Map() }; // files: pliki z dysku przypisane do notesów (sama ścieżka); gone: usunięte na zawsze, które do zamknięcia programu można jeszcze przywrócić

let onFail = () => {};
export const setFail = f => { onFail = f; };
const write = (name, get) => async () => { try { await call('doc.write', name, JSON.stringify(get())); } catch (e) { onFail(e); } };
const indexObj = () => ({ v: 1, notebooks: S.notebooks, recent: S.recent, files: S.files, gone: [...S.gone.keys()], notes: [...S.notes.values()] });
export const saveIndex = debounce(write('index', indexObj), 400);
export const saveSettings = debounce(write('settings', () => S.set), 300);
export const saveLayouts = debounce(write('layouts', () => S.layouts), 200);
export const saveDrafts = debounce(write('drafts', () => S.drafts), 700);

const parse = s => { if (s == null) return null; try { return JSON.parse(s); } catch { return undefined; } };
export async function boot() {
  const b = await call('boot'); S.env = b;
  const bad = [];
  const get = n => { const v = parse(b[n]); if (v === undefined) bad.push(n); return v ?? null; };
  const st = get('settings') || {};
  S.set = { ...DEFAULTS, ...st, langs: { ...(st.langs || DEFAULTS.langs) }, langDef: { ...DEFAULTS.langDef, ...st.langDef } };
  if (!b.settings) S.set.lang = /^pl/i.test(navigator.language) ? 'pl' : 'en'; // pierwsze uruchomienie: język Windows (MainForm.cs)
  if (!(st.v >= 2)) { // 1.1: tekst na całą szerokość i jedna kopia każdego pliku
    S.set.width = 'full'; S.set.v = 2; saveSettings(); await call('att.dedupe', 300 * 1048576).catch(() => {});
  }
  if (!(st.v >= 3)) { // 1.4: motywy i akcenty wspólne z pozostałymi programami
    const ac = { '#f2762e': '#f97f2c', '#3fa35b': '#2b9a57', '#12a594': '#0e9384', '#3b82f6': '#2f7de1' };
    if (S.set.theme === 'grafit') S.set.theme = 'ciemny'; S.set.accent = ac[S.set.accent] || S.set.accent; S.set.v = 3; saveSettings();
  }
  S.layouts = get('layouts') || []; S.drafts = get('drafts') || {};
  const ix = get('index');
  for (const n of bad) await call('doc.quarantine', n);
  let rebuilt = false;
  if (ix) { S.notebooks = ix.notebooks || []; S.recent = ix.recent || []; S.files = (ix.files || []).filter(f => f?.path && S.notebooks.some(b => b.id === f.notebook)); for (const n of ix.notes) S.notes.set(n.id, n); for (const id of ix.gone || []) if (!S.notes.has(id)) S.gone.set(id, null); }
  else { const all = await call('note.all'); for (const s of all) addFromFile(s); rebuilt = bad.includes('index'); if (all.length) saveIndex(); }
  return { session: get('session'), rebuilt };
}
/** Odtwarza wpis w spisie z pliku notatki. */
export function addFromFile(json, nbs) {
  const n = parse(json); if (!n?.id) return false;
  const { doc, code, notebookName, ...meta } = n;
  if (meta.notebook && !S.notebooks.some(b => b.id === meta.notebook)) { const nb = nbs?.find(b => b.id === meta.notebook) || { id: meta.notebook, name: notebookName || t('notebooks'), color: '#888888' }; S.notebooks.push(nb); }
  S.notes.set(meta.id, { tags: [], ...meta }); return true;
}

/* ---------- notatki ---------- */
export function newMeta(p = {}) {
  const now = Date.now();
  return { id: uid(), title: '', kind: 'rich', notebook: null, tags: [], pinned: false, trashed: 0, created: now, modified: now, snippet: '', ...p };
}
export function docText(n) {
  if (!n) return '';
  if (typeof n === 'string') return n;
  if (n.type === 'text') return n.text;
  if (n.type === 'hardBreak') return '\n';
  if (n.type === 'file' || n.type === 'image') return (n.attrs?.name || n.attrs?.alt || '') + '\n';
  const s = (n.content || []).map(docText).join('');
  if (n.type === 'doc') return s + (n.attrs?.objects || []).map(o => o.name + '\n').join('');
  return n.content?.[0]?.type === 'text' || /^(paragraph|heading|codeBlock)$/.test(n.type) ? s + '\n' : s;
}
export async function writeNote(meta, body, snapshot = true) {
  const had = !!meta.snippet, text = docText(meta.kind === 'code' ? body.code : body.doc);
  meta.snippet = text.slice(0, 400).replace(/\s+/g, ' ').trim().slice(0, 140);
  S.notes.set(meta.id, meta);
  const nb = S.notebooks.find(b => b.id === meta.notebook);
  await call('note.write', meta.id, JSON.stringify({ ...meta, notebookName: nb?.name, ...body }), [meta.title, meta.tags.map(x => '#' + x).join(' '), text].filter(Boolean).join('\n'), snapshot && had);
  saveIndex();
}
export async function readNote(id) {
  const raw = await call('note.read', id); if (raw == null) return null;
  const n = parse(raw); if (!n) throw new Error('JSON');
  return n;
}
let chain = Promise.resolve();
/** Zmienia opis notatki (tytuł, tagi, notes...), również w jej pliku na dysku. */
export function patchNote(id, patch, openView) {
  const m = S.notes.get(id); if (!m) return;
  Object.assign(m, patch); saveIndex();
  if (openView) return openView.save(true);
  return chain = chain.then(async () => { if (!S.notes.has(id)) return; const n = await readNote(id); if (n && S.notes.has(id)) await writeNote(m, m.kind === 'code' ? { code: n.code || '' } : { doc: n.doc }, false); }).catch(onFail);
}
export const settled = () => chain;
/** Bez tytułu notatkę opisuje jej początek. */
export const nameOf = n => n?.title || (n?.snippet ? n.snippet.slice(0, 42).trim() + (n.snippet.length > 42 ? '…' : '') : t('untitled'));
const low = p => p.toLowerCase();
/** Notes, do którego przypisano plik z dysku. */
export const fileBook = p => { const f = S.files.find(x => low(x.path) === low(p)); return f && S.notebooks.find(b => b.id === f.notebook) || null; };
export const live = () => [...S.notes.values()].filter(n => !n.trashed);
export const allTags = () => { const m = new Map(); for (const n of live()) for (const x of n.tags) m.set(x, (m.get(x) || 0) + 1); return [...m].sort((a, b) => a[0].localeCompare(b[0], 'pl')); };
