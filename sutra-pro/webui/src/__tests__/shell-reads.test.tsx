import { act, renderHook, waitFor } from '@testing-library/react'
import { useNeedsYouCount } from '../hooks/useNeedsYouCount'
import { useProjects } from '../hooks/useProjects'
import { errorEnvelope, routeFetch, type Harness } from '../test/liveHarness'

/** The two reads the whole shell leans on, with the network as their only source: the project list (GET /api/projects, refetched on a
 *  project event) and the attention count (GET /api/needs-you). A failed read leaves the list empty and the count at 0: there is no
 *  sample project and no sample number to fall back to. */

// the event stream only opens in the served app
vi.mock('../api/config', async () => (await import('../test/liveHarness')).liveConfig())

const PLAN = { id: 'prj_0a1b2c3d4e5f', title: 'Launch plan', status: 'running', paused: false, created_at: '2026-12-01T09:00:00Z' }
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
    expect(result.current.projects).toEqual([]) // nothing before the first answer, never a sample project
    await waitFor(() => expect(result.current.projects).toEqual([{ id: PLAN.id, name: 'Launch plan', status: 'running' }]))
    expect(net.streams()).toEqual(['/api/events?topics=project%2Cnode'])

    rows = [PLAN2, PLAN]
    act(() => net.emit('project.created', {}))
    await waitFor(() => expect(result.current.projects.map((p) => p.id)).toEqual([PLAN2.id, PLAN.id]))
    expect(result.current.projects[0].status).toBe('attention') // awaiting approval shows as "needs you"
    expect(net.calls().map((c) => `${c.method} ${c.url}`)).toEqual(['GET /api/projects', 'GET /api/projects'])
  })

  it('stays empty when GET /api/projects fails: no sample project', async () => {
    net = routeFetch({ 'GET /api/projects': () => errorEnvelope(500, 'internal', 'projects are down') })
    const { result } = renderHook(() => useProjects())
    await waitFor(() => expect(net.calls()).toHaveLength(1))
    await act(async () => {})
    expect(result.current.projects).toEqual([])
  })

  it('reload() reads the list again now', async () => {
    net = routeFetch({ 'GET /api/projects': [PLAN] })
    const { result } = renderHook(() => useProjects())
    await waitFor(() => expect(result.current.projects).toHaveLength(1))
    act(() => result.current.reload())
    await waitFor(() => expect(net.calls().filter((c) => c.url === '/api/projects')).toHaveLength(2))
  })
})

describe('useNeedsYouCount', () => {
  it('is the number of rows GET /api/needs-you holds', async () => {
    net = routeFetch({ 'GET /api/needs-you': [{ message_id: 1, session_id: 'cs_org', kind: 'question', text: 'Which logo?' }, { message_id: 2, session_id: 'cs_org', kind: 'approval', text: 'Add a team?' }] })
    const { result } = renderHook(() => useNeedsYouCount())
    expect(result.current).toBe(0)
    await waitFor(() => expect(result.current).toBe(2))
    expect(net.calls().map((c) => `${c.method} ${c.url}`)).toEqual(['GET /api/needs-you'])
  })

  it('stays 0 when the read fails: no sample number', async () => {
    net = routeFetch({ 'GET /api/needs-you': () => errorEnvelope(500, 'internal', 'down') })
    const { result } = renderHook(() => useNeedsYouCount())
    await waitFor(() => expect(net.calls()).toHaveLength(1))
    await act(async () => {})
    expect(result.current).toBe(0)
  })
})
