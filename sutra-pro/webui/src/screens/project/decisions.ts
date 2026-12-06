/** "Decisions so far": only the moments of a project that changed it, drawn from its audit rows (`GET /api/projects/{id}/audit`).
 *
 *  A row counts when its `action` is one of MOMENTS below: the plan written or refused, a question asked of the owner and its
 *  answer (the owner's, or Decide for me's), the owner's no, a pause, a continue, a stop, the end, Decide for me turned on, a step
 *  sent back, the reviewer's opinion, a limit reached (the project's dollars, month or time) and a step that changed files that were not
 *  its own. Every other row (a step started, a tool used, a grant, a heartbeat) is how the project was made, not a change to it, and stays
 *  on the "How it was made" tab. The audit has no row for "funded" or "budget raised": the owner's budget is set when the project is
 *  asked for, and a raise is a chat answer, so neither is invented here. Pure; newest first. */
import type { AuditRow, ProjectNode } from '../../api/project'
import { nodeName } from '../../api/project'
import { ACTION_WORDS, clean, clock, reasonWords, word } from './projectText'
import type { ProjectRow } from '../../api/project'

/** The audit actions that are moments, each with the words it is drawn as when the generic word of the action is not it. */
export const MOMENTS: Readonly<Record<string, string>> = {
  'project.created': 'The project was started',
  'plan.accepted': 'The plan was written',
  'plan.refused': 'The plan was refused',
  'gate.asked': 'Asked you',
  'system.asked': 'Asked about your computer',
  'gate.decided': 'A question was answered',
  'approval.denied': 'You said no',
  'project.paused': 'The project was paused',
  'project.resumed': 'The project was continued',
  'project.stopped': 'The project was stopped',
  'project.ended': 'The project finished',
  'project.decide_for_me': 'Decide for me was turned on',
  'node.rework': 'A step was sent back',
  'verdict.received': 'The reviewer gave its opinion',
  'review.loop_cap': 'The reviewer was not asked again',
  'trigger.project_usd': 'The project spent more than you set',
  'trigger.project_month': 'Your monthly limit was reached',
  'trigger.project_wall': 'The project ran too long',
  'scope.violation': 'A step changed files that were not its own',
}

export interface DecisionRow {
  seq: number
  /** "09:41", or '' for a time that cannot be read. */
  time: string
  /** Who: "You", "Sutra", "The reviewer" or the name of the step. */
  who: string
  /** The letter in the badge. */
  letter: string
  /** What happened, in the owner's words. */
  text: string
}

/** Who did it: the owner's rows are "You"; a gate answered by Decide for me is "Sutra"; the reviewer's own opinion is "The reviewer";
 *  a row of a step is the step's name; the conductor, the gatekeeper and the system are "Sutra". */
function whoOf(row: AuditRow, names: Map<string, string>): string {
  const actor = clean(row.actor)
  if (actor === 'owner' || actor === 'user') return 'You'
  if (row.action === 'gate.decided' && clean(row.reason).startsWith('decided_by owner')) return 'You'
  if (row.action === 'verdict.received' || row.action === 'review.loop_cap') return 'The reviewer'
  const node = clean(row.node_id)
  if (node && names.has(node) && actor === 'node') return names.get(node) as string
  return 'Sutra'
}

export function decisionRows(audit: AuditRow[] | undefined, nodes: ProjectNode[] | undefined, project: ProjectRow | null): DecisionRow[] {
  const names = new Map((nodes ?? []).map((n) => [n.id, nodeName(n)] as [string, string]))
  const out: DecisionRow[] = []
  for (const row of Array.isArray(audit) ? audit : []) {
    if (!row || typeof row !== 'object' || !Object.prototype.hasOwnProperty.call(MOMENTS, row.action)) continue
    const detail = reasonWords(row, project)
    const label = word(MOMENTS, row.action, word(ACTION_WORDS, row.action, 'Something happened'))
    const who = whoOf(row, names)
    out.push({ seq: row.seq, time: clock(row.at), who, letter: who.replace(/^The /, '').charAt(0).toUpperCase(), text: detail ? `${label}: ${detail}` : label })
  }
  return out.reverse()
}
