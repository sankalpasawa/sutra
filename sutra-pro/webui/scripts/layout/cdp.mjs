// Chrome over the DevTools protocol with no dependency: launch a headless Chrome on a throwaway profile, talk to it
// over `http://127.0.0.1:<port>/json` and Node's built-in WebSocket (Node >= 22), and audit one page at a time.
//
// Read-only guarantee: a CDP `Fetch.requestPaused` guard on `*/api/*` fails every request that is not a GET and
// reports it, and the Chrome profile is a fresh directory under the OS temp dir that is deleted on exit. Nothing here
// ever opens an app data folder.

import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { collectExpression } from './page-audit.mjs'
import { assertionDetail, assertionExpression, describeStep, locateExpression, targetOf, writeKey } from './steps.mjs'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/** The Chrome executable to drive, or null. Order: CHROME_PATH, the macOS app, PATH names, Windows install folders. */
export function findChrome(env = process.env) {
  const candidates = []
  if (env.CHROME_PATH) candidates.push(env.CHROME_PATH)
  candidates.push('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')
  const names = ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser']
  for (const dir of (env.PATH ?? '').split(delimiter).filter(Boolean)) {
    for (const n of names) candidates.push(join(dir, n))
  }
  for (const base of [env.ProgramFiles, env['ProgramFiles(x86)'], env.LOCALAPPDATA]) {
    if (base) candidates.push(join(base, 'Google', 'Chrome', 'Application', 'chrome.exe'))
  }
  return candidates.find((c) => existsSync(c) && statSync(c).isFile()) ?? null
}

/** How long Chrome gets to start, and how often a start is tried. A hosted runner starts Chrome slowly and unevenly: the old 15 s wait for the debugging port failed on CI runners three
 *  times in two release attempts ("Chrome did not open its debugging port in 15s"), and the 5 s wait for the first page sat beside it. A start that has not come up in `portWaitMs`
 *  is killed and tried once more (`launches` in all): a Chrome that hung once usually starts the second time, and a Chrome that cannot start at all costs two waits, not an endless one. */
export const CHROME_START = Object.freeze({ portWaitMs: 60000, pageWaitMs: 30000, pollMs: 100, launches: 2 })

const realDeps = {
  spawn: (chromePath, args) => spawn(chromePath, args, { stdio: 'ignore' }),
  sleep,
  now: () => Date.now(),
  fetchJson: async (url) => (await fetch(url)).json(),
}

/** Start Chrome headless with remote debugging on a free port, trying again once when a start does not come up (see CHROME_START). The profile is a new temp dir, removed by close().
 *  `deps` (spawn, sleep, now, fetchJson) are for the test that proves the waits and the retry with a Chrome that is slow, a Chrome that never comes up and a Chrome that exits. */
export async function launchChrome(chromePath, { noSandbox = false, start = CHROME_START } = {}, deps = {}) {
  const d = { ...realDeps, ...deps }
  const failures = []
  for (let launch = 1; launch <= start.launches; launch++) {
    try {
      return await launchChromeOnce(chromePath, noSandbox, start, d)
    } catch (err) {
      failures.push(err instanceof Error ? err.message : String(err))
    }
  }
  throw new Error(start.launches > 1 ? `Chrome could not be started in ${start.launches} launches: ${failures.map((f, i) => `launch ${i + 1}: ${f}`).join('; ')}` : failures[0])
}

async function launchChromeOnce(chromePath, noSandbox, start, d) {
  const profile = mkdtempSync(join(tmpdir(), 'sutra-layout-chrome-'))
  const args = [
    '--headless=new',
    '--remote-debugging-port=0',
    `--user-data-dir=${profile}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--hide-scrollbars',
    '--mute-audio',
    '--disable-extensions',
    '--disable-background-networking',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    'about:blank',
  ]
  if (noSandbox) args.push('--no-sandbox')
  const child = d.spawn(chromePath, args)
  let exited = false
  child.on('exit', () => {
    exited = true
  })

  const removeProfile = () => {
    // never remove anything but the directory this function created under the OS temp dir
    if (profile.startsWith(tmpdir())) rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  }
  const killNow = () => {
    try {
      if (!exited) child.kill('SIGKILL')
    } catch {
      /* already gone */
    }
    try {
      removeProfile()
    } catch {
      /* best effort at process exit */
    }
  }
  process.once('exit', killNow)

  const close = async () => {
    process.off('exit', killNow)
    if (!exited) {
      child.kill('SIGTERM')
      for (let i = 0; i < 30 && !exited; i++) await d.sleep(100)
      if (!exited) child.kill('SIGKILL')
    }
    try {
      removeProfile()
    } catch (e) {
      // on Windows a process of Chrome can hold a file of its folder for some seconds more: a folder that stays behind says nothing about the pages
      console.warn(`layout audit: the folder of this browser stays behind: ${e.message}`)
    }
  }

  try {
    let port = 0
    const portDeadline = d.now() + start.portWaitMs
    while (!port && d.now() < portDeadline) {
      if (exited) throw new Error('Chrome exited before it opened its debugging port')
      const file = join(profile, 'DevToolsActivePort')
      if (existsSync(file)) port = Number(readFileSync(file, 'utf8').split('\n')[0])
      if (!port) await d.sleep(start.pollMs)
    }
    if (!port) throw new Error(`Chrome did not open its debugging port in ${start.portWaitMs / 1000}s`)
    let wsUrl = ''
    const pageDeadline = d.now() + start.pageWaitMs
    while (!wsUrl && d.now() < pageDeadline) {
      try {
        const targets = await d.fetchJson(`http://127.0.0.1:${port}/json`)
        wsUrl = targets.find((t) => t.type === 'page')?.webSocketDebuggerUrl ?? ''
      } catch {
        /* not up yet */
      }
      if (!wsUrl) await d.sleep(start.pollMs)
    }
    if (!wsUrl) throw new Error(`Chrome has no page target after ${start.pageWaitMs / 1000}s`)
    return { port, wsUrl, close }
  } catch (err) {
    await close()
    throw err
  }
}

/** A protocol session over one WebSocket: send(method, params), on(event, fn) -> off, once(event). */
export async function connect(wsUrl) {
  const ws = new WebSocket(wsUrl)
  await new Promise((ok, fail) => {
    ws.onopen = ok
    ws.onerror = () => fail(new Error('could not open the DevTools WebSocket'))
  })
  let nextId = 0
  const pending = new Map()
  const handlers = new Map()
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data)
    if (d.id && pending.has(d.id)) {
      const p = pending.get(d.id)
      pending.delete(d.id)
      if (d.error) p.fail(new Error(`${p.method}: ${d.error.message}`))
      else p.ok(d.result)
    } else if (d.method) {
      for (const fn of [...(handlers.get(d.method) ?? [])]) fn(d.params ?? {})
    }
  }
  ws.onclose = () => {
    for (const p of pending.values()) p.fail(new Error('the DevTools WebSocket closed'))
    pending.clear()
  }
  const send = (method, params = {}, timeoutMs = 30000) =>
    new Promise((ok, fail) => {
      const id = ++nextId
      const timer = setTimeout(() => {
        pending.delete(id)
        fail(new Error(`${method}: no answer in ${timeoutMs}ms`))
      }, timeoutMs)
      pending.set(id, { method, ok: (v) => (clearTimeout(timer), ok(v)), fail: (e) => (clearTimeout(timer), fail(e)) })
      ws.send(JSON.stringify({ id, method, params }))
    })
  const on = (event, fn) => {
    if (!handlers.has(event)) handlers.set(event, new Set())
    handlers.get(event).add(fn)
    return () => handlers.get(event).delete(fn)
  }
  const once = (event, timeoutMs = 30000) =>
    new Promise((ok, fail) => {
      const timer = setTimeout(() => (off(), fail(new Error(`${event}: not seen in ${timeoutMs}ms`))), timeoutMs)
      const off = on(event, (p) => (clearTimeout(timer), off(), ok(p)))
    })
  return { send, on, once, close: () => ws.close() }
}

/** The read-only guard. Every non-GET request to `*\/api/*` is failed before it leaves the browser and recorded in `writes`, EXCEPT the ones `permit(keys)` named
 *  (`METHOD /path`, steps.mjs writeKey): those go on to the fixture server, which answers them only inside the page's scope, and are recorded in `allowed`. `permit` is
 *  per page (auditPage sets it before the page loads and clears it after); a tab starts with nothing permitted. */
export async function installReadOnlyGuard(session) {
  const writes = []
  const allowed = []
  let permitted = new Set()
  session.on('Fetch.requestPaused', (p) => {
    const { method, url } = p.request
    if (method === 'GET') {
      session.send('Fetch.continueRequest', { requestId: p.requestId }).catch(() => {})
    } else if (permitted.has(writeKey(method, url))) {
      allowed.push({ method, url })
      session.send('Fetch.continueRequest', { requestId: p.requestId }).catch(() => {})
    } else {
      writes.push({ method, url })
      session.send('Fetch.failRequest', { requestId: p.requestId, errorReason: 'BlockedByClient' }).catch(() => {})
    }
  })
  await session.send('Fetch.enable', { patterns: [{ urlPattern: '*/api/*', requestStage: 'Request' }] })
  return {
    writes,
    allowed,
    permit(keys) {
      permitted = new Set(keys)
    },
  }
}

/** In-flight request tracking for network idle. The SSE feed never finishes, so it does not count. */
export async function trackNetwork(session) {
  const inflight = new Set()
  const state = { last: Date.now() }
  const counts = (p) => !(p.type === 'EventSource' || p.type === 'WebSocket' || /\/api\/events(\?|$)/.test(p.request?.url ?? ''))
  session.on('Network.requestWillBeSent', (p) => {
    if (counts(p)) inflight.add(p.requestId)
    state.last = Date.now()
  })
  const done = (p) => {
    inflight.delete(p.requestId)
    state.last = Date.now()
  }
  session.on('Network.loadingFinished', done)
  session.on('Network.loadingFailed', done)
  await session.send('Network.enable')
  return {
    async idle({ quietMs, capMs }) {
      const start = Date.now()
      while (Date.now() - start < capMs) {
        if (inflight.size === 0 && Date.now() - state.last >= quietMs) return true
        await sleep(50)
      }
      return false
    },
  }
}

/** Evaluate `expression` in the page and return its value; a thrown error becomes a harness error. */
export async function evaluate(session, expression, { awaitPromise = false } = {}) {
  const r = await session.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise })
  if (r.exceptionDetails) throw new Error(`page script failed: ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}`)
  return r.result.value
}

/** A browser-level protocol session (it belongs to Chrome, not to a page): `Target.*` calls go through it. */
export async function connectBrowser(port) {
  const version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json()
  const browser = await connect(version.webSocketDebuggerUrl)
  await browser.send('Target.setDiscoverTargets', { discover: true }) // so closing a tab can be waited for
  return browser
}

/** The DevTools WebSocket of one page target. */
export const pageWsUrl = (port, targetId) => `ws://127.0.0.1:${port}/devtools/page/${targetId}`

/** Run `fn(tab)` in a tab that did not exist a moment ago and is gone when it returns (or throws).
 *
 *  Why a tab per page: the app opens three long-lived `GET /api/events` streams per document, and Chrome allows 6
 *  connections per host for the whole browser. Navigating ONE tab to about:blank leaves those sockets (and their
 *  idle keep-alive siblings) pinned: after three pages all six are taken and the main request of the fourth
 *  navigation waits for a socket forever (`Page.navigate: no answer in 30000ms`; measured with `lsof`: 6 established
 *  sockets before the fourth navigation, `Network.requestWillBeSent` for /webui/ and then nothing). Closing the tab
 *  gives the sockets back. `openTab(targetId)` turns a target into an audit tab (openAuditTab on its WebSocket); the
 *  caller owns Chrome and the browser session. */
export async function withFreshTab(browser, openTab, fn, { destroyedWithinMs = 5000 } = {}) {
  const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank' })
  let tab = null
  try {
    tab = await openTab(targetId)
    return await fn(tab)
  } finally {
    try {
      tab?.close()
    } catch {
      /* the socket is going away with the tab */
    }
    // armed before the close so the event cannot be missed; a tab that never reports is not worth failing the audit for
    const destroyed = new Promise((ok) => {
      const timer = setTimeout(() => (off(), ok()), destroyedWithinMs)
      const off = browser.on('Target.targetDestroyed', (p) => {
        if (p.targetId !== targetId) return
        clearTimeout(timer)
        off()
        ok()
      })
    })
    await browser.send('Target.closeTarget', { targetId })
    await destroyed
  }
}

/** One browser tab, ready to audit: protocol domains on, reduced motion, the read-only guard, network tracking. */
export async function openAuditTab(wsUrl) {
  const session = await connect(wsUrl)
  await session.send('Page.enable')
  await session.send('Runtime.enable')
  const guard = await installReadOnlyGuard(session)
  const net = await trackNetwork(session)
  let storageScript = null
  return {
    session,
    guard,
    net,
    /** localStorage entries (after clearing it) set on every new document BEFORE the app boots (exact, unlike emulated media: the app reads its theme and its Start style at boot). */
    async setStorage(entries) {
      if (storageScript) await session.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: storageScript })
      // cleared first: every tab of one run shares Chrome's profile, so the Start style one page set would otherwise reach the next page
      const source = `try { localStorage.clear(); for (const [k, v] of Object.entries(${JSON.stringify(entries)})) localStorage.setItem(k, v) } catch (e) {}`
      storageScript = (await session.send('Page.addScriptToEvaluateOnNewDocument', { source })).identifier
    },
    close: () => session.close(),
  }
}

/** Navigate the tab to `url` and resolve once the navigation has landed.
 *
 *  Two kinds of navigation end differently, and waiting on the wrong event hangs forever:
 *    - a new document (CDP answers with a `loaderId`) ends with `Page.loadEventFired`;
 *    - a hash-only change on the current document (no `loaderId`) never fires a load event: it ends with
 *      `Page.navigatedWithinDocument`.
 *  The listeners are armed BEFORE the request, because either event can arrive before the answer does. */
export async function navigate(session, url, { timeoutMs = 30000 } = {}) {
  const seen = { load: false, within: false }
  const wake = new Set()
  const arm = (event, key) =>
    session.on(event, () => {
      seen[key] = true
      for (const fn of [...wake]) fn()
    })
  const offs = [arm('Page.loadEventFired', 'load'), arm('Page.navigatedWithinDocument', 'within')]
  try {
    const nav = await session.send('Page.navigate', { url })
    if (nav.errorText) throw new Error(`could not load ${url}: ${nav.errorText}`)
    const key = nav.loaderId ? 'load' : 'within'
    if (seen[key]) return
    await new Promise((ok, fail) => {
      const done = () => {
        if (!seen[key]) return
        clearTimeout(timer)
        wake.delete(done)
        ok()
      }
      const timer = setTimeout(() => {
        wake.delete(done)
        fail(new Error(`${url}: no ${key === 'load' ? 'load event' : 'same-document navigation'} in ${timeoutMs}ms`))
      }, timeoutMs)
      wake.add(done)
    })
  } finally {
    for (const off of offs) off()
  }
}

const mouse = (session, type, x, y, extra = {}) => session.send('Input.dispatchMouseEvent', { type, x, y, button: 'none', ...extra })

/** Locate `target`, waiting up to `withinMs` for the app to draw it (a fetched list, a menu that animates in). A covered target is not waited for.
 *  A target that is found is not clicked where it was first seen: a row that slides in as its branch opens is read half way and the mouse then lands on the row that
 *  was there a frame ago (the node drawer's "Open <team>" button, in one run of three). It is located again `settleMs` later and clicked once two reads agree. */
async function locateWithWait(session, target, withinMs = 10000, settleMs = 60) {
  const start = Date.now()
  let seen = null
  for (;;) {
    const hit = await evaluate(session, locateExpression(target))
    if (hit.ok) {
      if (seen && seen.x === hit.x && seen.y === hit.y) return hit
      seen = hit
      if (Date.now() - start >= withinMs) return hit // it never came to rest in the time allowed: the click is the best that can be done, and the step's own check says what happened
      await sleep(settleMs)
      continue
    }
    seen = null
    if (hit.covered || Date.now() - start >= withinMs) return hit
    await sleep(100)
  }
}

/** Run read-only steps (steps.mjs) in order with real mouse events; stops at the first step that cannot be done. Returns the problems, as findings. */
export async function runSteps(tab, steps, settle, { findWithinMs = 10000 } = {}) {
  const { session } = tab
  for (const step of steps) {
    if ('unless' in step && (await evaluate(session, `document.querySelector(${JSON.stringify(step.unless)}) !== null`))) continue
    if ('wait' in step) {
      await sleep(step.wait)
      continue
    }
    const hit = await locateWithWait(session, targetOf(step), findWithinMs)
    if (!hit.ok) return [{ rule: 'interaction-failed', selector: describeStep(step), detail: hit.reason, severity: 'error' }]
    await mouse(session, 'mouseMoved', hit.x, hit.y)
    if (!('hover' in step)) {
      await mouse(session, 'mousePressed', hit.x, hit.y, { button: 'left', buttons: 1, clickCount: 1 })
      await mouse(session, 'mouseReleased', hit.x, hit.y, { button: 'left', buttons: 0, clickCount: 1 })
    }
    if ('type' in step) await session.send('Input.insertText', { text: step.type.text })
    await tab.net.idle({ quietMs: 250, capMs: Math.min(settle.capMs, 4000) })
    await sleep(settle.afterMs)
  }
  return []
}

/** Evaluate assertions in the page; a failing one is a `first-paint` finding named after it. */
export async function runAssertions(session, list, ctx) {
  const out = []
  for (const a of list) {
    let detail
    try {
      detail = assertionDetail(await evaluate(session, assertionExpression(a.expr, ctx)))
    } catch (err) {
      detail = `threw: ${err instanceof Error ? err.message : err}`
    }
    if (detail !== null) out.push({ rule: 'first-paint', selector: a.name, detail, severity: 'error' })
  }
  return out
}

/** Load `url` at a viewport and theme, wait until it is settled, and return what the collector measured.
 *  `tab` comes from openAuditTab. `page` is one entry of steps.mjs pagesOf: its `storage` is set before boot, its `assertions` run at first paint,
 *  its `steps` open what the page hides, its `after` assertions run on the opened page, and then the collector measures what is on screen.
 *  `allowWrites` is the list of `METHOD /path` keys (steps.mjs writeKey) the guard lets through for THIS page only (the keys of the page's scope; nothing by default, and
 *  run.mjs gives nothing to a live server); it is cleared again when the page has been measured.
 *  Returns { records, writes, allowed, problems } (writes = non-GET requests the guard refused; allowed = the permitted writes the page made; problems = failed assertions
 *  and failed steps, as findings).
 *  Every page starts from about:blank, so the storage script runs on a brand-new document and no screen inherits the
 *  previous route's state; because of that one invocation can walk every route and width. */
export async function auditPage(tab, { url, width, height, theme, config, state = 'live', page = { storage: {}, steps: [], assertions: [], after: [] }, allowWrites = [] }) {
  const { session } = tab
  await tab.setStorage({ [config.themeKey]: theme, ...page.storage })
  await session.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })
  await session.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })
  const writesBefore = tab.guard.writes.length
  const allowedBefore = tab.guard.allowed.length
  tab.guard.permit(allowWrites)
  try {
    await navigate(session, 'about:blank')
    await navigate(session, url)
    await evaluate(tab.session, 'document.fonts.ready.then(() => true)', { awaitPromise: true })
    await tab.net.idle(config.settle)
    await sleep(config.settle.afterMs)

    const ctx = { theme, width, state }
    const problems = await runAssertions(session, page.assertions, ctx)
    if (page.steps.length) {
      problems.push(...(await runSteps(tab, page.steps, config.settle)))
      await tab.net.idle(config.settle)
      await sleep(config.settle.afterMs)
      problems.push(...(await runAssertions(session, page.after, ctx)))
    }

    const records = await evaluate(session, collectExpression(config))
    return { records, writes: tab.guard.writes.slice(writesBefore), allowed: tab.guard.allowed.slice(allowedBefore), problems }
  } finally {
    tab.guard.permit([])
  }
}

/** Replace the current document with static HTML (used by the selftest: no server, no network). */
export async function setDocument(session, html) {
  await session.send('Page.navigate', { url: 'about:blank' })
  await sleep(100)
  const tree = await session.send('Page.getFrameTree')
  await session.send('Page.setDocumentContent', { frameId: tree.frameTree.frame.id, html })
}

/** PNG of the current page as a Buffer. */
export async function screenshot(session) {
  const r = await session.send('Page.captureScreenshot', { format: 'png' })
  return Buffer.from(r.data, 'base64')
}
