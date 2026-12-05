import { describe, expect, it } from 'vitest'
import { mapTeamCards, mapTeamRows, teamTone, TEAM_WORDS } from '../api/orgTeams'
import type { DepartmentWire, TeamTone } from '../api/orgTeams'

/** teamTone ports the old rail's stateOf (sutra_app/ui/static/js/project_rail.js, cases of tests/ui/js/project_rail.test.js).
 *  Fixtures have the shape GET /api/departments returns (sutra_app/orchestrator/models.py DepartmentOut). */
const dept = (over: DepartmentWire): DepartmentWire => ({ id: 'web-design', name: 'sutra-pulse', purpose: '', functions: [], ...over })

const TABLE: Array<[string, DepartmentWire, boolean, TeamTone, string]> = [
  ['an open question', { node_status: 'idle', last_status: 'stopped' }, true, 'needs', 'Needs your answer'],
  ['a team waiting on the owner', { node_status: 'waiting_on_you' }, false, 'needs', 'Needs your answer'],
  ['a fault', { node_status: 'fault' }, false, 'problem', 'Something broke'],
  ['a live task on an idle team', { node_status: 'idle', live_task_id: 'tsk_0123456789ab' }, false, 'making', 'Being made'],
  ['a running team', { node_status: 'running' }, false, 'making', 'Being made'],
  ['a waiting team', { node_status: 'waiting' }, false, 'making', 'Being made'],
  ['a crashed last run', { node_status: 'idle', last_status: 'crashed' }, false, 'problem', 'Something broke'],
  ['a finished last run', { node_status: 'idle', last_status: 'done' }, false, 'done', 'Done'],
  ['a finished last run with open items', { node_status: 'idle', last_status: 'done_with_open_items' }, false, 'done', 'Done'],
  ['a filed team', { node_status: 'filed' }, false, 'done', 'Done'],
  ['a team never started', { node_status: 'not_made' }, false, 'idle', 'Not started yet'],
  ['an idle team with no history', { node_status: 'idle' }, false, 'idle', 'Not started yet'],
  ['an idle team whose last run was stopped', { node_status: 'idle', last_status: 'stopped' }, false, 'idle', 'Not started yet'],
]

describe('teamTone', () => {
  it.each(TABLE)('%s', (_name, d, asked, tone, word) => {
    expect(teamTone(dept(d), asked)).toBe(tone)
    expect(TEAM_WORDS[tone]).toBe(word)
  })

  it('a team running again after a crash is being made, not broken (the old rail order)', () => {
    expect(teamTone(dept({ node_status: 'running', last_status: 'crashed' }), false)).toBe('making')
  })

  it('a malformed live_task_id is not a live task', () => {
    expect(teamTone(dept({ node_status: 'idle', live_task_id: 'not an id!' }), false)).toBe('idle')
  })
})

describe('the rows and the cards of one team can never disagree', () => {
  const departments = TABLE.map(([name, d], i) => dept({ ...d, id: `team-${i}`, name }))
  const needs = [{ dept_id: 'team-0' }]

  it('mapTeamRows and mapTeamCards give every team the same tone and the same words', () => {
    const rows = mapTeamRows(departments, needs)
    const cards = mapTeamCards(departments, needs)
    expect(rows.map((r) => [r.id, r.tone, r.word])).toEqual(cards.map((c) => [c.id, c.tone, c.word]))
    expect(rows.map((r) => r.tone)).toEqual(['needs', 'needs', 'problem', 'making', 'making', 'making', 'problem', 'done', 'done', 'done', 'idle', 'idle', 'idle'])
  })

  it('a row is named by the owner\'s name for the team, not its id, and carries its chat session', () => {
    const rows = mapTeamRows([dept({ node_status: 'idle', session_id: 'cs_dept_web-design' }), dept({ id: 'unnamed', name: '' })], [])
    expect(rows).toEqual([
      { id: 'web-design', name: 'sutra-pulse', tone: 'idle', word: 'Not started yet', sessionId: 'cs_dept_web-design' },
      { id: 'unnamed', name: 'unnamed', tone: 'idle', word: 'Not started yet', sessionId: null },
    ])
  })

  it('a row without a usable id is skipped', () => {
    expect(mapTeamRows([dept({ id: 'a b' }), dept({ id: undefined })], [])).toEqual([])
  })
})
