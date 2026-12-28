// Eksport: Markdown i samodzielny HTML z osadzonymi obrazkami.
import { call } from './host.js';
import { h, ext, bytes, IMG } from './util.js';
import { kindOf } from './objects.js';

const MIME = { jpg: 'jpeg', jfif: 'jpeg', svg: 'svg+xml', ico: 'x-icon' };
const esc = s => s.replace(/[\\`*_[\]<>]/g, '\\$&').replace(/^(\s*)([#>+-]|\d+\.)(\s)/, '$1\\$2$3');
function inline(nodes) {
  return (nodes || []).map(n => {
    if (n.type === 'hardBreak') return '  \n';
    if (n.type !== 'text') return '';
    const m = Object.fromEntries((n.marks || []).map(x => [x.type, x.attrs || {}]));
    if (m.code) return '`' + n.text + '`';
    const [, a, b, c] = /^(\s*)([\s\S]*?)(\s*)$/.exec(n.text); if (!b) return n.text;
    let s = m.link && b === m.link.href ? b : esc(b);
    if (m.bold) s = `**${s}**`; if (m.italic) s = `*${s}*`; if (m.strike) s = `~~${s}~~`; if (m.underline) s = `<u>${s}</u>`; if (m.highlight) s = `<mark>${s}</mark>`; if (m.superscript) s = `<sup>${s}</sup>`; if (m.subscript) s = `<sub>${s}</sub>`;
    if (m.link && b !== m.link.href) s = `[${s}](${m.link.href})`;
    return a + s + c;
  }).join('');
}
export function toMarkdown(doc, src = a => a.src) {
  const ind = (s, p) => s.split('\n').map((l, i) => i ? (l ? ' '.repeat(p) + l : l) : l).join('\n');
  const block = n => {
    const kids = (sep = '\n\n') => (n.content || []).map(block).join(sep);
    switch (n.type) {
      case 'paragraph': return inline(n.content);
      case 'heading': return '#'.repeat(n.attrs.level) + ' ' + inline(n.content);
      case 'blockquote': return kids().split('\n').map(l => '> ' + l).join('\n');
      case 'codeBlock': { const s = (n.content || []).map(c => c.text).join(''), f = '`'.repeat(Math.max(3, ...(s.match(/`+/g) || []).map(x => x.length + 1))); return f + (n.attrs.language || '') + '\n' + s + '\n' + f; }
      case 'bulletList': return (n.content || []).map(li => '- ' + ind(item(li), 2)).join('\n');
      case 'orderedList': return (n.content || []).map((li, i) => { const p = (n.attrs?.start || 1) + i + '. '; return p + ind(item(li), p.length); }).join('\n');
      case 'taskList': return (n.content || []).map(li => `- [${li.attrs?.checked ? 'x' : ' '}] ` + ind(item(li), 2)).join('\n');
      case 'horizontalRule': return '---';
      case 'image': return `![${n.attrs.alt || n.attrs.name || ''}](<${src(n.attrs)}>)`;
      case 'file': return `[${esc(n.attrs.name)}](<${src(n.attrs)}>)`;
      case 'table': { const rows = (n.content || []).map(r => (r.content || []).map(c => (c.content || []).map(block).join('<br>').replace(/\n/g, '<br>').replace(/\|/g, '\\|'))); const w = Math.max(...rows.map(r => r.length)), line = r => '| ' + Array.from({ length: w }, (_, i) => r[i] ?? '').join(' | ') + ' |'; return [line(rows[0]), '|' + ' --- |'.repeat(w), ...rows.slice(1).map(line)].join('\n'); }
      default: return n.content ? kids() : '';
    }
  };
  const item = li => (li.content || []).map((c, i) => (i && !/List$/.test(c.type) ? '\n' : '') + block(c)).join('\n');
  return (doc.content || []).map(block).join('\n\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

/** Zwykły tekst: wiersz po wierszu, listy z myślnikami i numerami, komórki tabeli rozdzielone tabulatorem. */
export function toPlain(doc) {
  const txt = n => (n.content || []).map(c => c.type === 'hardBreak' ? '\n' : c.text || '').join('').split('\n');
  const kids = n => (n.content || []).flatMap(lines), list = (n, mark) => (n.content || []).flatMap((li, i) => { const m = mark(li, i); return kids(li).map((l, k) => k ? (l ? ' '.repeat(m.length) + l : l) : m + l); });
  const lines = n => {
    switch (n.type) {
      case 'paragraph': case 'heading': case 'codeBlock': return txt(n);
      case 'bulletList': return list(n, () => '- '); case 'orderedList': return list(n, (_, i) => (n.attrs?.start || 1) + i + '. '); case 'taskList': return list(n, li => li.attrs?.checked ? '[x] ' : '[ ] ');
      case 'tableRow': return [(n.content || []).map(c => kids(c).join(' ')).join('\t')]; case 'horizontalRule': return ['---']; case 'image': case 'file': return [];
      default: return kids(n);
    }
  };
  const s = kids(doc).join('\n').replace(/\n+$/, ''); return s && s + '\n';
}

/** Swobodne obiekty wracają do tekstu przed blokiem, przy którym leżą. */
export function flowDoc(v) {
  const doc = v.ed.getJSON(), c = [...doc.content]; v.objs.anchors().forEach(({ i, o }, k) => c.splice(i + k, 0, { type: kindOf(o.name) === 'image' ? 'image' : 'file', attrs: { src: o.src, name: o.name } })); return { type: 'doc', content: c };
}
export function flowDom(v) {
  const dom = v.ed.view.dom, c = dom.cloneNode(true), all = [...dom.children], kids = [...c.children], ref = []; v.ed.state.doc.forEach((n, p) => ref.push(kids[all.indexOf(v.ed.view.nodeDOM(p))]));
  for (const { i, o, side, pct, left } of v.objs.anchors()) {
    const img = kindOf(o.name) === 'image', f = h('div.xob', { style: side ? { float: side === 'fl' ? 'left' : 'right', width: pct + '%', margin: side === 'fl' ? '.3em 1.2em .6em 0' : '.3em 0 .6em 1.2em' } : { clear: 'both', width: pct + '%', margin: `.8em 0 .8em ${left}%` } }, img ? h('img', { src: o.src, alt: o.name, style: { width: '100%', display: 'block' } }) : h('div.file-card', null, h('span.file-t', null, h('b', null, o.name), h('small', null, o.size ? bytes(o.size) : ''))));
    ref[i] ? ref[i].before(f) : c.append(f);
  }
  return c;
}

export async function toHTML(title, dom, css, head = true) {
  const c = dom.cloneNode(true);
  c.querySelectorAll('.cb-bar,button,.ProseMirror-trailingBreak').forEach(e => e.remove());
  c.querySelectorAll('[contenteditable]').forEach(e => e.removeAttribute('contenteditable'));
  c.removeAttribute('contenteditable');
  c.querySelectorAll('input[type=checkbox]').forEach(i => { i.setAttribute('disabled', ''); });
  for (const i of c.querySelectorAll('img[src],audio[src],video[src]')) {
    try { const s = i.getAttribute('src'), e = ext(decodeURIComponent(s)); i.removeAttribute('loading'); if (IMG.test(e)) i.src = `data:image/${MIME[e] || e};base64,` + await call('att.base64', s); else i.remove(); } catch { i.remove(); }
  }
  const x = h => h.replace(/[&<>"]/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[m]));
  return `<!DOCTYPE html>\n<html lang="${document.documentElement.lang}">\n<head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${x(title)}</title><style>${css}</style></head>\n<body><article class="page">${head ? `<h1 class="doc-title">${x(title)}</h1>` : ''}${c.outerHTML}</article></body>\n</html>\n`;
}
