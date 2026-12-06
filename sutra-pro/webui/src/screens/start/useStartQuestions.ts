import { useCallback, useEffect, useMemo, useState } from 'react'
import { useAttention } from '../../hooks/useAttention'
import type { UseAttention } from '../../hooks/useAttention'
import type { NeedsYouItem } from '../../api/attention'
import { HIDDEN_QUESTIONS_KEY, readIds, writeIds } from '../../lib/startPrefs'

/** How many open questions the tray lists once it is opened. */
export const TRAY_ROWS = 3

export interface StartQuestions {
  status: UseAttention['state']['status']
  /** Every question that waits on the owner (GET /api/needs-you), hidden or not. */
  total: number
  /** The ones not hidden from Home, oldest wait first as the server sends them. */
  visible: NeedsYouItem[]
  reload: () => void
  elapsedMs: number
  /** Hide one from Home (it stays in Attention); `undo` brings back the last one hidden. */
  hide: (messageId: number) => void
  undo: () => void
  /** The message id just hidden, for the toast; null once undone or dismissed. */
  lastHidden: number | null
  dismissToast: () => void
}

/** The open questions the Start page shows: the same list Attention answers from (useAttention with no heads-up feed), less the ones the owner
 *  hid from Home. Hiding is this browser's memory only (lib/startPrefs.ts): nothing is sent, the question stays open and in Attention. A hidden id
 *  whose question is no longer open is forgotten once the list has been read. */
export function useStartQuestions(): StartQuestions {
  const { state, reload, elapsedMs } = useAttention({ heads: false })
  const [hidden, setHidden] = useState<string[]>(() => readIds(HIDDEN_QUESTIONS_KEY))
  const [lastHidden, setLast] = useState<number | null>(null)
  const needs = useMemo(() => (state.status === 'ready' ? state.data.needs : []), [state])

  useEffect(() => {
    if (state.status !== 'ready') return
    const open = new Set(needs.map((n) => String(n.messageId)))
    setHidden((prev) => {
      const kept = prev.filter((id) => open.has(id))
      if (kept.length === prev.length) return prev
      writeIds(HIDDEN_QUESTIONS_KEY, kept)
      return kept
    })
  }, [state, needs])

  const hide = useCallback((messageId: number): void => {
    setHidden((prev) => {
      const id = String(messageId)
      if (prev.includes(id)) return prev
      const next = [...prev, id]
      writeIds(HIDDEN_QUESTIONS_KEY, next)
      return next
    })
    setLast(messageId)
  }, [])

  const undo = useCallback((): void => {
    if (lastHidden === null) return
    setHidden((prev) => {
      const next = prev.filter((id) => id !== String(lastHidden))
      writeIds(HIDDEN_QUESTIONS_KEY, next)
      return next
    })
    setLast(null)
  }, [lastHidden])

  const dismissToast = useCallback((): void => setLast(null), [])

  const visible = useMemo(() => needs.filter((n) => !hidden.includes(String(n.messageId))), [needs, hidden])
  return { status: state.status, total: needs.length, visible, reload, elapsedMs, hide, undo, lastHidden, dismissToast }
}
