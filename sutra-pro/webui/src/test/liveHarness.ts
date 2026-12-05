/** The live fetch harness: stubs `fetch` by EXACT method + URL (path AND query string), records every call, and can boot the app
 *  "as served" so the real `LIVE` path runs without `vi.mock('../api/config')`.
 *
 *  A URL that is not in the table is a test failure, never a silent 404: `fetch` rejects with an Error naming the URL and the
 *  nearest keys (and the URL is also kept in `unmatched()`, because app code that swallows a failed fetch would otherwise hide it).
 *  Matching is equality on `METHOD url`, so a longer or shorter query string is a different URL. Test-only: never import this from
 *  production source (`src/test/` is outside the UI-stack gate for that reason).
 *
 *  Every POST/PATCH/DELETE in a test goes through this stub; nothing here reaches a server or spends model quota. */
import { vi } from 'vitest'

/** Anything JSON-serialisable (`object`, not an index-signature type, so typed fixtures such as interfaces are accepted). */
export type Json = object | string | number | boolean | null | undefined

export interface FetchInit extends RequestInit {
  url: string
}
export type Handler = (init: FetchInit) => Json | Response | Promise<Json | Response>
export type RouteTable = Record<string, Json | Handler>

export interface Call {
  method: string
  url: string
  body?: unknown
}

export interface Harness {
  /** Every fetch seen so far, in order (method, final URL, parsed JSON body when there was one). */
  calls(): Call[]
  /** `METHOD url` of every fetch that matched no key. */
  unmatched(): string[]
  /** URLs of every EventSource opened, in order (closed ones included). */
  streams(): string[]
  /** Push one SSE frame (`event: <type>`, data JSON-encoded) to every OPEN EventSource. */
  emit(type: string, data: unknown): void
  /** Put the real `fetch` / `EventSource` back. */
  restore(): void
}

const JSON_HEADERS = { 'Content-Type': 'application/json' }
const NO_BODY = new Set([204, 205, 304])

export function jsonResponse(body: unknown, status = 200): Response {
  if (NO_BODY.has(status) || body === undefined) return new Response(null, { status })
  return new Response(JSON.stringify(body), { status, headers: JSON_HEADERS })
}

/** The app's error envelope, `{error: {code, message}}` (what `apiErrorFrom` in api/client.ts reads). */
export function errorEnvelope(status: number, code: string, message: string): Response {
  return jsonResponse({ error: { code, message } }, status)
}

/** Inert stand-in for EventSource: opens no connection, keeps its listeners, and receives frames only from `emit`. */
class FakeEventSource {
  static all: FakeEventSource[] = []
  readonly url: string
  closed = false
  private listeners = new Map<string, Set<(e: Event) => void>>()
  constructor(url: string | URL) {
    this.url = String(url)
    FakeEventSource.all.push(this)
  }
  addEventListener(type: string, fn: (e: Event) => void): void {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set())
    this.listeners.get(type)!.add(fn)
  }
  removeEventListener(type: string, fn: (e: Event) => void): void {
    this.listeners.get(type)?.delete(fn)
  }
  close(): void {
    this.closed = true
  }
  dispatch(type: string, data: unknown): void {
    if (this.closed) return
    const frame = new MessageEvent(type, { data: JSON.stringify(data) })
    for (const fn of [...(this.listeners.get(type) ?? [])]) fn(frame)
  }
}

/** The URL the app asked for, as the path + query the server would see (an absolute same-origin URL is reduced to that). */
function finalUrl(input: RequestInfo | URL): string {
  const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
  if (!/^[a-z][a-z0-9+.-]*:/i.test(raw)) return raw
  const u = new URL(raw)
  return u.origin === window.location.origin ? u.pathname + u.search : raw
}

function parseBody(body: BodyInit | null | undefined): unknown {
  if (body == null) return undefined
  if (typeof body !== 'string') return body
  try {
    return JSON.parse(body)
  } catch {
    return body
  }
}

/** The keys closest to `want`: the longest shared prefix first (the method leads the key, so the same method ranks first). */
function nearest(keys: string[], want: string, count = 3): string[] {
  const shared = (a: string, b: string): number => {
    let i = 0
    while (i < a.length && i < b.length && a[i] === b[i]) i++
    return i
  }
  return [...keys].sort((a, b) => shared(b, want) - shared(a, want)).slice(0, count)
}

export function routeFetch(table: RouteTable): Harness {
  const routes = new Map<string, Json | Handler>(Object.entries(table).map(([k, v]) => [k.trim().replace(/\s+/g, ' '), v]))
  const calls: Call[] = []
  const unmatched: string[] = []
  const prevFetch = globalThis.fetch
  const prevEventSource = (globalThis as { EventSource?: unknown }).EventSource
  const hadEventSource = 'EventSource' in globalThis
  FakeEventSource.all = []

  const stub = async (input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> => {
    const method = (init.method ?? (typeof input === 'object' && 'method' in input ? input.method : 'GET')).toUpperCase()
    const url = finalUrl(input)
    const body = parseBody(init.body)
    calls.push(body === undefined ? { method, url } : { method, url, body })
    const key = `${method} ${url}`
    if (!routes.has(key)) {
      unmatched.push(key)
      throw new Error(`routeFetch: no route for ${key}. Nearest keys: ${nearest([...routes.keys()], key).join(' | ') || '(table is empty)'}`)
    }
    const entry = routes.get(key)
    const out = typeof entry === 'function' ? await (entry as Handler)({ ...init, method, url }) : entry
    if (out instanceof Response) return out.clone()
    return jsonResponse(out)
  }

  globalThis.fetch = stub as typeof fetch
  ;(globalThis as { EventSource?: unknown }).EventSource = FakeEventSource

  return {
    calls: () => calls.map((c) => ({ ...c })),
    unmatched: () => [...unmatched],
    streams: () => FakeEventSource.all.map((s) => s.url),
    emit: (type, data) => FakeEventSource.all.forEach((s) => s.dispatch(type, data)),
    restore: () => {
      globalThis.fetch = prevFetch
      if (hadEventSource) (globalThis as { EventSource?: unknown }).EventSource = prevEventSource
      else delete (globalThis as { EventSource?: unknown }).EventSource
      FakeEventSource.all = []
    },
  }
}

/** Module-mock factory for the interim `vi.mock('../api/config', async () => (await import('../test/liveHarness')).liveConfig())`:
 *  the real config module with `LIVE` forced true (its EVENT_TYPES, BOOT etc. stay real). */
export async function liveConfig(): Promise<typeof import('../api/config')> {
  const actual = await vi.importActual<typeof import('../api/config')>('../api/config')
  return { ...actual, LIVE: true }
}

export interface ServedBoot {
  page: string
  token: string
  version: string
  dept?: string
  avatars?: string
  archived?: boolean
  note?: string
}

/** Write the boot block the way the served page does (`<script type="application/json" id="sutra-boot">`, sutra_app/ui/boot.py),
 *  so `LIVE` is true with no `vi.mock`. api/config.ts and api/client.ts read it once when they load: call this BEFORE they are
 *  imported (`vi.resetModules()` then a dynamic `import()` gives a fresh graph). Returns a function that removes the block. */
export function bootServed(overrides: Partial<ServedBoot> = {}): () => void {
  const clear = (): void => document.getElementById('sutra-boot')?.remove()
  clear()
  const block = document.createElement('script')
  block.type = 'application/json'
  block.id = 'sutra-boot'
  block.textContent = JSON.stringify({ page: 'webui', token: 'test-token', version: '0.0.0-test', ...overrides })
  document.head.appendChild(block)
  return clear
}
