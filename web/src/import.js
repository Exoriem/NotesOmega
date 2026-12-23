import { marked } from 'marked';
import { DOMParser as PMParser } from '@tiptap/pm/model';
import { call } from './host.js';
import { noteSchema, cleanHTML } from './rich.js';
export async function importDoc(text, e, dir) {
  if (e === 'txt') return { type: 'doc', content: text.split('\n').map(l => ({ type: 'paragraph', ...(l ? { content: [{ type: 'text', text: l }] } : {}) })) };
  const d = new DOMParser().parseFromString(cleanHTML(/^html?$/.test(e) ? text : marked.parse(text, { gfm: true, async: false })), 'text/html');
  d.querySelectorAll('li').forEach(li => { const c = li.querySelector(':scope > input[type=checkbox], :scope > p > input[type=checkbox]'); if (!c) return; li.setAttribute('data-type', 'taskItem'); li.setAttribute('data-checked', String(c.hasAttribute('checked'))); li.parentElement.setAttribute('data-type', 'taskList'); c.remove(); });
  d.querySelectorAll('pre > code').forEach(c => { c.textContent = c.textContent.replace(/\n$/, ''); });
  for (const i of d.querySelectorAll('img[src]')) { const s = i.getAttribute('src'); if (/^(https?|data):/i.test(s)) continue; try { const [a] = await call('att.paths', [dir + decodeURIComponent(s).replace(/^file:\/+/, '').replace(/\//g, '\\')]); i.src = a.src; i.dataset.name = a.name; i.dataset.align = 'tb'; } catch { i.remove(); } }
  return PMParser.fromSchema(noteSchema()).parse(d.body).toJSON();
}
