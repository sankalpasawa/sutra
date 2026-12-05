/** useTeamList: one team list for the whole page. Reads only (GET /api/departments, GET /api/needs-you); every fetch is a stub
 *  that throws on a URL it does not know, so a changed URL or an extra call is red. */
import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const json = (status: number, body: unknown): Response => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

// GET /api/departments as the server returns it (DepartmentOut), the team being the owner's "sutra-pulse"
const DEPARTMENTS = [
  { id: 'web-design', name: 'sutra-pulse', purpose: 'Design', node_status: 'idle', last_status: 'stopped', live_task_id: null, session_id: 'cs_dept_web-design', functions: [] },
  { id: 'growth', name: 'Growth', purpose: '', node_status: 'idle', last_status: 'done', live_task_id: null, session_id: null, functions: [] },
]
const NEEDS = [{ message_id: 1, kind: 'question', dept_id: 'web-design' }]

class FakeEventSource {
  static opened: FakeEventSource[] = []
  readonly url: string
  closed = false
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
  close(): void {
    this.closed = true
  }
  emit(type: string): void {
    const frame = new MessageEvent(type, { data: '{}', lastEventId: '3' })
    for (const fn of this.listeners.get(type) ?? []) fn(frame)
  }
}

let calls: string[] = []
let departments: unknown = DEPARTMENTS
let needs: unknown = NEEDS
let failing = false

function stubFetch(): void {
  vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
    const call = `${init.method ?? 'GET'} ${url}`
    calls.push(call)
    if (failing) return Promise.resolve(json(500, { error: { code: 'internal', message: 'down' } }))
    if (call === 'GET /api/departments') return Promise.resolve(json(200, departments))
    if (call === 'GET /api/needs-you') return Promise.resolve(json(200, needs))
    throw new Error(`unexpected call ${call}`)
  })
}

/** A fresh module (so a fresh store) with LIVE on or off, as the served app and vite dev / tests are. */
async function load(live: boolean) {
  vi.resetModules()
  vi.doMock('../api/config', async (importOriginal) => ({ ...(await importOriginal<typeof import('../api/config')>()), LIVE: live }))
  return (await import('../hooks/useTeamList')).useTeamList
}

beforeEach(() => {
  calls = []
  departments = DEPARTMENTS
  needs = NEEDS
  failing = false
  FakeEventSource.opened = []
  vi.stubGlobal('EventSource', FakeEventSource as unknown as typeof EventSource)
  stubFetch()
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.doUnmock('../api/config')
})

const READ_PAIR = ['GET /api/departments', 'GET /api/needs-you']

describe('useTeamList', () => {
  it('reads exactly the two lists once, and names each team the way the owner does', async () => {
    const useTeamList = await load(true)
    const { result } = renderHook(() => useTeamList())
    expect(result.current.status).toBe('loading')
    await waitFor(() => expect(result.current.status).toBe('ready'))
    expect(calls).toEqual(READ_PAIR)
    expect(result.current.teams).toEqual([
      { id: 'web-design', name: 'sutra-pulse', tone: 'needs', word: 'Needs your answer', sessionId: 'cs_dept_web-design', purpose: 'Design', functions: [] },
      { id: 'growth', name: 'Growth', tone: 'done', word: 'Done', sessionId: null, purpose: '', functions: [] },
    ])
  })

  it('two parts of the page showing the team list make two reads in all, not four', async () => {
    const useTeamList = await load(true)
    const first = renderHook(() => useTeamList())
    const second = renderHook(() => useTeamList())
    await waitFor(() => expect(first.result.current.status).toBe('ready'))
    await waitFor(() => expect(second.result.current.status).toBe('ready'))
    expect(calls).toEqual(READ_PAIR)
    expect(second.result.current.teams).toBe(first.result.current.teams)
  })

  it('follows the stream: its topics, and a needs_you.changed frame reads both lists once more', async () => {
    const useTeamList = await load(true)
    const { result } = renderHook(() => useTeamList())
    await waitFor(() => expect(result.current.status).toBe('ready'))
    expect(FakeEventSource.opened.map((s) => s.url)).toEqual(['/api/events?topics=node%2Cneeds_you%2Ctask%2Cchart%2Cserver'])

    needs = []
    await act(async () => {
      FakeEventSource.opened[0].emit('needs_you.changed')
    })
    await waitFor(() => expect(result.current.teams[0].tone).toBe('idle'))
    expect(calls).toEqual([...READ_PAIR, ...READ_PAIR])
  })

  it('frames that arrive while a read is out make ONE more read after it (that read may predate them)', async () => {
    const useTeamList = await load(true)
    const { result } = renderHook(() => useTeamList())
    await waitFor(() => expect(result.current.status).toBe('ready'))

    // the next departments read is held open while three frames arrive
    let release: () => void = () => {}
    const held = new Promise<void>((resolve) => {
      release = resolve
    })
    const answer = (url: string): Response => json(200, url === '/api/departments' ? departments : needs)
    vi.stubGlobal('fetch', async (url: string) => {
      calls.push(`GET ${url}`)
      await held
      return answer(url)
    })
    await act(async () => {
      FakeEventSource.opened[0].emit('node.updated')
      FakeEventSource.opened[0].emit('task.updated')
      FakeEventSource.opened[0].emit('chart.changed')
    })
    expect(calls).toEqual([...READ_PAIR, ...READ_PAIR])
    await act(async () => {
      release()
      await held
    })
    await waitFor(() => expect(calls).toHaveLength(6))
    expect(calls).toEqual([...READ_PAIR, ...READ_PAIR, ...READ_PAIR])
  })

  it('a stream frame about something else reads nothing', async () => {
    const useTeamList = await load(true)
    const { result } = renderHook(() => useTeamList())
    await waitFor(() => expect(result.current.status).toBe('ready'))
    await act(async () => {
      FakeEventSource.opened[0].emit('chat.message')
    })
    expect(calls).toEqual(READ_PAIR)
  })

  it('a refresh that fails keeps the last good list', async () => {
    const useTeamList = await load(true)
    const { result } = renderHook(() => useTeamList())
    await waitFor(() => expect(result.current.status).toBe('ready'))
    const good = result.current.teams

    failing = true
    await act(async () => {
      FakeEventSource.opened[0].emit('node.updated')
    })
    await waitFor(() => expect(calls).toEqual([...READ_PAIR, 'GET /api/departments', 'GET /api/needs-you']))
    expect(result.current.status).toBe('ready')
    expect(result.current.teams).toBe(good)
  })

  it('a first read that fails is an error with no team (never a sample one), and reload() tries again', async () => {
    failing = true
    const useTeamList = await load(true)
    const { result } = renderHook(() => useTeamList())
    await waitFor(() => expect(result.current.status).toBe('error'))
    expect(result.current.teams).toEqual([])

    failing = false
    await act(async () => {
      result.current.reload()
    })
    await waitFor(() => expect(result.current.status).toBe('ready'))
    expect(result.current.teams.map((t) => t.id)).toEqual(['web-design', 'growth'])
  })

  it('stops listening to the stream when nothing shows the list any more', async () => {
    const useTeamList = await load(true)
    const { result, unmount } = renderHook(() => useTeamList())
    await waitFor(() => expect(result.current.status).toBe('ready'))
    unmount()
    expect(FakeEventSource.opened.map((s) => s.closed)).toEqual([true])
  })

  it('outside the served app it stays loading, empty, and makes no request', async () => {
    const useTeamList = await load(false)
    const { result } = renderHook(() => useTeamList())
    await act(async () => {
      result.current.reload()
      await Promise.resolve()
    })
    expect(result.current.status).toBe('loading')
    expect(result.current.teams).toEqual([])
    expect(calls).toEqual([])
    expect(FakeEventSource.opened).toEqual([])
  })
})
