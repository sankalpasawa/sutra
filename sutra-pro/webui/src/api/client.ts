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
export const NO_ANSWER = 'Sutra Pro did not answer. Check that it is still open, then try again.'
/** What a call that did not go through says: the words of the refusal, or that nobody answered. */
export const errorWords = (err: unknown): string => (err instanceof Error && err.message ? err.message : 'That did not work. Try again.')

/** Why something could not be read, for a person, and what the program said about it, for whoever is asked for help. */
export function whatHappened(err: unknown): { text: string; detail: string } {
  if (err instanceof ApiError) {
    const busy = err.code === 'store_busy' || /database is (locked|busy)/i.test(err.message)
    // a fault inside of the server brings the words of the program, a refusal brings a sentence
    const text = busy ? 'The database is busy. Your work is safe.' : err.status === 500 ? 'Something went wrong in Sutra Pro. Your work is safe.' : err.message
    return { text, detail: `${err.status}${err.code ? ` ${err.code}` : ''}: ${err.message}` }
  }
  if (err instanceof TypeError && err.message === NO_ANSWER) return { text: NO_ANSWER, detail: String(err.cause ?? 'No answer came.') }
  return { text: 'Sutra Pro answered, but this page could not read the answer.', detail: String(err) }
}
/** The token of this window is not the server's, and the page brought no new one. */
const NO_TOKEN = 'This window was opened without its access token. Reload it from the app.'

/** The server's refusal as an ApiError. The message is the server's own words: of the `{error: {code, message, details}}` envelope, with the first thing that
 *  was wrong when a field was refused, or of the engine's `{ok: false, error: "..."}`. Without any, the plain words above. */
export async function apiErrorFrom(res: Response): Promise<ApiError> {
  const fallback = refusalText(res.status)
  try {
    const body: unknown = await res.json()
    const { ok, error: err } = (body && typeof body === 'object' ? body : {}) as { ok?: unknown; error?: unknown }
    if (ok === false && typeof err === 'string' && err.trim()) return new ApiError(res.status, err.trim())
    if (err && typeof err === 'object') {
      const { code, message, details } = err as { code?: unknown; message?: unknown; details?: { violations?: Array<{ message?: unknown }> } }
      let words = typeof message === 'string' && message.trim() ? message.trim() : fallback
      const why = details?.violations?.[0]?.message
      if (words === 'The request was refused' && typeof why === 'string' && why.trim()) words += `: ${why.trim()}`
      return new ApiError(res.status, isDeadToken({ status: res.status, code }) ? NO_TOKEN : words, typeof code === 'string' ? code : undefined, details)
    }
  } catch {
    // not JSON: keep the plain description
  }
  return new ApiError(res.status, fallback)
}

/** The answer to one call, or its refusal as an ApiError. */
async function answer(path: string, init: RequestInit = {}): Promise<Response> {
  let used = ''
  const attempt = async (): Promise<Response> => {
    used = currentToken
    const headers = new Headers(init.headers)
    headers.set('X-Sutra-Token', used)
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
        throw new TypeError(NO_ANSWER, { cause: err })
      },
    )
  }
  let res = await attempt()
  if (!res.ok) {
    const err = await apiErrorFrom(res)
    // after a server restart the launch token dies (401 bad_token); re-read the boot block and retry once (tabHeal.ts)
    if (!isDeadToken(err)) throw err
    // another call may have fetched the new token while this one was on its way
    const fresh = used !== currentToken ? currentToken : await healToken({ fetchFn: (url, init) => fetch(url, init), expect: { page: boot.page, dept: boot.dept }, current: used })
    if (!fresh) throw err
    currentToken = fresh
    res = await attempt()
    if (!res.ok) throw await apiErrorFrom(res)
  }
  return res
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await answer(path, init)
  return (res.status === 204 ? undefined : await res.json()) as T
}

export const api = {
  get: <T>(path: string): Promise<T> => request<T>(path),
  /** The answer itself, for what is not JSON: a text, a picture, a zip. It is always read anew. */
  raw: (path: string): Promise<Response> => answer(path, { cache: 'no-store' }),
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
