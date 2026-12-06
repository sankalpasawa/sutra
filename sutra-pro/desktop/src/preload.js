'use strict';
/* What the window's page may call (D125): `window.sutraDesktop.chooseFolder()`, which asks the main process for the system's folder dialog (src/folder.js) and
   resolves to the chosen path or null, and `window.sutraDesktop.pathForFile(file)`, which says where a file or folder the owner dropped on the page lives
   (Electron's webUtils.getPathForFile, answered in the renderer: it needs no main-process call) and gives '' for anything that is not a file on disk. The
   page stays without Node; the preload runs in the sandbox and has only these three modules. */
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
});
