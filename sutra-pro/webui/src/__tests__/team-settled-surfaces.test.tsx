import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import fixture from '../test/fixtures/teamState.web-design.json'
import { mapDeliverableRecord, mapPartRecord, mapStream, mapTeamState } from '../api/teamRun'
import type { TeamState } from '../api/teamRun'
import { ActivityLog } from '../screens/team/ActivityLog'
import { PartDrawer } from '../screens/team/PartDrawer'
import { PlanRail } from '../screens/team/PlanRail'
import { ashaProgress, builtWords, partNote, partStateWords, partsBuilt, settledCount } from '../screens/team/phase'
import { progressOf } from '../screens/team/journey'
import { routeFetch, type Harness } from '../test/liveHarness'

/* The review of 0.17.4 (lens ui, blocking): a part the card calls "Checks failed" or "Built, waiting for its real run" was still ticked in THE PLAN rail, called
 * "done" in the drawer's header, ticked in the deliverable record, and "finished" in the activity list. Every one of them reads the one rule now
 * (`isSettled`, which the server decides once per part, `settled`). */

afterEach(cleanup)

const part = (sec: string, name: string, o: Record<string, unknown> = {}) => ({
  sec, name, doc: 'site', kind: 'writer', person: 'mira', st: 'done', fixing: false, fixes: 0, workflows: ['W-1'], settled: true, ...o,
})
/** Four built parts: clean, checks failed, waiting for its real run, and both flags (the reviewer's state). */
const PARTS = [
  part('a', 'Top of the page'),
  part('b', 'Menu', { checks_failed: true, settled: false }),
  part('c', 'Hours and map', { awaiting_real_run: true, settled: false }),
  part('d', 'Photos', { checks_failed: true, awaiting_real_run: true, settled: false }),
  part('e', 'Contact', { st: 'next', settled: false }),
]
const stateOf = (parts: unknown[] = PARTS, stream: unknown[] = [], over: Record<string, unknown> = {}): TeamState =>
  mapTeamState({ ...fixture, status: 'running', studio: { parts, stream, done: parts.filter((p) => (p as { settled: boolean }).settled).length, total: parts.length }, ...over })

const stepOf = (name: string): HTMLElement => screen.getByText(name).closest('button') as HTMLElement
const icOf = (name: string): string => (stepOf(name).querySelector('.team-step-ic') as HTMLElement).textContent ?? ''

describe('THE PLAN rail', () => {
  it('ticks only the settled part; a flagged one has no tick, its flag, and its words', () => {
    render(<PlanRail state={stateOf()} phoneOpen={false} onOpenPart={() => {}} />)
    expect(icOf('Top of the page')).toBe('✓')
    expect(icOf('Menu')).toBe('!')
    expect(icOf('Hours and map')).toBe('…')
    expect(icOf('Photos')).toBe('!')
    expect(icOf('Contact')).toBe('')
    expect(stepOf('Menu').getAttribute('data-flag')).toBe('checks_failed')
    expect(stepOf('Hours and map').getAttribute('data-flag')).toBe('awaiting_real_run')
    expect(stepOf('Top of the page').hasAttribute('data-flag')).toBe(false)
    expect(stepOf('Menu').textContent).toContain('Checks failed')
    expect(stepOf('Hours and map').textContent).toContain('Built, waiting for its real run')
    expect(screen.getByText('1/5')).toBeInTheDocument() // the rail's own counter and its ticks agree
    expect(document.body.textContent?.match(/✓/g)).toHaveLength(1)
  })

  it('a flag the page has no words for, which the server still calls not settled, is not ticked either', () => {
    render(<PlanRail state={stateOf([part('a', 'Alpha'), part('b', 'Beta', { settled: false })])} phoneOpen={false} onOpenPart={() => {}} />)
    expect(icOf('Alpha')).toBe('✓')
    expect(icOf('Beta')).toBe('…')
    expect(stepOf('Beta').textContent).toContain('Not finished')
  })

  it('an older run (no settled) is read by the two flags', () => {
    const old = PARTS.slice(0, 3).map((p) => {
      const { settled: _s, ...rest } = p
      return rest
    })
    render(<PlanRail state={stateOf(old)} phoneOpen={false} onOpenPart={() => {}} />)
    expect([icOf('Top of the page'), icOf('Menu'), icOf('Hours and map')]).toEqual(['✓', '!', '…'])
  })
})

describe('the drawer and the words of a part', () => {
  it('the state words of a flagged part are its flag, not "done"', () => {
    const [a, b, c, d, e] = stateOf().parts
    expect([a, b, c, d, e].map(partStateWords)).toEqual(['done', 'checks failed', 'built, waiting for its real run', 'checks failed', 'coming up'])
    expect([a, b, c, e].map(partNote)).toEqual(['', 'Checks failed', 'Built, waiting for its real run', ''])
  })

  let h: Harness
  it('the drawer header of the Menu part says "checks failed", never "done"', async () => {
    h = routeFetch({ 'GET /api/record?dept=web-design&sec=b': { goal: 'The menu page', method: 'm', output: [], check: [], checked: false } })
    const state = stateOf()
    render(<PartDrawer dept="web-design" run={undefined} subject={{ kind: 'part', sec: 'b' }} state={state} onClose={() => {}} onOpenPart={() => {}} />)
    const head = screen.getByRole('dialog').querySelector('.team-drawer-who small') as HTMLElement
    expect(head.textContent).toContain('checks failed')
    expect(head.textContent).not.toMatch(/\bdone\b/)
    await waitFor(() => expect(screen.getByText('The menu page')).toBeInTheDocument())
    h.restore()
  })
})

describe('the records', () => {
  it('a deliverable record ticks a method row by `settled`, and a history row too; without it (an older server) the status decides', () => {
    const rec = mapDeliverableRecord({
      method: [{ sec: 'a', name: 'A', person: 'mira', st: 'done', settled: true }, { sec: 'b', name: 'B', person: 'mira', st: 'done', settled: false }, { sec: 'c', name: 'C', person: 'mira', st: 'done' }],
      check: { parts_done: 2, parts: 3 },
    })
    expect(rec.method.map((p) => p.done)).toEqual([true, false, true])
    const part1 = mapPartRecord({ history: [{ name: 'x', fix: false, status: 'done', settled: false }, { name: 'y', fix: true, status: 'done', settled: true }, { name: 'z', fix: true, status: 'done' }, { name: 'w', fix: true, status: 'failed' }] })
    expect(part1.history.map((x) => x.done)).toEqual([false, true, true, false])
  })
})

describe('the activity list', () => {
  const lines = [
    { id: 1, t: '09:00', who: 'kabir', text: 'finished top of the page.' },
    { id: 2, t: '09:05', who: 'mira', text: 'built menu, but its checks failed.', settled: false },
    { id: 3, t: '09:09', who: 'dev', text: 'built hours and map, waiting for its real run.', settled: false },
  ]

  it('maps settled: false only when the server says so', () => {
    expect(lines.map((l) => mapStream(l)?.settled)).toEqual([true, false, false])
    expect(mapStream({ id: 4, t: '', who: 'mira', text: 'x', settled: 'no' })?.settled).toBe(true)
  })

  it('a build that is not a clean finish has no tick beside it, and the newest row is not "now" while the page says Waiting', () => {
    const { container } = render(<ActivityLog state={stateOf(PARTS, lines)} />)
    const ics = [...container.querySelectorAll('.team-talk li')].map((li) => li.querySelector('.team-log-ic')?.textContent)
    expect(ics).toEqual(['', '!', '✓']) // newest first: Dev's line is the "now" row while the run is not quiet
    cleanup()
    const quiet = render(<ActivityLog state={stateOf(PARTS, lines, { quiet: { seconds: 7380 } })} />)
    expect(quiet.container.querySelector('.team-talk li.now')).toBeNull()
    expect(within(quiet.container).getByText('Waiting')).toBeInTheDocument()
    expect([...quiet.container.querySelectorAll('.team-talk li')].map((li) => li.querySelector('.team-log-ic')?.textContent)).toEqual(['!', '!', '✓'])
  })
})

describe('one count of the parts that are built, worded one way (the nit of the second review of 0.17.4)', () => {
  // an older server's `done` still counts the two flagged parts: the page counts by the one rule, so it never says 4 of 5
  const stale = (): TeamState => ({ ...stateOf(), partsDone: 4 })

  it('counts the parts `isSettled` says are, whatever the server\'s own number says; with no parts listed it falls back to that number', () => {
    expect(settledCount(stale())).toBe(1)
    expect(settledCount({ parts: [], partsDone: 3 })).toBe(3)
    expect(settledCount(stateOf([part('a', 'A'), part('b', 'B', { settled: false })]))).toBe(1)
  })

  it('says it in one sentence: "N of M parts built", and nothing while the plan has no parts', () => {
    expect(partsBuilt(stale())).toBe('1 of 5 parts built')
    expect(builtWords(3, 11)).toBe('3 of 11 parts built')
    expect(builtWords(0, 0)).toBe('')
  })

  it('the header bar, Asha\'s progress line and the plan rail all say that count, in those words', () => {
    expect(progressOf(stale())).toEqual({ pct: 20, label: '1 of 5 parts built' })
    expect(ashaProgress(stale(), []).built).toBe('1 of 5 parts built')
    render(<PlanRail state={stale()} phoneOpen={false} onOpenPart={() => {}} />)
    const count = screen.getByText('1/5')
    expect(count).toHaveAttribute('title', '1 of 5 parts built')
    expect(count).toHaveAttribute('aria-label', '1 of 5 parts built')
  })
})
