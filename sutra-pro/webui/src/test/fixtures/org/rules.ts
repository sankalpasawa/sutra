/** GET /api/departments/{id}/rules as the server returns it (TeamRulesOut), for the tests of the team rules. Test-only. */
import type { TeamRulesOut } from '../../../api/teamRules'

export function teamRulesFixture(deptId: string): TeamRulesOut {
  return {
    dept_id: deptId,
    rules: [
      { tag: 'always', text: 'Keep the hero copy under 12 words.' },
      { tag: 'never', text: 'Promise a launch date we have not agreed.' },
    ],
    declined: [],
    rev: 'abc123def456',
    max_rules: 12,
    max_chars: 2000,
  }
}
