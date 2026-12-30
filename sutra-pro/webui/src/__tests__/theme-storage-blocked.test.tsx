/** FIX-WEB-SHELL 6: with localStorage throwing (a private window, blocked site data) the toggle switched to dark and could never switch back:
 *  setTheme() applied data-theme but getTheme() still said "system", so `effective` stayed what the OS says and every click computed the
 *  same next value. The pick is now held in memory for the page when storage cannot keep it. */
import { act, fireEvent, render, screen } from '@testing-library/react'
import type { ReactElement } from 'react'

const html = document.documentElement
const realStorage = Object.getOwnPropertyDescriptor(window, 'localStorage')
const realMatchMedia = window.matchMedia

/** A localStorage whose every method throws, as a blocked-storage browser's does. */
function blockStorage(): void {
  const boom = (): never => {
    throw new DOMException('blocked', 'SecurityError')
  }
  Object.defineProperty(window, 'localStorage', {
    configurable: true,
    value: { getItem: boom, setItem: boom, removeItem: boom, clear: boom, key: boom, length: 0 },
  })
}

function osIsDark(dark: boolean): void {
  window.matchMedia = ((query: string) => ({
    get matches() {
      return query.includes('dark') ? dark : false
    },
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia
}

beforeEach(() => {
  html.removeAttribute('data-theme')
  vi.resetModules() // a fresh store: the held pick of one test never leaks into the next
  blockStorage()
})
afterEach(() => {
  if (realStorage) Object.defineProperty(window, 'localStorage', realStorage)
  window.matchMedia = realMatchMedia
  html.removeAttribute('data-theme')
})

describe('the theme store with storage blocked', () => {
  it('the OS is light: the toggle goes dark, then light, then dark again, and the store agrees with what is drawn each time', async () => {
    osIsDark(false)
    const theme = await import('../lib/theme')
    theme.setTheme('system')
    expect(theme.effectiveTheme()).toBe('light')

    expect(theme.toggleTheme()).toBe('dark')
    expect(html.getAttribute('data-theme')).toBe('dark')
    expect(theme.getTheme()).toBe('dark')
    expect(theme.effectiveTheme()).toBe('dark')

    expect(theme.toggleTheme()).toBe('light') // used to answer "dark" again
    expect(html.getAttribute('data-theme')).toBe('light')
    expect(theme.getTheme()).toBe('light')
    expect(theme.effectiveTheme()).toBe('light')

    expect(theme.toggleTheme()).toBe('dark')
    expect(html.getAttribute('data-theme')).toBe('dark')
  })

  it('the OS is dark: the toggle goes light and back', async () => {
    osIsDark(true)
    const theme = await import('../lib/theme')
    expect(theme.toggleTheme()).toBe('light')
    expect(theme.effectiveTheme()).toBe('light')
    expect(theme.toggleTheme()).toBe('dark')
    expect(theme.effectiveTheme()).toBe('dark')
  })

  it('choosing System gives the page back to the OS', async () => {
    osIsDark(true)
    const theme = await import('../lib/theme')
    theme.setTheme('light')
    expect(theme.effectiveTheme()).toBe('light')
    theme.setTheme('system')
    expect(theme.getTheme()).toBe('system')
    expect(html.hasAttribute('data-theme')).toBe(false)
    expect(theme.effectiveTheme()).toBe('dark')
  })

  it('storage that fails once and then works: the next saved pick replaces the held one, and storage is read again', async () => {
    osIsDark(false)
    const saved = new Map<string, string>()
    let writes = 0
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      value: {
        getItem: (k: string) => saved.get(k) ?? null,
        setItem: (k: string, v: string) => {
          writes += 1
          if (writes === 1) throw new DOMException('quota', 'QuotaExceededError')
          saved.set(k, v)
        },
        removeItem: (k: string) => void saved.delete(k),
      },
    })
    const theme = await import('../lib/theme')
    theme.setTheme('dark') // not saved: held in memory
    expect(theme.getTheme()).toBe('dark')
    theme.setTheme('light') // saved
    expect(saved.get('sutra:theme')).toBe('light')
    expect(theme.getTheme()).toBe('light')
    saved.set('sutra:theme', 'dark') // another window wrote it: storage is the truth again
    expect(theme.getTheme()).toBe('dark')
  })

  it('a held pick gives way to a change made in another window (the storage event): storage is the truth again', async () => {
    osIsDark(false)
    const saved = new Map<string, string>()
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      value: {
        getItem: (k: string) => saved.get(k) ?? null,
        setItem: () => {
          throw new DOMException('quota', 'QuotaExceededError')
        },
        removeItem: (k: string) => void saved.delete(k),
      },
    })
    const theme = await import('../lib/theme')
    const seen: string[] = []
    const off = theme.subscribeTheme(() => seen.push(theme.getTheme()))
    theme.setTheme('dark') // not saved: held
    expect(theme.getTheme()).toBe('dark')
    saved.set('sutra:theme', 'light')
    act(() => void window.dispatchEvent(new StorageEvent('storage', { key: 'sutra:theme', newValue: 'light' })))
    expect(theme.getTheme()).toBe('light')
    expect(html.getAttribute('data-theme')).toBe('light')
    expect(seen).toEqual(['dark', 'light'])
    off()
  })

  it('the button the owner presses: its label and icon flip on every click', async () => {
    osIsDark(false)
    const { ThemeToggle } = await import('../components/shell/ThemeToggle')
    ;(await import('../lib/theme')).setTheme('light')
    const Toggle = (): ReactElement => <ThemeToggle />
    render(<Toggle />)
    const press = (): void => void act(() => void fireEvent.click(screen.getByRole('button')))
    expect(screen.getByRole('button', { name: 'Switch to dark theme' })).toBeInTheDocument()
    press()
    expect(screen.getByRole('button', { name: 'Switch to light theme' })).toBeInTheDocument()
    expect(html.getAttribute('data-theme')).toBe('dark')
    press()
    expect(screen.getByRole('button', { name: 'Switch to dark theme' })).toBeInTheDocument()
    expect(html.getAttribute('data-theme')).toBe('light')
    press()
    expect(screen.getByRole('button', { name: 'Switch to light theme' })).toBeInTheDocument()
  })

  it('the pick is applied on start-up from what storage says (nothing): the app is dark, whatever the OS says', async () => {
    osIsDark(false)
    const theme = await import('../lib/theme')
    theme.initTheme()
    expect(html.getAttribute('data-theme')).toBe('dark')
    expect(theme.effectiveTheme()).toBe('dark')
  })
})
