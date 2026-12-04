/** Tab heal: a tab that outlives a server restart (the old app's tab_heal.js).
 *
 *  The launch token is random per launch and never on disk (D81), so a restart kills the token of every tab still open:
 *  reads still work (they need no token), the SSE stream reconnects, the page looks healthy — and every write is refused
 *  with 401 `bad_token`. The only way a page ever gets a token is its own boot block (boot.ts), so this re-reads the
 *  page's HTML, pulls the fresh token out of the boot block, and hands it back so the client can repeat the one write
 *  that failed. No new server route: the token still reaches the page only through the boot block (D81).
 *
 *  `client.ts` owns the token and the retry; it calls `healToken` once on a dead-token write and tries again with the
 *  new token (see the integration snippet in the PR). This module is pure logic plus one same-origin GET, so it tests
 *  with a stubbed fetch and no document. */

const MAX_HTML = 2 * 1024 * 1024
/** boot.py TOKEN_MIN_LENGTH — a token shorter than this is never trusted. */
export const MIN_TOKEN = 16
/** At most one heal in this window, so a server that keeps refusing cannot make a loop (tab_heal.js GUARD_MS). */
export const GUARD_MS = 60 * 1000
const BLOCK = /<script\b[^>]*\bid\s*=\s*["']sutra-boot["'][^>]*>([\s\S]*?)<\/script\s*>/i
/** One leading slash, never "//host" or "/\host" (the same rule as the old sutra_ctx.js). */
const ROOT_RELATIVE = /^\/(?![/\\])[^\u0000-\u001f]*$/

const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)

export interface BootExpect {
  /** The boot block's page kind this tab is (boot.ts `page`, e.g. "webui"): a block of another page never hands its token over. */
  page: string
  /** The team the tab is on, "" off a team page; a block of another team is refused. */
  dept?: string
}

/** The fresh token from a page's HTML, or null. Accepts only a boot block of the same page kind and team as `expect`, a
 *  token of at least MIN_TOKEN characters, and an HTML text of at most MAX_HTML; anything else is null. */
export function parseBootToken(html: unknown, expect: BootExpect): string | null {
  if (typeof html !== 'string' || html.length > MAX_HTML || !isObj(expect)) return null
  const found = BLOCK.exec(html)
  if (found === null) return null
  let boot: unknown
  try {
    boot = JSON.parse(found[1])
  } catch {
    return null
  }
  if (!isObj(boot) || typeof boot.token !== 'string' || boot.token.length < MIN_TOKEN) return null
  if (typeof expect.page !== 'string' || boot.page !== expect.page) return null
  const bootDept = typeof boot.dept === 'string' ? boot.dept : ''
  const wantDept = typeof expect.dept === 'string' ? expect.dept : ''
  if (bootDept !== wantDept) return null
  return boot.token
}

/** An ApiError-shaped value that is the 401 `bad_token`: the dead-token refusal (tab_heal.js isDead). */
export function isDeadToken(error: unknown): boolean {
  return isObj(error) && error.status === 401 && error.code === 'bad_token'
}

/** The page's own path and query as a safe same-origin URL, or "" (tab_heal.js pagePath). */
export function pagePath(loc: { pathname?: string; search?: string } | undefined): string {
  const path = loc && typeof loc.pathname === 'string' ? loc.pathname : ''
  const query = loc && typeof loc.search === 'string' ? loc.search : ''
  const url = path + query
  return ROOT_RELATIVE.test(url) ? url : ''
}

export interface HealOptions {
  /** The page's own ORIGINAL fetch, so the dead token is never added to this read. */
  fetchFn: (url: string, init?: RequestInit) => Promise<Response>
  expect: BootExpect
  /** The token the tab has now: the same token read back is no cure, so it returns null then. */
  current: string
  /** For a test; default `location` and `Date.now`. */
  location?: { pathname?: string; search?: string }
  now?: () => number
}

// module guard: one heal at a time, callers that arrive while one runs share it; at most one per GUARD_MS
const guard: { last: number; inflight: Promise<string | null> | null } = { last: 0, inflight: null }

/** Forget the guard (a test). */
export function resetHeal(): void {
  guard.last = 0
  guard.inflight = null
}

/** Re-read the page's boot block and resolve to the fresh token, or null when it could not be healed (the old token is
 *  then left as it is, and the caller must not retry: the same token again is no cure). */
export function healToken(opts: HealOptions): Promise<string | null> {
  if (guard.inflight !== null) return guard.inflight
  const now = typeof opts.now === 'function' ? opts.now() : Date.now()
  if (guard.last !== 0 && now - guard.last < GUARD_MS) return Promise.resolve(null)
  const loc = opts.location ?? (typeof location !== 'undefined' ? location : undefined)
  const url = pagePath(loc)
  if (typeof opts.fetchFn !== 'function' || url === '') return Promise.resolve(null)
  guard.last = now
  const run = (async (): Promise<string | null> => {
    try {
      const res = await opts.fetchFn(url, { method: 'GET', cache: 'no-store', credentials: 'same-origin', headers: { Accept: 'text/html' } })
      if (!res || res.status !== 200) return null
      const html = await res.text()
      const token = parseBootToken(html, opts.expect)
      if (token === null || token === opts.current) return null
      return token
    } catch {
      return null
    }
  })()
  guard.inflight = run
  void run.then(() => {
    if (guard.inflight === run) guard.inflight = null
  })
  return run
}
