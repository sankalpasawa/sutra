/** The Plan tab of a run: every workflow in the circle it lies in, who has it, how far it is, and what it took. */
import { cleanup, fireEvent, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { PlanView } from '../screens/team/plan/PlanView'
import { routeFetch } from '../test/liveHarness'
import type { Harness } from '../test/liveHarness'
import { call, flow, mountRun } from '../test/runKit'
import type { Given, Mounted } from '../test/runKit'

const GRAPH = 'GET /api/artifact?name=graph.json&dept=web-design'
let h: Harness | null = null
afterEach(() => {
  cleanup()
  expect(h?.unmatched() ?? []).toEqual([])
  h?.restore()
  h = null
})
function boot(given: Given = {}, graph: object | null = null): Mounted {
  h = routeFetch({ [GRAPH]: () => new Response(graph ? JSON.stringify(graph) : '', { status: graph ? 200 : 404 }) })
  return mountRun(<PlanView />, { state: { status: 'waiting' }, view: { tab: 'plan' }, ...given })
}
const rows = (): string[] => within(screen.getByRole('table', { name: 'Every workflow' })).getAllByRole('row').slice(1).map((r) => r.textContent!)
const FEW = [flow('W-1', { name: 'Read' }), flow('W-2', { name: 'Draw', checks: { passed: 5, run: 8 } }), flow('W-3', { name: 'Send', status: 'registered', checks: { passed: 0, run: 0 } })]
const MANY = Array.from({ length: 16 }, (_, i) => flow(`W-${i + 1}`, { name: `Step ${i + 1}`, status: i < 10 ? 'done' : 'registered' }))

describe('the plan as a list', () => {
  it('each workflow with its builder, its time and cost, and its checks; a press opens it at the right', async () => {
    const page = boot({ flows: FEW, state: { status: 'waiting', call_log: [call(1, 'W-1', '09:10:00', 300, 0.5)] } })
    expect(await screen.findByText('1 of 3 workflows built')).toBeInTheDocument()
    expect(rows().join(' | ')).toBe('doneW1 ReadBuilder 15 min, $0.503 | 3 checks failedW2 Draw3 failed | not startedW3 Send')
    fireEvent.click(screen.getByRole('button', { name: /W2 Draw/ }))
    expect(page.went).toEqual([{ side: 'workflow', of: 'W-2' }])
  })

  it('one that waits for its run with your real data says so, is not counted as built, and has its own place in the choice', async () => {
    const real = { awaitsRealRun: true }
    boot({ flows: [flow('W-1', { name: 'Read' }), flow('W-2', { name: 'Send', ...real })] })
    expect(await screen.findByText('1 of 2 workflows built')).toBeInTheDocument()
    expect(rows()[1]).toBe('W2 Sendbuilt, waits for its run with your real data3')
    cleanup()
    boot({ flows: [...MANY.slice(0, 15), flow('W-16', { name: 'Send', ...real })] })
    expect(screen.getAllByRole('radio').map((r) => r.closest('label')!.textContent)).toEqual(['All 16', 'Done 10', 'Waits for real data 1', 'Not started 5'])
    fireEvent.click(screen.getByRole('radio', { name: 'Waits for real data 1' }))
    expect(rows()).toHaveLength(1)
  })

  it('finds a workflow by its name, and says when none fits', () => {
    boot({ flows: FEW })
    const find = screen.getByRole('searchbox', { name: 'Find a workflow' })
    fireEvent.change(find, { target: { value: 'dra' } })
    expect(rows()).toHaveLength(1)
    fireEvent.change(find, { target: { value: 'zzz' } })
    expect(screen.getByText('No workflow fits')).toBeInTheDocument()
  })

  it('a long plan can be narrowed to one state, with only the states that occur', () => {
    boot({ flows: MANY })
    expect(screen.getAllByRole('radio').map((r) => r.closest('label')!.textContent)).toEqual(['All 16', 'Done 10', 'Not started 6'])
    fireEvent.click(screen.getByRole('radio', { name: 'Not started 6' }))
    expect(rows()).toHaveLength(6)
  })

  it('a workflow and its fix are one row that opens; in a plan that fits on the screen it is open already', () => {
    const fixed = [flow('W-1', { name: 'Draw' }), flow('W-2', { name: 'Draw better', revises: 'W-1' }), flow('W-3', { name: 'Send' })]
    boot({ flows: [...fixed, ...MANY.slice(3)] })
    const circle = screen.getAllByRole('button').find((b) => b.getAttribute('aria-expanded') === 'false')!
    const before = rows().length
    fireEvent.click(circle)
    expect(circle).toHaveAttribute('aria-expanded', 'true')
    expect(rows().length).toBeGreaterThan(before)
    cleanup()
    boot({ flows: fixed })
    expect(rows()).toHaveLength(4)
  })

  it('one word for one state, here and on the Map, and a head over the third column that fits what stands under it', () => {
    boot({ flows: [flow('W-1', { name: 'Read', status: 'held', checks: { passed: 0, run: 0 } }), FEW[2]!, flow('W-5'), flow('W-6', { revises: 'W-5' })] })
    expect(rows().slice(0, 2)).toEqual(['held backW1 Read', 'not startedW3 Send'])
    expect(screen.getByRole('columnheader', { name: 'Built, time and cost' })).toBeInTheDocument()
  })

  it('red is for a fault that still stands: a check that failed in what a finished run took as built is told in grey, and a workflow that nobody began is not started', () => {
    const flows = [FEW[1]!, flow('W-4', { name: 'Post', status: 'failed', checks: { passed: 0, run: 1 } }), flow('W-5', { name: 'Tell', status: 'failed', unbuilt: true, checks: { passed: 0, run: 0 }, reads: ['W-4'] })]
    boot({ flows, state: { status: 'waiting', outcome: 'Done with open items: a page' } })
    expect(rows()).toEqual(['doneW2 Draw5 of 8', '1 check failedW4 Post1 failed', 'needs W4W5 Tell'])
    expect(screen.getByText('5 of 8')).not.toHaveClass('k-bad')
    expect(screen.getByText('1 failed')).toHaveClass('k-bad')
  })

  it('says what is built side by side, when the run recorded it', async () => {
    boot({ flows: FEW }, { schema: 'graph/1', nodes: [{ id: 'W-1' }], edges: [], cap: 3, waves: [{ wave: 1, members: ['W-1'], saved_seconds: 187 }] })
    expect(await screen.findByText(/Building side by side saved 3 min/)).toBeInTheDocument()
  })
})

describe('no plan', () => {
  it('not made yet, still read, or not to be read', () => {
    h = routeFetch({})
    mountRun(<PlanView />, { flows: [] })
    expect(screen.getByText('No plan yet')).toBeInTheDocument()
    cleanup()
    mountRun(<PlanView />, { flows: null })
    expect(screen.getByLabelText('Loading the plan')).toBeInTheDocument()
    cleanup()
    const page = mountRun(<PlanView />, { flows: null, mapError: 'The app did not answer.' })
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(page.reload).toHaveBeenCalledTimes(1)
  })
})
