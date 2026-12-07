'use strict';
/* The updater (src/updater.js): versions and channels, hostile answers, the download rules, the checks before anything is installed, the two helpers'
   commands and the timer. The network, the programs it runs and the dialogs are fakes; the files are real, in a temporary folder, so it runs the same on
   Linux, macOS and Windows (a macOS or Windows flow is driven through fakes whatever the system running the test is). */
const assert = require('node:assert/strict');
const childProcess = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Readable } = require('node:stream');
const { test } = require('node:test');
const u = require('../src/updater');

const VERSION = '0.3.0';
const TEAM = 'ABCDE12345';
const norm = (p) => String(p).replace(/\\/g, '/');
const sha = (buffer) => crypto.createHash('sha256').update(buffer).digest('hex');
const ASSET_BYTES = Buffer.from('a pretend disk image, long enough to hash'.repeat(20));

function tmp() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'sutra-updater-test-'));
}

/* what POST /api/ops/update-plan answers for `platform`/`arch` (the shape the Python route builds) */
function answerFor({ platform = 'darwin', arch = 'arm64', latest = VERSION, size = ASSET_BYTES.length, ...changes } = {}) {
  const name = u.assetFor(platform, arch);
  const url = name ? u.downloadUrl(latest, name) : null;
  return {
    current: '0.2.0', latest, newer: true, url: `https://github.com/sankalpasawa/sutra/releases/tag/sutra-pro-v${latest}`,
    notes_url: `https://github.com/sankalpasawa/sutra/releases/tag/sutra-pro-v${latest}`, how: 'x', kind: 'mac-app', error: null, tag: `sutra-pro-v${latest}`,
    channel: 'stable', asset: name ? { name, url, size, sha256_url: `${url}.sha256` } : null, said: 'x', ...changes,
  };
}

function response(status, body, headers = {}) {
  return { status, headers, stream: Readable.from(body === null || body === undefined ? [] : [Buffer.isBuffer(body) ? body : Buffer.from(body)]) };
}

/* A transport over a table of urls. `seen` is every url asked, in order. */
function transport(routes) {
  const seen = [];
  const get = async (url) => {
    seen.push(url);
    const route = routes[url];
    if (!route) return response(404, 'no');
    return typeof route === 'function' ? route() : response(route.status || 200, route.body, route.headers);
  };
  get.seen = seen;
  get.routes = routes;
  return get;
}

/* A whole fake world for one flow. `world.mac` / `world.win` steer the fake programs; `world.calls` records what was run and started.
   `at` runs the macOS app from that bundle path instead of a temporary Applications folder (a path nothing is made at: /Volumes/..., an AppTranslocation
   folder); `writable` is a boolean or a function of the folder beside the app, and `world.writableAsked` lists every folder it was asked about. */
function harness({ platform = 'darwin', arch = 'arm64', packaged = true, env = {}, answer, files = {}, mac = {}, win = {}, choices = [], writable = true, at = null } = {}) {
  const root = tmp();
  const data = path.join(root, 'data');
  fs.mkdirSync(data, { recursive: true });
  const installDir = at ? path.posix.dirname(at) : path.join(root, 'Applications');
  const bundle = at || path.join(installDir, 'Sutra Pro.app');
  if (!at) fs.mkdirSync(path.join(bundle, 'Contents', 'MacOS'), { recursive: true });
  const execPath = platform === 'darwin' ? (at ? `${at}/Contents/MacOS/Sutra Pro` : path.join(bundle, 'Contents', 'MacOS', 'Sutra Pro')) : path.join(root, 'Sutra Pro.exe');
  const world = {
    root, data, bundle, installDir, execPath, logs: [], writableAsked: [], asked: [], infos: [], reports: [], runs: [], spawned: [], revealed: [], opened: [], installs: [], quits: 0, settingCalls: 0, planCalls: [],
    mac: { runningTeam: TEAM, runningId: 'os.sutra.pro', teamId: TEAM, bundleId: 'os.sutra.pro', version: VERSION, verify: 0, spctl: 0, apps: 1, attach: 0, ditto: 0, ...mac },
    win: { runningSubject: 'CN=Sutra', runningValid: true, subject: 'CN=Sutra', valid: true, ...win },
    setting: true, choices: [...choices], answer: answer === undefined ? answerFor({ platform, arch }) : answer, planError: null,
  };
  const asset = u.assetFor(platform, arch) || 'Sutra-Pro-arm64.dmg';
  const url = u.downloadUrl(VERSION, asset);
  const routes = {
    [url]: { body: ASSET_BYTES, headers: { 'content-length': String(ASSET_BYTES.length) } },
    [`${url}.sha256`]: { body: `${sha(ASSET_BYTES)}  ${asset}\n` },
    ...files,
  };
  world.get = transport(routes);
  world.run = async (file, args, opts = {}) => {
    world.runs.push({ file, args, opts });
    const done = (code = 0, stdout = '', stderr = '') => ({ code, stdout, stderr });
    const f = norm(file);
    if (f.endsWith('/hdiutil')) {
      if (args[0] === 'attach') {
        if (world.mac.attach) return done(world.mac.attach);
        const mountpoint = args[args.indexOf('-mountpoint') + 1];
        if (world.mac.apps === 'file') fs.writeFileSync(path.join(mountpoint, 'Sutra Pro.app'), 'not a bundle');
        else if (world.mac.apps === 'other') fs.mkdirSync(path.join(mountpoint, 'Sutra Pro 2.app'), { recursive: true });
        else if (world.mac.apps === 1) fs.mkdirSync(path.join(mountpoint, 'Sutra Pro.app'), { recursive: true });
      }
      return done();
    }
    if (f.endsWith('/ditto')) {
      if (world.mac.ditto) return done(world.mac.ditto);
      fs.mkdirSync(path.join(args[1], 'Contents'), { recursive: true });
      return done();
    }
    if (f.endsWith('/spctl')) return done(world.mac.spctl);
    if (f.endsWith('/plutil')) {
      const running = norm(args[args.length - 1]) === norm(path.join(bundle, 'Contents', 'Info.plist'));
      const key = args[1];
      if (key === 'CFBundleIdentifier') return done(0, `${running ? world.mac.runningId : world.mac.bundleId}\n`);
      return done(0, `${running ? '0.2.0' : world.mac.version}\n`);
    }
    if (f.endsWith('/codesign')) {
      if (args[0] === '--verify') return done(world.mac.verify);
      const running = norm(args[args.length - 1]) === norm(bundle);
      const team = running ? world.mac.runningTeam : world.mac.teamId;
      if (!running && world.mac.display) return done(0, '', world.mac.display);                // the raw text of `codesign -dv`, for a hostile one
      return done(0, '', `Identifier=os.sutra.pro\nTeamIdentifier=${team}\nSignature=Developer ID\n`);
    }
    if (f.endsWith('powershell.exe')) {
      const target = opts.envValue;
      const running = norm(target) === norm(execPath);
      const valid = running ? world.win.runningValid : world.win.valid;
      return done(0, `${JSON.stringify({ status: valid ? 'Valid' : 'NotSigned', subject: valid ? (running ? world.win.runningSubject : world.win.subject) : '' })}\n`);
    }
    return done(1, '', 'unexpected');
  };
  const timers = { calls: [], setTimeout(fn, ms) { const h = { fn, ms, kind: 'timeout', cleared: false, unref() {} }; this.calls.push(h); return h; },
    setInterval(fn, ms) { const h = { fn, ms, kind: 'interval', cleared: false, unref() {} }; this.calls.push(h); return h; },
    clearTimeout(h) { h.cleared = true; }, clearInterval(h) { h.cleared = true; } };
  world.timers = timers;
  world.updater = u.createUpdater({
    platform, arch, version: '0.2.0', packaged, env, execPath, pid: 4242, dataDir: data, tmpDir: root,
    log: (line) => world.logs.push(line), timers, isWritable: (dir) => { world.writableAsked.push(dir); return typeof writable === 'function' ? writable(dir, world.writableAsked.length) : writable; },
    ...(at ? { realpath: (target) => target } : {}),
    api: { plan: async (body) => { world.planCalls.push(body); if (world.planError) throw world.planError; return world.answer; } },
    setting: async () => { world.settingCalls += 1; return world.setting; },
    report: async (state, version, message) => { world.reports.push({ state, version, message }); },
    install: async (can, why) => { world.installs.push({ can, why }); },
    get: world.get, run: world.run,
    spawnDetached: (file, args) => world.spawned.push({ file, args }),
    ask: async (question) => { world.asked.push(question); return world.choices.length ? world.choices.shift() : 2; },
    info: async (message) => { world.infos.push(message); },
    reveal: (p) => world.revealed.push(p), openExternal: (link) => world.opened.push(link), quit: () => { world.quits += 1; },
  });
  world.staged = path.join(data, 'updates', VERSION, asset);
  return world;
}

const sample = { running: '0.2.0', platform: 'darwin', arch: 'arm64' };


/* Where `$name` is used outside double quotes in a shell text (command substitutions inside quotes count as quoted when their own uses are). */
function unquotedUses(text, name) {
  const stack = [];
  const bad = [];
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    const top = stack[stack.length - 1];
    if (ch === "'" && top !== 'dq') {
      i = text.indexOf("'", i + 1);
      continue;
    }
    if (ch === '\\') {
      i += 1;
      continue;
    }
    if (ch === '"') {
      if (top === 'dq') stack.pop();
      else stack.push('dq');
    } else if (ch === '$' && text[i + 1] === '(') {
      stack.push('cmd');
      i += 1;
    } else if (ch === '(' && (top === 'cmd' || top === 'paren')) {
      stack.push('paren');
    } else if (ch === ')' && (top === 'cmd' || top === 'paren')) {
      stack.pop();
    } else if (ch === '$' && text.startsWith(name, i + 1) && !/\w/.test(text[i + 1 + name.length] || '') && top !== 'dq') {
      bad.push(text.slice(Math.max(0, i - 20), i + 20));
    }
  }
  return bad;
}

// ================================================================ versions and channels

test('versions are strict: nine digits at most, no leading zeros, a beta only as -beta.N', () => {
  assert.equal(u.parseVersion('0.2.0').text, '0.2.0');
  assert.equal(u.parseVersion('10.20.30-beta.4').beta, 4);
  for (const bad of ['', '0.2', '01.2.3', '0.2.0-rc.1', 'v0.2.0', '0.2.0 ', '1234567890.0.0', '9'.repeat(5000) + '.0.0', null, 7, {}, '0.2.0b1']) assert.equal(u.parseVersion(bad), null, String(bad));
  assert.equal(u.parseVersion('0.2.0b1', { loose: true }).text, '0.2.0-beta.1', 'the running app may spell a beta the PEP 440 way');
});

test('numbers compare as numbers, and a beta is older than its own stable release', () => {
  const v = (text) => u.parseVersion(text);
  assert.equal(u.compareVersions(v('0.10.0'), v('0.9.0')), 1);
  assert.equal(u.compareVersions(v('0.2.0'), v('0.2.0')), 0);
  assert.equal(u.compareVersions(v('0.2.0-beta.9'), v('0.2.0')), -1);
  assert.equal(u.compareVersions(v('0.2.0-beta.2'), v('0.2.0-beta.1')), 1);
  assert.equal(u.compareVersions(v('0.1.99'), v('0.2.0')), -1);
});

test('a stable install is offered stables only; a beta install is offered betas and stables', () => {
  const v = (text) => u.parseVersion(text);
  assert.equal(u.channelAllows(v('0.2.0'), v('0.3.0-beta.1')), false);
  assert.equal(u.channelAllows(v('0.2.0'), v('0.3.0')), true);
  assert.equal(u.channelAllows(v('0.2.0-beta.1'), v('0.3.0-beta.1')), true);
  assert.equal(u.channelAllows(v('0.2.0-beta.1'), v('0.3.0')), true);
  const beta = u.planFromAnswer(answerFor({ latest: '0.3.0-beta.1' }), sample);
  assert.equal(beta.kind, 'error', 'the server should not offer a beta to a stable install, and if it does it is not taken');
  assert.equal(u.planFromAnswer(answerFor({ latest: '0.3.0-beta.1' }), { ...sample, running: '0.2.0-beta.1' }).ok, true);
});

// ================================================================ the answer of the server

test('a good answer becomes a plan with the address built here', () => {
  const plan = u.planFromAnswer(answerFor(), sample);
  assert.equal(plan.ok, true);
  assert.equal(plan.version, VERSION);
  assert.equal(plan.asset.name, 'Sutra-Pro-arm64.dmg');
  assert.equal(plan.asset.url, 'https://github.com/sankalpasawa/sutra/releases/download/sutra-pro-v0.3.0/Sutra-Pro-arm64.dmg');
  assert.equal(plan.asset.sha256Url, `${plan.asset.url}.sha256`);
  assert.equal(u.planFromAnswer(answerFor({ platform: 'darwin', arch: 'x64' }), { ...sample, arch: 'x64' }).asset.name, 'Sutra-Pro-x86_64.dmg');
  assert.equal(u.planFromAnswer(answerFor({ platform: 'win32', arch: 'x64' }), { ...sample, platform: 'win32', arch: 'x64' }).asset.name, 'Sutra-Pro-Setup-x64.exe');
});

test('nothing newer, an error and a computer without a download are told apart', () => {
  assert.equal(u.planFromAnswer({ ...answerFor(), newer: false }, sample).kind, 'current');
  assert.deepEqual(u.planFromAnswer({ ...answerFor(), error: 'Could not reach GitHub.\u0007' }, sample), { ok: false, kind: 'error', sentence: 'Could not reach GitHub.' });
  const linux = u.planFromAnswer(answerFor({ platform: 'darwin', arch: 'arm64' }), { ...sample, platform: 'linux', arch: 'x64' });
  assert.equal(linux.kind, 'tell');
  assert.equal(linux.version, VERSION);
  assert.equal(u.planFromAnswer(answerFor(), { ...sample, platform: 'win32', arch: 'arm64' }).kind, 'tell');
});

test('hostile answers are refused: wrong types, huge numbers, another host, a path in a name, a version that is not newer', () => {
  const refuse = (changes, why) => {
    const plan = u.planFromAnswer({ ...answerFor(), ...changes }, sample);
    assert.equal(plan.ok, false, why);
    assert.equal(plan.kind === 'error' || plan.kind === 'current', true, why);
  };
  for (const answer of [null, undefined, 'text', 7, [], [answerFor()]]) assert.equal(u.planFromAnswer(answer, sample).ok, false);
  refuse({ latest: '99999999999.0.0' }, 'ten digits');
  refuse({ latest: '9'.repeat(5000) + '.0.0' }, 'five thousand digits');
  refuse({ latest: 7 }, 'a number for a version');
  refuse({ latest: '0.2.0' }, 'not newer than the running 0.2.0');
  refuse({ latest: '0.1.0' }, 'older');
  refuse({ tag: 'sutra-pro-v9.9.9' }, 'a tag that is not the version');
  refuse({ tag: undefined }, 'no tag');
  const asset = answerFor().asset;
  for (const [what, bad] of Object.entries({
    other_host: { ...asset, url: 'https://evil.example/Sutra-Pro-arm64.dmg', sha256_url: 'https://evil.example/Sutra-Pro-arm64.dmg.sha256' },
    look_alike: { ...asset, url: 'https://github.com.evil.example/x', sha256_url: 'https://github.com.evil.example/x.sha256' },
    http: { ...asset, url: asset.url.replace('https', 'http'), sha256_url: asset.sha256_url.replace('https', 'http') },
    userinfo: { ...asset, url: 'https://github.com@evil.example/sankalpasawa/sutra/releases/download/sutra-pro-v0.3.0/Sutra-Pro-arm64.dmg' },
    traversal_name: { ...asset, name: '../../../../etc/passwd' },
    other_name: { ...asset, name: 'Sutra-Pro-x86_64.dmg' },
    traversal_url: { ...asset, url: `${asset.url}/../../x` },
    checksum_elsewhere: { ...asset, sha256_url: 'https://github.com/other/repo/releases/download/x/Sutra-Pro-arm64.dmg.sha256' },
    size_string: { ...asset, size: '5000' }, size_bool: { ...asset, size: true }, size_float: { ...asset, size: 1.5 }, size_zero: { ...asset, size: 0 },
    size_negative: { ...asset, size: -1 }, size_huge: { ...asset, size: 2 ** 40 }, size_unsafe: { ...asset, size: 1e300 }, size_nan: { ...asset, size: NaN },
    asset_array: [asset], asset_text: 'x', asset_missing: null,
  })) {
    refuse({ asset: bad }, what);
  }
});

test('the release page that is shown is a github.com link made of plain URL characters, else the list', () => {
  assert.equal(u.safeReleasePage('https://github.com/sankalpasawa/sutra/releases/tag/sutra-pro-v0.3.0'), 'https://github.com/sankalpasawa/sutra/releases/tag/sutra-pro-v0.3.0');
  for (const bad of ['http://github.com/x', 'https://evil.example/x', 'https://github.com/x y', 'https://github.com/<b>', 'https://github.com/\n', 42, null, 'https://github.com/' + 'a'.repeat(400)]) {
    assert.equal(u.safeReleasePage(bad), u.RELEASES_PAGE, String(bad));
  }
});

test('only https on github.com and githubusercontent.com hosts is allowed, with no credentials and no odd port', () => {
  for (const ok of ['https://github.com/a/b', 'https://objects.githubusercontent.com/x', 'https://release-assets.githubusercontent.com/x?y=1', 'https://githubusercontent.com/x', 'https://github.com:443/a']) {
    assert.equal(u.isAllowedUrl(ok), true, ok);
  }
  for (const bad of ['http://github.com/a', 'https://evilgithub.com/a', 'https://github.com.evil.example/a', 'https://evilgithubusercontent.com/a', 'https://user:pw@github.com/a', 'https://github.com:8443/a',
    'https://127.0.0.1/a', 'file:///etc/passwd', 'ftp://github.com/a', 'not a url', '', 'https://github.com@evil.example/a']) {
    assert.equal(u.isAllowedUrl(bad), false, bad);
  }
});

test('the checksum file is one published line for exactly this asset', () => {
  const hex = 'a'.repeat(64);
  assert.equal(u.parseChecksum(`${hex}  Sutra-Pro-arm64.dmg\n`, 'Sutra-Pro-arm64.dmg'), hex);
  assert.equal(u.parseChecksum(`${hex.toUpperCase()} *Sutra-Pro-arm64.dmg`, 'Sutra-Pro-arm64.dmg'), hex);
  for (const bad of [`${hex}  Other.dmg`, `${hex}`, `${'g'.repeat(64)}  Sutra-Pro-arm64.dmg`, `${hex}  ../Sutra-Pro-arm64.dmg`, '', 'x'.repeat(5000), null, `${'a'.repeat(63)}  Sutra-Pro-arm64.dmg`]) {
    assert.equal(u.parseChecksum(bad, 'Sutra-Pro-arm64.dmg'), null, String(bad).slice(0, 40));
  }
});

// ================================================================ where things go

test('staging paths are built from a version and an asset name of ours, and nothing else', () => {
  const p = u.stagingPaths('/data', '0.3.0', 'Sutra-Pro-arm64.dmg');
  assert.equal(norm(p.file), '/data/updates/0.3.0/Sutra-Pro-arm64.dmg');
  assert.equal(norm(p.part), '/data/updates/0.3.0/Sutra-Pro-arm64.dmg.part');
  for (const [version, name] of [['../0.3.0', 'Sutra-Pro-arm64.dmg'], ['0.3.0', '../x.dmg'], ['0.3.0', 'evil.exe'], ['0.3.0/..', 'Sutra-Pro-arm64.dmg'], ['x', 'Sutra-Pro-arm64.dmg']]) {
    assert.throws(() => u.stagingPaths('/data', version, name), /not a staging name/, `${version} ${name}`);
  }
});

test('the app bundle is found from the executable, and only a bundle named Sutra Pro.app', () => {
  assert.equal(u.bundleOf('/Applications/Sutra Pro.app/Contents/MacOS/Sutra Pro'), '/Applications/Sutra Pro.app');
  assert.equal(u.bundleOf('/Users/x y/Apps/Sutra Pro.app/Contents/MacOS/Sutra Pro'), '/Users/x y/Apps/Sutra Pro.app');
  for (const bad of ['/usr/bin/node', '/Applications/Other.app/Contents/MacOS/Sutra Pro', '/Applications/Sutra Pro.app/Contents/MacOS/a/b', '', null, '/Applications/Sutra Pro.app']) {
    assert.equal(u.bundleOf(bad), null, String(bad));
  }
  const paths = u.installPaths('/Applications/Sutra Pro.app');
  assert.deepEqual([paths.newApp, paths.oldApp, paths.badApp], ['/Applications/Sutra Pro.app.new', '/Applications/Sutra Pro.app.old', '/Applications/Sutra Pro.app.bad']);
});

// ================================================================ the download

test('the download follows a redirect to a GitHub host, lands in a part file and counts every byte', async () => {
  const dir = tmp();
  const dest = path.join(dir, 'x.part');
  const get = transport({
    'https://github.com/a/b': { status: 302, headers: { location: 'https://release-assets.githubusercontent.com/blob?sig=1' } },
    'https://release-assets.githubusercontent.com/blob?sig=1': { body: ASSET_BYTES, headers: { 'content-length': String(ASSET_BYTES.length) } },
  });
  const done = await u.downloadTo({ get, url: 'https://github.com/a/b', dest, expectBytes: ASSET_BYTES.length });
  assert.equal(done.bytes, ASSET_BYTES.length);
  assert.deepEqual(fs.readFileSync(dest), ASSET_BYTES);
  assert.deepEqual(get.seen, ['https://github.com/a/b', 'https://release-assets.githubusercontent.com/blob?sig=1']);
});

test('a redirect to another host, to http, or in a loop is refused, and nothing is left behind', async () => {
  const dir = tmp();
  for (const [name, location] of [['elsewhere', 'https://evil.example/x'], ['plain http', 'http://github.com/x'], ['userinfo', 'https://github.com@evil.example/x'], ['not a url', 'http://']]) {
    const dest = path.join(dir, `${name}.part`);
    const get = transport({ 'https://github.com/a': { status: 302, headers: { location } } });
    await assert.rejects(u.downloadTo({ get, url: 'https://github.com/a', dest }), /not GitHub|could not be read/, name);
    assert.equal(fs.existsSync(dest), false);
    assert.equal(get.seen.length, 1, 'the other host is never asked');
  }
  const loop = transport({ 'https://github.com/a': { status: 302, headers: { location: '/a' } } });
  await assert.rejects(u.downloadTo({ get: loop, url: 'https://github.com/a', dest: path.join(dir, 'loop.part') }), /too many times/);
  assert.equal(loop.seen.length, u.MAX_DOWNLOAD_BYTES > 0 ? 6 : 0, 'five redirects are followed, the sixth is refused');
  const missing = transport({ 'https://github.com/a': { status: 404, body: 'no' } });
  await assert.rejects(u.downloadTo({ get: missing, url: 'https://github.com/a', dest: path.join(dir, 'm.part') }), /answered 404/);
  const first = transport({});
  await assert.rejects(u.downloadTo({ get: first, url: 'https://evil.example/a', dest: path.join(dir, 'e.part') }), /not GitHub/);
  assert.equal(first.seen.length, 0, 'a first address on another host is not even asked');
});

test('a download larger than promised, or cut short, is deleted', async () => {
  const dir = tmp();
  const big = transport({ 'https://github.com/a': { body: Buffer.alloc(100, 1) } });
  const dest = path.join(dir, 'big.part');
  await assert.rejects(u.downloadTo({ get: big, url: 'https://github.com/a', dest, expectBytes: 50 }), /larger than it should be/);
  assert.equal(fs.existsSync(dest), false, 'the part file is removed');
  const announced = transport({ 'https://github.com/a': { body: Buffer.alloc(10), headers: { 'content-length': '999999' } } });
  await assert.rejects(u.downloadTo({ get: announced, url: 'https://github.com/a', dest: path.join(dir, 'a.part'), expectBytes: 50 }), /larger than it should be/);
  const short = transport({ 'https://github.com/a': { body: Buffer.alloc(10) } });
  await assert.rejects(u.downloadTo({ get: short, url: 'https://github.com/a', dest: path.join(dir, 's.part'), expectBytes: 50 }), /ended early/);
  assert.equal(fs.existsSync(path.join(dir, 's.part')), false);
  const capped = transport({ 'https://github.com/a': { body: Buffer.alloc(100) } });
  await assert.rejects(u.downloadTo({ get: capped, url: 'https://github.com/a', dest: path.join(dir, 'c.part'), maxBytes: 10 }), /larger than it should be/, 'the cap holds with no promised size too');
  assert.equal(u.MAX_DOWNLOAD_BYTES, 1024 ** 3, 'one GiB');
  await assert.rejects(u.fetchSmall(transport({ 'https://github.com/a': { body: Buffer.alloc(9000) } }), 'https://github.com/a'), /larger than expected/);
});

// ================================================================ the commands

test('the macOS swap script is a constant: nothing is interpolated, every path comes in as an argument and is quoted', () => {
  const text = u.macSwapScript();
  assert.equal(text, u.macSwapScript(), 'the same text every time');
  assert.equal(u.macSwapScript.length, 0, 'it takes no argument, so nothing can be put into it');
  assert.ok(text.startsWith('#!/bin/sh\n'));
  assert.equal(text.includes('${'), false, 'no parameter expansion that could carry text');
  for (const name of ['app', 'new', 'old', 'bad', 'data', 'log', 'pid', 'limit', 'spid', 'port', 'p', 'c']) {
    assert.deepEqual(unquotedUses(text, name), [], `$${name} is always inside double quotes`);
  }
  assert.ok(text.includes('"$app.new"') && text.includes('"$app.old"') && text.includes('"$app.bad"'), 'only the three neighbours of the installed app are ever removed');
  assert.ok(text.includes('Sutra Pro.app'), 'it refuses anything that is not named Sutra Pro.app');
  assert.ok(text.includes('/api/health'), 'the old app goes only after the new one answered');
  assert.equal(/\beval\b|`/.test(text), false);
  assert.ok(text.includes('pwd -P'), 'the new app is found by the path the system resolved too (a link in the folder shows the real path in ps)');
  assert.ok(text.indexOf('rm -rf "$old"\n    say "the new app answered') > text.indexOf('healthy'), 'the old app is removed only inside the healthy branch');
});

test('the macOS swap script parses as a shell script', { skip: process.platform === 'win32' && 'no /bin/sh here' }, () => {
  const dir = tmp();
  const script = path.join(dir, 'apply-update.sh');
  fs.writeFileSync(script, u.macSwapScript(), { mode: 0o700 });
  const checked = childProcess.spawnSync('/bin/sh', ['-n', script], { encoding: 'utf8' });
  assert.equal(checked.status, 0, checked.stderr);
});

test('the helper gets each path as one argument, spaces and all, and a made-up path never reaches the script text', () => {
  const args = u.macHelperArgs({
    script: '/Users/a b/.sutra-pro/updates/apply-update.sh', pid: 4242, app: '/Applications/My Apps/Sutra Pro.app', newApp: '/Applications/My Apps/Sutra Pro.app.new',
    oldApp: '/Applications/My Apps/Sutra Pro.app.old', badApp: '/Applications/My Apps/Sutra Pro.app.bad', dataDir: '/Users/a b/.sutra-pro', logFile: '/Users/a b/.sutra-pro/logs/desktop.log',
  });
  assert.deepEqual(args, ['/Users/a b/.sutra-pro/updates/apply-update.sh', '4242', '/Applications/My Apps/Sutra Pro.app', '/Applications/My Apps/Sutra Pro.app.new',
    '/Applications/My Apps/Sutra Pro.app.old', '/Applications/My Apps/Sutra Pro.app.bad', '/Users/a b/.sutra-pro', '/Users/a b/.sutra-pro/logs/desktop.log', '90']);
  for (const arg of args.filter((a) => a.includes('/'))) assert.equal(u.macSwapScript().includes(arg), false, arg);
});

test('every macOS command is a file and an argument list, the mount is read-only and private', () => {
  assert.deepEqual(u.macAttachArgs('/d/x.dmg', '/m'), ['attach', '-nobrowse', '-readonly', '-noverify', '-noautoopen', '-mountpoint', '/m', '/d/x.dmg']);
  assert.deepEqual(u.macDetachArgs('/m', false), ['detach', '/m']);
  assert.deepEqual(u.macDetachArgs('/m', true), ['detach', '/m', '-force']);
  assert.deepEqual(u.codesignVerifyArgs('/a'), ['--verify', '--deep', '--strict', '/a']);
  assert.deepEqual(u.spctlArgs('/a'), ['--assess', '--type', 'execute', '/a']);
  assert.deepEqual(u.dittoArgs('/a', '/b'), ['/a', '/b']);
});

test('the Windows installer is run with the real switches and the signature is read by a constant PowerShell script', () => {
  assert.deepEqual(u.winInstallerArgs(), ['/SILENT', '/CLOSEAPPLICATIONS', '/RESTARTAPPLICATIONS', '/NORESTART', '/SP-', '/SutraRelaunch=1']);
  const command = u.winSignatureCommand({ SystemRoot: 'C:\\Windows' });
  assert.equal(command.file, 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe');
  assert.deepEqual(command.args.slice(0, 3), ['-NoProfile', '-NonInteractive', '-Command']);
  assert.equal(command.args[3], u.WIN_SIGNATURE_SCRIPT);
  assert.ok(command.args[3].includes('$env:SUTRA_PRO_VERIFY_PATH') && command.args[3].includes('-LiteralPath'), 'the path comes through the environment, not the command line');
  assert.equal(command.envName, 'SUTRA_PRO_VERIFY_PATH');
  assert.equal(u.winSignatureCommand({}).file, 'powershell.exe');
  assert.deepEqual(u.parseWinSignature('{"status":"Valid","subject":"CN=Sutra"}\r\n'), { valid: true, subject: 'CN=Sutra' });
  assert.equal(u.parseWinSignature('{"status":"NotSigned","subject":""}').valid, false);
  assert.equal(u.parseWinSignature('{"status":"Valid","subject":""}').valid, false, 'a valid signature with no publisher proves nothing');
  assert.equal(u.parseWinSignature('garbage').valid, false);
});

test('the signature display of codesign is read for the team, and ad hoc is told from a developer id', () => {
  const dev = 'Identifier=os.sutra.pro\nFormat=app bundle\nAuthority=Developer ID Application: X (ABCDE12345)\nTeamIdentifier=ABCDE12345\n';
  assert.deepEqual(u.parseCodesignDisplay(dev), { identifier: 'os.sutra.pro', teamId: 'ABCDE12345', adhoc: false });
  const adhoc = 'Identifier=os.sutra.pro\nCodeDirectory v=20400 size=293 flags=0x2(adhoc) hashes=3+3\nSignature=adhoc\nTeamIdentifier=not set\n';
  assert.deepEqual(u.parseCodesignDisplay(adhoc), { identifier: 'os.sutra.pro', teamId: null, adhoc: true });
  assert.equal(u.parseCodesignDisplay('TeamIdentifier=short').teamId, null);
});

/* `codesign -dv` prints text the SIGNER chose (the signing identifier, the executable's file name) on lines of its own, before and after the real
   `TeamIdentifier=` line. A signer who puts a newline and `TeamIdentifier=<someone else's id>` in one of them must not be read as that team. */
test('a codesign display that names the team twice names no team at all', () => {
  const real = 'TeamIdentifier=ZZZZZ99999\n';
  const forged = (first, second) => `Executable=/m/Sutra Pro.app/Contents/MacOS/run\nIdentifier=x${first}\nFormat=app bundle\nAuthority=Developer ID Application: Eve (ZZZZZ99999)\n${real}Sealed Resources version=2${second}\n`;
  for (const [name, text] of [
    ['a line before the real one', forged('\nTeamIdentifier=ABCDE12345', '')],
    ['a line after the real one', forged('', '\nTeamIdentifier=ABCDE12345')],
    ['a carriage return', forged('\rTeamIdentifier=ABCDE12345', '')],
    ['a line separator', forged('\u2028TeamIdentifier=ABCDE12345', '')],
    ['the same id twice', forged('\nTeamIdentifier=ZZZZZ99999', '')],
  ]) {
    assert.equal(u.parseCodesignDisplay(text).teamId, null, name);
  }
  assert.equal(u.parseCodesignDisplay(forged('', '')).teamId, 'ZZZZZ99999', 'one honest line is still read');
  const adhocForged = 'Identifier=x\nTeamIdentifier=ABCDE12345\nSignature=adhoc\nTeamIdentifier=not set\n';
  assert.equal(u.parseCodesignDisplay(adhocForged).teamId, null, 'an ad hoc seal cannot borrow a team through its identifier');
});

test('an app whose signing identifier forges the running app\'s team is refused, and nothing is installed', async () => {
  const hostile = 'Executable=/m/Sutra Pro.app/Contents/MacOS/run\nIdentifier=x\nTeamIdentifier=ABCDE12345\nFormat=app bundle\nSignature=Developer ID\nTeamIdentifier=ZZZZZ99999\n';
  const w = harness({ choices: [0], mac: { display: hostile } });
  assert.equal((await w.updater.checkNow({ manual: false })).state, 'failed');
  assert.equal(w.asked.length, 0, 'no dialog offers it');
  assert.equal(w.spawned.length, 0);
  assert.ok(!fs.existsSync(path.join(w.data, 'updates', VERSION)), 'what failed to verify is deleted');
  assert.match(w.reports.at(-1).message, /not signed by the same developer/);
});

test('the real codesign: a signing identifier with a newline and a forged team line is not read as that team', { skip: process.platform !== 'darwin' && 'codesign is a macOS program' }, () => {
  const dir = tmp();
  const app = path.join(dir, 'Sutra Pro.app');
  fs.mkdirSync(path.join(app, 'Contents', 'MacOS'), { recursive: true });
  fs.writeFileSync(path.join(app, 'Contents', 'Info.plist'), '<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>CFBundleExecutable</key><string>run</string>'
    + '<key>CFBundleIdentifier</key><string>os.sutra.pro</string><key>CFBundlePackageType</key><string>APPL</string></dict></plist>');
  fs.writeFileSync(path.join(app, 'Contents', 'MacOS', 'run'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  childProcess.execFileSync('/usr/bin/codesign', ['--force', '--sign', '-', '--identifier', 'x\nTeamIdentifier=ABCDE12345', app], { stdio: 'ignore' });
  const shown = childProcess.spawnSync('/usr/bin/codesign', ['-dv', '--verbose=2', app], { encoding: 'utf8' });
  assert.ok(/^TeamIdentifier=ABCDE12345$/m.test(shown.stderr), 'this codesign prints the identifier raw, so the forged line is really in its output');
  assert.equal(u.parseCodesignDisplay(`${shown.stderr}\n${shown.stdout}`).teamId, null);
});

test('a file is hashed through one open handle, and a missing one is an error', async () => {
  const dir = tmp();
  const file = path.join(dir, 'a.bin');
  fs.writeFileSync(file, ASSET_BYTES);
  assert.deepEqual(await u.hashFile(file), { sha256: sha(ASSET_BYTES), size: ASSET_BYTES.length });
  await assert.rejects(u.hashFile(path.join(dir, 'none')));
});

test('a staged file that is a link is refused, not followed to what it points at', { skip: process.platform === 'win32' && 'links need a privilege here' }, async () => {
  const dir = tmp();
  const real = path.join(dir, 'real.bin');
  const link = path.join(dir, 'link.bin');
  fs.writeFileSync(real, ASSET_BYTES);
  fs.symlinkSync(real, link);
  await assert.rejects(u.hashFile(link), (error) => error.code === 'ELOOP' || error.code === 'EMLINK' || error instanceof u.UpdateError);
  const w = harness({ choices: [0] });                                         // a staged download that was swapped for a link to a file with the same bytes
  fs.mkdirSync(path.dirname(w.staged), { recursive: true });
  fs.symlinkSync(real, w.staged);
  fs.writeFileSync(`${w.staged}.sha256`, `${sha(ASSET_BYTES)}  ${path.basename(w.staged)}\n`);
  assert.equal((await w.updater.checkNow({ manual: true })).state, 'restarting');
  assert.ok(w.logs.some((line) => /no longer checks out/.test(line)), 'the linked file was thrown away');
  assert.equal(fs.lstatSync(w.staged).isSymbolicLink(), false, 'and a fresh download took its place');
});

test('only the newest two staged versions are kept', () => {
  const root = tmp();
  for (const v of ['0.2.1', '0.2.2', '0.3.0', '0.10.0', '0.9.0']) fs.mkdirSync(path.join(root, v));
  fs.writeFileSync(path.join(root, 'apply-update.sh'), 'x');
  fs.mkdirSync(path.join(root, 'not-a-version'));
  const gone = u.pruneStaged(root);
  assert.deepEqual(gone.sort(), ['0.2.1', '0.2.2', '0.3.0']);
  assert.deepEqual(fs.readdirSync(root).sort(), ['0.10.0', '0.9.0', 'apply-update.sh', 'not-a-version']);
  assert.deepEqual(u.pruneStaged(root, { keep: 1, protect: ['0.9.0'] }), []);
  assert.deepEqual(u.pruneStaged(path.join(root, 'none')), []);
});

// ================================================================ macOS, the whole flow through fakes

test('macOS: a newer signed app is downloaded, verified, offered, and Restart Now stops the app first and starts the helper only when it has quit', async () => {
  const w = harness({ choices: [0] });
  const result = await w.updater.checkNow({ manual: false });
  assert.equal(result.state, 'restarting');
  assert.deepEqual(w.planCalls, [{ auto: true, platform: 'darwin', arch: 'arm64' }]);
  assert.equal(w.asked.length, 1);
  assert.equal(w.asked[0].message, 'Sutra Pro 0.3.0 is ready.');
  assert.deepEqual(w.asked[0].buttons, ['Restart Now', 'Install on Quit', 'Later']);
  assert.equal(w.quits, 1, 'the app quits through its own path');
  assert.equal(w.spawned.length, 0, 'nothing is swapped before the quit path has run');
  assert.deepEqual(fs.readFileSync(w.staged), ASSET_BYTES);
  assert.equal(fs.existsSync(`${w.bundle}.new`), true, 'the verified copy waits beside the installed app');
  assert.equal(w.updater.pending(), true);
  assert.equal(await w.updater.applyOnQuit(), true);
  assert.equal(w.spawned.length, 1);
  const [{ file, args }] = w.spawned;
  assert.equal(file, '/bin/sh');
  assert.deepEqual(args.slice(1), ['4242', w.bundle, `${w.bundle}.new`, `${w.bundle}.old`, `${w.bundle}.bad`, w.data, path.join(w.data, 'logs', 'desktop.log'), '90']);
  const script = path.join(w.data, 'updates', 'apply-update.sh');
  assert.equal(args[0], script);
  assert.equal(fs.readFileSync(script, 'utf8'), u.macSwapScript());
  if (process.platform !== 'win32') assert.equal(fs.statSync(script).mode & 0o777, 0o700);
  assert.deepEqual(w.reports.map((r) => r.state), ['downloading', 'ready', 'installing']);
  assert.ok(w.logs.some((line) => line.includes('0.3.0 is downloaded and verified')));
  const ran = w.runs.map((r) => `${path.basename(r.file)} ${r.args[0]}`);
  for (const wanted of ['hdiutil attach', 'codesign --verify', 'spctl --assess', 'ditto', 'hdiutil detach']) assert.ok(ran.some((line) => line.startsWith(wanted)) || ran.some((line) => line.startsWith(wanted.split(' ')[0])), wanted);
  assert.equal(w.runs.filter((r) => r.args[0] === 'attach').every((r) => r.args.includes('-readonly') && r.args.includes('-nobrowse')), true);
});

test('macOS: Install on Quit prepares now, quits nothing, and starts the helper when the app quits', async () => {
  const w = harness({ choices: [1] });
  assert.equal((await w.updater.checkNow()).state, 'on_quit');
  assert.equal(w.quits, 0);
  assert.equal(w.updater.pending(), true);
  assert.equal(w.spawned.length, 0);
  assert.equal(await w.updater.applyOnQuit(), true);
  assert.equal(w.spawned.length, 1);
});

test('macOS: Later installs nothing now and nothing at quit, and is not asked again in this session', async () => {
  const w = harness({ choices: [2, 0] });
  assert.equal((await w.updater.checkNow()).state, 'later');
  assert.equal(w.updater.pending(), false);
  assert.equal(await w.updater.applyOnQuit(), false);
  assert.equal(w.spawned.length, 0);
  assert.equal(fs.existsSync(`${w.bundle}.new`), false, 'nothing was copied next to the installed app');
  assert.equal((await w.updater.checkNow()).state, 'ready', 'the 6-hour check does not nag');
  assert.equal(w.asked.length, 1);
  assert.equal(fs.existsSync(w.staged), true, 'the verified download stays for the next launch');
  assert.equal((await w.updater.checkNow({ manual: true })).state, 'restarting', 'a menu click asks again');
  assert.equal(w.asked.length, 2);
});

test('macOS: a checksum that does not match deletes the download and installs nothing', async () => {
  const w = harness({ files: { [`${u.downloadUrl(VERSION, 'Sutra-Pro-arm64.dmg')}.sha256`]: { body: `${'0'.repeat(64)}  Sutra-Pro-arm64.dmg\n` } } });
  const result = await w.updater.checkNow({ manual: true });
  assert.equal(result.state, 'failed');
  assert.equal(fs.existsSync(path.join(w.data, 'updates', VERSION)), false, 'the staged folder is gone');
  assert.equal(w.asked.length, 0, 'the owner is never offered it');
  assert.equal(w.spawned.length, 0);
  assert.equal(w.runs.length === 0 || w.runs.every((r) => r.args[0] === '-dv' || r.args[0] === '-extract'), true, 'nothing was even mounted');
  assert.equal(w.reports.at(-1).state, 'failed');
  assert.match(w.reports.at(-1).message, /did not match its published checksum, so it was deleted and nothing was installed/);
  assert.match(w.infos[0].detail, /nothing was installed/);
  assert.ok(w.logs.some((line) => line.includes('was not used')));
  assert.equal(await w.updater.applyOnQuit(), false);
});

test('macOS: a different Team Identifier, bundle id, a version that is not newer, a failing seal or Gatekeeper each stop the update', async () => {
  const cases = {
    'team': { teamId: 'ZZZZZ99999' }, 'bundle id': { bundleId: 'os.other.app' }, 'same version': { version: '0.2.0' }, 'older version': { version: '0.1.0' },
    'a different version than announced': { version: '0.9.0' }, 'seal': { verify: 1 }, 'gatekeeper': { spctl: 3 }, 'no team at all': { teamId: 'not set' },
    'a file where the app should be': { apps: 'file' }, 'another app, not this one': { apps: 'other' }, 'no app in the image': { apps: 0 }, 'the image will not open': { attach: 1 },
  };
  for (const [name, mac] of Object.entries(cases)) {
    const w = harness({ mac });
    const result = await w.updater.checkNow({ manual: true });
    assert.equal(result.state, 'failed', name);
    assert.equal(fs.existsSync(path.join(w.data, 'updates', VERSION)), false, `${name}: deleted`);
    assert.equal(w.asked.length, 0, name);
    assert.equal(w.spawned.length, 0, name);
    assert.equal(fs.existsSync(`${w.bundle}.new`), false, name);
    const attached = w.runs.filter((r) => r.args[0] === 'attach').length;
    const detached = w.runs.filter((r) => r.args[0] === 'detach').length;
    assert.equal(detached >= (name === 'the image will not open' ? 0 : 1) && (attached === 0 || name === 'the image will not open' || detached >= attached), true, `${name}: the image is always unmounted`);
  }
});

test('a download that keeps failing its checks is not fetched again and again by the timer: three tries, then only the owner\'s own menu click', async () => {
  const w = harness({ mac: { teamId: 'ZZZZZ99999' } });                       // every download fails the same-developer check
  const downloads = () => w.get.seen.filter((url) => url.endsWith('.dmg')).length;
  for (let tick = 0; tick < 6; tick += 1) assert.equal((await w.updater.checkNow({ manual: false })).state, 'failed');
  assert.equal(downloads(), 3, 'the timer gave up after three downloads');
  assert.ok(w.logs.some((line) => /not trying again/.test(line)));
  assert.match(w.reports.at(-1).message, /not signed by the same developer/);
  assert.equal(w.planCalls.length, 6, 'the check itself is still asked every time: it is one small request');
  assert.equal((await w.updater.checkNow({ manual: true })).state, 'failed');
  assert.equal(downloads(), 4, 'the owner\'s own click tries again');
});

test('a failed download of one version does not hold back the next version', async () => {
  const w = harness({ mac: { teamId: 'ZZZZZ99999' } });
  for (let tick = 0; tick < 4; tick += 1) await w.updater.checkNow({ manual: false });
  assert.equal(w.get.seen.filter((url) => url.endsWith('.dmg')).length, 3);
  const next = '0.3.1';
  w.answer = answerFor({ latest: next });
  const asset = u.assetFor('darwin', 'arm64');
  const url = u.downloadUrl(next, asset);
  w.get.routes[url] = { body: ASSET_BYTES, headers: { 'content-length': String(ASSET_BYTES.length) } };
  w.get.routes[`${url}.sha256`] = { body: `${sha(ASSET_BYTES)}  ${asset}\n` };
  await w.updater.checkNow({ manual: false });
  assert.ok(w.get.seen.includes(url), 'the newer version is downloaded');
});

test('macOS: a folder the owner cannot write to is not elevated: the verified app is revealed and the owner is told where to drag it', async () => {
  const w = harness({ choices: [0], writable: false });
  const result = await w.updater.checkNow();
  assert.equal(result.state, 'not_installed');
  assert.equal(w.quits, 0);
  assert.equal(w.updater.pending(), false);
  assert.equal(w.revealed.length, 1);
  assert.equal(path.basename(w.revealed[0]), 'Sutra Pro.app');
  assert.ok(norm(w.revealed[0]).includes('/updates/0.3.0/'), 'the verified copy lives in the staging folder');
  assert.match(w.infos[0].detail, /not writable by you/);
  assert.match(w.infos[0].detail, /Drag the Sutra Pro that just opened/);
  assert.equal(w.infos[0].detail, `Sutra Pro 0.3.0 was downloaded and checked, but ${w.installDir} is not writable by you, so it was not installed. `
    + 'Drag the Sutra Pro that just opened in Finder into that folder yourself.', 'an ordinary folder is named, and is the one to drag into');
  assert.equal(w.spawned.length, 0);
  assert.equal(fs.existsSync(`${w.bundle}.new`), false);
});

// ================================================================ a copy that runs from its disk image (D580; the old app's issues 149 and 150)

const DMG_APP = '/Volumes/Sutra Pro 0.2.0/Sutra Pro.app';
const TEMP_APP = '/private/var/folders/zz/zyxvpxvq6csfxvn_n0000000000000/T/AppTranslocation/6F1B2C3D-4E5F-4A6B-8C7D-9E0F1A2B3C4D/d/Sutra Pro.app';
const DRAG = 'Drag Sutra Pro to the Applications folder, then open it from there.';
const DMG_WHY = `This copy runs from its disk image, which is read-only, so it cannot update itself. ${DRAG}`;
const TEMP_WHY = `This copy runs from a temporary read-only place that macOS made for it, so it cannot update itself. ${DRAG}`;

test('where a Mac app runs from: the disk image and the temporary copy macOS makes are not installs; an external drive that can be written is; only a volume asks about writing', () => {
  const asked = [];
  const rows = [
    ['the disk image of the download', DMG_APP, false, 'disk-image'],
    ['a second mount of the same image', '/Volumes/Sutra Pro 0.2.0 1/Sutra Pro.app', false, 'disk-image'],
    ['a drive that is mounted read-only', '/Volumes/Work/Apps/Sutra Pro.app', false, 'disk-image'],
    ['an external drive the owner can write to', '/Volumes/Work/Apps/Sutra Pro.app', true, 'installed'],
    ['the temporary copy macOS makes of a quarantined app, written or not', TEMP_APP, true, 'translocated'],
    ['Applications, when this user cannot write there (a folder to drag into, told by the unwritable dialog)', '/Applications/Sutra Pro.app', false, 'installed'],
    ['an app in the home folder', '/Users/someone/Applications/Sutra Pro.app', false, 'installed'],
    ['a folder that is merely named like a volume', '/Users/someone/Volumes/Work/Sutra Pro.app', false, 'installed'],
    ['a folder named like the temporary place, with no id in it', '/tmp/AppTranslocation/not-an-id/d/Sutra Pro.app', false, 'installed'],
  ];
  for (const [name, bundle, writable, wanted] of rows) {
    asked.length = 0;
    assert.equal(u.placeOf(bundle, { isWritable: (dir) => { asked.push(dir); return writable; }, realpath: (target) => target }), wanted, name);
    const volume = bundle.startsWith('/Volumes/');
    assert.deepEqual(asked, volume ? [path.dirname(bundle)] : [], `${name}: the system is asked about writing only for a volume, and about the folder beside the app`);
  }
  assert.equal(u.pathKind('/Volumes/Sutra Pro 0.2.0'), 'volume', 'a folder of a volume');
  assert.equal(u.pathKind('\\Volumes\\Sutra Pro 0.2.0\\Sutra Pro.app'), 'volume', 'the same path spelled the Windows way');
  assert.equal(u.pathKind('/Applications'), null);
  assert.equal(u.pathKind(undefined), null);
});

test('a link is followed first: the boot volume is /Volumes/Macintosh HD, and an install reached through it is an install, not a disk image', () => {
  const resolved = [];
  const place = u.placeOf('/Volumes/Macintosh HD/Applications/Sutra Pro.app', {
    isWritable: () => false, realpath: (target) => { resolved.push(target); return '/Applications/Sutra Pro.app'; },
  });
  assert.equal(place, 'installed');
  assert.deepEqual(resolved, ['/Volumes/Macintosh HD/Applications/Sutra Pro.app']);
  assert.equal(u.placeOf(DMG_APP, { isWritable: () => false, realpath: () => TEMP_APP }), 'translocated', 'and what it leads to is what is judged');
  assert.equal(u.placeOf(DMG_APP, { isWritable: () => false }), 'disk-image', 'with the system\'s own lookup, a path that is not there is judged as it is written, not refused');
});

test('a copy on its disk image downloads nothing, runs nothing and says where to drag it, once from the timer and again whenever the owner asks (issue 149)', async () => {
  const w = harness({ at: DMG_APP, writable: false, choices: [0] });
  const first = await w.updater.checkNow({ manual: false });
  assert.equal(first.state, 'tell_only');
  assert.deepEqual(w.writableAsked, ['/Volumes/Sutra Pro 0.2.0'], 'the folder beside the app is the one asked about');
  assert.deepEqual(w.planCalls, [{ auto: true, platform: 'darwin', arch: 'arm64' }], 'the one small question to the server is still asked');
  assert.equal(w.get.seen.length, 0, 'nothing is downloaded');
  assert.deepEqual(w.runs, [], 'no program runs: nothing is mounted, copied or verified');
  assert.equal(fs.existsSync(path.join(w.data, 'updates')), false, 'nothing is staged');
  assert.equal(w.asked.length, 0, 'no Restart Now question: there is nothing to restart into');
  assert.deepEqual(w.infos, [{ message: 'Sutra Pro 0.3.0 is out.', detail: DMG_WHY }]);
  assert.deepEqual(w.reports, [{ state: 'tell_only', version: '0.3.0', message: `Sutra Pro 0.3.0 is out. ${DMG_WHY}` }]);
  assert.equal(w.quits, 0);
  assert.equal(w.spawned.length, 0);
  assert.equal(w.updater.pending(), false);
  assert.equal(await w.updater.applyOnQuit(), false);
  assert.deepEqual(w.opened, [], 'it does not send the owner to the release page to download what they already have');
  assert.equal((await w.updater.checkNow({ manual: false })).state, 'tell_only');
  assert.equal(w.infos.length, 1, 'the six-hour check does not say it again');
  assert.equal(w.reports.length, 2, 'but Settings, About still shows it');
  assert.equal((await w.updater.checkNow({ manual: true })).state, 'tell_only');
  assert.equal(w.infos.length, 2, 'a menu click says it again');
  assert.equal(w.get.seen.length, 0);
});

test('the temporary read-only place macOS makes says the same, and needs no question about writing', async () => {
  const w = harness({ at: TEMP_APP, writable: true });
  assert.equal((await w.updater.checkNow({ manual: true })).state, 'tell_only');
  assert.deepEqual(w.writableAsked, [], 'the path alone says it');
  assert.deepEqual(w.infos, [{ message: 'Sutra Pro 0.3.0 is out.', detail: TEMP_WHY }]);
  assert.equal(w.get.seen.length, 0);
  assert.deepEqual(w.runs, []);
});

test('at launch a copy on its disk image says so once in Settings, About and in one dialog; the timer then stays quiet, and an installed copy says nothing (issue 149)', async () => {
  const w = harness({ at: DMG_APP, writable: false });
  assert.equal(await w.updater.announce(), false);
  assert.deepEqual(w.installs, [{ can: false, why: DMG_WHY }]);
  assert.deepEqual(w.infos, [{ message: 'Sutra Pro is running from its disk image.', detail: DMG_WHY }]);
  assert.equal(w.get.seen.length, 0);
  assert.deepEqual(w.runs, []);
  assert.equal((await w.updater.checkNow({ manual: false })).state, 'tell_only');
  assert.equal(w.infos.length, 1, 'the dialog of the start counts: the timer does not ask again');
  assert.equal(w.reports.length, 1);
  assert.equal(await w.updater.announce(), false);
  assert.equal(w.infos.length, 1, 'and a second announcement of the same launch does not either');

  const temp = harness({ at: TEMP_APP, writable: false });
  await temp.updater.announce();
  assert.deepEqual(temp.infos, [{ message: 'macOS is running Sutra Pro from a temporary place.', detail: TEMP_WHY }]);

  const installed = harness();
  assert.equal(await installed.updater.announce(), true);
  assert.deepEqual(installed.infos, [], 'an installed copy has nothing to say');
  const tells = harness({ mac: { runningTeam: 'not set' } });
  assert.equal(await tells.updater.announce(), false);
  assert.deepEqual(tells.infos, [], 'a copy that only tells keeps its words in Settings: no dialog at the start');
});

test('an app on an external drive that can be written to is an install: it updates in place as before', async () => {
  const w = harness({ at: '/Volumes/Work/Sutra Pro.app', writable: true, choices: [2] });
  assert.equal(await w.updater.announce(), true);
  assert.deepEqual(w.installs, [{ can: true, why: '' }]);
  assert.deepEqual(w.infos, []);
  assert.equal((await w.updater.checkNow()).state, 'later');
  assert.equal(w.asked[0].message, 'Sutra Pro 0.3.0 is ready.');
  assert.deepEqual(w.asked[0].buttons, ['Restart Now', 'Install on Quit', 'Later']);
  assert.ok(w.get.seen.some((url) => url.endsWith('.dmg')), 'the update is downloaded');
});

test('the words fit what the server keeps of them (240 characters) with the longest version a release can have', async () => {
  const latest = '999999999.999999999.999999999';
  for (const at of [DMG_APP, TEMP_APP]) {
    const w = harness({ at, writable: false, answer: answerFor({ latest }) });
    await w.updater.announce();
    await w.updater.checkNow({ manual: true });
    const said = w.reports.at(-1).message;
    assert.ok(said.length <= 240, `${said.length} characters`);
    assert.ok(said.endsWith(DRAG), 'nothing of it is cut off');
    assert.ok(w.installs[0].why.length <= 240);
  }
});

test('the dialog for a folder the owner cannot write to never tells them to drag the app into a disk image (issue 150)', () => {
  const said = u.unwritableSentence('0.3.0', '/Volumes/Sutra Pro 0.2.0');
  assert.equal(said, 'Sutra Pro 0.3.0 was downloaded and checked, but this copy runs from a place that cannot be changed, so it was not installed. '
    + 'Drag the Sutra Pro that just opened in Finder into the Applications folder yourself.');
  assert.equal(said.includes('Sutra Pro 0.2.0'), false, 'it does not name the image');
  assert.equal(said.includes('into that folder'), false);
  assert.match(u.unwritableSentence('0.3.0', '/private/var/folders/zz/yy/T/AppTranslocation/6F1B2C3D-4E5F-4A6B-8C7D-9E0F1A2B3C4D/d'), /into the Applications folder yourself\.$/);
  assert.equal(u.unwritableSentence('0.3.0', '/Applications'), 'Sutra Pro 0.3.0 was downloaded and checked, but /Applications is not writable by you, so it was not installed. '
    + 'Drag the Sutra Pro that just opened in Finder into that folder yourself.', 'a real folder keeps its sentence');
});

test('even when the folder only turns unwritable after the check (a volume that went read-only), the dialog drags the app to Applications, not into the volume', async () => {
  const w = harness({ at: '/Volumes/Work/Sutra Pro.app', writable: (dir, nth) => nth === 1, choices: [0] });
  assert.equal((await w.updater.checkNow()).state, 'not_installed');
  assert.deepEqual(w.writableAsked, ['/Volumes/Work', '/Volumes/Work'], 'once to place the app, once when preparing the update');
  assert.equal(w.infos.length, 1);
  assert.equal(w.infos[0].message, 'The update was not installed.');
  assert.equal(w.infos[0].detail, u.unwritableSentence('0.3.0', '/Volumes/Work'));
  assert.equal(w.infos[0].detail.includes('/Volumes'), false);
  assert.match(w.infos[0].detail, /into the Applications folder yourself\.$/);
  assert.equal(w.revealed.length, 1, 'the verified app is still revealed, so the owner can drag it');
  assert.equal(w.quits, 0);
});

test('Windows does not look at where it runs from: an installer per user needs no folder to write to', async () => {
  const w = harness({ platform: 'win32', arch: 'x64', writable: false, choices: [0] });
  assert.equal(await w.updater.announce(), true);
  assert.deepEqual(w.installs, [{ can: true, why: '' }]);
  assert.deepEqual(w.writableAsked, []);
  assert.equal((await w.updater.checkNow()).state, 'restarting');
  assert.deepEqual(w.infos, []);
  assert.deepEqual(w.writableAsked, []);
});

test('macOS: a copy that cannot be made, or one that fails its check after copying, leaves the installed app untouched', async () => {
  const w = harness({ choices: [0], mac: { ditto: 1 } });
  assert.equal((await w.updater.checkNow()).state, 'not_installed');
  assert.equal(w.quits, 0);
  assert.equal(fs.existsSync(`${w.bundle}.new`), false);
  assert.match(w.infos[0].detail, /nothing was changed/);
  assert.equal(fs.existsSync(path.join(w.bundle, 'Contents', 'MacOS')), true, 'the installed app is where it was');
});

/* An earlier `.old` (or `.bad`) that cannot be removed (files the owner may not delete, e.g. an app a device-management tool installed as root) would make
   `mv app app.old` put the app INSIDE it, and a rollback would then put that folder back as the app. Making such a folder needs a user who is not root. */
const NOT_ROOT = process.platform === 'win32' ? 'no POSIX permissions here' : (typeof process.getuid === 'function' && process.getuid() === 0 ? 'root can delete anything' : false);

function undeletable(dir) {
  fs.mkdirSync(path.join(dir, 'sub'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'sub', 'f'), 'x');
  fs.chmodSync(path.join(dir, 'sub'), 0o555);                                  // nothing in it can be unlinked
  return () => fs.chmodSync(path.join(dir, 'sub'), 0o755);
}

test('macOS: an earlier copy beside the app that cannot be removed stops the update before the app quits, and says so', { skip: NOT_ROOT }, async () => {
  const w = harness({ choices: [0] });
  const undo = undeletable(`${w.bundle}.old`);
  try {
    const result = await w.updater.checkNow();
    assert.equal(result.state, 'not_installed');
    assert.equal(w.quits, 0, 'the app is not asked to quit for an update that cannot be applied');
    assert.equal(w.updater.pending(), false);
    assert.match(w.infos[0].detail, /earlier copy/);
    assert.match(w.infos[0].detail, /nothing was changed/);
    assert.equal(fs.existsSync(`${w.bundle}.new`), false);
  } finally {
    undo();
  }
});

test('the swap helper never moves the app into an old copy it could not remove, and the installed app stays as it was', { skip: NOT_ROOT }, () => {
  const root = tmp();
  const app = path.join(root, 'My Apps', 'Sutra Pro.app');
  const data = path.join(root, 'data');
  fs.mkdirSync(path.join(app, 'Contents'), { recursive: true });
  fs.writeFileSync(path.join(app, 'Contents', 'marker'), 'old');
  fs.mkdirSync(path.join(`${app}.new`, 'Contents'), { recursive: true });
  fs.writeFileSync(path.join(`${app}.new`, 'Contents', 'marker'), 'new');
  const undo = undeletable(`${app}.old`);
  const script = path.join(root, 'apply-update.sh');
  fs.writeFileSync(script, u.macSwapScript(), { mode: 0o700 });
  fs.mkdirSync(path.join(data, 'logs'), { recursive: true });
  const gone = childProcess.spawnSync(process.execPath, ['-e', 'process.exit(0)']).pid;                  // a process number that has ended
  try {
    const args = u.macHelperArgs({ script, pid: gone, app, newApp: `${app}.new`, oldApp: `${app}.old`, badApp: `${app}.bad`, dataDir: data, logFile: path.join(data, 'logs', 'desktop.log'), waitSeconds: 1 });
    const ran = childProcess.spawnSync('/bin/sh', args, { encoding: 'utf8', timeout: 60000 });
    assert.equal(ran.status, 1, ran.stderr);
    assert.equal(fs.readFileSync(path.join(app, 'Contents', 'marker'), 'utf8'), 'old', 'the installed app is the one that was there');
    assert.deepEqual(fs.readdirSync(`${app}.old`), ['sub'], 'and nothing was moved into the old copy');
    assert.match(fs.readFileSync(path.join(data, 'logs', 'desktop.log'), 'utf8'), /could not be removed: nothing was changed/);
  } finally {
    undo();
  }
});

test('a copy that cannot tell who signed it (ad hoc, a checkout) only tells, downloads nothing and never installs', async () => {
  for (const [name, options, wanted] of [
    ['ad hoc', { mac: { runningTeam: 'not set' } }, /not signed with a developer certificate/],
    ['a checkout', { packaged: false }, /source checkout/],
  ]) {
    const w = harness({ choices: [0], ...options });
    const result = await w.updater.checkNow({ manual: true });
    assert.equal(result.state, 'tell_only', name);
    assert.equal(w.get.seen.length, 0, `${name}: nothing downloaded`);
    assert.match(w.asked[0].detail, wanted, name);
    assert.deepEqual(w.asked[0].buttons, ['Open the Release Page', 'Later']);
    assert.deepEqual(w.opened, ['https://github.com/sankalpasawa/sutra/releases/tag/sutra-pro-v0.3.0'], name);
    assert.equal(w.reports.at(-1).state, 'tell_only', name);
    assert.match(w.reports.at(-1).message, /Download it from the release page/);
    assert.equal(w.quits, 0);
    assert.equal(w.spawned.length, 0);
    assert.equal(await w.updater.applyOnQuit(), false);
  }
});

test('a version already downloaded and still valid is checked again, not downloaded again', async () => {
  const w = harness({ choices: [2] });
  await w.updater.checkNow();
  const downloads = w.get.seen.length;
  assert.equal(downloads, 2, 'the checksum and the file');
  const again = harness({ choices: [2] });
  fs.cpSync(path.join(w.data, 'updates'), path.join(again.data, 'updates'), { recursive: true });
  const result = await again.updater.checkNow();
  assert.equal(result.state, 'later');
  assert.equal(again.get.seen.length, 0, 'a launch later, the staged file is verified again and offered with no download');
  assert.equal(again.asked.length, 1);
  assert.ok(again.runs.some((r) => r.args[0] === 'attach'), 'and verified again');
});

test('a tampered staged file is deleted and downloaded fresh', async () => {
  const w = harness({ choices: [2] });
  await w.updater.checkNow();
  fs.appendFileSync(w.staged, 'tampered');
  const again = harness({ choices: [2] });
  fs.cpSync(path.join(w.data, 'updates'), path.join(again.data, 'updates'), { recursive: true });
  assert.equal((await again.updater.checkNow()).state, 'later');
  assert.equal(again.get.seen.length, 2, 'fresh download');
  assert.deepEqual(fs.readFileSync(again.staged), ASSET_BYTES);
  assert.ok(again.logs.some((line) => line.includes('no longer checks out')));
});

// ================================================================ Windows, through fakes

test('Windows: a signed installer from the same publisher is offered and, at quit, run detached with the real switches', async () => {
  const w = harness({ platform: 'win32', arch: 'x64', choices: [0] });
  assert.equal((await w.updater.checkNow()).state, 'restarting');
  assert.equal(w.quits, 1);
  assert.equal(w.spawned.length, 0, 'not before the quit path');
  assert.equal(await w.updater.applyOnQuit(), true);
  assert.deepEqual(w.spawned, [{ file: w.staged, args: u.winInstallerArgs() }]);
  assert.equal(path.basename(w.spawned[0].file), 'Sutra-Pro-Setup-x64.exe');
  const checks = w.runs.filter((r) => r.file.endsWith('powershell.exe'));
  assert.ok(checks.length >= 3, 'the running exe, the download, and again just before it is run');
  assert.ok(checks.every((r) => r.args[3] === u.WIN_SIGNATURE_SCRIPT && r.opts.envName === 'SUTRA_PRO_VERIFY_PATH'));
});

test('Windows: another publisher, an invalid signature or a changed file stops the installer', async () => {
  for (const [name, win] of [['publisher', { subject: 'CN=Someone Else' }], ['invalid', { valid: false }]]) {
    const w = harness({ platform: 'win32', arch: 'x64', win });
    assert.equal((await w.updater.checkNow({ manual: true })).state, 'failed', name);
    assert.equal(fs.existsSync(path.join(w.data, 'updates', VERSION)), false, name);
    assert.equal(w.spawned.length, 0, name);
    assert.equal(w.asked.length, 0, name);
  }
  const w = harness({ platform: 'win32', arch: 'x64', choices: [1] });
  await w.updater.checkNow();
  fs.appendFileSync(w.staged, 'changed after it was checked');
  assert.equal(await w.updater.applyOnQuit(), false, 'the file is hashed again before it is run');
  assert.equal(w.spawned.length, 0);
});

test('Windows: an unsigned running app (today\'s builds) only tells', async () => {
  const w = harness({ platform: 'win32', arch: 'x64', win: { runningValid: false } });
  assert.equal((await w.updater.checkNow({ manual: true })).state, 'tell_only');
  assert.equal(w.get.seen.length, 0);
  assert.match(w.asked[0].detail, /not signed with a developer certificate/);
});

// ================================================================ when it asks, and when it does not

test('the timer: a minute after launch, then every six hours, never keeping the app alive, and cleared at quit', async () => {
  const w = harness();
  assert.equal(w.updater.start(), true);
  assert.equal(w.updater.start(), false, 'once');
  const [first] = w.timers.calls;
  assert.equal(first.kind, 'timeout');
  assert.equal(first.ms, 60 * 1000);
  first.fn();
  const every = w.timers.calls.find((c) => c.kind === 'interval');
  assert.equal(every.ms, 6 * 60 * 60 * 1000);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(w.settingCalls, 1, 'the first check read the switch');
  w.updater.stop();
  assert.equal(every.cleared, true, 'the interval is cleared on quit');
  assert.equal(w.updater.start(), false, 'and does not start again');
  assert.deepEqual((await w.updater.checkNow({ manual: true })).state, 'quitting', 'no dialog during the quit');
  const early = harness();
  early.updater.start();
  early.updater.stop();
  assert.equal(early.timers.calls[0].cleared, true, 'a quit before the first check clears the one-shot too');
});

test('no automatic check in offline mode, with the stub connector, in the self-test, unpackaged, or on a computer with no download', async () => {
  const none = [{ SUTRA_OFFLINE: '1' }, { SUTRA_OFFLINE: 'true' }, { SUTRA_CONNECTOR: 'stub' }, { SUTRA_CONNECTOR: 'STUB' }, { SUTRA_PRO_SELFTEST: '1' }];
  for (const env of none) {
    const w = harness({ env });
    assert.equal(w.updater.start(), false, JSON.stringify(env));
    assert.equal(w.timers.calls.length, 0, JSON.stringify(env));
    assert.equal((await w.updater.checkNow({ manual: false })).state, 'skipped', JSON.stringify(env));
    assert.equal(w.planCalls.length, 0, 'no request is made');
    assert.equal(w.settingCalls, 0);
  }
  const unpackaged = harness({ packaged: false });
  assert.equal(unpackaged.updater.start(), false);
  const linux = harness({ platform: 'linux', arch: 'x64' });
  assert.equal(linux.updater.start(), false);
  assert.equal(harness({ env: { SUTRA_OFFLINE: '0' } }).updater.start(), true, 'a false value does not count');
});

test('with the setting off the timer asks nothing; a menu click still asks', async () => {
  const w = harness({ choices: [2] });
  w.setting = false;
  assert.equal((await w.updater.checkNow({ manual: false })).state, 'skipped');
  assert.equal(w.settingCalls, 1);
  assert.equal(w.planCalls.length, 0, 'no request to the server, so none to GitHub');
  assert.ok(w.logs.some((line) => line.includes('switched off')));
  assert.equal((await w.updater.checkNow({ manual: true })).state, 'later');
  assert.deepEqual(w.planCalls, [{ auto: false, platform: 'darwin', arch: 'arm64' }]);
});

test('a menu click says so offline and when the server declines, and the timer stays silent', async () => {
  const w = harness({ env: { SUTRA_OFFLINE: '1' } });
  assert.equal((await w.updater.checkNow({ manual: true })).state, 'offline');
  assert.match(w.infos[0].message, /not available offline/);
  assert.equal(w.planCalls.length, 0);
  for (const code of ['offline', 'update_off']) {
    const declined = harness();
    declined.planError = Object.assign(new Error('refused'), { code });
    assert.equal((await declined.updater.checkNow({ manual: false })).state, 'skipped', code);
    assert.equal(declined.infos.length, 0, 'no dialog from the timer');
  }
});

test('up to date, a failed question and a hostile answer', async () => {
  const w = harness({ answer: { ...answerFor(), newer: false } });
  assert.equal((await w.updater.checkNow({ manual: true })).state, 'current');
  assert.equal(w.infos[0].message, 'You are up to date.');
  assert.equal((await w.updater.checkNow({ manual: false })).state, 'current');
  assert.equal(w.infos.length, 1, 'the timer says nothing when there is nothing to say');
  const failing = harness();
  failing.planError = new Error('connect ECONNREFUSED');
  assert.equal((await failing.updater.checkNow({ manual: true })).state, 'error');
  assert.match(failing.infos[0].detail, /ECONNREFUSED/);
  const hostile = harness({ answer: answerFor({ asset: { ...answerFor().asset, url: 'https://evil.example/x' } }) });
  assert.equal((await hostile.updater.checkNow({ manual: true })).state, 'error');
  assert.equal(hostile.get.seen.length, 0, 'the other host is never asked');
  assert.equal(hostile.runs.length, 0);
});

test('a second check while one runs is not started', async () => {
  const w = harness({ choices: [2] });
  const [a, b] = await Promise.all([w.updater.checkNow(), w.updater.checkNow()]);
  assert.deepEqual([a.state, b.state].sort(), ['busy', 'later']);
});

test('the macOS swap helper really swaps and rolls back, with throwaway apps (opt in: SUTRA_PRO_PROVE_SWAP=1, on a Mac)', {
  skip: (process.platform !== 'darwin' || process.env.SUTRA_PRO_PROVE_SWAP !== '1') && 'set SUTRA_PRO_PROVE_SWAP=1 on a Mac to run it (about a minute)',
}, () => {
  const proof = childProcess.spawnSync(process.execPath, [path.join(__dirname, '..', 'scripts', 'prove_mac_swap.js')], { encoding: 'utf8', timeout: 240000 });
  assert.equal(proof.status, 0, `${proof.stdout}\n${proof.stderr}`);
  assert.match(proof.stdout, /PROOF OK/);
});

test('the app says once, in Settings, whether this copy installs updates itself or only tells', async () => {
  const signed = harness();
  assert.equal(await signed.updater.announce(), true);
  assert.deepEqual(signed.installs, [{ can: true, why: '' }]);
  for (const [name, options, wanted] of [['ad hoc', { mac: { runningTeam: 'not set' } }, /not signed with a developer certificate/], ['a checkout', { packaged: false }, /source checkout/],
    ['Windows unsigned', { platform: 'win32', arch: 'x64', win: { runningValid: false } }, /not signed with a developer certificate/]]) {
    const w = harness(options);
    assert.equal(await w.updater.announce(), false, name);
    assert.equal(w.installs.length, 1, name);
    assert.equal(w.installs[0].can, false, name);
    assert.match(w.installs[0].why, wanted, name);
    assert.equal(w.get.seen.length, 0, 'nothing is downloaded to say so');
  }
  const selftest = harness({ env: { SUTRA_PRO_SELFTEST: '1' } });
  assert.equal(await selftest.updater.announce(), null);
  assert.equal(selftest.installs.length, 0);
  const quiet = harness();
  quiet.updater.stop();
  assert.equal(await quiet.updater.announce(), null, 'not while quitting');
});
