import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { askedBefore, fetchHeadsUp, fetchNeedsYou } from '../api/attention'
import type { HeadsUpRow, NeedsYouItem } from '../api/attention'
import { readLetBe, watchLetBe } from '../lib/letBe'
import { createFeed } from './feed'

/** What waits for the owner (needs) and what happened to the teams lately (heads). */
export interface AttentionData {
  needs: readonly NeedsYouItem[]
  heads: readonly HeadsUpRow[]
}

export type AttentionState = { status: 'loading' } | { status: 'ready'; data: AttentionData } | { status: 'error'; error: unknown }

export interface UseAttention {
  state: AttentionState
  /** Re-read both lists (after an answer, or on "Try again"). */
  reload: () => void
  /** ms since the last successful read, ticking every 30 s: added to what each row has waited, so the words go on between two reads. */
  elapsedMs: number
}

/** The frames that can add or settle a row of either list. */
const EVENTS = ['needs_you.changed', 'task.updated', 'chat.message', 'chat.choice', 'chat.archived', 'chart.approval', 'project.updated', 'node.updated']

/** The open questions: one list for Attention, the sidebar, the teams and the chats. */
export const needsFeed = createFeed<NeedsYouItem>({ read: fetchNeedsYou, events: EVENTS })
const headsFeed = createFeed<HeadsUpRow>({ read: fetchHeadsUp, events: EVENTS })

const reload = (): void => {
  needsFeed.reload()
  headsFeed.reload()
}

/** An answer was taken: the question leaves every list and every number at once, before the next read says the same. */
export function tellAnswered(messageId: number): void {
  needsFeed.drop((i) => i.messageId === messageId)
  headsFeed.reload()
}
/** A run that had stopped was started again: its row leaves at once. */
export const tellStarted = (taskId: string): void => headsFeed.drop((h) => h.taskId === taskId)

/** The questions that the closed app cut off, without the ones that were put aside. */
function useAskedBefore(): number {
  const { rows } = headsFeed.use()
  return useSyncExternalStore(watchLetBe, () => {
    const letBe = readLetBe()
    return rows.filter((r) => askedBefore(r) && !letBe.has(r.taskId)).length
  })
}

/** How many questions and approvals wait, for the sidebar, the title of the window and the pages: one list, so they never say two numbers. 0 until the
 *  first read ends. */
export function useNeedsYouCount(): number {
  const open = needsFeed.use().rows.length
  return open + useAskedBefore()
}

/** What Attention shows and the notices tell. It says that it failed, and never shows a made-up row; it stands without what happened lately when only
 *  that cannot be read. */
export function useAttention(): UseAttention {
  const needs = needsFeed.use()
  const heads = headsFeed.use()
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30000)
    return () => clearInterval(id)
  }, [])
  const state = useMemo<AttentionState>(() => {
    if (needs.status === 'error') return { status: 'error', error: needs.error }
    if (needs.status === 'loading' || heads.status === 'loading') return { status: 'loading' }
    return { status: 'ready', data: { needs: needs.rows, heads: heads.rows } }
  }, [needs, heads])
  return { state, reload: useCallback(reload, []), elapsedMs: needs.at > 0 ? Math.max(0, now - needs.at) : 0 }
}
