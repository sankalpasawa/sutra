import type { ReactElement } from 'react'
import type { NeedsYouItem } from '../../api/attention'
import { MISSED, NOT_COUNTED, useMissedWords } from '../../components/ask/OverBox'
import { Button, LinkButton } from '../../components/ui/Button'
import { CopyButton } from '../../components/ui/CopyButton'
import { Mark } from '../../components/ui/Mark'
import { Nothing, Waiting } from '../../components/ui/States'
import { questionBox, useKept } from '../../lib/keptRequest'
import { LIMIT_KEY, askedAt } from './entries'

/** What was open, or what a link names, is not on Attention any more. `of` is its key; until everything was read (`complete`) it may still come. What you
 *  had typed for a question stands here, to take with you. */
export function GonePane({ of, complete, onNext }: { of: string; complete: boolean; onNext?: () => void }): ReactElement {
  const question = of.startsWith('q')
  const [words] = useKept(questionBox(of.slice(1)), 'text', '')
  if (!complete) return <Waiting rows={3} label="Loading what needs you" />
  return (
    <>
      <Nothing
        title={question ? 'This one is settled' : 'This one is over'}
        text={question ? 'It was answered somewhere else, or its run has ended.' : of === LIMIT_KEY ? 'No limit is near any more.' : 'Its run goes on again, or it was more than a day ago.'}
        sign={<Mark state="done" size={24} />}
      >
        {onNext && <Button onClick={onNext}>Open the next one</Button>}
      </Nothing>
      {question && words.trim() && <Typed words={words} />}
    </>
  )
}

/** Your answer came too late: another one was taken, or the run ended. */
export function MissedPane({ item, onNext }: { item: NeedsYouItem; onNext?: () => void }): ReactElement {
  const { moved, words } = useMissedWords(item)
  return (
    <>
      <Nothing title={MISSED} text={moved ? `${NOT_COUNTED} What you typed stands in the message box of its chat, and is not sent.` : NOT_COUNTED} sign={<Mark state="stop" size={24} />}>
        {moved && <LinkButton to={askedAt(item)}>Open its chat</LinkButton>}
        {onNext && <Button onClick={onNext}>Open the next one</Button>}
      </Nothing>
      {words && <Typed words={words} />}
    </>
  )
}

const Typed = ({ words }: { words: string }): ReactElement => (
  <section className="k-cd k-t13 at-then" aria-label="What you had typed">
    <p className="k-row">
      <b className="k-gr">What you had typed</b>
      <CopyButton label="words" value={words} className="k-lk blue" />
    </p>
    <p className="k-wrap">{words}</p>
  </section>
)
