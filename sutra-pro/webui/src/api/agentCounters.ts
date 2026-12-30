/** What the function agents did, as counts the server reads back from the run's own files (D578). Reads only.
 *
 *    GET /api/agent-counters?dept=[&run=]     sutra_app/engine/api/agent_counters.py -> engine/agent_counters.py
 *        {identity: {charter_items, questions, conflicts_decided}, adaptation: {workflows_planned, fixes_proposed, assumptions}, audit: {rounds, sent_back}}
 *
 *  Priority and Coordination have none: their numbers (the budget and what was spent, the steps running, done and waiting) are drawn from the plan's own
 *  rows. A count the run's files do not hold is null and nothing is drawn for it (D550): never 0 for "unknown". A team with no run is a valid body of nulls. */
import { api } from './client'

const enc = encodeURIComponent
const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)
/** A count is a whole number of 0 or more and nothing else; anything else is not a count. */
const count = (v: unknown): number | null => (typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : null)

export interface AgentCounters {
  identity: { charterItems: number | null; questions: number | null; conflictsDecided: number | null }
  adaptation: { workflowsPlanned: number | null; fixesProposed: number | null; assumptions: number | null }
  /** `rounds`: how often the Reviewer judged the work of this run, without what it took over from an earlier one. */
  audit: { rounds: number | null; sentBack: number | null }
}

/** The body, read as typed counts. A field the server did not send is null. Pure. */
export function mapAgentCounters(raw: unknown): AgentCounters {
  const r = isObj(raw) ? raw : {}
  const id = isObj(r.identity) ? r.identity : {}
  const ad = isObj(r.adaptation) ? r.adaptation : {}
  const au = isObj(r.audit) ? r.audit : {}
  return {
    identity: { charterItems: count(id.charter_items), questions: count(id.questions), conflictsDecided: count(id.conflicts_decided) },
    adaptation: { workflowsPlanned: count(ad.workflows_planned), fixesProposed: count(ad.fixes_proposed), assumptions: count(ad.assumptions) },
    audit: { rounds: count(au.rounds), sentBack: count(au.sent_back) },
  }
}

/** GET /api/agent-counters?dept=[&run=]: the counts of the team's run (the current one without `run`). A refusal throws. */
export async function fetchAgentCounters(dept: string, run?: string): Promise<AgentCounters> {
  return mapAgentCounters(await api.get<unknown>(`/api/agent-counters?dept=${enc(dept)}${run ? `&run=${enc(run)}` : ''}`))
}
