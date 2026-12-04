import { useCallback, useEffect, useState } from 'react'
import { ApiError } from '../api/client'
import { LIVE } from '../api/config'
import {
  addRuleBody,
  currentFromError,
  errorWords,
  fetchPacks,
  fetchTeamRules,
  mapPacks,
  mapTeamRules,
  packBody,
  removeRuleBody,
  saveTeamRules,
} from '../api/library'
import type { Pack, RuleTag, RulesPayload, TeamRules } from '../api/library'

export type RulesState =
  | { status: 'loading' }
  | { status: 'ready'; rules: TeamRules; packs: Pack[] }
  | { status: 'missing' }
  | { status: 'error' }

const mockRules = (deptId: string): TeamRules =>
  mapTeamRules({
    dept_id: deptId,
    rules: [
      { tag: 'always', text: 'Keep the brand voice: plain, warm, no hype.' },
      { tag: 'ask', text: 'Ask me first before emailing a client.' },
      { tag: 'never', text: 'Never publish without a human review.' },
    ],
    pack: null,
    declined: [],
    rev: 'mock-rev',
    max_rules: 20,
    max_chars: 300,
  })

const mockPacks = (): Pack[] =>
  mapPacks([
    {
      id: 'money-movement',
      name: 'Money movement',
      use_case: 'Teams that move money or touch payments.',
      fits: 'Payments, payouts, refunds.',
      lines: [{ function: 'audit', tag: 'always', text: 'Record every transfer with who approved it.' }],
    },
    {
      id: 'product-build',
      name: 'Product build',
      use_case: 'Teams that ship software.',
      fits: 'Engineering, product.',
      lines: [{ function: 'adaptation', tag: 'ask', text: 'Ask before changing a public API.' }],
    },
  ])

/** A team's standing rules and the practice picks (GET /api/departments/{id}/rules + GET /api/packs).
 *  Served app: loading, then ready; a 404 is 'missing', anything else 'error', with nothing shown.
 *  `save(body)` PUTs the whole list and/or the pick and replaces what is shown; a stale-save refusal
 *  shows the server's current list again. Vite dev / tests: the mock, synchronously. */
export function useRules(deptId: string | null): RulesState & {
  reload: () => void
  save: (body: RulesPayload) => Promise<{ ok: boolean; error: string }>
  busy: boolean
} {
  const [state, setState] = useState<RulesState>(() =>
    LIVE || !deptId ? { status: deptId ? 'loading' : 'missing' } : { status: 'ready', rules: mockRules(deptId), packs: mockPacks() },
  )
  const [busy, setBusy] = useState(false)
  const [tick, setTick] = useState(0)

  useEffect(() => {
    if (!LIVE) {
      setState(deptId ? { status: 'ready', rules: mockRules(deptId), packs: mockPacks() } : { status: 'missing' })
      return
    }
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
        setState(err instanceof ApiError && err.status === 404 ? { status: 'missing' } : { status: 'error' })
      })
    return () => {
      alive = false
    }
  }, [deptId, tick])

  const save = useCallback(
    async (body: RulesPayload): Promise<{ ok: boolean; error: string }> => {
      if (!deptId) return { ok: false, error: 'Pick a team first.' }
      if (!LIVE) {
        // the mock applies the change locally so the dev UI reacts
        setState((prev) => {
          if (prev.status !== 'ready') return prev
          const next = { ...prev.rules }
          if (body.rules) next.rules = body.rules.map((r) => ({ tag: r.tag as RuleTag, text: r.text }))
          return { ...prev, rules: next }
        })
        return { ok: true, error: '' }
      }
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
