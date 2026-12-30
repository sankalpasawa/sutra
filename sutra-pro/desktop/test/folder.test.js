'use strict';
/* The folder chooser the page can ask for (src/folder.js; D125): the dialog's options, the answer for a chosen folder and a closed dialog, and that only the
   server's own page is answered. Electron is stood in for by a fake dialog and a fake ipcMain, like the other tests here. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { CHANNEL, TITLE, chooseFolder, folderHandler, registerFolderPicker } = require('../src/folder');
const { CHANNEL: OPEN_CHANNEL } = require('../src/open');

const ORIGIN = 'http://127.0.0.1:8781';
const fakeDialog = (answer) => {
  const calls = [];
  return { calls, showOpenDialog: async (...args) => { calls.push(args); return answer; } };
};
const fromPage = (url) => ({ senderFrame: { url } });

test('the dialog asks for a folder, may create one, and is titled in the owner\'s words', async () => {
  const dialog = fakeDialog({ canceled: false, filePaths: ['/Users/me/proj'] });
  assert.equal(await chooseFolder({ dialog, win: undefined }), '/Users/me/proj');
  assert.deepEqual(dialog.calls, [[{ title: 'Choose the folder your team works in', properties: ['openDirectory', 'createDirectory'] }]]);
  assert.equal(TITLE, 'Choose the folder your team works in');
});

test('with a window the dialog hangs on it', async () => {
  const dialog = fakeDialog({ canceled: false, filePaths: ['/a'] });
  const win = { isDestroyed: () => false };
  await folderHandler({ dialog, getWindow: () => win, getOrigin: () => ORIGIN })(fromPage(`${ORIGIN}/d/web/`));
  assert.equal(dialog.calls[0][0], win);
});

test('a closed dialog, an empty answer and an odd one are null', async () => {
  for (const answer of [{ canceled: true, filePaths: [] }, { canceled: true, filePaths: ['/x'] }, { canceled: false, filePaths: [] }, { canceled: false, filePaths: [''] },
    { canceled: false }, undefined, null]) {
    assert.equal(await chooseFolder({ dialog: fakeDialog(answer) }), null, JSON.stringify(answer));
  }
});

test('only the server\'s own page is answered: another origin, a look-alike, a data page and an unknown sender get null and no dialog', async () => {
  const dialog = fakeDialog({ canceled: false, filePaths: ['/a'] });
  const handler = folderHandler({ dialog, getWindow: () => null, getOrigin: () => ORIGIN });
  for (const event of [fromPage('http://127.0.0.1:8782/'), fromPage('http://127.0.0.1:8781.evil.example/'), fromPage('https://example.org/'), fromPage('data:text/html,hi'),
    fromPage(''), {}, undefined]) {
    assert.equal(await handler(event), null);
  }
  assert.equal(dialog.calls.length, 0);
  const noServer = folderHandler({ dialog, getWindow: () => null, getOrigin: () => null });
  assert.equal(await noServer(fromPage(`${ORIGIN}/`)), null, 'with no server there is no own origin');
  assert.equal(await handler(fromPage(`${ORIGIN}/`)), '/a');
});

test('a destroyed window is not used and the channel is registered once under its name', async () => {
  const dialog = fakeDialog({ canceled: false, filePaths: ['/a'] });
  const handlers = {};
  registerFolderPicker({ ipcMain: { handle: (channel, fn) => { handlers[channel] = fn; } }, dialog, getWindow: () => ({ isDestroyed: () => true }), getOrigin: () => ORIGIN });
  assert.deepEqual(Object.keys(handlers), ['sutra:choose-folder']);
  assert.equal(CHANNEL, 'sutra:choose-folder');
  assert.equal(await handlers[CHANNEL](fromPage(`${ORIGIN}/`)), '/a');
  assert.equal(dialog.calls[0].length, 1, 'no window argument');
});

/* Run src/preload.js against a fake electron and hand back what it exposes to the page, the channels it invoked and the modules it asked for. */
function runPreload({ getPathForFile }) {
  const source = fs.readFileSync(path.join(__dirname, '../src/preload.js'), 'utf8');
  const exposed = {};
  const invoked = [];
  const sent = [];
  const asked = [];
  const electron = {
    contextBridge: { exposeInMainWorld: (name, api) => { exposed[name] = api; } },
    ipcRenderer: { invoke: (channel, ...args) => { invoked.push(channel); sent.push(args); return Promise.resolve('/chosen'); } },
    webUtils: { getPathForFile },
  };
  const fakeRequire = (name) => { asked.push(name); return electron; };
  new Function('require', 'location', source)(fakeRequire, new URL('data:text/html,hi'));      // what it keeps for the pages: kept.test.js
  return { exposed, invoked, asked, sent };
}

test('the preload bridges exactly chooseFolder, pathForFile and openPath (each over its own channel), and main.js loads it', async () => {
  const { exposed, invoked, asked, sent } = runPreload({ getPathForFile: () => '/Users/me/cafe-site' });
  assert.deepEqual(Object.keys(exposed), ['sutraDesktop']);
  assert.deepEqual(Object.keys(exposed.sutraDesktop), ['chooseFolder', 'pathForFile', 'openPath']);
  assert.deepEqual(asked, ['electron'], 'the sandboxed preload asks for the one module');
  assert.equal(await exposed.sutraDesktop.chooseFolder(), '/chosen');
  assert.deepEqual(invoked, [CHANNEL]);
  assert.equal(await exposed.sutraDesktop.openPath('/Users/me/Documents/Pulse/plan.txt'), '/chosen');
  assert.deepEqual(invoked, [CHANNEL, OPEN_CHANNEL], 'openPath goes over the open channel');
  assert.deepEqual(sent, [[], ['/Users/me/Documents/Pulse/plan.txt']], 'and carries the path exactly as the page gave it');
  const main = fs.readFileSync(path.join(__dirname, '../src/main.js'), 'utf8');
  assert.match(main, /preload: path\.join\(__dirname, 'preload\.js'\)/);
  assert.match(main, /registerFolderPicker\(/);
  assert.match(main, /registerKept\(/);
});

test('pathForFile says where a dropped file or folder lives, and gives an empty string for anything else', () => {
  const dropped = { name: 'cafe-site' };
  const seen = [];
  const { exposed } = runPreload({ getPathForFile: (file) => { seen.push(file); return '/Users/me/cafe-site'; } });
  assert.equal(exposed.sutraDesktop.pathForFile(dropped), '/Users/me/cafe-site');
  assert.deepEqual(seen, [dropped], 'the page\'s own File goes to webUtils untouched');

  const refuses = runPreload({ getPathForFile: () => { throw new Error('not a file'); } });
  assert.equal(refuses.exposed.sutraDesktop.pathForFile({}), '');
  for (const odd of [undefined, null, 42, {}]) {
    const answers = runPreload({ getPathForFile: () => odd });
    assert.equal(answers.exposed.sutraDesktop.pathForFile({}), '', String(odd));
  }
});
