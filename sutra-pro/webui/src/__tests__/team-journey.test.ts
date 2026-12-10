import { describe, expect, it } from 'vitest'
import fixture from '../test/fixtures/teamState.web-design.json'
import { mapTeamState } from '../api/teamRun'
import { journey, progressOf } from '../screens/team/journey'

const st = (over: Record<string, unknown> = {}) => mapTeamState({ ...fixture, ...over })

describe('journey(): five stops, a percent of them done', () => {
  it('is 20 for the captured payload (reading the request: only "Your idea" is done)', () => {
    const j = journey(st())
    expect(j.pct).toBe(20)
    expect(j.stops.map((s) => `${s.key}:${s.state}`)).toEqual(['idea:done', 'plan:now', 'build:todo', 'check:todo', 'ready:todo'])
  })

  it.each([
    ['planning (step 3)', { step: 3 }, 20],
    ['building (step 6)', { step: 6 }, 40],
    ['checking (step 7)', { step: 7 }, 60],
    ['ready', { status: 'waiting', step: 8, outcome: 'Done' }, 100],
  ])('%s', (_n, over, pct) => {
    expect(journey(st(over)).pct).toBe(pct)
  })
})

describe('progressOf(): what the header bar says', () => {
  it('"20% of the way" while the plan has no parts and the run is running', () => {
    expect(progressOf(st())).toEqual({ pct: 20, label: '20% of the way' })
  })

  it('counts parts once there are some: "3 of 11 parts built"', () => {
    const s = st({ studio: { parts: [], stream: [], done: 3, total: 11 } })
    expect(progressOf(s)).toEqual({ pct: 27, label: '3 of 11 parts built' })
  })

  it('has no bar for a run that is not running and has no parts', () => {
    expect(progressOf(st({ status: 'waiting' }))).toBeNull()
  })
})
