import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../api/client'
import {
  cleanTeamName,
  deleteErrorWords,
  deleteQuestion,
  fetchLastPick,
  hideTeam,
  mapTeam,
  renameErrorWords,
  renameTeam,
  saveLastPick,
  teamNameProblem,
} from '../api/teams'

/** A stub for the global fetch the api client uses: the answer per call, as the other live tests do. */
function stubFetch(answer: (url: string, init?: RequestInit) => { status?: number; body?: unknown }) {
  const f = vi.fn(async (url: string, init?: RequestInit) => {
    const { status = 200, body = null } = answer(url, init)
    return { ok: status >= 200 && status < 300, status, json: async () => body }
  })
  vi.stubGlobal('fetch', f)
  return f
}

/** DepartmentOut (models.py:635-644), the shape PATCH /api/teams/{id} answers. */
const dept = {
  id: 'cafe-site',
  name: 'Cafe site',
  purpose: 'A menu and a booking page',
  node_status: 'idle',
  live_task_id: null,
  last_status: 'done',
}

describe('mapTeam', () => {
  it('keeps the id, name, purpose and node status, and invents nothing', () => {
    expect(mapTeam(dept)).toEqual({ id: 'cafe-site', name: 'Cafe site', purpose: 'A menu and a booking page', status: 'idle' })
  })
  it('falls back to the id for a missing name and to "" for a missing status', () => {
    expect(mapTeam({ id: 'web' })).toEqual({ id: 'web', name: 'web', purpose: '', status: '' })
    expect(mapTeam(null)).toEqual({ id: '', name: 'Untitled project', purpose: '', status: '' })
  })
})

describe('teamNameProblem / cleanTeamName', () => {
  it('needs a name and caps it at 80 characters (code points)', () => {
    expect(teamNameProblem('')).toMatch(/needs a name/)
    expect(teamNameProblem('Cafe')).toBe('')
    expect(teamNameProblem('x'.repeat(80))).toBe('')
    expect(teamNameProblem('x'.repeat(81))).toMatch(/at most 80/)
  })
  it('trims and collapses what the owner typed', () => {
    expect(cleanTeamName('  Cafe   site  ')).toBe('Cafe site')
    expect(cleanTeamName(42)).toBe('')
  })
})

describe('renameTeam', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('PATCHes /api/teams/{id} with {name} and the token, and maps the returned team', async () => {
    const f = stubFetch(() => ({ body: { ...dept, name: 'Bakery site' } }))
    const team = await renameTeam('cafe-site', 'Bakery site')
    const [url, init] = f.mock.calls[0]
    expect(url).toBe('/api/teams/cafe-site')
    expect(init?.method).toBe('PATCH')
    expect(init?.body).toBe('{"name":"Bakery site"}')
    expect(new Headers(init?.headers).get('X-Sutra-Token')).toBeTruthy()
    expect(team).toEqual({ id: 'cafe-site', name: 'Bakery site', purpose: 'A menu and a booking page', status: 'idle' })
  })

  it('encodes the id in the path', async () => {
    const f = stubFetch(() => ({ body: dept }))
    await renameTeam('a b', 'x')
    expect(f.mock.calls[0][0]).toBe('/api/teams/a%20b')
  })
})

describe('hideTeam', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('DELETEs /api/teams/{id} with the token and reports the server\'s {hidden:true}', async () => {
    const f = stubFetch(() => ({ body: { hidden: true } }))
    expect(await hideTeam('cafe-site')).toBe(true)
    const [url, init] = f.mock.calls[0]
    expect(url).toBe('/api/teams/cafe-site')
    expect(init?.method).toBe('DELETE')
    expect(new Headers(init?.headers).get('X-Sutra-Token')).toBeTruthy()
  })

  it('is false when the server does not confirm the hide', async () => {
    stubFetch(() => ({ body: {} }))
    expect(await hideTeam('cafe-site')).toBe(false)
  })
})

describe('the last-picked project', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('reads GET /api/teams/last (no token needed)', async () => {
    const f = stubFetch(() => ({ body: { dept: 'cafe-site' } }))
    expect(await fetchLastPick()).toBe('cafe-site')
    expect(f.mock.calls[0][0]).toBe('/api/teams/last')
    expect(f.mock.calls[0][1]?.method ?? 'GET').toBe('GET')
  })

  it('writes PUT /api/teams/last {dept} with the token', async () => {
    const f = stubFetch(() => ({ body: { dept: 'cafe-site' } }))
    expect(await saveLastPick('cafe-site')).toBe('cafe-site')
    const [url, init] = f.mock.calls[0]
    expect(url).toBe('/api/teams/last')
    expect(init?.method).toBe('PUT')
    expect(init?.body).toBe('{"dept":"cafe-site"}')
    expect(new Headers(init?.headers).get('X-Sutra-Token')).toBeTruthy()
  })
})

describe('the plain words for a failure', () => {
  it('shows the server\'s own sentence on a refusal, and a fallback by status', () => {
    expect(renameErrorWords(new ApiError(422, 'That name is taken'))).toBe('That name is taken')
    expect(renameErrorWords(new ApiError(404, 'x'))).toMatch(/could not find/)
    expect(renameErrorWords(new ApiError(409, ''))).toMatch(/busy/)
    expect(renameErrorWords(new TypeError('Failed to fetch'))).toMatch(/could not be reached/)
    expect(deleteErrorWords(new ApiError(409, 'It is working'))).toBe('It is working')
    expect(deleteErrorWords(new ApiError(404, 'x'))).toMatch(/already gone/)
    expect(deleteErrorWords(new TypeError('x'))).toMatch(/could not be reached/)
  })
  it('asks a clear question before a delete', () => {
    expect(deleteQuestion('Cafe site')).toBe('Delete Cafe site? It leaves the sidebar. Its runs and files stay on disk.')
  })
})
