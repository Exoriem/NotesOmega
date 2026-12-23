// Edytor kodu - doczytywany dopiero przy pierwszym pliku lub notatce z kodem.
import { EditorState, Compartment, EditorSelection } from '@codemirror/state';
import { EditorView, keymap, lineNumbers, highlightActiveLineGutter, highlightSpecialChars, drawSelection, dropCursor, rectangularSelection, crosshairCursor, highlightActiveLine } from '@codemirror/view';
import { LanguageDescription, HighlightStyle, syntaxHighlighting, indentUnit, foldGutter, foldKeymap, indentOnInput, bracketMatching, ensureSyntaxTree, syntaxTree, IndentContext, getIndentation, indentString } from '@codemirror/language';
import { languages } from '@codemirror/language-data';
import { defaultKeymap, history, historyKeymap, indentWithTab, undo, redo, undoDepth, redoDepth, isolateHistory } from '@codemirror/commands';
import { search, searchKeymap, highlightSelectionMatches, openSearchPanel } from '@codemirror/search';
import { autocompletion, completionKeymap, closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete';
import { tags as T, tagHighlighter, highlightTree } from '@lezer/highlight';
import { t, lang as uiLang } from './i18n.js';
import { cmLangFor } from './lang.js';
import { S } from './store.js';

const SPEC = [
  { tag: [T.keyword, T.operatorKeyword, T.modifier, T.controlKeyword, T.definitionKeyword], color: 'var(--c-kw)' },
  { tag: [T.string, T.special(T.string), T.regexp, T.character], color: 'var(--c-str)' },
  { tag: [T.number, T.bool, T.null, T.atom, T.unit, T.color], color: 'var(--c-num)' },
  { tag: [T.comment, T.meta], color: 'var(--c-com)', fontStyle: 'italic' },
  { tag: [T.function(T.variableName), T.function(T.propertyName), T.function(T.definition(T.variableName)), T.macroName], color: 'var(--c-fn)' },
  { tag: [T.typeName, T.className, T.namespace, T.standard(T.name)], color: 'var(--c-type)' },
  { tag: [T.tagName, T.angleBracket], color: 'var(--c-tag)' },
  { tag: [T.attributeName, T.propertyName, T.labelName], color: 'var(--c-attr)' },
  { tag: T.heading, color: 'var(--c-fn)', fontWeight: '700' }, { tag: T.strong, fontWeight: '700' }, { tag: T.emphasis, fontStyle: 'italic' }, { tag: T.strikethrough, textDecoration: 'line-through' },
  { tag: [T.link, T.url], color: 'var(--c-fn)', textDecoration: 'underline' },
  { tag: T.inserted, color: 'var(--c-str)' }, { tag: T.deleted, color: 'var(--c-kw)' }, { tag: T.invalid, color: 'var(--c-kw)', textDecoration: 'underline wavy' },
];
const style = HighlightStyle.define(SPEC), mapStyle = tagHighlighter(SPEC.filter(s => s.color).map(s => ({ tag: s.tag, class: s.color.slice(4, -1) })));
const PL = { Find: 'Znajdź', Replace: 'Zamień', next: 'następne', previous: 'poprzednie', all: 'wszystkie', 'match case': 'wielkość liter', 'by word': 'całe słowa', regexp: 'wyrażenie regularne', replace: 'zamień', 'replace all': 'zamień wszystkie', close: 'zamknij', 'current match': 'bieżące trafienie', 'replaced $ matches': 'zamieniono: $', 'replaced match on line $': 'zamieniono w wierszu $', 'on line': 'w wierszu', 'Go to line': 'Idź do wiersza', go: 'idź', 'Folded lines': 'Zwinięte wiersze', 'Unfolded lines': 'Rozwinięte wiersze', to: 'do', 'folded code': 'zwinięty kod', unfold: 'rozwiń', 'Fold line': 'Zwiń', 'Unfold line': 'Rozwiń', 'Control character': 'Znak sterujący', Completions: 'Podpowiedzi' };

const matchFile = n => LanguageDescription.matchFilename(languages, n);
export const langNames = languages.map(l => l.name).sort((a, b) => a.localeCompare(b));
export const detectName = (file, text) => cmLangFor(file || '', text, matchFile);
export function langOpts(name) { return { ...S.set.langDef, wrap: S.set.wrap, ...(S.set.langs[name] || {}) }; }

/** Wcięcia użyte w pliku mają pierwszeństwo przed ustawieniami. */
function sniffIndent(text) {
  let tabs = 0, prev = 0; const d = {};
  for (const l of text.slice(0, 60000).split('\n').slice(0, 1500)) {
    if (!l.trim()) continue;
    if (l[0] === '\t') { tabs++; continue; }
    const n = /^ */.exec(l)[0].length, k = Math.abs(n - prev); prev = n;
    if (k === 2 || k === 4 || k === 8 || k === 3) d[k] = (d[k] || 0) + 1;
  }
  const best = Object.entries(d).sort((a, b) => b[1] - a[1])[0];
  if (tabs > (best?.[1] || 0) && tabs > 1) return { tabs: true };
  return best && best[1] > 1 ? { tabs: false, size: +best[0] } : {};
}

export function createCode(parent, { text, file, lang, onchange, onstate, onpaint }) {
  const cLang = new Compartment(), cWrap = new Compartment(), cInd = new Compartment(), cNum = new Compartment(), cSpell = new Compartment();
  const auto = lang == null || lang === 'auto';
  const o = { auto, lang: auto ? detectName(file, text) : lang === 'plain' ? null : lang, support: null };
  Object.assign(o, langOpts(o.lang), sniffIndent(text));
  const ind = () => [indentUnit.of(o.tabs ? '\t' : ' '.repeat(o.size)), EditorState.tabSize.of(o.size)];
  const nums = () => S.set.lineNumbers ? [lineNumbers(), highlightActiveLineGutter()] : [];
  const mk = text => EditorState.create({
    doc: text,
    extensions: [
      cNum.of(nums()), foldGutter({ openText: '⌄', closedText: '›' }), highlightSpecialChars(), history(), drawSelection(), dropCursor(), EditorState.allowMultipleSelections.of(true),
      indentOnInput(), syntaxHighlighting(style), bracketMatching(), closeBrackets(), autocompletion({ icons: false }), rectangularSelection(), crosshairCursor(), highlightActiveLine(), highlightSelectionMatches(),
      search({ top: true }), EditorState.phrases.of(uiLang() === 'pl' ? PL : {}),
      keymap.of([...closeBracketsKeymap, ...defaultKeymap, { key: 'Mod-h', run: openSearchPanel }, ...searchKeymap, ...historyKeymap, ...foldKeymap, ...completionKeymap, indentWithTab]),
      cLang.of([]), cWrap.of(o.wrap ? EditorView.lineWrapping : []), cInd.of(ind()),
      EditorView.updateListener.of(u => { if (u.docChanged) { onchange?.(); redetect(); } if (u.docChanged || u.selectionSet) onstate?.(); if (u.docChanged || u.geometryChanged || syntaxTree(u.startState) !== syntaxTree(u.state)) onpaint?.(); }),
    ],
  });
  const view = new EditorView({ parent, state: mk(text) });
  let token = 0;
  async function setLang(name) {
    o.lang = name || null; const my = ++token;
    const d = name && languages.find(l => l.name === name);
    const sup = d ? await d.load().catch(() => null) : null;
    if (my !== token) return;
    view.dispatch({ effects: cLang.reconfigure(sup || []) }); onstate?.();
  }
  let timer;
  // Bez rozszerzenia w nazwie język rozpoznajemy na bieżąco, w trakcie pisania.
  function redetect() {
    if (!o.auto || file && matchFile(file)) return;
    clearTimeout(timer); timer = setTimeout(() => { const n = detectName(file, api.text()); if (n !== o.lang && (n || !api.text().trim())) { const lo = langOpts(n), si = sniffIndent(api.text()); Object.assign(o, lo, si); apply(); setLang(n); } }, 500);
  }
  const apply = () => view.dispatch({ effects: [cWrap.reconfigure(o.wrap ? EditorView.lineWrapping : []), cInd.reconfigure(ind())] });
  setLang(o.lang);
  const api = {
    view, opts: o,
    text: () => view.state.doc.toString(),
    setText(s) { // tylko różnica, żeby kursor i cofanie zostały na miejscu
      const a = api.text(); if (a === s) return false;
      let i = 0; const m = Math.min(a.length, s.length); while (i < m && a[i] === s[i]) i++;
      let j = 0; while (j < m - i && a[a.length - 1 - j] === s[s.length - 1 - j]) j++;
      view.dispatch({ changes: { from: i, to: a.length - j, insert: s.slice(i, s.length - j) }, userEvent: 'input.format' }); return true;
    },
    chooseLang(n) { o.auto = n === 'auto'; const name = o.auto ? detectName(file, api.text()) : n === 'plain' ? null : n; Object.assign(o, langOpts(name), sniffIndent(api.text())); apply(); return setLang(name); },
    setFile(n) { file = n; if (o.auto) api.chooseLang('auto'); },
    set(p) { Object.assign(o, p); apply(); },
    refresh() { view.dispatch({ effects: cNum.reconfigure(nums()) }); view.requestMeasure(); },
    focus: () => view.focus(), undo: () => undo(view), redo: () => redo(view), depth: r => (r ? redoDepth : undoDepth)(view.state), seal: () => view.dispatch({ annotations: isolateHistory.of('full') }),
    find: () => openSearchPanel(view),
    insert: s => view.dispatch(view.state.replaceSelection(s), { scrollIntoView: true }),
    stats() { const s = view.state, m = s.selection.main, l = s.doc.lineAt(m.head); return { line: l.number, col: m.head - l.from + 1, sel: s.selection.ranges.reduce((a, r) => a + r.to - r.from, 0), lines: s.doc.lines, chars: s.doc.length }; },
    /** Wiersze w kolorach składni dla podglądu dokumentu. */
    drawMap(x, y0, y1, s, css) {
      const st = view.state, top = view.documentPadding.top, cw = view.defaultCharacterWidth, lh = view.defaultLineHeight, left = view.contentDOM.offsetLeft + 6, max = Math.min(400, 112 / (cw * s)), cols = o.wrap ? Math.max(10, Math.floor((view.contentDOM.clientWidth - 8) / cw)) : 1e9, col = {}, base = css.getPropertyValue('--c-var');
      const a = view.lineBlockAtHeight(Math.max(0, y0 - top)).from, b = view.lineBlockAtHeight(Math.max(0, y1 - top)).to; x.font = `${S.set.codeSize * s}px ${css.getPropertyValue('--code-font')}`;
      const marks = []; highlightTree(syntaxTree(st), mapStyle, (f, t, c) => marks.push([f, t, c]), a, b); let k = 0;
      for (let p = a; p <= b;) {
        const bl = view.lineBlockAt(p), l = st.doc.lineAt(bl.from); let c = 0, at = l.from; const end = Math.min(l.to, l.from + 2000);
        const put = (to, color) => { let run = '', c0 = c; x.fillStyle = color; const out = () => { if (run.trim()) { const q = c0 % cols; if (q < max) x.fillText(run.slice(0, max - q), (left + q * cw) * s, (top + bl.top + (Math.floor(c0 / cols) + .5) * lh) * s); } run = ''; c0 = c; }; for (const ch of st.sliceDoc(at, to)) { if (ch === '\t') { out(); c += o.size - c % o.size; c0 = c; } else { run += ch; c++; if (c % cols === 0) out(); } } out(); at = to; };
        while (k < marks.length && marks[k][1] <= l.from) k++;
        for (; k < marks.length && marks[k][0] < end; k++) { const [f, to, v] = marks[k]; if (f > at) put(f, base); put(Math.min(to, end), col[v] ||= css.getPropertyValue(v)); if (to > end) break; }
        if (at < end) put(end, base); p = bl.to + 1;
      }
    },
    async format() {
      const src = api.text(), out = await formatText(src, o, view.state);
      if (api.text() !== src) return { changed: false, how: 'stale' };
      return { changed: api.setText(out.text), how: out.how };
    },
    destroy() { clearTimeout(timer); token++; view.destroy(); },
  };
  return api;
}

const PRETTIER = { JavaScript: 'babel', JSX: 'babel', TypeScript: 'typescript', TSX: 'typescript', JSON: 'json', CSS: 'css', SCSS: 'scss', LESS: 'less', HTML: 'html', Vue: 'vue', Markdown: 'markdown', YAML: 'yaml' };
const REINDENT = new Set(['Java', 'C', 'C++', 'C#', 'PHP', 'Rust', 'Go', 'Kotlin', 'Scala', 'Dart', 'Objective-C', 'XML']);
async function formatText(text, o, state) {
  const parser = PRETTIER[o.lang];
  if (parser) {
    const [p, ...plugins] = await Promise.all([import('prettier/standalone'), ...(
      /babel|json/.test(parser) ? [import('prettier/plugins/babel'), import('prettier/plugins/estree')]
        : parser === 'typescript' ? [import('prettier/plugins/typescript'), import('prettier/plugins/estree')]
          : /css|less/.test(parser) ? [import('prettier/plugins/postcss')]
            : parser === 'yaml' ? [import('prettier/plugins/yaml')]
              : [import('prettier/plugins/html'), import('prettier/plugins/markdown'), import('prettier/plugins/babel'), import('prettier/plugins/estree'), import('prettier/plugins/postcss'), import('prettier/plugins/yaml')])]);
    const out = await p.format(text, { parser, plugins: plugins.map(m => m.default || m), tabWidth: o.size, useTabs: !!o.tabs, printWidth: o.width || 80, singleQuote: S.set.singleQuote, semi: S.set.semi });
    return { text: out, how: 'full' };
  }
  let how = 'trim', out = text;
  if (REINDENT.has(o.lang)) { const r = reindent(state); if (r != null) { out = r; how = 'full'; } }
  // W Pythonie, YAML itp. wcięcia mają znaczenie, więc ich nie ruszamy.
  if (o.lang !== 'Markdown' && o.lang !== 'diff') out = out.replace(/[ \t]+$/gm, '').replace(/\n*$/, '\n');
  return { text: out, how };
}
function reindent(state) {
  const tree = ensureSyntaxTree(state, state.doc.length, 4000); if (!tree) return null;
  const upd = Object.create(null), cx = new IndentContext(state, { overrideIndentation: p => upd[p] ?? -1 }), out = [];
  const lit = (p, side) => /string|comment|heredoc|template|charliteral/i.test(tree.resolveInner(p, side).name);
  for (let i = 1; i <= state.doc.lines; i++) {
    const l = state.doc.line(i), body = l.text.trimStart();
    // Wnętrze wielowierszowych napisów i komentarzy oraz dyrektywy zostają bez zmian.
    if (!body || body[0] === '#' || (l.from > 0 && lit(l.from, 1) && lit(l.from - 1, -1))) { out.push(body ? l.text : ''); continue; }
    const n = getIndentation(cx, l.from);
    if (n == null) { out.push(l.text); continue; }
    upd[l.from] = n; out.push(indentString(state, n) + body);
  }
  return out.join('\n');
}
