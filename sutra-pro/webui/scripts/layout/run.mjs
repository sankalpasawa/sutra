#!/usr/bin/env node
// The layout audit CLI.
//
//   npm run test:layout                              fixture mode: audits dist/ served by fixture-server.mjs (needs `npm run build`)
//   LAYOUT_BASE=http://127.0.0.1:8781 npm run test:layout     live mode: audits a running server, GET only
//   npm run test:layout:live                         the same, but refuses to run without LAYOUT_BASE
//
// Env: LAYOUT_WIDTHS (default 1280,1024,768)  LAYOUT_THEMES (dark,light)  LAYOUT_ROUTES (comma list of hash routes)
//      LAYOUT_OUT (report dir, default webui/.layout)  CHROME_PATH  LAYOUT_REQUIRE=1 (no Chrome / no fixtures is a failure, not a skip)  LAYOUT_STRICT=0 (unmapped fixture reads are not findings)  LAYOUT_BASELINE (another baseline file: the selftest uses it)
//      LAYOUT_FAIL_ON_WARNING=1 (a warning, e.g. mixed control heights in a flex row, fails the run too; CI sets it so warnings stay at zero)
// Exit: 0 pass or skipped, 1 findings beyond the baseline (or a warning with LAYOUT_FAIL_ON_WARNING=1), 2 harness error.

import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import config from './config.mjs'
import { auditPage, findChrome, launchChrome, openAuditTab, screenshot } from './cdp.mjs'
import { startFixtureServer } from './fixture-server.mjs'
import { validateBaseline } from './baseline.mjs'
import { applyBaseline, judge } from './rules.mjs'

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
    width: p.width,
    theme: p.theme,
    n: p.findings.filter((f) => f.severity === 'error').length,
    w: p.findings.filter((f) => f.severity === 'warning').length,
    rules: [...new Set(p.findings.map((f) => f.rule))].join(' '),
  }))
  const rw = Math.max(5, ...rows.map((r) => r.route.length))
  console.log(`${pad('route', rw)}  width  theme  errors  warns  rules`)
  for (const r of rows) console.log(`${pad(r.route, rw)}  ${pad(r.width, 5)}  ${pad(r.theme, 5)}  ${pad(r.n, 6)}  ${pad(r.w, 5)}  ${r.rules}`)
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

  let fixtureServer = null
  let target = base
  if (!live) {
    const distDir = join(webui, 'dist')
    if (!existsSync(join(distDir, 'index.html'))) {
      console.error('dist/ is missing: run npm run build first')
      return 2
    }
    fixtureServer = await startFixtureServer({ distDir, fixturesDir: join(webui, 'src', 'test', 'fixtures', 'live') })
    if (fixtureServer.fixturesMissing) {
      await fixtureServer.close()
      return skip('fixtures missing: run after Q-JUNK (webui/src/test/fixtures/live/*.json)')
    }
    target = fixtureServer.url
  }

  const widths = list(process.env.LAYOUT_WIDTHS, config.widths.map(String)).map(Number)
  const themes = list(process.env.LAYOUT_THEMES, config.themes)
  const routes = list(process.env.LAYOUT_ROUTES, config.routes)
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
  try {
    const tab = await openAuditTab(chrome.wsUrl)
    console.log(`layout audit: ${live ? 'live' : 'fixtures'} ${target}  ${routes.length} routes x ${widths.length} widths x ${themes.length} themes`)
    for (const theme of themes) {
      for (const width of widths) {
        for (const route of routes) {
          fixtureServer?.takeLog() // forget what the previous page asked for
          const { records, writes } = await auditPage(tab, { url: `${target}/webui/#${route}`, width, height: config.height, theme, config })
          const findings = judge(records, config).map((f) => ({ ...f, route }))
          for (const w of writes) findings.push({ rule: 'non-get-request', selector: `${w.method} ${w.url}`, detail: 'the audit is read-only; a page issued a write', severity: 'error', route })
          if (fixtureServer) {
            const log = fixtureServer.takeLog()
            for (const w of log.writes) findings.push({ rule: 'non-get-request', selector: `${w.method} ${w.url}`, detail: 'the fixture server refused a write', severity: 'error', route })
            if (strict) for (const u of log.unmapped) findings.push({ rule: 'unmapped-read', selector: `GET ${u.url}`, detail: 'no fixture records this URL', severity: 'error', route })
          }
          const page = { route, width, theme, findings, screenshot: null }
          if (findings.some((f) => f.severity === 'error')) {
            const file = join('shots', `${slug(route)}-${width}-${theme}.png`)
            writeFileSync(join(outDir, file), await screenshot(tab.session))
            page.screenshot = join(outDir, file)
          }
          pages.push(page)
        }
      }
    }
    tab.close()
  } finally {
    await chrome.close()
    await fixtureServer?.close()
  }

  const all = pages.flatMap((p) => p.findings.map((f) => ({ ...f, width: p.width, theme: p.theme })))
  const { fresh, accepted, stale } = applyBaseline(all, baseline, routes)
  const report = {
    mode: live ? 'live' : 'fixtures',
    base: target,
    routes,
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
    const k = `${f.route}|${f.rule}|${f.selector}`
    if (seen.has(k)) continue
    seen.add(k)
    console.log(`  FAIL ${f.route} ${f.rule} ${f.selector}  ${f.detail}`)
  }
  const warned = new Set()
  for (const f of all) {
    const k = `${f.route}|${f.rule}|${f.selector}`
    if (f.severity !== 'warning' || warned.has(k)) continue
    warned.add(k)
    console.log(`  WARN ${f.route} ${f.rule} ${f.selector}  ${f.detail}`)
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
