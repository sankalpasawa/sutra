'use strict';
/* What the pages keep in the browser's own store: light or dark, the size of the text, how much moves, drafts, what was read (D896). That store belongs to
   one address, and the port of the server changes when another app has the usual one. So a copy of it lies in the app's own folder; src/preload.js takes from
   it, before the page draws anything, what is newer than what the address has, and hands back what changed. Each name has the time of its last change, and
   the newer one stays; a name that was taken away stays in the copy as null, so that what is only missing is never deleted anywhere. */
const fs = require('node:fs');
const path = require('node:path');
const { isInternal } = require('./urls');

const NAME = 'kept.json';
const READ = 'sutra:kept-read';
const WRITE = 'sutra:kept-write';

const isEntry = (e) => e !== null && typeof e === 'object' && (e.text === null || typeof e.text === 'string') && Number.isFinite(e.at);
const isNames = (names) => names !== null && typeof names === 'object' && !Array.isArray(names) && Object.values(names).every(isEntry);

/* { name: { text, at } }: empty when there is none or it is broken; null when it cannot be read now (another program holds it), which says nothing about it. */
function readKept(dir) {
  let text;
  try {
    text = fs.readFileSync(path.join(dir, NAME), 'utf8');
  } catch (err) {
    return err.code === 'ENOENT' ? {} : null;
  }
  try {
    const { names } = JSON.parse(text);
    return isNames(names) ? names : {};
  } catch {
    return {};
  }
}

/* Puts the newer ones into the copy, which is whole at every moment: a second file takes its place. False when that was not possible: the page then tries
   again, and its address still has everything. */
function writeKept(dir, changes) {
  const names = readKept(dir);
  if (names === null) return false;
  for (const [name, entry] of Object.entries(changes)) if (!Object.hasOwn(names, name) || entry.at > names[name].at) names[name] = { text: entry.text, at: entry.at };
  const file = path.join(dir, NAME);
  try {
    fs.writeFileSync(`${file}.new`, JSON.stringify({ names }), { mode: 0o600 });
    fs.renameSync(`${file}.new`, file);
    return true;
  } catch {
    return false;
  }
}

/* Only the server's own page is answered, as for the folder dialog (src/folder.js). The last server counts too: a page is left after its server has ended. */
function registerKept({ ipcMain, getDir, getOrigin }) {
  let last = null;
  const own = (event) => {
    last = getOrigin() || last;
    const url = event && event.senderFrame && event.senderFrame.url;
    return isInternal(url, last);
  };
  ipcMain.on(READ, (event) => {
    event.returnValue = own(event) ? readKept(getDir()) : null;
  });
  ipcMain.on(WRITE, (event, changes) => {               // the page waits for the answer, so a window that closes has written before it is gone
    event.returnValue = own(event) && isNames(changes) ? writeKept(getDir(), changes) : false;
  });
}

module.exports = { NAME, READ, WRITE, readKept, writeKept, registerKept };
