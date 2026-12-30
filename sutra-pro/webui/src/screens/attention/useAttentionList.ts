import { useCallback, useEffect, useMemo, useState } from 'react'
import { askedBefore } from '../../api/attention'
import { fetchResults } from '../../api/results'
import type { Result } from '../../api/results'
import { limitNews } from '../../api/limits'
import { useAttention } from '../../hooks/useAttention'
import type { AttentionState } from '../../hooks/useAttention'
import { useLimits } from '../../hooks/useSettings'
import { keepLetBe, readLetBe } from '../../lib/letBe'
import { askKey, taskKey } from '../../lib/routes'
import { LIMIT_KEY, finishedWork } from './entries'
import type { Entry } from './entries'

const NONE: readonly never[] = []

export interface AttentionList {
  state: AttentionState
  /** Everything was read once: what is not in the lists now is not on Attention any more. */
  complete: boolean
  reload: () => void
  /** ms since the lists were read: added to what each row has waited. */
  elapsedMs: number
  asks: Entry[]
  /** What a team had asked when the app was closed: it waits for you too, and can be answered once the team goes on. */
  cutOff: Entry[]
  headsUp: Entry[]
  finished: Entry[]
  /** What you let be. It is kept in this browser. */
  aside: Entry[]
  setLetBe: (taskId: string, on: boolean) => void
  rereadLimits: () => void
}

/** Everything that stands on Attention, in the order of the list: what waits for an answer (newest first), what waited for one when the app was closed, what you should know, what is finished, and what you put
 *  aside. */
export function useAttentionList(): AttentionList {
  const { state, reload, elapsedMs } = useAttention()
  const limits = useLimits()
  const [results, setResults] = useState<readonly Result[] | null>(null)
  const [letBe, keep] = useState(readLetBe)
  useEffect(() => {
    let alive = true
    fetchResults().then(
      (all) => alive && setResults(all),
      () => alive && setResults(NONE), // the work of the last day is there without them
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
  const lists = useMemo(() => {
    const heads = data?.heads ?? NONE
    const news = limit && limitNews(limit)
    const stopped = heads.filter((h) => h.kind === 'problem').map((row): Entry & { kind: 'stopped' | 'quiet' } => ({ key: taskKey(row.taskId), kind: 'stopped', row }))
    const quiet = heads.filter((h) => h.kind === 'quiet').map((row): Entry => ({ key: taskKey(row.taskId), kind: 'quiet', row }))
    const there = stopped.filter((e) => !letBe.has(e.row.taskId))
    return {
      cutOff: there.filter((e) => askedBefore(e.row)),
      asks: [...(data?.needs ?? NONE)]
        .sort((a, b) => (a.waitingS ?? 0) - (b.waitingS ?? 0))
        .map((item): Entry => ({ key: askKey(item.messageId), kind: 'ask', item })),
      headsUp: [...(news ? [{ key: LIMIT_KEY, kind: 'limit' as const, news }] : []), ...there.filter((e) => !askedBefore(e.row)), ...quiet],
      finished: data ? finishedWork(heads, results ?? NONE).map((done): Entry => ({ key: taskKey(done.taskId), kind: 'finished', done })) : [],
      aside: stopped.filter((e) => letBe.has(e.row.taskId)),
    }
  }, [data, results, letBe, limit])

  const complete = data !== null && results !== null && limits.state.status !== 'loading'
  return { state, complete, reload, elapsedMs, ...lists, setLetBe, rereadLimits: () => void limits.reload() }
}
