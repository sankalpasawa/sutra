import { fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import type { AuditRow, NodeMessage } from '../api/project'
import { bootServed, routeFetch, type Harness } from '../test/liveHarness'
import { DEPT, PID, projectPageRoutes, projectSnapshot } from '../test/fixtures/project/wire'
import { AuditTimeline } from '../screens/project/AuditTimeline'
import { HandoffLog } from '../screens/project/HandoffLog'

/** FIX-WEB-SHELL 1: the project page asked once for `after=0&limit=500`, and the server returns the LOWEST 500 rows,
 *  so a longer project lost its newest rows under a heading that said "newest first". The hook now reads on, 500 at a
 *  time, and the two lists show a numbered page at a time. */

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
    await waitFor(() => expect(net!.calls().map((c) => c.url)).toContain(`/api/teams/${DEPT}/files`))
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
        `GET /api/teams/${DEPT}/files`,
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

function renderAudit(rows: AuditRow[]): void {
  render(
    <MemoryRouter>
      <AuditTimeline audit={rows} project={projectSnapshot().project} />
    </MemoryRouter>,
  )
}

/** The `row N` numbers drawn on the page, in order. */
const drawn = (): number[] => screen.getAllByRole('listitem').map((li) => Number(/row (\d+)/.exec(li.textContent ?? '')?.[1]))

describe('What happened: the newest rows first, a numbered page at a time', () => {
  it('60 rows: page 1 is rows 60 down to 36 of "1–25 of 60"; page 2 is 35 down to 11; page 3 ends at row 1', () => {
    renderAudit(range(1, 60, audit))
    expect(screen.getByText('1–25 of 60')).toBeTruthy()
    expect(drawn()).toEqual(range(36, 60, (n) => n).reverse())
    fireEvent.click(screen.getByRole('button', { name: 'Page 2' }))
    expect(screen.getByText('26–50 of 60')).toBeTruthy()
    expect(drawn()).toEqual(range(11, 35, (n) => n).reverse())
    fireEvent.click(screen.getByRole('button', { name: 'Page 3' }))
    expect(screen.getByText('51–60 of 60')).toBeTruthy()
    expect(drawn()).toEqual(range(1, 10, (n) => n).reverse())
  })

  it('one page of rows draws no pager', () => {
    renderAudit(range(1, 5, audit))
    expect(screen.queryByRole('navigation', { name: 'What happened pages' })).toBeNull()
    expect(drawn()).toEqual([5, 4, 3, 2, 1])
  })
})

describe('What the steps said: newest first, a page at a time', () => {
  it('60 messages: page 1 is 60 down to 36, Next is 35 down to 11', () => {
    render(
      <MemoryRouter>
        <HandoffLog messages={range(1, 60, said)} snapshot={projectSnapshot()} />
      </MemoryRouter>,
    )
    const numbers = (): number[] => screen.getAllByRole('listitem').map((li) => Number(/said number (\d+)/.exec(li.textContent ?? '')?.[1]))
    expect(screen.getByText('1–25 of 60')).toBeTruthy()
    expect(numbers()).toEqual(range(36, 60, (n) => n).reverse())
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    expect(numbers()).toEqual(range(11, 35, (n) => n).reverse())
  })
})
