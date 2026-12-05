import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { useFind } from '../hooks/useFind'
import { errorEnvelope, routeFetch, type Harness } from '../test/liveHarness'
import { useAppearance } from '../hooks/useAppearance'
import { readArchivedBoot } from '../hooks/useArchivedBanner'

/** useFind reads GET /api/find?q= (debounced) and says what the server answered; useAppearance reads and writes /api/appearance through the live
 *  harness (exact URLs). */

const FOUND = {
  teams: [{ team_id: 'bakery-site', team_name: 'Bakery site', node_id: 'bakery-site', kind: 'department', address: 'Bakery site', matched_on: ['name'], snippet: '' }],
  counts: { department: 1 },
  truncated: false,
  messages: [],
}

describe('useFind', () => {
  let net: Harness
  afterEach(() => {
    const stray = net.unmatched()
    net.restore()
    expect(stray).toEqual([])
  })

  it('is idle for a query too short to search (no request), and reads the server for a real one', async () => {
    net = routeFetch({ 'GET /api/find?q=bakery': FOUND })
    const { result } = renderHook(() => useFind())
    act(() => result.current.setQuery('a'))
    expect(result.current.status).toBe('idle')
    expect(result.current.active).toBe(false)
    expect(net.calls()).toEqual([])

    act(() => result.current.setQuery('bakery'))
    expect(result.current.active).toBe(true)
    await waitFor(() => expect(result.current.status).toBe('ready'))
    expect(net.calls().map((c) => `${c.method} ${c.url}`)).toEqual(['GET /api/find?q=bakery'])
    expect(result.current.result?.teams.map((t) => t.teamId)).toEqual(['bakery-site'])
    expect(result.current.result?.teams.every((t) => t.route?.startsWith('/team/'))).toBe(true)
  })

  it('says it could not search, and shows no sample row, when GET /api/find fails', async () => {
    net = routeFetch({ 'GET /api/find?q=bakery': () => errorEnvelope(500, 'internal', 'find is down') })
    const { result } = renderHook(() => useFind())
    act(() => result.current.setQuery('bakery'))
    await waitFor(() => expect(result.current.status).toBe('error'))
    expect(result.current.result).toBeNull()
    expect(result.current.error).not.toBe('')
  })

  it('clear() empties the box and goes back to idle', async () => {
    net = routeFetch({ 'GET /api/find?q=bakery': FOUND })
    const { result } = renderHook(() => useFind())
    act(() => result.current.setQuery('bakery'))
    await waitFor(() => expect(result.current.status).toBe('ready'))
    act(() => result.current.clear())
    expect(result.current.query).toBe('')
    expect(result.current.status).toBe('idle')
    expect(result.current.result).not.toBeNull() // the empty result, not a stale one
    expect(result.current.result?.empty).toBe(true)
  })
})

describe('useAppearance', () => {
  let h: Harness | null = null
  afterEach(() => {
    h?.restore()
    h = null
    delete document.documentElement.dataset.avatars
  })

  it('starts at the boot default, applies it to <html data-avatars>, then follows what the server kept', async () => {
    h = routeFetch({ 'GET /api/appearance': { version: 1, avatars: 'illustrated' } })
    const { result } = renderHook(() => useAppearance())
    expect(result.current.style).toBe('classic')
    expect(document.documentElement.dataset.avatars).toBe('classic')
    await waitFor(() => expect(result.current.style).toBe('illustrated'))
    expect(document.documentElement.dataset.avatars).toBe('illustrated')
    expect(h.calls()).toEqual([{ method: 'GET', url: '/api/appearance' }])
  })

  it('choose() shows the style at once and saves it with PUT /api/appearance', async () => {
    h = routeFetch({
      'GET /api/appearance': { version: 1, avatars: 'classic' },
      'PUT /api/appearance': { version: 1, avatars: 'illustrated' },
    })
    const { result } = renderHook(() => useAppearance())
    act(() => result.current.choose('illustrated'))
    expect(result.current.style).toBe('illustrated')
    expect(document.documentElement.dataset.avatars).toBe('illustrated')
    await waitFor(() => expect(result.current.saving).toBe(false))
    expect(h.calls().filter((c) => c.method === 'PUT')).toEqual([{ method: 'PUT', url: '/api/appearance', body: { avatars: 'illustrated' } }])
    expect(result.current.error).toBe('')
  })

  it('a refused save puts the old style back and says why', async () => {
    h = routeFetch({
      'GET /api/appearance': { version: 1, avatars: 'classic' },
      'PUT /api/appearance': () => errorEnvelope(422, 'bad_value', 'no'),
    })
    const { result } = renderHook(() => useAppearance())
    await waitFor(() => expect(h!.calls()).toHaveLength(1))
    act(() => result.current.choose('illustrated'))
    await waitFor(() => expect(result.current.error).not.toBe(''))
    expect(result.current.style).toBe('classic')
    expect(document.documentElement.dataset.avatars).toBe('classic')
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
