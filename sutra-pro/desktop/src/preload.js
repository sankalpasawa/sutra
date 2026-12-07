'use strict';
/* What the window's page may call (D125, D570): `window.sutraDesktop.chooseFolder()`, which asks the main process for the system's folder dialog (src/folder.js)
   and resolves to the chosen path or null; `window.sutraDesktop.pathForFile(file)`, which says where a file or folder the owner dropped on the page lives
   (Electron's webUtils.getPathForFile, answered in the renderer: it needs no main-process call) and gives '' for anything that is not a file on disk; and
   `window.sutraDesktop.openPath(path)`, which asks the main process to open a file the app serves in the owner's own program for its type (src/open.js: it
   checks the path itself, whatever the page says) and resolves to `{ ok, error }`. The page stays without Node; the preload runs in the sandbox and has only
   these three modules. */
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
