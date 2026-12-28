// Okno wyboru własnego koloru: pole, pasek barw, HEX, RGB, pipeta oraz „OK” i „Anuluj”.
import { h } from './util.js';
import { icon, dialog } from './ui.js';
import { t } from './i18n.js';

const toHex = c => '#' + c.map(v => Math.round(v).toString(16).padStart(2, '0')).join('');
const parse = s => { let m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(s.trim())?.[1]; if (!m) return null; if (m.length === 3) m = [...m].map(c => c + c).join(''); return [0, 2, 4].map(i => parseInt(m.slice(i, i + 2), 16)); };
const toRgb = (H, s, v) => [5, 3, 1].map(n => { const k = (n + H / 60) % 6; return 255 * v * (1 - s * Math.max(0, Math.min(k, 4 - k, 1))); });
const toHsv = ([r, g, b]) => { const M = Math.max(r, g, b), d = M - Math.min(r, g, b); return [d ? ((M === r ? (g - b) / d + 6 : M === g ? (b - r) / d + 2 : (r - g) / d + 4) % 6) * 60 : null, M ? d / M : 0, M / 255]; };
const clamp = x => Math.max(0, Math.min(1, x));

/** Zwraca kolor „#rrggbb” albo null po anulowaniu. */
export const pickColor = cur => new Promise(res => dialog('colors', close => {
  const was = toHex(parse(cur || '') || [229, 72, 77]); let rgb = parse(was), [H, s, v] = toHsv(rgb); H ??= 0;
  const dot = h('i'), area = h('div.cl-area', { tabindex: 0, role: 'group', 'aria-label': t('colShade') }, dot), hue = h('input.cl-hue', { type: 'range', min: 0, max: 360, step: 1, 'aria-label': t('colHue') });
  const now = h('span.cl-now'), hex = h('input.in', { type: 'text', spellcheck: false, maxlength: 7 }), nums = ['R', 'G', 'B'].map(() => h('input.in', { type: 'number', min: 0, max: 255, step: 1 }));
  const paint = skip => {
    area.style.background = `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, hsl(${H} 100% 50%))`; dot.style.left = s * 100 + '%'; dot.style.top = (1 - v) * 100 + '%';
    const x = toHex(rgb); dot.style.background = now.style.background = x; hue.value = H; hex.classList.toggle('bad', skip === hex && !parse(hex.value));
    if (skip !== hex) hex.value = x.toUpperCase(); nums.forEach((n, i) => { if (skip !== n) n.value = Math.round(rgb[i]); });
  };
  const hsv = () => { rgb = toRgb(H, s, v); paint(); }, set = (c, skip) => { rgb = c; const q = toHsv(c); H = q[0] ?? H; s = q[1]; v = q[2]; paint(skip); };
  const move = e => { const r = area.getBoundingClientRect(); s = clamp((e.clientX - r.left) / r.width); v = 1 - clamp((e.clientY - r.top) / r.height); hsv(); };
  area.onpointerdown = e => { if (e.button) return; area.setPointerCapture(e.pointerId); move(e); }; area.onpointermove = e => { if (area.hasPointerCapture(e.pointerId)) move(e); };
  area.onkeydown = e => { const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key], k = e.shiftKey ? .1 : .01; if (e.key === 'Enter') { e.preventDefault(); form.requestSubmit(); } if (!d) return; e.preventDefault(); s = clamp(s + d[0] * k); v = clamp(v + d[1] * k); hsv(); };
  hue.oninput = () => { H = +hue.value % 360; hsv(); }; hex.oninput = () => { const c = parse(hex.value); c ? set(c, hex) : paint(hex); };
  nums.forEach((n, i) => { n.oninput = () => { const c = [...rgb]; c[i] = Math.max(0, Math.min(255, Math.round(+n.value) || 0)); set(c, n); }; });
  const drop = window.EyeDropper && h('button.ib', { type: 'button', title: t('colPick'), 'aria-label': t('colPick'), onclick: () => new EyeDropper().open().then(r => { const c = parse(r.sRGBHex); if (c) set(c); }).catch(() => {}) }, icon('pipette', 18));
  const old = h('button.cl-was', { type: 'button', title: t('colWas'), 'aria-label': t('colWas'), style: { background: was }, onclick: () => set(parse(was)) });
  const form = h('form', { onsubmit: e => { e.preventDefault(); close(toHex(rgb)); } }, h('h2', null, t('colTitle')), area, h('div.cl-row', null, drop, hue, h('div.cl-cmp', null, old, now)),
    h('div.cl-nums', null, [['HEX', hex], ['R', nums[0]], ['G', nums[1]], ['B', nums[2]]].map(([l, i]) => h('label', null, i, h('span', null, l)))),
    h('div.row-end', null, h('button.b', { type: 'button', onclick: () => close(null) }, t('cancel')), h('button.b.primary', { type: 'submit' }, t('ok'))));
  form.noValidate = true; paint(); setTimeout(() => area.focus({ preventScroll: true })); return form;
}, res));
