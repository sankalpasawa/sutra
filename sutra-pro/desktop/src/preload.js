'use strict';
/* What the window's page may call (D125, D570): `window.sutraDesktop.chooseFolder()`, which asks the main process for the system's folder dialog (src/folder.js)
   and resolves to the chosen path or null; `window.sutraDesktop.pathForFile(file)`, which says where a file or folder the owner dropped on the page lives
   (Electron's webUtils.getPathForFile, answered in the renderer: it needs no main-process call) and gives '' for anything that is not a file on disk; and
   `window.sutraDesktop.openPath(path)`, which asks the main process to open a file the app serves in the owner's own program for its type (src/open.js: it
   checks the path itself, whatever the page says) and resolves to `{ ok, error }`. The page stays without Node; the preload runs in the sandbox and has only
   these three modules. It also keeps the browser's store of the pages (the end of this file). */
const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('sutraDesktop', {
  chooseFolder: () => ipcRenderer.invoke('sutra:choose-folder'),
  pathForFile: (file) => {
    try {
      const path = webUtils.getPathForFile(file);
      return typeof path === 'string' ? path : '';
    } catch (err) {
      return '';
    }
  },
  openPath: (path) => ipcRenderer.invoke('sutra:open-path', path),
});

/* What the pages keep in the browser's store goes along to another port (src/kept.js, D896). This runs before the page does, so it opens in its own look.
   Under MARK an address remembers, for each name, the time and a short sign of the text when it and the copy were last the same. So it knows what changed
   here since then, and what is newer in the copy. */
const MARK = 'sutra:kept';
const sign = (text) => {                                // tells two texts apart without keeping them a second time
  if (text === null) return '';
  let sum = 0;
  for (let i = 0; i < text.length; i += 1) sum = (Math.imul(sum, 31) + text.charCodeAt(i)) | 0;
  return `${text.length}:${sum}`;
};

function marks() {
  try {
    const known = JSON.parse(localStorage.getItem(MARK));
    return new Map(known !== null && typeof known === 'object' ? Object.entries(known) : []);
  } catch (err) {
    return new Map();
  }
}
const mark = (known) => localStorage.setItem(MARK, JSON.stringify(Object.fromEntries(known)));

/* Takes what is newer in the copy. A text that was written here and that the copy never had is not written over: it stays, and the copy keeps its own. */
function bring(copy) {
  const known = marks();
  try {
    for (const [name, { text, at }] of Object.entries(copy)) {
      const had = known.get(name), own = localStorage.getItem(name);
      if (had && at <= had.at) continue;
      if (own === null || (had && sign(own) === had.sign)) {
        if (text === null) localStorage.removeItem(name);
        else localStorage.setItem(name, text);
      }
      known.set(name, { at, sign: sign(localStorage.getItem(name)) });
    }
  } finally {                                           // a store that is full stops at a name: those before it are done
    mark(known);
  }
}

/* Hands over what changed here since the last time and, given the `copy`, what it has lost or has older, with the time that it had. */
function handOver(copy) {
  try {
    const known = marks(), changes = {};
    const names = new Set([...Object.keys(localStorage).filter((name) => /^sutra[:.]/.test(name) && name !== MARK), ...known.keys()]);
    for (const name of names) {
      const text = localStorage.getItem(name), had = known.get(name), now = sign(text);
      if (!had || had.sign !== now) changes[name] = { text, at: Math.max(Date.now(), had ? had.at + 1 : 0) };
      else if (copy && !(Object.hasOwn(copy, name) && copy[name].at >= had.at)) changes[name] = { text, at: had.at };
      else continue;
      known.set(name, { at: changes[name].at, sign: now });
    }
    if (Object.keys(changes).length > 0 && ipcRenderer.sendSync('sutra:kept-write', changes)) mark(known);
  } catch (err) { /* the store of this address still has it */ }
}

if (/^http:$/.test(location.protocol)) {                // the pages of the window itself (src/pages.js) have no store
  let copy = null;
  try {
    copy = ipcRenderer.sendSync('sutra:kept-read');
    if (copy) bring(copy);
  } catch (err) { /* a store that is blocked or full: the page opens without it */ }
  handOver(copy);
  for (const [target, name] of [[window, 'pagehide'], [window, 'blur'], [document, 'visibilitychange']]) target.addEventListener(name, () => handOver());
}
