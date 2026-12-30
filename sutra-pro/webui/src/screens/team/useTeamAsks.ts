import { useMemo } from 'react'
import type { NeedsYouItem } from '../../api/attention'
import { needsFeed } from '../../hooks/useAttention'

export interface TeamAskList {
  items: NeedsYouItem[]
  /** Read the list again now (after an answer). */
  reload: () => void
}

/** What waits on the owner from one team: its rows of the one list of open questions. The page asks ONCE and gives it to everything that shows a question. */
export function useTeamAsks(deptId: string): TeamAskList {
  const { rows } = needsFeed.use()
  return useMemo(() => ({ items: rows.filter((r) => r.deptId === deptId), reload: needsFeed.reload }), [rows, deptId])
}
