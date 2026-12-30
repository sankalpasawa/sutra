/** What the right column of a run reads (api/runPanels), and the words and lists it makes of it. The two answers that are recorded in
 *  sutra_app/engine/run_panels.py are read here in the shape that its Python tests pin. */
import { afterEach, describe, expect, it } from 'vitest'
import { fetchDecisions, fetchEarlier, fetchFlow, fetchRounds, fetchWorked, mapFlow, planOf, taskOfRun } from '../api/runPanels'
import { buildNest } from '../screens/team/map/nest'
import type { NestNode } from '../screens/team/map/nest'
import { agentOf } from '../screens/team/side/AgentPanel'
import { memoryLine } from '../screens/team/side/ActivityPanel'
import { versionsOf } from '../screens/team/side/EarlierPanel'
import { flowOf } from '../screens/team/side/WorkflowPanel'
import { doesOf, dollars, lasting, nameOf, runsOn, sentence, standsNow } from '../screens/team/side/words'
import type { Hand } from '../screens/team/run/hands'
import { errorEnvelope, routeFetch } from '../test/liveHarness'
import type { Harness, RouteTable } from '../test/liveHarness'
import { file, flow } from '../test/runKit'
import { mapTeamState } from '../api/teamRun'

let h: Harness | null = null
const net = (t: RouteTable): Harness => (h = routeFetch(t))
afterEach(() => {
  expect(h?.unmatched() ?? []).toEqual([])
  h?.restore()
  h = null
})

describe('one workflow of the record', () => {
  const RAW = {
    id: 'W-4', purpose: 'Send the mail', method: 'Write it by hand',
    checks: [{ text: 'It sends', met: true, note: '' }, { text: 'It retries', met: false, note: 'It gave up' }, { text: 'It is fast', met: null, note: '' }, { met: true }],
    how: { model: 'claude-opus-5-6', effort: 'high', skills: ['mail', { name: 'python' }], reason: 'It is hard', library: { template: 'mailer', version: 3, action: 'extended', reason: 'Close to it' } },
    asked: [{ id: 'e1', asked_by: 'W-4', to: 'identity', question: 'To whom?', answer: '' }, { id: 'e2', asked_by: 'W-2' }],
    lines: { 'app/mail.py': 120, 'logo.png': null },
  }
  it('maps what is there, and leaves out what says nothing', () => {
    expect(mapFlow(RAW)).toEqual({
      id: 'W-4', purpose: 'Send the mail', method: 'Write it by hand',
      checks: [{ text: 'It sends', met: true, note: '' }, { text: 'It retries', met: false, note: 'It gave up' }, { text: 'It is fast', met: null, note: '' }],
      how: { model: 'claude-opus-5-6', effort: 'high', skills: [{ name: 'mail', version: null, standing: '' }, { name: 'python', version: null, standing: '' }], reason: 'It is hard', template: { name: 'mailer', version: 3, action: 'extended', reason: 'Close to it', files: [] } },
      asked: [{ id: 'e1', askedBy: 'W-4', to: 'identity', question: 'To whom?', answer: '', status: '' }],
      lines: { 'app/mail.py': 120 },
    })
    expect(mapFlow({ id: 'W-1' })).toMatchObject({ checks: [], how: null, asked: [], lines: {} })
    expect(mapFlow('no')).toBeNull()
  })
  it('a template that belongs to this run alone has no version and no action; a refused one keeps its reason', () => {
    expect(mapFlow({ id: 'W-1', how: { template: { name: 'mail_step' } } })?.how?.template).toEqual({ name: 'mail_step', version: null, action: '', reason: '', files: [] })
    expect(mapFlow({ id: 'W-1', how: { library: { template: '', action: 'none', reason: 'Nothing fits' } } })?.how?.template).toEqual({ name: '', version: null, action: 'none', reason: 'Nothing fits', files: [] })
  })
  it('asks for the run that is shown; one the record does not have is null, a broken server is an error', async () => {
    net({
      'GET /api/workflow?dept=web&id=W-4&run=j2-1': RAW,
      'GET /api/workflow?dept=web&id=W-9': () => errorEnvelope(404, 'not_found', 'none'),
      'GET /api/workflow?dept=web&id=W-8': () => errorEnvelope(500, 'boom', 'boom'),
    })
    expect((await fetchFlow('web', 'W-4', 'j2-1'))?.id).toBe('W-4')
    expect(await fetchFlow('web', 'W-9')).toBeNull()
    await expect(fetchFlow('web', 'W-8')).rejects.toMatchObject({ status: 500 })
  })
})

describe('the other reads', () => {
  it('decisions: an answer the team gave itself, and a fact it assumed', async () => {
    net({ 'GET /api/decisions?dept=web': { decisions: [{ id: 'm3', kind: 'answer', t: '09:10:00', text: 'Blue', about: 'Which colour?', workflow: '' }, { id: 'fact-0', kind: 'fact', t: '', text: 'English', about: 'The language', workflow: 'W-2' }, { id: 'x', text: '' }] } })
    const rows = await fetchDecisions('web')
    expect(rows.map((d) => [d.kind, d.text, d.workflow])).toEqual([['answer', 'Blue', ''], ['fact', 'English', 'W-2']])
    expect(rows.map(memoryLine)).toEqual(['Which colour? Blue.', 'The language. English.'])
  })
  it('what each later round was asked for', async () => {
    net({ 'GET /api/changes?dept=web': { changes: [{ cycle: 2, request: 'Make it blue' }, { cycle: 3 }, { request: 'no round' }] } })
    expect([...(await fetchRounds('web'))]).toEqual([[2, 'Make it blue']])
  })
  it('the task of a run, and the plan that ran in a team', async () => {
    net({
      'GET /api/departments/web/runs': [{ run_id: 'j2-1', task_id: 'tsk_1', worked_s: 1620 }, { run_id: 'j2-2', task_id: null, worked_s: null }],
      'GET /api/chart/standing': [{ id: 'other', project_id: 'prj_a', project_title: 'A' }, { id: 'web', project_id: 'prj_b', project_title: 'B' }, { id: 'alone', project_id: null }],
    })
    expect([await taskOfRun('web', 'j2-1'), await taskOfRun('web', 'j2-2'), await taskOfRun('web', 'j2-3')]).toEqual(['tsk_1', null, null])
    expect([await fetchWorked('web', 'j2-1'), await fetchWorked('web', 'j2-2'), await fetchWorked('web', 'j2-3')]).toEqual([1620, null, null])
    expect([await planOf('web'), await planOf('alone'), await planOf('nobody')]).toEqual(['prj_b', null, null])
  })
  it('the earlier runs: how each ended, how long it worked and what it cost comes from its task; without the tasks the list still stands, and the id says when it began', async () => {
    const second = Date.UTC(2026, 4, 12, 14, 2) / 1000, first = Date.UTC(2026, 4, 10, 9) / 1000
    const runlist = { runs: [{ id: 'j2-20260512-140200', title: 'Second', when: '2026-05-12T14:02:00' }, { id: 'j2-20260510-090000', brief: 'First' }, { title: 'no id' }] }
    net({ 'GET /api/runlist?dept=web': runlist, 'GET /api/departments/web/runs': [{ run_id: 'j2-20260512-140200', status: 'crashed', worked_s: 90, usd: 0.8 }] })
    expect(await fetchEarlier('web')).toEqual([
      { id: 'j2-20260512-140200', title: 'Second', at: second, status: 'crashed', usd: 0.8, worked: 90 },
      { id: 'j2-20260510-090000', title: 'First', at: first, status: '', usd: null, worked: null },
    ])
    h!.restore()
    net({ 'GET /api/runlist?dept=web': runlist, 'GET /api/departments/web/runs': () => errorEnvelope(500, 'boom', 'boom') })
    expect((await fetchEarlier('web')).map((r) => r.at)).toEqual([second, first])
  })
})

const hand = (builder: number, from = 0, to: number | null = null, seconds = 0): Hand => ({ builder, from, to, seconds, usd: 0, calls: 1 })
const nestOf = (flows: ReturnType<typeof flow>[], busy: string[] = [], groups: never[] = []) => buildNest({ workflows: flows, groups }, 'The run', { busy: new Set(busy), asks: new Set(), live: true })

describe('the versions of a run', () => {
  const nest = nestOf([flow('W-1', { files: [file('a.md'), file('b.md')] }), flow('W-2', { files: [file('b.md')] }), flow('W-3', { cycle: 3, status: 'registered', atoms: '', checks: { passed: 0, run: 0 } })])
  it('one for each round of the plan, the newest first, numbered without gaps, with its files counted once', () => {
    const v = versionsOf(nest, new Map([['W-1', hand(1, 50, 100)], ['W-2', hand(2, 120, 250)]]), new Map([[3, 'Make it blue']]))
    expect(v.map((x) => [x.no, x.files, x.at, x.what])).toEqual([[2, 0, null, 'Make it blue.'], [1, 2, 50, 'Name of W-1, Name of W-2.']])
  })
  it('a round that says nothing of itself is told by what it built', () => {
    expect(versionsOf(nest, new Map(), new Map())[0]!.what).toBe('Nothing of it is built yet.')
  })
  it('one that the Reviewer asked for says how many things came back, unless you asked for a change', () => {
    const { sentBack } = mapTeamState({ audits: [{ cycle: 2, results: [{ pass: false }, { pass: true }, { pass: false }] }] })
    expect(versionsOf(nest, new Map(), new Map(), sentBack)[0]!.what).toBe('The Reviewer sent 2 things back.')
    expect(versionsOf(nest, new Map(), new Map([[3, 'Make it blue']]), sentBack)[0]!.what).toBe('Make it blue.')
  })
  it('an older version says what it made and which one took its place, never that it is not built yet', () => {
    const later = nestOf([flow('W-1', { name: 'Letter', status: 'superseded', later: 'W-2', files: [file('a.md')] }), flow('W-2', { name: 'Letter', cycle: 2, status: 'superseded', later: 'W-3' }), flow('W-3', { name: 'Letter', cycle: 3, files: [file('a.md')] })])
    expect(versionsOf(later, new Map(), new Map()).map((v) => v.what)).toEqual(['Letter.', 'Nothing of it was built. Version 3 took its place.', 'Letter. Version 2 took its place.'])
  })
})

describe('whom and what an address means', () => {
  it('a workflow by its id; a circle of several versions speaks for the newest; anything else is nobody', () => {
    const nest = nestOf([flow('W-1', { later: 'W-2', status: 'superseded' }), flow('W-2', { revises: 'W-1' })])
    expect(flowOf(nest, 'W-2')?.id).toBe('W-2')
    const circle = [...nest.byId.values()].find((n) => n.kind === 'versions')!
    expect(flowOf(nest, circle.id)?.id).toBe('W-2')
    expect(flowOf(nest, 'W-77')).toBeNull()
  })
  it('a function, a builder’s workflow, and the names of people that older links have', () => {
    const run = { state: mapTeamState({ status: 'running', live: { 'W-5': { since: 1 } } }) }
    expect(['audit', 'W-3', 'asha', 'nora', 'mira'].map((x) => agentOf(x, run))).toEqual(['audit', 'W-3', 'identity', 'audit', 'W-5'])
  })
})

describe('the words', () => {
  it('lengths of time, money, models and people', () => {
    expect([20, 60, 700, 3700, 200_000].map(lasting)).toEqual(['less than a minute', '1 minute', '11 minutes', '1 hour', '2 days'])
    expect([0.001, 1.5].map(dollars)).toEqual(['less than one cent', '$1.50'])
    expect([runsOn('claude-opus-5-6', 'high'), runsOn('sonnet', ''), runsOn('claude-haiku-5-5-20261001', 'low'), runsOn('gpt-x', undefined), runsOn(undefined, undefined)]).toEqual(['Opus 5.6, high effort', 'Sonnet', 'Haiku 5.5, low effort', 'gpt-x', ''])
    expect([nameOf('audit', new Map()), nameOf('W-3', new Map([['W-3', hand(2)]])), nameOf('W-9', new Map()), nameOf('validator', new Map())]).toEqual(['Reviewer', 'Builder 2', 'A builder', ''])
    expect([sentence('It works'), sentence('Really?'), sentence('')]).toEqual(['It works.', 'Really?', ''])
  })
  it('what a workflow does: the first thing you asked for that it takes care of, else the first step of how it is made', () => {
    expect(doesOf({ covers: ['The page opens', 'It is quick'], method: 'Write it.' })).toBe('The page opens. It takes care of 1 more thing you asked for.')
    expect(doesOf({ covers: ['The page opens'], method: '' })).toBe('The page opens.')
    expect(doesOf({ covers: [], method: 'Write docs/design.md for v1.2. Then test it.' })).toBe('Write docs/design.md for v1.2.')
    expect(doesOf({ covers: [], method: '' })).toBe('')
  })
  const at = (n: Partial<NestNode>, h2?: Hand, waits: NestNode[] = [], busy = false): string => standsNow({ flow: flow('W-3'), ...n } as NestNode, h2, waits, 600, busy)
  it('how a workflow stands, in every state', () => {
    const failed = flow('W-3', { checks: { passed: 2, run: 5 } })
    expect(at({ state: 'live' }, hand(2, 0))).toBe('Builder 2 has been at it for 10 minutes.')
    expect(at({ state: 'done' }, hand(2, 0, 600, 300))).toBe('Builder 2 built it in 5 minutes.')
    expect(at({ state: 'done' })).toBe('It is built.')
    expect(at({ state: 'bad', flow: failed }, hand(1), [], true)).toBe('Builder 1 is fixing 3 faults now.')
    expect(at({ state: 'bad', flow: failed }, hand(1))).toBe('3 checks of it failed.')
    expect(at({ state: 'ask' })).toBe('It waits for your answer.')
    expect(at({ state: 'stop' })).toBe('The work on it was stopped. It can go on from there.')
    expect(at({ state: 'off', flow: flow('W-3', { later: 'W-9' }) })).toBe('W9 took its place.')
    expect(at({ state: 'next' })).toBe('It has not been started.')
    expect(at({ state: 'next' }, undefined, [1, 2, 3].map((i) => ({ tag: `W${i}`, name: `N${i}` }) as NestNode))).toBe('It waits for W1 N1 and W2 N2 and 1 more.')
  })
})
