// Zawartość karty: notatka albo plik z dysku.
import { call } from './host.js';
import { h, debounce, basename, fullDate, ago } from './util.js';
import { past } from './undo.js';
import { icon, menu, toast, ask, confirmBox, promptBox, flash } from './ui.js';
import { t, plural } from './i18n.js';
import { S, readNote, writeNote, patchNote, saveDrafts, allTags, saveIndex, docText, nameOf } from './store.js';
import { TextSelection, createRich, checkDoc, emptyDoc, settle } from './rich.js';
import { Minimap, drawRich } from './minimap.js';
import { A } from './app.js';

const loadCode = () => import('./code.js');
/** Edytor kodu z podglądem dokumentu po prawej. */
function codeBox(v, make) {
  const box = h('div.code-host'), map = v.map = new Minimap({ scroller: () => v.code?.view.scrollDOM, draw: (...a) => v.code.drawMap(...a) });
  v.el.append(h('div.with-map', null, box, map.el)); v.code = make(box, () => map.soon()); map.ro.observe(v.code.view.contentDOM);
}
const brokenView = msg => h('div.empty', null, h('p', null, msg));

export class NoteView {
  constructor(id) { this.id = id; this.meta = S.notes.get(id); this.kind = this.meta.kind; this.dirty = false; this.el = h('section.view.' + this.kind); this.later = debounce(() => this.save(), 600); }
  async load() {
    let n = null;
    try { n = await readNote(this.id); if (n && this.kind === 'rich') checkDoc(n.doc || emptyDoc()); }
    catch (e) { this.broken = true; this.el.append(brokenView(t('broken', { p: `notes\\${this.id}.json` }))); return this; }
    const m = this.meta;
    this.title = h('textarea.note-title', { rows: 1, placeholder: t('title'), spellcheck: S.set.spell, value: m.title, 'aria-label': t('title'), oninput: () => this.retitle(m.title, this.title.value.replace(/\n/g, ' ')), onkeydown: e => { if (e.key === 'Enter' || e.key === 'ArrowDown' && this.title.selectionEnd === this.title.value.length) { e.preventDefault(); this.focus(true); } } });
    this.metaEl = h('div.note-meta');
    const head = h('header.note-head', null, this.title, this.metaEl);
    if (this.kind === 'code') {
      const { createCode } = await loadCode(); this.el.append(head);
      codeBox(this, (box, onpaint) => createCode(box, { text: n?.code || '', lang: m.lang, onpaint, onchange: () => this.touch(), onstate: () => A.viewState(this) }));
    } else {
      const page = h('div.page', null, head), box = h('div.prose-host'); page.append(box);
      this.scroller = h('div.scroll', { onmousedown: e => { if (e.target === this.scroller || e.target === page || e.target === box) { e.preventDefault(); this.ed.commands.focus('end', { scrollIntoView: false }); } } }, page);
      this.map = new Minimap({ scroller: () => this.scroller, draw: drawRich(this) }); this.el.append(h('div.with-map', null, this.scroller, this.map.el));
      this.ed = createRich(box, { doc: n?.doc, scroller: this.scroller, onchange: q => this.touch(q), onstate: () => A.viewState(this) }); this.objs = this.ed.objs; this.objs.onpaint = () => this.map.soon(); this.map.ro.observe(page);
      let first = true; this.objs.onsize = () => { if (first) { first = false; settle(this.ed, true); } };
    }
    this.paintMeta(); requestAnimationFrame(() => this.fit());
    return this;
  }
  setTitle(s, glow) { this.meta.title = s; if (this.title.value !== s) this.title.value = s; this.fit(); this.touch(); A.renameTab(this.id); if (glow) flash(this.title); }
  /** Pisanie tytułu bez dłuższej przerwy to jeden krok cofania. */
  retitle(a, b) {
    const p = past(this), e = p.done.at(-1), now = Date.now(); this.setTitle(b); if (e?.title && e.at === p.depth() && now - e.time < 900) { e.b = b; e.time = now; return; }
    const n = { title: true, time: now, a, b, undo: () => this.setTitle(n.a, true), redo: () => this.setTitle(n.b, true) }; p.add(n); A.viewState(this);
  }
  fit() { if (!this.title?.isConnected) return; this.title.style.height = '0'; this.title.style.height = this.title.scrollHeight + 'px'; this.map?.attach(); }
  touch(quiet) { this.past?.edited(); this.dirty = true; if (!quiet) this.meta.modified = Date.now(); this.later(); this.map?.soon(); A.changed(this); }
  body() { return this.kind === 'code' ? { code: this.code.text() } : { doc: this.ed.getJSON() }; }
  async save(force) {
    this.later.cancel();
    if (this.broken || !S.notes.has(this.id) || (!this.dirty && !force)) return true;
    const was = this.dirty; this.dirty = false;
    try { await writeNote(this.meta, this.body(), was); A.saved(this); return true; }
    catch (e) { this.dirty = was; A.saveFailed(e); return false; }
  }
  paintMeta() {
    if (!this.metaEl) return; const m = this.meta, nb = S.notebooks.find(b => b.id === m.notebook);
    this.metaEl.replaceChildren(
      h('button.chip.nb', { type: 'button', title: t('moveTo'), onclick: e => A.moveMenu(this.id, e.currentTarget, this) }, nb ? h('span.dot', { style: { background: nb.color } }) : icon('notebook', 13), nb?.name || t('noNotebook')),
      ...m.tags.map(x => h('span.chip.tag', null, '#' + x, h('button', { type: 'button', 'aria-label': t('delete'), onclick: () => this.setTags(m.tags.filter(y => y !== x)) }, icon('x', 11)))),
      h('button.chip.ghost', { type: 'button', onclick: e => this.addTag(e.currentTarget) }, icon('tag', 13), t('addTag')),
      h('span.date', { title: `${t('sortCreated')}: ${fullDate(m.created)}` }, ago(m.modified)));
  }
  setTags(tags) { A.edit([this.id], { tags }, 'uTags', null, this); }
  async addTag() {
    const v = await promptBox(t('addTag'), ''); if (!v) return;
    const add = v.split(/[,\s]+/).map(x => x.replace(/^#+/, '')).filter(Boolean); this.setTags([...new Set([...this.meta.tags, ...add])]);
  }
  focus(start) { if (this.code) this.code.focus(); else if (this.ed) { const v = this.ed.view; if (start) v.dispatch(v.state.tr.setSelection(TextSelection.atStart(v.state.doc))); v.focus(); } } // od razu, bez czekania na klatkę: pierwsza litera nie może zginąć
  text() { return docText(this.kind === 'code' ? this.code.text() : this.ed.getJSON()); }
  get name() { return nameOf(this.meta); }
  destroy() { this.later.cancel(); this.map?.destroy(); this.ed?.destroy(); this.code?.destroy(); this.el.remove(); }
}

export class FileView {
  constructor(path) { this.path = path; this.kind = 'file'; this.dirty = false; this.el = h('section.view.code'); this.check = debounce(() => this.sync(), 250); }
  get id() { return this.path; }
  get name() { return basename(this.path); }
  get key() { return this.path.toLowerCase(); }
  async load() {
    const d = S.drafts[this.key], { createCode } = await loadCode();
    let f; try { f = await call('file.read', this.path, d?.encoding || null); } catch (e) { if (!d) throw e; }
    if (!f && !d) throw new Error(t('missing'));
    if (f && (f.binary || f.tooBig) && !d) { this.reject = f.tooBig ? 'tooBig' : 'binary'; return this; }
    this.info = { encoding: d?.encoding || f?.encoding || 'utf-8', eol: d?.eol || f?.eol || 'CRLF', mtime: d ? d.mtime : f.mtime };
    this.savedText = f?.text ?? null; this.meta0 = this.info.encoding + this.info.eol;
    codeBox(this, (box, onpaint) => createCode(box, { onpaint, text: d ? d.text : f.text, file: this.name, lang: d?.lang, onchange: () => { this.past?.edited(); if (!this.dirty) { this.dirty = true; A.changed(this); } this.check(); }, onstate: () => A.viewState(this) }));
    if (d) { this.dirty = true; this.sync(); }
    return this;
  }
  /** Niezapisane zmiany w plikach przeżywają zamknięcie programu jako szkice. */
  sync() {
    const s = this.code.text(), same = s === this.savedText && this.info.encoding + this.info.eol === this.meta0;
    if (same) delete S.drafts[this.key]; else S.drafts[this.key] = { text: s, mtime: this.info.mtime, encoding: this.info.encoding, eol: this.info.eol };
    saveDrafts(); if (this.dirty === same) { this.dirty = !same; } A.changed(this);
  }
  async save(force) { if (!force) { if (this.dirty) this.check.flush(); return true; } return this.write(this.path); }
  async write(path) {
    this.check.cancel();
    try {
      if (path === this.path) { const [m] = await call('file.stat', [path]); if (m && m !== this.info.mtime && !await confirmBox(t('overwriteQ', { n: this.name }), t('overwrite'), true)) return false; }
      if (S.set.fmtOnSave) try { await this.code.format(); } catch { /* błąd składni nie może blokować zapisu */ }
      const s = this.code.text(), r = await call('file.write', path, s, this.info.encoding, this.info.eol);
      delete S.drafts[this.key]; saveDrafts();
      if (r.encoding !== this.info.encoding) { this.info.encoding = r.encoding; toast(t('encChanged')); }
      this.info.mtime = r.mtime; this.savedText = s; this.meta0 = this.info.encoding + this.info.eol; this.check.cancel(); this.dirty = this.code.text() !== s;
      if (path !== this.path) { A.repath(this, path); this.code.setFile(basename(path)); }
      A.saved(this); return true;
    } catch (e) { A.saveFailed(e); return false; }
  }
  async saveAs() { const p = await call('save.dialog', this.name, null, this.path.replace(/[\\/][^\\/]*$/, '')); return p ? this.write(p) : false; }
  async reload(enc) {
    const f = await call('file.read', this.path, enc || null); if (f.text == null) return;
    Object.assign(this.info, { encoding: f.encoding, eol: f.eol, mtime: f.mtime }); this.savedText = f.text; this.meta0 = f.encoding + f.eol; this.code.setText(f.text); this.check.cancel(); this.sync();
  }
  async extCheck(m) {
    if (!m || m === this.info.mtime || this.asking) return;
    if (!this.dirty) { await this.reload(); toast(t('reloaded', { n: this.name })); return; }
    this.asking = true;
    const r = await ask(t('extChanged', { n: this.name }), [['keep', t('keepMine'), 'primary'], ['load', t('reload')]]);
    if (r === 'load') await this.reload(); else this.info.mtime = m;
    this.asking = false;
  }
  text() { return this.code.text(); }
  focus() { this.code?.focus(); }
  fit() { this.map?.attach(); }
  paintMeta() {}
  destroy() { this.check.cancel(); this.map?.destroy(); this.code?.destroy(); this.el.remove(); }
}
