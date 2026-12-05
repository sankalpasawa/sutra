/** GET /api/departments/{id}/rules as the server returns it (TeamRulesOut), for the tests of the team rules. Test-only. */
import type { TeamRulesOut } from '../../../api/teamRules'

export function teamRulesFixture(deptId: string): TeamRulesOut {
  return {
    dept_id: deptId,
    rules: [
      { tag: 'custom', text: 'Keep the hero copy under 12 words.' },
      { tag: 'custom', text: 'Never promise a launch date we have not agreed.' },
    ],
    pack: { id: 'money-movement', name: 'Money movement', use_case: 'payments', fits: 'teams that move money', lines: [] },
    declined: [],
    rev: 'abc123def456',
    max_rules: 12,
    max_chars: 2000,
  }
}
