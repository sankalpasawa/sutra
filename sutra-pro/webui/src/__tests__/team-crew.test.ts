import { describe, expect, it } from 'vitest'
import fixture from '../test/fixtures/teamState.web-design.json'
import { mapStateRead, mapTeamState } from '../api/teamRun'
import { WAITING, crew, liveWork } from '../screens/team/crew'

const st = (over: Record<string, unknown> = {}) => mapTeamState({ ...fixture, ...over })
const rows = () => mapStateRead(fixture).rows
const part = (over: Record<string, unknown>) => ({ sec: 's', name: 'Part', doc: 'site', kind: 'writer', person: 'mira', st: 'next', fixing: false, fixes: 0, workflows: ['W-1'], ...over })
const studio = (parts: unknown[], stream: unknown[] = []) => ({ parts, stream, done: 0, total: parts.length })

describe('crew(): one line for each of the five people', () => {
  it('the captured payload: all five wait for their turn', () => {
    const lines = crew(st(), rows())
    expect(Object.keys(lines)).toEqual(['asha', 'mira', 'kabir', 'dev', 'nora'])
    for (const k of ['asha', 'mira', 'kabir', 'dev', 'nora'] as const) {
      expect(lines[k]).toMatchObject({ line: WAITING, busy: false, ask: false })
    }
  })

  it('a run that is not running or waiting says nothing', () => {
    expect(crew(st({ status: 'idle' }), rows()).mira.line).toBe('')
  })

  it('with an open question Asha has a question for you, and the others still wait', () => {
    const s = st({ status: 'waiting', paused: { kind: 'fact', msg: '7', questions: [{ question: 'Which colours?', options: [] }] } })
    const lines = crew(s, rows())
    expect(lines.asha).toMatchObject({ line: 'Has a question for you', ask: true })
    expect(lines.mira.line).toBe(WAITING)
  })

  it('an OK kind of question says Needs your OK', () => {
    const s = st({ status: 'waiting', paused: { kind: 'send_confirm', msg: '7', questions: [] } })
    expect(crew(s, rows()).asha.line).toBe('Needs your OK')
  })

  it('a part parked on the owner\'s answer parks its maker', () => {
    const s = st({ status: 'waiting', studio: studio([part({ sec: 'form', person: 'dev', st: 'ask' })]) })
    expect(crew(s, rows()).dev).toMatchObject({ line: 'Parked on your answer', ask: true, parked: true })
  })

  it('what a live agent does now comes FIRST, before the person\'s last stream line', () => {
    const s = st({
      step: 6,
      studio: studio(
        [part({ sec: 'hero', name: 'Hero copy', workflows: ['W-1'] })],
        [{ id: 5, t: '09:01', who: 'mira', text: 'finished the menu.' }],
      ),
      live: { 'W-1': { call: 3, since: 100, step: 6, tool: 'Writing the hero copy' } },
    })
    const lines = crew(s, rows())
    expect(lines.mira).toMatchObject({ line: 'Writing the hero copy', busy: true })
  })

  it('without a live agent the person\'s own last stream line is next: "Mira finished the menu"', () => {
    const s = st({ step: 6, studio: studio([], [{ id: 5, t: '09:01', who: 'mira', text: 'finished the menu.' }]) })
    expect(crew(s, rows()).mira).toMatchObject({ line: 'Mira finished the menu.', busy: false })
  })

  it('then the step, only for the person whose step it is, once past the first step', () => {
    const s = st({ step: 3 })
    const lines = crew(s, rows())
    expect(lines.asha.line).toBe('Pricing the plan')
    expect(lines.mira.line).toBe(WAITING)
    expect(crew(st({ step: 7 }), rows()).nora.line).toBe('Checking the result')
  })

  it('Identity and Audit are Asha and Nora; a backstage function is nobody', () => {
    const s = st({
      step: 7,
      live: { identity: { since: 1, step: 7, tool: 'Answering' }, audit: { since: 2, step: 7, tool: 'Checking page' }, priority: { since: 3, step: 7, tool: 'Pricing' } },
    })
    expect(liveWork(s).map((l) => [l.key, l.person])).toEqual([
      ['identity', 'asha'],
      ['audit', 'nora'],
      ['priority', ''],
    ])
    const lines = crew(s, rows())
    expect(lines.asha.line).toBe('Answering')
    expect(lines.nora.line).toBe('Checking page')
  })

  it('live work only counts while the run is running', () => {
    const s = st({ status: 'waiting', live: { identity: { since: 1, step: 1, tool: 'Answering' } } })
    expect(liveWork(s)).toEqual([])
  })
})
