import { useState } from 'react'
import type { ReactElement, ReactNode } from 'react'
import { Question } from './Question'
import type { QuestionOption, Reply, Sending } from './Question'
import { splitQuestion } from './splitQuestion'
import { cardOptions, questionBody, raiseAnswer, raiseFromText, raiseStopped } from '../../api/attention'
import type { NeedsYouItem } from '../../api/attention'
import { parseBudget } from '../../api/engineSettings'
import { decisionOption } from '../../lib/decisionOptions'
import { questionBox, useKept } from '../../lib/keptRequest'
import { ANSWERS, ANSWERS_OF } from '../../lib/projectText'

/** An open question or approval of a team (one row of `GET /api/needs-you`) as the one question card. It reads the marks the engine writes in
 *  the options (the one it recommends, the dollars a yes adds) and offers another amount where money is asked for. `onOption` gets the index of
 *  an option, `onDecide` the words of an approval's choice, `onSend` the owner's own words. With `noYes` a change cannot be made as things are: only
 *  the no is left, which puts the question away. */
export function NeedsQuestion({
  item,
  big,
  from,
  of,
  builder,
  show,
  sending,
  unsure,
  noYes = false,
  onOption,
  onDecide,
  onSend,
  onLater,
  children,
}: {
  item: NeedsYouItem
  big?: boolean
  from?: ReactNode
  /** The project that the team in `from` is a part of. */
  of?: string
  /** The builder who waits for the answer, by number; without one it is the Chief of Staff. For a permission the record names only the team. */
  builder?: number
  show?: { to: string } | { onOpen: () => void }
  sending?: Sending
  unsure?: boolean
  noYes?: boolean
  onOption: (index: number) => void
  onDecide: (label: string) => void
  onSend: (text: string) => void
  onLater?: () => void
  children?: ReactNode
}): ReactElement {
  const approval = item.kind !== 'question'
  const { q, why, parts } = splitQuestion(questionBody(item.text))
  const given = cardOptions(item)
  // only a team's own question is ever about money: the engine writes the "[adds $Z]" mark on its options (D423)
  const asked = approval ? null : raiseFromText(item.text)
  const box = questionBox(item.messageId)
  const [amount, setAmount] = useKept(box, 'amount', '')
  const [wrong, setWrong] = useState('')
  const adds = (item.adds ?? []).map((a) => a.name)

  // a project's permission is answered with the engine's own words for yes and no
  const words = item.approval ? { ...ANSWERS, ...ANSWERS_OF[item.approval.about] } : {}
  const options: QuestionOption[] = given.map((o) => {
    if (o.send in words) return { label: words[o.send] }
    const { label, note, recommended } = decisionOption(item.options.length ? o.send : o.label)
    return { label, note: asked !== null && label === 'Stop here' ? 'What is built stays.' : note, suggested: recommended }
  })
  if (approval && item.options.length === 0 && adds.length > 0) options[0].note = `It starts ${adds.join(', ')}.`
  if (noYes) options[0].off = true
  // an amount of your own stands behind the raise that the team offers
  const own = asked === null ? -1 : given.findIndex((o) => raiseFromText(o.send) !== null) + 1 || given.length
  if (own >= 0)
    options.splice(own, 0, {
      label: 'Add another amount',
      field: (
        <span className="k-row" style={{ gap: 8, marginTop: 8 }}>
          <span className="k-m">$</span>
          <input
            autoFocus
            className="k-in"
            style={{ width: 96 }}
            inputMode="decimal"
            value={amount}
            aria-label="Dollars to add (API price)"
            aria-invalid={wrong !== '' || undefined}
            onChange={(e) => {
              setAmount(e.target.value)
              setWrong('')
            }}
            onKeyDown={(e) => {
              if (e.key !== 'Enter') return
              e.preventDefault()
              if (!e.repeat && sending?.status !== 'pending') answer({ index: own })
            }}
          />
          <span className="k-m k-t12">at API prices</span>
        </span>
      ),
    })

  const answer = (reply: Reply): void => {
    if ('text' in reply) return onSend(reply.text)
    if (reply.index !== own) {
      const i = own >= 0 && reply.index > own ? reply.index - 1 : reply.index
      return approval ? onDecide(given[i].send) : onOption(i)
    }
    const usd = parseBudget(amount)
    if (usd === null) return setWrong('An amount from $1 to $10,000.')
    onSend(raiseAnswer(usd))
  }

  return (
    <Question
      key={box}
      box={box}
      who={asked !== null ? { kind: 'priority', line: raiseStopped(item.text) ? 'The Budget Manager stopped the work for this.' : 'The Budget Manager waits for this.' } : builder ? { kind: 'builder', no: builder, line: `Builder ${builder} waits for this.` } : { kind: 'identity', line: item.approval ? 'The team waits.' : 'The Chief of Staff waits.' }}
      from={from}
      of={of}
      show={show}
      q={q}
      why={why}
      parts={parts}
      options={options}
      own={approval ? undefined : options.length ? 'Or type your own answer' : parts.length ? 'Your answers' : 'Your answer'}
      big={big}
      unsure={unsure}
      sending={wrong ? { status: 'failed', error: wrong } : sending}
      onAnswer={answer}
      onLater={onLater}
    >
      {children}
    </Question>
  )
}
