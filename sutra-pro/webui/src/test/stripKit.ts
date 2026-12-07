/** The two reads the project page's five-agent strip makes on The work tab, as the server answers them: the team's agent rows
 *  (`GET /api/teams/{dept}/agents`, sutra_app/orchestrator/agent_sessions.py `team_agents`) and the run's state
 *  (`GET /api/state?dept=&since=0`, sutra_app/engine/views.py `state`). Test-only: never import this from production source. */
import type { TeamAgent } from '../api/chat'
import type { RouteTable } from './liveHarness'

export const FUNCTIONS = ['identity', 'adaptation', 'priority', 'coordination', 'audit'] as const

export function fnRow(agent: string, over: Partial<TeamAgent> = {}): TeamAgent {
  return {
    agent,
    label: agent.charAt(0).toUpperCase() + agent.slice(1),
    kind: 'function',
    title: '',
    session_id: `cs_${agent}`,
    node_id: `n_${agent}`,
    run_id: 'run_1',
    task_id: 'tsk_1',
    state: 'idle',
    live: false,
    status: 'active',
    own: null,
    effective: { provider: 'claude', model: 'sonnet', effort: 'high' },
    usage: { calls: 0, usd: 0, tokens_in: 0, tokens_out: 0, by_purpose: {} },
    last_at: null,
    ...over,
  }
}

/** The five function rows of a team whose run has not said anything yet. */
export const FIVE: TeamAgent[] = FUNCTIONS.map((f) => fnRow(f))

/** A run's state with nothing said and nobody working: what a strip reads the first moment a team has a run. */
export const QUIET_STATE = { status: 'idle', outcome: '', paused: null, chat: [], total: 0, live: {}, run_id: 'run_1', dept_id: 'pulse' }

/** The strip's two reads for a team, exact keys. Spread it into a route table, then override what a test is about. */
export function stripRoutes(dept: string, agents: TeamAgent[] = FIVE, state: object = QUIET_STATE): RouteTable {
  return {
    [`GET /api/teams/${dept}/agents`]: agents,
    [`GET /api/state?dept=${dept}&since=0`]: state,
  }
}
