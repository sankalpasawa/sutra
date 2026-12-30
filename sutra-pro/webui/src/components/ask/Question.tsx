import { useEffect, useId, useState } from 'react'
import type { ReactElement, ReactNode } from 'react'
import { Button, LinkButton } from '../ui/Button'
import { MarkedLine } from '../chat/markdown'
import { ClampText } from '../ui/ClampText'
import { Face } from '../ui/Face'
import { Kbd } from '../ui/controls'
import { Mark } from '../ui/Mark'
import type { FaceKind } from '../../lib/faces'
import { useKept } from '../../lib/keptRequest'
import '../../styles/ask.css'

export interface QuestionOption {
  label: ReactNode
  /** One line that says what it does. */
  note?: ReactNode
  /** The team suggests this one: it is chosen when the card opens. */
  suggested?: boolean
  /** It cannot be chosen now. */
  off?: boolean
  /** Something to fill in, shown while this one is chosen. */
  field?: ReactNode
}
export type Reply = { index: number } | { text: string }
/** Nothing yet, on its way, sent, or refused with the words to show. */
export interface Sending {
  status: 'idle' | 'pending' | 'done' | 'failed'
  error?: string
}

/** The one card for every question a team asks: the same in a project's chat and on Attention (`big`: there the numbers choose and Enter
 *  answers). Who waits and for what, the question, why it is asked, the options, a box for the owner's own words, Later and Answer. Nothing is
 *  sent before Answer is pressed; Enter counts only for what was chosen or typed in this card, so a key that is held or pressed twice takes no
 *  suggestion. What is typed stays in its `box` until it is answered: an option that is pressed after it counts, and a press into the box, a
 *  letter more or Enter in it makes the words count again. That Enter sends nothing: what is sent is always what is marked. It only draws: whoever holds the question sends the answer. */
export function Question({
  box,
  who,
  from,
  of,
  show,
  q,
  why,
  parts = [],
  options,
  own,
  unsure = false,
  big = false,
  sending = { status: 'idle' },
  onAnswer,
  onLater,
  children,
}: {
  /** Where the words that are typed and not sent are kept (lib/keptRequest). */
  box: string
  who?: { kind: FaceKind; no?: number; line: string }
  from?: ReactNode
  /** The project that the team in `from` is a part of: one line, cut at its end. */
  of?: string
  /** Where what the question is about can be seen. */
  show?: { to: string } | { onOpen: () => void }
  q: string
  why?: string
  /** Several questions in one, each on a line of its own. */
  parts?: readonly string[]
  options: ReadonlyArray<QuestionOption>
  /** The hint of the box for the owner's own words; without it there is no box. */
  own?: string
  /** Something that the answer hangs on is not known (yet): nothing is chosen for you. */
  unsure?: boolean
  big?: boolean
  sending?: Sending
  onAnswer: (reply: Reply) => void
  onLater?: () => void
  children?: ReactNode
}): ReactElement {
  const [chose, setChose] = useState<number | null>(null)
  const picked = chose ?? (unsure ? -1 : options.findIndex((o) => o.suggested && !o.off))
  const [words, setWords] = useKept(box, 'text', '')
  const [aside, setAside] = useState(false) // an option was pressed after the words were typed
  const [chosen, setChosen] = useState(false)
  const name = useId()
  const off = sending.status === 'pending'
  const text = aside ? '' : words.trim()
  const reply: Reply | null = text ? { text } : options[picked] && !options[picked].off ? { index: picked } : null
  const answer = (say = reply): void => {
    if (say && !off) onAnswer(say)
  }
  const pick = (i: number): void => {
    setChose(i)
    setAside(true)
    setChosen(true)
  }

  useEffect(() => {
    if (!big || off) return
    const onKey = (e: KeyboardEvent): void => {
      const at = e.target instanceof HTMLElement ? e.target : null
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || at?.closest('[role="dialog"], [role="menu"], textarea, select, input:not([type="radio"])')) return
      const i = Number(e.key) - 1
      if (options[i] && !options[i].off) pick(i)
      else if (e.key === 'Enter' && chosen && !at?.closest('button, a')) answer()
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  if (sending.status === 'done')
    return (
      <p className="ask-sent" role="status">
        <Mark state="done" /> Your answer is with the team.
      </p>
    )
  return (
    <article className={`ask${big ? ' big' : ''}`} data-ask-card="" aria-label={q} tabIndex={-1}>
      {(who || from) && (
        <header>
          {who && <Face kind={who.kind} no={who.no} size={40} state="wait" />}
          <span className="k-gr">
            {from && (
              <span className="k-row" style={{ gap: 8 }}>
                <Mark state="ask" size={15} />
                <span className="k-wrap k-b5">{from}</span>
              </span>
            )}
            {of && (
              <span className="k-m k-t13 k-ell" title={of}>
                {of}
              </span>
            )}
            {who && <span className="k-m k-t13">{who.line}</span>}
          </span>
          {show &&
            ('to' in show ? (
              <LinkButton look="ghost" small end="right" className="k-blue" to={show.to}>
                Show it
              </LinkButton>
            ) : (
              <Button look="ghost" small end="right" className="k-blue" onClick={show.onOpen}>
                Show it
              </Button>
            ))}
        </header>
      )}
      <h2>
        <MarkedLine text={q} />
      </h2>
      {why && <ClampText className="ask-why" text={why} />}
      {parts.length > 0 && (
        <ol className="ask-parts">
          {parts.map((p, i) => (
            <li key={i}>
              <MarkedLine text={p} />
            </li>
          ))}
        </ol>
      )}
      {children}
      {options.length > 0 && (
        <div className="k-pks" role="radiogroup" aria-label={q}>
          {options.map((o, i) => (
            <label key={i} className="k-pk">
              <input type="radio" name={name} checked={picked === i && !text} disabled={off || o.off} onChange={() => pick(i)} />
              <span className="k-gr">
                <span className="k-b5 k-wrap">{typeof o.label === 'string' ? <MarkedLine text={o.label} /> : o.label}</span>
                {(o.note || o.suggested) && (
                  <span className="ask-note">
                    {o.note}
                    {o.suggested && `${o.note ? '. ' : ''}What the team suggests.`}
                  </span>
                )}
                {picked === i && !text && o.field}
              </span>
              {big && i < 9 && <Kbd>{i + 1}</Kbd>}
            </label>
          ))}
        </div>
      )}
      {own !== undefined && (
        <textarea
          className="k-in"
          rows={options.length ? 1 : Math.min(Math.max(parts.length + 1, 3), 8)}
          value={words}
          disabled={off}
          aria-label={own}
          placeholder={own}
          data-aside={(aside && words.trim() !== '') || undefined}
          onClick={() => setAside(false)}
          onChange={(e) => {
            setWords(e.target.value)
            setAside(false)
            setChosen(true)
          }}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.shiftKey) return
            e.preventDefault()
            if (e.repeat) return
            if (aside && words.trim()) setAside(false)
            else answer()
          }}
        />
      )}
      {sending.status === 'failed' && (
        <p className="k-bad k-t13" role="alert">
          {sending.error ?? 'That did not go through.'}
        </p>
      )}
      <footer>
        <span className="k-gr" />
        {onLater && (
          <Button look="ghost" onClick={onLater}>
            Later
          </Button>
        )}
        <Button look="primary" disabled={off || !reply} onClick={() => answer()}>
          {sending.status === 'pending' ? 'Sending…' : 'Answer'}
        </Button>
      </footer>
    </article>
  )
}
