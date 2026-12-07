#!/usr/bin/env node
// The layout audit CLI.
//
//   npm run test:layout                              fixture mode, BOTH states (full, then empty): audits dist/ served by fixture-server.mjs (needs `npm run build`)
//   LAYOUT_BASE=http://127.0.0.1:8781 npm run test:layout     live mode: audits a running server, GET only
//   npm run test:layout:live                         the same, but refuses to run without LAYOUT_BASE
//
// Env: LAYOUT_STATE (fixture mode: `full` (default), `empty`, or `full,empty`; also --state=... on the command line) -- `full` serves src/test/fixtures/live, `empty` serves it with
//      src/test/fixtures/live-empty laid over it (what the real server sends when there is nothing), so the empty screens are drawn too; a live server has the data it has (state `live`)
//      LAYOUT_WIDTHS (default 1280,1024,768)  LAYOUT_THEMES (dark,light)  LAYOUT_ROUTES (comma list: a route, or a page label `route [interaction name]`; a route also selects its interactions)
//      LAYOUT_ONLY=interactions (only the pages that open something, not the plain routes)
//      LAYOUT_OUT (report dir, default webui/.layout)  CHROME_PATH  LAYOUT_REQUIRE=1 (no Chrome / no fixtures is a failure, not a skip)  LAYOUT_STRICT=0 (unmapped fixture reads are not findings)  LAYOUT_BASELINE (another baseline file: the selftest uses it)
//      LAYOUT_FAIL_ON_WARNING=1 (a warning, e.g. mixed control heights in a flex row, fails the run too; CI sets it so warnings stay at zero)
// Exit: 0 pass or skipped, 1 findings beyond the baseline (or a warning with LAYOUT_FAIL_ON_WARNING=1), 2 harness error.

import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import config from './config.mjs'
import { auditPage, connectBrowser, findChrome, launchChrome, openAuditTab, pageWsUrl, screenshot, withFreshTab } from './cdp.mjs'
import { loadFixtures, loadScope, startFixtureServer } from './fixture-server.mjs'
import { validateBaseline } from './baseline.mjs'
import { applyBaseline, judge } from './rules.mjs'
import { pagesOf, unmadeWrites, validateSteps } from './steps.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const webui = resolve(here, '..', '..')
const outDir = process.env.LAYOUT_OUT ? resolve(process.env.LAYOUT_OUT) : join(webui, '.layout')

const list = (v, fallback) => (v ? v.split(',').map((s) => s.trim()).filter(Boolean) : fallback)
const slug = (s) => (s.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'home')

function pad(s, n) {
  s = String(s)
  return s.length >= n ? s : s + ' '.repeat(n - s.length)
}

function printTable(pages) {
  const rows = pages.map((p) => ({
    route: p.route,
    state: p.state,
    width: p.width,
    theme: p.theme,
    n: p.findings.filter((f) => f.severity === 'error').length,
    w: p.findings.filter((f) => f.severity === 'warning').length,
    rules: [...new Set(p.findings.map((f) => f.rule))].join(' '),
  }))
  const rw = Math.max(5, ...rows.map((r) => r.route.length))
  console.log(`${pad('route', rw)}  state  width  theme  errors  warns  rules`)
  for (const r of rows) console.log(`${pad(r.route, rw)}  ${pad(r.state, 5)}  ${pad(r.width, 5)}  ${pad(r.theme, 5)}  ${pad(r.n, 6)}  ${pad(r.w, 5)}  ${r.rules}`)
}

async function main() {
  if (Number(process.versions.node.split('.')[0]) < 22) {
    console.error('layout audit needs Node >= 22 (built-in WebSocket)')
    return 2
  }
  const required = process.env.LAYOUT_REQUIRE === '1'
  const base = (process.env.LAYOUT_BASE ?? '').replace(/\/+$/, '')
  const live = process.argv.includes('--live') || base !== ''
  if (process.argv.includes('--live') && !base) {
    console.error('test:layout:live needs LAYOUT_BASE, e.g. LAYOUT_BASE=http://127.0.0.1:8781')
    return 2
  }
  const skip = (why) => {
    console.log(`layout audit skipped: ${why}`)
    return required ? 1 : 0
  }

  const chromePath = findChrome()
  if (!chromePath) return skip('no Chrome found (set CHROME_PATH)')

  const distDir = join(webui, 'dist')
  const fixturesRoot = join(webui, 'src', 'test', 'fixtures')
  const scopesDir = join(fixturesRoot, config.scopeDir)
  if (!live && !existsSync(join(distDir, 'index.html'))) {
    console.error('dist/ is missing: run npm run build first')
    return 2
  }
  // the states to audit: a live server has the data it has; the fixture server serves the full set, or the empty one laid over it
  const stateFlag = process.argv.find((a) => a.startsWith('--state='))?.slice('--state='.length)
  const states = live ? ['live'] : list(stateFlag ?? process.env.LAYOUT_STATE, ['full'])
  const unknownState = states.find((s) => !Object.hasOwn(config.states, s))
  if (!live && (unknownState || states.length === 0)) {
    console.error(`LAYOUT_STATE: unknown state "${unknownState}" (use ${Object.keys(config.states).join(', ')}, comma separated)`)
    return 2
  }
  if (!live) {
    // `full` fixtures not written yet (before Q-JUNK) is a skip; a missing `live-empty` is a harness error, reported when its state starts
    if (states[0] === 'full' && loadFixtures(config.states.full.map((d) => join(fixturesRoot, d))) === null) return skip('fixtures missing: run after Q-JUNK (webui/src/test/fixtures/live/*.json)')
  }

  const widths = list(process.env.LAYOUT_WIDTHS, config.widths.map(String)).map(Number)
  const themes = list(process.env.LAYOUT_THEMES, config.themes)
  const pinnedRoutes = list(process.env.LAYOUT_ROUTES, null)
  // the pages of one state (steps.mjs pagesOf): every route, the ones that only exist when there is nothing (config.emptyRoutes), and the interactions
  // that open what a still page hides; LAYOUT_ROUTES keeps the pages that name a label or a route
  const pagesFor = (state) => pagesOf(config, { state, live, pinned: pinnedRoutes, only: process.env.LAYOUT_ONLY ?? null })
  for (const it of live ? [] : config.interactions ?? []) {
    const bad = validateSteps(it.steps)
    if (bad.length) {
      console.error(`config.mjs interaction "${it.name}": ${bad.join('; ')}`)
      return 2
    }
    try {
      loadScope(scopesDir, it.scopes ?? []) // a scope file that is missing or malformed fails the run before Chrome starts, never in the middle of it
    } catch (err) {
      console.error(`config.mjs interaction "${it.name}": ${err instanceof Error ? err.message : err}`)
      return 2
    }
  }
  const strict = process.env.LAYOUT_STRICT !== '0'
  const baseline = JSON.parse(readFileSync(process.env.LAYOUT_BASELINE ? resolve(process.env.LAYOUT_BASELINE) : join(here, 'baseline.json'), 'utf8'))
  const malformed = validateBaseline(baseline)
  if (malformed.length) {
    console.error(`baseline.json is malformed:\n  ${malformed.join('\n  ')}`)
    return 2
  }

  rmSync(outDir, { recursive: true, force: true })
  mkdirSync(join(outDir, 'shots'), { recursive: true })

  const chrome = await launchChrome(chromePath, { noSandbox: process.env.LAYOUT_NO_SANDBOX === '1' || (process.getuid?.() === 0) })
  const pages = []
  const startedAt = Date.now()
  let browser = null
  let target = base
  try {
    browser = await connectBrowser(chrome.port)
    // one tab per page, closed afterwards: see withFreshTab for why a shared tab hangs on the fourth navigation
    const openTab = (targetId) => openAuditTab(pageWsUrl(chrome.port, targetId))
    for (const state of states) {
      let fixtureServer = null
      if (!live) {
        fixtureServer = await startFixtureServer({ distDir, fixturesDir: config.states[state].map((d) => join(fixturesRoot, d)) })
        if (fixtureServer.fixturesMissing) {
          await fixtureServer.close()
          console.error(`state ${state}: a fixture folder is missing (${config.states[state].join(' + ')} under src/test/fixtures)`)
          return 2
        }
        target = fixtureServer.url
      }
      try {
        const pagesOfState = pagesFor(state)
        console.log(`layout audit: ${live ? 'live' : `fixtures (${state})`} ${target}  ${pagesOfState.length} pages x ${widths.length} widths x ${themes.length} themes`)
        for (const theme of themes) {
          for (const width of widths) {
            for (const spec of pagesOfState) {
              const route = spec.label
              fixtureServer?.takeLog() // forget what the previous page asked for
              // the ONLY writes of a run: the ones the scope of this page names, for this page alone (a live server has no scopes: interactions are never run against it)
              const scope = fixtureServer && spec.scopes.length ? loadScope(scopesDir, spec.scopes) : null
              fixtureServer?.scope(scope)
              // everything is decided while the tab is open, so a page with an error can be photographed
              let audited
              try {
                audited = await withFreshTab(browser, openTab, async (tab) => {
                  const { records, writes, problems } = await auditPage(tab, {
                    url: `${target}/webui/#${spec.route}`,
                    width,
                    height: config.height,
                    theme,
                    config,
                    state,
                    page: spec,
                    allowWrites: scope ? [...scope.writes.keys()] : [],
                  })
                  const found = [...judge(records, config), ...problems].map((f) => ({ ...f, route }))
                  for (const w of writes) found.push({ rule: 'non-get-request', selector: `${w.method} ${w.url}`, detail: 'the audit is read-only; a page issued a write', severity: 'error', route })
                  if (fixtureServer) {
                    const log = fixtureServer.takeLog()
                    for (const w of log.writes) found.push({ rule: 'non-get-request', selector: `${w.method} ${w.url}`, detail: 'the fixture server refused a write', severity: 'error', route })
                    if (strict) for (const u of log.unmapped) found.push({ rule: 'unmapped-read', selector: `GET ${u.url}`, detail: 'no fixture records this URL', severity: 'error', route })
                    // a scope exists so the page can reach the state AFTER a write: when it did not make each write, the state measured is not that one
                    for (const f of unmadeWrites(scope ? scope.writes.keys() : [], log.allowed)) found.push({ ...f, route })
                  }
                  return { findings: found, shot: found.some((f) => f.severity === 'error') ? await screenshot(tab.session) : null }
                })
              } finally {
                fixtureServer?.scope(null) // the next page is read-only again, whatever happened to this one
              }
              const { findings, shot } = audited
              const page = { route, state, width, theme, findings, screenshot: null }
              if (shot) {
                const file = join('shots', `${slug(route)}-${state}-${width}-${theme}.png`)
                writeFileSync(join(outDir, file), shot)
                page.screenshot = join(outDir, file)
              }
              pages.push(page)
            }
          }
        }
      } finally {
        await fixtureServer?.close()
      }
    }
  } finally {
    browser?.close()
    await chrome.close()
  }
  console.log(`layout audit: ${pages.length} pages in ${((Date.now() - startedAt) / 1000).toFixed(1)}s`)

  const all = pages.flatMap((p) => p.findings.map((f) => ({ ...f, state: p.state, width: p.width, theme: p.theme })))
  const { fresh, accepted, stale } = applyBaseline(all, baseline, [...new Set(pages.map((p) => p.route))])
  const report = {
    mode: live ? 'live' : 'fixtures',
    states,
    base: target,
    routes: [...new Set(pages.map((p) => p.route))],
    widths,
    themes,
    pages,
    summary: { fresh: fresh.length, accepted: accepted.length, staleBaseline: stale.length, warnings: all.filter((f) => f.severity === 'warning').length },
    fresh,
    stale,
  }
  writeFileSync(join(outDir, 'report.json'), JSON.stringify(report, null, 2) + '\n')

  printTable(pages)
  const seen = new Set()
  for (const f of fresh) {
    const k = `${f.state}|${f.route}|${f.rule}|${f.selector}`
    if (seen.has(k)) continue
    seen.add(k)
    console.log(`  FAIL [${f.state}] ${f.route} ${f.rule} ${f.selector}  ${f.detail}`)
  }
  const warned = new Set()
  for (const f of all) {
    const k = `${f.state}|${f.route}|${f.rule}|${f.selector}`
    if (f.severity !== 'warning' || warned.has(k)) continue
    warned.add(k)
    console.log(`  WARN [${f.state}] ${f.route} ${f.rule} ${f.selector}  ${f.detail}`)
  }
  for (const s of stale) console.log(`  STALE baseline entry ${s.route} ${s.rule} ${s.selector}: it no longer fires, remove it from baseline.json`)
  console.log(`layout audit: ${fresh.length} finding(s) beyond the baseline, ${accepted.length} accepted, ${stale.length} stale, ${report.summary.warnings} warning(s). report: ${join(outDir, 'report.json')}`)
  const warningsFail = process.env.LAYOUT_FAIL_ON_WARNING === '1' && report.summary.warnings > 0
  return fresh.length > 0 || stale.length > 0 || warningsFail ? 1 : 0
}

main().then(
  (code) => process.exit(code),
  (err) => {
    console.error('layout audit: harness error:', err instanceof Error ? err.stack : err)
    process.exit(2)
  },
)
