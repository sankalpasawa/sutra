import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { useFind } from '../hooks/useFind'
import { errorEnvelope, routeFetch, type Harness } from '../test/liveHarness'
import { readArchivedBoot } from '../hooks/useArchivedBanner'

/** useFind reads GET /api/find?q= and the Vault (debounced) and says what the server answered, through the live harness (exact URLs). */

const VAULT = 'GET /api/vault/search?q=bakery&offset=0&limit=6'
const MADE = { 'GET /api/results': [] }
const NOTES = { query: 'bakery', documents: [{ path: 'bakery-site/r1/menu.md', label: 'The menu', kind: 'artifact', filing: { department: 'Bakery site', run: 'A menu' }, snippet: '' }], counts: { documents: 1 } }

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

  it('asks nothing for a query too short to search, and looks from the first letter of a real one until both have answered', async () => {
    net = routeFetch({ 'GET /api/find?q=bakery': FOUND, [VAULT]: NOTES, ...MADE })
    const { result } = renderHook(() => useFind())
    act(() => result.current.setQuery('a'))
    expect(result.current.searching).toBe(false)
    expect(net.calls()).toEqual([])

    act(() => result.current.setQuery('bakery'))
    expect(result.current.searching).toBe(true)
    await waitFor(() => expect(result.current.searching).toBe(false))
    expect(net.calls().map((c) => `${c.method} ${c.url}`)).toEqual(['GET /api/results', 'GET /api/find?q=bakery', VAULT])
    expect(result.current.missed).toBe('')
    expect(result.current.notes).toMatchObject([{ id: 'bakery-site/r1/menu.md', title: 'The menu', where: 'Bakery site', kind: 'artifact' }])
    expect(result.current.result?.teams.map((t) => t.teamId)).toEqual(['bakery-site'])
    expect(result.current.result?.teams.every((t) => t.route?.startsWith('/team/'))).toBe(true)
  })

  it('says it could not search, and shows no sample row, when GET /api/find fails', async () => {
    net = routeFetch({ 'GET /api/find?q=bakery': () => errorEnvelope(500, 'internal', 'find is down'), [VAULT]: NOTES, ...MADE })
    const { result } = renderHook(() => useFind())
    act(() => result.current.setQuery('bakery'))
    await waitFor(() => expect(result.current.searching).toBe(false))
    expect(result.current.result).toBeNull()
    expect(result.current.missed).toBe('It could not look in the company and its chats.')
    expect(result.current.notes).toHaveLength(1)
  })

  it('still shows what else was found when the Vault cannot be searched', async () => {
    net = routeFetch({ 'GET /api/find?q=bakery': FOUND, [VAULT]: () => errorEnvelope(500, 'internal', 'no index'), ...MADE })
    const { result } = renderHook(() => useFind())
    act(() => result.current.setQuery('bakery'))
    await waitFor(() => expect(result.current.searching).toBe(false))
    expect(result.current.notes).toEqual([])
    expect(result.current.missed).toBe('It could not look in notes and files.')
    expect(result.current.result?.teams).toHaveLength(1)
  })

  it('an empty box has found nothing', async () => {
    net = routeFetch({ 'GET /api/find?q=bakery': FOUND, [VAULT]: NOTES, ...MADE })
    const { result } = renderHook(() => useFind())
    act(() => result.current.setQuery('bakery'))
    await waitFor(() => expect(result.current.notes).toHaveLength(1))
    act(() => result.current.setQuery(''))
    expect(result.current).toMatchObject({ query: '', searching: false, result: null, notes: [], missed: '', blind: false })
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
