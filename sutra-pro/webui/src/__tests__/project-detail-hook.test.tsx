import { act, renderHook, waitFor } from '@testing-library/react'
import { useProjectDetail } from '../hooks/useProjectDetail'
import { errorEnvelope, routeFetch, type Harness } from '../test/liveHarness'
import { AUDIT, MESSAGES, PID, projectPageRoutes, projectSnapshot } from '../test/fixtures/project/wire'

// The one path is the network: the hook starts `loading` and ends `ready`, `missing` (404) or `error`, never a sample.
let net: Harness | undefined
afterEach(() => net?.restore())

describe('useProjectDetail — reads the server', () => {
  it('is loading first, then ready with the project, its audit and its hand-offs', async () => {
    net = routeFetch(projectPageRoutes())
    const { result } = renderHook(() => useProjectDetail(PID))
    expect(result.current.state.status).toBe('loading')
    await waitFor(() => expect(result.current.state.status).toBe('ready'))
    if (result.current.state.status !== 'ready') throw new Error('not ready')
    const { snapshot, audit, messages } = result.current.state.data
    expect(snapshot.project.id).toBe(PID)
    expect(audit).toEqual(AUDIT)
    expect(messages).toEqual(MESSAGES)
    expect(net.calls().map((c) => `${c.method} ${c.url}`).sort()).toEqual(
      [
        `GET /api/projects/${PID}`,
        `GET /api/projects/${PID}/audit?after=0&limit=500`,
        `GET /api/projects/${PID}/messages?after=0&limit=500`,
      ].sort(),
    )
    expect(net.streams()).toEqual(['/api/events'])
    expect(net.unmatched()).toEqual([])
  })

  it('refetches the three reads when the server says the project changed', async () => {
    let reads = 0
    net = routeFetch({ ...projectPageRoutes(), [`GET /api/projects/${PID}`]: () => (reads += 1, projectSnapshot()) })
    const { result } = renderHook(() => useProjectDetail(PID))
    await waitFor(() => expect(result.current.state.status).toBe('ready'))
    expect(reads).toBe(1)
    net.emit('project.updated', {})
    await waitFor(() => expect(reads).toBe(2))
    net.emit('chat.message', {}) // not an event that changes the page
    net.emit('project.updated', {})
    await waitFor(() => expect(reads).toBe(3))
  })

  it.each([
    ['running', 3],
    ['done', 1],
  ] as const)('a project that is %s is read %i times in 40 seconds, when no event comes', async (status, times) => {
    let reads = 0
    net = routeFetch({ ...projectPageRoutes(), [`GET /api/projects/${PID}`]: () => (reads += 1, projectSnapshot({ status })) })
    vi.useFakeTimers()
    try {
      const { unmount } = renderHook(() => useProjectDetail(PID))
      await act(async () => void (await vi.advanceTimersByTimeAsync(41_000)))
      expect(reads).toBe(times)
      unmount()
    } finally {
      vi.useRealTimers()
    }
  })

  it('every state it passes through on the way is `loading` or `ready`: never `missing` or a sample first', async () => {
    net = routeFetch(projectPageRoutes())
    const seen: string[] = []
    const { result } = renderHook(() => {
      const r = useProjectDetail(PID)
      seen.push(r.state.status)
      return r
    })
    await waitFor(() => expect(result.current.state.status).toBe('ready'))
    expect(seen[0]).toBe('loading')
    expect(new Set(seen)).toEqual(new Set(['loading', 'ready']))
  })

  it('a 404 on the project is `missing`, never a sample project', async () => {
    net = routeFetch({ ...projectPageRoutes(), [`GET /api/projects/${PID}`]: errorEnvelope(404, 'not_found', 'no such project') })
    const { result } = renderHook(() => useProjectDetail(PID))
    await waitFor(() => expect(result.current.state.status).toBe('missing'))
  })

  it('another failure is `error` with the server sentence', async () => {
    net = routeFetch({ ...projectPageRoutes(), [`GET /api/projects/${PID}`]: errorEnvelope(500, 'internal', 'the store is locked') })
    const { result } = renderHook(() => useProjectDetail(PID))
    await waitFor(() => expect(result.current.state).toMatchObject({ status: 'error', error: { message: 'the store is locked' } }))
  })

  it('no id is `missing` and asks for nothing', async () => {
    net = routeFetch({})
    const { result } = renderHook(() => useProjectDetail(undefined))
    await waitFor(() => expect(result.current.state.status).toBe('missing'))
    expect(net.calls()).toEqual([])
  })

  it('moving to another project shows loading, never the last project', async () => {
    const other = 'prj_0000000b2c3d'
    net = routeFetch({
      ...projectPageRoutes(),
      [`GET /api/projects/${other}`]: () => new Promise<never>(() => {}),
      [`GET /api/projects/${other}/audit?after=0&limit=500`]: [],
      [`GET /api/projects/${other}/messages?after=0&limit=500`]: [],
    })
    const { result, rerender } = renderHook(({ id }) => useProjectDetail(id), { initialProps: { id: PID } })
    await waitFor(() => expect(result.current.state.status).toBe('ready'))
    rerender({ id: other })
    expect(result.current.state.status).toBe('loading')
  })
})
