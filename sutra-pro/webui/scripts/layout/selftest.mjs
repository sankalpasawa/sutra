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
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import config from './config.mjs'
import { auditPage, connectBrowser, evaluate, findChrome, launchChrome, navigate, openAuditTab, pageWsUrl, runAssertions, runSteps, setDocument, withFreshTab } from './cdp.mjs'
import { loadScope, startFixtureServer } from './fixture-server.mjs'
import { collectExpression } from './page-audit.mjs'
import { RULE_IDS, judge } from './rules.mjs'
import { pagesOf } from './steps.mjs'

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
<!-- R10 card-rows: three cards in a row, one taller, its slots lower (SELF below: .grid > .card) -->
<div class="grid" style="display:flex;gap:8px;align-items:flex-start">
  <div class="card" style="width:150px"><div class="cname">A</div><div class="cmeta">x</div><div class="foot-row">f</div></div>
  <div class="card" style="width:150px"><div class="cname" style="height:60px">B</div><div class="cmeta">x</div><div class="foot-row">f</div></div>
  <div class="card" style="width:150px"><div class="cname">C</div><div class="cmeta">x</div><div class="foot-row">f</div></div>
</div>
<!-- R11 empty-bubble: a padded bubble with no text, and a message that is only its author label -->
<div class="ch-bubble" style="padding:10px;border:1px solid #888"></div>
<div class="ch-msg"><div class="ch-said"><time>10:00</time></div></div>
<!-- R12 raw-markdown: heading hashes shown as text -->
<p>## Heading with hashes</p>
<!-- R13 junk-text -->
<p>[object Object]</p>
<!-- R15 min-font: a 7px button, the "or pick a project" defect -->
<button style="font-size:7px">or pick a project</button>
<!-- R16 unexpected-hscroll: a row of chips wider than its pane, hidden behind a sideways scrollbar, on no allow-list entry -->
<div class="chat-chips" style="width:200px;overflow-x:auto;white-space:nowrap"><span style="display:inline-block;width:600px;height:20px;background:#ccc"></span></div>
<!-- R14 unclamped-long-text: a long question, far over its line limit, not clamped -->
<p class="ch-bubble" style="width:150px">${LONG}</p>
<!-- R17 clipped-top: a column centred with plain \`justify-content: center\` in a scroller shorter than it: its first child starts 50px above the top, where no scrolling reaches -->
<div style="height:100px;overflow-y:auto;display:flex;flex-direction:column;justify-content:center"><div style="flex:none;height:200px;background:#ccc">tall child</div></div>
<!-- R18 field-edge: the chat composer's textarea with the faint --line-2 border of issue 155: 1.57:1 on its own white fill, 1.45:1 on the pane behind it -->
<div style="background:#f8f6f2;padding:8px"><textarea class="ch-write" rows="1" style="display:block;width:300px;border:1px solid #d3cec4;background:#fff"></textarea></div>
</body>`

/** The same shapes done right. */
export const GOOD_HTML = `${HEAD}<body>
<!-- a code block is allow-listed to scroll sideways (config.mjs hscrollers): R3 and R16 both leave it alone -->
<pre class="md-pre" style="width:300px;margin:0;overflow-x:auto"><span style="display:inline-block;width:1500px;height:10px;background:#ccc"></span></pre>
<div style="width:100px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis">long unbroken text that is cut with an ellipsis on purpose</div>
<div style="width:120px">Add files</div>
<p style="width:200px">one two three four five six seven eight</p>
<div style="display:flex;align-items:center"><svg width="16" height="16"></svg><span>Label</span></div>
<!-- an icon that a narrow window takes away has no centre to compare (R6) -->
<div style="display:flex;align-items:center"><svg width="16" height="16" style="display:none"></svg><span>Label</span></div>
<nav data-rail style="width:60px;height:120px;border:1px solid #888;display:flex;flex-direction:column;align-items:center">
  <a style="display:flex;align-items:center;justify-content:center;position:relative;width:30px;height:30px"><svg width="16" height="16"></svg><span class="badge-dot" style="position:absolute;right:0;top:0;width:8px;height:8px;background:red"></span></a>
  <a style="display:flex;align-items:center;justify-content:center;width:30px;height:30px"><svg width="16" height="16"></svg></a>
</nav>
<div class="tb" style="display:flex;gap:8px;align-items:flex-start"><button class="ctl" style="height:32px">a</button><button class="ctl" style="height:32px">b</button></div>
<canvas style="display:block;width:200px;height:200px"></canvas>
<div class="grid" style="display:flex;gap:8px;align-items:stretch">
  <div class="card" style="width:150px"><div class="cname">A</div><div class="cmeta">x</div><div class="foot-row">f</div></div>
  <div class="card" style="width:150px"><div class="cname">B</div><div class="cmeta">x</div><div class="foot-row">f</div></div>
  <div class="card" style="width:150px"><div class="cname">C</div><div class="cmeta">x</div><div class="foot-row">f</div></div>
</div>
<div class="ch-bubble" style="padding:10px;border:1px solid #888">Hello there</div>
<div class="ch-msg"><div class="ch-said">Hello there <time>10:00</time></div></div>
<h2 style="margin:0;font-size:16px">Heading without hashes</h2>
<p>Total 3 items</p>
<!-- raw JSON, code and inputs may hold null, undefined and markdown: exempt -->
<pre>{"x": null, "y": undefined}</pre><code>## not a heading</code><textarea>[object Object]</textarea>
<!-- a line-number gutter: one number per authored line in a 40px column (white-space: pre) is not wrapped text -->
<pre style="width:40px;margin:0">1
2
3
4</pre>
<p class="ch-bubble" style="width:260px">one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen</p>
<button style="font-size:12px">or pick a project</button>
<!-- a long question the reader expanded with its own Show less button (aria-controls), which sits BESIDE the text, not around it: R14 lets it through -->
<p class="ch-bubble" id="q-open" data-clamped="false" style="width:150px">${LONG}</p><button aria-expanded="true" aria-controls="q-open">Show less</button>
<!-- the same tall column done right: it starts at the top (auto margins centre it when it fits), and a fixed box over a scroller is never cut by it -->
<div style="height:100px;overflow-y:auto;display:flex;flex-direction:column;justify-content:flex-start"><div style="flex:none;height:200px;background:#ccc;margin-block:auto">tall child</div></div>
<div style="height:100px;overflow-y:auto"><div style="position:fixed;top:-30px;left:0;width:10px;height:10px"></div><p>text</p></div>
<!-- the same box with the --field-edge border: 4:1 on the fill, 3.7:1 on the pane -->
<div style="background:#f8f6f2;padding:8px"><textarea class="ch-write" rows="1" style="display:block;width:300px;border:1px solid #7d807a;background:#fff"></textarea></div>
<svg width="200" height="20"><text x="0" y="12" font-size="7">scaled svg text is not body text</text></svg>
<!-- a badge pinned over its icon is not the row's label (R6), and a caption beside controls is not a control (R8) -->
<span class="badge-anchor" style="position:relative;display:inline-flex;margin:12px"><svg width="18" height="18"></svg><span class="badge-dot" role="img" style="position:absolute;top:0;right:0;transform:translate(60%,-60%);display:inline-flex;min-width:16px;height:16px;font-size:11px;line-height:1">2</span></span>
<div style="display:flex;align-items:center;gap:8px"><label>Name</label><input style="height:30px;box-sizing:border-box"><select style="height:30px"><option>x</option></select><button style="height:30px">go</button></div>
<!-- a round button, a field and a button of the kit share a centre line and not a height (R8), a long text in a field is not cut off (R2), and the sentence under the name of a menu item may wrap (R4) -->
<div style="display:flex;align-items:center;gap:8px"><button class="iconbtn" style="height:28px">x</button><input style="height:36px;box-sizing:border-box;width:80px" value="a long value that does not fit in its field at all"><button class="btn" style="height:32px">go</button></div>
<button class="k-mi" style="display:block;width:150px"><span>Know</span><small style="display:block;font-size:12px">Your files, rules and what they know</small></button>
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

/** A page that hides things: a menu behind a button, a hover that sets a flag, a field that mirrors its text, and a button under a full-screen overlay. */
export const STEPS_HTML = `${HEAD}<body>
<button onclick="document.getElementById('menu').hidden=false">Open menu</button>
<div id="menu" hidden><a href="#x" role="menuitem" onclick="document.title='renamed'">Rename</a></div>
<label style="position:relative;display:inline-flex"><input type="radio" style="position:absolute;opacity:0;pointer-events:none" onchange="document.title='raw'"><span>Raw lines</span></label>
<div id="h" onmouseover="this.dataset.on='1'" style="width:120px;height:30px">Hover me</div>
<input placeholder="Find" oninput="document.title=this.value">
<button id="under" style="position:absolute;left:300px;top:200px">Under</button>
<div style="position:fixed;left:280px;top:180px;width:200px;height:100px;background:#fff"></div>
</body>`

/** A banner whose sentence is a paragraph of inline boxes in a 60px column (the team page's "Asha has a question for you" beside the open chat): the
 *  paragraph has no text node of its own, only its <b> and <span>, and used to be measured as nothing. */
export const INLINE_BANNER_HTML = `${HEAD}<body>
<p style="width:60px"><b>Asha has a question for you.</b> <span>The team waits on your answer.</span></p>
</body>`

const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail && !ok ? '  ' + detail : ''}`)
}

/** The config of the app, and a grid of cards of the documents here: no page of the app has one now, and the rule (R10) is still proven. */
const SELF = { ...config, cardGrids: [{ card: '.grid > .card', slots: ['.cname', '.cmeta', '.foot-row'] }] }

async function judgeDocument(tab, html) {
  await setDocument(tab.session, html)
  const records = await evaluate(tab.session, collectExpression(SELF))
  return judge(records, SELF)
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

/** A tab for ONE page, gone afterwards (the app holds three never-ending streams per page: see withFreshTab). */
const onePage = (chrome, browser, fn) => withFreshTab(browser, (id) => openAuditTab(pageWsUrl(chrome.port, id)), fn)

/** `POST /api/teams` for each request of a guard's or a server's log. */
const urls = (list) => list.map((w) => `${w.method} ${new URL(w.url, 'http://x').pathname}`)

/** A scope as loadScope returns it, from plain objects. */
const scopeOf = (writes = {}, reads = {}) => ({ writes: new Map(Object.entries(writes)), reads: new Map(Object.entries(reads)) })

async function proveScopes(chrome) {
  const site = mkdtempSync(join(tmpdir(), 'sutra-layout-selftest-scope-'))
  const dist = join(site, 'dist')
  const fixtures = join(site, 'fixtures')
  mkdirSync(dist)
  mkdirSync(fixtures)
  // a page that makes two writes as soon as it loads, and says what each one came back as
  writeFileSync(
    join(dist, 'index.html'),
    `<!doctype html><html><head><meta charset="utf-8"><!--SUTRA-BOOT--></head><body><p id="out">waiting</p><script>
const post = (path) => fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'x' }) }).then((r) => r.status).catch(() => 'blocked')
Promise.all([post('/api/teams'), post('/api/other')]).then((r) => { document.getElementById('out').textContent = 'teams=' + r[0] + ' other=' + r[1] })
</script></body></html>`,
  )
  writeFileSync(join(fixtures, 'a.json'), JSON.stringify({ '/api/anything': {} }))
  const fx = await startFixtureServer({ distDir: dist, fixturesDir: fixtures })
  const browser = await connectBrowser(chrome.port)
  const audit = (allowWrites) =>
    onePage(chrome, browser, async (tab) => {
      const page = await auditPage(tab, { url: `${fx.url}/webui/`, width: 1000, height: 800, theme: 'dark', config, allowWrites })
      const out = await evaluate(tab.session, "document.getElementById('out').textContent")
      return { ...page, out }
    })
  const teams = { 'POST /api/teams': { status: 201, body: { team: { id: 'made' } } } }
  try {
    // 5a. no scope, nothing permitted: both writes are failed in the browser, the server never hears of them
    let page = await audit([])
    let log = fx.takeLog()
    check('with no scope both writes are failed in the browser and the page sees them blocked', page.out === 'teams=blocked other=blocked' && urls(page.writes).join() === 'POST /api/teams,POST /api/other', `${page.out} | ${JSON.stringify(page.writes)}`)
    check('and the fixture server never saw a write', log.writes.length === 0 && log.allowed.length === 0, JSON.stringify(log))

    // 5b. a scope names POST /api/teams: that one is answered with the scope\'s own status and body, with the body the page sent; the other is still failed
    fx.scope(scopeOf(teams))
    page = await audit(['POST /api/teams'])
    log = fx.takeLog()
    check('a scope lets the write it names through, answered with its own status', page.out === 'teams=201 other=blocked', page.out)
    check('the fixture server reports it as allowed with the body the page sent, and the guard as allowed, not as a write', log.allowed.length === 1 && log.allowed[0].body?.name === 'x' && urls(page.allowed).join() === 'POST /api/teams' && urls(page.writes).join() === 'POST /api/other', `${JSON.stringify(log)} | ${JSON.stringify(page.allowed)}`)

    // 5c. the layers are independent: the guard lets it through but the server has no scope -> the server refuses; the server has a scope but the guard does not permit -> the browser refuses
    fx.scope(null)
    page = await audit(['POST /api/teams'])
    log = fx.takeLog()
    check('a write the guard permits is still refused by a fixture server that has no scope for it (405, reported as a write)', page.out === 'teams=405 other=blocked' && log.writes.length === 1 && log.allowed.length === 0, `${page.out} | ${JSON.stringify(log)}`)
    fx.scope(scopeOf(teams))
    page = await audit([])
    log = fx.takeLog()
    check('a write the server would answer is still failed in the browser when the guard does not permit it', page.out === 'teams=blocked other=blocked' && log.allowed.length === 0 && log.writes.length === 0, `${page.out} | ${JSON.stringify(log)}`)

    // 5e. the guard's permit ends with its page too: in the SAME tab, after the audited page, the same write is failed even though the server would still answer it
    fx.scope(scopeOf(teams))
    const after = await onePage(chrome, browser, async (tab) => {
      await auditPage(tab, { url: `${fx.url}/webui/`, width: 1000, height: 800, theme: 'dark', config, allowWrites: ['POST /api/teams'] })
      return evaluate(tab.session, "fetch('/api/teams', { method: 'POST', body: '{}' }).then((r) => String(r.status)).catch(() => 'blocked')", { awaitPromise: true })
    })
    fx.takeLog()
    check("once the page is measured the guard permits nothing again (the same tab's next write is failed in the browser)", after === 'blocked', after)

    // 5d. the scope ends with its page: the next page, with the same server and the same tab setup, is read-only again
    fx.scope(null)
    page = await audit([])
    log = fx.takeLog()
    check('the next page is read-only again: the same writes are failed once the scope is gone', page.out === 'teams=blocked other=blocked' && log.allowed.length === 0, `${page.out} | ${JSON.stringify(log)}`)
  } finally {
    browser.close()
    await fx.close()
    rmSync(site, { recursive: true, force: true })
  }
}

async function proveConfirmation(chrome) {
  const distDir = join(here, '..', '..', 'dist')
  if (!existsSync(join(distDir, 'index.html'))) {
    check('the New project confirmation is audited (needs `npm run build`: dist/ is missing)', process.env.LAYOUT_REQUIRE !== '1', 'dist/ is missing')
    return
  }
  const fixturesRoot = join(here, '..', '..', 'src', 'test', 'fixtures')
  const scopesDir = join(fixturesRoot, config.scopeDir)
  const fx = await startFixtureServer({ distDir, fixturesDir: config.states.empty.map((d) => join(fixturesRoot, d)) })
  const browser = await connectBrowser(chrome.port)
  const pages = pagesOf(config, { state: 'empty' })
  const pageOf = (name) => pages.find((p) => p.label === `/new [${name}]`)
  /** The page, audited the way run.mjs does it, with `scope` in place of the one it names (the real scope when omitted). */
  const run = async (spec, scope = loadScope(scopesDir, spec.scopes)) => {
    fx.takeLog()
    fx.scope(scope)
    try {
      return await onePage(chrome, browser, async (tab) => {
        const audited = await auditPage(tab, { url: `${fx.url}/webui/#${spec.route}`, width: 1280, height: 800, theme: 'dark', config, state: 'empty', page: spec, allowWrites: [...scope.writes.keys()] })
        return { ...audited, log: fx.takeLog(), findings: judge(audited.records, config) }
      })
    } finally {
      fx.scope(null)
    }
  }
  const brief = (r) => r.findings.map((f) => `${f.rule} ${f.selector}`).slice(0, 4).join('; ') + (r.problems.length ? ` | ${r.problems.map((p) => p.selector + ': ' + p.detail).join('; ')}` : '')
  try {
    const held = pageOf('made: request refused')
    check('the page of a request that was refused exists in the empty state and names its scopes', Boolean(held?.scopes.length))

    // 6a. the page is the state AFTER Create: both writes (the team, the request to it) were made once, the page says so, nothing is wrong with it
    const good = await run(held)
    check('the refused request: both writes made once, no first-paint finding, no layout finding', good.log.allowed.length === 2 && good.problems.length === 0 && good.findings.length === 0 && good.writes.length === 0 && good.log.unmapped.length === 0, `${JSON.stringify(good.log)} | ${brief(good)}`)

    // 6b. a server that answers with another folder: the page's own assertion says what is not on it; the real answer puts it right again
    const real = loadScope(scopesDir, held.scopes)
    const other = scopeOf({}, {})
    for (const [k, v] of real.writes) other.writes.set(k, v)
    for (const [k, v] of real.reads) other.reads.set(k, v)
    const answer = real.writes.get('POST /api/teams')
    other.writes.set('POST /api/teams', { ...answer, body: { ...answer.body, folder: '~/elsewhere' } })
    const seeded = await run(held, other)
    check('an answer with another folder is reported by the assertion of the page', seeded.problems.some((p) => /is not on the page/.test(p.detail)), brief(seeded))
    const restored = await run(held)
    check('and the real answer restored, the same page is clean again', restored.findings.length === 0 && restored.problems.length === 0, brief(restored))

    // 6c. a write the scope does not name is refused: without POST /api/say in its scope the page cannot send its first request
    const onlyTeam = scopeOf({ 'POST /api/teams': real.writes.get('POST /api/teams') }, Object.fromEntries(real.reads))
    const refused = await run(held, onlyTeam)
    check('a write outside the scope is failed in the browser and reported (POST /api/say), and the server never answered it', urls(refused.writes).join() === 'POST /api/say' && refused.log.allowed.length === 1 && refused.log.writes.length === 0, `${JSON.stringify(refused.writes)} | ${JSON.stringify(refused.log)}`)
    check('and the page is not the one of a refused request any more (its assertion fails)', refused.problems.length > 0, brief(refused))

    // 6d. the whole CLI over the real config: the page is walked, writes what its scopes allow, and the run is clean
    const outDir = mkdtempSync(join(tmpdir(), 'sutra-layout-selftest-made-'))
    try {
      const cli = await runCli({ LAYOUT_STATE: 'empty', LAYOUT_ROUTES: '/new', LAYOUT_ONLY: 'interactions', LAYOUT_WIDTHS: '1280', LAYOUT_THEMES: 'dark', LAYOUT_OUT: outDir, LAYOUT_REQUIRE: '1' })
      const rows = cli.out.split('\n').filter((l) => /^\/new \[made: /.test(l))
      check(
        'the CLI walks the page and the run exits 0 with no finding (it made its writes once)',
        cli.code === 0 && rows.length === 1 && rows.every((l) => /\s0\s+0\s*$/.test(l)) && /0 finding\(s\) beyond the baseline/.test(cli.out),
        `exit ${cli.code}: ${cli.out.split('\n').slice(-8).join(' | ')}`,
      )
    } finally {
      rmSync(outDir, { recursive: true, force: true })
    }
  } finally {
    browser.close()
    await fx.close()
  }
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

    // 1d. the lines of a paragraph made of inline boxes are counted (R5), and the inline boxes are not judged on their own
    const banner = await judgeDocument(tab, INLINE_BANNER_HTML)
    check('a paragraph of inline boxes in a 60px column trips narrow-column on the paragraph', banner.length === 1 && banner[0].rule === 'narrow-column' && banner[0].selector === 'p', banner.map((f) => `${f.rule} ${f.selector}`).join('; '))

    // 2. GOOD: nothing fires
    const good = await judgeDocument(tab, GOOD_HTML)
    check('good twin trips no rule', good.length === 0, good.map((f) => `${f.rule}[${f.selector}: ${f.detail}]`).join('; '))

    // 2b. STEPS: a click opens what a still page hides; a step that cannot be done is a finding and not a silent no-op
    const fast = { findWithinMs: 400 }
    const state = (js) => evaluate(tab.session, js)
    await setDocument(tab.session, STEPS_HTML)
    const opened = await runSteps(tab, [{ click: { role: 'button', name: 'Open menu' } }, { click: { role: 'menuitem', name: 'Rename' } }], config.settle, fast)
    check('a click opens a hidden menu and the next step clicks inside it', opened.length === 0 && (await state("!document.getElementById('menu').hidden && document.title === 'renamed'")), JSON.stringify(opened))
    const chosen = await runSteps(tab, [{ click: { role: 'radio', name: 'Raw lines' } }], config.settle, fast)
    check('a choice in a row is found by the words of its label and pressed there', chosen.length === 0 && (await state("document.title === 'raw'")), JSON.stringify(chosen))
    await setDocument(tab.session, STEPS_HTML)
    const missing = await runSteps(tab, [{ click: { role: 'button', name: 'No such button' } }], config.settle, fast)
    check('a step whose target is not on the page is an interaction-failed finding', missing.length === 1 && missing[0].rule === 'interaction-failed' && missing[0].selector === 'click button "No such button"', JSON.stringify(missing))
    const covered = await runSteps(tab, [{ click: '#under' }], config.settle, fast)
    check('a target covered by something else cannot be clicked, as for a person', covered.length === 1 && /covered by/.test(covered[0].detail), JSON.stringify(covered))
    // a row that slides in as its branch opens is read half way: the click must land where it comes to rest (the node drawer's "Open <team>" button missed in one run of three)
    await setDocument(tab.session, STEPS_HTML)
    await evaluate(
      tab.session,
      `setTimeout(() => { const b = document.createElement('button'); b.textContent = 'Slide in'; b.style.cssText = 'position:absolute;left:20px;top:10px;transition:top 150ms linear'; b.onclick = () => { document.title = 'clicked at rest' }; document.body.appendChild(b); requestAnimationFrame(() => requestAnimationFrame(() => { b.style.top = '600px' })) }, 60)`,
    )
    const slid = await runSteps(tab, [{ click: { role: 'button', name: 'Slide in' } }], config.settle, { findWithinMs: 4000 }) // a loaded machine draws the button late: the wait is not what is proven here
    check('a target that is still sliding into place is clicked where it comes to rest, not where it was first seen', slid.length === 0 && (await state("document.title === 'clicked at rest'")), JSON.stringify(slid))
    await setDocument(tab.session, STEPS_HTML)
    const hovered = await runSteps(tab, [{ hover: { text: 'Hover me' } }], config.settle, fast)
    check('a hover moves the real mouse onto the element', hovered.length === 0 && (await state("document.getElementById('h').dataset.on === '1'")), JSON.stringify(hovered))
    const typed = await runSteps(tab, [{ type: { into: { role: 'textbox', name: 'Find' }, text: 'abc' } }], config.settle, fast)
    check('a type step fills the field and its input events fire', typed.length === 0 && (await state('document.title')) === 'abc', JSON.stringify(typed))
    const skipped = await runSteps(tab, [{ click: '#no-such-button', unless: 'input' }], config.settle, fast)
    check('a step with `unless` is skipped when its selector matches, and not a failure', skipped.length === 0, JSON.stringify(skipped))
    const notSkipped = await runSteps(tab, [{ click: '#no-such-button', unless: '#no-such-either' }], config.settle, fast)
    check('a step with `unless` still runs, and still fails, when its selector matches nothing', notSkipped.length === 1 && notSkipped[0].rule === 'interaction-failed', JSON.stringify(notSkipped))
    const asserted = await runAssertions(tab.session, [{ name: 'passes with ctx', expr: "ctx.theme === 'dark'" }, { name: 'fails', expr: 'document.querySelectorAll("button").length === 0' }, { name: 'says why', expr: "'no team link'" }, { name: 'throws', expr: 'nope.nope' }], { theme: 'dark', width: 1000, state: 'full' })
    check('an assertion that is not true is a first-paint finding named after it (a string result is its detail)', asserted.map((a) => `${a.rule}|${a.selector}|${a.detail.slice(0, 30)}`).join(' ; ') === 'first-paint|fails|evaluated to false, not true ; first-paint|says why|no team link ; first-paint|throws|threw: page script failed: Ref', asserted.map((a) => a.selector + ':' + a.detail).join(' ; '))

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

    // 3a''. what one page keeps in localStorage never reaches the next page of the run (every tab shares the profile: the Start style of one interaction made the next page a different screen)
    await tab.setStorage({ 'sutra:leak': 'yes' })
    await navigate(tab.session, 'about:blank')
    await navigate(tab.session, `${stub.url}/webui/#/one`)
    const kept = await evaluate(tab.session, "localStorage.getItem('sutra:leak')")
    await tab.setStorage({})
    await navigate(tab.session, 'about:blank')
    await navigate(tab.session, `${stub.url}/webui/#/one`)
    const leaked = await evaluate(tab.session, "localStorage.getItem('sutra:leak')")
    check('a page sees the storage it was given, and the next page does not inherit it', kept === 'yes' && leaked === null, `first ${kept}, next ${leaked}`)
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

    // 5. SCOPES: the one place a write is allowed. A write goes through only when the page's scope names it, at BOTH layers (the Chrome guard and the fixture server),
    // only for that page, and never anywhere else
    await proveScopes(chrome)
    // 6. the New project confirmation: the audited page really is the state after Create, measures it, and fails on what is wrong with it
    await proveConfirmation(chrome)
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
