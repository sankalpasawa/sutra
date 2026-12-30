'use strict';
/* What the pages keep goes along when the server gets another port (src/kept.js and the end of src/preload.js; D896): the real preload over one store for
   each address, as the browser has them, and the real handlers over a folder. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { NAME, READ, WRITE, readKept, registerKept } = require('../src/kept');

const PRELOAD = fs.readFileSync(path.join(__dirname, '../src/preload.js'), 'utf8');
const MARK = 'sutra:kept';                              // what an address remembers of the copy
const USUAL = 'http://127.0.0.1:8780';
const OTHER = 'http://127.0.0.1:8781';

/* The browser's store: its names are own properties, its functions are not. */
class Store {
  getItem(name) { return Object.hasOwn(this, name) ? this[name] : null; }
  setItem(name, text) { this[name] = String(text); }
  removeItem(name) { delete this[name]; }
}

function app(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sutra-kept-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const stores = {};
  const handlers = {};
  let origin = null;
  registerKept({ ipcMain: { on: (channel, fn) => { handlers[channel] = fn; } }, getDir: () => dir, getOrigin: () => origin });
  const ask = (url, channel, ...args) => {
    const event = { senderFrame: { url } };
    handlers[channel](event, ...args);
    return event.returnValue;
  };
  return {
    dir,
    ask,
    store: (at) => (stores[at] ||= new Store()),
    serve: (at) => { origin = at; },
    /* Opens the page of the server at `at`; `leave()` is a window that closes. */
    open(at) {
      origin = at;
      const store = (stores[at] ||= new Store());
      const told = {};
      const target = { addEventListener: (name, fn) => { told[name] = fn; } };
      const electron = { contextBridge: { exposeInMainWorld() {} }, ipcRenderer: { invoke() {}, sendSync: (channel, ...args) => ask(`${at}/webui/`, channel, ...args) }, webUtils: {} };
      new Function('require', 'location', 'localStorage', 'window', 'document', PRELOAD)(() => electron, new URL(`${at}/webui/`), store, target, target);
      return { store, leave: () => told.pagehide(), away: () => told.visibilitychange() };
    },
  };
}

test('the look, the size of the text and a draft are there on another port, and what was taken away stays away', (t) => {
  const a = app(t);
  const first = a.open(USUAL);
  first.store.setItem('sutra:theme', 'light');
  first.store.setItem('sutra:text', 'large');
  first.store.setItem('sutra:draft:new', 'half a request');
  first.store.setItem('sutra.attention.dismissed', '["tsk_1"]');
  first.store.setItem('somebody-else', 'x');
  first.leave();

  const second = a.open(OTHER);                          // the preload has run and the page has not: nothing flashes
  const { [MARK]: _, ...shown } = second.store;
  assert.deepEqual(shown, { 'sutra:theme': 'light', 'sutra:text': 'large', 'sutra:draft:new': 'half a request', 'sutra.attention.dismissed': '["tsk_1"]' });
  second.store.setItem('sutra:theme', 'dark');
  second.store.removeItem('sutra:draft:new');            // it was sent
  second.away();

  const back = a.open(USUAL);
  assert.equal(back.store.getItem('sutra:theme'), 'dark');
  assert.equal(back.store.getItem('sutra:draft:new'), null, 'a request that was sent does not come back');
  assert.equal(back.store.getItem('somebody-else'), 'x', 'what is not ours is left alone');
});

test('the usual port keeps what it has from before there was a copy, also when another port was first', (t) => {
  const a = app(t);
  a.store(USUAL).setItem('sutra:theme', 'light');
  a.store(USUAL).setItem('sutra:draft:new', 'old words');
  const other = a.open(OTHER);
  other.store.setItem('sutra:theme', 'system');
  other.store.setItem('sutra:text', 'small');
  other.leave();
  const usual = a.open(USUAL);
  assert.equal(usual.store.getItem('sutra:theme'), 'light');
  assert.equal(usual.store.getItem('sutra:draft:new'), 'old words');
  assert.equal(usual.store.getItem('sutra:text'), 'small', 'what it did not have comes along');
});

test('on the same port its own store is the truth, also after a crash', (t) => {
  const a = app(t);
  a.open(OTHER).leave();
  const usual = a.open(USUAL);
  usual.store.setItem('sutra:theme', 'light');           // and then the computer loses its power: nothing was handed over
  assert.equal(a.open(USUAL).store.getItem('sutra:theme'), 'light');
  assert.equal(readKept(a.dir)['sutra:theme'].text, 'light', 'and it is handed over at once');
});

test('only the page of the server is answered, the last one also after its server has ended', (t) => {
  const a = app(t);
  const page = a.open(USUAL);
  page.store.setItem('sutra:theme', 'light');
  a.serve(null);
  page.leave();
  assert.equal(readKept(a.dir)['sutra:theme'].text, 'light');
  for (const url of ['http://127.0.0.1:8780.evil.example/', `${OTHER}/`, 'data:text/html,hi', '', undefined]) {
    assert.equal(a.ask(url, WRITE, { 'sutra:theme': { text: 'dark', at: Date.now() + 1e6 } }), false);
    assert.equal(a.ask(url, READ), null, String(url));
  }
  assert.equal(readKept(a.dir)['sutra:theme'].text, 'light');
});

test('a copy that is broken, or a folder that cannot be written, stops nobody', (t) => {
  const a = app(t);
  for (const text of ['{ broken', '{}', 'null', '{"names":null}', '{"names":[]}', '{"names":{"sutra:theme":"light"}}', '{"names":{"sutra:theme":{"text":1,"at":1}}}', '{"names":{"sutra:theme":{"text":"light"}}}']) {
    fs.writeFileSync(path.join(a.dir, NAME), text);
    assert.deepEqual(readKept(a.dir), {}, text);
  }
  a.store(USUAL).setItem('sutra:theme', 'light');
  assert.equal(a.open(USUAL).store.getItem('sutra:theme'), 'light');
  fs.rmSync(a.dir, { recursive: true, force: true });
  a.open(OTHER).leave();
});

/* The usual port with its look and a draft, seen by the other port as well: from here on a mistake would take them away. */
function used(t) {
  const a = app(t);
  a.open(USUAL).leave();
  a.open(OTHER).leave();
  const usual = a.open(USUAL);
  usual.store.setItem('sutra:theme', 'light');
  usual.store.setItem('sutra:draft:new', 'the long request of today');
  return { a, usual };
}
const holds = (a, theme, draft, why) => {
  const { store } = a.open(USUAL);
  assert.deepEqual([store.getItem('sutra:theme'), store.getItem('sutra:draft:new')], [theme, draft], why);
};

test('a copy that is broken or gone when the other port starts takes nothing from the usual one', (t) => {
  for (const harm of [(file) => fs.writeFileSync(file, '{"names":{"sutra:th'), (file) => fs.rmSync(file)]) {
    const { a, usual } = used(t);
    usual.leave();
    harm(path.join(a.dir, NAME));
    a.open(OTHER).leave();
    holds(a, 'light', 'the long request of today');
    assert.equal(a.open(OTHER).store.getItem('sutra:draft:new'), 'the long request of today', 'and the copy is whole again');
  }
});

test('a copy that another program holds is not used and not written over', (t) => {
  const { a, usual } = used(t);
  usual.leave();
  const read = fs.readFileSync;
  t.mock.method(fs, 'readFileSync', (file, ...rest) => {
    if (String(file).endsWith(NAME)) throw Object.assign(new Error('held'), { code: 'EBUSY' });
    return read(file, ...rest);
  });
  const other = a.open(OTHER);
  other.store.setItem('sutra:text', 'large');
  other.leave();
  fs.readFileSync.mock.restore();
  assert.equal(readKept(a.dir)['sutra:draft:new'].text, 'the long request of today');
  other.away();
  holds(a, 'light', 'the long request of today');
  assert.equal(a.store(USUAL).getItem('sutra:text'), 'large', 'what was changed there comes with the next hand-over');
});

test('another port with a store from an earlier time keeps it, and does not hand it over as the newest', (t) => {
  const a = app(t);
  a.store(OTHER).setItem('sutra:theme', 'dark');
  a.store(OTHER).setItem('sutra:draft:new', 'old words of October');
  const usual = a.open(USUAL);
  usual.store.setItem('sutra:theme', 'light');
  usual.store.setItem('sutra:draft:new', 'the long request of today');
  usual.leave();
  const other = a.open(OTHER);
  assert.equal(other.store.getItem('sutra:draft:new'), 'old words of October');
  other.leave();
  holds(a, 'light', 'the long request of today');
  a.open(OTHER).store.setItem('sutra:theme', 'system');
  a.open(OTHER).leave();
  holds(a, 'system', 'the long request of today', 'what is changed there from now on is newer');
});

test('a draft that was written before a crash is still there after a start on another port', (t) => {
  const { a } = used(t);                                 // nothing was handed over
  const other = a.open(OTHER);
  assert.equal(other.store.getItem('sutra:draft:new'), null);
  other.store.setItem('sutra:theme', 'dark');
  other.leave();
  holds(a, 'light', 'the long request of today');
});

test('the copy is whole at every moment: a write that breaks off leaves the one before', (t) => {
  const { a, usual } = used(t);
  usual.leave();
  usual.store.setItem('sutra:theme', 'dark');
  t.mock.method(fs, 'renameSync', () => { throw Object.assign(new Error('no'), { code: 'EPERM' }); });
  usual.leave();
  assert.equal(readKept(a.dir)['sutra:theme'].text, 'light');
  fs.renameSync.mock.restore();
  usual.leave();
  assert.equal(readKept(a.dir)['sutra:theme'].text, 'dark', 'and the page tries again');
});
