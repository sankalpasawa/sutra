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

/* What the pages keep in the browser's store goes along to another port (src/kept.js, D896). This runs before the page does, so it opens in its own look. */
const MARK = 'sutra:kept';                              // this address has had the copy: from then on the copy is the newer one
const ours = () => Object.keys(localStorage).filter((name) => /^sutra[:.]/.test(name) && name !== MARK);
let handed = '';

function handOver() {
  try {
    const keys = Object.fromEntries(ours().map((name) => [name, localStorage.getItem(name)]));
    const now = JSON.stringify(keys);
    if (now === handed) return;
    ipcRenderer.sendSync('sutra:kept-write', keys);
    handed = now;
  } catch (err) { /* the store of this address still has it */ }
}

function bring() {
  const kept = ipcRenderer.sendSync('sutra:kept-read');
  if (kept && kept.from !== location.origin) {
    const seen = localStorage.getItem(MARK) !== null;   // an address from before there was a copy keeps what it has, and gets only what it lacks
    if (seen) ours().filter((name) => !(name in kept.keys)).forEach((name) => localStorage.removeItem(name));
    for (const [name, text] of Object.entries(kept.keys)) if (seen || localStorage.getItem(name) === null) localStorage.setItem(name, text);
  }
  localStorage.setItem(MARK, '1');
}

if (/^http:$/.test(location.protocol)) {                // the pages of the window itself (src/pages.js) have no store
  try {
    bring();
  } catch (err) { /* a store that is blocked or full: the page opens without it */ }
  handOver();
  window.addEventListener('pagehide', handOver);
  window.addEventListener('blur', handOver);
  document.addEventListener('visibilitychange', handOver);
}
