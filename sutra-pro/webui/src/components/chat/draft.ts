/** draft.ts — the composer keeps what the owner wrote: one draft per chat, per-viewer, in
 *  localStorage. Migration of sutra_app/ui/static/js/chat_draft.js (GAP-chat-comfort). Every
 *  storage call is wrapped: a private window, a blocked or full store just means no draft is kept,
 *  and nothing ever throws to the page (artifact storage rule). A draft never leaves the browser.
 */
const PREFIX = 'sutra:draft:'
const MODE_PREFIX = 'sutra:mode:'
const MAX_CHARS = 400000 // D638: longer than a message can be (MAX_MESSAGE_CHARS), so Send can say why an over-long one cannot go
const MAX_CHATS = 30
const TTL_MS = 14 * 24 * 60 * 60 * 1000
const SID = /^[A-Za-z0-9_-]{1,64}$/

export type ComposerMode = 'direct' | 'team'

const okSid = (sid: string): boolean => typeof sid === 'string' && SID.test(sid)
function store(): Storage | null {
  try {
    return window.localStorage
  } catch {
    return null
  }
}
function attempt<T>(fn: (s: Storage) => T, fallback: T): T {
  try {
    const s = store()
    return s ? fn(s) : fallback
  } catch {
    return fallback
  }
}

export function loadDraft(sid: string): string {
  if (!okSid(sid)) return ''
  return attempt((s) => {
    const raw = s.getItem(PREFIX + sid)
    if (typeof raw !== 'string') return ''
    let found: { t?: unknown; at?: unknown } | null = null
    try {
      found = JSON.parse(raw)
    } catch {
      found = null
    }
    if (!found || typeof found.t !== 'string' || typeof found.at !== 'number' || Date.now() - found.at > TTL_MS) {
      s.removeItem(PREFIX + sid)
      return ''
    }
    return found.t.slice(0, MAX_CHARS)
  }, '')
}

export function saveDraft(sid: string, text: string): void {
  if (!okSid(sid)) return
  if (text.trim() === '') {
    clearDraft(sid)
    return
  }
  attempt((s) => {
    s.setItem(PREFIX + sid, JSON.stringify({ t: text.slice(0, MAX_CHARS), at: Date.now() }))
    prune(s)
    return true
  }, false)
}

export function clearDraft(sid: string): void {
  if (!okSid(sid)) return
  attempt((s) => {
    s.removeItem(PREFIX + sid)
    return true
  }, false)
}

function prune(s: Storage): void {
  const kept: Array<[string, number]> = []
  const n = Number.isInteger(s.length) ? s.length : 0
  for (let i = 0; i < n; i += 1) {
    const k = s.key(i)
    if (typeof k !== 'string' || !k.startsWith(PREFIX)) continue
    let at = -1
    try {
      const f = JSON.parse(s.getItem(k) ?? '')
      at = f && typeof f.at === 'number' ? f.at : -1
    } catch {
      at = -1
    }
    if (at < 0 || Date.now() - at > TTL_MS) s.removeItem(k)
    else kept.push([k, at])
  }
  kept.sort((a, b) => b[1] - a[1])
  kept.slice(MAX_CHATS).forEach(([k]) => s.removeItem(k))
}

export function loadMode(sid: string): ComposerMode | '' {
  if (!okSid(sid)) return ''
  return attempt((s) => {
    let found: { m?: unknown; at?: unknown } | null = null
    try {
      found = JSON.parse(s.getItem(MODE_PREFIX + sid) ?? '')
    } catch {
      found = null
    }
    if (!found || (found.m !== 'direct' && found.m !== 'team') || typeof found.at !== 'number' || Date.now() - found.at > TTL_MS) return ''
    return found.m as ComposerMode
  }, '')
}

export function saveMode(sid: string, mode: ComposerMode): void {
  if (!okSid(sid) || (mode !== 'direct' && mode !== 'team')) return
  attempt((s) => {
    s.setItem(MODE_PREFIX + sid, JSON.stringify({ m: mode, at: Date.now() }))
    return true
  }, false)
}
