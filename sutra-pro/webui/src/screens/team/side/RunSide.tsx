import { useCallback, useEffect, useRef } from 'react'
import type { KeyboardEvent, ReactElement, ReactNode } from 'react'
import { useRun } from '../RunContext'
import { useWide } from '../run/useWide'
import { ActivityPanel } from './ActivityPanel'
import { AgentPanel } from './AgentPanel'
import { ChatSide } from './ChatSide'
import { EarlierPanel } from './EarlierPanel'
import { WorkflowPanel } from './WorkflowPanel'
import '../../../styles/run-side.css'

/** The frame of the right column: the chat, or one thing in detail in its place. The cross of a detail and Escape bring back what stood there before, the
 *  open chat or its folded strip, and the focus goes back to what opened it. `children` draws what stands in it. */
export function SideFrame({ children }: { children: (close: () => void, ask: (text: string) => void) => ReactNode }): ReactElement {
  const { view, go, ask: say } = useRun()
  const wide = useWide()
  const detail = view.side !== '' && view.side !== 'chat'

  // what a detail stands in for: the chat as it was before it opened
  const home = useRef<'chat' | ''>(detail ? (wide ? 'chat' : '') : (view.side as 'chat' | ''))
  if (!detail) home.current = view.side as 'chat' | ''

  const box = useRef<HTMLDivElement>(null)
  const opener = useRef<HTMLElement | null>(null)
  const shown = useRef(detail)
  useEffect(() => {
    if (detail && !shown.current) {
      const had = document.activeElement
      opener.current = had instanceof HTMLElement && had !== document.body ? had : null
      box.current?.focus({ preventScroll: true })
    } else if (!detail && shown.current) {
      const back = opener.current
      opener.current = null
      if (back && document.contains(back)) back.focus({ preventScroll: true })
    }
    shown.current = detail
  }, [detail])

  const close = useCallback(() => go({ side: home.current, of: '' }), [go])
  const ask = useCallback(
    (text: string) => {
      opener.current = null
      say(text)
    },
    [say],
  )
  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.key !== 'Escape' || !detail || e.defaultPrevented) return
    e.stopPropagation()
    close()
  }

  return (
    <div className="rs" ref={box} tabIndex={-1} onKeyDown={onKeyDown}>
      {children(close, ask)}
    </div>
  )
}

/** The right column of a run. */
export function RunSide(): ReactElement {
  const { view, go, asked } = useRun()
  return (
    <SideFrame>
      {(close, ask) =>
        view.side === 'activity' || view.side === 'decisions' ? (
          <ActivityPanel onClose={close} onAsk={ask} />
        ) : view.side === 'earlier' ? (
          <EarlierPanel onClose={close} />
        ) : view.side === 'workflow' ? (
          <WorkflowPanel onClose={close} onAsk={ask} />
        ) : view.side === 'agent' ? (
          <AgentPanel onClose={close} />
        ) : (
          <ChatSide seed={asked} folded={view.side === ''} onFold={(folded) => go({ side: folded ? '' : 'chat', of: '' })} />
        )
      }
    </SideFrame>
  )
}
