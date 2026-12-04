/** E2E setup: point the app's global fetch at a REAL running Sutra Pro server.
 *
 *  The app calls same-origin paths ("/api/..."), which jsdom cannot resolve, so every
 *  request is rewritten to E2E_BASE and carries the server's own launch token (read from
 *  the page the server serves, so writes would be accepted too — the suites only read).
 *  Without E2E_BASE every suite skips, so `npm test` (the unit run) is untouched. */
import '@testing-library/jest-dom/vitest'

declare const process: { env: Record<string, string | undefined> } | undefined
const envBase = typeof process !== 'undefined' ? (process?.env?.E2E_BASE ?? '') : ''
export const E2E_BASE = envBase.replace(/\/+$/, '')
export const E2E_ON = E2E_BASE.length > 0

/** The launch token the server injected into its page (<script id="sutra-boot">). */
let token = ''
export const e2eToken = (): string => token

const realFetch = globalThis.fetch.bind(globalThis)

/** Read the boot token once, so the client's dev token never reaches the server. */
async function readServerToken(): Promise<string> {
  try {
    const res = await realFetch(`${E2E_BASE}/webui/`)
    const html = await res.text()
    const block = /<script[^>]*id="sutra-boot"[^>]*>([\s\S]*?)<\/script>/i.exec(html)
    if (!block) return ''
    const parsed: unknown = JSON.parse(block[1])
    return parsed && typeof parsed === 'object' ? String((parsed as { token?: unknown }).token ?? '') : ''
  } catch {
    return ''
  }
}

if (E2E_ON) {
  beforeAll(async () => {
    token = await readServerToken()
    globalThis.fetch = ((input: RequestInfo | URL, init: RequestInit = {}) => {
      const path = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
      const url = /^https?:\/\//i.test(path) ? path : `${E2E_BASE}${path.startsWith('/') ? '' : '/'}${path}`
      const headers = new Headers(init.headers)
      if (token) headers.set('X-Sutra-Token', token)
      return realFetch(url, { ...init, headers })
    }) as typeof fetch
  })
}
