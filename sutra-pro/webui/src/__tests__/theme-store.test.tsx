import type { ReactElement } from 'react'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { AppearanceGroup } from '../screens/settings/AppearanceGroup'
import { DocFrame } from '../screens/project/DocFrame'
import { ThemeToggle } from '../components/shell/ThemeToggle'
import { THEME_KEY, effectiveTheme, setTheme, subscribeTheme, useTheme } from '../lib/theme'
import indexHtml from '../../index.html?raw'

const html = document.documentElement

/** A controllable prefers-color-scheme: dark query: `flip(true)` is the OS turning dark mode on. */
function stubScheme(initialDark: boolean): { flip: (dark: boolean) => void; restore: () => void } {
  const original = window.matchMedia
  let dark = initialDark
  const handlers = new Set<() => void>()
  window.matchMedia = ((query: string) => ({
    get matches() {
      return query.includes('dark') ? dark : false
    },
    media: query,
    addEventListener: (_t: string, h: () => void) => handlers.add(h),
    removeEventListener: (_t: string, h: () => void) => handlers.delete(h),
  })) as unknown as typeof window.matchMedia
  return {
    flip: (next) => {
      dark = next
      act(() => handlers.forEach((h) => h()))
    },
    restore: () => {
      window.matchMedia = original
    },
  }
}

/** A real Storage, in memory: this runner's `window.localStorage` has none of the Storage methods (Node's own web
 *  storage shadows jsdom's), the same workaround chat-draft.test.tsx uses. */
class MemoryStorage implements Storage {
  private map = new Map<string, string>()
  get length(): number {
    return this.map.size
  }
  clear(): void {
    this.map.clear()
  }
  getItem(k: string): string | null {
    return this.map.has(k) ? (this.map.get(k) as string) : null
  }
  key(i: number): string | null {
    return Array.from(this.map.keys())[i] ?? null
  }
  removeItem(k: string): void {
    this.map.delete(k)
  }
  setItem(k: string, v: string): void {
    this.map.set(k, String(v))
  }
}

let store: MemoryStorage
const realStorage = Object.getOwnPropertyDescriptor(window, 'localStorage')

beforeEach(() => {
  store = new MemoryStorage()
  Object.defineProperty(window, 'localStorage', { value: store, configurable: true, writable: true })
  html.removeAttribute('data-theme')
})

afterEach(() => {
  if (realStorage) Object.defineProperty(window, 'localStorage', realStorage)
})

describe('one theme store: the toggle and Settings > Appearance cannot disagree', () => {
  it('stay in step in both directions', () => {
    setTheme('light')
    render(
      <>
        <ThemeToggle />
        <AppearanceGroup />
      </>,
    )
    const group = screen.getByRole('group', { name: 'Theme' })
    const pressed = (name: string): string | null => within(group).getByRole('button', { name }).getAttribute('aria-pressed')

    // toggle -> Appearance
    expect(screen.getByRole('button', { name: 'Switch to dark theme' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Switch to dark theme' }))
    expect(pressed('Dark')).toBe('true')
    expect(pressed('Light')).toBe('false')
    expect(screen.getByRole('button', { name: 'Switch to light theme' })).toBeInTheDocument()
    expect(html.getAttribute('data-theme')).toBe('dark')

    // Appearance -> toggle (the copy-into-useState bug: the toggle kept saying "light theme")
    fireEvent.click(within(group).getByRole('button', { name: 'Light' }))
    expect(screen.getByRole('button', { name: 'Switch to dark theme' })).toBeInTheDocument()
    expect(pressed('Light')).toBe('true')
    expect(html.getAttribute('data-theme')).toBe('light')
  })
})

describe('the storage event (another window changed the theme)', () => {
  it('sets data-theme, notifies subscribers and updates a mounted toggle', () => {
    const seen = vi.fn()
    const off = subscribeTheme(seen)
    render(<ThemeToggle />)
    expect(screen.getByRole('button', { name: 'Switch to dark theme' })).toBeInTheDocument()

    localStorage.setItem(THEME_KEY, 'dark') // the browser has written the value by the time the event fires
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: THEME_KEY, newValue: 'dark' }))
    })
    expect(html.getAttribute('data-theme')).toBe('dark')
    expect(seen).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button', { name: 'Switch to light theme' })).toBeInTheDocument()

    // another key is not ours
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: 'sutra:other', newValue: 'light' }))
    })
    expect(seen).toHaveBeenCalledTimes(1)

    // the other window cleared its storage: back to following the system
    localStorage.clear()
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: null, newValue: null }))
    })
    expect(html.hasAttribute('data-theme')).toBe(false)
    expect(seen).toHaveBeenCalledTimes(2)
    off()
  })
})

describe('the document frame follows the store', () => {
  it('re-renders its baked-in colours when the theme changes', () => {
    setTheme('light')
    render(<DocFrame kind="text" content="hello" title="a note" />)
    const frame = screen.getByTitle('a note')
    expect(frame.getAttribute('srcdoc')).toContain(':root{color-scheme:light}')
    act(() => setTheme('dark'))
    expect(frame.getAttribute('srcdoc')).toContain(':root{color-scheme:dark}')
  })
})

describe('System mode follows the OS', () => {
  function Probe(): ReactElement {
    const { theme, effective } = useTheme()
    return <p>{`${theme}:${effective}`}</p>
  }

  it('flips `effective` when prefers-color-scheme changes, and not when a theme is picked', () => {
    const os = stubScheme(false)
    try {
      render(<Probe />)
      expect(screen.getByText('system:light')).toBeInTheDocument()
      os.flip(true)
      expect(screen.getByText('system:dark')).toBeInTheDocument()
      os.flip(false)
      expect(screen.getByText('system:light')).toBeInTheDocument()

      act(() => setTheme('light'))
      expect(screen.getByText('light:light')).toBeInTheDocument()
      os.flip(true) // an explicit pick wins over the OS
      expect(screen.getByText('light:light')).toBeInTheDocument()
      // ...and the store itself says so (the text above is stale DOM: nothing re-renders for an OS flip while a theme is picked)
      expect(effectiveTheme()).toBe('light')

      // a pick made WHILE the OS is dark is drawn as picked, not as the OS
      act(() => setTheme('system'))
      expect(screen.getByText('system:dark')).toBeInTheDocument()
      act(() => setTheme('light'))
      expect(screen.getByText('light:light')).toBeInTheDocument()
      act(() => setTheme('dark'))
      os.flip(false)
      expect(effectiveTheme()).toBe('dark')
      expect(screen.getByText('dark:dark')).toBeInTheDocument()
    } finally {
      os.restore()
    }
  })
})

describe('index.html: the pre-paint theme script', () => {
  const scripts = [...indexHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)]

  it('is exactly one attribute-less inline script (the server hashes it into the CSP)', () => {
    expect(scripts).toHaveLength(1)
    expect(indexHtml.match(/<script\b/g)).toHaveLength(2) // it + the module entry
  })

  it('sets data-theme from the saved pick before the app loads, reading THEME_KEY', () => {
    const getItem = vi.spyOn(store, 'getItem')
    try {
      localStorage.setItem(THEME_KEY, 'dark')
      new Function(scripts[0][1])()
      expect(html.getAttribute('data-theme')).toBe('dark')
      expect(getItem).toHaveBeenCalledWith(THEME_KEY) // the literal in index.html is the store's key

      html.removeAttribute('data-theme')
      localStorage.setItem(THEME_KEY, 'light')
      new Function(scripts[0][1])()
      expect(html.getAttribute('data-theme')).toBe('light')

      html.removeAttribute('data-theme')
      localStorage.clear()
      new Function(scripts[0][1])() // system: tokens.css follows the OS on its own
      expect(html.hasAttribute('data-theme')).toBe(false)

      localStorage.setItem(THEME_KEY, 'neon') // a stray value is ignored, not applied
      new Function(scripts[0][1])()
      expect(html.hasAttribute('data-theme')).toBe(false)
    } finally {
      getItem.mockRestore()
    }
  })
})
