// „Zapisz jako…” dla notatek i plików z dysku: podpowiada formaty, które pomieszczą jej zawartość, i ostrzega przy pozostałych.
import { call } from './host.js';
import { h, IMG, AUDIO, VIDEO } from './util.js';
import { icon, dialog, toast, confirmBox } from './ui.js';
import { t, plural } from './i18n.js';
import { S, saveSettings } from './store.js';
import { A } from './app.js';
import { detect } from './lang.js';
import { kindOf } from './objects.js';
import { toMarkdown, toPlain, toHTML, flowDoc, flowDom } from './export.js';

const LANG_EXT = { JavaScript: 'js', TypeScript: 'ts', Python: 'py', 'C#': 'cs', 'C++': 'cpp', C: 'c', Java: 'java', PHP: 'php', HTML: 'html', CSS: 'css', JSON: 'json', SQL: 'sql', Lua: 'lua', Shell: 'sh', PowerShell: 'ps1', Go: 'go', Rust: 'rs', YAML: 'yaml', XML: 'xml', Markdown: 'md', Kotlin: 'kt', Swift: 'swift', Ruby: 'rb', SCSS: 'scss' };
const GUESS = { javascript: 'js', typescript: 'ts', python: 'py', csharp: 'cs', cpp: 'cpp', c: 'c', java: 'java', php: 'php', html: 'html', xml: 'xml', css: 'css', scss: 'scss', json: 'json', sql: 'sql', lua: 'lua', bash: 'sh', shell: 'sh', powershell: 'ps1', go: 'go', rust: 'rs', yaml: 'yaml', ini: 'ini', kotlin: 'kt', swift: 'swift', ruby: 'rb' };
const CHIPS = ['txt', 'bat', 'cmd', 'ps1', 'ini', 'cfg', 'json', 'xml', 'csv', 'log', 'py', 'js', 'html', 'css'];
/** Formaty z własną budową: zwykły tekst z taką końcówką się w nich nie otworzy. */
const BIN = /^(docx?|docm|dotx?|odt|rtf|xlsx?|xlsm|ods|pptx?|odp|epub|mobi|psd|ai|7z|rar|gz|tar|cab|iso|exe|dll|msi|com|scr|lnk|jar|apk|db|sqlite|ttf|otf|woff2?|heic|tiff?)$/;
const isBin = e => BIN.test(e) || e !== 'svg' && (IMG.test(e) || AUDIO.test(e) || VIDEO.test(e));
/** Co poza tekstem mieści dany format. */
const FMT = {
  text: { icon: 'note', ext: 'txt', holds: [] }, md: { icon: 'type', ext: 'md', holds: ['image', 'video', 'audio', 'file'] }, html: { icon: 'inlineCode', ext: 'html', holds: ['image'] },
  pdf: { icon: 'export', ext: 'pdf', holds: ['image'] }, zip: { icon: 'zip', ext: 'zip', holds: ['image', 'video', 'audio', 'file'] },
};
const COUNT = { image: 'imagesN', video: 'videosN', audio: 'audiosN', file: 'filesN' };

function attached(v) {
  const n = {}; if (!v.ed) return n; const add = name => { const k = kindOf(name || ''); n[k] = (n[k] || 0) + 1; };
  for (const o of v.objs.list) add(o.name); v.ed.state.doc.descendants(x => { if (x.type.name === 'image') n.image = (n.image || 0) + 1; if (x.type.name === 'file') add(x.attrs.name); }); return n;
}
const missing = (has, k) => Object.keys(COUNT).filter(x => has[x] && !FMT[k].holds.includes(x)).map(x => plural(has[x], COUNT[x])).join(', ');
const cleanName = s => { s = s.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/[. ]+$/, '').trim(); return /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(s.split('.')[0]) ? '_' + s : s; };
/** Tekst notatki do pliku: bez tytułu, a listy z myślnikami i numerami. */
const plain = v => (v.ed ? toPlain(v.ed.getJSON()) : v.code.text()).replace(/\u00a0/g, ' ');

export async function writeAs(v, kind, path, ext) {
  const title = v.meta?.title || '';
  if (kind === 'pdf') return A.print(v, path);
  if (kind === 'html') { const { css } = await import('./exportcss.js'); return call('text.write', path, await toHTML(v.name, flowDom(v), css, !!title)); }
  if (kind === 'zip') { await A.flush(); return call('pack.write', [v.id], path, JSON.stringify({ v: 1, notebooks: S.notebooks.filter(b => b.id === v.meta.notebook), notes: [v.meta] })); }
  if (kind === 'md' && v.ed) {
    const doc = flowDoc(v), dir = path.split('\\').pop().replace(/\.[^.]+$/, '') + '-pliki', srcs = [], walk = n => { if ((n.type === 'image' || n.type === 'file') && n.attrs.src) srcs.push(n.attrs.src); n.content?.forEach(walk); }; walk(doc);
    const uniq = [...new Set(srcs)], names = uniq.length ? await call('att.copyTo', uniq, path.replace(/[^\\/]*$/, '') + dir) : [], map = new Map(uniq.map((s, i) => [s, dir + '/' + names[i]]));
    return call('text.write', path, (title ? `# ${title}\n\n` : '') + toMarkdown(doc, a => map.get(a.src) || a.src));
  }
  if (v.kind === 'file') return v.write(path); // karta przechodzi na nowy plik, kodowanie zostaje
  // PowerShell i Excel bez znacznika BOM psują polskie litery.
  const s = plain(v); return call('file.write', path, s, /^(ps1|psm1|csv|tsv)$/.test(ext) && /[^\x00-\x7f]/.test(s) ? 'utf-8-bom' : 'utf-8', /^(sh|bash)$/.test(ext) ? 'LF' : 'CRLF');
}

export function saveAsBox(v) {
  const has = attached(v), text = plain(v), source = /^\s*<(!doctype|!--|\?xml|[a-z][\w-]*[\s>/])/i.test(text), own = v.kind === 'file' ? /^(.+?)(?:\.([^.]+))?$/.exec(v.name) : null, ownExt = own && (own[2] || '').toLowerCase();
  const kinds = v.ed ? ['text', 'md', 'html', 'pdf', 'zip'] : own ? ['text', 'pdf'] : ['text', 'pdf', 'zip'];
  const guess = v.ed ? /^\s*@echo\s+off/i.test(text) ? 'bat' : GUESS[detect(text)] : own ? ownExt : LANG_EXT[v.code.opts.lang], chips = [...new Set([v.ed ? 'txt' : guess || 'txt', guess, ...CHIPS])].filter(Boolean).slice(0, 15);
  const auto = e => /^(md|markdown)$/.test(e) && v.ed ? 'md' : /^html?$/.test(e) && v.ed && !source ? 'html' : e === 'pdf' ? 'pdf' : e === 'zip' ? 'zip' : 'text';
  let kind = kinds.find(k => !missing(has, k)), ext = own ? ownExt : kind === 'text' ? chips[0] : FMT[kind].ext, busy = false;
  const trouble = (k = kind, e = ext) => k === 'text' && (isBin(e) || e === 'zip') && e !== ownExt ? t('svBin', { e }) : missing(has, k) ? t('svLost', { e: e ? '.' + e : t('svNoExt'), l: missing(has, k) }) : '';
  dialog('saveas', close => {
    const name = h('input.in', { type: 'text', value: own ? own[1] : cleanName((v.meta?.title || text.split('\n').map(s => s.trim()).find(Boolean) || '').slice(0, 60)) || t('svDefault'), spellcheck: false, 'aria-label': t('svName') }), ex = h('input.in.sv-ext', { type: 'text', spellcheck: false, maxlength: 20, 'aria-label': t('svExt'), title: t('svExt') });
    const list = h('div.sv-list', { role: 'radiogroup', 'aria-label': t('svFormat') }), warn = h('p.sv-warn', { role: 'status' }), dir = h('span.sv-dir'), ok = h('button.b.primary', { type: 'submit' }, icon('save', 15), t('save'));
    let folder = own ? v.path.replace(/[^\\/]*$/, '').replace(/([^:])[\\/]$/, '$1') : S.set.saveDir || S.env.docs;
    const use = (k, e) => { kind = k; ext = e; ex.value = e; draw(); };
    function draw() {
      const w = trouble(); warn.textContent = w; warn.hidden = !w; dir.textContent = folder; dir.title = folder;
      list.replaceChildren(...kinds.map(k => {
        const lost = missing(has, k), on = k === kind;
        const row = h('button.sv-r' + (on ? '.on' : ''), { type: 'button', role: 'radio', 'aria-checked': String(on), disabled: !!lost, onclick: () => { if (!on) use(k, k === 'text' ? chips[0] : FMT[k].ext); } }, icon(FMT[k].icon, 18), h('span', null, h('b', null, t('sv_' + k), k !== 'text' && h('em', null, '.' + FMT[k].ext)), h('small', null, lost ? t('svNo', { l: lost }) : t('svD_' + k))));
        return k === 'text' && on ? h('div.sv-g', null, row, h('div.sv-chips', null, chips.map(c => h('button.chip' + (ext === c ? '.on' : ''), { type: 'button', onclick: () => use('text', c) }, '.' + c)))) : row;
      }));
    }
    ex.oninput = () => { ext = ex.value.trim().replace(/^\.+/, '').toLowerCase(); kind = auto(ext); if (!kinds.includes(kind)) kind = 'text'; draw(); };
    /** Końcówkę wpisaną razem z nazwą („start.bat”) przenosi do pola formatu. */
    const split = () => { const m = /^(.+)\.([a-z][a-z0-9]{0,9})$/i.exec(name.value.trim()); if (!m) return; const e = m[2].toLowerCase(); if (e !== ext && !CHIPS.includes(e) && !isBin(e) && auto(e) === 'text' && !Object.values(LANG_EXT).includes(e)) return; name.value = m[1]; if (e !== ext) { ex.value = e; ex.oninput(); } };
    let typed = !!v.meta?.title; name.oninput = () => { typed = true; }; name.onchange = () => typed && split();
    async function save(path) {
      if (busy) return; const same = own && path.toLowerCase() === v.path.toLowerCase(); if (same) path = v.path; const file = path.split('\\').pop(), w = trouble();
      if (w && !await confirmBox(w + '\n\n' + t('svSure'), t('svAnyway'), true)) return;
      if (!same && (await call('file.stat', [path]))[0] && !await confirmBox(t('svExists', { n: file }), t('overwrite'), true)) return;
      busy = ok.disabled = true; const done = toast(t('working'), null, 0);
      try {
        if (await writeAs(v, kind, path, ext) === false) return; if (!own) { S.set.saveDir = folder; saveSettings(); } close();
        toast(t('svDone', { n: file }), !own && kind === 'text' && !isBin(ext) || kind === 'md' ? [t('open'), () => A.openFile(path)] : [t('reveal'), () => call('path.reveal', path)]); A.checkDisk();
      } catch (e) { toast(t('saveErr', { e: e.message }), null, 8000); } finally { done(); busy = ok.disabled = false; }
    }
    const fileName = () => { if (typed) split(); const n = cleanName(name.value) || t('svDefault'); return ext && !((typed || !own) && n.toLowerCase().endsWith('.' + ext)) ? n + '.' + cleanName(ext) : n; };
    async function browse() { const p = await call('folder.dialog', folder); if (p) { folder = p; draw(); } ok.focus(); }
    ex.value = ext; draw(); if (typed) split(); setTimeout(() => { name.focus(); name.select(); });
    return h('form', { onsubmit: e => { e.preventDefault(); save(folder.replace(/\\$/, '') + '\\' + fileName()); } }, h('header', null, h('h2', null, t('svTitle')), h('button.ib', { type: 'button', title: t('close'), 'aria-label': t('close'), onclick: () => close() }, icon('x'))),
      h('div.sv-body', null, h('div.sv-name', null, h('label', null, h('span', null, t('svName')), name), h('label', null, h('span', null, t('svExtL')), h('div.sv-dot', null, '.', ex))), list, warn,
        h('div.sv-where', null, icon('folder', 16), dir, h('button.b', { type: 'button', onclick: () => browse().catch(A.saveFailed) }, t('svBrowse')))),
      h('div.row-end', null, h('button.b', { type: 'button', onclick: () => close() }, t('cancel')), ok));
  });
}
