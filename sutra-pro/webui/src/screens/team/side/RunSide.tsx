import type { ReactElement } from 'react'
import { useRun } from '../RunContext'

/** The right column of a run: the chat, or one thing in detail. Nothing when `view.side` is ''. */
export function RunSide(): ReactElement | null {
  const { view } = useRun()
  return view.side === '' ? null : <aside aria-label={view.side} />
}
