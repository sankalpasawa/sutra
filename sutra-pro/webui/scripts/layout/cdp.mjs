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

/** Start Chrome headless with remote debugging on a free port. The profile is a new temp dir, removed by close(). */
export async function launchChrome(chromePath, { noSandbox = false } = {}) {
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
  const child = spawn(chromePath, args, { stdio: 'ignore' })
  let exited = false
  child.on('exit', () => {
    exited = true
  })

  const removeProfile = () => {
    // never remove anything but the directory this function created under the OS temp dir
    if (profile.startsWith(tmpdir())) rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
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
      for (let i = 0; i < 30 && !exited; i++) await sleep(100)
      if (!exited) child.kill('SIGKILL')
    }
    removeProfile()
  }

  try {
    let port = 0
    for (let i = 0; i < 150 && !port; i++) {
      if (exited) throw new Error('Chrome exited before it opened its debugging port')
      const file = join(profile, 'DevToolsActivePort')
      if (existsSync(file)) port = Number(readFileSync(file, 'utf8').split('\n')[0])
      if (!port) await sleep(100)
    }
    if (!port) throw new Error('Chrome did not open its debugging port in 15s')
    let wsUrl = ''
    for (let i = 0; i < 50 && !wsUrl; i++) {
      try {
        const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json()
        wsUrl = targets.find((t) => t.type === 'page')?.webSocketDebuggerUrl ?? ''
      } catch {
        /* not up yet */
      }
      if (!wsUrl) await sleep(100)
    }
    if (!wsUrl) throw new Error('Chrome has no page target')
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

/** The read-only guard. Every non-GET request to `*\/api/*` is failed before it leaves the browser and recorded. */
export async function installReadOnlyGuard(session) {
  const writes = []
  session.on('Fetch.requestPaused', (p) => {
    const { method, url } = p.request
    if (method !== 'GET') {
      writes.push({ method, url })
      session.send('Fetch.failRequest', { requestId: p.requestId, errorReason: 'BlockedByClient' }).catch(() => {})
    } else {
      session.send('Fetch.continueRequest', { requestId: p.requestId }).catch(() => {})
    }
  })
  await session.send('Fetch.enable', { patterns: [{ urlPattern: '*/api/*', requestStage: 'Request' }] })
  return { writes }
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
  let themeScript = null
  return {
    session,
    guard,
    net,
    async setTheme(themeKey, theme) {
      if (themeScript) await session.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: themeScript })
      // exact (unlike emulated media): the app reads this key before it boots
      const source = `try { localStorage.setItem(${JSON.stringify(themeKey)}, ${JSON.stringify(theme)}) } catch (e) {}`
      themeScript = (await session.send('Page.addScriptToEvaluateOnNewDocument', { source })).identifier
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

/** Load `url` at a viewport and theme, wait until it is settled, and return what the collector measured.
 *  `tab` comes from openAuditTab. Returns { records, writes } (writes = non-GET requests the page tried).
 *  Every page starts from about:blank, so the theme script runs on a brand-new document and no screen inherits the
 *  previous route's state; because of that one invocation can walk every route and width. */
export async function auditPage(tab, { url, width, height, theme, config }) {
  const { session } = tab
  await tab.setTheme(config.themeKey, theme)
  await session.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })
  await session.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })
  const writesBefore = tab.guard.writes.length

  await navigate(session, 'about:blank')
  await navigate(session, url)
  await evaluate(tab.session, 'document.fonts.ready.then(() => true)', { awaitPromise: true })
  await tab.net.idle(config.settle)
  await sleep(config.settle.afterMs)

  const records = await evaluate(session, collectExpression(config))
  return { records, writes: tab.guard.writes.slice(writesBefore) }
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
