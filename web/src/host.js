// Most do części natywnej (C#).
const wv = window.chrome.webview;
let seq = 0;
const pending = new Map(), handlers = {};
wv.addEventListener('message', ({ data: d }) => {
  if (d.ev) return handlers[d.ev]?.(d.data);
  const p = pending.get(d.id); if (!p) return;
  pending.delete(d.id);
  d.err == null ? p.res(d.r) : p.rej(new Error(d.err));
});
export const on = (ev, fn) => { handlers[ev] = fn; };
export const call = (m, ...a) => new Promise((res, rej) => { const id = ++seq; pending.set(id, { res, rej }); wv.postMessage({ id, m, a }); });
// Pliki upuszczone na okno: przekazujemy uchwyty, a C# kopiuje je prosto z dysku (nawet duże).
export const callFiles = (m, files) => new Promise((res, rej) => { const id = ++seq; pending.set(id, { res, rej }); wv.postMessageWithAdditionalObjects({ id, m, a: [] }, [...files]); });
