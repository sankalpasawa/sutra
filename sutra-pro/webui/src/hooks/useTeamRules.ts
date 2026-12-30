import { useCallback, useEffect, useRef, useState } from 'react'
import { fetchRules, putRules } from '../api/teamRules'
import type { RuleOut, TeamRulesView } from '../api/teamRules'

const words = (err: unknown): string => (err instanceof Error && err.message ? err.message : 'That did not work. Try again.')

export interface TeamRulesState {
  /** What the team keeps; null until it was read. */
  rules: TeamRulesView | null
  /** Why the reading or the last save did not work; ''. */
  problem: string
  saving: boolean
  /** Saves the list as `change` makes it, and says whether it was kept. */
  save: (change: (rules: RuleOut[]) => RuleOut[]) => Promise<boolean>
  reload: () => void
}

/** A team's standing rules (GET and PUT /api/departments/{id}/rules, no model quota). A save that is refused leaves the list as it is; one that was refused
 *  because the list was changed elsewhere since is made once more, to the list as it is now. */
export function useTeamRules(deptId: string): TeamRulesState {
  const [rules, setRules] = useState<TeamRulesView | null>(null)
  const [problem, setProblem] = useState('')
  const [saving, setSaving] = useState(false)
  const held = useRef(rules)
  held.current = rules
  const reload = useCallback((): void => {
    setProblem('')
    fetchRules(deptId).then(setRules, (err: unknown) => setProblem(words(err)))
  }, [deptId])
  useEffect(reload, [reload])

  const save = useCallback(
    async (change: (rules: RuleOut[]) => RuleOut[]): Promise<boolean> => {
      const was = held.current
      if (!was) return false
      setSaving(true)
      setProblem('')
      try {
        try {
          setRules(await putRules(deptId, change(was.rules), was.rev))
        } catch (refused) {
          const now = await fetchRules(deptId)
          setRules(now)
          if (now.rev === was.rev) throw refused
          setRules(await putRules(deptId, change(now.rules), now.rev))
        }
        return true
      } catch (err) {
        setProblem(words(err))
        return false
      } finally {
        setSaving(false)
      }
    },
    [deptId],
  )
  return { rules, problem, saving, save, reload }
}
