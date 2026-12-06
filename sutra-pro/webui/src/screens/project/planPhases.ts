/* The plan as the owner reads it: steps in phases, each with its id (W-1, W-2, ... in plan order), its mark and what the audit rows say about it.
 * Pure: the snapshot and the project's audit rows in, rows out.
 *
 * Phases come from what the snapshot really carries: a step has a role (a worker does the work, the reviewer is Audit's check at the end) and
 * nothing that says "research" or "design". So there are two groups when the plan has a reviewer, "The work" and "Finish", and one group,
 * "Steps", when it has not. A step's number is its place among the plan's steps (the planner is plumbing and is not one). Audit's word on a
 * step is read from the audit rows only: a send-back (`node.rework`) and the reviewer's last opinion (`verdict.received`); the snapshot holds
 * no score, so none is drawn. */
import type { AuditRow, ProjectNode, ProjectSnapshot } from '../../api/project'
import { ACTIVE, FINAL, clean } from './projectText'

/** ✓ done, ↩ sent back and not handed in again, ? waits on the owner, – left out (it did not finish), • works now, '' not yet. */
export type StepMark = 'done' | 'back' | 'ask' | 'out' | 'live' | 'none'

export const MARK_GLYPH: Record<StepMark, string> = { done: '✓', back: '↩', ask: '?', out: '–', live: '•', none: '' }
export const MARK_WORD: Record<StepMark, string> = {
  done: 'Done',
  back: 'Sent back, not handed in again',
  ask: 'Waits for your answer',
  out: 'Left out: it did not finish',
  live: 'Working now',
  none: 'Not started',
}

export interface StepRow {
  node: ProjectNode
  /** `W-3`: its place in the plan, from 1. */
  id: string
  mark: StepMark
  /** How many times Audit sent it back; 0 for none. */
  sentBack: number
  /** The reviewer's last opinion when it covers this step ("Approved by Audit"); '' when the rows hold none. */
  verdict: string
  /** Audit is looking at it now. */
  checking: boolean
}

export interface PhaseGroup {
  key: 'work' | 'finish' | 'steps'
  label: string
  rows: StepRow[]
}

const VERDICT_WORD: Record<string, string> = { approve: 'Approved by Audit', changes: 'Audit asked for changes', reject: 'Audit did not approve' }

/** The id of the Nth plan step (from 0): W-1, W-2, ... */
export const stepId = (index: number): string => `W-${index + 1}`

export function stepRows(snapshot: ProjectSnapshot, audit: readonly AuditRow[]): StepRow[] {
  const nodes = (snapshot.nodes ?? []).filter((n) => n.role !== 'planner')
  const reviewer = nodes.find((n) => n.role === 'reviewer') ?? null
  const asking = new Set((snapshot.questions ?? []).map((q) => q.node_id))
  const backBy = new Map<string, number>()
  for (const r of audit) if (r.action === 'node.rework' && r.node_id) backBy.set(r.node_id, (backBy.get(r.node_id) ?? 0) + 1)
  const opinions = audit.filter((r) => r.action === 'verdict.received')
  const last = opinions.length ? opinions.reduce((a, b) => (b.seq > a.seq ? b : a)) : null
  const covered = new Set(reviewer?.depends_on ?? [])
  const auditing = reviewer !== null && (ACTIVE.indexOf(reviewer.state) >= 0 || clean(snapshot.project?.status) === 'reviewing')
  return nodes.map((n, i) => {
    const sentBack = backBy.get(n.id) ?? 0
    const state = clean(n.state)
    const mark: StepMark = asking.has(n.id)
      ? 'ask'
      : state === 'done' ? 'done'
      : sentBack > 0 && FINAL.indexOf(state) < 0 ? 'back'
      : state === 'failed' || state === 'cancelled' || state === 'expired' ? 'out'
      : ACTIVE.indexOf(state) >= 0 ? 'live'
      : 'none'
    const word = n.role === 'reviewer' ? (last ? (VERDICT_WORD[clean(last.reason)] ?? '') : '') : last && covered.has(n.id) && clean(last.reason) === 'approve' ? VERDICT_WORD.approve : ''
    return { node: n, id: stepId(i), mark, sentBack, verdict: word, checking: auditing && n.role === 'worker' && covered.has(n.id) && state === 'done' }
  })
}

/** The steps in their phases, empty groups left out. A plan with a reviewer reads "The work" then "Finish"; without one, "Steps". */
export function phaseGroups(rows: readonly StepRow[]): PhaseGroup[] {
  if (!rows.some((r) => r.node.role === 'reviewer')) return rows.length ? [{ key: 'steps', label: 'Steps', rows: [...rows] }] : []
  const work = rows.filter((r) => r.node.role !== 'reviewer')
  const finish = rows.filter((r) => r.node.role === 'reviewer')
  return [
    ...(work.length ? [{ key: 'work' as const, label: 'The work', rows: work }] : []),
    { key: 'finish' as const, label: 'Finish', rows: finish },
  ]
}
