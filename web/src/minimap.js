// Pomniejszony podgląd całego dokumentu po prawej stronie, zarazem pasek przewijania.
import { h } from './util.js';
export const MAP_W = 112;
export class Minimap {
  /** src: {scroller(), draw(ctx, y0, y1, s, css)} */
  constructor(src) {
    this.src = src; this.cv = h('canvas'); this.sl = h('i'); this.el = h('div.minimap', { 'aria-hidden': 'true' }, this.cv, this.sl); this.off = -1;
    this.el.addEventListener('pointerdown', e => {
      if (e.button) return; e.preventDefault(); const m = this.m(), r = this.el.getBoundingClientRect(), y = e.clientY - r.top, a = m.top * m.s - m.off; let grab = y - a;
      if (grab < 0 || grab > m.view * m.s) { this.to((y + m.off) / m.s - m.view / 2); const n = this.m(); grab = y - (n.top * n.s - n.off); }
      this.el.setPointerCapture(e.pointerId); this.el.classList.add('on');
      const room = Math.min(m.map, m.full * m.s) - m.view * m.s, mv = v => { if (room > 0) this.to((v.clientY - r.top - grab) / room * (m.full - m.view)); }, up = () => { this.el.removeEventListener('pointermove', mv); this.el.classList.remove('on'); };
      this.el.addEventListener('pointermove', mv); this.el.addEventListener('pointerup', up, { once: true }); this.el.addEventListener('pointercancel', up, { once: true });
    });
    this.el.addEventListener('wheel', e => { this.src.scroller().scrollTop += e.deltaY; }, { passive: true });
    this.ro = new ResizeObserver(() => this.redraw()); this.ro.observe(this.el);
    this.onscroll = () => this.place();
  }
  attach() { const s = this.src.scroller(); if (this.sc !== s) { this.sc?.removeEventListener('scroll', this.onscroll); this.sc = s; s?.addEventListener('scroll', this.onscroll, { passive: true }); } this.redraw(); }
  to(y) { this.src.scroller().scrollTop = y; this.place(); }
  m() { const c = this.src.scroller(), full = c.scrollHeight, view = c.clientHeight, top = c.scrollTop, map = this.el.clientHeight, s = Math.max(.07, Math.min(.125, MAP_W / (c.clientWidth || 900))); const over = Math.max(0, full * s - map); return { full, view, top, map, s, off: full > view ? top / (full - view) * over : 0 }; }
  place() { if (!this.el.clientHeight || !this.src.scroller()) return; const m = this.m(); this.sl.style.transform = `translateY(${m.top * m.s - m.off}px)`; this.sl.style.height = m.view * m.s + 'px'; if (Math.abs(m.off - this.off) > .4) this.redraw(); }
  redraw() { this.raf ||= requestAnimationFrame(() => { this.raf = 0; this.paint(); }); }
  soon() { clearTimeout(this.tm); this.tm = setTimeout(() => this.redraw(), 140); }
  paint() {
    if (!this.el.isConnected || !this.el.clientHeight || !this.src.scroller()) return; const m = this.m(), d = devicePixelRatio, w = this.el.clientWidth; this.off = m.off;
    if (this.cv.width !== Math.round(w * d) || this.cv.height !== Math.round(m.map * d)) { this.cv.width = Math.round(w * d); this.cv.height = Math.round(m.map * d); }
    const x = this.cv.getContext('2d'), css = getComputedStyle(this.el); x.setTransform(d, 0, 0, d, 0, 0); x.clearRect(0, 0, w, m.map); x.translate(0, -m.off); x.textBaseline = 'middle';
    this.src.draw(x, m.off / m.s, (m.off + m.map) / m.s, m.s, css); this.place();
  }
  destroy() { this.ro.disconnect(); clearTimeout(this.tm); cancelAnimationFrame(this.raf); this.sc?.removeEventListener('scroll', this.onscroll); this.el.remove(); }
}
/** Rysuje notatkę: te same wiersze, czcionki i kolory, tylko malutkie. */
export function drawRich(v) {
  return (x, y0, y1, s) => {
    const sc = v.scroller, b = sc.getBoundingClientRect(), ox = b.left - sc.scrollLeft, oy = b.top - sc.scrollTop, r = document.createRange(), root = v.ed.view.dom;
    if (y0 < 200 && v.title.value) { const c = v.title.getBoundingClientRect(), f = getComputedStyle(v.title); x.fillStyle = f.color; x.font = `700 ${parseFloat(f.fontSize) * s}px ${f.fontFamily}`; x.fillText(v.title.value, (c.left - ox) * s, (c.top - oy + c.height / 2) * s, c.width * s); }
    const kids = root.children; let lo = 0, hi = kids.length; while (lo < hi) { const m = (lo + hi) >> 1; if (kids[m].getBoundingClientRect().bottom - oy < y0) lo = m + 1; else hi = m; }
    for (let i = lo; i < kids.length; i++) {
      const k = kids[i], kr = k.getBoundingClientRect(); if (kr.top - oy > y1) break;
      if (k.classList.contains('cb')) { x.fillStyle = '#8882'; x.fillRect((kr.left - ox) * s, (kr.top - oy) * s, kr.width * s, kr.height * s); }
      const w = document.createTreeWalker(k, NodeFilter.SHOW_TEXT);
      for (let n; (n = w.nextNode());) {
        const p = n.parentElement; if (!n.data.trim() || p.closest('[contenteditable=false]')) continue; r.selectNodeContents(n); const rs = [...r.getClientRects()].filter(q => q.width > .5), tot = rs.reduce((a, q) => a + q.width, 0), f = getComputedStyle(p), pre = p.closest('pre'); let at = 0;
        const parts = pre ? n.data.split('\n').filter(z => z) : null; x.fillStyle = f.color; x.font = `${f.fontWeight} ${parseFloat(f.fontSize) * s}px ${f.fontFamily}`;
        rs.forEach((q, j) => { const len = Math.round(q.width / tot * n.data.length), txt = parts && parts.length === rs.length ? parts[j] : n.data.slice(at, at + len); at += len; const cy = q.top - oy + q.height / 2; if (cy > y0 - 30 && cy < y1 + 30) x.fillText(txt, (q.left - ox) * s, cy * s, q.width * s); });
      }
    }
    for (const o of v.objs?.list || []) {
      const e = v.objs.els.get(o.id), q = e?.el.getBoundingClientRect(); if (!q || q.bottom - oy < y0 || q.top - oy > y1) continue; const a = [(q.left - ox) * s, (q.top - oy) * s, q.width * s, q.height * s], md = e.body.querySelector('img,video');
      x.fillStyle = '#8886'; x.fillRect(...a); try { if (md && (md.naturalWidth || md.readyState > 1)) x.drawImage(md, ...a); } catch { }
    }
  };
}
