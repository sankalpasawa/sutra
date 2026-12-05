import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useFind } from '../hooks/useFind'
import { useAppearance } from '../hooks/useAppearance'
import { readArchivedBoot } from '../hooks/useArchivedBanner'

/** These hooks run in vite dev / tests (LIVE off): useFind name-matches the mock projects synchronously and useAppearance
 *  keeps the choice in memory, both applied the same way as in the served app, and nothing is sent. */

describe('useFind (vite dev / tests)', () => {
  it('is idle for a query too short to search, and reports mock matches for a real one', () => {
    const { result } = renderHook(() => useFind())
    act(() => result.current.setQuery('a'))
    expect(result.current.status).toBe('idle')
    expect(result.current.active).toBe(false)

    act(() => result.current.setQuery('agent'))
    expect(result.current.active).toBe(true)
    expect(result.current.status).toBe('ready')
    expect(result.current.result?.teams.length).toBeGreaterThan(0)
    expect(result.current.result?.teams.every((t) => t.route?.startsWith('/project/'))).toBe(true)
  })

  it('clear() empties the box and goes back to idle', () => {
    const { result } = renderHook(() => useFind())
    act(() => result.current.setQuery('agent'))
    act(() => result.current.clear())
    expect(result.current.query).toBe('')
    expect(result.current.status).toBe('idle')
    expect(result.current.result).not.toBeNull() // the empty result, not a stale one
    expect(result.current.result?.empty).toBe(true)
  })
})

describe('useAppearance (vite dev / tests)', () => {
  afterEach(() => {
    delete document.documentElement.dataset.avatars
  })

  it('starts at the boot default and applies it to <html data-avatars>', () => {
    const { result } = renderHook(() => useAppearance())
    expect(result.current.style).toBe('classic')
    expect(document.documentElement.dataset.avatars).toBe('classic')
  })

  it('choose() changes the style and puts it on <html> at once, without a request', () => {
    const f = vi.fn()
    vi.stubGlobal('fetch', f)
    const { result } = renderHook(() => useAppearance())
    act(() => result.current.choose('illustrated'))
    expect(result.current.style).toBe('illustrated')
    expect(document.documentElement.dataset.avatars).toBe('illustrated')
    expect(f).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
  })
})

describe('readArchivedBoot', () => {
  it('reads archived and the banner note from the boot block, defaulting to not-archived', () => {
    const doc = new DOMParser().parseFromString(
      '<html><head><script type="application/json" id="sutra-boot">{"page":"webui","archived":true,"note":"This project was deleted."}</script></head><body></body></html>',
      'text/html',
    )
    expect(readArchivedBoot(doc)).toEqual({ archived: true, note: 'This project was deleted.' })
    const plain = new DOMParser().parseFromString('<html><body></body></html>', 'text/html')
    expect(readArchivedBoot(plain)).toEqual({ archived: false, note: '' })
  })
})
