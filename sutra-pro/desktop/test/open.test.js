'use strict';
/* "Open in default app" (src/open.js; D570): the page may ask the main process to open a file in the owner's own program, and the main process opens it only
   when the file's REAL path lies inside a folder the app serves. Every refusal below runs against a real temporary folder (so a link, a `..` and a real path
   are real) and a stand-in for Electron's `shell.openPath`; the assertion that matters in each is that the stand-in was NOT called. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const {
  CHANNEL, WORDS, PROGRAM_TYPES, shapeProblem, typeOf, isInside, expandHome, openPath, servedFolders, openHandler, registerOpenPath,
} = require('../src/open');

const ORIGIN = 'http://127.0.0.1:8781';
const fromPage = (url) => ({ senderFrame: { url } });

/* A data folder with one team's run, a project folder, and a folder the app does not serve, each with a file. Returns the paths and a `shell` that records. */
function world() {
  // the native resolver, as the handler uses (fs.promises.realpath): on Windows the JS one keeps a short 8.3 name such as RUNNER~1, the native one gives the long name
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'sutra-open-')));
  const data = path.join(root, 'data');
  const run = path.join(data, 'departments', 'pulse', 'runs', 'j2-20261201-0001');
  const project = path.join(root, 'Documents', 'Pulse');
  const outside = path.join(root, 'elsewhere');
  for (const dir of [path.join(run, 'site'), project, outside]) fs.mkdirSync(dir, { recursive: true });
  const w = {
    root, data, run, project, outside,
    prd: path.join(run, 'site', 'prd.md'),
    plan: path.join(project, 'plan.txt'),
    secret: path.join(outside, 'secret.txt'),
    opened: [],
    answer: '',
    shell: null,
  };
  fs.writeFileSync(w.prd, '# PRD\n');
  fs.writeFileSync(w.plan, 'plan\n');
  fs.writeFileSync(w.secret, 'secret\n');
  w.shell = { openPath: async (p) => { w.opened.push(p); return w.answer; } };
  w.folders = async () => [path.join(data, 'departments', 'pulse', 'runs'), project];
  w.ask = (given, extra = {}) => openPath({ given, folders: w.folders, shell: w.shell, ...extra });
  return w;
}
const clean = (w) => fs.rmSync(w.root, { recursive: true, force: true });

test('a file inside a run folder opens, and the program is handed its REAL path', async () => {
  const w = world();
  try {
    const viaLink = path.join(w.root, 'shortcut');
    fs.symlinkSync(path.join(w.run, 'site'), viaLink);                       // the page's spelling goes through a link that stays inside the run folder
    const answer = await w.ask(path.join(viaLink, 'prd.md'));
    assert.deepEqual(answer, { ok: true, error: '' });
    assert.deepEqual(w.opened, [w.prd], 'shell.openPath got the real path, not the spelling the page sent');
  } finally { clean(w); }
});

test('a file inside a project folder the server reports opens too', async () => {
  const w = world();
  try {
    assert.deepEqual(await w.ask(w.plan), { ok: true, error: '' });
    assert.deepEqual(w.opened, [w.plan]);
  } finally { clean(w); }
});

test('a `..` that climbs out of the folder, written out or hidden in the middle, opens nothing', async () => {
  const w = world();
  try {
    const climbs = `${w.run}/site/../../../../../../elsewhere/secret.txt`;           // path.join would fold the dots away: this is the spelling as the page sends it
    assert.equal(fs.realpathSync.native(climbs), w.secret, 'the spelling really reaches the secret');
    for (const given of [climbs, `${w.run}/../../../../../elsewhere/secret.txt`, `${w.prd}/../../x`]) {
      const answer = await w.ask(given);
      assert.deepEqual(answer, { ok: false, error: WORDS.climbs }, given);
    }
    assert.deepEqual(w.opened, []);
  } finally { clean(w); }
});

test('a link that leaves the folder opens nothing: a link to a file and a link to a folder', async () => {
  const w = world();
  try {
    const fileLink = path.join(w.run, 'notes.txt');
    const dirLink = path.join(w.run, 'out');
    fs.symlinkSync(w.secret, fileLink);
    fs.symlinkSync(w.outside, dirLink);
    assert.deepEqual(await w.ask(fileLink), { ok: false, error: WORDS.outside });
    assert.deepEqual(await w.ask(path.join(dirLink, 'secret.txt')), { ok: false, error: WORDS.outside });
    assert.deepEqual(w.opened, []);
  } finally { clean(w); }
});

test('a folder that merely starts with the name of a served folder is not inside it', async () => {
  const w = world();
  try {
    const sibling = `${w.project}-private`;
    fs.mkdirSync(sibling);
    fs.writeFileSync(path.join(sibling, 'a.txt'), 'x');
    assert.deepEqual(await w.ask(path.join(sibling, 'a.txt')), { ok: false, error: WORDS.outside });
    assert.deepEqual(w.opened, []);
  } finally { clean(w); }
});

test('a file outside every served folder opens nothing, and so does a served folder that is gone', async () => {
  const w = world();
  try {
    assert.deepEqual(await w.ask(w.secret), { ok: false, error: WORDS.outside });
    const none = await openPath({ given: w.prd, folders: async () => [path.join(w.root, 'nope')], shell: w.shell });
    assert.deepEqual(none, { ok: false, error: WORDS.outside });
    assert.deepEqual(w.opened, []);
  } finally { clean(w); }
});

test('a web address or any other URL is refused', async () => {
  const w = world();
  try {
    for (const given of [`file://${w.prd}`, 'https://example.org/a.pdf', 'http://127.0.0.1:8781/', 'smb://host/share/a.txt', 'mailto:a@b.c', 'javascript:alert(1)', 'vscode://file/x', 'x-apple.systempreferences:']) {
      assert.deepEqual(await w.ask(given), { ok: false, error: WORDS.url }, given);
    }
    assert.deepEqual(w.opened, []);
  } finally { clean(w); }
});

test('a network (UNC) path is refused, on every system', async () => {
  const w = world();
  try {
    for (const given of ['\\\\host\\share\\a.txt', '//host/share/a.txt', '\\\\?\\C:\\a.txt', '\\\\.\\pipe\\x']) {
      assert.deepEqual(await w.ask(given), { ok: false, error: WORDS.network }, given);
    }
    assert.deepEqual(w.opened, []);
  } finally { clean(w); }
});

test('a path that is not a full path is refused: relative, from the home folder, from the working folder', async () => {
  const w = world();
  const here = process.cwd();
  try {
    for (const given of ['site/prd.md', './prd.md', 'prd.md', '~/Documents/Pulse/plan.txt', '~', 'C:prd.md']) {
      assert.deepEqual(await w.ask(given), { ok: false, error: WORDS.notFull }, given);
    }
    process.chdir(w.run);                                                     // a relative name is never looked up against the working folder
    assert.deepEqual(await w.ask('site/prd.md'), { ok: false, error: WORDS.notFull });
    assert.deepEqual(w.opened, []);
  } finally { process.chdir(here); clean(w); }
});

test('what is not a string is refused: a number, null, an object, a list, nothing, an empty string, a NUL, a very long one', async () => {
  const w = world();
  try {
    for (const given of [42, null, undefined, {}, [w.prd], true, '', `${w.prd}\0.txt`]) {
      assert.deepEqual(await w.ask(given), { ok: false, error: WORDS.notText }, String(given));
    }
    assert.deepEqual(await w.ask(`/${'a'.repeat(5000)}`), { ok: false, error: WORDS.tooLong });
    assert.deepEqual(w.opened, []);
  } finally { clean(w); }
});

test('a program, a script, an installer and a launcher inside a run folder is refused, by its type, in any case', async () => {
  const w = world();
  try {
    const types = ['app', 'exe', 'bat', 'cmd', 'sh', 'command', 'msi', 'scr', 'jar', 'js', 'ps1', 'vbs', 'py', 'pkg', 'dmg', 'lnk', 'url', 'webloc', 'terminal', 'workflow', 'docm', 'xlsm'];
    for (const type of types) {
      const file = path.join(w.run, `tool.${type}`);
      fs.writeFileSync(file, 'x');
      assert.deepEqual(await w.ask(file), { ok: false, error: WORDS.program }, type);
    }
    const upper = path.join(w.run, 'TOOL.EXE');
    fs.writeFileSync(upper, 'x');
    assert.deepEqual(await w.ask(upper), { ok: false, error: WORDS.program }, 'upper case');
    const bundle = path.join(w.run, 'Bundle.app');                              // an application bundle is a folder named .app
    fs.mkdirSync(bundle);
    assert.deepEqual(await w.ask(bundle), { ok: false, error: WORDS.folder });
    const trailing = path.join(w.run, 'tool2.exe.');                           // Windows drops the trailing dot: this is tool2.exe
    fs.writeFileSync(trailing, 'x');
    assert.deepEqual(await w.ask(trailing), { ok: false, error: WORDS.program }, 'trailing dot');
    assert.deepEqual(w.opened, []);
    for (const type of ['app', 'exe', 'bat', 'cmd', 'sh', 'command', 'msi', 'scr', 'jar']) assert.ok(PROGRAM_TYPES.has(type), type);
  } finally { clean(w); }
});

test('a link with a harmless name that points at a program inside the folder is refused by the real name', async () => {
  const w = world();
  try {
    const program = path.join(w.run, 'build.sh');
    fs.writeFileSync(program, 'echo');
    const harmless = path.join(w.run, 'readme.txt');
    fs.symlinkSync(program, harmless);
    assert.deepEqual(await w.ask(harmless), { ok: false, error: WORDS.program });
    const named = path.join(w.run, 'photo.png');                              // and the other way: a program's name on a link to a plain file
    fs.symlinkSync(w.prd, named);
    assert.deepEqual(await w.ask(named), { ok: true, error: '' });
    const asProgram = path.join(w.run, 'run.exe');
    fs.symlinkSync(w.prd, asProgram);
    assert.deepEqual(await w.ask(asProgram), { ok: false, error: WORDS.program });
    assert.deepEqual(w.opened, [w.prd]);
  } finally { clean(w); }
});

test('a file with an execute bit is refused whatever it is called (the system would run it)', { skip: process.platform === 'win32' }, async () => {
  const w = world();
  try {
    const file = path.join(w.run, 'notes.txt');
    fs.writeFileSync(file, 'x');
    fs.chmodSync(file, 0o755);
    assert.deepEqual(await w.ask(file), { ok: false, error: WORDS.program });
    fs.chmodSync(file, 0o644);
    assert.deepEqual(await w.ask(file), { ok: true, error: '' });
    assert.deepEqual(w.opened, [file]);
  } finally { clean(w); }
});

test('a file that is not there, and a folder, are said plainly and open nothing', async () => {
  const w = world();
  try {
    assert.deepEqual(await w.ask(path.join(w.run, 'site', 'gone.md')), { ok: false, error: WORDS.gone });
    assert.deepEqual(await w.ask(path.join(w.run, 'site')), { ok: false, error: WORDS.folder });
    assert.deepEqual(w.opened, []);
  } finally { clean(w); }
});

test('the program\'s own refusal is handed back as the sentence, and a failure of any kind never throws', async () => {
  const w = world();
  try {
    w.answer = 'Failed to open path';
    assert.deepEqual(await w.ask(w.prd), { ok: false, error: 'Failed to open path' });
    const throwing = { openPath: async () => { throw new Error('boom'); } };
    assert.deepEqual(await openPath({ given: w.prd, folders: w.folders, shell: throwing }), { ok: false, error: WORDS.failed });
    const broken = { promises: { realpath: async () => { throw new Error('x'); } } };
    assert.deepEqual(await openPath({ given: w.prd, folders: w.folders, shell: w.shell, fs: broken }), { ok: false, error: WORDS.gone });
    const noFolders = async () => { throw new Error('no list'); };
    assert.deepEqual(await openPath({ given: w.prd, folders: noFolders, shell: w.shell }), { ok: false, error: WORDS.failed });
  } finally { clean(w); }
});

test('only the server\'s own page is answered: another origin, a look-alike, a data page and an unknown sender open nothing', async () => {
  const w = world();
  try {
    const handler = openHandler({ shell: w.shell, getOrigin: () => ORIGIN, folders: w.folders });
    for (const event of [fromPage('http://127.0.0.1:8782/'), fromPage('http://127.0.0.1:8781.evil.example/'), fromPage('https://example.org/'), fromPage('data:text/html,hi'),
      fromPage(''), {}, undefined]) {
      assert.deepEqual(await handler(event, w.prd), { ok: false, error: WORDS.caller });
    }
    const noServer = openHandler({ shell: w.shell, getOrigin: () => null, folders: w.folders });
    assert.deepEqual(await noServer(fromPage(`${ORIGIN}/`), w.prd), { ok: false, error: WORDS.caller }, 'with no server there is no own origin');
    assert.deepEqual(w.opened, []);
    assert.deepEqual(await handler(fromPage(`${ORIGIN}/#/team/pulse`), w.prd), { ok: true, error: '' });
    assert.deepEqual(w.opened, [w.prd]);
  } finally { clean(w); }
});

test('the channel is registered once, under its name, and answers the page', async () => {
  const w = world();
  try {
    const handlers = {};
    registerOpenPath({ ipcMain: { handle: (channel, fn) => { handlers[channel] = fn; } }, shell: w.shell, getOrigin: () => ORIGIN, folders: w.folders });
    assert.deepEqual(Object.keys(handlers), ['sutra:open-path']);
    assert.equal(CHANNEL, 'sutra:open-path');
    assert.deepEqual(await handlers[CHANNEL](fromPage(`${ORIGIN}/`), w.prd), { ok: true, error: '' });
  } finally { clean(w); }
});

test('the served folders: every team\'s run folder, and the project folder of every team the server lists (`~` made a full path)', async () => {
  const w = world();
  try {
    fs.mkdirSync(path.join(w.data, 'departments', 'second', 'runs'), { recursive: true });
    fs.writeFileSync(path.join(w.data, 'departments', 'stray.txt'), 'x');
    const asked = [];
    const readJson = async (urlPath) => {
      asked.push(urlPath);
      if (urlPath === '/api/departments') return [{ id: 'pulse' }, { id: 'second' }, { id: '../etc' }, { id: 7 }, null, { name: 'no id' }];
      if (urlPath === '/api/teams/pulse/folder') return { path: '~/Documents/Pulse' };
      if (urlPath === '/api/teams/second/folder') return { path: '/Volumes/Work/Second' };
      return null;
    };
    const folders = await servedFolders({ dataDir: w.data, readJson, home: '/Users/me' });
    assert.deepEqual(folders.sort(), [
      path.join(w.data, 'departments', 'pulse', 'runs'),
      path.join(w.data, 'departments', 'second', 'runs'),
      path.join('/Users/me', 'Documents', 'Pulse'),
      '/Volumes/Work/Second',
    ].sort());
    assert.deepEqual(asked, ['/api/departments', '/api/teams/pulse/folder', '/api/teams/second/folder'], 'an id that is not a team id is never asked for');
  } finally { clean(w); }
});

test('a server that lists more teams than the cap is asked for the first 200 folders only', async () => {
  const w = world();
  try {
    const asked = [];
    const many = Array.from({ length: 205 }, (_, i) => ({ id: `team-${i}` }));
    const readJson = async (urlPath) => {
      asked.push(urlPath);
      return urlPath === '/api/departments' ? many : { path: '/Volumes/Work/x' };
    };
    await servedFolders({ dataDir: w.data, readJson, home: '/Users/me' });
    assert.equal(asked.length, 1 + 200);
    assert.equal(asked.at(-1), '/api/teams/team-199/folder');
  } finally { clean(w); }
});

test('with no server answering, only the run folders are served; a team with no folder adds none', async () => {
  const w = world();
  try {
    assert.deepEqual(await servedFolders({ dataDir: w.data, readJson: async () => null }), [path.join(w.data, 'departments', 'pulse', 'runs')]);
    const noFolder = async (urlPath) => (urlPath === '/api/departments' ? [{ id: 'pulse' }] : { path: '' });
    assert.deepEqual(await servedFolders({ dataDir: w.data, readJson: noFolder }), [path.join(w.data, 'departments', 'pulse', 'runs')]);
    assert.deepEqual(await servedFolders({ dataDir: path.join(w.root, 'none'), readJson: async () => null }), []);
  } finally { clean(w); }
});

test('the shape rules on a Windows spelling: a drive path passes; a drive-relative, rooted, network, device and climbing path does not', () => {
  const win = (p) => shapeProblem(p, 'win32');
  assert.equal(win('C:\\Users\\me\\Documents\\Pulse\\plan.txt'), '');
  assert.equal(win('d:/Work/plan.txt'), '');
  assert.equal(win('C:plan.txt'), WORDS.notFull);
  assert.equal(win('\\Users\\me\\plan.txt'), WORDS.notFull);
  assert.equal(win('/Users/me/plan.txt'), WORDS.notFull, 'rooted but on no drive');
  assert.equal(win('\\\\host\\share\\plan.txt'), WORDS.network);
  assert.equal(win('\\\\?\\C:\\plan.txt'), WORDS.network);
  assert.equal(win('C:\\Work\\..\\plan.txt'), WORDS.climbs);
  assert.equal(win('C:\\Work/..\\plan.txt'), WORDS.climbs);
  assert.equal(win('https://example.org'), WORDS.url);
  assert.equal(shapeProblem('/Users/me/plan.txt', 'darwin'), '');
  assert.equal(shapeProblem('/Users/me/a..b/plan.txt', 'darwin'), '', 'two dots inside a name climb nowhere');
  assert.equal(shapeProblem('C:\\plan.txt', 'darwin'), WORDS.notFull, 'a drive path is no path on a system without drives');
});

test('inside means inside: the folder itself, a sibling that shares its start, and a parent are not; a Windows spelling ignores case', () => {
  assert.equal(isInside('/data/runs/a/b.md', '/data/runs', 'linux'), true);
  assert.equal(isInside('/data/runs', '/data/runs', 'linux'), false);
  assert.equal(isInside('/data/runs2/a.md', '/data/runs', 'linux'), false);
  assert.equal(isInside('/data/a.md', '/data/runs', 'linux'), false);
  assert.equal(isInside('/data/RUNS/a.md', '/data/runs', 'linux'), false);
  assert.equal(isInside('C:\\Data\\Runs\\a.md', 'c:\\data\\runs', 'win32'), true);
  assert.equal(isInside('C:\\Data\\Runs2\\a.md', 'c:\\data\\runs', 'win32'), false);
  assert.equal(isInside('D:\\Data\\Runs\\a.md', 'C:\\Data\\Runs', 'win32'), false, 'another drive');
});

test('the type of a name, and `~` as the server writes a folder', () => {
  assert.equal(typeOf('a.TXT'), 'txt');
  assert.equal(typeOf('a.tar.gz'), 'gz');
  assert.equal(typeOf('.profile'), '');
  assert.equal(typeOf('Makefile'), '');
  assert.equal(typeOf('run.exe. '), 'exe');
  assert.equal(expandHome('~', '/Users/me'), '/Users/me');
  assert.equal(expandHome('~/Documents/Pulse', '/Users/me'), path.join('/Users/me', 'Documents', 'Pulse'));
  assert.equal(expandHome('/Volumes/Work', '/Users/me'), '/Volumes/Work');
  assert.equal(expandHome('~other/x', '/Users/me'), '~other/x', 'another user\'s home is not expanded');
});

test('main.js registers the channel with the data folder and the server it shows', () => {
  const main = fs.readFileSync(path.join(__dirname, '../src/main.js'), 'utf8');
  assert.match(main, /registerOpenPath\(\{ ipcMain, shell, getOrigin: \(\) => supervisor\.origin, folders: \(\) => servedFolders\(\{ dataDir: folder, readJson: readServerJson \}\) \}\)/);
});
