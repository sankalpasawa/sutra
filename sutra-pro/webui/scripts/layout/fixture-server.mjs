// The fixture server: serves the BUILT app (dist/) at /webui/ with the launch boot block injected, and answers
// `GET /api/*` from recorded, live-shaped fixtures, so the layout audit runs with no Sutra server, no model quota and
// no data folder. Node `http` only; no dependency.
//
// Fixture format (src/test/fixtures/live/*.json): each file is ONE JSON object whose keys are exact request URLs
// (path + query string, e.g. "/api/departments" or "/api/chats?limit=50") and whose values are the response bodies.
// A read the real server refuses (a template the library does not list) is recorded as `{ "__status": 404, "body": ... }`: answered with that status, and it
// counts as recorded. Several files merge into one table. Nothing is guessed: a GET that no file names is a 404 AND is reported as
// `unmapped-read`, so a fixture that rots (the app asks for a URL nobody recorded) fails the audit.
//
// Read-only: any non-GET is answered 405 and reported as a write. `/api/events` is held open with a `server.hello`.
// The ONE exception is a SCOPE (steps.mjs, src/test/fixtures/layout-scopes/): while `server.scope(scope)` is set, the writes the scope lists are answered with the
// scope's own `{ status, body }` and reported in `allowed` (with the body the page sent); every other write is still a 405 and a `writes` entry. The scope's reads win
// over the fixtures (a trailing `*` makes a read a prefix: an id the page made up). `server.scope(null)` ends it. Nothing else ever writes.

import { createServer } from 'node:http'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { extname, join, resolve, sep } from 'node:path'
import { validateScope, writeKey } from './steps.mjs'

export const BOOT_MARKER = '<!--SUTRA-BOOT-->'
export const DEFAULT_BOOT = { page: 'webui', token: 'layout-fixture', version: '0.0.0-layout' }

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.map': 'application/json; charset=utf-8',
}

/** The url -> body table of every fixture file in `dir`; null when the folder does not exist (fixtures not written yet).
 *  `dir` may be a list of folders: they merge in order and a later folder's URL REPLACES an earlier one's. That is how the
 *  empty state is served: `live/` is the base and `live-empty/` holds only the URLs whose body is different when the
 *  server has nothing (plus any URL only an empty screen asks for). A missing folder anywhere in the list is null. */
export function loadFixtures(dir) {
  const dirs = Array.isArray(dir) ? dir : [dir]
  if (dirs.length === 0) return null
  const table = new Map()
  for (const d of dirs) {
    if (!d || !existsSync(d) || !statSync(d).isDirectory()) return null
    for (const name of readdirSync(d).sort()) {
      if (!name.endsWith('.json')) continue
      const parsed = JSON.parse(readFileSync(join(d, name), 'utf8'))
      if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error(`fixture ${name}: expected an object of { "<url>": <body> }`)
      for (const [url, body] of Object.entries(parsed)) {
        if (!url.startsWith('/api/')) throw new Error(`fixture ${name}: key ${JSON.stringify(url)} is not an /api/ url`)
        table.set(url, body)
      }
    }
  }
  return table
}

/** The scope of a page: the files `names` of `dir` (each `<name>.json`, a `{ writes, reads }`), merged in order (a later file's key replaces an earlier one's), as
 *  `{ writes: Map<'METHOD /path', { status, body }>, reads: Map<url, body> }`. Throws on a file that is missing or malformed: a page that names a scope it cannot get
 *  must fail loudly, never audit the wrong state. */
export function loadScope(dir, names) {
  const scope = { writes: new Map(), reads: new Map() }
  for (const name of names) {
    const file = join(dir, `${name}.json`)
    if (!/^[A-Za-z0-9._-]+$/.test(name) || !existsSync(file)) throw new Error(`scope ${name}: no such file ${file}`)
    const parsed = JSON.parse(readFileSync(file, 'utf8'))
    const problems = validateScope(parsed, name)
    if (problems.length) throw new Error(problems.join('; '))
    for (const [k, v] of Object.entries(parsed.writes ?? {})) scope.writes.set(k, v)
    for (const [k, v] of Object.entries(parsed.reads ?? {})) scope.reads.set(k, v)
  }
  return scope
}

/** The body a scope holds for `url`: the exact URL, else the longest `prefix*` that starts it; undefined when it holds none (null is an answer). */
export function scopedRead(reads, url) {
  if (reads.has(url)) return reads.get(url)
  let best = null
  for (const key of reads.keys()) if (key.endsWith('*') && url.startsWith(key.slice(0, -1)) && (best === null || key.length > best.length)) best = key
  return best === null ? undefined : reads.get(best)
}

/** index.html with the boot block in place of the marker (every `<` escaped, as sutra_app/webhost/boot.py does). */
export function injectBoot(html, boot = DEFAULT_BOOT) {
  const found = html.split(BOOT_MARKER).length - 1
  if (found !== 1) throw new Error(`index.html must hold ${BOOT_MARKER} exactly once, found ${found}`)
  const payload = JSON.stringify(boot).replace(/</g, '\\u003c')
  return html.replace(BOOT_MARKER, `<script type="application/json" id="sutra-boot">${payload}</script>`)
}

/** Start the server. `fixturesDir` may be missing: then every GET /api/* is a 404 + `unmapped-read` and `fixturesMissing` is true. */
export async function startFixtureServer({ distDir, fixturesDir, port = 0, boot = DEFAULT_BOOT }) {
  const dist = resolve(distDir)
  const fixtures = loadFixtures(fixturesDir)
  const log = { writes: [], unmapped: [], allowed: [] }
  const sockets = new Set()
  let scope = null // the scope of the page being audited (server.scope), or null: read-only

  const server = createServer((req, res) => {
    const method = req.method ?? 'GET'
    const url = req.url ?? '/'
    const path = url.split('?')[0]
    const json = (status, body, headers = {}) => {
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers })
      res.end(JSON.stringify(body))
    }

    if (method !== 'GET') {
      const answer = scope?.writes.get(writeKey(method, url))
      if (!answer) {
        log.writes.push({ method, url })
        return json(405, { detail: 'the layout fixture server is read-only' }, { allow: 'GET' })
      }
      // a write this page's scope allows: keep the body the page sent (the audit checks the page really made it), answer with the scope's own words
      let raw = ''
      req.on('data', (chunk) => (raw += chunk))
      req.on('end', () => {
        let body = raw
        try {
          body = raw === '' ? null : JSON.parse(raw)
        } catch {
          /* not JSON: kept as the text it was */
        }
        log.allowed.push({ method, url, body })
        json(answer.status, answer.body)
      })
      return
    }

    if (path === '/api/events') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' })
      res.write(`event: server.hello\ndata: ${JSON.stringify({ type: 'server.hello' })}\n\n`)
      return // held open on purpose; close() destroys it
    }

    if (path.startsWith('/api/')) {
      const scoped = scope ? scopedRead(scope.reads, url) : undefined
      if (scoped !== undefined) return json(200, scoped)
      if (fixtures && fixtures.has(url)) {
        const body = fixtures.get(url)
        // a string is a text file the server reads out as it is (a Markdown document, a receipts.jsonl); anything else is JSON
        if (typeof body === 'string') {
          res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' })
          return res.end(body)
        }
        // a recorded refusal (see the header): the status the real server gives, not an unmapped read
        if (body && typeof body === 'object' && Number.isInteger(body.__status)) return json(body.__status, body.body)
        return json(200, body)
      }
      log.unmapped.push({ method, url })
      return json(404, { detail: 'unmapped-read' })
    }

    // the page preview frame (`/view?name=&dept=`, sandboxed): the server answers a file of the run as a page; here, the text of the file the
    // fixtures record for the same query under /api/artifact. An unrecorded one is reported like any other read nobody recorded.
    if (path === '/view') {
      const file = fixtures?.get(`/api/artifact${url.slice(path.length)}`)
      if (typeof file === 'string') {
        res.writeHead(200, { 'content-type': MIME['.html'], 'cache-control': 'no-store' })
        return res.end(file)
      }
      log.unmapped.push({ method, url })
      return json(404, { detail: 'unmapped-read' })
    }

    if (path === '/webui') {
      res.writeHead(307, { location: '/webui/' })
      return res.end()
    }
    if (path === '/webui/' || path === '/webui/index.html') {
      try {
        const html = injectBoot(readFileSync(join(dist, 'index.html'), 'utf8'), boot)
        res.writeHead(200, { 'content-type': MIME['.html'], 'cache-control': 'no-store' })
        return res.end(html)
      } catch (err) {
        return json(500, { detail: String(err instanceof Error ? err.message : err) })
      }
    }
    if (path.startsWith('/webui/')) {
      const file = resolve(dist, decodeURIComponent(path.slice('/webui/'.length)))
      if ((file === dist || file.startsWith(dist + sep)) && existsSync(file) && statSync(file).isFile()) {
        res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' })
        return res.end(readFileSync(file))
      }
    }
    return json(404, { detail: 'not found' })
  })
  server.on('connection', (s) => {
    sockets.add(s)
    s.on('close', () => sockets.delete(s))
  })

  await new Promise((ok, fail) => {
    server.once('error', fail)
    server.listen(port, '127.0.0.1', ok)
  })
  const address = server.address()
  const boundPort = typeof address === 'object' && address ? address.port : port

  return {
    url: `http://127.0.0.1:${boundPort}`,
    port: boundPort,
    fixturesMissing: fixtures === null,
    fixtureCount: fixtures ? fixtures.size : 0,
    /** Everything reported since the last call (and forget it): writes refused, GETs nobody recorded, writes a scope allowed (with the body the page sent). */
    takeLog() {
      const out = { writes: log.writes.splice(0), unmapped: log.unmapped.splice(0), allowed: log.allowed.splice(0) }
      return out
    },
    /** Allow the writes and answer the reads of `next` (a loadScope result) until it is called again; `null` is the read-only server. */
    scope(next) {
      scope = next ?? null
    },
    close() {
      return new Promise((done) => {
        for (const s of sockets) s.destroy()
        server.close(() => done())
      })
    },
  }
}
