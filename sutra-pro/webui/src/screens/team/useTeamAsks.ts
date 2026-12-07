import { useCallback, useEffect, useState } from 'react'
import { subscribeEvents } from '../../api/events'
import { fetchNeedsYou } from '../../api/attention'
import type { NeedsYouItem } from '../../api/attention'

/** The stream frames that can add or remove a question of this team. */
const ASK_EVENTS: ReadonlySet<string> = new Set(['needs_you.changed', 'chat.message', 'server.resync'])
const ASK_TOPICS = ['needs_you', 'chat', 'server']

export interface TeamAskList {
  items: NeedsYouItem[]
  /** Read the list again now (after an answer). */
  reload: () => void
}

/** What waits on the owner from one team: the `GET /api/needs-you` rows whose `dept_id` is this team, read again on the stream
 *  frames above. The page reads it ONCE and gives it to everything that shows a question: the status sentence, Asha's line in the
 *  crew, and the question cards in her chat. A failed refresh keeps what is shown. */
export function useTeamAsks(deptId: string): TeamAskList {
  const [items, setItems] = useState<NeedsYouItem[]>([])
  const [tick, setTick] = useState(0)
  const reload = useCallback(() => setTick((t) => t + 1), [])

  useEffect(() => {
    let alive = true
    fetchNeedsYou()
      .then((rows) => alive && setItems(rows.filter((r) => r.deptId === deptId)))
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [deptId, tick])

  useEffect(
    () =>
      subscribeEvents((e) => {
        if (ASK_EVENTS.has(e.type)) reload()
      }, ASK_TOPICS),
    [reload],
  )
  return { items, reload }
}
