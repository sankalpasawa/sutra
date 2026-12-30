/** What a run tells about its plan, about every check of the whole and about who is at work: only what its record holds, and at the moment it was so. */
import { cleanup, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MapWorkflow } from '../api/runMap'
import { mapTeamState } from '../api/teamRun'
import type { ChatRow } from '../api/teamRun'
import { useRun } from '../screens/team/RunContext'
import type { Run } from '../screens/team/RunContext'
import { buildNest } from '../screens/team/map/nest'
import { wordOf } from '../screens/team/map/words'
import { eventsOf } from '../screens/team/run/events'
import { handsOf } from '../screens/team/run/hands'
import { Everything } from '../screens/team/side/ActivityPanel'
import { Strip } from '../screens/team/run/Strip'
import { T0, call, flow, live, mountRun, runAt, said } from '../test/runKit'

const MIN = 60
const told = (over: Record<string, unknown>, chat: ChatRow[], flows: MapWorkflow[] = []): string[] => {
  const state = mapTeamState({ run_id: runAt(T0), status: 'running', ...over })
  const nest = buildNest({ groups: [], workflows: flows }, 'Studio', { busy: new Set(), asks: new Set(), live: true })
  return eventsOf({ state, chat, nest, hands: handsOf(state) }).map((e) => `${(e.at - T0) / MIN} ${e.before}${e.note && ` ${e.note}`}`)
}

describe('the plan', () => {
  const chat = [
    said(1, 'validator', '@Coordination Charter valid: 3 things to meet.', '09:02:00', false),
    said(2, 'validator', '@Coordination Registered W-1 Read, all of it, W-2 Sort. Workflow agents: W-1, W-2.', '09:04:00', false),
    said(3, 'validator', 'Registered W-3 Send. Workflow agents: W-3.', '09:06:00', false),
  ]
  const flows = [flow('W-1'), flow('W-2'), flow('W-3')]
  const planning = [call(1, 'adaptation', '09:04:00', 60), call(2, 'adaptation', '09:06:00', 60)]

  it('is not called written while the Planner is at work: every lot of workflows stands by itself', () => {
    expect(told({ call_log: planning, live: live({ adaptation: T0 + 6 * MIN }) }, chat, flows)).toEqual(['6 The Planner added 1 workflow.', '4 Your request became 2 workflows.', '2 The Charter is written.'])
  })
  it('is written once the builders begin, from the moment its first round ended, with all workflows of that round', () => {
    const later = said(4, 'validator', 'Registered W-4 Mend. Workflow agents: W-4.', '09:40:00', false)
    const all = [...flows, flow('W-4', { cycle: 2 })].map((f) => ({ ...f, status: 'registered' }))
    expect(told({ call_log: [...planning, call(3, 'W-1', '09:20:00', 60), call(4, 'adaptation', '09:40:00', 60)] }, [...chat, later], all)).toEqual(['6 The plan is written. 3 workflows', '2 The Charter is written.'])
  })
})

describe('a check of the whole', () => {
  const audits = [{ results: [{ criterion: 'a', pass: true }, { criterion: 'b', pass: false }, { criterion: 'c', pass: false }] }, { results: [{ criterion: 'a', pass: true }, { criterion: 'b', pass: true }] }]
  const chat = [
    said(1, 'audit', '@Identity A-1 Is W-1 meant to do this?', '09:29:00', false),
    said(2, 'audit', '@Coordination @Identity Two are open.', '09:30:00', false),
    said(3, 'audit', '@Identity All is well.', '09:50:00', false),
  ]
  const calls = [call(1, 'audit', '09:29:30', 30), call(2, 'audit', '09:30:00', 30), call(3, 'audit', '09:50:00', 60)]
  const checks = (rows: string[]): string[] => rows.filter((r) => r.includes('checked the work'))

  it('stands there once, with what came out', () => {
    expect(checks(told({ call_log: calls, audits }, chat))).toEqual(['50 The Reviewer checked the work: all 2 things you asked for are met.', '30 The Reviewer checked the work: 2 of 3 things are still open.'])
  })
  it('says no result that may belong to another check, and without reports several calls in a row are one check', () => {
    expect(checks(told({ call_log: calls, audits: audits.slice(0, 1) }, chat))).toEqual(['50 The Reviewer checked the work.', '30 The Reviewer checked the work.'])
    expect(checks(told({ call_log: calls }, []))).toEqual(['50 The Reviewer checked the work.', '30 The Reviewer checked the work.'])
  })
})

it('the words of an agent stand without the marks of its writing', () => {
  expect(told({}, [said(1, 'identity', '@Requester See `app/read.py`, it is **done**.')])[0]).toContain('The Chief of Staff wrote:')
  const state = mapTeamState({ run_id: runAt(T0) })
  expect(eventsOf({ state, chat: [said(1, 'identity', '@Requester See `app/read.py`, it is **done**.')], nest: null, hands: new Map() })[0]!.after).toBe('“See app/read.py, it is done.”')
})

describe('who is at work', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date((T0 + 30 * MIN) * 1000))
  })
  afterEach(() => {
    cleanup()
    vi.useRealTimers()
  })
  it('stands first with how long it is at it instead of a clock time, and with its try when that is not the first', () => {
    mountRun(<Everything />, {
      flows: [flow('W-1', { name: 'Read', status: 'running' }), flow('W-2', { name: 'Sort', status: 'running' })],
      state: { status: 'running', call_log: [call(1, 'W-1', '09:20:00', 300)], live: live({ 'W-1': T0 + 26 * MIN, 'W-2': T0 + 29.5 * MIN, audit: T0 + 10 * MIN }) },
    })
    const rows = within(screen.getAllByRole('list')[0]!).getAllByRole('listitem').slice(0, 3)
    expect(rows.map((r) => r.querySelector('.rs-at')!.textContent)).toEqual(['', '', ''])
    expect(rows.map((r) => r.querySelector('.rs-note')!.textContent)).toEqual(['for 20 min', 'Builder 1, second try, for 4 min', 'Builder 2, for under 1 min'])
  })

  it('stands in the foot too while its builder is between two calls, as its circle and the headline say', () => {
    mountRun(<Strip live />, { flows: [flow('W-1', { name: 'Read', status: 'running' })], state: { status: 'running', live: {} } })
    expect(screen.getByRole('region', { name: 'At work now' })).toHaveTextContent('Readbetween two steps')
  })

  it('is nobody once the server says that nothing has moved for a while: the headline, the foot and the circle agree', () => {
    let now: Run | null = null
    const Look = (): null => ((now = useRun()), null)
    mountRun(<><Strip live /><Look /></>, { flows: [flow('W-1', { name: 'Read', status: 'running' })], state: { status: 'running', live: {}, quiet: { seconds: 420 } } })
    expect(screen.queryByRole('region', { name: 'At work now' })).toBeNull()
    expect(screen.getByRole('region', { name: 'What happened last' })).not.toHaveTextContent('between two steps')
    const { standing, nest, hands } = now as unknown as Run
    expect([standing.h1, nest!.root.state, wordOf(nest!.byId.get('W-1')!, hands)]).toEqual(['Nothing moves at the moment.', 'wait', 'waiting'])
  })
})
