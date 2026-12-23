// Rozpoznawanie języka po nazwie pliku i po treści.
import { common, createLowlight } from 'lowlight';
import powershell from 'highlight.js/lib/languages/powershell';
import dockerfile from 'highlight.js/lib/languages/dockerfile';
import dart from 'highlight.js/lib/languages/dart';
import { ext } from './util.js';

const low = createLowlight({ ...common, powershell, dockerfile, dart });

// id highlight.js -> [nazwa w interfejsie, nazwa w CodeMirror]
export const LANGS = {
  bash: ['Bash', 'Shell'], c: ['C', 'C'], cpp: ['C++', 'C++'], csharp: ['C#', 'C#'], css: ['CSS', 'CSS'], dart: ['Dart', 'Dart'], diff: ['Diff', 'diff'], dockerfile: ['Dockerfile', 'Dockerfile'], go: ['Go', 'Go'], graphql: ['GraphQL', null], html: ['HTML', 'HTML'], ini: ['INI / TOML', 'Properties files'], java: ['Java', 'Java'], javascript: ['JavaScript', 'JavaScript'], json: ['JSON', 'JSON'], kotlin: ['Kotlin', 'Kotlin'], less: ['Less', 'LESS'], lua: ['Lua / Luau', 'Lua'], makefile: ['Makefile', null], markdown: ['Markdown', 'Markdown'], objectivec: ['Objective-C', 'Objective-C'], perl: ['Perl', 'Perl'], php: ['PHP', 'PHP'], powershell: ['PowerShell', 'PowerShell'], python: ['Python', 'Python'], r: ['R', 'R'], ruby: ['Ruby', 'Ruby'], rust: ['Rust', 'Rust'], scss: ['SCSS', 'SCSS'], sql: ['SQL', 'SQL'], swift: ['Swift', 'Swift'], typescript: ['TypeScript', 'TypeScript'], vbnet: ['VB.NET', 'VB.NET'], xml: ['XML', 'XML'], yaml: ['YAML', 'YAML'],
};
const ALIAS = { js: 'javascript', jsx: 'javascript', ts: 'typescript', tsx: 'typescript', py: 'python', rb: 'ruby', cs: 'csharp', 'c++': 'cpp', 'c#': 'csharp', sh: 'bash', shell: 'bash', zsh: 'bash', ps1: 'powershell', ps: 'powershell', yml: 'yaml', md: 'markdown', kt: 'kotlin', rs: 'rust', toml: 'ini', golang: 'go', luau: 'lua', docker: 'dockerfile', htm: 'html', text: 'plaintext', txt: 'plaintext', plain: 'plaintext' };
export const normLang = l => l ? ALIAS[l.toLowerCase()] || l.toLowerCase() : null;
export const langLabel = id => LANGS[id]?.[0] || id;
export const toCM = id => LANGS[id]?.[1] || null;

// Wzorce [waga, wyrażenie]; liczy się każde trafienie (maks. 4 na wzorzec).
const R = {
  python: [[3, /^\s*def \w+\(.*\).*:\s*$/gm], [3, /^\s*(from [\w.]+ import |import \w+(\.\w+)*( as \w+)?\s*$)/gm], [2, /^\s*(if|elif|for|while|with|try|except|else|class)\b.*:\s*$/gm], [2, /\bself\.\w+/g], [1, /\bprint\(/g], [2, /__\w+__/g]],
  javascript: [[2, /\b(const|let) \w+\s*=/g], [2, /=>\s*[{(\w]/g], [3, /\bconsole\.\w+\(/g], [2, /\bfunction\s*\w*\s*\(/g], [3, /\b(document|window|module\.exports|require)\b[.(]/g], [2, /===|!==/g], [2, /^\s*(import .* from ['"]|export (default|const|function))/gm]],
  typescript: [[4, /^\s*(export )?(interface|type) \w+(<.*>)?\s*[={]/gm], [3, /[\w)]\??:\s*(string|number|boolean|void|any|unknown|never)\b/g], [3, /\bas const\b|\bprivate readonly\b|\bPromise<\w+>/g]],
  java: [[4, /\bpublic static void main\b/g], [3, /\bSystem\.out\.print/g], [3, /^import java[x]?\./gm], [2, /\b(public|private|protected) (static |final )*(class|void|int|String|boolean)\b/g], [2, /@Override/g]],
  csharp: [[4, /^using System/gm], [4, /\bConsole\.(Write|Read)/g], [3, /^\s*namespace [\w.]+/gm], [3, /\{ get; (private |init; |set; )?/g], [2, /\b(public|private|internal|protected) (static |async |override |readonly |sealed )*(class|void|string|int|bool|Task|var)\b/g], [2, /\bvar \w+ = new\b|\bforeach \(/g]],
  cpp: [[4, /\bstd::\w+/g], [4, /^#include <(iostream|vector|string|map|memory|algorithm)>/gm], [3, /\bcout\s*<<|\bcin\s*>>/g], [3, /\btemplate\s*<|\busing namespace\b/g], [2, /\w+::\w+\(/g]],
  c: [[3, /^#include [<"][\w/]+\.h[>"]/gm], [3, /\bint main\s*\(/g], [2, /\b(printf|scanf|malloc|sizeof)\s*\(/g], [2, /\b(struct \w+ \{|typedef )/g], [1, /\bchar \*|\w+->\w+/g]],
  php: [[6, /<\?php/g], [2, /\$\w+\s*=\s*[^=]/g], [2, /\$this->|\becho\b/g]],
  go: [[4, /^package \w+\s*$/gm], [3, /\bfunc (\(\w+ \*?\w+\) )?\w+\(/g], [3, /\bfmt\.\w+/g], [2, /\w+ := /g]],
  rust: [[3, /\bfn \w+(<.*>)?\(.*\)/g], [3, /\blet mut \w+/g], [3, /\bprintln!\(|\bimpl(<.*>)? \w+/g], [2, /\buse (std|crate)::/g], [2, /&(mut|str|self)\b/g]],
  kotlin: [[3, /\bfun \w+\(.*\)/g], [2, /\bval \w+\s*(:|=)/g], [2, /\bprintln\(|\bdata class\b/g]],
  swift: [[3, /^import (UIKit|SwiftUI|Foundation)/gm], [3, /\bfunc \w+\(.*\)\s*(->|\{)/g], [2, /\bguard let\b|\bif let\b/g]],
  ruby: [[3, /^\s*def \w+[^:]*$/gm], [2, /^\s*end\s*$/gm], [2, /\bputs\b|\battr_accessor\b|\brequire '/g], [2, /\bdo \|\w+/g]],
  lua: [[3, /\blocal (function )?\w+/g], [2, /\bthen\s*$/gm], [2, /^\s*end\)?\s*$/gm], [3, /\bgame:GetService\(|\bInstance\.new\(|\bscript\.Parent\b/g], [2, /\bfunction [\w.:]+\(/g], [1, /~=|\.\.\s*["\w]/g]],
  sql: [[4, /\bselect\b[\s\S]{1,300}?\bfrom\b/gi], [4, /\b(insert into|create table|alter table|drop table|delete from)\b/gi], [4, /\bupdate \w+ set\b/gi], [1, /\b(where|inner join|left join|group by|order by)\b/gi]],
  bash: [[6, /^#!.*\b(ba|z)?sh\b/g], [2, /^\s*(sudo|apt|apt-get|cd|echo|export|chmod|mkdir|curl|git|npm|pip|docker) /gm], [2, /\bfi\b|\bdone\b|\besac\b/g], [2, /\$\{\w+\}|\$\(\w+/g], [2, /\bif \[\[? /g]],
  powershell: [[4, /\b(Get|Set|New|Remove|Write|Start|Stop|Import|Invoke|Add|Test)-[A-Z]\w+/g], [3, /\$(env:|PSScriptRoot|_\.)/g], [2, /\s-(eq|ne|like|match|and|or)\s/g], [2, /^\s*param\s*\(/gmi]],
  css: [[3, /^[ \t]*[.#]?[\w-]+([ ,>:.#\w-]*)\s*\{\s*$/gm], [3, /^\s*(color|background|margin|padding|display|font-size|width|height|border)\s*:\s*[^;{]+;/gm], [3, /@media\b/g]],
  scss: [[4, /@(mixin|include|extend)\b/g], [3, /^\s*\$[\w-]+\s*:/gm], [2, /&:\w+/g]],
  yaml: [[2, /^[\w-]+:\s*$/gm], [1, /^\s*[\w-]+: \S.*$/gm], [2, /^\s+- \w+/gm], [4, /^---\s*$/gm]],
  ini: [[3, /^\[[^\]\n]+\]\s*$/gm], [1, /^[\w.-]+\s*=\s*\S*/gm]],
  dockerfile: [[4, /^FROM [\w./:-]+/gm], [2, /^(RUN|CMD|COPY|WORKDIR|ENTRYPOINT|EXPOSE|ENV) /gm]],
  markdown: [[2, /^#{1,4} \S.*$/gm], [2, /\[[^\]\n]+\]\([^)\n]+\)/g], [2, /^```/gm], [1, /\*\*[^*\n]+\*\*/g]],
  diff: [[6, /^diff --git /gm], [4, /^@@ -\d+/gm]],
};
const cacheD = new Map();
/** Zwraca id języka albo null (zwykły tekst). */
export function detect(text) {
  const s = text.slice(0, 6000), hit = cacheD.get(s);
  if (hit !== undefined) return hit;
  const r = guess(s, text);
  if (cacheD.size > 200) cacheD.clear();
  cacheD.set(s, r);
  return r;
}
function guess(s, full) {
  const tr = s.trim();
  if (tr.length < 6) return null;
  const sb = /^#!.*?\b(python|node|deno|bash|zsh|sh|ruby|perl|php|lua|pwsh)/.exec(tr);
  if (sb) return { node: 'javascript', deno: 'typescript', zsh: 'bash', sh: 'bash', pwsh: 'powershell' }[sb[1]] || sb[1];
  if (/^<\?php/.test(tr)) return 'php';
  if (/^<!doctype html|^<html[\s>]/i.test(tr)) return 'html';
  if (/^<\?xml/.test(tr)) return 'xml';
  if (/^[[{]/.test(tr) && /[\]}]$/.test(full.trim())) { try { if (full.length < 3e6) { JSON.parse(full); return 'json'; } } catch {} if (/^\{\s*"[^"\n]+"\s*:/.test(tr)) return 'json'; }
  if (/^<([a-z][\w-]*)[\s>][\s\S]*<\/[\w-]+>\s*$/i.test(tr)) return /<(div|span|p|a|body|head|ul|table|section|button|img|script|h[1-6])\b/i.test(tr) ? 'html' : 'xml';
  let best = null, top = 0, second = 0;
  for (const l in R) {
    let sc = 0; for (const [w, rx] of R[l]) sc += w * Math.min(4, (s.match(rx) || []).length);
    if (sc > top) { second = top; top = sc; best = l; } else if (sc > second) second = sc;
  }
  // TypeScript to JavaScript z typami, C++ to C z dodatkami - remis rozstrzyga bogatszy.
  if (best === 'javascript' && /[\w)]\??:\s*(string|number|boolean|void|any)\b|^\s*(export )?interface \w+/m.test(s)) best = 'typescript';
  if (best === 'c' && /\bstd::|\bcout\b|\bclass \w+/.test(s)) best = 'cpp';
  if (best === 'css' && /^\s*\$[\w-]+\s*:|@(mixin|include)\b/m.test(s)) best = 'scss';
  return top >= 4 && top > second ? best : null;
}

// Kolorowanie bloków w notatkach, z pamięcią podręczną: bez zmian = bez liczenia.
const cacheH = new Map();
function hl(lang, text) {
  if (lang === 'html') lang = 'xml';
  const k = lang + '\0' + text; let r = cacheH.get(k);
  if (!r) { r = lang && text.length < 60000 && low.registered(lang) ? low.highlight(lang, text) : { type: 'root', children: [{ type: 'text', value: text }] }; if (cacheH.size > 120) cacheH.delete(cacheH.keys().next().value); cacheH.set(k, r); }
  return r;
}
export const lowlight = { ...low, registered: () => true, listLanguages: () => [], highlight: (l, s) => hl(normLang(l), s), highlightAuto: s => hl(detect(s) || '', s) };

/** Nazwa języka CodeMirror dla pliku: najpierw nazwa, potem treść. */
const FIX = { luau: 'Lua', txt: null, log: null, csv: null, tsv: null, srt: null, vtt: null, bat: null, cmd: null, csproj: 'XML', vbproj: 'XML', props: 'XML', targets: 'XML', xaml: 'XML', plist: 'XML', resx: 'XML', config: 'XML', env: 'Shell', conf: 'Properties files', cfg: 'Properties files', reg: 'Properties files', editorconfig: 'Properties files', jsonc: 'JSON', json5: 'JSON', webmanifest: 'JSON', mts: 'TypeScript', cts: 'TypeScript', psm1: 'PowerShell', psd1: 'PowerShell', gitignore: 'Properties files', lock: null };
export function cmLangFor(name, text, matchFilename) {
  const e = ext(name);
  if (e in FIX && FIX[e]) return FIX[e];
  if (!(e in FIX)) { const m = matchFilename(name); if (m) return m.name; }
  if (/^(csv|tsv|srt|vtt|bat|cmd|log)$/.test(e)) return null;
  const d = detect(text); // .txt, brak rozszerzenia albo nieznane
  if (e === 'txt' && (d === 'yaml' || d === 'ini' || d === 'markdown')) return null;
  return d ? toCM(d) : null;
}
