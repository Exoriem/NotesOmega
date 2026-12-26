// [tło strony, tło okna, tło paneli, wypukłe, linia, tekst, tekst 2, tekst 3, akcent] + kolory kodu
const T = {
  ciemny:   { dark: 1, ui: ['#232323', '#161616', '#1c1c1c', '#2e2e2e', '#3a3a3a', '#e2e2e2', '#b0b0b0', '#8c8c8c', '#e5484d'], code: ['#ff8f87', '#a5d6a0', '#f2b56b', '#868686', '#8cc8ff', '#e3c07a', '#dcdcdc', '#ff9d8a', '#c9a6ff'] },
  czarny:   { dark: 1, ui: ['#0f0f0f', '#000000', '#060606', '#1b1b1b', '#292929', '#e6e6e6', '#a8a8a8', '#7f7f7f', '#e5484d'], code: ['#ff8f87', '#a5d6a0', '#f2b56b', '#7f7f7f', '#8cc8ff', '#e3c07a', '#dcdcdc', '#ff9d8a', '#c9a6ff'] },
  jasny:    { dark: 0, ui: ['#ffffff', '#dedede', '#f0f0f0', '#ffffff', '#d5d5d5', '#1e1e1e', '#4c4c4c', '#666666', '#e5484d'], code: ['#b3261e', '#1f7a3a', '#a04b00', '#737373', '#1257b8', '#8a5a00', '#262626', '#b3261e', '#6b35b8'] },
  grafit:   { dark: 1, ui: ['#26272b', '#1c1d20', '#202124', '#34363b', '#393b41', '#e9eaec', '#b0b3ba', '#8b8f98', '#e5484d'], code: ['#ff8f87', '#a5d6a0', '#f2b56b', '#7f8591', '#8cc8ff', '#e3c07a', '#d9dce3', '#ff9d8a', '#c9a6ff'] },
  noc:      { dark: 1, ui: ['#0f1420', '#090d16', '#0c111b', '#1b2333', '#222c3f', '#e0e6f2', '#9eabc4', '#7483a0', '#5b8cff'], code: ['#c792ea', '#a8d982', '#f7a072', '#65769a', '#82aaff', '#ffcb6b', '#d3dcf0', '#f07885', '#7fdbca'] },
  fiord:    { dark: 1, ui: ['#2e3440', '#242933', '#292e39', '#3e4657', '#434c5e', '#eceff4', '#c0c8d6', '#939eb3', '#88c0d0'], code: ['#90b5dd', '#a9c795', '#c9a1c1', '#8390a8', '#88c0d0', '#8fc7c4', '#dfe4ee', '#8fb4dc', '#ebcb8b'] },
  las:      { dark: 1, ui: ['#1d2721', '#141b17', '#18211c', '#2a3830', '#30413a', '#e4ece4', '#abbcae', '#81957f', '#7cc56b'], code: ['#f0a37c', '#b3d479', '#e6c06a', '#7a8f7d', '#7fd1b9', '#e2c98a', '#d7e3d7', '#f09a83', '#a9c8f0'] },
  sliwka:   { dark: 1, ui: ['#2a2133', '#1d1724', '#231b2b', '#3b2f48', '#443653', '#f0e8f5', '#c2b2cd', '#9a87a8', '#e879c7'], code: ['#ff86c8', '#b5dd8c', '#ffb074', '#937fa4', '#9cc4ff', '#f5cf80', '#e8dff0', '#ff8fa3', '#c4a2ff'] },
  papier:   { dark: 0, ui: ['#fbf3e1', '#e8dcc0', '#f3e8cf', '#fffaf0', '#dccdab', '#3a2f1f', '#675740', '#816f54', '#a8481c'], code: ['#a3331c', '#5a6b10', '#9a4a00', '#8c7b60', '#1d5c80', '#85600a', '#3f3424', '#a3331c', '#7a3d85'] },
  kontrast: { dark: 1, ui: ['#000000', '#000000', '#000000', '#1c1c1c', '#7a7a7a', '#ffffff', '#e8e8e8', '#c4c4c4', '#ffd400'], code: ['#ff8fff', '#7dff7d', '#ffb84d', '#b5b5b5', '#6fe3ff', '#ffe66b', '#ffffff', '#ff9090', '#a9c1ff'] },
};
export const themeIds = Object.keys(T);
export const themes = T;
const UI = ['bg', 'win', 'side', 'up', 'line', 'fg', 'fg2', 'fg3'], CODE = ['kw', 'str', 'num', 'com', 'fn', 'type', 'var', 'tag', 'attr'];
const lum = hex => { const c = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); return .2126 * c[0] + .7152 * c[1] + .0722 * c[2]; };
const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
const mix = (a, b, k) => '#' + [1, 3, 5].map(i => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - k) + parseInt(b.slice(i, i + 2), 16) * k).toString(16).padStart(2, '0')).join('');
const media = matchMedia('(prefers-color-scheme: dark)');
export const resolveTheme = id => id === 'system' ? (media.matches ? 'ciemny' : 'jasny') : T[id] ? id : 'ciemny';
export const onSystemTheme = fn => media.addEventListener('change', fn);
export function applyTheme(id, accent) {
  id = resolveTheme(id);
  const th = T[id], st = document.documentElement.style, ac = accent || th.ui[8];
  UI.forEach((k, i) => st.setProperty('--' + k, th.ui[i]));
  CODE.forEach((k, i) => st.setProperty('--c-' + k, th.code[i]));
  st.setProperty('--accent', ac);
  st.setProperty('--on-accent', contrast(ac, '#ffffff') >= 3.4 ? '#ffffff' : '#141414');
  // Akcent jako tekst: rozjaśniamy lub przyciemniamy, aż będzie czytelny na tle.
  let tx = ac; for (let k = .1; contrast(tx, th.ui[0]) < 4.6 && k <= 1; k += .1) tx = mix(ac, th.dark ? '#ffffff' : '#000000', k);
  st.setProperty('--accent-fg', tx);
  // te same kolory pod nazwami ze wspólnego brand.css
  const [bg, win, side, up, , fg, fg2, fg3] = th.ui, on = contrast(ac, '#ffffff') >= 3.4 ? '#fff' : '#141414';
  for (const [k, v] of Object.entries({ bg0: win, bg1: th.dark ? bg : side, bg2: th.dark ? up : mix(side, fg, .07), bg3: mix(th.dark ? up : side, fg, th.dark ? .07 : .13), bd: win, line: mix(bg, fg, th.dark ? .2 : .3), field: th.dark ? side : bg, tx: fg, tx2: fg2, tx3: fg3, ac, acl: tx, on })) st.setProperty('--b-' + k, v);
  document.documentElement.dataset.on = on === '#fff' ? 'light' : 'dark';
  document.documentElement.dataset.mode = th.dark ? 'dark' : 'light';
  document.documentElement.dataset.theme = id;
  return th.ui[1];
}
