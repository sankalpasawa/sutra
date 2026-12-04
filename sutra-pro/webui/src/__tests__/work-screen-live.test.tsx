/** Work in the SERVED app (LIVE on): the two live behaviours — "Show more" (fifty more rows each
 *  press, and never past 800) and the list refreshing itself off the invalidation stream.
 *
 *  The routes:
 *    GET /api/work?tag=&q=&status=&limit=&offset=   sutra_app/orchestrator/api/work.py:46-48
 *    GET /api/work/tags                            sutra_app/orchestrator/api/work.py:52
 *    GET /api/events?topics=task,project           sutra_app/orchestrator/api/events.py
 *
 *  The list asks for one row more than it shows: that extra row is how it knows there are more
 *  (api/work.ts fetchWork). Timers are faked: the 1.5 s settle window after a burst of frames is
 *  stepped, never waited for. */
import { act } from 'react'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { renderHook } from '@testing-library/react'
import { WorkScreen } from '../screens/WorkScreen'
import { useWork, WORK_MOST, WORK_PAGE } from '../hooks/useWork'

vi.mock('../api/config', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/config')>()),
  LIVE: true,
}))

const answerWith = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body })

/** One row of GET /api/work (WorkItemOut, sutra_app/orchestrator/work.py:130-131). */
function item(n: number) {
  return {
    kind: 'project',
    id: `p-${n}`,
    title: `Project ${n}`,
    status: 'done',
    status_word: 'Done',
    team: '',
    created_at: '2026-12-01T09:00:00Z',
    ended_at: '2026-12-01T10:00:00Z',
    tags: [],
    link: `/p/p-${n}`,
  }
}

/** The stream the page opens (one listener per event name). */
class FakeEventSource {
  static opened: FakeEventSource[] = []
  readonly url: string
  private readonly listeners = new Map<string, Array<(e: Event) => void>>()
  constructor(url: string) {
    this.url = url
    FakeEventSource.opened.push(this)
  }
  addEventListener(type: string, fn: (e: Event) => void): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn])
  }
  removeEventListener(type: string, fn: (e: Event) => void): void {
    this.listeners.set(type, (this.listeners.get(type) ?? []).filter((f) => f !== fn))
  }
  close(): void {}
  emit(type: string, data: unknown = {}): void {
    const frame = new MessageEvent(type, { data: JSON.stringify(data), lastEventId: '3' })
    for (const fn of this.listeners.get(type) ?? []) fn(frame)
  }
}

/** A server that holds `held` rows and answers any window of them. */
function serve(held: () => unknown[]) {
  const seen: string[] = []
  const f = vi.fn(async (url: string, init?: RequestInit) => {
    seen.push(`${init?.method ?? 'GET'} ${url}`)
    const u = new URL(url, 'http://127.0.0.1')
    if (u.pathname === '/api/work') {
      const offset = Number(u.searchParams.get('offset') ?? 0)
      const limit = Number(u.searchParams.get('limit'))
      return answerWith(held().slice(offset, offset + limit))
    }
    if (u.pathname === '/api/work/tags') return answerWith([])
    return answerWith({ error: { code: 'not_found', message: `no route for ${u.pathname}` } }, 404)
  })
  vi.stubGlobal('fetch', f)
  return seen
}

const workReads = (seen: string[]): string[] => seen.filter((c) => c.startsWith('GET /api/work?')).map((c) => c.slice(4))
const params = (url: string): Record<string, string> => Object.fromEntries(new URL(url, 'http://127.0.0.1').searchParams)
const titles = (): string[] =>
  within(screen.getByRole('list', { name: 'Your work' }))
    .getAllByRole('listitem')
    .map((li) => li.querySelector('.work-title')?.textContent ?? '')

async function settle(): Promise<void> {
  for (let i = 0; i < 8; i += 1) {
    await act(async () => {
      await Promise.resolve()
    })
  }
}

async function tick(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
  await settle()
}

beforeEach(() => {
  vi.useFakeTimers()
  FakeEventSource.opened = []
  vi.stubGlobal('EventSource', FakeEventSource as unknown as typeof EventSource)
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

async function openWork(held: () => unknown[]): Promise<string[]> {
  const seen = serve(held)
  render(
    <MemoryRouter initialEntries={['/work']}>
      <Routes>
        <Route path="/work" element={<WorkScreen />} />
        <Route path="/project/:id" element={<div>project page</div>} />
      </Routes>
    </MemoryRouter>,
  )
  await settle()
  return seen
}

describe('"Show more" on the Work list', () => {
  it('asks for fifty more rows and shows them, and goes away when nothing is left', async () => {
    const all = Array.from({ length: 70 }, (_, i) => item(i + 1))
    const seen = await openWork(() => all)

    // the first read asks for 51: fifty to show and one to know there are more
    expect(params(workReads(seen)[0])).toEqual({ limit: '51' })
    expect(titles()).toHaveLength(WORK_PAGE)
    expect(titles()[0]).toBe('Project 1')

    fireEvent.click(screen.getByRole('button', { name: 'Show more' }))
    await settle()

    expect(params(workReads(seen)[1])).toEqual({ limit: '101' })
    expect(titles()).toHaveLength(70) // every row the server holds
    expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull()
  })

  it('keeps the search words, the tag and the state in the next page’s query', async () => {
    const all = Array.from({ length: 70 }, (_, i) => ({ ...item(i + 1), tags: ['cafe'] }))
    const seen = await openWork(() => all)

    fireEvent.change(screen.getByRole('searchbox', { name: 'Find work by words' }), { target: { value: 'project' } })
    await tick(300) // the search box's own pause (SEARCH_MS)
    fireEvent.change(screen.getByRole('combobox', { name: 'Show work by state' }), { target: { value: 'done' } })
    await settle()
    fireEvent.click(screen.getByRole('button', { name: 'Show more' }))
    await settle()

    const last = params(workReads(seen)[workReads(seen).length - 1])
    expect(last).toEqual({ q: 'project', status: 'done', limit: '101' })
  })

  it('stops growing at 800 rows, and never asks for a row past the 801st', async () => {
    const seen = serve(() => Array.from({ length: 2000 }, (_, i) => item(i + 1)))
    const { result } = renderHook(() => useWork())

    expect(result.current.shown).toBe(WORK_PAGE)
    act(() => result.current.showMore())
    expect(result.current.shown).toBe(WORK_PAGE * 2)
    for (let i = 0; i < 20; i += 1) act(() => result.current.showMore())
    expect(result.current.shown).toBe(WORK_MOST)
    for (let i = 0; i < 10; i += 1) await settle()

    // the furthest row ever asked for is the 801st: 800 shown plus the one that says there are more
    const reach = workReads(seen).map((u) => Number(params(u).offset ?? 0) + Number(params(u).limit))
    expect(Math.max(...reach)).toBe(WORK_MOST + 1)
  })
})

describe('the Work list follows the invalidation stream', () => {
  it('opens one stream for the task and project topics', async () => {
    await openWork(() => [item(1)])
    expect(FakeEventSource.opened.map((s) => s.url)).toContain('/api/events?topics=task%2Cproject')
  })

  /** One frame of `type`: the list must read again 1.5 s later, and not before. */
  async function refreshesOn(type: string): Promise<void> {
    let all = [item(1)]
    const seen = await openWork(() => all)
    expect(titles()).toEqual(['Project 1'])
    expect(workReads(seen)).toHaveLength(1)

    all = [item(2), item(1)]
    await act(async () => {
      FakeEventSource.opened[0].emit(type, { id: 'x' })
    })
    await tick(1400)
    expect(workReads(seen)).toHaveLength(1) // still inside the settle window

    await tick(100)
    expect(workReads(seen)).toHaveLength(2)
    expect(titles()).toEqual(['Project 2', 'Project 1'])
  }

  it('refreshes on task.updated', async () => {
    await refreshesOn('task.updated')
  })

  it('refreshes on project.created', async () => {
    await refreshesOn('project.created')
  })

  it('refreshes on project.updated', async () => {
    await refreshesOn('project.updated')
  })

  it('a frame the list does not care about reads nothing again', async () => {
    const seen = await openWork(() => [item(1)])
    await act(async () => {
      FakeEventSource.opened[0].emit('node.updated', { node_id: 'shop.audit' })
    })
    await tick(3000)
    expect(workReads(seen)).toHaveLength(1)
  })
})
