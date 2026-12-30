/** Minimal typed fetch client. Attaches the X-Sutra-Token header on every call
 *  (same-origin; the server's CSP allows connect-src 'self'). Session ids stay
 *  opaque — never parsed or constructed here. */
import { readBoot } from '../boot'
import { answered, unanswered } from './reach'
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

/** What a refusal says that brings no words of its own. Pages show the words of an error, so no method and no path stand in them. */
export const refusalText = (status: number): string =>
  status === 404 ? 'It is not there any more.' : status === 503 ? 'Sutra Pro is busy. Try again in a moment.' : `Sutra Pro could not do that (fault ${status}). Try again.`
/** No answer at all. The browser's own words for it ("Failed to fetch") say nothing to a person. */
const SILENT = 'Sutra Pro did not answer. Check that it is still open, then try again.'

/** The server's refusal as an ApiError. The message is the server's own words from the
 *  `{error: {code, message, details}}` envelope; without one, the plain words above. */
export async function apiErrorFrom(res: Response): Promise<ApiError> {
  const fallback = refusalText(res.status)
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
    return fetch(path, { ...init, headers }).then(
      (res) => {
        answered()
        return res
      },
      (err: unknown) => {
        if (!(err instanceof TypeError)) throw err // the page itself gave the request up
        unanswered()
        throw new TypeError(SILENT)
      },
    )
  }
  let res = await attempt()
  if (!res.ok) {
    const err = await apiErrorFrom(res)
    // after a server restart the launch token dies (401 bad_token); re-read the boot block and retry once (tab_heal.js)
    if (!isDeadToken(err)) throw err
    const fresh = await healToken({ fetchFn: fetch, expect: { page: boot.page, dept: boot.dept }, current: currentToken })
    if (!fresh) throw err
    currentToken = fresh
    res = await attempt()
    if (!res.ok) throw await apiErrorFrom(res)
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
  /** `keepalive`: a deletion that is sent because the window closes still arrives. */
  del: <T>(path: string): Promise<T> => request<T>(path, { method: 'DELETE', keepalive: true }),
  get token() {
    return currentToken
  },
  version: boot.version,
}
