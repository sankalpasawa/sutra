import { useEffect, useState } from 'react'
import type { ReactElement } from 'react'
import type { NeedsYouItem } from '../../api/attention'
import { emptyBox, moveWords, questionBox, useKept } from '../../lib/keptRequest'
import { Button, IconButton } from '../ui/Button'
import { CopyButton } from '../ui/CopyButton'
import { Mark } from '../ui/Mark'

/** The line over the message box while questions are put off. */
export const PutOff = ({ n, onAnswer }: { n: number; onAnswer: () => void }): ReactElement => (
  <div className="k-row ch-over">
    <Mark state="ask" />
    <span className="k-gr k-t13">{n === 1 ? 'One question waits for you.' : `${n} questions wait for you.`}</span>
    <Button small onClick={onAnswer}>
      Answer
    </Button>
  </div>
)

/** What you typed for a question that was settled before it came: it goes into the message box of the same chat when that is empty (`moved`), so that it
 *  can still be sent. Else it stays where it was (`words`). */
export function useMissedWords({ messageId, sessionId }: Pick<NeedsYouItem, 'messageId' | 'sessionId'>): { moved: boolean; words: string } {
  const [moved, setMoved] = useState(false)
  const [words] = useKept(questionBox(messageId), 'text', '')
  useEffect(() => {
    if (sessionId && moveWords(questionBox(messageId), sessionId)) setMoved(true)
  }, [messageId, sessionId])
  return { moved, words: words.trim() }
}

export const MISSED = 'This question was settled before your answer came.'
export const NOT_COUNTED = 'Your answer did not count.'

/** The line that stays in the place of a question whose answer came too late, until you close it or send something. */
export function Missed({ item, onClose }: { item: NeedsYouItem; onClose: () => void }): ReactElement {
  const { words } = useMissedWords(item)
  return (
    <div className="k-row ch-over" role="status">
      <Mark state="stop" />
      <span className="k-gr k-t13 k-wrap">
        {MISSED} {NOT_COUNTED}
        {words && (
          <span className="k-m ch-missed">
            You had typed: “{words}” <CopyButton label="words" value={words} className="k-lk blue" />
          </span>
        )}
      </span>
      <IconButton
        small
        icon="x"
        label="Close this line"
        onClick={() => {
          emptyBox(questionBox(item.messageId))
          onClose()
        }}
      />
    </div>
  )
}
