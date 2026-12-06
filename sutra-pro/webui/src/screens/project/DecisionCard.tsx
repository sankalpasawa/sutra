import { useState } from 'react'
import type { FormEvent, ReactElement, ReactNode } from 'react'
import { ClampText } from '../../components/ui/ClampText'
import { decisionOption } from './decisionOptions'
import './decision-card.css'

/** What the card's last answer did: nothing yet, on its way, sent, or refused (with the words to show). */
export type CardAnswer = { status: 'idle' } | { status: 'pending' } | { status: 'done' } | { status: 'error'; message: string }

/** The question a person or a step asks the owner, as a card: "<NAME> NEEDS YOU", the question, an optional line under it, each option as
 *  a button (the engine's recommended one highlighted, a line of what it does when the wire says so), a box for the owner's own words,
 *  and "Answer later", which folds the card to one line and sends nothing. Pure presentation: the page that holds the question posts the
 *  answer (`onPick` gets the index of the option, `onOwn` the typed words), through the route that question already has. */
export function DecisionCard({
  who,
  tag,
  question,
  summary,
  options,
  answer,
  disabled = false,
  onPick,
  onOwn,
  later = true,
  messageId,
  children,
}: {
  who: string
  /** A small label before the name: "Quick question", "Needs your OK". */
  tag?: string
  question: string
  /** One line under the question (what a yes would start). */
  summary?: string
  /** The options as the wire gave them (strings); the card reads their marks. */
  options: string[]
  answer: CardAnswer
  disabled?: boolean
  onPick: (index: number) => void
  /** Present: a box for the owner's own words ("or type your own answer"). Absent: a card that only has its buttons. */
  onOwn?: (text: string) => void
  /** False: no "Answer later" (a card that must be answered where it stands). */
  later?: boolean
  /** The id of the message the card is for (a stable hook for the page's banner to jump to). */
  messageId?: string | number
  children?: ReactNode
}): ReactElement {
  const [folded, setFolded] = useState(false)
  const [draft, setDraft] = useState('')
  const busy = answer.status === 'pending'
  const off = disabled || busy
  const parsed = options.map(decisionOption)
  const text = question.trim() === '' ? 'Needs your input' : question

  return (
    <article
      className={`dc${folded ? ' folded' : ''}`}
      data-ask-card=""
      data-msg={messageId}
      tabIndex={-1}
      // the page's "Answer" lands here: a folded card opens, so the owner sees what to answer
      onFocus={(e) => {
        if (e.target === e.currentTarget) setFolded(false)
      }}
    >
      <p className="dc-kicker">
        {tag && <span className="dc-tag">{tag}</span>}
        <span className="dc-who">{`${who} needs you`}</span>
      </p>
      {folded ? (
        <div className="dc-later">
          <span className="dc-later-q trunc">{text}</span>
          <button type="button" className="btn ghost ctl" onClick={() => setFolded(false)}>
            Answer
          </button>
        </div>
      ) : answer.status === 'done' ? (
        <p className="dc-note" role="status">
          Answer sent. The team is picking it up.
        </p>
      ) : (
        <>
          <ClampText className="dc-q" text={text} />
          {summary && <p className="dc-summary">{summary}</p>}
          {children}
          {answer.status === 'error' && (
            <p className="dc-note bad" role="alert">
              {answer.message}
            </p>
          )}
          {parsed.length > 0 && (
            <div className="dc-opts">
              {parsed.map((o, i) => (
                <button key={i} type="button" className={`dc-opt${o.recommended ? ' recommended' : ''}`} disabled={off} onClick={() => onPick(i)}>
                  <span className="dc-opt-label">{o.label}</span>
                  {o.recommended && <span className="dc-rec">Recommended</span>}
                  {o.note && <small className="dc-opt-note">{o.note}</small>}
                </button>
              ))}
            </div>
          )}
          {onOwn && (
            <form
              className="dc-own tb"
              onSubmit={(e: FormEvent) => {
                e.preventDefault()
                if (draft.trim() !== '' && !off) {
                  onOwn(draft.trim())
                  setDraft('')
                }
              }}
            >
              <input className="dc-input" aria-label="Your answer" placeholder="Or type your own answer…" value={draft} disabled={off} onChange={(e) => setDraft(e.target.value)} />
              <button type="submit" className="btn primary ctl" disabled={off || draft.trim() === ''}>
                <span className="lbl">Send</span>
              </button>
            </form>
          )}
          {later && (
            <button type="button" className="dc-later-link" onClick={() => setFolded(true)}>
              Answer later
            </button>
          )}
        </>
      )}
    </article>
  )
}
