import { describe, expect, it } from 'vitest'
import fixture from '../test/fixtures/teamState.web-design.json'
import { mapTeamState } from '../api/teamRun'
import type { ChatRow } from '../api/teamRun'
import { projectSnapshot, PID } from '../test/fixtures/project/wire'
import type { ProjectNode, ProjectSnapshot } from '../api/project'
import { joinNamed, projectLiveLine, teamLiveLine } from '../screens/project/liveLine'

const node = (over: Partial<ProjectNode>): ProjectNode => ({ id: 'nd_x', project_id: PID, role: 'worker', state: 'planned', ...over })
function snap(nodes: ProjectNode[], project: Partial<ProjectSnapshot['project']> = {}, over: Partial<ProjectSnapshot> = {}): ProjectSnapshot {
  return { ...projectSnapshot(project), nodes, ...over }
}
const TEAMS = (d: string): string => (d === 'pulse' ? 'Pulse' : d === 'web' ? 'Web' : '')
const WORKER = (id: string, ref: string, title: string, state: ProjectNode['state'], deps: string[] = []): ProjectNode => node({ id, plan_ref: ref, title, state, depends_on: deps })
const caps = { plan: [{ ref: 'a1', dept: 'pulse' }, { ref: 'a2', dept: 'web' }] }

describe('projectLiveLine: every state of the project', () => {
  it('nobody working: a running project with no step running says the next step is on its way', () => {
    const s = snap([WORKER('n1', 'a1', 'Collect the notes', 'done'), WORKER('n2', 'a2', 'Build the site', 'queued', ['n1'])], {}, { caps })
    expect(projectLiveLine(s, TEAMS)).toEqual({ kind: 'idle', text: 'Getting the next step ready' })
  })

  it('one agent: a running worker is named by its team and its step', () => {
    const s = snap([WORKER('n1', 'a1', 'Collect the notes', 'running')], {}, { caps })
    expect(projectLiveLine(s, TEAMS)).toEqual({ kind: 'working', text: 'Pulse is working on “Collect the notes”' })
  })

  it('a worker whose team has no name yet is "A step"', () => {
    const s = snap([WORKER('n1', 'a1', 'Collect the notes', 'leased')], {}, { caps })
    expect(projectLiveLine(s).text).toBe('A step is working on “Collect the notes”')
  })

  it('the reviewer names the steps it checks', () => {
    const s = snap([WORKER('n1', 'a1', 'Collect the notes', 'done'), node({ id: 'n9', role: 'reviewer', state: 'running', depends_on: ['n1'] })], {}, { caps })
    expect(projectLiveLine(s, TEAMS)).toEqual({ kind: 'working', text: 'The reviewer is checking “Collect the notes”' })
  })

  it('several agents: two are named, joined by a dot; the rest are counted', () => {
    const s = snap(
      [WORKER('n1', 'a1', 'One', 'running'), WORKER('n2', 'a2', 'Two', 'running'), WORKER('n3', 'a1', 'Three', 'handing_off'), WORKER('n4', 'a2', 'Four', 'running')],
      {},
      { caps },
    )
    expect(projectLiveLine(s, TEAMS).text).toBe('Pulse is working on “One” · Web is working on “Two” and 2 more')
  })

  it('the planner is plumbing and is never named', () => {
    const s = snap([node({ id: 'p', role: 'planner', state: 'running' })], {}, { caps })
    expect(projectLiveLine(s, TEAMS).kind).toBe('idle')
  })

  it('waiting for you: an open question, an approval card, a permission card or an approval status', () => {
    const running = [WORKER('n1', 'a1', 'One', 'running')]
    const q = { node_id: 'n1', message_id: 4, text: 'Which?', options: ['a'] }
    expect(projectLiveLine(snap(running, {}, { questions: [q] }), TEAMS)).toEqual({ kind: 'asking', text: 'Waiting for your answer' })
    expect(projectLiveLine(snap(running, {}, { cards: [{ approval_id: 'a', kind: 'x', question: 'q', options: [] }] }), TEAMS).kind).toBe('asking')
    expect(projectLiveLine(snap(running, {}, { system_cards: [{ approval_id: 'a', item: 'i', steps: [] }] }), TEAMS).kind).toBe('asking')
    expect(projectLiveLine(snap(running, { status: 'awaiting_approval' }), TEAMS).kind).toBe('asking')
  })

  it('paused beats working; planning has its own words', () => {
    expect(projectLiveLine(snap([WORKER('n1', 'a1', 'One', 'running')], { paused: true }), TEAMS)).toEqual({ kind: 'paused', text: 'Paused' })
    expect(projectLiveLine(snap([], { status: 'planning' }), TEAMS)).toEqual({ kind: 'planning', text: 'Planning the parts' })
  })

  it('finished: done counts the parts, open items are counted, stopped and failed say so, and a final project never says it works', () => {
    const two = [WORKER('n1', 'a1', 'One', 'done'), WORKER('n2', 'a2', 'Two', 'done')]
    expect(projectLiveLine(snap(two, { status: 'done' }), TEAMS)).toEqual({ kind: 'done', text: 'All 2 parts are done' })
    expect(projectLiveLine(snap(two.slice(0, 1), { status: 'done' }), TEAMS).text).toBe('All 1 part is done')
    expect(projectLiveLine(snap([], { status: 'done' }), TEAMS).text).toBe('Finished')
    expect(projectLiveLine(snap([two[0], WORKER('n2', 'a2', 'Two', 'failed')], { status: 'done_with_open_items' }), TEAMS).text).toBe('Finished, with 1 part left open')
    expect(projectLiveLine(snap([WORKER('n1', 'a1', 'One', 'running')], { status: 'stopped' }), TEAMS)).toEqual({ kind: 'stopped', text: 'Stopped' })
    expect(projectLiveLine(snap([WORKER('n1', 'a1', 'One', 'running')], { status: 'failed' }), TEAMS)).toEqual({ kind: 'failed', text: 'Could not finish' })
  })
})

describe('joinNamed', () => {
  it('names at most two', () => {
    expect(joinNamed(['A'])).toBe('A')
    expect(joinNamed(['A', 'B'])).toBe('A · B')
    expect(joinNamed(['A', 'B', 'C'])).toBe('A · B and 1 more')
  })
})

const st = (over: Record<string, unknown> = {}) => mapTeamState({ ...fixture, ...over })
const part = (over: Record<string, unknown>) => ({ sec: 's', name: 'Part', doc: 'site', kind: 'writer', person: 'mira', st: 'next', fixing: false, fixes: 0, workflows: ['W-1'], ...over })
const withParts = (parts: unknown[], over: Record<string, unknown> = {}) => st({ studio: { parts, stream: [], done: 0, total: parts.length }, ...over })
const ASK = { kind: 'fact', msg: '7', questions: [{ question: 'Which colours?', options: [] }], label: 'a fact' }
const NONE: ChatRow[] = []

describe('teamLiveLine: every state of a team run', () => {
  it('one person: the part being made, in the person\'s own verb', () => {
    const s = withParts([part({ name: 'Hero copy', st: 'doing' })], { status: 'running', step: 6 })
    expect(teamLiveLine(s, NONE)).toEqual({ kind: 'working', text: 'Mira is writing hero copy' })
  })

  it('several people: one line each, a person once, two named and the rest counted', () => {
    const s = withParts(
      [part({ name: 'Hero copy', st: 'doing' }), part({ sec: 'b', name: 'More words', st: 'doing' }), part({ sec: 'c', name: 'Layout', st: 'doing', person: 'kabir' }), part({ sec: 'd', name: 'The form', st: 'doing', person: 'dev' })],
      { status: 'running', step: 6 },
    )
    expect(teamLiveLine(s, NONE).text).toBe('Mira is writing hero copy · Kabir is designing layout and 1 more')
  })

  it('no part under way: the person whose step it is, in the step\'s words', () => {
    expect(teamLiveLine(st({ status: 'running', step: 3 }), NONE).text).toBe('Asha is pricing the plan')
    expect(teamLiveLine(st({ status: 'running', step: 7 }), NONE).text).toBe('Nora is checking the result')
  })

  it('nobody named (reading the request): the run\'s own sentence', () => {
    expect(teamLiveLine(st({ status: 'running', step: 1 }), NONE)).toEqual({ kind: 'working', text: 'Reading your request' })
  })

  it('waiting for you, ready, failed, saved and idle', () => {
    expect(teamLiveLine(st({ status: 'waiting', step: 4, paused: ASK }), NONE)).toEqual({ kind: 'asking', text: 'Waiting for your answer' })
    expect(teamLiveLine(st({ status: 'waiting', step: 8, outcome: 'Done' }), NONE)).toEqual({ kind: 'done', text: 'Your website is ready' })
    expect(teamLiveLine(st({ status: 'waiting', outcome: 'Crashed: boom' }), NONE).kind).toBe('failed')
    expect(teamLiveLine(st({ status: 'saved', saved: 'j2-1' }), NONE)).toEqual({ kind: 'idle', text: 'Saved project' })
    expect(teamLiveLine(st({ status: 'waiting', step: 1 }), NONE)).toEqual({ kind: 'idle', text: 'Waiting for your message' })
  })

  it('a team that is running with a question open is waiting: the line and the page\'s sentence agree', () => {
    const asks = [{ messageId: 3, kind: 'question' as const, text: 'Which colours?' }]
    expect(teamLiveLine(st({ status: 'running', step: 6 }), NONE, asks)).toEqual({ kind: 'asking', text: 'Waiting for your answer' })
  })

  it('a saved run that waited only remembers it', () => {
    expect(teamLiveLine(st({ status: 'saved', saved: 'j2-1', paused: ASK }), NONE)).toEqual({ kind: 'idle', text: 'Saved while it waited for you' })
  })

  it('a question held only in the open items still means waiting', () => {
    const asks = [{ messageId: 3, kind: 'question' as const, text: 'Which colours?' }]
    expect(teamLiveLine(st({ status: 'waiting', step: 1 }), NONE, asks)).toEqual({ kind: 'asking', text: 'Waiting for your answer' })
  })
})

describe('teamLiveLine: a quiet run (D611)', () => {
  it('a running team with nothing active is idle, with the waiting sentence, not working', () => {
    const s = withParts([part({ name: 'Hero copy', st: 'doing' })], { status: 'running', step: 6, quiet: { seconds: 7380 } })
    expect(teamLiveLine(s, NONE)).toEqual({ kind: 'idle', text: 'Waiting. No agent has been active for 2 h 3 min' })
    expect(teamLiveLine(withParts([part({ name: 'Hero copy', st: 'doing' })], { status: 'running', step: 6 }), NONE).kind).toBe('working')
  })
})
