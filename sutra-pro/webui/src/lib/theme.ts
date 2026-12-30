/** Light/dark theme: the ONE store. The tokens support an explicit data-theme override of the
 *  prefers-color-scheme default; the user's pick lives in localStorage (`sutra:theme`; without
 *  a pick the app is dark, D896) and every access is wrapped in try/catch (private windows / blocked storage).
 *
 *  Everything that shows or follows the theme (the toggle, Settings > Appearance, the document
 *  frames) reads it through `useTheme()` / `subscribeTheme()`, so they cannot disagree: a change made
 *  anywhere (setTheme), in another window (the `storage` event) or by the OS while the mode is
 *  `system` (the `prefers-color-scheme` query) reaches all of them. index.html carries a tiny inline
 *  script with the same key that sets data-theme before first paint; a test pins the two together.
 *
 *  How much moves (`sutra:motion`) and how large the text is (`sutra:text`) are picks of the same kind, kept beside it: they stand on
 *  the root as data-motion and data-text. */
import { useSyncExternalStore } from 'react'

export const THEME_KEY = 'sutra:theme'
export type Theme = 'light' | 'dark' | 'system'
const DARK_QUERY = '(prefers-color-scheme: dark)'

const STILL_QUERY = '(prefers-reduced-motion: reduce)'

export const MOTION_KEY = 'sutra:motion'
/** `little`: faces stand still and nothing slides. `none`: nothing moves at all. */
export type Motion = 'all' | 'little' | 'none'
export const TEXT_KEY = 'sutra:text'
export type TextSize = 'small' | 'normal' | 'large'
export const NARROW_KEY = 'sutra:narrow'

const parse = (v: string | null): Theme => (v === 'light' || v === 'system' ? v : 'dark')

/** The pick when storage could not keep it (a private window, blocked site data): held for this page so the toggle still switches both
 *  ways, and `getTheme()`, `effectiveTheme()` and `useTheme()` say what `data-theme` shows. `null` while storage works. */
let held: Theme | null = null

export function getTheme(): Theme {
  if (held !== null) return held
  try {
    return parse(localStorage.getItem(THEME_KEY))
  } catch {
    return 'dark' // storage unavailable and nothing picked yet
  }
}

export function setTheme(theme: Theme): void {
  try {
    localStorage.setItem(THEME_KEY, theme)
    held = null
  } catch {
    held = theme // storage unavailable: keep the pick in memory for this page
  }
  apply(theme)
  emit()
}

export function effectiveTheme(): 'light' | 'dark' {
  const t = getTheme()
  if (t !== 'system') return t
  return window.matchMedia?.(DARK_QUERY).matches ? 'dark' : 'light'
}

export function toggleTheme(): 'light' | 'dark' {
  const next: 'light' | 'dark' = effectiveTheme() === 'dark' ? 'light' : 'dark'
  setTheme(next)
  return next
}

let booted = false
/** Applies the saved theme and keeps following it for the life of the page (other windows, the OS). */
export function initTheme(): void {
  apply(getTheme())
  applyPicks()
  if (!booted) {
    booted = true
    retain()
  }
}

function apply(theme: Theme): void {
  const el = document.documentElement
  if (theme === 'system') el.removeAttribute('data-theme')
  else el.setAttribute('data-theme', theme)
  nameGround()
}

/** Writes the ground of the look that is drawn into the page's theme-color, where the desktop window reads it (desktop/src/look.js). */
function nameGround(): void {
  const ground = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim()
  if (ground) document.querySelector('meta[name="theme-color"]')?.setAttribute('content', ground)
}

/* ---- a small pick that stands on the root as an attribute ---- */
const heldPicks = new Map<string, string>()
function read(key: string): string | null {
  const kept = heldPicks.get(key)
  if (kept !== undefined) return kept
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
function keep(key: string, value: string): void {
  try {
    localStorage.setItem(key, value)
    heldPicks.delete(key)
  } catch {
    heldPicks.set(key, value) // storage unavailable: it holds for this page
  }
  applyPicks()
  emit()
}
function applyPicks(): void {
  const el = document.documentElement
  const motion = read(MOTION_KEY)
  if (motion === 'all' || motion === 'little' || motion === 'none') el.setAttribute('data-motion', motion)
  else el.removeAttribute('data-motion')
  const text = getTextSize()
  if (text === 'normal') el.removeAttribute('data-text')
  else el.setAttribute('data-text', text)
}

/** Your pick of what moves; `system` follows the computer, and so does an app without a pick. */
function getMotionPick(): Motion | 'system' {
  const v = read(MOTION_KEY)
  return v === 'all' || v === 'little' || v === 'none' ? v : 'system'
}
/** What moves: your pick, and without one what the computer asks for. */
export function getMotion(): Motion {
  const pick = getMotionPick()
  if (pick !== 'system') return pick
  return window.matchMedia?.(STILL_QUERY).matches ? 'none' : 'all'
}
export const setMotion = (motion: Motion | 'system'): void => keep(MOTION_KEY, motion)

export function getTextSize(): TextSize {
  const v = read(TEXT_KEY)
  return v === 'small' || v === 'large' ? v : 'normal'
}
export const setTextSize = (size: TextSize): void => keep(TEXT_KEY, size)

/** Whether the sidebar is narrow beside a project, where the width belongs to the map. */
export const getNarrow = (): boolean => read(NARROW_KEY) !== 'off'
export const setNarrow = (on: boolean): void => keep(NARROW_KEY, on ? 'on' : 'off')

/* ---- the subscription: one set of listeners, installed while anything is subscribed ---- */
const listeners = new Set<() => void>()
let holds = 0
let detach: (() => void) | null = null

function emit(): void {
  for (const fn of [...listeners]) fn()
}

function attach(): () => void {
  const onStorage = (e: StorageEvent): void => {
    if (e.key === null || e.key === MOTION_KEY || e.key === TEXT_KEY || e.key === NARROW_KEY) {
      heldPicks.clear()
      applyPicks()
      emit()
    }
    if (e.key !== null && e.key !== THEME_KEY) return // key === null: storage.clear()
    held = null // storage works (it just said so), and it is the source of truth again
    apply(parse(e.newValue))
    emit()
  }
  window.addEventListener('storage', onStorage)
  const mq = window.matchMedia?.(DARK_QUERY)
  const onScheme = (): void => {
    if (getTheme() !== 'system') return // an explicit pick does not follow the OS
    nameGround()
    emit()
  }
  mq?.addEventListener?.('change', onScheme)
  const still = window.matchMedia?.(STILL_QUERY)
  still?.addEventListener?.('change', emit)
  return () => {
    window.removeEventListener('storage', onStorage)
    mq?.removeEventListener?.('change', onScheme)
    still?.removeEventListener?.('change', emit)
  }
}

function retain(): () => void {
  if (holds++ === 0) detach = attach()
  let released = false
  return () => {
    if (released) return
    released = true
    if (--holds === 0) {
      detach?.()
      detach = null
    }
  }
}

/** subscribeTheme(fn) -> unsubscribe. `fn` runs after every change of the theme or of what `system` resolves to. */
export function subscribeTheme(fn: () => void): () => void {
  listeners.add(fn)
  const release = retain()
  return () => {
    listeners.delete(fn)
    release()
  }
}

/** The theme as a React value: `theme` is the pick (light/dark/system), `effective` what is drawn. */
export function useTheme(): { theme: Theme; effective: 'light' | 'dark' } {
  const theme = useSyncExternalStore(subscribeTheme, getTheme, (): Theme => 'dark')
  const effective = useSyncExternalStore(subscribeTheme, effectiveTheme, (): 'light' | 'dark' => 'dark')
  return { theme, effective }
}

export const useMotionPick = (): Motion | 'system' => useSyncExternalStore(subscribeTheme, getMotionPick, (): 'system' => 'system')
export const useMotion = (): Motion => useSyncExternalStore(subscribeTheme, getMotion, (): Motion => 'all')
export const useTextSize = (): TextSize => useSyncExternalStore(subscribeTheme, getTextSize, (): TextSize => 'normal')
export const useNarrow = (): boolean => useSyncExternalStore(subscribeTheme, getNarrow, () => true)
