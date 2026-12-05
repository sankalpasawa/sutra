/** Minimal typed fetch client. Attaches the X-Sutra-Token header on every call
 *  (same-origin; the server's CSP allows connect-src 'self'). Session ids stay
 *  opaque — never parsed or constructed here. */
import { readBoot } from '../boot'
import { healToken, isDeadToken } from './tabHeal'

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    /** The server's error code (`{error: {code}}`), when it sent one. */
    public readonly code?: string,
    public readonly details?: unknown,
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

const boot = readBoot()
let currentToken = boot.token

/** The server's refusal as an ApiError. The message is the server's own words from the
 *  `{error: {code, message, details}}` envelope; without one, the method, path and status. */
export async function apiErrorFrom(res: Response, method: string, path: string): Promise<ApiError> {
  const fallback = `${method} ${path} -> ${res.status}`
  try {
    const body: unknown = await res.json()
    const err = body && typeof body === 'object' ? (body as { error?: unknown }).error : undefined
    if (err && typeof err === 'object') {
      const { code, message, details } = err as { code?: unknown; message?: unknown; details?: unknown }
      const words = typeof message === 'string' && message.trim() ? message.trim() : fallback
      return new ApiError(res.status, words, typeof code === 'string' ? code : undefined, details)
    }
  } catch {
    // not JSON: keep the plain description
  }
  return new ApiError(res.status, fallback)
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const attempt = async (): Promise<Response> => {
    const headers = new Headers(init.headers)
    headers.set('X-Sutra-Token', currentToken)
    if (init.body != null && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json')
    }
    return fetch(path, { ...init, headers })
  }
  let res = await attempt()
  if (!res.ok) {
    const err = await apiErrorFrom(res, init.method ?? 'GET', path)
    // after a server restart the launch token dies (401 bad_token); re-read the boot block and retry once (tab_heal.js)
    if (!isDeadToken(err)) throw err
    const fresh = await healToken({ fetchFn: fetch, expect: { page: boot.page, dept: boot.dept }, current: currentToken })
    if (!fresh) throw err
    currentToken = fresh
    res = await attempt()
    if (!res.ok) throw await apiErrorFrom(res, init.method ?? 'GET', path)
  }
  if (res.status === 204) return undefined as T
  return (await res.json()) as T
}

export const api = {
  get: <T>(path: string): Promise<T> => request<T>(path),
  post: <T>(path: string, body?: unknown): Promise<T> =>
    request<T>(path, { method: 'POST', body: body == null ? undefined : JSON.stringify(body) }),
  put: <T>(path: string, body?: unknown): Promise<T> =>
    request<T>(path, { method: 'PUT', body: body == null ? undefined : JSON.stringify(body) }),
  patch: <T>(path: string, body?: unknown): Promise<T> =>
    request<T>(path, { method: 'PATCH', body: body == null ? undefined : JSON.stringify(body) }),
  del: <T>(path: string): Promise<T> => request<T>(path, { method: 'DELETE' }),
  get token() {
    return currentToken
  },
  version: boot.version,
}
