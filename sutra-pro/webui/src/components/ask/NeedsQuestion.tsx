import { useState } from 'react'
import type { ReactElement, ReactNode } from 'react'
import { Question } from './Question'
import type { QuestionOption, Reply, Sending } from './Question'
import { splitQuestion } from './splitQuestion'
import { cardOptions, questionBody, raiseAnswer, raiseFromText, raiseStopped } from '../../api/attention'
import type { NeedsYouItem } from '../../api/attention'
import { parseBudget } from '../../api/engineSettings'
import { questionBox, useKept } from '../../lib/keptRequest'
import { decisionOption } from '../../screens/project/decisionOptions'
import { ANSWERS, ANSWERS_OF } from '../../screens/project/projectText'

/** An open question or approval of a team (one row of `GET /api/needs-you`) as the one question card. It reads the marks the engine writes in
 *  the options (the one it recommends, the dollars a yes adds) and offers another amount where money is asked for. `onOption` gets the index of
 *  an option, `onDecide` the words of an approval's choice, `onSend` the owner's own words. With `noYes` a change cannot be made as things are: only
 *  the no is left, which puts the question away. */
export function NeedsQuestion({
  item,
  big,
  from,
  builder,
  show,
  sending,
  disabled,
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
  /** The builder who waits for the answer, by number; without one it is the Chief of Staff. For a permission the record names only the team. */
  builder?: number
  show?: { to: string } | { onOpen: () => void }
  sending?: Sending
  disabled?: boolean
  unsure?: boolean
  noYes?: boolean
  onOption: (index: number) => void
  onDecide: (label: string) => void
  onSend: (text: string) => void
  onLater?: () => void
  children?: ReactNode
}): ReactElement {
  const approval = item.kind !== 'question'
  const { q, why } = splitQuestion(questionBody(item.text))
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
    return { label, note, suggested: recommended }
  })
  if (approval && item.options.length === 0 && adds.length > 0) options[0].note = `It starts ${adds.join(', ')}.`
  if (noYes) options[0].off = true
  if (asked !== null)
    options.push({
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
              if (!e.repeat && !disabled && sending?.status !== 'pending') answer({ index: given.length })
            }}
          />
          <span className="k-m k-t12">at API prices</span>
        </span>
      ),
    })

  const answer = (reply: Reply): void => {
    if ('text' in reply) return onSend(reply.text)
    if (reply.index < given.length) return approval ? onDecide(given[reply.index].send) : onOption(reply.index)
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
      show={show}
      q={q}
      why={why}
      options={options}
      own={approval ? undefined : options.length ? 'Or type your own answer' : 'Your answer'}
      big={big}
      disabled={disabled}
      unsure={unsure}
      sending={wrong ? { status: 'failed', error: wrong } : sending}
      onAnswer={answer}
      onLater={onLater}
    >
      {children}
    </Question>
  )
}
