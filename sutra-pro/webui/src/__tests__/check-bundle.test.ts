// @vitest-environment node
/** The build-time bundle scan (scripts/check-bundle.mjs): a sample string in dist/ fails `npm run build`.
 *  Two layers: the scanner finds a sentinel (as written and \uXXXX-escaped, in nested files, not in .map files), and the sentinel list
 *  itself is real: at least 20 strings, none of them in production source (so a sentinel can only come from sample data). */
import { findSamples } from '../../scripts/check-bundle.mjs'
import sentinelFile from '../../scripts/sample-sentinels.json'

// The webui has no @types/node, so the Node built-ins are loaded untyped (as layout-baseline.test.ts does).
/* eslint-disable @typescript-eslint/no-explicit-any */
const load = (name: string): Promise<any> => import(/* @vite-ignore */ name)
const fs = await load('node:fs')
const os = await load('node:os')
const path = await load('node:path')
const { execFileSync } = await load('node:child_process')

let dir = ''
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bundle-scan-'))
  fs.mkdirSync(path.join(dir, 'assets'))
})
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))

const put = (rel: string, text: string): void => fs.writeFileSync(path.join(dir, rel), text)
const here = path.dirname(new URL(import.meta.url).pathname)

describe('findSamples', () => {
  it('finds a sentinel in a built script, naming the file', () => {
    put('assets/index-abc.js', 'const a="Inbox digest agent";')
    expect(findSamples(dir, ['Inbox digest agent'])).toEqual([{ sentinel: 'Inbox digest agent', file: path.join('assets', 'index-abc.js') }])
  })

  it('finds a sentinel whose non-ASCII character the minifier wrote as an escape', () => {
    put('assets/chunk.js', 'x="Product brief \\u2014 overview"')
    expect(findSamples(dir, ['Product brief — overview']).map((h) => h.file)).toEqual([path.join('assets', 'chunk.js')])
  })

  it('finds one in css and html too, and reads nothing from a source map', () => {
    put('assets/a.css', '.x::after{content:"Landing hero"}')
    put('index.html', '<p>gmail-slack</p>')
    put('assets/a.js.map', '{"sourcesContent":["Inbox digest agent"]}')
    expect(findSamples(dir, ['Landing hero', 'gmail-slack', 'Inbox digest agent']).map((h) => h.sentinel).sort()).toEqual(['Landing hero', 'gmail-slack'])
  })

  it('finds nothing in a clean bundle', () => {
    put('assets/index.js', 'console.log("Sutra")')
    expect(findSamples(dir, ['Inbox digest agent'])).toEqual([])
  })
})

describe('the sentinel list and the script', () => {
  it('lists at least 20 distinct sentinels, none of which is production source', () => {
    const list: string[] = sentinelFile.sentinels
    expect(list.length).toBeGreaterThanOrEqual(20)
    expect(new Set(list).size).toBe(list.length)
    const sources = import.meta.glob('../**/*.{ts,tsx,css}', { query: '?raw', import: 'default', eager: true }) as Record<string, string>
    const production = Object.entries(sources)
      .filter(([k]) => k.startsWith('../') && !/\/(__tests__|e2e|test)\//.test(k))
      .map(([, v]) => v)
      .join('\n')
    expect(list.filter((s) => production.includes(s))).toEqual([])
  })

  it('exits 1 and names the string when dist/ holds one, and 0 when it does not', () => {
    const script = path.join(here, '..', '..', 'scripts', 'check-bundle.mjs')
    const list = path.join(here, '..', '..', 'scripts', 'sample-sentinels.json')
    put('assets/index.js', 'console.log("Sutra")')
    expect(execFileSync('node', [script, dir, list]).toString()).toContain('none found')
    put('assets/index.js', 'x="Weekly folder health"')
    let status = 0
    let stderr = ''
    try {
      execFileSync('node', [script, dir, list], { stdio: 'pipe' })
    } catch (e) {
      const err = e as { status: number; stderr: { toString(): string } }
      status = err.status
      stderr = err.stderr.toString()
    }
    expect(status).toBe(1)
    expect(stderr).toContain('"Weekly folder health"')
  })
})
