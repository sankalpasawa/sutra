'use strict';
/* "Open in default app" (D570). A document the team made has a button that opens the file in the owner's own program for its type. The page has no Node and
   no file system (src/main.js), so the one thing it gets is `window.sutraDesktop.openPath(path)`, bridged by src/preload.js to the IPC channel below.

   THE PAGE IS NOT TRUSTED. It renders agent output, so this handler opens a path only when ALL of these hold, and says why in a plain sentence when one does not:
     1. the caller is the server's own page (src/urls.js), and the path is a string with no NUL;
     2. it is a path on this computer: not a web address or other URL, not a network (UNC) path, not relative, with no `..` in it;
     3. the file is there, is a plain file, and its REAL path (symlinks followed, `fs.realpath`) lies inside a folder the app serves: the run folders of the
        teams under the data folder (<data>/departments/<team>/runs), or a project folder the server reports (GET /api/teams/<id>/folder);
     4. it is not a program: an installer, a script, a launcher, a macro document, or any file with an execute bit.
   What is opened is that real path, never the spelling the page sent, so a link that leaves the folder opens nothing. `shell.openPath` answers with an
   error text instead of throwing: it is handed back as `{ ok: false, error }`. Nothing here throws to the page. */
const fsDefault = require('node:fs');
const nodeOs = require('node:os');
const nodePath = require('node:path');
const { isInternal } = require('./urls');

const CHANNEL = 'sutra:open-path';
const MAX_PATH_CHARS = 4096;
/* a server with more teams than this is read for this many project folders */
const MAX_TEAMS = 200;

/* Types the system RUNS or INSTALLS when it opens them (or hands to a launcher): an application bundle, an executable, a script, a shortcut, a package, a
   disk image, a library, a macro-enabled office file. A run folder is written by agents, so none of these is opened from the page. */
const PROGRAM_TYPES = new Set([
  // applications and executables
  'app', 'exe', 'com', 'scr', 'pif', 'gadget', 'appimage', 'bin', 'run', 'dll', 'cpl', 'msc', 'hta',
  // shell and batch scripts
  'sh', 'bash', 'zsh', 'csh', 'ksh', 'fish', 'command', 'tool', 'bat', 'cmd',
  // scripts of a language the system runs on a double click
  'js', 'jse', 'mjs', 'cjs', 'vbs', 'vbe', 'wsf', 'wsh', 'ps1', 'psm1', 'psd1', 'ps1xml', 'py', 'pyw', 'pl', 'rb', 'php',
  // installers, packages and disk images
  'msi', 'msp', 'mst', 'pkg', 'mpkg', 'dmg', 'iso', 'deb', 'rpm', 'jar',
  // shortcuts, launchers and automation
  'lnk', 'url', 'webloc', 'inetloc', 'desktop', 'terminal', 'workflow', 'action', 'scpt', 'scptd', 'applescript', 'reg', 'inf',
  // office files that carry macros
  'docm', 'dotm', 'xlsm', 'xltm', 'xlam', 'pptm', 'potm', 'ppam', 'sldm',
]);

const WORDS = {
  notText: 'That is not a file path.',
  tooLong: 'That file path is too long.',
  url: 'Sutra opens files on this computer only, not web addresses.',
  network: 'Sutra does not open a file on a network share.',
  notFull: 'That is not a full file path.',
  climbs: 'That path goes up out of its folder.',
  gone: 'That file is not there any more.',
  folder: 'That is a folder, not a file.',
  outside: 'Sutra opens only the files your teams made and the files of your projects.',
  program: 'Sutra will not open a program or a script from here. Open it from its folder if you mean to run it.',
  caller: 'Only Sutra Pro itself can open files.',
  failed: 'That file could not be opened.',
};

/* The path as a sentence's problem, or '' when its SHAPE is fine. `platform` picks the spelling rules (a Windows drive path is absolute on Windows only). */
function shapeProblem(given, platform = process.platform) {
  if (typeof given !== 'string' || given === '' || given.includes('\0')) return WORDS.notText;
  if (given.length > MAX_PATH_CHARS) return WORDS.tooLong;
  if (/^[A-Za-z][A-Za-z0-9+.-]+:/.test(given)) return WORDS.url;            // https:, file:, smb:, mailto:, javascript:, a custom scheme; "C:" is a drive, one letter
  if (/^[\\/]{2}/.test(given)) return WORDS.network;                          // \\host\share, //host/share, \\?\ and \\.\ device paths
  const windows = platform === 'win32';
  const absolute = windows ? /^[A-Za-z]:[\\/]/.test(given) : given.startsWith('/');
  if (!absolute) return WORDS.notFull;                                        // relative, ~/x, C:x, \x
  if (given.split(windows ? /[\\/]/ : '/').includes('..')) return WORDS.climbs;
  return '';
}

/* The type of a file name, lower case: Windows ignores trailing dots and spaces ("run.exe. " is run.exe). '' when it has none. */
function typeOf(name) {
  const trimmed = String(name).replace(/[. ]+$/, '');
  const at = trimmed.lastIndexOf('.');
  return at > 0 ? trimmed.slice(at + 1).toLowerCase() : '';
}

/* Is `child` the same as or inside `folder`? Both are real paths, so no `..` and no link is left in either. */
function isInside(child, folder, platform = process.platform) {
  const flavor = platform === 'win32' ? nodePath.win32 : nodePath.posix;
  const from = platform === 'win32' ? flavor.relative(folder.toLowerCase(), child.toLowerCase()) : flavor.relative(folder, child);
  return from !== '' && from !== '..' && !from.startsWith(`..${flavor.sep}`) && !flavor.isAbsolute(from);
}

/* `~` or `~/x` as the server writes a folder, made a full path; any other spelling is returned as it is. */
function expandHome(folder, home) {
  if (folder === '~') return home;
  if (folder.startsWith('~/') || folder.startsWith('~\\')) return nodePath.join(home, folder.slice(2));
  return folder;
}

/* Open the file `given` names, when every rule above holds. Resolves to { ok, error }; never rejects.
   `folders()` resolves to the folders the app serves (full paths, any spelling); `shell.openPath` is Electron's. */
async function openPath({ given, folders, shell, fs = fsDefault, platform = process.platform }) {
  try {
    const shaped = shapeProblem(given, platform);
    if (shaped) return { ok: false, error: shaped };
    let real;
    try {
      real = await fs.promises.realpath(given);
    } catch {
      return { ok: false, error: WORDS.gone };
    }
    const served = [];
    for (const folder of await folders()) {
      try {
        served.push(await fs.promises.realpath(folder));
      } catch {
        // a folder that is not there serves nothing
      }
    }
    if (!served.some((folder) => isInside(real, folder, platform))) return { ok: false, error: WORDS.outside };
    const info = await fs.promises.stat(real);
    if (!info.isFile()) return { ok: false, error: info.isDirectory() ? WORDS.folder : WORDS.failed };
    const flavor = platform === 'win32' ? nodePath.win32 : nodePath.posix;
    const program = PROGRAM_TYPES.has(typeOf(flavor.basename(real))) || PROGRAM_TYPES.has(typeOf(flavor.basename(given)));
    const executable = platform !== 'win32' && (info.mode & 0o111) !== 0;
    if (program || executable) return { ok: false, error: WORDS.program };
    const said = await shell.openPath(real);
    return typeof said === 'string' && said !== '' ? { ok: false, error: said } : { ok: true, error: '' };
  } catch {
    return { ok: false, error: WORDS.failed };
  }
}

/* The folders the app serves right now: the run folders of every team under `dataDir`, and the project folder of every team the server lists.
   `readJson(urlPath)` is a GET on the server's own address: the parsed body, or null when nothing answered (then only the run folders count). */
async function servedFolders({ dataDir, readJson, fs = fsDefault, home = nodeOs.homedir() }) {
  const folders = [];
  const teams = nodePath.join(dataDir, 'departments');
  try {
    for (const entry of await fs.promises.readdir(teams, { withFileTypes: true })) {
      if (entry.isDirectory()) folders.push(nodePath.join(teams, entry.name, 'runs'));
    }
  } catch {
    // no team has run yet
  }
  const listed = await readJson('/api/departments');
  const ids = (Array.isArray(listed) ? listed : []).map((team) => (team && typeof team.id === 'string' ? team.id : '')).filter((id) => /^[a-z0-9][a-z0-9_-]{0,63}$/i.test(id));
  for (const id of ids.slice(0, MAX_TEAMS)) {
    const answer = await readJson(`/api/teams/${encodeURIComponent(id)}/folder`);
    const folder = answer && typeof answer.path === 'string' ? answer.path.trim() : '';
    if (folder) folders.push(expandHome(folder, home));
  }
  return folders;
}

/* The handler of the channel: a request from any page that is not on the server's own origin gets a refusal and opens nothing. `getOrigin` is asked each
   time (the port is known only once the server has started). */
function openHandler({ shell, getOrigin, folders, fs, platform }) {
  return async (event, given) => {
    const url = (event && event.senderFrame && event.senderFrame.url) || (event && event.sender && event.sender.getURL && event.sender.getURL());
    if (!isInternal(url, getOrigin())) return { ok: false, error: WORDS.caller };
    return openPath({ given, folders, shell, fs, platform });
  };
}

function registerOpenPath({ ipcMain, shell, getOrigin, folders }) {
  ipcMain.handle(CHANNEL, openHandler({ shell, getOrigin, folders }));
}

module.exports = { CHANNEL, WORDS, PROGRAM_TYPES, shapeProblem, typeOf, isInside, expandHome, openPath, servedFolders, openHandler, registerOpenPath };
