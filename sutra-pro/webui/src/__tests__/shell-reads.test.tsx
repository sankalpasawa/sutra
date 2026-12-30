import { act, renderHook, waitFor } from '@testing-library/react'
import { useNeedsYouCount } from '../hooks/useAttention'
import { useProjects } from '../hooks/useProjects'
import { errorEnvelope, routeFetch, type Harness } from '../test/liveHarness'

/** The two reads the whole shell leans on, with the network as their only source: the project list (GET /api/projects, refetched on a
 *  project event) and the attention count (GET /api/needs-you). A failed read leaves the list empty and the count at 0: there is no
 *  sample project and no sample number to fall back to. */

const PLAN = { id: 'prj_0a1b2c3d4e5f', title: 'Launch plan', status: 'running', paused: false, teams: 3, waiting: 0, created_at: '2026-12-01T09:00:00Z' }
const PLAN2 = { id: 'prj_1b2c3d4e5f60', title: 'Pricing page', status: 'awaiting_approval', paused: false, created_at: '2026-12-02T09:00:00Z' }

let net: Harness
afterEach(() => {
  const stray = net.unmatched()
  net.restore()
  expect(stray).toEqual([])
})

describe('useProjects', () => {
  it('starts empty, fills from GET /api/projects, and reads again on a project event', async () => {
    let rows: unknown[] = [PLAN]
    net = routeFetch({ 'GET /api/projects': () => rows as object })
    const { result } = renderHook(() => useProjects())
    expect(result.current.rows).toEqual([]) // nothing before the first answer, never a sample project
    await waitFor(() => expect(result.current.rows).toEqual([{ id: PLAN.id, name: 'Launch plan', state: 'running', paused: false, teams: 3, waiting: 0 }]))
    expect(net.streams()).toEqual(['/api/events'])

    rows = [PLAN2, PLAN]
    act(() => net.emit('project.created', {}))
    await waitFor(() => expect(result.current.rows.map((p) => p.id)).toEqual([PLAN2.id, PLAN.id]))
    expect(net.calls().map((c) => `${c.method} ${c.url}`)).toEqual(['GET /api/projects', 'GET /api/projects'])
  })

  it('reads again when something begins to wait for you or is answered, once however many parts of the page show the list', async () => {
    let waiting = 0
    net = routeFetch({ 'GET /api/projects': () => [{ ...PLAN, waiting }] })
    const { result } = renderHook(() => [useProjects(), useProjects()] as const)
    await waitFor(() => expect(result.current[1].rows[0]?.waiting).toBe(0))
    for (waiting of [1, 0]) {
      act(() => net.emit('needs_you.changed', {}))
      await waitFor(() => expect(result.current[0].rows[0]?.waiting).toBe(waiting))
    }
    expect(net.calls()).toHaveLength(3)
  })

  it('stays empty when GET /api/projects fails: no sample project', async () => {
    net = routeFetch({ 'GET /api/projects': () => errorEnvelope(500, 'internal', 'projects are down') })
    const { result } = renderHook(() => useProjects())
    await waitFor(() => expect(net.calls()).toHaveLength(1))
    await act(async () => {})
    expect(result.current.rows).toEqual([])
  })
})

describe('useNeedsYouCount', () => {
  it('is the number of rows GET /api/needs-you holds, when nobody was cut off', async () => {
    net = routeFetch({ 'GET /api/heads-up': [], 'GET /api/needs-you': [{ message_id: 1, session_id: 'cs_org', kind: 'question', text: 'Which logo?' }, { message_id: 2, session_id: 'cs_org', kind: 'approval', text: 'Add a team?' }] })
    const { result } = renderHook(() => useNeedsYouCount())
    expect(result.current).toBe(0)
    await waitFor(() => expect(result.current).toBe(2))
    expect(net.calls().map((c) => `${c.method} ${c.url}`)).toEqual(['GET /api/needs-you', 'GET /api/heads-up'])
  })

  it('stays 0 when the read fails: no sample number', async () => {
    net = routeFetch({ 'GET /api/heads-up': [], 'GET /api/needs-you': () => errorEnvelope(500, 'internal', 'down') })
    const { result } = renderHook(() => useNeedsYouCount())
    await waitFor(() => expect(net.calls()).toHaveLength(2))
    await act(async () => {})
    expect(result.current).toBe(0)
  })
})
