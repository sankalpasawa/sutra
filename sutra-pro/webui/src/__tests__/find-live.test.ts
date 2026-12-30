import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../api/client'
import {
  fetchFind,
  findErrorWords,
  findWordsFor,
  isFindable,
  mapFindResult,
  whyWords,
} from '../api/find'
import type { FoundOut } from '../api/find'

function stubFetch(answer: (url: string) => { status?: number; body?: unknown }) {
  const f = vi.fn(async (url: string) => {
    const { status = 200, body = null } = answer(url)
    return { ok: status >= 200 && status < 300, status, json: async () => body }
  })
  vi.stubGlobal('fetch', f)
  return f
}

/** The answer of GET /api/find (insight.py:62-72): teams, counts, truncated, then the chat messages joined in. */
const answer = {
  teams: <FoundOut[]>[
    { team_id: 'bakery-site', team_name: 'Bakery site', node_id: 'bakery-site', kind: 'department', address: 'Bakery site', matched_on: ['name', 'purpose'], snippet: 'a menu and a booking page' },
    { team_id: 'menu', team_name: 'Menu', node_id: 'menu', kind: 'division', address: 'Bakery site › Menu', matched_on: ['task'], snippet: 'write the summer menu' },
    { team_id: 'BAD ID', team_name: 'Odd', node_id: 'x', kind: 'department', address: '', matched_on: ['outcome'], snippet: 'done' },
  ],
  counts: { department: 2, division: 1 },
  truncated: true,
  messages: [{ session_id: 'cs_0123456789ab', message_id: 3, title: 'Menu chat', snippet: 'the summer menu', at: '2026-11-01T00:00:00Z', archived: true }],
}

describe('findWordsFor / isFindable', () => {
  it('needs a word of at least two characters (one character is not a search)', () => {
    expect(findWordsFor('a')).toEqual([])
    expect(findWordsFor('a b')).toEqual([])
    expect(isFindable('a')).toBe(false)
    expect(findWordsFor('Cafe Menu')).toEqual(['cafe', 'menu'])
    expect(isFindable('menu')).toBe(true)
  })
  it('lowercases, dedupes and keeps at most five words', () => {
    expect(findWordsFor('Menu menu one two three four five six')).toEqual(['menu', 'one', 'two', 'three', 'four'])
  })
})

describe('whyWords', () => {
  it('names the matched fields in the owner\'s words, then the snippet', () => {
    expect(whyWords(answer.teams[0])).toBe('matched on name, purpose · a menu and a booking page')
    expect(whyWords(answer.teams[1])).toBe('matched on a task · write the summer menu')
    expect(whyWords({ ...answer.teams[0], matched_on: [], snippet: 'just this' })).toBe('just this')
  })
})

describe('mapFindResult', () => {
  const res = mapFindResult(answer)
  it('maps teams to routable rows, titled by address, with the reason; a non-id team is not routed', () => {
    expect(res.teams[0]).toEqual({ teamId: 'bakery-site', label: 'Bakery site', why: 'matched on name, purpose · a menu and a booking page', route: '/team/bakery-site' })
    expect(res.teams[1].label).toBe('Bakery site › Menu')
    expect(res.teams[2].route).toBeNull() // "BAD ID" is not a department id, so it never becomes a link
  })
  it('routes a team hit to its team page, and a plan id to its plan page (never a team id to /project/)', () => {
    const rows = mapFindResult({
      teams: [
        { team_id: 'web-design', team_name: 'sutra-pulse', matched_on: ['name'] },
        { team_id: 'prj_0123456789ab', team_name: 'Landing', matched_on: ['name'] },
      ],
      messages: [],
    })
    expect(rows.teams.map((t) => t.route)).toEqual(['/team/web-design', '/project/prj_0123456789ab'])
  })
  it('maps the chat hits and marks an archived one older', () => {
    expect(res.chats[0]).toEqual({ sessionId: 'cs_0123456789ab', messageId: 3, at: '2026-11-01T00:00:00Z', title: 'Menu chat', snippet: 'the summer menu', older: true })
  })
  it('carries truncated and is not empty when something matched', () => {
    expect(res.truncated).toBe(true)
    expect(res.empty).toBe(false)
  })
  it('is empty, not sample, for a malformed answer', () => {
    expect(mapFindResult(null)).toEqual({ teams: [], chats: [], truncated: false, empty: true })
  })
})

describe('fetchFind', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('GETs /api/find?q= with the query encoded (a read: no token needed) and maps the answer', async () => {
    const f = stubFetch(() => ({ body: answer }))
    const res = await fetchFind('summer menu')
    expect(f.mock.calls[0][0]).toBe('/api/find?q=summer%20menu')
    expect(res.teams).toHaveLength(3)
    expect(res.chats).toHaveLength(1)
  })

  it('makes no request and returns empty when the query is not findable', async () => {
    const f = stubFetch(() => ({ body: answer }))
    const res = await fetchFind('a')
    expect(f).not.toHaveBeenCalled()
    expect(res.empty).toBe(true)
  })
})

describe('findErrorWords', () => {
  it('says the search is not available, or that Sutra Pro could not be reached', () => {
    expect(findErrorWords(new ApiError(500, 'x'))).toMatch(/not available/)
    expect(findErrorWords(new TypeError('Failed to fetch'))).toMatch(/could not be reached/)
  })
})
