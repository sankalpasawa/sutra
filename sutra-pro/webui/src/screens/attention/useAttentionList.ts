import { useCallback, useEffect, useMemo, useState } from 'react'
import { fetchResults } from '../../api/results'
import type { Result } from '../../api/results'
import { needsYouLimitLine } from '../../api/limits'
import { useAttention } from '../../hooks/useAttention'
import type { AttentionState } from '../../hooks/useAttention'
import { useLimits } from '../../hooks/useSettings'
import { LIMIT_KEY, askKey, finishedWork, taskKey } from './entries'
import type { Entry } from './entries'
import { keepLetBe, readLetBe } from './letBe'

const NONE: readonly never[] = []

export interface AttentionList {
  state: AttentionState
  reload: () => void
  /** ms since the lists were read: added to what each row has waited. */
  elapsedMs: number
  asks: Entry[]
  headsUp: Entry[]
  finished: Entry[]
  /** What you let be. It is kept in this browser. */
  aside: Entry[]
  setLetBe: (taskId: string, on: boolean) => void
  rereadLimits: () => void
}

/** Everything that stands on Attention, in the order of the list: what waits for an answer (newest first), what you should know, what is finished, and what you put
 *  aside. */
export function useAttentionList(): AttentionList {
  const { state, reload, elapsedMs } = useAttention()
  const limits = useLimits()
  const [results, setResults] = useState<readonly Result[]>(NONE)
  const [letBe, keep] = useState(readLetBe)
  useEffect(() => {
    let alive = true
    fetchResults().then(
      (all) => alive && setResults(all),
      () => undefined, // the work of the last day is there without them
    )
    return () => {
      alive = false
    }
  }, [])

  const setLetBe = useCallback((taskId: string, on: boolean) => {
    keep((was) => {
      const next = new Set(was)
      if (on) next.add(taskId)
      else next.delete(taskId)
      keepLetBe(next)
      return next
    })
  }, [])

  const data = state.status === 'ready' ? state.data : null
  const limit = limits.state.status === 'ready' ? limits.state.data : null
  const line = needsYouLimitLine(limit)
  const lists = useMemo(() => {
    const heads = data?.heads ?? NONE
    const stopped = heads.filter((h) => h.kind === 'problem').map((row): Entry & { kind: 'stopped' | 'quiet' } => ({ key: taskKey(row.taskId), kind: 'stopped', row }))
    const quiet = heads.filter((h) => h.kind === 'quiet').map((row): Entry => ({ key: taskKey(row.taskId), kind: 'quiet', row }))
    return {
      asks: [...(data?.needs ?? NONE)]
        .sort((a, b) => (a.waitingS ?? 0) - (b.waitingS ?? 0))
        .map((item): Entry => ({ key: askKey(item.messageId), kind: 'ask', item })),
      headsUp: [...(line ? [{ key: LIMIT_KEY, kind: 'limit' as const, line, holding: limit?.guard.holding === true }] : []), ...stopped.filter((e) => !letBe.has(e.row.taskId)), ...quiet],
      finished: data ? finishedWork(heads, results).map((done): Entry => ({ key: taskKey(done.taskId), kind: 'finished', done })) : [],
      aside: stopped.filter((e) => letBe.has(e.row.taskId)),
    }
  }, [data, results, letBe, line, limit])

  return { state, reload, elapsedMs, ...lists, setLetBe, rereadLimits: () => void limits.reload() }
}
