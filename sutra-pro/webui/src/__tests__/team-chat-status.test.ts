import { describe, expect, it } from 'vitest'
import fixture from '../test/fixtures/teamState.web-design.json'
import { mapTeamState } from '../api/teamRun'
import { chatStatus } from '../screens/team/side/chatStatus'

const st = (over: Record<string, unknown> = {}) => mapTeamState({ ...fixture, ...over })
const ASK = { kind: 'fact', msg: '7', questions: [{ question: 'Which colours?', options: [] }], label: 'a fact' }

describe('the line under the name over a project’s chat, and what the face does', () => {
  it.each([
    ['a question waits', { status: 'waiting', step: 4, paused: ASK }, 'Waits for you', 'wait'],
    ['the team is at work', { status: 'running', step: 6 }, 'Nothing needs you', 'work'],
    ['a live run with nothing under way waits, it does not work (D611)', { status: 'running', step: 6, quiet: { seconds: 900 } }, 'Waiting', 'idle'],
    ['the run is ready', { status: 'waiting', step: 8, outcome: 'Done' }, 'The work is done', 'idle'],
    ['the run crashed', { status: 'waiting', outcome: 'Crashed: boom' }, 'The work stopped', 'idle'],
    ['the run was stopped', { status: 'waiting', outcome: 'Stopped' }, 'The work stopped', 'idle'],
    ['nothing is going on', { status: 'waiting', step: 1 }, 'Nothing is running', 'idle'],
    ['a saved run', { status: 'saved', saved: 'j2-20261101-100000-aaaa' }, 'An earlier run', 'idle'],
  ])('%s', (_name, over, words, face) => {
    expect(chatStatus(st(over), [])).toEqual({ words, face })
  })

  it('an open question of the team waits for you even while the others work; one of today says nothing about a saved run', () => {
    const open = [{ messageId: 1, kind: 'question' as const, text: 'Which colours?' }]
    expect(chatStatus(st({ status: 'running' }), [], open)).toEqual({ words: 'Waits for you', face: 'wait' })
    expect(chatStatus(st({ status: 'saved', saved: 'j2-20261101-100000-aaaa' }), [], open).words).toBe('An earlier run')
  })
})
