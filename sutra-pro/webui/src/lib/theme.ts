/** Light/dark theme: the ONE store. The tokens support an explicit data-theme override of the
 *  prefers-color-scheme default; the user's pick lives in localStorage (`sutra:theme`, default
 *  `system`) and every access is wrapped in try/catch (private windows / blocked storage).
 *
 *  Everything that shows or follows the theme (the toggle, Settings > Appearance, the document
 *  frames) reads it through `useTheme()` / `subscribeTheme()`, so they cannot disagree: a change made
 *  anywhere (setTheme), in another window (the `storage` event) or by the OS while the mode is
 *  `system` (the `prefers-color-scheme` query) reaches all of them. index.html carries a tiny inline
 *  script with the same key that sets data-theme before first paint; a test pins the two together. */
import { useSyncExternalStore } from 'react'

export const THEME_KEY = 'sutra:theme'
export type Theme = 'light' | 'dark' | 'system'
const DARK_QUERY = '(prefers-color-scheme: dark)'

const parse = (v: string | null): Theme => (v === 'light' || v === 'dark' ? v : 'system')

/** The pick when storage could not keep it (a private window, blocked site data): held for this page so the toggle still switches both
 *  ways, and `getTheme()`, `effectiveTheme()` and `useTheme()` say what `data-theme` shows. `null` while storage works. */
let held: Theme | null = null

export function getTheme(): Theme {
  if (held !== null) return held
  try {
    return parse(localStorage.getItem(THEME_KEY))
  } catch {
    return 'system' // storage unavailable and nothing picked yet
  }
}

export function setTheme(theme: Theme): void {
  try {
    if (theme === 'system') localStorage.removeItem(THEME_KEY)
    else localStorage.setItem(THEME_KEY, theme)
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
  if (!booted) {
    booted = true
    retain()
  }
}

function apply(theme: Theme): void {
  const el = document.documentElement
  if (theme === 'system') el.removeAttribute('data-theme')
  else el.setAttribute('data-theme', theme)
}

/* ---- the subscription: one set of listeners, installed while anything is subscribed ---- */
const listeners = new Set<() => void>()
let holds = 0
let detach: (() => void) | null = null

function emit(): void {
  for (const fn of [...listeners]) fn()
}

function attach(): () => void {
  const onStorage = (e: StorageEvent): void => {
    if (e.key !== null && e.key !== THEME_KEY) return // key === null: storage.clear()
    held = null // storage works (it just said so), and it is the source of truth again
    apply(parse(e.newValue))
    emit()
  }
  window.addEventListener('storage', onStorage)
  const mq = window.matchMedia?.(DARK_QUERY)
  const onScheme = (): void => {
    if (getTheme() === 'system') emit() // an explicit pick does not follow the OS
  }
  mq?.addEventListener?.('change', onScheme)
  return () => {
    window.removeEventListener('storage', onStorage)
    mq?.removeEventListener?.('change', onScheme)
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
  const theme = useSyncExternalStore(subscribeTheme, getTheme, (): Theme => 'system')
  const effective = useSyncExternalStore(subscribeTheme, effectiveTheme, (): 'light' | 'dark' => 'light')
  return { theme, effective }
}
