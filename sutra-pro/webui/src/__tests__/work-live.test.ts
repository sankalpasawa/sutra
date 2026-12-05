import { act, renderHook, waitFor } from '@testing-library/react'
import { ApiError } from '../api/client'
import {
  checkTags,
  fetchWork,
  fetchWorkSummary,
  mapWorkItems,
  mapWorkSummary,
  mapWorkTags,
  productName,
  saveWorkTags,
  statusOptions,
  summaryErrorWords,
  tagProblem,
  tagSaveErrorWords,
  tagsFromText,
  whenLabel,
  workQuery,
} from '../api/work'
import type { WorkItemOut, WorkSummaryOut } from '../api/work'

/** Rows shaped like GET /api/work: WorkService.items (sutra_app/orchestrator/work.py:130-131). */
const task: WorkItemOut = {
  kind: 'task',
  id: 'tsk_0123456789ab',
  title: 'Write the menu for my cafe',
  status: 'queued',
  status_word: 'Waiting to start',
  team: 'Web',
  created_at: '2026-11-30T10:00:00Z',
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
  team: '',
  created_at: '2026-11-29T10:00:00Z',
  ended_at: '2026-11-29T11:00:00Z',
  tags: [],
  link: '/p/prj_0123456789ab',
}

/** GET /api/projects/{id}/summary: WorkService.summary (work.py:217-219), with the server's own sentences. */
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
      kindLabel: 'Task',
      title: 'Write the menu for my cafe',
      status: 'queued',
      statusWord: 'Waiting to start',
      team: 'Web',
      createdAt: '2026-11-30T10:00:00Z',
      endedAt: null,
      tags: ['cafe'],
      ended: false,
    })
    expect(p).toMatchObject({ kindLabel: 'Project', team: '', endedAt: '2026-11-29T11:00:00Z', ended: true, tone: 'partial' })
  })

  it("opens a project on the app's project page and gives a task no page (the old /d/ and /p/ links are not used)", () => {
    expect(p.route).toBe('/project/prj_0123456789ab')
    expect(t.route).toBeNull()
  })

  it('drops malformed rows and repeats, and invents no title or status words', () => {
    const items = mapWorkItems([task, task, null, 'x', { kind: 'chat', id: 'c1' }, { kind: 'task', id: '' }, { kind: 'task', id: 'tsk_1', status: 'crashed' }])
    expect(items.map((i) => i.id)).toEqual(['tsk_0123456789ab', 'tsk_1'])
    expect(items[1]).toMatchObject({ title: 'Untitled', statusWord: 'Did not finish', tone: 'failed', tags: [], team: '' })
    expect(mapWorkItems({ not: 'a list' })).toEqual([])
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
      { name: 'a1', stateWord: 'Did not finish', facts: ['3 credits', 'about $0.60', '2 tries'] },
      { name: 'a2', stateWord: 'Waiting its turn', facts: [] },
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

describe('statusOptions', () => {
  it("orders live work first and tells apart the two statuses that share the server's words", () => {
    expect(statusOptions(['done', 'awaiting_approval', 'running', 'waiting_user'])).toEqual([
      { value: 'running', label: 'Working' },
      { value: 'waiting_user', label: 'Waiting for your answer (tasks)' },
      { value: 'awaiting_approval', label: 'Waiting for your answer (projects)' },
      { value: 'done', label: 'Done' },
    ])
  })

  it('always offers the chosen status', () => {
    expect(statusOptions([], 'crashed')).toEqual([{ value: 'crashed', label: 'Did not finish' }])
  })
})

describe('whenLabel', () => {
  it('reads a time and says nothing for one it cannot read', () => {
    const now = new Date('2026-12-04T15:00:00')
    expect(whenLabel('2026-12-04T09:30:00', now)).toMatch(/^today, /)
    expect(whenLabel('2026-11-30T09:30:00', now)).not.toBe('')
    expect(whenLabel('', now)).toBe('')
    expect(whenLabel('not a date', now)).toBe('')
  })
})

describe('workQuery', () => {
  it("asks only for the filters in use, inside the router's bounds", () => {
    expect(workQuery({ q: '', tag: '', status: '' }, 51)).toBe('limit=51')
    expect(workQuery({ q: ' menu  cafe ', tag: 'cafe', status: 'done' }, 500, 200)).toBe('tag=cafe&q=menu++cafe&status=done&limit=200&offset=200')
    expect(new URLSearchParams(workQuery({ q: 'x'.repeat(300), tag: '', status: '' }, 1)).get('q')).toHaveLength(200)
  })
})

function stubFetch(answer: (url: string, init?: RequestInit) => { status?: number; body?: unknown }) {
  const f = vi.fn(async (url: string, init?: RequestInit) => {
    const { status = 200, body = null } = answer(url, init)
    return { ok: status >= 200 && status < 300, status, json: async () => body }
  })
  vi.stubGlobal('fetch', f)
  return f
}

const rows = (n: number, from = 0): WorkItemOut[] => Array.from({ length: n }, (_, i) => ({ ...task, id: `tsk_${String(from + i).padStart(12, '0')}` }))

describe('the reads and the write', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('asks for one more row than it shows: that is how it knows there is more', async () => {
    const f = stubFetch(() => ({ body: rows(51) }))
    const page = await fetchWork({ q: '', tag: '', status: '' }, 50)
    expect(f).toHaveBeenCalledTimes(1)
    expect(f.mock.calls[0][0]).toBe('/api/work?limit=51')
    expect(page.items).toHaveLength(50)
    expect(page.more).toBe(true)
  })

  it('pages past the 200-row cap with offset, and stops at a short page', async () => {
    const f = stubFetch((url) => {
      const p = new URLSearchParams(url.split('?')[1])
      const offset = Number(p.get('offset') ?? 0)
      return { body: rows(Math.min(Number(p.get('limit')), 230 - offset), offset) }
    })
    const page = await fetchWork({ q: '', tag: 'cafe', status: '' }, 250)
    expect(f.mock.calls.map((c) => c[0])).toEqual(['/api/work?tag=cafe&limit=200', '/api/work?tag=cafe&limit=51&offset=200'])
    expect(page.items).toHaveLength(230)
    expect(page.more).toBe(false)
  })

  it('replaces the tags with a PUT that carries the token and the words as typed', async () => {
    const f = stubFetch(() => ({ body: { tags: ['cafe menu', 'weekly'] } }))
    expect(await saveWorkTags('task', 'tsk_0123456789ab', ['Cafe Menu', 'weekly'])).toEqual(['cafe menu', 'weekly'])
    const [url, init] = f.mock.calls[0]
    expect(url).toBe('/api/work/task/tsk_0123456789ab/tags')
    expect(init?.method).toBe('PUT')
    expect(init?.body).toBe('{"tags":["Cafe Menu","weekly"]}')
    expect(new Headers(init?.headers).get('X-Sutra-Token')).toBeTruthy()
  })

  it('reads a summary at its own route', async () => {
    const f = stubFetch(() => ({ body: summary }))
    const s = await fetchWorkSummary('prj_0123456789ab')
    expect(f.mock.calls[0][0]).toBe('/api/projects/prj_0123456789ab/summary')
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

describe('useWork in the served app (LIVE): real reads only, never sample rows', () => {
  async function liveHook() {
    vi.stubEnv('VITE_SUTRA_LIVE', '1')
    vi.stubGlobal('EventSource', undefined)
    vi.resetModules()
    const { useWork } = await import('../hooks/useWork')
    return renderHook(() => useWork())
  }

  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    vi.resetModules()
  })

  it('is loading first, then a fresh install is ready with nothing in it', async () => {
    stubFetch(() => ({ body: [] }))
    const { result } = await liveHook()
    expect(result.current.load).toBe('loading')
    expect(result.current.items).toEqual([])
    await waitFor(() => expect(result.current.load).toBe('ready'))
    expect(result.current.items).toEqual([])
    expect(result.current.vocabulary).toEqual([])
  })

  it('is off when the server has no Work routes (SUTRA_WORK_V1 off: 404)', async () => {
    stubFetch(() => ({ status: 404 }))
    const { result } = await liveHook()
    await waitFor(() => expect(result.current.load).toBe('off'))
    expect(result.current.items).toEqual([])
  })

  it('is an error, with nothing shown, when the server fails', async () => {
    stubFetch(() => ({ status: 500 }))
    const { result } = await liveHook()
    await waitFor(() => expect(result.current.load).toBe('error'))
    expect(result.current.items).toEqual([])
  })

  it('shows the real rows, asks again after the search pause, and saves tags then refreshes', async () => {
    let kept = ['cafe'] // the server's copy of the task's tags
    const f = stubFetch((url, init) => {
      if (init?.method === 'PUT') {
        kept = ['cafe menu']
        return { body: { tags: kept } }
      }
      if (url.startsWith('/api/work/tags')) return { body: kept.map((tag) => ({ tag, count: 1 })) }
      return { body: [{ ...task, tags: kept }, project] }
    })
    const { result } = await liveHook()
    await waitFor(() => expect(result.current.load).toBe('ready'))
    expect(result.current.items.map((i) => i.title)).toEqual(['Write the menu for my cafe', 'Cafe site'])
    expect(result.current.vocabulary).toEqual([{ tag: 'cafe', count: 1 }])
    expect(result.current.statuses).toEqual(['queued', 'done_with_open_items'])

    act(() => result.current.setQuery('menu'))
    expect(f.mock.calls.some((c) => String(c[0]).includes('q=menu'))).toBe(false) // not before the pause
    await waitFor(() => expect(f.mock.calls.some((c) => String(c[0]).includes('q=menu'))).toBe(true))

    let problem: string | null = 'unset'
    await act(async () => {
      problem = await result.current.saveTags(result.current.items[0], ['Cafe Menu'])
    })
    expect(problem).toBeNull()
    const put = f.mock.calls.find((c) => c[1]?.method === 'PUT')
    expect(put?.[0]).toBe('/api/work/task/tsk_0123456789ab/tags')
    expect(put?.[1]?.body).toBe('{"tags":["Cafe Menu"]}')
    expect(result.current.items[0].tags).toEqual(['cafe menu'])
    await waitFor(() => expect(result.current.vocabulary).toEqual([{ tag: 'cafe menu', count: 1 }])) // the refresh after the save
  })

  it('returns the rule, and sends nothing, for a tag the server would refuse', async () => {
    const f = stubFetch(() => ({ body: [task] }))
    const { result } = await liveHook()
    await waitFor(() => expect(result.current.load).toBe('ready'))
    let problem: string | null = null
    await act(async () => {
      problem = await result.current.saveTags(result.current.items[0], ['bad/tag'])
    })
    expect(problem).toBe('A tag is 1 to 30 letters, digits, spaces, dashes or underscores.')
    expect(f.mock.calls.some((c) => c[1]?.method === 'PUT')).toBe(false)
  })

  it('reads "How did it go?" once and keeps it', async () => {
    const f = stubFetch((url) => (url.endsWith('/summary') ? { body: summary } : { body: [] }))
    const { result } = await liveHook()
    await waitFor(() => expect(result.current.load).toBe('ready'))
    act(() => result.current.loadSummary('prj_0123456789ab'))
    await waitFor(() => expect(result.current.summaries.prj_0123456789ab?.status).toBe('ready'))
    act(() => result.current.loadSummary('prj_0123456789ab'))
    expect(f.mock.calls.filter((c) => String(c[0]).endsWith('/summary'))).toHaveLength(1)
  })

  it('says when there is nothing to say about a project (404), with no retry', async () => {
    stubFetch((url) => (url.endsWith('/summary') ? { status: 404 } : { body: [] }))
    const { result } = await liveHook()
    await waitFor(() => expect(result.current.load).toBe('ready'))
    act(() => result.current.loadSummary('prj_0123456789ab'))
    await waitFor(() => expect(result.current.summaries.prj_0123456789ab?.status).toBe('error'))
    expect(result.current.summaries.prj_0123456789ab).toEqual({ status: 'error', message: 'There is nothing to say about that project.', retry: false })
  })
})
