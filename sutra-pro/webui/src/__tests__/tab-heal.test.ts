import { beforeEach, describe, expect, it, vi } from 'vitest'
import { GUARD_MS, isDeadToken, pagePath, parseBootToken } from '../api/tabHeal'

const FRESH = 'fresh-token-abcdefghij' // >= 16 chars
const bootHtml = (token: string, page = 'webui', dept?: string): string =>
  `<!doctype html><html><head><script type="application/json" id="sutra-boot">${JSON.stringify({ page, token, ...(dept ? { dept } : {}) })}</script></head><body></body></html>`

/** A Response-like object with the given status and HTML body. */
const res = (status: number, html: string) => ({ status, text: async () => html }) as unknown as Response

// healToken keeps one module-level guard (one heal per window); every test loads a fresh copy of the module, so none sees another's guard
let healToken: typeof import('../api/tabHeal').healToken
beforeEach(async () => {
  vi.resetModules()
  ;({ healToken } = await import('../api/tabHeal'))
})

describe('parseBootToken', () => {
  it('reads the fresh token from a boot block of the same page and team', () => {
    expect(parseBootToken(bootHtml(FRESH), { page: 'webui' })).toBe(FRESH)
    expect(parseBootToken(bootHtml(FRESH, 'webui', 'cafe-site'), { page: 'webui', dept: 'cafe-site' })).toBe(FRESH)
  })
  it('refuses a block of another page or team, a short token, and non-HTML', () => {
    expect(parseBootToken(bootHtml(FRESH, 'dept'), { page: 'webui' })).toBeNull()
    expect(parseBootToken(bootHtml(FRESH, 'webui', 'other'), { page: 'webui', dept: 'cafe-site' })).toBeNull()
    expect(parseBootToken(bootHtml('short'), { page: 'webui' })).toBeNull()
    expect(parseBootToken('<html>no boot</html>', { page: 'webui' })).toBeNull()
    expect(parseBootToken(42 as never, { page: 'webui' })).toBeNull()
  })
})

describe('isDeadToken', () => {
  it('is the 401 bad_token refusal and nothing else', () => {
    expect(isDeadToken({ status: 401, code: 'bad_token' })).toBe(true)
    expect(isDeadToken({ status: 401, code: 'other' })).toBe(false)
    expect(isDeadToken({ status: 403, code: 'bad_token' })).toBe(false)
    expect(isDeadToken(new Error('x'))).toBe(false)
  })
})

describe('pagePath', () => {
  it('keeps a root-relative path and query, and refuses a protocol-relative one', () => {
    expect(pagePath({ pathname: '/work', search: '?q=1' })).toBe('/work?q=1')
    expect(pagePath({ pathname: '//evil.example', search: '' })).toBe('')
    expect(pagePath(undefined)).toBe('')
  })
})

describe('healToken', () => {
  const opts = (fetchFn: (url: string, init?: RequestInit) => Promise<Response>, current = 'old-token-000000000') => ({
    fetchFn,
    expect: { page: 'webui' as const },
    current,
    location: { pathname: '/work', search: '' },
    now: () => 1000,
  })

  it('re-reads the page and returns the fresh token, reading the page\'s own path without the dead token', async () => {
    const f = vi.fn(async (_url: string, _init?: RequestInit) => res(200, bootHtml(FRESH)))
    const token = await healToken(opts(f))
    expect(token).toBe(FRESH)
    const [url, init] = f.mock.calls[0]
    expect(url).toBe('/work')
    expect(init?.method).toBe('GET')
    expect(init?.cache).toBe('no-store')
  })

  it('returns null when the same token comes back (the same token is no cure)', async () => {
    const f = vi.fn(async () => res(200, bootHtml(FRESH)))
    expect(await healToken(opts(f, FRESH))).toBeNull()
  })

  it('returns null on a non-200 and leaves the guard so the next try is allowed later', async () => {
    const f = vi.fn(async () => res(503, ''))
    expect(await healToken(opts(f))).toBeNull()
  })

  it('heals at most once per guard window', async () => {
    const f = vi.fn(async () => res(200, bootHtml(FRESH)))
    expect(await healToken({ ...opts(f), now: () => 1000 })).toBe(FRESH)
    // a second attempt inside the window makes no request
    expect(await healToken({ ...opts(f), now: () => 1000 + GUARD_MS - 1 })).toBeNull()
    expect(f).toHaveBeenCalledTimes(1)
    // past the window it tries again
    expect(await healToken({ ...opts(f), now: () => 1000 + GUARD_MS + 1 })).toBe(FRESH)
    expect(f).toHaveBeenCalledTimes(2)
  })
})
