/** What the Start page remembers for the one person looking at it, in this browser's storage (never on the server, never shared): the Start
 *  style (Combined, Calm or Asha), the projects picked lately, the open questions hidden from Home and the decisions kept. Every access is
 *  in try/catch (a private window or blocked site data throws or comes back empty) and the page works without any of it: a style that could
 *  not be stored is held for this page, the lists simply start empty. */
import { useSyncExternalStore } from 'react'

export type StartStyle = 'combined' | 'calm' | 'asha'
export const START_STYLE_KEY = 'sutra:start-style'
export const DEFAULT_START_STYLE: StartStyle = 'combined'
export const START_STYLES: ReadonlyArray<{ key: StartStyle; label: string; note: string }> = [
  { key: 'combined', label: 'Combined', note: 'Everything on one page: the composer with all its controls, your questions and the company chat.' },
  { key: 'calm', label: 'Calm', note: 'Only the question and the box, and one line when questions wait for you.' },
  { key: 'asha', label: 'Asha', note: 'Asha greets you above the composer, as the one you talk to.' },
]

const parseStyle = (v: string | null): StartStyle => (v === 'calm' || v === 'asha' ? v : DEFAULT_START_STYLE)

/** The pick when storage could not keep it: held for this page, so the choice still shows. `null` while storage works. */
let held: StartStyle | null = null
const listeners = new Set<() => void>()
const emit = (): void => {
  for (const fn of [...listeners]) fn()
}

export function getStartStyle(): StartStyle {
  if (held !== null) return held
  try {
    return parseStyle(localStorage.getItem(START_STYLE_KEY))
  } catch {
    return DEFAULT_START_STYLE
  }
}

export function setStartStyle(style: StartStyle): void {
  try {
    if (style === DEFAULT_START_STYLE) localStorage.removeItem(START_STYLE_KEY)
    else localStorage.setItem(START_STYLE_KEY, style)
    held = null
  } catch {
    held = style
  }
  emit()
}

function subscribe(fn: () => void): () => void {
  listeners.add(fn)
  const onStorage = (e: StorageEvent): void => {
    if (e.key === START_STYLE_KEY || e.key === null) fn() // another window changed it
  }
  window.addEventListener('storage', onStorage)
  return () => {
    listeners.delete(fn)
    window.removeEventListener('storage', onStorage)
  }
}

/** The style now, and a re-render when Settings (or another window) changes it. */
export function useStartStyle(): StartStyle {
  return useSyncExternalStore(subscribe, getStartStyle, () => DEFAULT_START_STYLE)
}

/* ------------------------------ lists of ids ------------------------------ */

/** A list of strings kept under `key`: [] when nothing is stored, the store throws or the value is not a list of strings. */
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
    /* no store: the list lives for this page only */
  }
}

/** The projects picked lately, newest first, at most RECENT_MAX. */
export const RECENT_KEY = 'sutra:start-recent'
export const RECENT_MAX = 5

/** Pure: `id` first, an earlier mention of it removed, cut to RECENT_MAX. An empty id (the org chat) is not a project and is never kept. */
export function pushRecent(ids: readonly string[], id: string): string[] {
  const clean = id.trim()
  if (!clean) return [...ids]
  return [clean, ...ids.filter((x) => x !== clean)].slice(0, RECENT_MAX)
}

/** The open questions the owner hid from Home (their chat message ids) and the decisions they kept (audit seq), by key. */
export const HIDDEN_QUESTIONS_KEY = 'sutra:start-hidden-questions'
export const KEPT_DECISIONS_KEY = 'sutra:start-kept-decisions'
