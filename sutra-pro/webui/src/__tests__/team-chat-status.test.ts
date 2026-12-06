import { describe, expect, it } from 'vitest'
import fixture from '../test/fixtures/teamState.web-design.json'
import { mapTeamState } from '../api/teamRun'
import { PROGRESS_LINES, ashaStatus, progressLines } from '../screens/team/chatStatus'

const st = (over: Record<string, unknown> = {}) => mapTeamState({ ...fixture, ...over })
const ASK = { kind: 'fact', msg: '7', questions: [{ question: 'Which colours?', options: [] }], label: 'a fact' }

describe('ashaStatus: the live status under her name', () => {
  it.each([
    ['a question waits', { status: 'waiting', step: 4, paused: ASK }, 'Waiting for you'],
    ['she is on a step of hers', { status: 'running', step: 3 }, 'Pricing the plan'],
    ['the others are building', { status: 'running', step: 6 }, 'Working with the team'],
    ['Nora checks', { status: 'running', step: 7 }, 'Working with the team'],
    ['the run is ready', { status: 'waiting', step: 8, outcome: 'Done' }, 'Done'],
    ['the run crashed', { status: 'waiting', outcome: 'Crashed: boom' }, 'Stopped'],
    ['nothing is going on', { status: 'waiting', step: 1 }, 'Your Client Lead'],
  ])('%s', (_name, over, words) => {
    expect(ashaStatus(st(over), [])).toBe(words)
  })
})

describe('progressLines: what the people did', () => {
  const line = (i: number, who: string, text: string) => ({ id: i, t: `09:${String(i).padStart(2, '0')}`, who, role: who ? 'x' : 'Planner', text })

  it('only the five people, each with their name, in the order they spoke, with the time', () => {
    const stream = [line(1, 'mira', 'Finished hero copy'), line(2, '', 'Backstage'), line(3, 'kabir', 'Finished the layout')]
    expect(progressLines(st({ studio: { ...fixture.studio, stream } }))).toEqual([
      { id: '1', time: '09:01', who: 'mira', text: 'Mira finished hero copy' },
      { id: '3', time: '09:03', who: 'kabir', text: 'Kabir finished the layout' },
    ])
  })

  it('the newest six, oldest first', () => {
    const stream = Array.from({ length: 9 }, (_, i) => line(i + 1, 'dev', `Did step ${i + 1}`))
    const got = progressLines(st({ studio: { ...fixture.studio, stream } }))
    expect(got).toHaveLength(PROGRESS_LINES)
    expect(got.map((l) => l.id)).toEqual(['4', '5', '6', '7', '8', '9'])
  })

  it('no stream, no lines', () => {
    expect(progressLines(st({ studio: { ...fixture.studio, stream: [] } }))).toEqual([])
  })
})
