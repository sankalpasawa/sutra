import { useCallback, useEffect, useState } from 'react'
import { ApiError } from '../api/client'
import {
  addRuleBody,
  currentFromError,
  errorWords,
  fetchPacks,
  fetchTeamRules,
  packBody,
  removeRuleBody,
  saveTeamRules,
} from '../api/library'
import type { Pack, RulesPayload, TeamRules } from '../api/library'

export type RulesState =
  | { status: 'loading' }
  | { status: 'ready'; rules: TeamRules; packs: Pack[] }
  /** No team is chosen. */
  | { status: 'missing' }
  /** A team is chosen and the server has no rules for it (404). */
  | { status: 'notfound' }
  | { status: 'error' }

/** A team's standing rules and the practice picks (GET /api/departments/{id}/rules + GET /api/packs).
 *  Served app: loading, then ready; no team is 'missing', a 404 for the chosen team is 'notfound', anything else 'error', with nothing shown.
 *  `save(body)` PUTs the whole list and/or the pick and replaces what is shown; a stale-save refusal
 *  shows the server's current list again. */
export function useRules(deptId: string | null): RulesState & {
  reload: () => void
  save: (body: RulesPayload) => Promise<{ ok: boolean; error: string }>
  busy: boolean
} {
  const [state, setState] = useState<RulesState>(() => ({ status: deptId ? 'loading' : 'missing' }))
  const [busy, setBusy] = useState(false)
  const [tick, setTick] = useState(0)

  useEffect(() => {
    if (!deptId) {
      setState({ status: 'missing' })
      return
    }
    let alive = true
    setState((prev) => (prev.status === 'ready' && prev.rules.deptId === deptId ? prev : { status: 'loading' }))
    Promise.all([fetchTeamRules(deptId), fetchPacks()])
      .then(([rules, packs]) => {
        if (alive) setState({ status: 'ready', rules, packs })
      })
      .catch((err: unknown) => {
        if (!alive) return
        setState(err instanceof ApiError && err.status === 404 ? { status: 'notfound' } : { status: 'error' })
      })
    return () => {
      alive = false
    }
  }, [deptId, tick])

  const save = useCallback(
    async (body: RulesPayload): Promise<{ ok: boolean; error: string }> => {
      if (!deptId) return { ok: false, error: 'Pick a team first.' }
      setBusy(true)
      try {
        const rules = await saveTeamRules(deptId, body)
        setState((prev) => (prev.status === 'ready' ? { ...prev, rules } : prev))
        return { ok: true, error: '' }
      } catch (err) {
        const current = currentFromError(err)
        if (current) setState((prev) => (prev.status === 'ready' ? { ...prev, rules: current } : prev))
        return { ok: false, error: errorWords(err) }
      } finally {
        setBusy(false)
      }
    },
    [deptId],
  )

  const reload = useCallback(() => setTick((t) => t + 1), [])
  return { ...state, reload, save, busy }
}

/** The three ready-made PUT bodies, re-exported so a screen builds them without reaching into the api. */
export { addRuleBody, removeRuleBody, packBody }
