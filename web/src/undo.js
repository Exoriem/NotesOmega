// Cofanie: osobna historia dla panelu notatek, układów, ustawień i dla każdej otwartej notatki.
import { closeHistory, undoDepth, redoDepth, undoNoScroll, redoNoScroll } from '@tiptap/pm/history';

/** Wpis: {label, undo, redo, marks?, drop?}. Kroki wykonują się po kolei, także przy szybkim naciskaniu. */
export class Stack {
  constructor(max = 80) { this.max = max; this.done = []; this.undone = []; this.q = Promise.resolve(); }
  push(e) { this.done.push(e); this.undone = []; while (this.done.length > this.max) this.done.shift().drop?.(); }
  run(fn) { const r = this.q.then(fn); this.q = r.catch(() => {}); return r; }
  undo() { return this.run(async () => { const e = this.done.pop(); if (!e) return null; e.close?.(); await e.undo(); this.undone.push(e); return e; }); }
  redo() { return this.run(async () => { const e = this.undone.pop(); if (!e) return null; await e.redo(); this.done.push(e); return e; }); }
  /** „Cofnij” w powiadomieniu dotyczy właśnie tej zmiany, nawet gdy po niej były następne. */
  revert(e) { return this.run(async () => { const i = this.done.indexOf(e); if (i < 0) return null; this.done.splice(i, 1); await e.undo(); this.undone.push(e); return e; }); }
  forget(f) { this.done = this.done.filter(e => !f(e)); this.undone = this.undone.filter(e => !f(e)); }
}

/** Historia jednej karty: zmiany treści pamięta edytor, a tu dochodzą tytuł, tagi, notes i język, w tej samej kolejności. */
export class Past {
  constructor(v) { this.v = v; this.done = []; this.undone = []; this.busy = false; }
  depth(redo) { const v = this.v; return v.ed ? (redo ? redoDepth : undoDepth)(v.ed.state) : v.code ? v.code.depth(redo) : 0; }
  can(redo) { return !!(redo ? this.undone : this.done).length || this.depth(redo) > 0; }
  add(e) {
    e.at = this.depth(); this.done.push(e); this.undone = []; if (this.done.length > 200) this.done.shift();
    const v = this.v; if (v.ed) v.ed.view.dispatch(closeHistory(v.ed.state.tr)); else v.code?.seal(); // dalsze pisanie to już nowy krok
  }
  /** Nowa zmiana treści unieważnia to, co można było ponowić. */
  edited() { if (!this.busy) this.undone = []; }
  async step(redo) {
    const from = redo ? this.undone : this.done, to = redo ? this.done : this.undone, e = from.at(-1), d = this.depth();
    if (e && (redo ? e.at === d || !this.depth(true) : e.at >= d)) { from.pop(); to.push(e); e.close?.(); this.busy = true; try { await e[redo ? 'redo' : 'undo'](); } finally { this.busy = false; } return true; }
    if (!this.depth(redo)) return false;
    this.busy = true; try { this.edit(redo); } finally { this.busy = false; } return true;
  }
  async revert(e) { const i = this.done.indexOf(e); if (i < 0) return; this.done.splice(i, 1); this.undone.push(e); await e.undo(); }
  edit(redo) {
    const v = this.v; if (!v.ed) return void v.code[redo ? 'redo' : 'undo'](); const ed = v.ed, doc = ed.state.doc, was = v.objs.list;
    (redo ? redoNoScroll : undoNoScroll)(ed.state, ed.view.dispatch);
    if (ed.state.doc.content.eq(doc.content)) v.objs.glow(was); else ed.view.dispatch(ed.state.tr.scrollIntoView());
  }
}
export const past = v => v.past ||= new Past(v);

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b), by = (a, id) => a.find(x => x.id === id);
/** Przenosi na listę tylko różnice między dwoma jej stanami, więc późniejsze zmiany innych pozycji zostają. */
export function swap(list, from, to) {
  const out = list.filter(x => by(to, x.id) || !by(from, x.id)).map(x => { const b = by(to, x.id); return b && !same(by(from, x.id), b) ? structuredClone(b) : x; });
  to.forEach((x, i) => { if (!by(from, x.id) && !by(out, x.id)) out.splice(i, 0, structuredClone(x)); });
  const ids = a => a.map(x => x.id), order = ids(to);
  if (from.length === to.length && !same(ids(from), order) && same(ids(from).sort(), [...order].sort())) { const at = x => { const i = order.indexOf(x.id); return i < 0 ? 1e9 : i; }; out.sort((a, b) => at(a) - at(b)); }
  return out;
}
export const changedIds = (a, b) => [...new Set([...a, ...b].map(x => x.id))].filter(id => !same(by(a, id), by(b, id)));
