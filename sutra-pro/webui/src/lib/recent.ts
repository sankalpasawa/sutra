/** The projects opened lately, newest first, in this browser's storage. Every access may fail (a private window, blocked site data): the list is
 *  empty then, and the app works without it. */
export const RECENT_KEY = 'sutra:start-recent'
export const RECENT_MAX = 5

export function readIds(key: string): string[] {
  try {
    const raw = localStorage.getItem(key)
    const ids = raw ? (JSON.parse(raw) as unknown) : []
    return Array.isArray(ids) ? ids.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

export function writeIds(key: string, ids: readonly string[]): void {
  try {
    if (ids.length === 0) localStorage.removeItem(key)
    else localStorage.setItem(key, JSON.stringify(ids))
  } catch {
    /* no store: the list is not kept */
  }
}

/** `id` first, an earlier mention of it removed, cut to RECENT_MAX; an empty id is never kept. */
export function pushRecent(ids: readonly string[], id: string): string[] {
  const clean = id.trim()
  return clean ? [clean, ...ids.filter((x) => x !== clean)].slice(0, RECENT_MAX) : [...ids]
}
