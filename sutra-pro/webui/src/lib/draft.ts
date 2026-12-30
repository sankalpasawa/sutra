/** What was written and is not sent outlives the window: one draft for each chat and each request box, in this browser only (GAP-chat-comfort).
 *  A private window, or a store that is blocked or full, keeps no draft, and nothing ever throws to the page. */
import type { AttachmentRef } from '../api/attachments'

/** The words, and the files that the server already holds. A file of the computer itself cannot be kept. */
export interface Draft {
  text: string
  files: readonly AttachmentRef[]
}

const PREFIX = 'sutra:draft:'
const MAX_CHARS = 400000 // D638: longer than a message can be (MAX_MESSAGE_CHARS), so Send can say why an over-long one cannot go
const MAX_DRAFTS = 30
const TTL_MS = 14 * 24 * 60 * 60 * 1000
const PLACE = /^[A-Za-z0-9_-]{1,64}$/
const NONE: Draft = { text: '', files: [] }

function attempt<T>(fn: (s: Storage) => T, fallback: T): T {
  try {
    return fn(window.localStorage)
  } catch {
    return fallback
  }
}

/** A stored draft, or null when it is not one, or older than 14 days. */
function read(raw: string | null): (Draft & { at: number }) | null {
  try {
    const { t, f, at } = JSON.parse(raw ?? '') as { t?: unknown; f?: unknown; at?: unknown }
    if (typeof t !== 'string' || typeof at !== 'number' || Date.now() - at > TTL_MS) return null
    return { text: t.slice(0, MAX_CHARS), files: Array.isArray(f) ? (f as AttachmentRef[]) : [], at }
  } catch {
    return null
  }
}

export function loadDraft(place: string): Draft {
  if (!PLACE.test(place)) return NONE
  return attempt((s) => {
    const found = read(s.getItem(PREFIX + place))
    if (!found) s.removeItem(PREFIX + place)
    return found ?? NONE
  }, NONE)
}

export function saveDraft(place: string, { text, files }: Draft): void {
  if (!PLACE.test(place)) return
  if (text.trim() === '' && files.length === 0) return clearDraft(place)
  attempt((s) => {
    s.setItem(PREFIX + place, JSON.stringify({ t: text.slice(0, MAX_CHARS), ...(files.length ? { f: files } : {}), at: Date.now() }))
    prune(s)
  }, undefined)
}

export function clearDraft(place: string): void {
  if (PLACE.test(place)) attempt((s) => s.removeItem(PREFIX + place), undefined)
}

/** Only the newest ones stay. */
function prune(s: Storage): void {
  const keys = Array.from({ length: s.length }, (_, i) => s.key(i) ?? '').filter((k) => k.startsWith(PREFIX))
  keys
    .map((k) => ({ k, at: read(s.getItem(k))?.at ?? 0 }))
    .sort((a, b) => b.at - a.at)
    .forEach(({ k, at }, i) => (at === 0 || i >= MAX_DRAFTS) && s.removeItem(k))
}
