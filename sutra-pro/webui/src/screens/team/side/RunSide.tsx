import { useCallback, useEffect, useRef } from 'react'
import type { KeyboardEvent, ReactElement, ReactNode } from 'react'
import { motion } from 'framer-motion'
import { useRun } from '../RunContext'
import { useWide } from '../run/useWide'
import { useFade } from '../../../motion/transitions'
import { ActivityPanel } from './ActivityPanel'
import { AgentPanel } from './AgentPanel'
import { ChatSide } from './ChatSide'
import { EarlierPanel } from './EarlierPanel'
import { WorkflowPanel } from './WorkflowPanel'
import '../../../styles/run-side.css'

/** The frame of the right column: the chat, or one thing in detail in its place. The cross of a detail and Escape bring back what stood there before, the
 *  open chat or its folded strip, and the focus goes back to what opened it. The focus goes along when one detail follows another too; only a press on the
 *  Map leaves it there, so that the arrow keys go on walking the circles. `children` draws what stands in it. */
export function SideFrame({ children }: { children: (close: () => void, ask: (text: string) => void) => ReactNode }): ReactElement {
  const { view, go, ask: say } = useRun()
  const wide = useWide()
  const detail = view.side !== '' && view.side !== 'chat'

  const fade = useFade(detail ? undefined : view.side || 'folded') // a detail comes in by itself (SidePanel)

  // what a detail stands in for: the chat as it was before it opened
  const home = useRef<'chat' | ''>(detail ? (wide ? 'chat' : '') : (view.side as 'chat' | ''))
  if (!detail) home.current = view.side as 'chat' | ''

  const box = useRef<HTMLDivElement>(null)
  const opener = useRef<HTMLElement | null>(null)
  const subject = detail ? `${view.side} ${view.of}` : ''
  const shown = useRef(subject)
  const from = useRef<'keys' | 'column' | 'map' | 'page'>('keys')
  useEffect(() => {
    const key = (): void => void (from.current = 'keys')
    const press = (e: PointerEvent): void => {
      const at = e.target as Element
      from.current = box.current?.contains(at) ? 'column' : at.closest?.('.rm') ? 'map' : 'page'
    }
    window.addEventListener('keydown', key, true)
    window.addEventListener('pointerdown', press, true)
    return () => {
      window.removeEventListener('keydown', key, true)
      window.removeEventListener('pointerdown', press, true)
    }
  }, [])
  useEffect(() => {
    const before = shown.current
    shown.current = subject
    if (subject === before) return
    const had = document.activeElement
    if (subject) {
      if (box.current?.contains(had)) return // what was pressed is still there: a tab of the panel
      if (had instanceof HTMLElement && had !== document.body) opener.current = had
      else if (!before) opener.current = null
      if (from.current === 'keys' || from.current === 'column' || (!before && from.current === 'page')) box.current?.focus({ preventScroll: true })
    } else {
      const back = opener.current
      opener.current = null
      if (back && document.contains(back)) back.focus({ preventScroll: true })
    }
  }, [subject])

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
    <motion.div animate={fade} className="rs" ref={box} tabIndex={-1} onKeyDown={onKeyDown}>
      {children(close, ask)}
    </motion.div>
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
