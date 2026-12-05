import { useCallback, useEffect, useState } from 'react'
import { LIVE } from '../api/config'
import { addRule, fetchRules, mapRules, mockRules, removeRule, type TeamRulesView } from '../api/teamRules'

export type RulesState =
  | { status: 'loading' }
  | { status: 'ready'; rules: TeamRulesView }
  | { status: 'error'; message: string }

/** A team's standing rules, for the node drawer's team panel. Served app: GET /api/departments/{id}/rules,
 *  with add/remove wired to the PUT (no model quota). Vite dev / tests: a synchronous mock. */
export function useTeamRules(deptId: string | null): RulesState & { add: (text: string) => void; remove: (index: number) => void; saving: boolean } {
  const [state, setState] = useState<RulesState>(() =>
    LIVE ? { status: 'loading' } : deptId ? { status: 'ready', rules: mapRules(mockRules(deptId)) } : { status: 'loading' },
  )
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!LIVE) {
      setState(deptId ? { status: 'ready', rules: mapRules(mockRules(deptId)) } : { status: 'loading' })
      return
    }
    if (!deptId) {
      setState({ status: 'loading' })
      return
    }
    let alive = true
    setState({ status: 'loading' })
    fetchRules(deptId)
      .then((rules) => alive && setState({ status: 'ready', rules }))
      .catch((err: unknown) => alive && setState({ status: 'error', message: err instanceof Error ? err.message : 'Could not load the rules' }))
    return () => {
      alive = false
    }
  }, [deptId])

  const run = useCallback((p: Promise<TeamRulesView>) => {
    setSaving(true)
    p.then((rules) => setState({ status: 'ready', rules }))
      .catch((err: unknown) => setState({ status: 'error', message: err instanceof Error ? err.message : 'Could not save' }))
      .finally(() => setSaving(false))
  }, [])

  const add = useCallback(
    (text: string) => {
      if (!LIVE) return
      setState((prev) => {
        if (prev.status === 'ready') run(addRule(prev.rules, text))
        return prev
      })
    },
    [run],
  )
  const remove = useCallback(
    (index: number) => {
      if (!LIVE) return
      setState((prev) => {
        if (prev.status === 'ready') run(removeRule(prev.rules, index))
        return prev
      })
    },
    [run],
  )

  return { ...state, add, remove, saving }
}
