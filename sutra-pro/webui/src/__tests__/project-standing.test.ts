/** What the page of a project says of itself, from the records of the project and of its teams: one word, one sentence, what waits for you, and what
 *  happened. Nothing here draws and nothing reaches a server. */
import { describe, expect, it } from 'vitest'
import type { AuditRow, NodeApprovalCardWire, ProjectNode, ProjectSnapshot } from '../api/project'
import { mapTeamState } from '../api/teamRun'
import type { MapWorkflow } from '../api/runMap'
import { buildNest } from '../screens/team/map/nest'
import { asksOf, isHeld } from '../screens/project/projectAsks'
import { newestFirst, projectEvents } from '../screens/project/projectEvents'
import { buildProjectNest, stepsOf } from '../screens/project/projectNest'
import { projectStanding, quietOf } from '../screens/project/projectStanding'
import type { TeamRead } from '../screens/project/useTeams'
import { flow } from '../test/runKit'
import { AUDIT, LAUNCH, MESSAGES, PAGES, TEAM, WORDS, projectSnapshot, teamState, withNodes } from '../test/fixtures/project/wire'

const NAMES = new Map([[WORDS, 'Words'], [PAGES, 'Pages'], [LAUNCH, 'Launch']])
const read = (state: object | null): TeamRead => ({ dept: {}, run: undefined, state: state && mapTeamState(state), chat: [], map: null, made: null })
const PLANNED = { status: 'registered', atoms: 'open', checks: { passed: 0, run: 0 } }

interface Given {
  project?: Partial<ProjectSnapshot['project']>
  over?: Partial<ProjectSnapshot>
  nodes?: Parameters<typeof withNodes>[1]
  /** The state of the team Pages, as the engine writes it. */
  pages?: object | null
  words?: MapWorkflow[]
  made?: MapWorkflow[]
}
function facts({ project, over, nodes = {}, pages = teamState(TEAM.pages), words = [flow('W-1'), flow('W-2')], made = [flow('W-1'), flow('W-2', PLANNED)] }: Given = {}) {
  const snapshot = withNodes(projectSnapshot(project, over), nodes), steps = stepsOf(snapshot.nodes)
  const teams = new Map([[WORDS, read(teamState(TEAM.words))], [PAGES, read(pages)], [LAUNCH, read(null)]])
  const asks = asksOf(snapshot, teams), now = { live: true, busy: new Set<string>(), asks: new Set(asks.map((a) => a.flow.split('/')[1] ?? '')) }
  const inside: Record<string, MapWorkflow[]> = { [WORDS]: words, [PAGES]: made }
  const nest = buildProjectNest('x', steps.map((node) => {
    const flows = inside[node.id] ?? []
    return { node, name: NAMES.get(node.id)!, nest: flows.length ? buildNest({ workflows: flows, groups: [] }, '', node.id === PAGES ? now : { ...now, asks: new Set() }) : null, asks: asks.some((a) => a.step === node.id), waits: [] }
  }))
  return { snapshot, steps, names: NAMES, nest, teams, hands: new Map(), asks, lost: [] as string[] }
}
const says = (g?: Given): string[] => {
  const s = projectStanding(facts(g))
  return [s.word, s.h1, s.sub]
}
const CRASH = 'the team process stopped unexpectedly (exit code 1): Traceback (most recent call last): RuntimeError: rate_limit_error'
const STOPPED = { state: 'cancelled', failure_reason: 'stopped by you' } as const
/** Your Stop, in the words that the closing program left. */
const CLOSING = { state: 'cancelled', failure_reason: 'Stopped: stopped on request', stopped_by: 'owner' } as const
const QUESTION = { message_id: 7, session_id: 'cs_q', node_id: PAGES, text: 'Which picture stands at the top?', options: ['The studio', 'A class'] }
const card = (over: Partial<NodeApprovalCardWire> = {}): NodeApprovalCardWire => ({ approval_id: 'apr_1', node_id: PAGES, kind: 'permission', question: 'May Pages use the web?', options: ['allow_once', 'allow_project', 'deny', 'see_details'], item: '', ...over }) as NodeApprovalCardWire

describe('one word and one sentence', () => {
  it('counts the builders at work and what is built, over all teams', () => {
    expect(says()).toEqual(['Working', '2 builders are at work.', '3 of 4 workflows built. Nothing needs you.'])
  })
  it('a builder between two calls is at work, as its circle says', () => {
    const s = facts({ made: [flow('W-1'), flow('W-2', { ...PLANNED, status: 'running' })], pages: teamState({ ...TEAM.pages, state: { ...TEAM.pages.state, live: {} } }) })
    expect(projectStanding(s).h1).toBe('1 builder is at work.')
  })
  it('Build is behind it only when every team has planned and built', () => {
    const at = (nodes: Given['nodes']): number => projectStanding(facts({ made: [flow('W-1'), flow('W-2')], nodes })).step
    expect(at({})).toBe(2) // Launch has not planned yet
    expect(at({ [LAUNCH]: { state: 'done' } })).toBe(3)
    expect(at({ [LAUNCH]: { state: 'cancelled' } })).toBe(3)
  })
  it('with everything built and a team still at work, the work is being checked: nothing is left to hand out', () => {
    const idle = teamState({ ...TEAM.pages, state: { ...TEAM.pages.state, live: {} } })
    expect(says({ made: [flow('W-1'), flow('W-2')], nodes: { [LAUNCH]: { state: 'done' } }, pages: idle }).slice(0, 2)).toEqual(['Working', 'The work is being checked.'])
    expect(says({ nodes: { [LAUNCH]: { state: 'done' } }, pages: idle })[1]).toBe('The next work is being handed out.')
  })
  it('a team at work whose page could not be read is not taken for built', () => {
    const f = facts({ words: [flow('W-1')], made: [], nodes: { [LAUNCH]: { state: 'done' } }, pages: null })
    expect(projectStanding({ ...f, lost: [PAGES] }).h1).toBe('Pages is at work.')
  })
  it('a question counts the workflows that wait, and says that the rest goes on', () => {
    const pages = teamState({ ...TEAM.pages, state: { ...TEAM.pages.state, paused: { kind: 'fact', msg: 7, workflow: 'W-2', questions: [{ question: QUESTION.text, options: [] }] } } })
    expect(says({ over: { questions: [QUESTION] }, pages })).toEqual(['Needs you', '1 of 4 workflows needs you.', '3 are built. Everything that does not wait for your answer goes on.'])
  })
  it('a permission that waits beside a workflow is counted too', () => {
    const pages = teamState({ ...TEAM.pages, state: { ...TEAM.pages.state, paused: { kind: 'fact', msg: 7, workflow: 'W-2', questions: [{ question: QUESTION.text, options: [] }] } } })
    expect(says({ over: { questions: [QUESTION], cards: [card()] }, pages })[1]).toBe('2 things need you.')
  })
  it('a question that names no workflow names the team', () => {
    const [, h1, sub] = says({ over: { questions: [QUESTION] }, pages: teamState({ ...TEAM.pages, state: { status: 'waiting' } }) })
    expect(h1).toBe('Pages needs you.')
    expect(sub).toContain('It goes on when you have answered.')
  })
  it('a project that a change held says that it is held, not that it goes on', () => {
    const s = facts({ project: { paused: true }, over: { cards: [card({ kind: 'scope_violation' })] } })
    expect(isHeld(s.snapshot)).toBe(true)
    expect(projectStanding(s).sub).toContain('It is held until you have answered.')
  })
  it('paused by you: the team at work finishes what it has', () => {
    expect(says({ project: { paused: true } })).toEqual(['Paused', 'It is paused.', 'Pages finishes what it has in hand. No other team begins until you go on. 3 of 4 workflows built.'])
  })
  it('paused by you while a question is open: both are said', () => {
    const [word, h1, sub] = says({ project: { paused: true }, over: { questions: [QUESTION] } })
    expect([word, h1, sub]).toEqual(['Needs you', 'Pages needs you.', '3 are built. It is paused: no other team begins until you go on.'])
  })
  it('nobody at work for a long time is Waiting, never Working', () => {
    const pages = teamState({ ...TEAM.pages, state: { status: 'running', quiet: { seconds: 7380 } } })
    expect(quietOf(facts({ pages }))).toBe(7380)
    expect(says({ pages })[0]).toBe('Waiting')
    expect(quietOf(facts({ pages, project: { paused: true } }))).toBeNull()
    expect(quietOf(facts())).toBeNull()
  })
  it('planning: the project first, then a team that has no workflow yet', () => {
    expect(says({ over: { nodes: [] } })[1]).toBe('Planning the work.')
    expect(says({ made: [], pages: teamState({ ...TEAM.pages, state: { status: 'running', step: 3 } }) })[1]).toBe('Pages plans its work.')
  })
  it.each([
    [{ project: { status: 'done' } }, ['Ready', 'Launch notes site is ready.', 'All 3 workflows are built.']],
    [{ project: { status: 'done_with_open_items' }, nodes: { [PAGES]: { state: 'done' } } }, ['Something left open', 'Launch notes site is done, with something left open.', 'Launch did not finish. 3 of 4 workflows built.']],
    [{ project: { status: 'done_with_open_items' }, nodes: { [PAGES]: { state: 'done' }, [LAUNCH]: { state: 'done' } }, pages: teamState({ ...TEAM.pages, state: { status: 'idle', outcome: 'Done with open items: one is left.' } }) }, ['Something left open', 'Launch notes site is done, with something left open.', 'Pages left something open. 3 of 4 workflows built.']],
    [{ project: { status: 'stopped', stop_reason: 'stopped by you' } }, ['Stopped', 'You stopped it.', '3 of 4 workflows are built and safe.']],
    [{ project: { status: 'failed' }, nodes: { [PAGES]: { state: 'failed', failure_reason: CRASH } } }, ['Stopped', 'It could not be finished.', 'Pages: Something went wrong. 3 of 4 workflows are built and safe.']],
    [{ project: { status: 'failed', stop_reason: 'no step finished' }, nodes: { [WORDS]: STOPPED, [PAGES]: STOPPED, [LAUNCH]: STOPPED } }, ['Stopped', 'You stopped it.', '3 of 4 workflows are built and safe.']],
    [{ project: { status: 'failed', stop_reason: 'no step finished' }, nodes: { [WORDS]: CLOSING, [PAGES]: CLOSING, [LAUNCH]: { ...CLOSING, state: 'failed', failure_reason: CRASH } } }, ['Stopped', 'You stopped it.', '3 of 4 workflows are built and safe.']],
    [{ project: { status: 'failed', stop_reason: 'no step finished' } }, ['Stopped', 'It could not be finished.', 'No team finished. 3 of 4 workflows are built and safe.']],
  ] as Array<[Given, string[]]>)('over: %o', (given, said) => {
    expect(says(given)).toEqual(said)
  })
})

describe('a team that is lost while the project goes on', () => {
  const lost = { [WORDS]: { state: 'failed', failure_reason: 'Stopped: budget reached (120 of 120)' }, [LAUNCH]: { state: 'cancelled', failure_reason: 'cancelled: a step it needed did not finish', depends_on: [WORDS] } } satisfies Record<string, Partial<ProjectNode>>
  it('is named with its reason, and so is who will not begin for it and who goes on', () => {
    expect(says({ nodes: lost })).toEqual(['Working', 'Words broke off: its budget was reached.', 'Launch will not begin. Pages goes on. 3 of 4 workflows built.'])
  })
  it('stands under your question while one waits', () => {
    const [, h1, sub] = says({ nodes: lost, over: { questions: [QUESTION] }, pages: teamState({ ...TEAM.pages, state: { status: 'waiting' } }) })
    expect([h1, sub]).toEqual(['Pages needs you.', 'Words broke off: its budget was reached. Launch will not begin. 3 are built. It goes on when you have answered.'])
  })
  it('that you stopped yourself takes no headline', () => {
    for (const words of [STOPPED, CLOSING]) expect(says({ nodes: { ...lost, [WORDS]: words } }).slice(1)).toEqual(['2 builders are at work.', 'You stopped Words. Launch will not begin. 3 of 4 workflows built. Nothing needs you.'])
  })
})

describe('what waits for you', () => {
  it('questions come first, then permissions with the answers that the server takes, then what only the computer can allow', () => {
    const over = {
      questions: [QUESTION], cards: [card()],
      system_cards: [{ approval_id: 'apr_2', item: 'x', platform: 'windows', label: 'x', steps: [], affects: [] }],
      approvals: [{ id: 'apr_2', node_id: null, request: { nodes: [LAUNCH, PAGES] } }],
    } as unknown as Partial<ProjectSnapshot>
    const { asks } = facts({ over })
    expect(asks.map((a) => [a.key, a.step])).toEqual([['q7', PAGES], ['aapr_1', PAGES], ['sapr_2', LAUNCH]])
    expect(asks[1]?.item?.options).toEqual(['allow_once', 'allow_project', 'deny'])
  })
  it('a project that is over asks nothing any more', () => {
    expect(facts({ project: { status: 'stopped' }, over: { questions: [QUESTION] } }).asks).toEqual([])
  })
})

describe('what happened', () => {
  const row = (over: Partial<AuditRow>): AuditRow => ({ ...(AUDIT[0] as AuditRow), ...over })
  const told = (rows: AuditRow[]) => projectEvents(projectSnapshot().project, rows, [], NAMES)

  it('names the step, tells the moments of the project outside of All activity, and keeps the rest inside', () => {
    const [created, spawned] = told(AUDIT)
    expect(created).toMatchObject({ before: 'Project started.', inside: false, sign: 'user' })
    expect(spawned?.inside).toBe(true)
  })
  it('a tool row says which team used what; a row without a time, or of a tool nobody knows, is not told', () => {
    const rows = told([row({ seq: 5, action: 'tool.used', actor: 'worker', node_id: PAGES, reason: 'read notes.md, 2 times' }), row({ seq: 6, at: '' }), row({ seq: 7, action: 'tool.used', reason: 'other, 3 times' })])
    expect(rows.map((r) => r.before)).toEqual(['Pages read notes.md, 2 times.'])
  })
  it('that you let it go on is a moment of the project, and each team that goes on is named', () => {
    const [all, one] = told([row({ seq: 5, action: 'project.continued', actor: 'owner', node_id: null, reason: '2 step(s)' }), row({ seq: 6, action: 'node.continued', actor: 'conductor', node_id: PAGES, reason: 'continued by you' })])
    expect(all).toMatchObject({ before: 'You let the project go on.', note: '', inside: false, sign: 'user' })
    expect(one).toMatchObject({ before: 'Pages goes on from where it stopped.', note: '', inside: true, sign: 'play' })
  })
  it('a project that broke off is never told as finished', () => {
    const [failed, done] = told([row({ seq: 8, action: 'project.ended', reason: 'failed' }), row({ seq: 9, action: 'project.ended', reason: 'done' })])
    expect([failed?.before, failed?.note]).toEqual(['Project ended.', 'Could not finish'])
    expect([done?.before, done?.note]).toEqual(['Project finished.', ''])
  })
  it('a hand-off says who handed in what', () => {
    const [handed] = projectEvents(projectSnapshot().project, [], MESSAGES, NAMES)
    expect(handed?.before).toBe('Words handed in its work. It wrote notes.md. It changed 1 file in your folder: words/notes.md.')
  })
  it('the newest stands first', () => {
    const all = newestFirst(projectEvents(projectSnapshot().project, AUDIT, MESSAGES, NAMES))
    expect(all.map((e) => e.key)).toEqual(['h1', 'p2', 'p1'])
  })
})
