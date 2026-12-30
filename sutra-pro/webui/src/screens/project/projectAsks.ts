import type { NeedsYouItem } from '../../api/attention'
import type { ProjectSnapshot, SystemPermissionCardWire } from '../../api/project'
import type { Limit } from '../../components/ask/Deadline'
import { under } from './projectNest'
import { FINAL, clean } from './projectText'
import type { TeamRead } from './useTeams'

/** One thing of a project that waits for you: a team's question, a permission of a step, or something that only you can allow on this computer. */
export interface ProjectAsk {
  key: string
  /** The step it comes from. */
  step: string
  /** The workflow that waits for it, as its circle is called; '' when the record names none. */
  flow: string
  /** What the question card draws; null for a permission of the computer, which has steps to follow instead. */
  item: NeedsYouItem | null
  system: SystemPermissionCardWire | null
  /** Until when a permission waits; undefined for a team's question, which waits for ever. */
  limit?: Limit
}

const item = (kind: NeedsYouItem['kind'], n: number, text: string, options: string[], more: Partial<NeedsYouItem>): NeedsYouItem => ({
  messageId: n, sessionId: '', kind, deptId: null, deptName: '', text, options, askedAt: '', waitingS: null, stale: false, changeId: null, ...more,
})
/** What the server takes as an answer to a permission. */
const ANSWERABLE: readonly string[] = ['allow_once', 'allow_project', 'deny']

/** A permission of the computer holds several steps at once: the first of them stands for all. */
function firstOf(s: ProjectSnapshot, approval: string): string {
  const row = (s.approvals ?? []).find((a) => a.id === approval), held = row?.request?.nodes
  return row?.node_id || (Array.isArray(held) ? clean(held[0]) : '')
}

function limitOf(s: ProjectSnapshot, approval: string, about: string): Limit | undefined {
  const row = (s.approvals ?? []).find((a) => a.id === approval)
  return row?.expires_at ? { about, until: row.expires_at, late: Boolean(row.request?.late) } : undefined
}

/** Everything of a project that waits for you, the teams' questions first. A project that is over asks nothing any more. */
export function asksOf(s: ProjectSnapshot, teams: ReadonlyMap<string, TeamRead>): ProjectAsk[] {
  if (FINAL.includes(s.project.status)) return []
  const { id, title = '' } = s.project
  return [
    ...(s.questions ?? []).map((q): ProjectAsk => ({
      key: `q${q.message_id}`,
      step: q.node_id,
      flow: under(q.node_id, teams.get(q.node_id)?.state?.paused?.workflow ?? ''),
      item: item('question', q.message_id, q.text, (q.options ?? []).map(clean).filter(Boolean).slice(0, 20), { sessionId: clean(q.session_id) }),
      system: null,
    })),
    ...(s.cards ?? []).map((c, i): ProjectAsk => ({
      key: `a${c.approval_id}`,
      step: c.node_id ?? '',
      flow: '',
      // a permission has no message in a chat: its place in the list tells two of them apart
      item: item('node_approval', -1 - i, c.question, c.options.filter((o) => ANSWERABLE.includes(o)), { approval: { projectId: id, title, approvalId: c.approval_id, about: c.kind, item: c.item ?? '', step: '', until: c.expires_at ?? '', late: false } }),
      system: null,
      limit: limitOf(s, c.approval_id, c.kind),
    })),
    ...(s.system_cards ?? []).map((c): ProjectAsk => ({ key: `s${c.approval_id}`, step: firstOf(s, c.approval_id), flow: '', item: null, system: c, limit: limitOf(s, c.approval_id, 'system') })),
  ]
}

/** The project is held, and not by you: a step changed files that nobody gave it, and it goes on with your answer to that. */
export const isHeld = (s: ProjectSnapshot): boolean => s.project.paused === true && (s.cards ?? []).some((c) => c.kind === 'scope_violation')
