#!/usr/bin/env node
// The audit proves ITSELF: "a check that cannot fail when the feature is broken is not a check".
//
//   1. BROKEN: a built-in document with exactly one violation of every rule. Every rule must fire on it.
//   2. GOOD:   its twin, the same shapes done right. No rule may fire on it (warnings count).
//   3. GUARD:  a page that POSTs to /api/*. The request must be failed in the browser (the server never sees it), and
//              the full CLI run against that page must exit 1 with a `non-get-request` finding, while a GET goes through.
//
// Exit: 0 all proven, 1 something is not proven, 2 harness error. No Chrome: skip (0), or 1 with LAYOUT_REQUIRE=1.

import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import config from './config.mjs'
import { auditPage, evaluate, findChrome, launchChrome, navigate, openAuditTab, setDocument } from './cdp.mjs'
import { collectExpression } from './page-audit.mjs'
import { RULE_IDS, judge } from './rules.mjs'

const here = dirname(fileURLToPath(import.meta.url))

const LONG = 'one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty '.repeat(4)
const HEAD = '<!doctype html><meta charset="utf-8"><style>*{box-sizing:border-box}body{margin:0;font:14px/20px sans-serif}p{margin:0}</style>'

/** One violation per rule. The comment on each block names the rule it trips. */
export const BROKEN_HTML = `${HEAD}<body>
<!-- R1 page-hscroll + R3 past-viewport: a box wider than the viewport, in no scroll container -->
<div style="width:1500px;height:10px;background:#ccc"></div>
<!-- R2 clipped-x: content wider than a box that clips it, no ellipsis -->
<div style="width:100px;overflow:hidden;white-space:nowrap"><span style="display:inline-block;width:300px">long unbroken</span></div>
<!-- R4 label-wraps: a two-word label in a 30px column -->
<div style="width:30px">Add files</div>
<!-- R5 narrow-column: a paragraph in a 60px column -->
<p style="width:60px">one two three four five six seven eight</p>
<!-- R6 icon-label-centre: the icon sits at the top of a taller row, the label at its start -->
<div style="display:flex;align-items:flex-start"><svg width="16" height="48"></svg><span>Label</span></div>
<!-- R7 rail: children on different centres, and a badge sitting on its glyph -->
<nav data-rail style="width:60px;height:120px;border:1px solid #888">
  <a style="display:flex;align-items:center;justify-content:center;position:relative;margin-left:4px;width:30px;height:30px"><svg width="16" height="16"></svg><span class="badge-dot" style="position:absolute;left:11px;top:11px;width:8px;height:8px;background:red"></span></a>
  <a style="display:block;margin-left:20px;width:30px;height:30px"><svg width="16" height="16"></svg></a>
</nav>
<!-- R8 toolbar-heights: controls of different heights in one toolbar -->
<div class="tb" style="display:flex;gap:8px;align-items:flex-start"><button class="ctl" style="height:20px">a</button><button class="ctl" style="height:44px">b</button></div>
<!-- R9 collapsed-stage: a canvas squashed to 20px -->
<canvas style="display:block;width:200px;height:20px"></canvas>
<!-- R10 card-rows: three cards in a row, one taller, its slots lower -->
<div style="display:flex;gap:8px;align-items:flex-start">
  <div class="lib-card" style="width:150px"><div class="cname">A</div><div class="cmeta">x</div><div class="foot-row">f</div></div>
  <div class="lib-card" style="width:150px"><div class="cname" style="height:60px">B</div><div class="cmeta">x</div><div class="foot-row">f</div></div>
  <div class="lib-card" style="width:150px"><div class="cname">C</div><div class="cmeta">x</div><div class="foot-row">f</div></div>
</div>
<!-- R11 empty-bubble: a padded bubble with no text, and a message that is only its author label -->
<div class="lc-msg-body" style="padding:10px;border:1px solid #888"></div>
<div class="lc-msg"><div class="lc-msg-head"><span class="lc-msg-who">Sutra</span></div></div>
<!-- R12 raw-markdown: heading hashes shown as text -->
<p>## Heading with hashes</p>
<!-- R13 junk-text -->
<p>[object Object]</p>
<!-- R15 min-font: a 7px button, the "or pick a project" defect -->
<button style="font-size:7px">or pick a project</button>
<!-- R16 unexpected-hscroll: a row of chips wider than its pane, hidden behind a sideways scrollbar, on no allow-list entry -->
<div class="chat-chips" style="width:200px;overflow-x:auto;white-space:nowrap"><span style="display:inline-block;width:600px;height:20px;background:#ccc"></span></div>
<!-- R14 unclamped-long-text: a long question, far over its line limit, not clamped -->
<p class="atc-q" style="width:150px">${LONG}</p>
</body>`

/** The same shapes done right. */
export const GOOD_HTML = `${HEAD}<body>
<!-- a code block is allow-listed to scroll sideways (config.mjs hscrollers): R3 and R16 both leave it alone -->
<pre class="md-pre" style="width:300px;margin:0;overflow-x:auto"><span style="display:inline-block;width:1500px;height:10px;background:#ccc"></span></pre>
<div style="width:100px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis">long unbroken text that is cut with an ellipsis on purpose</div>
<div style="width:120px">Add files</div>
<p style="width:200px">one two three four five six seven eight</p>
<div style="display:flex;align-items:center"><svg width="16" height="16"></svg><span>Label</span></div>
<nav data-rail style="width:60px;height:120px;border:1px solid #888;display:flex;flex-direction:column;align-items:center">
  <a style="display:flex;align-items:center;justify-content:center;position:relative;width:30px;height:30px"><svg width="16" height="16"></svg><span class="badge-dot" style="position:absolute;right:0;top:0;width:8px;height:8px;background:red"></span></a>
  <a style="display:flex;align-items:center;justify-content:center;width:30px;height:30px"><svg width="16" height="16"></svg></a>
</nav>
<div class="tb" style="display:flex;gap:8px;align-items:flex-start"><button class="ctl" style="height:32px">a</button><button class="ctl" style="height:32px">b</button></div>
<canvas style="display:block;width:200px;height:200px"></canvas>
<div style="display:flex;gap:8px;align-items:stretch">
  <div class="lib-card" style="width:150px"><div class="cname">A</div><div class="cmeta">x</div><div class="foot-row">f</div></div>
  <div class="lib-card" style="width:150px"><div class="cname">B</div><div class="cmeta">x</div><div class="foot-row">f</div></div>
  <div class="lib-card" style="width:150px"><div class="cname">C</div><div class="cmeta">x</div><div class="foot-row">f</div></div>
</div>
<div class="lc-msg-body" style="padding:10px;border:1px solid #888">Hello there</div>
<div class="lc-msg"><div class="lc-msg-head"><span class="lc-msg-who">Sutra</span></div><div class="lc-msg-body">Hello there</div></div>
<h2 style="margin:0;font-size:16px">Heading without hashes</h2>
<p>Total 3 items</p>
<!-- raw JSON, code and inputs may hold null, undefined and markdown: exempt -->
<pre>{"x": null, "y": undefined}</pre><code>## not a heading</code><textarea>[object Object]</textarea>
<p class="atc-q" style="width:260px">one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen</p>
<button style="font-size:12px">or pick a project</button>
<svg width="200" height="20"><text x="0" y="12" font-size="7">scaled svg text is not body text</text></svg>
<!-- a badge pinned over its icon is not the row's label (R6), and a caption beside controls is not a control (R8) -->
<span class="badge-anchor" style="position:relative;display:inline-flex;margin:12px"><svg width="18" height="18"></svg><span class="badge-dot" role="img" style="position:absolute;top:0;right:0;transform:translate(60%,-60%);display:inline-flex;min-width:16px;height:16px;font-size:11px;line-height:1">2</span></span>
<div style="display:flex;align-items:center;gap:8px"><label>Name</label><input style="height:30px;box-sizing:border-box"><select style="height:30px"><option>x</option></select><button style="height:30px">go</button></div>
<!-- a pannable graph wider than its clipping pane: cut off by the pane, not past the viewport (R3) -->
<svg width="300" height="40" style="display:block;overflow:hidden"><rect x="900" y="0" width="200" height="20"></rect></svg>
</body>`

/** A rail whose rows are aligned but one glyph is shifted inside its row: the owner's bell. The row boxes cannot show it. */
export const SHIFTED_GLYPH_HTML = `${HEAD}<body>
<nav data-rail style="width:60px;height:120px">
  <div style="width:60px;display:flex;justify-content:center"><svg width="16" height="16"></svg></div>
  <div style="width:60px;display:flex;justify-content:flex-start"><svg width="16" height="16"></svg></div>
</nav>
</body>`

/** A three-word button label in a narrow button: the owner's "Logs & diagnostics" wrapped onto two lines. A plain three-word label does not trip R4. */
export const WRAPPED_BUTTON_HTML = `${HEAD}<body>
<button style="width:70px">Logs &amp; diagnostics</button>
<div style="width:70px">Logs &amp; diagnostics</div>
</body>`

const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail && !ok ? '  ' + detail : ''}`)
}

async function judgeDocument(tab, html) {
  await setDocument(tab.session, html)
  const records = await evaluate(tab.session, collectExpression(config))
  return judge(records, config)
}

/** A stub "app": any /webui/ page POSTs to the API and GETs from it. Counts what actually reaches the server. */
function startStubServer() {
  const seen = { posts: 0, gets: 0 }
  const server = createServer((req, res) => {
    if (req.url === '/api/held') {
      // a stream that never ends, like the app's /api/events: each page of /streams opens three of them
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' })
      return res.write('event: hello\ndata: {}\n\n')
    }
    if (req.url?.startsWith('/api/')) {
      if (req.method === 'GET') seen.gets++
      else seen.posts++
      res.writeHead(200, { 'content-type': 'application/json' })
      return res.end('{}')
    }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
    // the route /quiet writes nothing, so a run over it can pass; every page holds one 7px button for R15
    res.end(`<!doctype html><meta charset="utf-8"><title>stub</title><p>stub page</p><button style="font-size:7px">or pick</button>
<div style="display:flex;align-items:flex-start"><button style="height:20px;font-size:12px">a</button><button style="height:40px;font-size:12px">b</button><button style="height:30px;font-size:12px">c</button></div>
<script>if (location.hash.startsWith('#/streams')) for (var i = 0; i < 3; i++) new EventSource('/api/held'); if (!location.hash.startsWith('#/quiet') && !location.hash.startsWith('#/streams')) fetch('/api/stub-write', { method: 'POST', body: '{}' }).catch(function () {}); fetch('/api/stub-read').catch(function () {})</script>`)
  })
  return new Promise((ok) => server.listen(0, '127.0.0.1', () => ok({ server, seen, url: `http://127.0.0.1:${server.address().port}` })))
}

function runCli(env) {
  return new Promise((ok) => {
    const child = spawn(process.execPath, [join(here, 'run.mjs')], { env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] })
    let out = ''
    child.stdout.on('data', (d) => (out += d))
    child.stderr.on('data', (d) => (out += d))
    child.on('exit', (code) => ok({ code, out }))
  })
}

async function main() {
  const chromePath = findChrome()
  if (!chromePath) {
    console.log('layout audit skipped: no Chrome found (set CHROME_PATH)')
    return process.env.LAYOUT_REQUIRE === '1' ? 1 : 0
  }
  const chrome = await launchChrome(chromePath, { noSandbox: process.env.LAYOUT_NO_SANDBOX === '1' || process.getuid?.() === 0 })
  const stub = await startStubServer()
  const outDir = mkdtempSync(join(tmpdir(), 'sutra-layout-selftest-'))
  try {
    const tab = await openAuditTab(chrome.wsUrl)
    await tab.session.send('Emulation.setDeviceMetricsOverride', { width: 1000, height: 800, deviceScaleFactor: 1, mobile: false })

    // 1. BROKEN: every rule fires
    const broken = await judgeDocument(tab, BROKEN_HTML)
    const fired = new Set(broken.map((f) => f.rule))
    for (const id of RULE_IDS) check(`broken document trips ${id}`, fired.has(id), fired.has(id) ? '' : '(never fired: the rule or the document is wrong)')

    // 1b. the rail rule sees a glyph shifted inside an aligned row
    const shifted = await judgeDocument(tab, SHIFTED_GLYPH_HTML)
    check('a shifted glyph inside an aligned rail row trips rail', shifted.some((f) => f.rule === 'rail' && f.detail.startsWith('glyph')), shifted.map((f) => f.detail).join('; '))

    // 1c. R4 sees a wrapped label of ANY word count inside a control, and still lets a plain three-word label wrap
    const wrapped = await judgeDocument(tab, WRAPPED_BUTTON_HTML)
    const wraps = wrapped.filter((f) => f.rule === 'label-wraps')
    check('a three-word button label in two lines trips label-wraps', wraps.some((f) => f.selector.startsWith('button')), wrapped.map((f) => f.selector).join('; '))
    check('a plain three-word label in two lines does not', wraps.length === 1, wraps.map((f) => f.selector).join('; '))

    // 2. GOOD: nothing fires
    const good = await judgeDocument(tab, GOOD_HTML)
    check('good twin trips no rule', good.length === 0, good.map((f) => `${f.rule}[${f.selector}: ${f.detail}]`).join('; '))

    // 3a. GUARD in the browser: the POST is failed before it leaves, the GET goes through
    const stubUrl = `${stub.url}/webui/`
    const page = await auditPage(tab, { url: stubUrl, width: 1000, height: 800, theme: 'dark', config })
    check('the read-only guard reports the page\'s POST', page.writes.length === 1 && page.writes[0].method === 'POST' && page.writes[0].url.endsWith('/api/stub-write'), JSON.stringify(page.writes))
    check('the POST never reached the server', stub.seen.posts === 0, `server saw ${stub.seen.posts}`)
    check('a GET still goes through the guard', stub.seen.gets >= 1, `server saw ${stub.seen.gets}`)

    // 3a'. a hash-only change never fires a load event: the wait must end on the same-document navigation
    let hash = ''
    try {
      await navigate(tab.session, `${stub.url}/webui/#/one`, { timeoutMs: 8000 })
      await navigate(tab.session, `${stub.url}/webui/#/two`, { timeoutMs: 5000 })
      hash = await evaluate(tab.session, 'location.hash')
    } catch (err) {
      hash = String(err.message)
    }
    check('a hash-only navigation returns instead of waiting for a load event that never comes', hash === '#/two', hash)
    tab.close()

    // 3b. GUARD in the CLI: the run itself fails
    const cli = await runCli({ LAYOUT_BASE: stub.url, LAYOUT_ROUTES: '/,/two,/three', LAYOUT_WIDTHS: '1000', LAYOUT_THEMES: 'dark', LAYOUT_OUT: outDir, LAYOUT_REQUIRE: '1' })
    check('a page that POSTs makes the run exit 1', cli.code === 1 && cli.out.includes('non-get-request'), `exit ${cli.code}`)
    check('one invocation walks every route', ['/two', '/three'].every((r) => new RegExp(`^${r}\\s+live\\s+1000\\s+dark`, 'm').test(cli.out)), cli.out.split('\n').slice(0, 8).join(' | '))
    check('a page that POSTs is still blocked during the run', stub.seen.posts === 0, `server saw ${stub.seen.posts}`)

    // 3c. LONG RUN: the pages hold three never-ending streams each (like the app's /api/events), Chrome allows six connections per host,
    // so pages that share one tab hang on the fourth navigation; one tab per page walks all of them
    const streams = Array.from({ length: 8 }, (_, i) => `/streams/${i + 1}`)
    const long = await runCli({ LAYOUT_BASE: stub.url, LAYOUT_ROUTES: streams.join(','), LAYOUT_WIDTHS: '1000', LAYOUT_THEMES: 'dark', LAYOUT_OUT: outDir, LAYOUT_REQUIRE: '1' })
    const walked = streams.filter((r) => new RegExp(`^${r}\\s+live\\s+1000\\s+dark`, 'm').test(long.out))
    check('eight pages that each hold three open streams are all audited (no hang on the fourth navigation)', walked.length === 8 && !long.out.includes('harness error'), `walked ${walked.length}/8, exit ${long.code}: ${long.out.split('\n').filter((l) => /error|no answer/.test(l)).join(' | ')}`)

    // 4. BASELINE in the CLI: an accepted finding passes, a new one fails, an accepted one that stopped firing fails
    const quiet = { LAYOUT_BASE: stub.url, LAYOUT_ROUTES: '/quiet', LAYOUT_WIDTHS: '1000', LAYOUT_THEMES: 'dark', LAYOUT_OUT: outDir, LAYOUT_REQUIRE: '1' }
    const entry = { route: '/quiet', rule: 'min-font', selector: 'button', reason: 'selftest: the stub page holds a 7px button', task: 'selftest' }
    const baselineFile = join(outDir, 'baseline.json')
    const withBaseline = (entries) => {
      writeFileSync(baselineFile, JSON.stringify(entries))
      return runCli({ ...quiet, LAYOUT_BASELINE: baselineFile })
    }
    const noBaseline = await withBaseline([])
    check('a finding beyond the baseline makes the run exit 1', noBaseline.code === 1 && noBaseline.out.includes('FAIL [live] /quiet min-font'), `exit ${noBaseline.code}`)
    const accepted = await withBaseline([entry])
    check('a finding the baseline accepts passes the run', accepted.code === 0 && accepted.out.includes('1 accepted'), `exit ${accepted.code}: ${accepted.out.split('\n').slice(-3).join(' | ')}`)
    const stale = await withBaseline([entry, { ...entry, rule: 'junk-text', selector: 'span.gone' }])
    check('a baseline entry that no longer fires makes the run exit 1', stale.code === 1 && stale.out.includes('STALE baseline entry /quiet junk-text span.gone'), `exit ${stale.code}`)
    check('a warning alone does not fail a run by default', accepted.out.includes('WARN [live] /quiet toolbar-heights'), accepted.out.split('\n').slice(-4).join(' | '))
    writeFileSync(baselineFile, JSON.stringify([entry]))
    const strictWarnings = await runCli({ ...quiet, LAYOUT_BASELINE: baselineFile, LAYOUT_FAIL_ON_WARNING: '1' })
    check('LAYOUT_FAIL_ON_WARNING=1 makes a warning fail the run', strictWarnings.code === 1, `exit ${strictWarnings.code}`)
    const malformed = await withBaseline([{ route: '/quiet' }])
    check('a malformed baseline is a harness error (exit 2)', malformed.code === 2 && malformed.out.includes('malformed'), `exit ${malformed.code}`)
  } finally {
    stub.server.closeAllConnections() // the held streams of 3c
    await new Promise((done) => stub.server.close(done))
    rmSync(outDir, { recursive: true, force: true })
    await chrome.close()
  }
  const failed = results.filter((r) => !r.ok)
  console.log(`layout selftest: ${results.length - failed.length}/${results.length} proven${failed.length ? ', NOT proven: ' + failed.map((r) => r.name).join('; ') : ''}`)
  return failed.length ? 1 : 0
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().then(
    (code) => process.exit(code),
    (err) => {
      console.error('layout selftest: harness error:', err instanceof Error ? err.stack : err)
      process.exit(2)
    },
  )
}
