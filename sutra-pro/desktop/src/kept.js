'use strict';
/* What the pages keep in the browser's own store: light or dark, the size of the text, how much moves, drafts, what was read (D896). That store belongs to
   one address, and the port of the server changes when another app has the usual one. So a copy of it lies in the app's own folder; src/preload.js brings it to
   an address that has not seen it, before the page draws anything, and hands it back when the page is left. */
const fs = require('node:fs');
const path = require('node:path');
const { isInternal } = require('./urls');

const NAME = 'kept.json';
const READ = 'sutra:kept-read';
const WRITE = 'sutra:kept-write';

/* { from: the address that wrote it, keys: { name: text } }; null when there is none, or it cannot be read. */
function readKept(dir) {
  try {
    const { from, keys } = JSON.parse(fs.readFileSync(path.join(dir, NAME), 'utf8'));
    return typeof from === 'string' && keys !== null && typeof keys === 'object' && Object.values(keys).every((text) => typeof text === 'string') ? { from, keys } : null;
  } catch {
    return null;
  }
}

function writeKept(dir, from, keys) {
  try {
    fs.writeFileSync(path.join(dir, NAME), JSON.stringify({ from, keys }), { mode: 0o600 });
  } catch { /* the address keeps its own store, so nothing is lost while the port stays */ }
}

/* Only the server's own page is answered, as for the folder dialog (src/folder.js). The last server counts too: a page is left after its server has ended. */
function registerKept({ ipcMain, getDir, getOrigin }) {
  let last = null;
  const own = (event) => {
    last = getOrigin() || last;
    const url = event && event.senderFrame && event.senderFrame.url;
    return isInternal(url, last) ? last : null;
  };
  ipcMain.on(READ, (event) => {
    event.returnValue = own(event) ? readKept(getDir()) : null;
  });
  ipcMain.on(WRITE, (event, keys) => {
    const from = own(event);
    if (from && keys !== null && typeof keys === 'object') writeKept(getDir(), from, keys);
    event.returnValue = null;                           // the page waits for this, so a window that closes has written before it is gone
  });
}

module.exports = { NAME, READ, WRITE, readKept, writeKept, registerKept };
