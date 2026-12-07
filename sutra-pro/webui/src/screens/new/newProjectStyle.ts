/** How New project asks its questions, a per-viewer preference (Settings > Appearance, "New project"; deck screens 07 and 08).
 *
 *    form          the one-page form (deck 07), the default
 *    conversation  Asha asks the same questions one at a time (deck 08)
 *
 *  Kept in this browser only (localStorage `sutra:new-project-style`), like the theme (lib/theme.ts): every access is wrapped in
 *  try/catch, a pick that storage could not keep is held for this page, and the screen and the Settings group read the one store,
 *  so a change made in either (or in another window) reaches the other. */
import { useSyncExternalStore } from 'react'

export const NEW_PROJECT_STYLE_KEY = 'sutra:new-project-style'
export type NewProjectStyle = 'form' | 'conversation'
export const NEW_PROJECT_STYLES: ReadonlyArray<{ key: NewProjectStyle; label: string }> = [
  { key: 'form', label: 'Form' },
  { key: 'conversation', label: 'Conversation' },
]

const parse = (v: string | null): NewProjectStyle => (v === 'conversation' ? 'conversation' : 'form')

/** The pick when storage could not keep it; null while storage works. */
let held: NewProjectStyle | null = null
const listeners = new Set<() => void>()

export function getNewProjectStyle(): NewProjectStyle {
  if (held !== null) return held
  try {
    return parse(localStorage.getItem(NEW_PROJECT_STYLE_KEY))
  } catch {
    return 'form'
  }
}

export function setNewProjectStyle(style: NewProjectStyle): void {
  try {
    if (style === 'form') localStorage.removeItem(NEW_PROJECT_STYLE_KEY)
    else localStorage.setItem(NEW_PROJECT_STYLE_KEY, style)
    held = null
  } catch {
    held = style
  }
  for (const fn of [...listeners]) fn()
}

function subscribe(fn: () => void): () => void {
  listeners.add(fn)
  const onStorage = (e: StorageEvent): void => {
    if (e.key !== null && e.key !== NEW_PROJECT_STYLE_KEY) return
    held = null
    fn()
  }
  window.addEventListener('storage', onStorage)
  return () => {
    listeners.delete(fn)
    window.removeEventListener('storage', onStorage)
  }
}

/** The style as a React value. */
export function useNewProjectStyle(): NewProjectStyle {
  return useSyncExternalStore(subscribe, getNewProjectStyle, (): NewProjectStyle => 'form')
}
