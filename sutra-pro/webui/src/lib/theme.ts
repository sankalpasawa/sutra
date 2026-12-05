/** Light/dark theme. The tokens support an explicit data-theme override of the
 *  prefers-color-scheme default; we persist the user's pick in localStorage and
 *  wrap every access in try/catch (private windows / blocked storage). */
const KEY = 'sutra:theme'
export type Theme = 'light' | 'dark' | 'system'

export function getTheme(): Theme {
  try {
    const v = localStorage.getItem(KEY)
    if (v === 'light' || v === 'dark') return v
  } catch {
    /* storage unavailable */
  }
  return 'system'
}

export function setTheme(theme: Theme): void {
  try {
    if (theme === 'system') localStorage.removeItem(KEY)
    else localStorage.setItem(KEY, theme)
  } catch {
    /* storage unavailable */
  }
  apply(theme)
}

export function effectiveTheme(): 'light' | 'dark' {
  const t = getTheme()
  if (t !== 'system') return t
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

export function toggleTheme(): 'light' | 'dark' {
  const next: 'light' | 'dark' = effectiveTheme() === 'dark' ? 'light' : 'dark'
  setTheme(next)
  return next
}

export function initTheme(): void {
  apply(getTheme())
}

function apply(theme: Theme): void {
  const el = document.documentElement
  if (theme === 'system') el.removeAttribute('data-theme')
  else el.setAttribute('data-theme', theme)
}
