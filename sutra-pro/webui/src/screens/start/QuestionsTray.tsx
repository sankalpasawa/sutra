import type { ReactElement } from 'react'
import { useEffect } from 'react'
import { Link } from 'react-router-dom'
import { Disclosure } from '../../components/ui/Disclosure'
import { NeedsCard } from '../../components/attention/NeedsCard'
import { useNeedsAnswers } from '../../hooks/useNeedsAnswers'
import { TRAY_ROWS, useStartQuestions } from './useStartQuestions'
import '../../styles/start-tray.css'

/** How long the "Hidden from Home" note stays before it goes by itself. */
export const TOAST_MS = 8000

/** The words of the header: "3 questions wait for you". */
export const waitingWords = (n: number): string => (n === 1 ? '1 question waits for you' : `${n} questions wait for you`)

/** "N questions wait" for the Calm page: one line, a link to Attention where they are answered. */
export const waitLine = (n: number): string => (n === 1 ? '1 question waits' : `${n} questions wait`)

/** The note after a question is hidden, with the way back (deck 02/05 "Hidden from Home. You'll still find it in Attention. Undo"). */
function UndoToast({ onUndo, onDone }: { onUndo: () => void; onDone: () => void }): ReactElement {
  useEffect(() => {
    const t = setTimeout(onDone, TOAST_MS)
    return () => clearTimeout(t)
  }, [onDone])
  return (
    <div className="stq-toast" role="status">
      <span>Hidden from Home. You will still find it in Attention.</span>
      <button type="button" className="stq-undo" onClick={onUndo}>
        Undo
      </button>
    </div>
  )
}

/** The owner's open questions on the Start page.
 *
 *  `tray` (Combined, Asha): a Disclosure that starts CLOSED, "N questions wait for you". Opened it lists the first three, each the one needs-you
 *  card Attention draws (components/attention/NeedsCard.tsx: the project, how long it waited, the question clamped with Show more, the option
 *  buttons or a text box) answered by the same code (hooks/useNeedsAnswers.ts), with "Hide" under it, and "See all N in Attention".
 *  `line` (Calm): just "N questions wait", a link to Attention.
 *  Nothing is drawn while there is no question to show. The questions are the live GET /api/needs-you list, never a sample. */
export function QuestionsTray({ variant }: { variant: 'tray' | 'line' }): ReactElement | null {
  const q = useStartQuestions()
  const { cardProps } = useNeedsAnswers(q.reload)
  const n = q.visible.length

  const toast = q.lastHidden !== null ? <UndoToast onUndo={q.undo} onDone={q.dismissToast} /> : null
  if (n === 0) return toast

  if (variant === 'line') {
    return (
      <>
        <Link to="/attention" className="stq-line">
          {waitLine(n)}
        </Link>
        {toast}
      </>
    )
  }

  return (
    <section className="stq" aria-label="Questions waiting for you">
      <Disclosure title={waitingWords(n)}>
        <ul className="stq-list">
          {q.visible.slice(0, TRAY_ROWS).map((item) => (
            <li key={item.messageId} className="stq-item">
              <NeedsCard item={item} elapsedMs={q.elapsedMs} {...cardProps(item)} />
              <div className="stq-acts">
                <button type="button" className="stq-hide" onClick={() => q.hide(item.messageId)}>
                  Hide
                </button>
              </div>
            </li>
          ))}
        </ul>
        <Link to="/attention" className="stq-all">
          See all {q.total} in Attention
        </Link>
      </Disclosure>
      {toast}
    </section>
  )
}
