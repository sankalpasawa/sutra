/** GET /api/departments + GET /api/needs-you as the server returns them (DepartmentOut / NeedsYouOut), for the tests of the
 *  team list and the Agent Org cards. Test-only: never import this from production source. */
import type { DepartmentWire, NeedsYouWire } from '../../api/orgTeams'

export const DEPARTMENTS_FIXTURE: DepartmentWire[] = [
  {
    id: 'growth',
    name: 'Growth',
    purpose: 'Bring Sutra Pro to the people who need it',
    node_status: 'running',
    functions: [
      { id: 'growth.identity', fn: 'identity', status: 'done_unchecked' },
      { id: 'growth.adaptation', fn: 'adaptation', status: 'idle' },
      { id: 'growth.priority', fn: 'priority', status: 'running' },
      { id: 'growth.coordination', fn: 'coordination', status: 'waiting' },
      { id: 'growth.audit', fn: 'audit', status: 'waiting_on_you' },
    ],
  },
  { id: 'ops', name: 'Operations', purpose: 'Keep the lights on', node_status: 'idle', last_status: 'done', functions: [] },
]
export const NEEDS_FIXTURE: NeedsYouWire[] = [{ dept_id: 'growth' }]
