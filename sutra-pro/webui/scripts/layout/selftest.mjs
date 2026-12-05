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
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import config from './config.mjs'
import { auditPage, evaluate, findChrome, launchChrome, openAuditTab, setDocument } from './cdp.mjs'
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
<!-- R14 unclamped-long-text: a long question, far over its line limit, not clamped -->
<p class="atc-q" style="width:150px">${LONG}</p>
</body>`

/** The same shapes done right. */
export const GOOD_HTML = `${HEAD}<body>
<div style="width:300px;overflow-x:auto"><div style="width:1500px;height:10px;background:#ccc"></div></div>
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
</body>`

const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`)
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
    if (req.url?.startsWith('/api/')) {
      if (req.method === 'GET') seen.gets++
      else seen.posts++
      res.writeHead(200, { 'content-type': 'application/json' })
      return res.end('{}')
    }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
    res.end(`<!doctype html><meta charset="utf-8"><title>stub</title><p>stub page</p>
<script>fetch('/api/stub-write', { method: 'POST', body: '{}' }).catch(function () {}); fetch('/api/stub-read').catch(function () {})</script>`)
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

    // 2. GOOD: nothing fires
    const good = await judgeDocument(tab, GOOD_HTML)
    check('good twin trips no rule', good.length === 0, good.map((f) => `${f.rule}[${f.selector}: ${f.detail}]`).join('; '))

    // 3a. GUARD in the browser: the POST is failed before it leaves, the GET goes through
    const stubUrl = `${stub.url}/webui/`
    const page = await auditPage(tab, { url: stubUrl, width: 1000, height: 800, theme: 'dark', config })
    check('the read-only guard reports the page\'s POST', page.writes.length === 1 && page.writes[0].method === 'POST' && page.writes[0].url.endsWith('/api/stub-write'), JSON.stringify(page.writes))
    check('the POST never reached the server', stub.seen.posts === 0, `server saw ${stub.seen.posts}`)
    check('a GET still goes through the guard', stub.seen.gets >= 1, `server saw ${stub.seen.gets}`)
    tab.close()

    // 3b. GUARD in the CLI: the run itself fails
    const cli = await runCli({ LAYOUT_BASE: stub.url, LAYOUT_ROUTES: '/', LAYOUT_WIDTHS: '1000', LAYOUT_THEMES: 'dark', LAYOUT_OUT: outDir, LAYOUT_REQUIRE: '1' })
    check('a page that POSTs makes the run exit 1', cli.code === 1 && cli.out.includes('non-get-request'), `exit ${cli.code}`)
    check('a page that POSTs is still blocked during the run', stub.seen.posts === 0, `server saw ${stub.seen.posts}`)
  } finally {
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
