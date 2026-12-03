/** Minimal typed fetch client. Attaches the X-Sutra-Token header on every call
 *  (same-origin; the server's CSP allows connect-src 'self'). Session ids stay
 *  opaque — never parsed or constructed here. */
import { readBoot } from '../boot'

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

const boot = readBoot()

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers)
  headers.set('X-Sutra-Token', boot.token)
  if (init.body != null && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }
  const res = await fetch(path, { ...init, headers })
  if (!res.ok) {
    throw new ApiError(res.status, `${init.method ?? 'GET'} ${path} -> ${res.status}`)
  }
  if (res.status === 204) return undefined as T
  return (await res.json()) as T
}

export const api = {
  get: <T>(path: string): Promise<T> => request<T>(path),
  post: <T>(path: string, body?: unknown): Promise<T> =>
    request<T>(path, { method: 'POST', body: body == null ? undefined : JSON.stringify(body) }),
  token: boot.token,
  version: boot.version,
}
