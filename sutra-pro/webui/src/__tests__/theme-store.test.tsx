import type { ReactElement } from 'react'
import { act, fireEvent, render, screen } from '@testing-library/react'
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

describe('one theme store: everything that shows the theme says the same', () => {
  function Setting(): ReactElement {
    const { theme } = useTheme()
    return <button onClick={() => setTheme('light')}>{`picked: ${theme}`}</button>
  }
  it('the switch and a setting stay in step in both directions', () => {
    setTheme('light')
    render(
      <>
        <ThemeToggle />
        <Setting />
      </>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Switch to dark theme' }))
    expect(screen.getByText('picked: dark')).toBeInTheDocument()
    expect(html.getAttribute('data-theme')).toBe('dark')
    fireEvent.click(screen.getByText('picked: dark'))
    expect(screen.getByRole('button', { name: 'Switch to dark theme' })).toBeInTheDocument()
    expect(html.getAttribute('data-theme')).toBe('light')
  })
})

describe('the storage event (another window changed the theme)', () => {
  it('sets data-theme, notifies subscribers and updates a mounted toggle', () => {
    setTheme('light')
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

    // the other window cleared its storage: dark, the look without a pick
    localStorage.clear()
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: null, newValue: null }))
    })
    expect(html.getAttribute('data-theme')).toBe('dark')
    expect(seen.mock.calls.length).toBeGreaterThan(1)
    off()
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
      setTheme('system')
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

describe('the ground of the page, for the desktop window', () => {
  it('stands in theme-color, and follows a pick and the computer', () => {
    const os = stubScheme(false)
    const meta = document.createElement('meta')
    meta.name = 'theme-color'
    // what tokens.css does: the ground is dark, and light for a picked light or a light computer without a pick
    const css = vi.spyOn(window, 'getComputedStyle').mockImplementation(
      () => ({ getPropertyValue: () => ((html.getAttribute('data-theme') ?? (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')) === 'dark' ? ' ground-of-dark ' : 'ground-of-light') }) as unknown as CSSStyleDeclaration,
    )
    const off = subscribeTheme(() => undefined)
    document.head.append(meta)
    try {
      setTheme('dark')
      expect(meta.content).toBe('ground-of-dark')
      setTheme('light')
      expect(meta.content).toBe('ground-of-light')
      setTheme('system')
      os.flip(true)
      expect(meta.content).toBe('ground-of-dark')
      os.flip(false)
      expect(meta.content).toBe('ground-of-light')
    } finally {
      off()
      css.mockRestore()
      meta.remove()
      os.restore()
    }
  })
  it('index.html has the place for it, and names no colour before the pick is known', () => {
    expect(indexHtml).toContain('<meta name="theme-color" content="" />')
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
      new Function(scripts[0][1])()
      expect(html.getAttribute('data-theme')).toBe('dark') // nothing picked

      html.removeAttribute('data-theme')
      localStorage.setItem(THEME_KEY, 'system')
      new Function(scripts[0][1])() // tokens.css follows the OS on its own
      expect(html.hasAttribute('data-theme')).toBe(false)

      localStorage.setItem(THEME_KEY, 'neon') // a stray value is ignored, not applied
      new Function(scripts[0][1])()
      expect(html.getAttribute('data-theme')).toBe('dark')
    } finally {
      getItem.mockRestore()
    }
  })
})
