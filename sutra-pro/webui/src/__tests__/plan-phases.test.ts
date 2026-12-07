import { describe, expect, it } from 'vitest'
import type { AuditRow, ProjectNode, ProjectSnapshot } from '../api/project'
import { phaseGroups, stepId, stepRows } from '../screens/project/planPhases'

/* The plan's steps in phases, with their ids, marks and what Audit's rows say. Pure: the snapshot and the audit rows in, rows out. */

const node = (id: string, over: Partial<ProjectNode> = {}): ProjectNode => ({ id, project_id: 'p', role: 'worker', state: 'planned', title: id, ...over }) as ProjectNode
const snap = (nodes: ProjectNode[], extra: Partial<ProjectSnapshot> = {}): ProjectSnapshot =>
  ({ project: { id: 'p', title: 't', status: 'running', paused: false }, nodes, edges: [], questions: [], ...extra }) as unknown as ProjectSnapshot
const row = (seq: number, action: string, node_id: string | null, reason = ''): AuditRow => ({ seq, at: 'x', action, node_id, reason })

const PLAN = snap([
  node('plan', { role: 'planner', state: 'done' }),
  node('a', { state: 'done' }),
  node('b', { state: 'running' }),
  node('c', { state: 'failed' }),
  node('d', { state: 'planned' }),
  node('rev', { role: 'reviewer', depends_on: ['a', 'b'], state: 'planned' }),
])

describe('step ids and marks', () => {
  it('numbers the plan’s steps W-1, W-2, ... in plan order; the planner is plumbing and has none', () => {
    expect(stepId(0)).toBe('W-1')
    const rows = stepRows(PLAN, [])
    expect(rows.map((r) => [r.id, r.node.id])).toEqual([['W-1', 'a'], ['W-2', 'b'], ['W-3', 'c'], ['W-4', 'd'], ['W-5', 'rev']])
  })

  it('marks done, working, left out and not started; a step that waits on the owner is marked ?', () => {
    const asking = stepRows({ ...PLAN, questions: [{ node_id: 'd' }] } as unknown as ProjectSnapshot, [])
    expect(stepRows(PLAN, []).map((r) => r.mark)).toEqual(['done', 'live', 'out', 'none', 'none'])
    expect(asking.find((r) => r.node.id === 'd')!.mark).toBe('ask')
  })

  it('a step Audit sent back is marked ↩ until it is handed in again, and says how many times', () => {
    const audit = [row(1, 'node.rework', 'b'), row(2, 'node.rework', 'b')]
    const sent = stepRows(PLAN, audit).find((r) => r.node.id === 'b')!
    expect([sent.mark, sent.sentBack]).toEqual(['back', 2])
    const handedIn = stepRows(snap([node('b', { state: 'done' })]), audit)[0]
    expect([handedIn.mark, handedIn.sentBack]).toEqual(['done', 2])
  })
})

describe('what Audit’s rows say of a step', () => {
  it('"Audit · checking" is on the steps the reviewer covers while the reviewer works or the project is being reviewed', () => {
    const working = snap(PLAN.nodes!.map((n) => (n.id === 'rev' ? { ...n, state: 'running' as const } : n)))
    expect(stepRows(working, []).filter((r) => r.checking).map((r) => r.node.id)).toEqual(['a']) // b is not done yet
    const reviewing = snap(PLAN.nodes!, { project: { ...PLAN.project, status: 'reviewing' } } as Partial<ProjectSnapshot>)
    expect(stepRows(reviewing, []).filter((r) => r.checking).map((r) => r.node.id)).toEqual(['a'])
    expect(stepRows(PLAN, []).some((r) => r.checking)).toBe(false)
  })

  it('the reviewer’s last opinion is its own word, and "Approved by Audit" on the steps it covers only when it approved', () => {
    const approved = stepRows(PLAN, [row(3, 'verdict.received', 'rev', 'changes'), row(9, 'verdict.received', 'rev', 'approve')])
    expect(approved.map((r) => r.verdict)).toEqual(['Approved by Audit', 'Approved by Audit', '', '', 'Approved by Audit'])
    const changes = stepRows(PLAN, [row(3, 'verdict.received', 'rev', 'changes')])
    expect(changes.map((r) => r.verdict)).toEqual(['', '', '', '', 'Audit asked for changes'])
    expect(stepRows(PLAN, []).every((r) => r.verdict === '')).toBe(true)
  })
})

describe('the phases', () => {
  it('a plan with a reviewer reads "The work" then "Finish"', () => {
    expect(phaseGroups(stepRows(PLAN, [])).map((g) => [g.key, g.label, g.rows.map((r) => r.node.id)])).toEqual([
      ['work', 'The work', ['a', 'b', 'c', 'd']],
      ['finish', 'Finish', ['rev']],
    ])
  })

  it('a plan the snapshot cannot tell apart is one group, "Steps"; no step, no group', () => {
    const flat = snap([node('a'), node('b')])
    expect(phaseGroups(stepRows(flat, [])).map((g) => [g.key, g.label, g.rows.length])).toEqual([['steps', 'Steps', 2]])
    expect(phaseGroups([])).toEqual([])
  })
})
