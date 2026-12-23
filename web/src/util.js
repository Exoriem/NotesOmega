import { t, lang } from './i18n.js';
export function h(tag, props, ...kids) {
  const [name, ...cls] = tag.split('.');
  const el = document.createElement(name || 'div');
  if (cls.length) el.className = cls.join(' ');
  for (const k in props || {}) {
    const v = props[k];
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style' && typeof v === 'object') for (const s in v) s.startsWith('--') ? el.style.setProperty(s, v[s]) : (el.style[s] = v[s]);
    else if (k in el && k !== 'list' && typeof v !== 'string') el[k] = v;
    else if (k === 'value') el.value = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(9).filter(k => k != null && k !== false));
  return el;
}
export const uid = () => { const a = crypto.getRandomValues(new Uint8Array(9)); return Array.from(a, b => 'abcdefghijkmnpqrstuvwxyz23456789'[b & 31]).join(''); };
export function debounce(fn, ms) {
  let id; const d = (...a) => { clearTimeout(id); id = setTimeout(() => { id = 0; fn(...a); }, ms); };
  d.flush = () => { if (id) { clearTimeout(id); id = 0; return fn(); } };
  d.cancel = () => { clearTimeout(id); id = 0; };
  return d;
}
export const fold = s => s.toLowerCase().replace(/ł/g, 'l').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
export const basename = p => p.replace(/[\\/]+$/, '').split(/[\\/]/).pop();
export const ext = n => (/\.([^.\\/]+)$/.exec(n)?.[1] || '').toLowerCase();
export function bytes(n) {
  const u = ['B', 'KB', 'MB', 'GB']; let i = 0; while (n >= 1024 && i < 3) { n /= 1024; i++; }
  return n.toLocaleString(lang(), { maximumFractionDigits: i ? 1 : 0 }) + ' ' + u[i];
}
export function ago(ts) {
  const d = new Date(ts), now = new Date(), days = Math.round((new Date(now).setHours(0, 0, 0, 0) - new Date(ts).setHours(0, 0, 0, 0)) / 864e5);
  const hm = d.toLocaleTimeString(lang(), { hour: '2-digit', minute: '2-digit' });
  if (days === 0) return hm;
  if (days === 1) return t('yesterday');
  return d.toLocaleDateString(lang(), { day: 'numeric', month: 'short', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' });
}
export const fullDate = ts => new Date(ts).toLocaleString(lang(), { dateStyle: 'long', timeStyle: 'short' });
export const IMG = /^(png|jpe?g|gif|webp|bmp|svg|avif|ico|jfif)$/;
export const AUDIO = /^(mp3|wav|ogg|m4a|flac|aac|opus)$/;
export const VIDEO = /^(mp4|webm|mov|m4v|ogv)$/;
export const TEXT = /^(txt|md|markdown|log|csv|tsv|json|jsonc|json5|xml|ya?ml|toml|ini|cfg|conf|env|js|mjs|cjs|jsx|ts|tsx|html?|css|scss|sass|less|vue|svelte|py|pyw|rb|php|java|kt|kts|c|h|cpp|cc|hpp|cs|go|rs|swift|dart|lua|luau|r|pl|sh|bash|bat|cmd|ps1|psm1|sql|gradle|cmake|dockerfile|gitignore|tex|srt|vtt|reg|csproj|sln|diff|patch|groovy|scala|clj|hs|ml|fs|vb|asm|proto|graphql|lock|properties)$/;
export const RISKY = /^(exe|msi|bat|cmd|com|scr|ps1|psm1|vbs|vbe|js|jse|wsf|wsh|hta|reg|lnk|jar|cpl|msc|pif|appx|msix|url)$/;
