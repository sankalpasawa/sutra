#!/usr/bin/env node
// START-CLIP: the Start page is never cut off at the top. Narrow on purpose (rule R17 clipped-top of the layout audit is the general "nothing above the scroll origin" rule, proven on every page; this one stays as the fast check of one
// screen at five window sizes); it answers one question about one screen: with the scroller at scrollTop 0, is the heading, and everything else on the page, at
// or below the scroller's top edge? A column centred with plain `justify-content: center` on a scroller fails it as soon as the page is taller than the
// window: the part above the top cannot be scrolled to (measured: h1 top -11.6px at 1280x600).
//
//   npm run test:layout:start             fixture mode: serves dist/ (run `npm run build` first) with the recorded fixtures, GET only
//   LAYOUT_BASE=http://127.0.0.1:8781 npm run test:layout:start     a running server instead
//
// It measures at the four sizes the owner's brief names and at one short window where the page is certain to be taller than the window, and it fails when
// NO size overflowed (a check that could not have failed is not a check). Exit: 0 pass, 1 finding, 2 harness error.

import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import config from './config.mjs'
import { connectBrowser, evaluate, findChrome, launchChrome, navigate, openAuditTab, pageWsUrl, withFreshTab } from './cdp.mjs'
import { loadFixtures, startFixtureServer } from './fixture-server.mjs'

/** [width, height] of every window measured. The last is short on purpose: the page is taller than it at any width. */
export const START_VIEWPORTS = [
  [1440, 900],
  [1280, 800],
  [1024, 800],
  [768, 800],
  [1280, 500],
]

/** How far above the scroller's top an element may start and still count as reachable (sub-pixel rounding). */
export const TOLERANCE = 0.5

/** The page-side measurement, as one expression: the scroller, the heading, and the highest child of the scroller, at scrollTop 0. */
export const MEASURE_START = `(() => {
  const scroller = document.querySelector('.start')
  const heading = document.querySelector('.start h1')
  if (!scroller || !heading) return { found: false }
  scroller.scrollTop = 0
  const top = (el) => el.getBoundingClientRect().top
  const children = Array.from(scroller.children).filter((c) => c.getBoundingClientRect().height > 0)
  return {
    found: true,
    scrollerTop: top(scroller),
    scrollTop: scroller.scrollTop,
    h1Top: top(heading),
    h1Text: heading.textContent,
    highestChildTop: children.length ? Math.min(...children.map(top)) : null,
    scrollHeight: scroller.scrollHeight,
    clientHeight: scroller.clientHeight,
  }
})()`

/** Pure: what is wrong with one measurement ([] when nothing). `m` is MEASURE_START's answer; `viewport` is [width, height]. */
export function judgeStartClip(m, viewport) {
  const at = `${viewport[0]}x${viewport[1]}`
  if (!m || m.found !== true) return [`${at}: no .start page with a heading was found`]
  const out = []
  if (m.scrollTop !== 0) out.push(`${at}: the scroller would not sit at scrollTop 0 (${m.scrollTop})`)
  if (m.h1Top < m.scrollerTop - TOLERANCE) out.push(`${at}: the heading "${m.h1Text}" starts ${(m.scrollerTop - m.h1Top).toFixed(1)}px above the scroller's top edge and cannot be scrolled to`)
  if (m.highestChildTop !== null && m.highestChildTop < m.scrollerTop - TOLERANCE) out.push(`${at}: content starts ${(m.scrollerTop - m.highestChildTop).toFixed(1)}px above the scroller's top edge`)
  return out
}

/** Pure: did this window make the page taller than itself (so the check had something to catch)? */
export const overflowed = (m) => Boolean(m && m.found && m.scrollHeight > m.clientHeight + 1)

async function run() {
  const here = dirname(fileURLToPath(import.meta.url))
  const webui = resolve(here, '..', '..')
  const base = (process.env.LAYOUT_BASE ?? '').replace(/\/+$/, '')
  const chromePath = findChrome()
  if (!chromePath) {
    console.log('start-clip skipped: no Chrome found (set CHROME_PATH)')
    return process.env.LAYOUT_REQUIRE === '1' ? 1 : 0
  }
  const distDir = join(webui, 'dist')
  const fixturesDir = join(webui, 'src', 'test', 'fixtures', 'live')
  if (!base && !existsSync(join(distDir, 'index.html'))) {
    console.error('dist/ is missing: run npm run build first')
    return 2
  }
  if (!base && loadFixtures(fixturesDir) === null) {
    console.error('fixtures missing under src/test/fixtures/live')
    return 2
  }

  const server = base ? null : await startFixtureServer({ distDir, fixturesDir })
  const target = base || server.url
  const chrome = await launchChrome(chromePath, { noSandbox: process.env.LAYOUT_NO_SANDBOX === '1' || process.getuid?.() === 0 })
  const problems = []
  let overflows = 0
  let browser = null
  try {
    browser = await connectBrowser(chrome.port)
    for (const theme of config.themes) {
      for (const viewport of START_VIEWPORTS) {
        const m = await withFreshTab(
          browser,
          (id) => openAuditTab(pageWsUrl(chrome.port, id)),
          async (tab) => {
            await tab.setStorage({ [config.themeKey]: theme })
            await tab.session.send('Emulation.setDeviceMetricsOverride', { width: viewport[0], height: viewport[1], deviceScaleFactor: 1, mobile: false })
            await tab.session.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })
            await navigate(tab.session, 'about:blank')
            await navigate(tab.session, `${target}/webui/#/`)
            await evaluate(tab.session, 'document.fonts.ready.then(() => true)', { awaitPromise: true })
            await tab.net.idle(config.settle)
            return evaluate(tab.session, MEASURE_START)
          },
        )
        const found = judgeStartClip(m, viewport).map((p) => `[${theme}] ${p}`)
        if (overflowed(m)) overflows += 1
        console.log(`start-clip [${theme}] ${viewport[0]}x${viewport[1]}: h1 top ${m?.h1Top}, scroller top ${m?.scrollerTop}, scrollHeight ${m?.scrollHeight} / clientHeight ${m?.clientHeight}${found.length ? '  FAIL' : ''}`)
        problems.push(...found)
      }
    }
    if (overflows === 0) problems.push('no window made the page taller than itself, so this check could not have failed')
  } finally {
    browser?.close()
    await chrome.close()
    await server?.close()
  }
  for (const p of problems) console.log(`  FAIL ${p}`)
  console.log(`start-clip: ${problems.length} finding(s), ${overflows} measurement(s) with an overflowing page`)
  return problems.length ? 1 : 0
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  run().then(
    (code) => process.exit(code),
    (err) => {
      console.error('start-clip: harness error:', err instanceof Error ? err.stack : err)
      process.exit(2)
    },
  )
}
