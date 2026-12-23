// Obrazki i pliki leżące swobodnie na stronie. Są zapisane w atrybucie dokumentu (doc.attrs.objects),
// więc nie zajmują miejsca w tekście, a Ctrl+Z działa na nie tak samo jak na tekst.
import { closeHistory, undoNoScroll, redoNoScroll } from '@tiptap/pm/history';
import { call } from './host.js';
import { h, ext, uid, bytes, debounce, IMG, AUDIO, VIDEO, TEXT } from './util.js';
import { icon, menu, toast, flash } from './ui.js';
import { t } from './i18n.js';

const SNAP = 8, NEAR = 260; // magnes: od ilu pikseli chwyta i jak daleko szuka sąsiadów
const GAP = 12, MIN = 24, CARD = 58;
export const kindOf = n => IMG.test(ext(n)) && ext(n) !== 'ico' ? 'image' : VIDEO.test(ext(n)) ? 'video' : AUDIO.test(ext(n)) ? 'audio' : 'file';
const fixedH = k => k === 'file' ? CARD : k === 'audio' ? CARD + 46 : 0;
const fail = e => toast(e.message);
export const WRAPS = ['auto', 'left', 'right', 'tb', 'front', 'behind'];
export const fileIcon = e => IMG.test(e) ? 'fimg' : AUDIO.test(e) ? 'audio' : VIDEO.test(e) ? 'video' : /^(zip|rar|7z|gz|tar)$/.test(e) ? 'zip' : /^(xlsx?|ods|csv)$/.test(e) ? 'sheet' : TEXT.test(e) ? 'code' : /^(docx?|odt|rtf|pdf)$/.test(e) ? 'note' : 'file';

/** Zwalnia film z pamięci od razu, bez czekania na sprzątanie przeglądarki. */
export const unload = v => { v.onplay = v.onpause = v.onended = v.onerror = v.onloadeddata = null; v.pause(); v.removeAttribute('src'); v.load(); v.remove(); };
/** Miniatura filmu: {url, w, h}, {missing} albo null. Robi ją Windows; tylko gdy nie umie, raz otwieramy film, a obraz zostaje na dysku. */
const thumbs = new Map(); let grabs = Promise.resolve();
const thumb = src => { let p = thumbs.get(src); if (!p) thumbs.set(src, p = call('att.thumb', src).then(r => r || (grabs = grabs.then(() => grab(src)))).catch(() => null).then(r => { if (!r?.url) thumbs.delete(src); return r; })); return p; };
const grab = src => new Promise(res => {
  const v = document.createElement('video'), id = setTimeout(() => end(null), 8000), end = r => { clearTimeout(id); v.onseeked = null; unload(v); res(r); };
  const draw = () => { try { const k = Math.min(1, 720 / Math.max(v.videoWidth, v.videoHeight)), c = document.createElement('canvas'); c.width = Math.round(v.videoWidth * k); c.height = Math.round(v.videoHeight * k); c.getContext('2d').drawImage(v, 0, 0, c.width, c.height); const url = c.toDataURL('image/jpeg', .84); call('att.thumbPut', src, url.split(',')[1]).catch(() => {}); end({ url, w: c.width, h: c.height }); } catch { end(null); } };
  v.crossOrigin = 'anonymous'; v.muted = true; v.preload = 'auto'; v.onerror = () => end(null); v.onloadeddata = () => { v.onloadeddata = null; const at = isFinite(v.duration) ? Math.min(1, v.duration / 10) : 0; if (at) { v.onseeked = draw; v.currentTime = at; } else draw(); }; v.src = src;
});
const players = new Set(); // wczytane odtwarzacze; zatrzymane znikają, gdy rusza następny film
const REST = 5000; // tyle po kliknięciu gdzie indziej skończony film zostaje jeszcze w pamięci
/** Kliknięty film zostaje; kliknięcie obok albo przejście do innego programu zaczyna odliczanie. */
const leave = t => { for (const p of players) { p.away = t && p.has(t) ? 0 : p.away || Date.now(); p.rest(); } };
document.addEventListener('pointerdown', e => leave(e.target), true); addEventListener('blur', () => leave(null));
const trim = debounce(() => { if (!players.size) call('mem.trim').catch(() => {}); }, 800);

/** Naturalny rozmiar obrazka albo filmu. */
const natural = o => new Promise(res => {
  const k = kindOf(o.name), id = setTimeout(() => res(null), 4000), done = (w, hh) => { clearTimeout(id); res(w && hh ? [w, hh] : null); };
  if (k === 'image') { const i = new Image(); i.onload = () => done(i.naturalWidth, i.naturalHeight); i.onerror = () => done(); i.src = o.src; }
  else if (k === 'video') { const v = document.createElement('video'); v.preload = 'metadata'; const fin = (...a) => { v.onloadedmetadata = null; unload(v); done(...a); }; v.onloadedmetadata = () => fin(v.videoWidth, v.videoHeight); v.onerror = () => fin(); v.src = o.src; }
  else done();
});

export class Objects {
  /** act: działania na pliku {open, lightbox, save, external} */
  constructor(ed, canvas, scroller, act) {
    Object.assign(this, { ed, canvas, scroller, act }); this.els = new Map(); this.sel = null; this.live = null; this.last = null; this.W = 0;
    this.shim = h('div.shim', { contenteditable: 'false', 'aria-hidden': 'true' }); this.back = h('div.ob-back'); this.top = h('div.ob-top'); this.wide = h('div.ob-wide');
    canvas.prepend(this.back, this.shim); canvas.append(this.top, this.wide);
    this.ro = new ResizeObserver(() => this.measure()); this.ro.observe(canvas);
    this.out = e => { if (this.sel && !e.target.closest?.('.ob,.menu,dialog,.toasts')) this.select(null); }; document.addEventListener('pointerdown', this.out, true);
    this.relist = debounce(() => { if (this.lists !== this.hasLists()) this.flow(); }, 200);
    this.W = Math.floor(canvas.clientWidth); this.render();
  }
  measure() { const w = Math.floor(this.canvas.clientWidth); if (w && w !== this.W) { this.W = w; this.render(); this.onsize?.(); } }
  get list() { return this.ed.state.doc.attrs.objects || []; }
  hasLists() { return !!this.ed.view.dom.querySelector('ul,ol'); }
  update() { if (this.ed.state.doc.attrs.objects !== this.last) this.render(); else this.relist(); }
  /** Jedna zmiana = jeden krok cofania. */
  commit(list, silent) { const tr = this.ed.state.tr.setDocAttribute('objects', list); if (silent) tr.setMeta('addToHistory', false); else closeHistory(tr); this.ed.view.dispatch(tr); }
  patch(id, p) { this.commit(this.list.map(o => o.id === id ? { ...o, ...p } : o)); }
  remove(id) { this.select(null); this.commit(this.list.filter(o => o.id !== id)); this.ed.view.dom.focus({ preventScroll: true }); }
  /** Obiekt zawsze zachowuje swoje miejsce i rozmiar; gdy okno jest węższe, strona przewija się w poziomie. */
  geo(o) {
    if (this.live?.id === o.id) o = { ...o, ...this.live }; return { x: Math.max(0, o.x), y: Math.max(0, o.y), w: o.w, h: fixedH(kindOf(o.name)) || o.h };
  }
  render() {
    const list = this.last = this.list, seen = new Set();
    list.forEach((o, i) => {
      seen.add(o.id); let e = this.els.get(o.id);
      if (!e || e.src !== o.src || e.name !== o.name) { e?.stop(); e?.el.remove(); e?.body.remove(); e = this.make(o); this.els.set(o.id, e); }
      const g = this.geo(o), behind = o.wrap === 'behind';
      for (const x of behind ? [e.el, e.body] : [e.el]) { Object.assign(x.style, { left: g.x + 'px', top: g.y + 'px', width: g.w + 'px', height: g.h + 'px', zIndex: i + 1 }); }
      if (behind) { if (e.body.parentElement !== this.back) this.back.append(e.body); } else if (e.body.parentElement !== e.el) { e.body.removeAttribute('style'); e.el.prepend(e.body); }
      e.el.classList.toggle('behind', behind); if (e.el.parentElement !== this.top) this.top.append(e.el);
    });
    for (const [id, e] of this.els) if (!seen.has(id)) { e.stop(); e.el.remove(); e.body.remove(); this.els.delete(id); if (this.sel === id) this.sel = null; }
    this.flow();
  }
  /** Prawy brzeg najdalszego obiektu (z miejscem na uchwyty ramki). */
  span() { return Math.max(0, ...this.list.map(o => { const g = this.geo(o), e = Math.ceil(g.x + g.w); return e > this.W ? e + 10 : e; })); }
  /** Zawijanie: strona dzielona jest na poziome pasy, a w każdym lewy i prawy „float” zasłania miejsce zajęte przez obiekty. */
  flow() {
    const W = this.W; if (!W) return; const far = Math.max(this.hold || 0, this.span()); this.wide.style.left = far - 1 + 'px'; this.wide.hidden = far <= W; this.lists = this.hasLists(); const gl = this.lists ? 34 : GAP, z = []; let end = 0;
    for (const o of this.list) {
      const g = this.geo(o); end = Math.max(end, g.y + g.h); if (o.wrap === 'front' || o.wrap === 'behind' || g.x >= W) continue; // poza szerokością tekstu nie ma czego omijać
      const l = g.x, r = W - g.x - g.w, side = o.wrap === 'left' || o.wrap === 'right' || o.wrap === 'tb' ? o.wrap : l > r ? 'left' : 'right';
      z.push({ a: Math.max(0, Math.round(g.y - GAP / 2)), b: Math.round(g.y + g.h + GAP / 2), l: side === 'left' ? 0 : side === 'tb' ? W : g.x + g.w + gl, r: side === 'left' ? W - g.x + GAP : 0 });
    }
    const cuts = [...new Set([0, ...z.flatMap(k => [k.a, k.b])])].sort((a, b) => a - b), bands = [];
    for (let i = 0; i + 1 < cuts.length; i++) {
      const a = cuts[i], b = cuts[i + 1]; let l = 0, r = 0; for (const k of z) if (k.a < b && k.b > a) { l = Math.max(l, Math.min(W, k.l)); r = Math.max(r, k.r); }
      if (l + r > W - 90 && l + r > 0) { l = W; r = 0; } // zbyt wąsko na sensowny wiersz
      const p = bands.at(-1); if (p && p.l === l && p.r === r) p.h += b - a; else bands.push({ l, r, h: b - a });
    }
    const key = bands.map(b => [b.l, b.r, b.h].map(Math.round).join()).join(';'); if (key !== this.key) { this.key = key; this.shim.replaceChildren(...bands.flatMap(b => [h('i', { style: { float: 'left', clear: 'left', width: Math.floor(b.l) + 'px', height: b.h + 'px' } }), h('i', { style: { float: 'right', clear: 'right', width: Math.floor(b.r) + 'px', height: b.h + 'px' } })])); }
    this.canvas.style.minHeight = end + 40 + 'px'; this.onpaint?.();
  }
  make(o) {
    const k = kindOf(o.name), e = ext(o.name), id = o.id, cur = () => this.list.find(x => x.id === id);
    const lost = () => { body.classList.add('lost'); body.dataset.msg = t('missing') + ': ' + o.name; };
    let body, media = null, pic = null, stop = null, pos = 0;
    if (k === 'image') { media = h('img', { src: o.src, alt: o.name, draggable: 'false', decoding: 'async' }); body = h('div.ob-body', null, media); }
    else if (k === 'video') {
      pic = h('img', { alt: '', draggable: 'false', decoding: 'async', hidden: true, onload: () => this.onpaint?.() }); body = h('div.ob-body.film', null, pic, h('div.shield'));
      thumb(o.src).then(r => { if (r?.url) { pic.src = r.url; pic.hidden = false; } else if (r?.missing) lost(); });
    }
    else {
      const go = TEXT.test(e) ? t('openTab') : e === 'pdf' ? t('preview') : t('open');
      body = h('div.ob-body', null, h('div.file-card', null, h('span.file-ic', null, icon(fileIcon(e), 22)), h('span.file-t', null, h('b', null, o.name), h('small', null, [e.toUpperCase(), o.size ? bytes(o.size) : ''].filter(Boolean).join(' · '))), k === 'file' && h('button.b.small', { type: 'button', onclick: () => this.act.open(o) }, go)), k === 'audio' && (media = h('audio', { src: o.src, controls: true, preload: 'none' })));
    }
    if (media) media.onload = media.onloadeddata = () => this.onpaint?.();
    if (media) media.onerror = lost;
    const play = k === 'video' && h('button.ob-play', { type: 'button', title: t('play'), 'aria-label': t('play'), onclick: () => {
      if (media && !media.paused) return media.pause(); this.select(null); for (const p of [...players]) if (p.v !== media && p.v.paused) p.stop();
      if (!media) { // odtwarzacz powstaje dopiero teraz; gdy nie jest już potrzebny, znowu zostaje sama miniatura
        const v = media = h('video', { controls: true, preload: 'auto', src: o.src }), me = { v, away: 0, has: x => el.contains(x) || body.contains(x), idle: () => me.away && v.paused && (v.ended || me.off) && v !== document.pictureInPictureElement, rest: () => { clearTimeout(me.id); if (me.idle()) me.id = setTimeout(() => { if (me.idle()) me.stop(); }, Math.max(0, REST - Date.now() + me.away)); } }, sync = () => { if (media === v) this.playState(el, v, play); };
        const eye = new IntersectionObserver(a => { me.off = !a.at(-1).isIntersecting; if (v.isConnected) me.rest(); else if (v.paused) stop?.(); });
        stop = me.stop = () => { if (media !== v) return; pos = v.ended ? 0 : v.currentTime; media = stop = null; clearTimeout(me.id); eye.disconnect(); players.delete(me); trim(); unload(v); body.classList.remove('loaded'); this.playState(el, { paused: true }, play); };
        v.onplay = sync; v.onpause = () => { if (!v.isConnected) stop?.(); else if (!v.ended) sync(); }; v.onended = () => { sync(); me.rest(); }; v.onerror = () => { stop?.(); call('att.thumb', o.src).then(r => { if (r?.missing) lost(); else toast(t('noCodec'), [t('openExt'), () => this.act.external(o.src, o.name)]); }, fail); }; v.onloadeddata = () => this.onpaint?.();
        if (pos) v.currentTime = pos; players.add(me); pic.after(v); body.classList.add('loaded'); eye.observe(v);
      }
      media.play().catch(() => {}); media.focus({ preventScroll: true });
    } }, icon('play', 30));
    const dots = h('button.ib.ob-more', { type: 'button', title: t('more'), 'aria-label': t('more'), onclick: () => { this.select(id); this.menu(cur(), dots); } }, icon('more'));
    const grips = (k === 'image' || k === 'video' ? ['n', 'e', 's', 'w', 'ne', 'se', 'sw', 'nw'] : ['e', 'w']).map(d => h('i.hd.' + d, { 'data-d': d }));
    const el = h('div.ob.' + k, { tabindex: -1, role: 'group', 'aria-label': o.name, title: k === 'image' || k === 'video' ? o.name : null }, body, grips, play, dots);
    el.addEventListener('pointerdown', ev => this.down(ev, cur(), el));
    for (const n of ['dragstart', 'selectstart']) el.addEventListener(n, ev => ev.preventDefault());
    el.addEventListener('mousedown', ev => { if (!ev.target.closest('video,audio')) ev.preventDefault(); }); // przeciąganie po filmie nie zaznacza tekstu obok
    el.addEventListener('contextmenu', ev => { ev.preventDefault(); ev.stopPropagation(); if (el.classList.contains('playing')) return; this.select(id); this.menu(cur(), { x: ev.clientX, y: ev.clientY }); });
    el.addEventListener('dblclick', ev => { if (ev.target.closest('button,audio')) return; if (k === 'image') this.act.lightbox(o.src, o.name); else if (k === 'file') this.act.open(o); });
    el.addEventListener('keydown', ev => this.keys(ev, id));
    return { el, body, stop: () => stop?.(), src: o.src, name: o.name };
  }
  /** Odtwarzany film jest zablokowany: bez ramki, przesuwania i menu, działają tylko jego przyciski. */
  playState(el, media, play) {
    // Przewijanie paskiem na chwilę wstrzymuje film; czekamy, aż przycisk myszy zostanie puszczony.
    if (media.paused && el.classList.contains('playing') && el.isConnected && el.matches(':active')) return void setTimeout(() => this.playState(el, media, play), 100);
    const on = !media.paused; if (on === el.classList.contains('playing')) return; el.classList.toggle('playing', on); play.replaceChildren(icon(on ? 'pause' : 'play', 30)); play.title = t(on ? 'pause' : 'play'); play.setAttribute('aria-label', play.title); if (on) this.select(null);
  }
  select(id) { if (this.sel === id) return; this.els.get(this.sel)?.el.classList.remove('picked'); this.sel = id; this.els.get(id)?.el.classList.add('picked'); }
  /** Po cofnięciu pokazuje, które obiekty się zmieniły. */
  glow(was) {
    let first = true; for (const o of this.list) { const p = was.find(x => x.id === o.id); if (p === o || p && JSON.stringify(p) === JSON.stringify(o)) continue; const el = this.els.get(o.id)?.el; if (!el) continue; flash(el); if (first) { first = false; el.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } }
  }
  /** Krawędzie sąsiednich obiektów (i strony), do których można dociągnąć. */
  lines(o, r) {
    const xs = [[0], [this.W]], ys = [[0]];
    for (const p of this.list) { if (p.id === o.id) continue; const q = this.geo(p), dx = Math.max(q.x - r.x - r.w, r.x - q.x - q.w), dy = Math.max(q.y - r.y - r.h, r.y - q.y - q.h); if (Math.max(dx, dy) > NEAR) continue; xs.push([q.x, q], [q.x + q.w, q]); ys.push([q.y, q], [q.y + q.h, q]); }
    return { xs, ys };
  }
  guides(l, r) {
    this.guide?.forEach(x => x.remove()); this.guide = []; if (!l) return;
    const line = (at, a, b, v) => this.guide.push(this.top.appendChild(h('i.ob-line', { style: v ? { left: at + 'px', top: a + 'px', height: b - a + 'px', width: '1px' } : { top: at + 'px', left: a + 'px', width: b - a + 'px', height: '1px' } })));
    const each = (lines, e, v) => { for (const at of e) { const q = lines.filter(z => z[1] && Math.abs(z[0] - at) < .6).map(z => z[1]); if (!q.length) continue; const k = v ? ['y', 'h'] : ['x', 'w'], all = [r, ...q]; line(at, Math.min(...all.map(z => z[k[0]])) - 6, Math.max(...all.map(z => z[k[0]] + z[k[1]])) + 6, v); } };
    each(l.xs, [r.x, r.x + r.w], true); each(l.ys, [r.y, r.y + r.h], false);
  }
  down(e, o, el) {
    if (e.button || !o || el.classList.contains('playing') || e.target.closest('.ob-play') || e.target.tagName === 'VIDEO') return;
    if (e.target.closest('button,audio')) return this.select(o.id);
    // Bez domyślnej reakcji przeglądarki: nic nie dostaje fokusu z przewijaniem i strona nie skacze.
    e.preventDefault(); this.select(o.id); el.focus({ preventScroll: true });
    const d = e.target.dataset?.d, g = this.geo(o), box = () => this.canvas.getBoundingClientRect(), c0 = box(), px = e.clientX - c0.left, py = e.clientY - c0.top, k = kindOf(o.name), mod = { shift: e.shiftKey, alt: e.altKey }, minW = k === 'image' || k === 'video' ? MIN : 210; let on = false, last = e, raf = 0; const lim = Math.max(this.W, g.x + g.w); this.hold = this.wide.hidden ? 0 : this.span(); // szerokość strony nie zmienia się w trakcie ruchu
    el.setPointerCapture(e.pointerId);
    const step = () => {
      raf = 0; const c = box(), dx = last.clientX - c.left - px, dy = last.clientY - c.top - py, W = lim; let { x, y, w, h: hh } = g;
      const near = (lines, at) => { let m = null; for (const a of at) for (const [q] of lines) { const v = q - a; if (Math.abs(v) <= SNAP && (m == null || Math.abs(v) < Math.abs(m))) m = v; } return m; };
      let mag = null;
      if (!d) {
        x += dx; y += dy;
        if (!mod.shift) { mag = this.lines(o, { x, y, w, h: hh }); x += near(mag.xs, [x, x + w]) ?? 0; y += near(mag.ys, [y, y + hh]) ?? 0; }
        x = Math.max(0, Math.min(W - w, x)); y = Math.max(0, y);
      } else {
        const L = d.includes('w'), R = d.includes('e'), T = d.includes('n'), B = d.includes('s'), X = L ? g.x + g.w : g.x, Y = T ? g.y + g.h : g.y, maxW = L ? X : W - X, maxH = T ? Y : Infinity;
        if (R) w += dx; if (L) w -= dx; if (B) hh += dy; if (T) hh -= dy;
        const place = () => { x = L ? X - w : X; y = T ? Y - hh : Y; };
        if (fixedH(k) || mod.alt) { // z Alt szerokość i wysokość zmieniają się osobno
          place(); if (!mod.shift) { mag = this.lines(o, { x, y, w, h: hh }); if (L || R) w += (near(mag.xs, [L ? x : x + w]) ?? 0) * (L ? -1 : 1); if (T || B) hh += (near(mag.ys, [T ? y : y + hh]) ?? 0) * (T ? -1 : 1); }
          w = Math.max(minW, Math.min(maxW, w)); hh = Math.max(MIN, Math.min(maxH, hh));
        } else {
          const hor = L || R, ver = T || B, lo = Math.min(1, Math.max(minW / g.w, MIN / g.h)), hi = Math.max(lo, Math.min(maxW / g.w, maxH / g.h)); let f = hor && ver ? Math.max(w / g.w, hh / g.h) : hor ? w / g.w : hh / g.h; const size = () => { w = g.w * f; hh = g.h * f; place(); };
          f = Math.max(lo, Math.min(hi, f)); size();
          if (!mod.shift) { mag = this.lines(o, { x, y, w, h: hh }); const a = hor ? near(mag.xs, [L ? x : x + w]) : null, b = ver ? near(mag.ys, [T ? y : y + hh]) : null, fa = a == null ? null : (w + (L ? -a : a)) / g.w, fb = b == null ? null : (hh + (T ? -b : b)) / g.h, q = fb == null || fa != null && Math.abs(a) <= Math.abs(b) ? fa : fb; if (q != null && q >= lo && q <= hi) { f = q; size(); } }
        }
        place();
      }
      const x2 = Math.round(x + w), y2 = Math.round(y + (fixedH(k) || hh)); x = Math.round(x); y = Math.round(y);
      this.live = { id: o.id, x, y, w: x2 - x, h: y2 - y }; this.render(); this.guides(mag, this.live);
      const s = this.scroller.getBoundingClientRect(), v = last.clientY < s.top + 36 ? last.clientY - s.top - 36 : last.clientY > s.bottom - 36 ? last.clientY - s.bottom + 36 : 0;
      const q = this.hold ? last.clientX < s.left + 36 ? last.clientX - s.left - 36 : last.clientX > s.right - 36 ? last.clientX - s.right + 36 : 0 : 0;
      if (q && on) { const was = this.scroller.scrollLeft; this.scroller.scrollLeft += Math.max(-24, Math.min(24, q / 2)); if (this.scroller.scrollLeft !== was) raf ||= requestAnimationFrame(step); }
      if (v) { this.scroller.scrollTop += Math.max(-24, Math.min(24, v / 2)); if (on) raf ||= requestAnimationFrame(step); }
    };
    // Shift i Alt działają od razu, także bez ruchu myszy; sam Alt nie może przy tym otworzyć menu okna.
    const key = m => { if (m.key !== 'Shift' && m.key !== 'Alt') return; if (m.key === 'Alt') m.preventDefault(); mod.shift = m.shiftKey; mod.alt = m.altKey; if (on) raf ||= requestAnimationFrame(step); }; addEventListener('keydown', key, true); addEventListener('keyup', key, true);
    const mv = m => { last = m; mod.shift = m.shiftKey; mod.alt = m.altKey; if (!on && Math.hypot(m.clientX - e.clientX, m.clientY - e.clientY) < 4) return; if (!on) { on = true; el.classList.add('drag'); } raf ||= requestAnimationFrame(step); };
    const up = ev => {
      el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); removeEventListener('keydown', key, true); removeEventListener('keyup', key, true); cancelAnimationFrame(raf); el.classList.remove('drag');
      if (on && ev.type === 'pointerup') { last = ev; step(); cancelAnimationFrame(raf); } this.guides(); const l = this.live; this.live = null; this.hold = 0;
      if (l && ev.type === 'pointerup') this.patch(l.id, { x: l.x, y: l.y, w: l.w, h: l.h }); else this.render();
    };
    el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  }
  keys(e, id) {
    const o = this.list.find(x => x.id === id), g = o && this.geo(o), n = e.shiftKey ? 20 : 2, c = e.ctrlKey && !e.altKey, k = e.key.toLowerCase(); if (!o || e.target.closest('button,audio,video') || this.els.get(id).el.classList.contains('playing')) return;
    const mv = { ArrowLeft: [-n, 0], ArrowRight: [n, 0], ArrowUp: [0, -n], ArrowDown: [0, n] }[e.key];
    if (mv) this.patch(id, { x: Math.max(0, Math.min(Math.max(this.W - g.w, g.x), g.x + mv[0])), y: Math.max(0, g.y + mv[1]) });
    else if (e.key === 'Delete' || e.key === 'Backspace') this.remove(id); else if (e.key === 'Escape') { this.select(null); this.ed.view.dom.focus({ preventScroll: true }); }
    else if (e.key === 'Enter') this.act.open(o); else if (c && k === 'c') this.copy(o); else if (c && k === 'x') this.copy(o).then(() => this.remove(id));
    else if (c && (k === 'y' || k === 'z' && e.shiftKey)) redoNoScroll(this.ed.state, this.ed.view.dispatch); else if (c && k === 'z') undoNoScroll(this.ed.state, this.ed.view.dispatch); else return;
    e.preventDefault(); e.stopPropagation();
  }
  copy(o) { return call('att.copy', o.src, kindOf(o.name) === 'image').then(() => toast(t('copied')), fail); }
  menu(o, at) {
    if (!o) return; const k = kindOf(o.name), vis = k === 'image' || k === 'video', order = f => { const l = this.list.filter(x => x.id !== o.id); f ? l.push(o) : l.unshift(o); this.commit(l); };
    const size = async full => { const n = await natural(o); if (!n) return; const w = full ? this.W : Math.min(n[0], this.W); this.patch(o.id, { w, h: Math.round(n[1] * w / n[0]), ...(full ? { x: 0 } : {}) }); };
    menu(at, [
      { icon: k === 'file' && TEXT.test(ext(o.name)) ? 'code' : 'eye', label: k === 'file' && TEXT.test(ext(o.name)) ? t('openTab') : t('preview'), disabled: k === 'audio' || k === 'file' && !TEXT.test(ext(o.name)) && ext(o.name) !== 'pdf', action: () => this.act.open(o) },
      '-', { head: t('wrapHead') }, ...WRAPS.map(w => ({ icon: { auto: 'wrap', left: 'left', right: 'right', tb: 'rows', front: 'layers', behind: 'type' }[w], label: t('wr_' + w), checked: (o.wrap || 'auto') === w, action: () => this.patch(o.id, { wrap: w }) })), '-',
      vis && { icon: 'max', label: t('imgOrig'), action: () => size(false) }, vis && { icon: 'cols', label: t('fitWidth'), action: () => size(true) }, this.list.length > 1 && { icon: 'up', label: t('toFront'), action: () => order(true) }, this.list.length > 1 && { icon: 'down', label: t('toBack'), action: () => order(false) }, '-',
      { icon: 'ext', label: t('openExt'), action: () => this.act.external(o.src, o.name) }, { icon: 'folder', label: t('reveal'), action: () => call('att.reveal', o.src).catch(fail) }, { icon: 'copy', label: t('copy'), key: 'Ctrl+C', action: () => this.copy(o) }, { icon: 'export', label: t('saveAs'), action: () => this.act.save(o.src, o.name) }, '-',
      { icon: 'trash', label: t('delete'), key: 'Del', danger: true, action: () => this.remove(o.id) }], { keepFocus: false });
  }
  /** Nowe pliki: przy kursorze albo w miejscu upuszczenia; tekst zostaje nietknięty. */
  async add(atts, pt) {
    if (!atts.length) return; this.measure(); const W = this.W || 800, dims = await Promise.all(atts.map(a => kindOf(a.name) === 'video' ? thumb(a.src).then(r => r?.url ? [r.w, r.h] : null) : natural(a))); if (this.ed.isDestroyed) return;
    const c = this.canvas.getBoundingClientRect(), s = this.scroller.getBoundingClientRect(); let y, cx = null;
    if (pt) { cx = pt.x - c.left; y = pt.y - c.top - 20; } else { let top = s.top + 20; try { const p = this.ed.view.coordsAtPos(this.ed.state.selection.from); if (p.top > s.top && p.bottom < s.bottom) top = p.top; } catch { } y = top - c.top; }
    y = Math.max(0, y); const out = [], busy = () => [...this.list, ...out].map(o => this.geo(o));
    atts.forEach((a, i) => {
      const k = kindOf(a.name), n = dims[i] || (k === 'video' ? [480, 270] : [300, 200]); let w = k === 'file' || k === 'audio' ? Math.min(400, W) : Math.min(n[0], Math.round(W * .45)); const hh = fixedH(k) || Math.max(MIN, Math.round(n[1] * w / n[0]));
      const x = Math.round(Math.max(0, Math.min(W - w, cx == null ? W - w : cx - w / 2)));
      if (!pt || i) for (let again = true, lim = 0; again && lim++ < 500;) { again = false; for (const b of busy()) if (x < b.x + b.w && x + w > b.x && y < b.y + b.h && y + hh > b.y) { y = b.y + b.h + GAP; again = true; } }
      out.push({ id: uid(), src: a.src, name: a.name, size: a.size || 0, x, y: Math.round(y), w, h: hh, wrap: 'auto' });
    });
    this.commit([...this.list, ...out]); const o = out.at(-1), e = this.els.get(o.id); this.select(o.id); e?.el.focus({ preventScroll: true });
    const g = this.geo(out[0]), r = this.canvas.getBoundingClientRect().top + g.y; if (r > s.bottom - 40) this.scroller.scrollTop += r - s.bottom + Math.min(g.h, s.height * .6);
  }
  /** Obrazki wpisane w tekst (starsze notatki, import, wklejone strony) zamienia na swobodne, w tym samym miejscu. */
  async adopt(silent) {
    const ed = this.ed, dom = ed.view.dom; this.measure(); await Promise.all([...dom.querySelectorAll('img[data-in]')].map(i => i.complete || i.decode().catch(() => {}))); if (ed.isDestroyed || !this.W) return;
    const c = this.canvas.getBoundingClientRect(), found = []; ed.state.doc.descendants((n, p) => { if ((n.type.name === 'image' || n.type.name === 'file') && n.attrs.src?.startsWith('https://files.')) found.push([n, p]); return !n.isTextblock; }); if (!found.length) return;
    const add = found.map(([n, p]) => {
      const a = n.attrs, name = a.name || a.alt || 'obraz.png', k = n.type.name === 'image' ? 'image' : kindOf(name), r = ed.view.nodeDOM(p).getBoundingClientRect(), al = a.align;
      const w = Math.max(MIN, Math.min(this.W, Math.round(k === 'image' ? r.width || 300 : k === 'video' ? Math.min(this.W, 640) : 420))), hh = fixedH(k) || Math.max(MIN, Math.round(k === 'video' ? w * 9 / 16 : r.height || 200));
      return a.src && { id: uid(), src: a.src, name: IMG.test(ext(name)) || k !== 'image' ? name : name + '.png', size: a.size || 0, x: Math.max(0, Math.round(k === 'image' ? r.left - c.left : 0)), y: Math.max(0, Math.round(r.top - c.top)), w, h: hh, wrap: al === 'tb' || !silent && !/^f/.test(al || '') ? 'tb' : 'auto', k };
    }).filter(Boolean);
    // Film był wyświetlany pod kartą, więc nowe obiekty rozsuwamy, żeby się nie zakrywały.
    add.forEach((o, i) => { for (const b of add.slice(0, i)) if (o.x < b.x + b.w && o.x + o.w > b.x && o.y < b.y + b.h + 4) o.y = b.y + b.h + GAP; }); add.forEach(o => { delete o.k; });
    const tr = ed.state.tr; for (const [n, p] of found.reverse()) tr.delete(p, p + n.nodeSize); tr.setDocAttribute('objects', [...this.list, ...add]); if (silent) tr.setMeta('addToHistory', false).setMeta('quiet', true); else tr.setMeta('appendedTransaction', tr); ed.view.dispatch(tr); // wklejenie i odczepienie obrazka cofa się razem
  }
  /** Do eksportu: przed którym blokiem tekstu leży każdy obiekt. */
  anchors() {
    const c = this.canvas.getBoundingClientRect().top, ends = []; this.ed.state.doc.forEach((n, p) => { const d = this.ed.view.nodeDOM(p); ends.push(d?.getBoundingClientRect ? d.getBoundingClientRect().bottom - c : 0); });
    const P = Math.max(this.W, this.span()); return this.list.map(o => { const g = this.geo(o); let i = ends.findIndex(b => b > g.y + 4); if (i < 0) i = ends.length; const l = g.x, r = P - g.x - g.w, wr = o.wrap || 'auto', side = wr === 'left' ? 'fr' : wr === 'right' ? 'fl' : wr === 'auto' ? Math.max(l, r) < 90 ? null : l > r ? 'fr' : 'fl' : null; return { i, o, y: g.y, side, left: Math.floor(g.x / P * 100), pct: Math.max(5, Math.floor(g.w / P * 100)) }; }).sort((a, b) => a.i - b.i || a.y - b.y);
  }
  destroy() { for (const e of this.els.values()) e.stop(); this.ro.disconnect(); this.relist.cancel(); document.removeEventListener('pointerdown', this.out, true); this.back.remove(); this.shim.remove(); this.top.remove(); this.wide.remove(); }
}
