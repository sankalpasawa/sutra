import { renderHook, waitFor } from '@testing-library/react'
import type { AuditRow, NodeMessage } from '../api/project'
import { bootServed, routeFetch, type Harness } from '../test/liveHarness'
import { PID, projectPageRoutes } from '../test/fixtures/project/wire'

/** The server returns the LOWEST 500 rows after a number, so the hook reads on, 500 at a time: a long project keeps its newest rows. */

const audit = (n: number): AuditRow => ({
  seq: n,
  at: '2026-11-02T09:00:00Z',
  action: 'custom.thing',
  actor: 'worker',
  node_id: 'nd_000000000002',
  reason: `row ${n}`,
  decision: 'n/a',
})
const said = (n: number): NodeMessage => ({ seq: n, kind: 'note', from: { node_id: 'nd_000000000002' }, body: `said number ${n}` })
const range = <T,>(from: number, to: number, make: (n: number) => T): T[] =>
  Array.from({ length: to - from + 1 }, (_, i) => make(from + i))

let net: Harness | undefined
let unboot: (() => void) | undefined
afterEach(() => {
  net?.restore()
  unboot?.()
  net = undefined
  unboot = undefined
  vi.resetModules()
})

async function hook(): Promise<typeof import('../hooks/useProjectDetail')> {
  unboot = bootServed()
  vi.resetModules()
  return import('../hooks/useProjectDetail')
}

describe('useProjectDetail reads every audit row and message, not the first 500', () => {
  it('walks after=0, after=500 for 700 audit rows and 620 messages, and keeps the newest', async () => {
    net = routeFetch({
      ...projectPageRoutes(),
      [`GET /api/projects/${PID}/audit?after=0&limit=500`]: range(1, 500, audit),
      [`GET /api/projects/${PID}/audit?after=500&limit=500`]: range(501, 700, audit),
      [`GET /api/projects/${PID}/messages?after=0&limit=500`]: range(1, 500, said),
      [`GET /api/projects/${PID}/messages?after=500&limit=500`]: range(501, 620, said),
    })
    const { useProjectDetail } = await hook()
    const { result } = renderHook(() => useProjectDetail(PID))
    await waitFor(() => expect(result.current.state.status).toBe('ready'))
    if (result.current.state.status !== 'ready') throw new Error('not ready')
    const { audit: rows, messages } = result.current.state.data
    expect(rows).toHaveLength(700)
    expect(rows[699].seq).toBe(700)
    expect(messages).toHaveLength(620)
    expect(messages[619].seq).toBe(620)
    expect(net.calls().map((c) => `${c.method} ${c.url}`).sort()).toEqual(
      [
        `GET /api/projects/${PID}`,
        `GET /api/projects/${PID}/audit?after=0&limit=500`,
        `GET /api/projects/${PID}/audit?after=500&limit=500`,
        `GET /api/projects/${PID}/messages?after=0&limit=500`,
        `GET /api/projects/${PID}/messages?after=500&limit=500`,
      ].sort(),
    )
    expect(net.unmatched()).toEqual([])
  })

  it('a refresh reads only the rows after the last one it holds, and appends them', async () => {
    let later: AuditRow[] = []
    net = routeFetch({
      ...projectPageRoutes(),
      [`GET /api/projects/${PID}/audit?after=0&limit=500`]: range(1, 3, audit),
      [`GET /api/projects/${PID}/audit?after=3&limit=500`]: () => later,
      [`GET /api/projects/${PID}/messages?after=0&limit=500`]: range(1, 2, said),
      [`GET /api/projects/${PID}/messages?after=2&limit=500`]: [],
    })
    const { useProjectDetail } = await hook()
    const { result } = renderHook(() => useProjectDetail(PID))
    await waitFor(() => expect(result.current.state.status).toBe('ready'))
    later = [audit(4)]
    net.emit('project.updated', {})
    await waitFor(() => {
      if (result.current.state.status !== 'ready') throw new Error('not ready')
      expect(result.current.state.data.audit.map((r) => r.seq)).toEqual([1, 2, 3, 4])
    })
    expect(net.calls().filter((c) => c.url.includes('/audit?')).map((c) => c.url)).toEqual([
      `/api/projects/${PID}/audit?after=0&limit=500`,
      `/api/projects/${PID}/audit?after=3&limit=500`,
    ])
    expect(net.unmatched()).toEqual([])
  })

  it('a read that fails after rows were got keeps those rows instead of blanking the list', async () => {
    net = routeFetch({
      ...projectPageRoutes(),
      [`GET /api/projects/${PID}/audit?after=0&limit=500`]: range(1, 500, audit),
      [`GET /api/projects/${PID}/audit?after=500&limit=500`]: () => {
        throw new Error('locked')
      },
    })
    const { useProjectDetail } = await hook()
    const { result } = renderHook(() => useProjectDetail(PID))
    await waitFor(() => expect(result.current.state.status).toBe('ready'))
    if (result.current.state.status !== 'ready') throw new Error('not ready')
    expect(result.current.state.data.audit).toHaveLength(500)
  })
})
