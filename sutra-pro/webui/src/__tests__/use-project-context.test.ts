import { act, renderHook, waitFor } from '@testing-library/react'
import { useProjectContext } from '../hooks/useProjectContext'
import { errorEnvelope, routeFetch, type Harness, type RouteTable } from '../test/liveHarness'
import { DEPT, PID, projectSnapshot } from '../test/fixtures/project/wire'

/** A project's context (files, instructions, memory, preview): the team is resolved from the run, then four reads, exact URLs.
 *  Loading first, then ready or an honest error; never sample data. */
const LIMITS = { max_files: 50, max_bytes: 20971520, max_chars: 400000, instructions_chars: 4000, memory_entries: 30, entry_chars: 300, whole_chars: 50000 }
const FILES = {
  files: [{ id: 'pf_000000000001', name: 'notes.md', kind: 'text', size: 21, chars: 21, enabled: true, added_at: '2026-11-02T10:00:00Z', reference_only: false }],
  totals: { files: 1, bytes: 21, chars: 21 },
  mode: 'whole',
  limits: LIMITS,
}
const INSTRUCTIONS = { text: 'Plain and direct.', rev: 'r1', updated_at: null, max_chars: 4000 }
const MEMORY = { enabled: true, entries: [], rev: 'r2', max_entries: 30, entry_chars: 300 }
const CONTEXT = {
  off: false,
  mode: 'whole',
  chat_stable: 'Project: x',
  chat_context: '',
  run_block: 'Project: x',
  parts: [],
  files_used: ['notes.md'],
  files_total: 1,
  memory_on: true,
  sizes: { chat_stable: 10, chat_context: 0, run_block: 10 },
}

function routes(dept = DEPT): RouteTable {
  return {
    [`GET /api/teams/${dept}/files`]: FILES,
    [`GET /api/teams/${dept}/instructions`]: INSTRUCTIONS,
    [`GET /api/teams/${dept}/memory`]: MEMORY,
    [`GET /api/teams/${dept}/context`]: CONTEXT,
  }
}

let net: Harness | undefined
afterEach(() => net?.restore())

describe('useProjectContext', () => {
  it('is loading first; with the team named it reads the four routes and is ready', async () => {
    net = routeFetch(routes())
    const { result } = renderHook(() => useProjectContext({ id: PID, deptId: DEPT }))
    expect(result.current.state).toEqual({ status: 'loading' })
    await waitFor(() => expect(result.current.state.status).toBe('ready'))
    if (result.current.state.status !== 'ready') throw new Error('not ready')
    expect(result.current.state.dept).toBe(DEPT)
    expect(result.current.state.data.files.files.map((f) => f.name)).toEqual(['notes.md'])
    expect(result.current.state.data.instructions.text).toBe('Plain and direct.')
    expect(result.current.dept).toBe(DEPT)
    expect(net.calls().map((c) => `${c.method} ${c.url}`).sort()).toEqual(Object.keys(routes()).sort())
  })

  it('resolves the team from the run when none is named (GET /api/projects/{id}), then reads its four routes', async () => {
    net = routeFetch({ ...routes(), [`GET /api/projects/${PID}`]: projectSnapshot() })
    const { result } = renderHook(() => useProjectContext({ id: PID }))
    await waitFor(() => expect(result.current.state.status).toBe('ready'))
    expect(net.calls()[0]).toEqual({ method: 'GET', url: `/api/projects/${PID}` })
    expect(net.calls().length).toBe(5)
    expect(net.unmatched()).toEqual([])
  })

  it('a failed first read is an error with the server sentence, and nothing is shown in its place', async () => {
    net = routeFetch({ ...routes(), [`GET /api/teams/${DEPT}/memory`]: errorEnvelope(500, 'internal', 'the memory is locked') })
    const { result } = renderHook(() => useProjectContext({ id: PID, deptId: DEPT }))
    await waitFor(() => expect(result.current.state).toEqual({ status: 'error', message: 'the memory is locked' }))
  })

  it('reload reads the four routes again', async () => {
    net = routeFetch(routes())
    const { result } = renderHook(() => useProjectContext({ id: PID, deptId: DEPT }))
    await waitFor(() => expect(result.current.state.status).toBe('ready'))
    act(() => result.current.reload())
    await waitFor(() => expect(net!.calls().length).toBe(8))
  })
})
