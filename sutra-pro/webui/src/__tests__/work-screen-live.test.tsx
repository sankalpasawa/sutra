/** The Work list follows the invalidation stream (`GET /api/events?topics=task,project`): after a burst of task/project frames it reads
 *  the page again once, 1.5 s later and not before. Timers are faked: the settle window is stepped, never waited for.
 *
 *  The app as served: the live harness answers by EXACT method + URL (src/test/liveHarness.ts) and owns the stream
 *  (`streams()` lists what was opened, `emit` pushes a frame). */
import { act, screen, within } from '@testing-library/react'
import { closeWork, openWork, workRow } from '../test/openWork'
import type { Harness } from '../test/liveHarness'

const PAGE = 'GET /api/work?limit=50'

const titles = (): string[] =>
  within(screen.getByRole('list', { name: 'Your work' }))
    .getAllByRole('listitem')
    .map((li) => li.querySelector('.work-title')?.textContent ?? '')
const pageReads = (h: Harness): number => h.calls().filter((c) => `${c.method} ${c.url}` === PAGE).length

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
})
afterEach(() => {
  closeWork()
  vi.useRealTimers()
})

/** A server whose list can change between reads. */
async function openWith(rows: () => unknown[]): Promise<Harness> {
  const h = await openWork({
    [PAGE]: () => rows(),
    'GET /api/work/count': () => ({ total: rows().length }),
    'GET /api/work/tags': [],
  })
  await settle()
  return h
}

describe('the Work list follows the invalidation stream', () => {
  it('opens one stream for the task and project topics', async () => {
    const h = await openWith(() => [workRow(1)])
    expect(h.streams()).toEqual(['/api/events?topics=task%2Cproject'])
  })

  /** One frame of `type`: the list must read again 1.5 s later, and not before. */
  async function refreshesOn(type: string): Promise<void> {
    let all = [workRow(1)]
    const h = await openWith(() => all)
    expect(titles()).toEqual(['Project 1'])
    expect(pageReads(h)).toBe(1)

    all = [workRow(2), workRow(1)]
    await act(async () => {
      h.emit(type, { id: 'x' })
    })
    await tick(1400)
    expect(pageReads(h)).toBe(1) // still inside the settle window

    await tick(100)
    expect(pageReads(h)).toBe(2)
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
    const h = await openWith(() => [workRow(1)])
    await act(async () => {
      h.emit('node.updated', { node_id: 'shop.audit' })
    })
    await tick(3000)
    expect(pageReads(h)).toBe(1)
  })
})
