/* What the five function cards say, worked out from rows the page already has: the team's agent rows (GET /api/teams/{dept}/agents), the run's
 * story (GET /api/state: the chat, who works now, whether it is paused on a question) and the project's audit rows (a step sent back). Pure:
 * rows in, words out. A word the rows do not support is not said: no row, no line. */
import type { TeamAgent } from '../../api/chat'
import type { Story } from '../../api/agentStory'
import { nodeName, type AuditRow, type ProjectSnapshot } from '../../api/project'
import { fmtCost, fmtCount, fmtStarted } from '../../components/session/format'
import { FUNCTION_COPY, FUNCTION_ORDER, type FunctionKey } from './agentCopy'
import { ACTIVE, FINAL, clean } from './projectText'

export type FnState = 'done' | 'working' | 'waiting' | 'needs' | 'back'

export const FN_STATE_WORD: Record<FnState, string> = {
  done: 'Done',
  working: 'Working',
  waiting: 'Waiting',
  needs: 'Needs you',
  back: 'Sent back',
}

/** The newest time the owner's audit rows recorded Audit sending a step back, and where that step stands now. */
export interface Rework {
  node: string
  name: string
  /** How many times Audit sent THIS step back. */
  times: number
  /** The step's state now (NODE_STATES) and its attempt. */
  state: string
  attempt: number
}

/** The step Audit sent back most recently (the `node.rework` audit row with the highest seq), or null when no row records a send-back. */
export function reworkOf(snapshot: ProjectSnapshot, audit: readonly AuditRow[]): Rework | null {
  const rows = audit.filter((r) => r.action === 'node.rework' && r.node_id)
  if (rows.length === 0) return null
  const last = rows.reduce((a, b) => (b.seq > a.seq ? b : a))
  const node = (snapshot.nodes ?? []).find((n) => n.id === last.node_id)
  if (!node) return null
  return {
    node: node.id,
    name: nodeName(node),
    times: rows.filter((r) => r.node_id === node.id).length,
    state: clean(node.state),
    attempt: Number.isFinite(node.attempt) ? (node.attempt as number) : 1,
  }
}

/** Audit's send-back is still open: the step has not been handed in again. */
export const reworkOpen = (r: Rework | null): boolean => r !== null && FINAL.indexOf(r.state) < 0 && r.state !== 'done'

/** "Audit sent Build the digest back. It is being redone (try 2)." Only said for a send-back the audit rows record. */
export function reworkNote(r: Rework): string {
  const where = ACTIVE.indexOf(r.state) >= 0 ? 'It is being redone' : r.state === 'done' ? 'It was redone and handed in again' : 'It waits to be redone'
  return `Audit sent ${r.name} back${r.times > 1 ? ` (${r.times} times)` : ''}. ${where}${r.attempt > 1 ? ` (try ${r.attempt})` : ''}.`
}

export interface FunctionCard {
  key: FunctionKey
  name: string
  role: string
  state: FnState
  word: string
  /** What the agent said last, in its own words; or the tool it is using now; '' when the run holds nothing of it. */
  line: string
  /** The agent's row (its session): null while the team has no run, so no session to open. */
  agent: TeamAgent | null
}

const oneLine = (s: string): string => s.replace(/\s+/g, ' ').trim()

/** The five cards, always in the same order. State, first match wins: Audit with a send-back that is still open is Sent back; the agent that holds
 *  a paused question (Identity) is Needs you; a live row or a name in the run's `live` is Working; a run that ended with Done is Done; anything
 *  else is Waiting. */
export function functionCards(agents: readonly TeamAgent[], story: Story | null, rework: Rework | null): FunctionCard[] {
  return FUNCTION_ORDER.map((key) => {
    const agent = agents.find((a) => a.kind === 'function' && a.agent === key) ?? null
    const rows = (story?.rows ?? []).filter((r) => r.who === key)
    const last = rows.length ? rows[rows.length - 1] : null
    const tool = story?.live.find((l) => l.key === key) ?? null
    const working = agent?.live === true || tool !== null
    const ended = story !== null && story.status !== 'running' && /^Done/.test(story.outcome)
    const state: FnState =
      key === 'audit' && reworkOpen(rework)
        ? 'back'
        : story?.paused === true && last?.pause === true
          ? 'needs'
          : working
            ? 'working'
            : ended
              ? 'done'
              : 'waiting'
    const line = last ? oneLine(last.text) : tool && tool.tool ? `Using ${tool.tool}` : ''
    return { key, name: FUNCTION_COPY[key].name, role: FUNCTION_COPY[key].role, state, word: FN_STATE_WORD[state], line, agent }
  })
}

/** The facts the rows give about one agent, label and value, none made up: calls and spend are the ledger's, the time is the row's. */
export function agentFacts(a: TeamAgent): Array<[string, string]> {
  const u = a.usage
  const out: Array<[string, string]> = []
  if (u && typeof u.calls === 'number') out.push(['Calls', fmtCount(u.calls)])
  if (u && typeof u.usd === 'number') out.push(['Spend', fmtCost(u.usd)])
  const when = fmtStarted(a.last_at)
  if (when) out.push(['Last active', when])
  return out
}
