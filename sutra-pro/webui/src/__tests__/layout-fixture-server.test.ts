// @vitest-environment node
import { injectBoot, loadFixtures, startFixtureServer } from '../../scripts/layout/fixture-server.mjs'
import type { FixtureServer } from '../../scripts/layout/fixture-server.mjs'

// The webui has no @types/node (and the audit adds no dependency), so the Node built-ins are loaded untyped.
/* eslint-disable @typescript-eslint/no-explicit-any */
const load = (name: string): Promise<any> => import(/* @vite-ignore */ name)
const { mkdirSync, mkdtempSync, rmSync, writeFileSync } = await load('node:fs')
const { tmpdir } = await load('node:os')
const { join } = await load('node:path')

/** The layout audit's fixture server (scripts/layout/fixture-server.mjs): serves the built app with the boot block,
 *  answers GET /api/* from recorded fixtures, refuses every write, and reports what nobody recorded. */

const INDEX = '<!doctype html><html><head><!--SUTRA-BOOT--></head><body><div id="root"></div><script type="module" src="./assets/app.js"></script></body></html>'

let root: string
let dist: string
let fixtures: string
let server: FixtureServer | null = null

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'layout-fixture-test-'))
  dist = join(root, 'dist')
  fixtures = join(root, 'fixtures')
  mkdirSync(join(dist, 'assets'), { recursive: true })
  mkdirSync(fixtures)
  writeFileSync(join(dist, 'index.html'), INDEX)
  writeFileSync(join(dist, 'assets', 'app.js'), 'console.log(1)')
  writeFileSync(join(fixtures, 'a.json'), JSON.stringify({ '/api/departments': [{ id: 'web' }], '/api/chats?limit=50': { rows: [] } }))
  writeFileSync(join(fixtures, 'b.json'), JSON.stringify({ '/api/needs-you': { items: null } }))
})
afterEach(async () => {
  await server?.close()
  server = null
  rmSync(root, { recursive: true, force: true })
})

const start = async (fixturesDir: string | string[] | undefined = fixtures) => {
  server = await startFixtureServer({ distDir: dist, fixturesDir })
  return server
}

describe('serving the built app', () => {
  it('serves index.html at /webui/ with the boot block in place of the marker, and every < escaped', async () => {
    const s = await start()
    const res = await fetch(`${s.url}/webui/`)
    const html = await res.text()
    expect(res.status).toBe(200)
    expect(html).not.toContain('<!--SUTRA-BOOT-->')
    const block = html.match(/<script type="application\/json" id="sutra-boot">(.*?)<\/script>/)
    expect(block).not.toBeNull()
    expect(JSON.parse(block![1]!)).toEqual({ page: 'webui', token: 'layout-fixture', version: '0.0.0-layout' })
    expect(injectBoot(INDEX, { page: 'x', token: '<t>', version: '1' })).toContain('\\u003ct>')
  })

  it('serves a built asset, redirects /webui to /webui/, and refuses to leave dist/', async () => {
    const s = await start()
    expect(await (await fetch(`${s.url}/webui/assets/app.js`)).text()).toBe('console.log(1)')
    const redirect = await fetch(`${s.url}/webui`, { redirect: 'manual' })
    expect([redirect.status, redirect.headers.get('location')]).toEqual([307, '/webui/'])
    writeFileSync(join(root, 'secret.txt'), 'no')
    expect((await fetch(`${s.url}/webui/..%2Fsecret.txt`)).status).toBe(404)
  })

  it('refuses a build whose index.html has no boot marker', () => {
    expect(() => injectBoot('<html></html>')).toThrow(/exactly once, found 0/)
  })
})

describe('GET /api/* from fixtures', () => {
  it('answers an exact recorded URL (path + query) from any fixture file, null values included', async () => {
    const s = await start()
    expect(await (await fetch(`${s.url}/api/departments`)).json()).toEqual([{ id: 'web' }])
    expect(await (await fetch(`${s.url}/api/chats?limit=50`)).json()).toEqual({ rows: [] })
    expect(await (await fetch(`${s.url}/api/needs-you`)).json()).toEqual({ items: null })
    expect(s.fixtureCount).toBe(3)
    expect(s.takeLog()).toEqual({ writes: [], unmapped: [] })
  })

  it('sends a string body as the raw text file it stands for, not as a quoted JSON string', async () => {
    writeFileSync(join(fixtures, 'c.json'), JSON.stringify({ '/api/artifact?name=prd.md&dept=web-design': '# Agent product requirements\n\n## Problem\n\nMail goes quiet.\n' }))
    const s = await start()
    const res = await fetch(`${s.url}/api/artifact?name=prd.md&dept=web-design`)
    expect(res.headers.get('content-type')).toBe('text/plain; charset=utf-8')
    expect(await res.text()).toBe('# Agent product requirements\n\n## Problem\n\nMail goes quiet.\n')
    expect((await fetch(`${s.url}/api/departments`)).headers.get('content-type')).toBe('application/json; charset=utf-8')
  })

  it('serves /view?name=&dept= (the sandboxed page preview) as the HTML of the file the fixtures record for that query, and reports one nobody recorded', async () => {
    writeFileSync(join(fixtures, 'c.json'), JSON.stringify({ '/api/artifact?name=site%2Findex.html&dept=bean-there': '<!doctype html><h1>Bean There</h1>' }))
    const s = await start()
    const res = await fetch(`${s.url}/view?name=site%2Findex.html&dept=bean-there`)
    expect([res.status, res.headers.get('content-type'), await res.text()]).toEqual([200, 'text/html; charset=utf-8', '<!doctype html><h1>Bean There</h1>'])
    expect(s.takeLog().unmapped).toEqual([])
    expect((await fetch(`${s.url}/view?name=other.html&dept=bean-there`)).status).toBe(404)
    expect(s.takeLog().unmapped).toEqual([{ method: 'GET', url: '/view?name=other.html&dept=bean-there' }])
  })

  it('answers an unmapped GET 404 and reports it as unmapped-read (a query string is part of the URL)', async () => {
    const s = await start()
    const miss = await fetch(`${s.url}/api/chats?limit=51`)
    expect(miss.status).toBe(404)
    expect(await fetch(`${s.url}/api/nope`).then((r) => r.status)).toBe(404)
    expect(s.takeLog().unmapped).toEqual([
      { method: 'GET', url: '/api/chats?limit=51' },
      { method: 'GET', url: '/api/nope' },
    ])
    expect(s.takeLog().unmapped).toEqual([]) // taking the log forgets it
  })

  it('holds /api/events open with a server.hello', async () => {
    const s = await start()
    const ctl = new AbortController()
    const res = await fetch(`${s.url}/api/events`, { signal: ctl.signal })
    expect(res.headers.get('content-type')).toBe('text/event-stream')
    const reader = res.body!.getReader()
    const first = new TextDecoder().decode((await reader.read()).value)
    expect(first).toBe('event: server.hello\ndata: {"type":"server.hello"}\n\n')
    ctl.abort()
  })
})

describe('fixture folders laid over each other (the empty state)', () => {
  let over: string
  beforeEach(() => {
    over = join(root, 'over')
    mkdirSync(over)
    // replaces a URL of the base, adds one the base does not have, and leaves the rest of the base alone
    writeFileSync(join(over, 'x.json'), JSON.stringify({ '/api/departments': [], '/api/only-when-empty': { total: 0 } }))
  })

  it('a later folder replaces an earlier folder URL and adds its own; the base keeps every other URL', async () => {
    const s = await start([fixtures, over])
    expect(await (await fetch(`${s.url}/api/departments`)).json()).toEqual([])
    expect(await (await fetch(`${s.url}/api/only-when-empty`)).json()).toEqual({ total: 0 })
    expect(await (await fetch(`${s.url}/api/chats?limit=50`)).json()).toEqual({ rows: [] })
    expect(await (await fetch(`${s.url}/api/needs-you`)).json()).toEqual({ items: null })
    expect(s.fixtureCount).toBe(4)
    expect(s.takeLog().unmapped).toEqual([])
  })

  it('the ORDER decides: the base laid over the overrides gives the base answer', () => {
    expect(loadFixtures([over, fixtures])!.get('/api/departments')).toEqual([{ id: 'web' }])
    expect(loadFixtures([fixtures, over])!.get('/api/departments')).toEqual([])
  })

  it('one folder missing anywhere in the list is "fixtures not written yet"', () => {
    expect(loadFixtures([fixtures, join(root, 'nope')])).toBeNull()
    expect(loadFixtures([join(root, 'nope'), fixtures])).toBeNull()
  })
})

describe('the server is read-only', () => {
  it('answers every write 405 and reports it', async () => {
    const s = await start()
    for (const method of ['POST', 'PATCH', 'PUT', 'DELETE']) {
      const res = await fetch(`${s.url}/api/departments`, { method, body: method === 'DELETE' ? undefined : '{}' })
      expect([method, res.status, res.headers.get('allow')]).toEqual([method, 405, 'GET'])
    }
    expect(s.takeLog().writes.map((w) => `${w.method} ${w.url}`)).toEqual(['POST /api/departments', 'PATCH /api/departments', 'PUT /api/departments', 'DELETE /api/departments'])
  })
})

describe('fixtures not written yet', () => {
  it('reports fixturesMissing and answers every GET /api/* 404 + unmapped-read, even a URL a fixture would have had', async () => {
    const s = await start(join(root, 'does-not-exist'))
    expect(s.fixturesMissing).toBe(true)
    expect(await fetch(`${s.url}/api/departments`).then((r) => r.status)).toBe(404)
    expect(s.takeLog().unmapped).toEqual([{ method: 'GET', url: '/api/departments' }])
    expect(loadFixtures(join(root, 'does-not-exist'))).toBeNull()
  })

  it('rejects a fixture file that is not an object of /api/ URLs', () => {
    writeFileSync(join(fixtures, 'bad.json'), '[1]')
    expect(() => loadFixtures(fixtures)).toThrow(/expected an object/)
    writeFileSync(join(fixtures, 'bad.json'), '{"/other":1}')
    expect(() => loadFixtures(fixtures)).toThrow(/not an \/api\/ url/)
  })
})
