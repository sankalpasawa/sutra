import { describe, expect, it } from 'vitest'
import { mapTeamRows, teamTone, TEAM_WORDS } from '../api/orgTeams'
import type { DepartmentWire, TeamTone } from '../api/orgTeams'
import { teamState } from '../components/shell/teamState'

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

  it('a team whose boxes are done but whose checks did not pass is done in tone but never says plain "Done" (D598; review of 0.17.4)', () => {
    const [row] = mapTeamRows([dept({ node_status: 'done_unchecked' })], [])
    expect([row.tone, row.word]).toEqual(['done', 'Done, checks did not pass'])
    const [filed] = mapTeamRows([dept({ node_status: 'filed' })], [])
    expect(filed.word).toBe('Done')
  })

  it('a team whose last run left something open is done in tone but never says plain "Done"', () => {
    for (const over of [{ last_status: 'done_with_open_items' }, { node_status: 'left_open' }] as DepartmentWire[]) expect(mapTeamRows([dept(over)], [])[0]).toMatchObject({ tone: 'done', word: 'Done, with something left open', open: true })
    // a new run of it is what counts now
    expect(mapTeamRows([dept({ node_status: 'running', last_status: 'done_with_open_items' })], [])[0]).toMatchObject({ tone: 'making', word: 'Being made' })
  })

  it('a run that ended because the app was closed is stopped, not broken, whatever the server calls it', () => {
    for (const over of [{ last_status: 'crashed' }, { last_status: 'crashed', node_status: 'fault' }, { last_status: 'stopped' }] as DepartmentWire[]) {
      const [row] = mapTeamRows([dept({ node_status: 'idle', app_closed: true, ...over })], [])
      expect([row!.word, teamState(row!)]).toEqual(['Stopped', 'stop'])
    }
  })

  it('a malformed live_task_id is not a live task', () => {
    expect(teamTone(dept({ node_status: 'idle', live_task_id: 'not an id!' }), false)).toBe('idle')
  })
})

describe('the rows every list of teams reads', () => {
  const departments = TABLE.map(([name, d], i) => dept({ ...d, id: `team-${i}`, name }))
  const needs = [{ deptId: 'team-0' }]

  it('every team gets the tone and the words of its table row, and the same ones on every read', () => {
    const rows = mapTeamRows(departments, needs)
    expect(rows.map((r) => r.tone)).toEqual(['needs', 'needs', 'problem', 'making', 'making', 'making', 'problem', 'done', 'done', 'done', 'idle', 'idle', 'idle'])
    expect(rows.slice(0, -1).map((r) => r.word)).toEqual(rows.slice(0, -1).map((r) => (r.open ? 'Done, with something left open' : TEAM_WORDS[r.tone])))
    // a team that was stopped has started once: it says so
    expect(rows.at(-1)).toMatchObject({ word: 'Stopped', stopped: true })
  })

  it('a row is named by the owner\'s name for the team, not its id, and carries its chat session', () => {
    const rows = mapTeamRows([dept({ node_status: 'idle', session_id: 'cs_dept_web-design' }), dept({ id: 'unnamed', name: '' })], [])
    expect(rows).toEqual([
      { id: 'web-design', name: 'sutra-pulse', tone: 'idle', word: 'Not started yet', sessionId: 'cs_dept_web-design', purpose: '' },
      { id: 'unnamed', name: 'unnamed', tone: 'idle', word: 'Not started yet', sessionId: null, purpose: '' },
    ])
  })

  it('a team whose run stands in line says that it waits, unless it asks', () => {
    const queued = dept({ node_status: 'idle', last_status: 'queued' })
    expect(mapTeamRows([queued], [])[0]).toMatchObject({ word: 'Waits for its turn', queued: true })
    expect(mapTeamRows([queued], [{ deptId: 'web-design' }])[0]).toMatchObject({ word: 'Needs your answer' })
  })

  it('a row without a usable id is skipped', () => {
    expect(mapTeamRows([dept({ id: 'a b' }), dept({ id: undefined })], [])).toEqual([])
  })
})
