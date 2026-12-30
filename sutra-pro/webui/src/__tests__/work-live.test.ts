import { act, renderHook, waitFor } from '@testing-library/react'
import { createElement } from 'react'
import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { ApiError } from '../api/client'
import {
  checkTags,
  fetchWorkTotals,
  fetchWorkPage,
  fetchWorkSummary,
  mapWorkItem,
  mapWorkItems,
  mapWorkSummary,
  mapWorkTags,
  productName,
  summaryErrorWords,
  tagProblem,
  tagSaveErrorWords,
  tagsFromText,
  workQuery,
} from '../api/work'
import { bootServed, errorEnvelope, routeFetch } from '../test/liveHarness'
import type { WorkFilter } from '../api/work'
import type { Harness, RouteTable } from '../test/liveHarness'

/** One row of GET /api/work: WorkService.items. `link` points at the old
 *  server pages (`/d/<team>/`, `/p/<id>`) and is never read: the React app routes by kind and id
 *  (`dept` of a task, `id` of a project) through lib/routes.ts. */
interface WorkItemOut {
  kind: 'task' | 'project'
  id: string
  title: string
  status: string
  status_word: string
  request: string
  team: string
  /** A task's team id (its department, `web-design`), beside `team` (its name). Only a task's row has it. */
  dept?: string
  /** That team was merged into another. Only a task's row has it. */
  archived?: boolean
  created_at: string
  started_at: string | null
  usd: number | null
  ended_at: string | null
  /** How long a project was at work. Only a project's row has it. */
  minutes?: number | null
  tags: string[]
  link: string
}

/** One step of a summary. */
interface WorkStepOut {
  name: string
  role: string
  state: string
  state_word: string
  tries: number
  calls: number
  usd: number | null
  why: string
}

/** GET /api/projects/{id}/summary: WorkService.summary. */
interface WorkSummaryOut {
  project_id: string
  title: string
  status: string
  status_word: string
  calls: number
  usd: number | null
  minutes: number | null
  steps: WorkStepOut[]
  questions: number
  answered_by_sutra: number
  scope_notices: number
  retries: number
  stop_reason: string
  lines: string[]
}

/** Rows shaped like GET /api/work: WorkService.items. */
const task: WorkItemOut = {
  kind: 'task',
  id: 'tsk_0123456789ab',
  title: 'Write the menu for my cafe',
  status: 'queued',
  status_word: 'Waiting to start',
  request: 'Write the menu for my cafe.\nSix dishes.',
  team: 'Web',
  dept: 'web',
  archived: false,
  created_at: '2026-11-30T10:00:00Z',
  started_at: null,
  usd: null,
  ended_at: null,
  tags: ['cafe'],
  link: '/d/web/',
}
const project: WorkItemOut = {
  kind: 'project',
  id: 'prj_0123456789ab',
  title: 'Cafe site',
  status: 'done_with_open_items',
  status_word: 'Done, with some things left open',
  request: '',
  team: '',
  created_at: '2026-11-29T10:00:00Z',
  started_at: '2026-11-29T10:00:00Z',
  usd: 4.5,
  ended_at: '2026-11-29T11:00:00Z',
  minutes: 30.5,
  tags: [],
  link: '/p/prj_0123456789ab',
}

/** GET /api/projects/{id}/summary: WorkService.summary, with the server's own sentences. */
const summary: WorkSummaryOut = {
  project_id: 'prj_0123456789ab',
  title: 'Cafe site',
  status: 'stopped',
  status_word: 'Stopped',
  calls: 3,
  usd: 0.6,
  minutes: 12,
  steps: [
    { name: 'a1', role: 'worker', state: 'failed', state_word: 'Did not finish', tries: 2, calls: 3, usd: 0.6, why: 'it crashed' },
    { name: 'a2', role: 'worker', state: 'planned', state_word: 'Waiting its turn', tries: 1, calls: 0, usd: null, why: '' },
  ],
  questions: 1,
  answered_by_sutra: 1,
  scope_notices: 1,
  retries: 1,
  stop_reason: 'You stopped it',
  lines: [
    'It stopped.',
    'It used 3 credits and about $0.60, over about 12 minutes from the first start to the end (any time the computer slept or Sutra was closed is in that).',
    '1 step was started again because Sutra was closed.',
    'You were asked 1 question and Sutra answered 1 for you.',
    'Sutra could not check which files a step changed (1 time).',
    'Sutra docs got stuck: it crashed',
    'Why: You stopped it',
  ],
}

describe('mapWorkItems', () => {
  const [t, p] = mapWorkItems([task, project])

  it('keeps what the server sent: title, owner words for the status, team, times and tags', () => {
    expect(t).toMatchObject({
      key: 'task:tsk_0123456789ab',
      kind: 'task',
      request: 'Write the menu for my cafe.\nSix dishes.',
      title: 'Write the menu for my cafe',
      status: 'queued',
      statusWord: 'Waiting to start',
      team: 'Web',
      createdAt: '2026-11-30T10:00:00Z',
      endedAt: null,
      startedAt: null,
      usd: null,
      state: 'live',
      archived: false,
      tags: ['cafe'],
    })
    expect(p).toMatchObject({ kind: 'project', team: '', endedAt: '2026-11-29T11:00:00Z', usd: 4.5, state: 'done', minutes: 30.5 })
  })

  it("routes by kind and id inside the app (the old /d/ and /p/ links are not used); the full cases are in work-routes.test.ts", () => {
    expect(p.route).toBe('/project/prj_0123456789ab')
    expect(t.route).toBe('/team/web')
  })

  it('drops malformed rows and repeats, and invents no title or status words', () => {
    const items = mapWorkItems([task, task, null, 'x', { kind: 'chat', id: 'c1' }, { kind: 'task', id: '' }, { kind: 'task', id: 'tsk_1', status: 'crashed' }])
    expect(items.map((i) => i.id)).toEqual(['tsk_0123456789ab', 'tsk_1'])
    expect(items[1]).toMatchObject({ title: 'Untitled', statusWord: 'Did not finish', state: 'stopped', tags: [], team: '' })
    expect(mapWorkItems({ not: 'a list' })).toEqual([])
  })
})

describe('the state of a row', () => {
  it('puts every status of the server in one of the four states an owner tells apart', () => {
    const of = (status: string): string | undefined => mapWorkItem({ kind: 'task', id: 'tsk_1', status })?.state
    for (const s of ['blocked', 'queued', 'starting', 'running', 'planning', 'reviewing']) expect(of(s)).toBe('live')
    for (const s of ['waiting_user', 'awaiting_approval']) expect(of(s)).toBe('ask')
    for (const s of ['done', 'done_with_open_items']) expect(of(s)).toBe('done')
    for (const s of ['stopped', 'crashed', 'cancelled', 'failed']) expect(of(s)).toBe('stopped')
  })
})

describe('mapWorkTags', () => {
  it("keeps the server's order (most used first) and drops empty rows", () => {
    expect(mapWorkTags([{ tag: 'cafe', count: 3 }, { tag: '', count: 1 }, { tag: 'weekly', count: 1 }, 7])).toEqual([
      { tag: 'cafe', count: 3 },
      { tag: 'weekly', count: 1 },
    ])
  })
})

describe('mapWorkSummary', () => {
  const s = mapWorkSummary(summary)

  it("keeps the server's sentences in order and names the app Sutra Pro only in its own fixed phrases", () => {
    expect(s.lines).toHaveLength(7)
    expect(s.lines[1]).toContain('or Sutra Pro was closed is in that')
    expect(s.lines[2]).toBe('1 step was started again because Sutra Pro was closed.')
    expect(s.lines[3]).toBe('You were asked 1 question and Sutra Pro answered 1 for you.')
    expect(s.lines[4]).toBe('Sutra Pro could not check which files a step changed (1 time).')
    expect(s.lines[5]).toBe('Sutra docs got stuck: it crashed') // a step's own name is never rewritten
    expect(productName('Sutra Pro answered 1 for you.')).toBe('Sutra Pro answered 1 for you.')
  })

  it('says only the facts a step reported: credits, dollars and tries', () => {
    expect(s.steps).toEqual([
      { name: 'a1', state: 'failed', stateWord: 'Did not finish', facts: ['3 credits', 'about $0.60', '2 tries'] },
      { name: 'a2', state: 'planned', stateWord: 'Waiting its turn', facts: [] },
    ])
  })

  it('is empty, not sample, for a malformed answer', () => {
    expect(mapWorkSummary(null)).toEqual({ projectId: '', title: '', statusWord: '', lines: [], steps: [] })
  })
})

describe('tags', () => {
  it('splits typed text at commas and collapses spaces', () => {
    expect(tagsFromText(' cafe ,  Weekly   menu,, ')).toEqual(['cafe', 'Weekly menu'])
  })

  it('keeps what the server keeps, and sends what was typed (the server checks for keys before it lower-cases)', () => {
    // the server's own example (tests/orchestrator/test_work.py:40)
    expect(checkTags(['  Cafe  Menu ', 'weekly', 'cafe menu'])).toEqual({ typed: ['Cafe Menu', 'weekly'], tags: ['cafe menu', 'weekly'], error: null })
    expect(checkTags([])).toEqual({ typed: [], tags: [], error: null })
  })

  it("refuses what the server refuses, in the server's words", () => {
    for (const bad of [['x'.repeat(31)], ['bad/tag'], ['<b>'], ['tag!'], ['-dash-first']]) {
      expect(checkTags(bad).error).toBe('A tag is 1 to 30 letters, digits, spaces, dashes or underscores.')
    }
    expect(checkTags(['1', '2', '3', '4', '5', '6', '7', '8', '9']).error).toBe('An item can have at most 8 tags.')
    expect(tagProblem('q3-launch_v2')).toBeNull()
    expect(tagProblem('café')).toBeNull()
  })
})

describe('workQuery', () => {
  it("asks only for the filters in use, inside the router's bounds", () => {
    expect(workQuery({ q: '', tag: '', state: '' }, 51)).toBe('limit=51')
    expect(workQuery({ q: ' menu  cafe ', tag: 'cafe', state: 'done' }, 500, 200)).toBe('tag=cafe&q=menu++cafe&state=done&limit=200&offset=200')
    expect(new URLSearchParams(workQuery({ q: 'x'.repeat(300), tag: '', state: '' }, 1)).get('q')).toHaveLength(200)
  })
})

let harness: Harness | null = null
let unboot: (() => void) | null = null

/** The app as served: the harness answers by EXACT method + URL, and a URL it does not know rejects. */
function serve(table: RouteTable): Harness {
  unboot = bootServed()
  harness = routeFetch(table)
  return harness
}

afterEach(() => {
  harness?.restore()
  unboot?.()
  harness = null
  unboot = null
})

const rows = (n: number, from = 0): WorkItemOut[] => Array.from({ length: n }, (_, i) => ({ ...task, id: `tsk_${String(from + i).padStart(12, '0')}` }))
const NONE: WorkFilter = { q: '', tag: '', state: '' }

describe('the reads and the write', () => {
  it('one numbered page is ONE read: page 1 is ?limit=50, page 2 adds offset=50', async () => {
    const h = serve({ 'GET /api/work?limit=50': rows(50), 'GET /api/work?limit=50&offset=50': rows(20, 50) })
    expect(await fetchWorkPage(NONE, 1, 50)).toHaveLength(50)
    expect(await fetchWorkPage(NONE, 2, 50)).toHaveLength(20)
    expect(h.calls().map((c) => c.url)).toEqual(['/api/work?limit=50', '/api/work?limit=50&offset=50'])
  })

  it('the filters go to the page read in the server order: tag, q, state, limit, offset', async () => {
    const h = serve({ 'GET /api/work?tag=ops&q=pizza&state=done&limit=50&offset=100': [] })
    await fetchWorkPage({ q: 'pizza', tag: 'ops', state: 'done' }, 3, 50)
    expect(h.calls().map((c) => c.url)).toEqual(['/api/work?tag=ops&q=pizza&state=done&limit=50&offset=100'])
  })

  it('the count read carries the same filters and no limit or offset', async () => {
    const h = serve({
      'GET /api/work/count': { total: 230, states: { live: 1, ask: 2, done: 220, stopped: 7 }, usd: 12.5, since: '2026-05-01T06:30:00Z' },
      'GET /api/work/count?tag=ops&q=pizza&state=done': { total: 7 },
    })
    expect(await fetchWorkTotals(NONE)).toEqual({ total: 230, states: { live: 1, ask: 2, done: 220, stopped: 7 }, usd: 12.5, since: '2026-05-01T06:30:00Z' })
    expect(await fetchWorkTotals({ q: 'pizza', tag: 'ops', state: 'done' })).toMatchObject({ total: 7 })
    expect(h.calls().map((c) => c.url)).toEqual(['/api/work/count', '/api/work/count?tag=ops&q=pizza&state=done'])
  })

  it('a count that is not a number is 0, never a guess', async () => {
    serve({ 'GET /api/work/count': { total: 'many' } })
    expect(await fetchWorkTotals(NONE)).toEqual({ total: 0, states: { live: 0, ask: 0, done: 0, stopped: 0 }, usd: 0, since: null })
  })

  it('replaces the tags with a PUT that carries the token and the words as typed', async () => {
    const h = serve({
      'PUT /api/work/task/tsk_0123456789ab/tags': (init) => {
        expect(new Headers(init.headers).get('X-Sutra-Token')).toBe('test-token')
        return { tags: ['cafe menu', 'weekly'] }
      },
    })
    vi.resetModules() // the client reads the boot block once, when it loads
    const fresh = await import('../api/work')
    expect(await fresh.saveWorkTags('task', 'tsk_0123456789ab', ['Cafe Menu', 'weekly'])).toEqual(['cafe menu', 'weekly'])
    expect(h.calls()).toEqual([{ method: 'PUT', url: '/api/work/task/tsk_0123456789ab/tags', body: { tags: ['Cafe Menu', 'weekly'] } }])
  })

  it('reads a summary at its own route', async () => {
    const h = serve({ 'GET /api/projects/prj_0123456789ab/summary': summary })
    const s = await fetchWorkSummary('prj_0123456789ab')
    expect(h.calls().map((c) => c.url)).toEqual(['/api/projects/prj_0123456789ab/summary'])
    expect(s.steps).toHaveLength(2)
  })

  it('says in plain words why a save or a summary failed', () => {
    expect(tagSaveErrorWords(new ApiError(422, 'x'))).toMatch(/did not keep those tags/)
    expect(tagSaveErrorWords(new ApiError(404, 'x'))).toBe('Sutra Pro could not find that item any more.')
    expect(tagSaveErrorWords(new TypeError('Failed to fetch'))).toBe('Sutra Pro could not be reached. Check that it is still open.')
    expect(summaryErrorWords(new ApiError(404, 'x'))).toEqual({ message: 'There is nothing to say about that project.', retry: false })
    expect(summaryErrorWords(new ApiError(500, 'x')).retry).toBe(true)
  })
})

describe('useWork in the served app: real reads only, never sample rows', () => {
  const wrap = ({ children }: { children: ReactNode }) => createElement(MemoryRouter, { initialEntries: ['/work'] }, children)
  const hook = async () => {
    const { useWork } = await import('../hooks/useWork')
    return renderHook(() => useWork(), { wrapper: wrap })
  }
  const base = (rowsNow: unknown[] = [], total = rowsNow.length): RouteTable => ({
    'GET /api/work?limit=25': rowsNow,
    'GET /api/work/count': { total },
    'GET /api/work/tags': [],
  })

  it('is loading first, then a fresh install is ready with nothing in it', async () => {
    serve(base())
    const { result } = await hook()
    expect(result.current.load).toBe('loading')
    expect(result.current.items).toEqual([])
    await waitFor(() => expect(result.current.load).toBe('ready'))
    expect(result.current.items).toEqual([])
    expect(result.current.tags).toEqual([])
    expect(result.current.pager.total).toBe(0)
  })

  it('is off when the server has no Work routes (SUTRA_WORK_V1 off: 404)', async () => {
    serve({
      'GET /api/work?limit=25': () => errorEnvelope(404, 'not_found', 'that was not found'),
      'GET /api/work/count': () => errorEnvelope(404, 'not_found', 'that was not found'),
      'GET /api/work/tags': () => errorEnvelope(404, 'not_found', 'that was not found'),
    })
    const { result } = await hook()
    await waitFor(() => expect(result.current.load).toBe('off'))
    expect(result.current.items).toEqual([])
  })

  it('is an error, with nothing shown, when the server fails', async () => {
    serve({
      'GET /api/work?limit=25': () => errorEnvelope(500, 'boom', 'it broke'),
      'GET /api/work/count': () => errorEnvelope(500, 'boom', 'it broke'),
      'GET /api/work/tags': [],
    })
    const { result } = await hook()
    await waitFor(() => expect(result.current.load).toBe('error'))
    expect(result.current.items).toEqual([])
  })

  it('shows the real rows and the total, asks the server for a search, and saves tags then refreshes', async () => {
    let kept = ['cafe'] // the server's copy of the task's tags
    const h = serve({
      'GET /api/work?limit=25': () => [{ ...task, tags: kept }, project],
      'GET /api/work/count': { total: 2 },
      'GET /api/work/tags': () => kept.map((tag) => ({ tag, count: 1 })),
      'GET /api/work?q=menu&limit=25': () => [{ ...task, tags: kept }],
      'GET /api/work/count?q=menu': { total: 1 },
      'PUT /api/work/task/tsk_0123456789ab/tags': () => {
        kept = ['cafe menu']
        return { tags: kept }
      },
    })
    const { result } = await hook()
    await waitFor(() => expect(result.current.load).toBe('ready'))
    expect(result.current.items.map((i) => i.title)).toEqual(['Write the menu for my cafe', 'Cafe site'])
    expect(result.current.pager.total).toBe(2)
    await waitFor(() => expect(result.current.tags).toEqual([{ tag: 'cafe', count: 1 }]))

    act(() => result.current.filterBy({ q: 'menu' }))
    await waitFor(() => expect(h.calls().some((c) => c.url === '/api/work?q=menu&limit=25')).toBe(true))
    await waitFor(() => expect(result.current.items).toHaveLength(1))

    let problem: string | null = 'unset'
    await act(async () => {
      problem = await result.current.saveTags(result.current.items[0], ['Cafe Menu'])
    })
    expect(problem).toBeNull()
    const put = h.calls().find((c) => c.method === 'PUT')
    expect(put).toEqual({ method: 'PUT', url: '/api/work/task/tsk_0123456789ab/tags', body: { tags: ['Cafe Menu'] } })
    expect(result.current.items[0].tags).toEqual(['cafe menu'])
    await waitFor(() => expect(result.current.tags).toEqual([{ tag: 'cafe menu', count: 1 }])) // the refresh after the save
  })

  it('returns the rule, and sends nothing, for a tag the server would refuse', async () => {
    const h = serve(base([task]))
    const { result } = await hook()
    await waitFor(() => expect(result.current.load).toBe('ready'))
    let problem: string | null = null
    await act(async () => {
      problem = await result.current.saveTags(result.current.items[0], ['bad/tag'])
    })
    expect(problem).toBe('A tag is 1 to 30 letters, digits, spaces, dashes or underscores.')
    expect(h.calls().some((c) => c.method === 'PUT')).toBe(false)
  })
})
