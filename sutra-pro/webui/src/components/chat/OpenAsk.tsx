import { useCallback, useState } from 'react'
import type { ReactElement } from 'react'
import type { NeedsYouItem } from '../../api/attention'
import type { ChatCard } from '../../api/chatCards'
import { fetchImpact } from '../../api/org'
import { ORG_SESSION_ID } from '../../api/orgChat'
import { needsFeed, tellAnswered } from '../../hooks/useAttention'
import { useNeedsAnswers } from '../../hooks/useNeedsAnswers'
import { useRead } from '../../hooks/useRead'
import { projectRoute } from '../../lib/routes'
import { Deadline } from '../ask/Deadline'
import { NeedsQuestion } from '../ask/NeedsQuestion'
import { ChatCardView, List } from './ChatCardView'

type Asking = Extract<ChatCard, { type: 'approval' | 'choice' | 'node_approval' }>
/** The cards of the company's chat that take an answer. */
export const isAsking = (card: ChatCard): card is Asking => card.type === 'approval' || card.type === 'choice' || card.type === 'node_approval'

/** A question of the company's chat that waits for you, answered where it stands: the question card of a project and of Attention, with the same words
 *  and the same routes. One that does not wait any more, and a permission of the computer, which has steps to follow, is only told. */
export function OpenAsk({ card, messageId }: { card: Asking; messageId: number }): ReactElement {
  const open = needsFeed.use().rows.find((r) => r.messageId === messageId)
  // which team fits best is asked in this chat and nowhere else: no list of what waits has it
  const item: NeedsYouItem | undefined =
    card.type === 'choice' ? { messageId, sessionId: ORG_SESSION_ID, kind: 'approval', deptId: null, deptName: '', text: card.question, options: card.options, waitingS: null, stale: false, changeId: null } : open
  const [taken, setTaken] = useState(false)
  const { cardProps, missed } = useNeedsAnswers(
    useCallback(() => (setTaken(true), tellAnswered(messageId)), [messageId]),
    needsFeed.reload,
  )
  const change = item?.changeId ?? ''
  const yes = useRead(change ? () => fetchImpact(change) : null, change).read
  if (!item || taken || missed || item.approval?.about === 'system') return <ChatCardView card={card} answered={taken || missed !== null} />

  const { answer, ...on } = cardProps(item), asks = item.approval
  return (
    <div className="k-cd ask cc-ask">
      <NeedsQuestion item={item} from={asks && (asks.step || asks.title)} of={asks?.step ? asks.title : undefined} show={asks && { to: projectRoute(asks.projectId) }} sending={answer} noYes={yes.status === 'ready' && yes.data.refused} {...on}>
        {yes.status === 'ready' ? <List items={yes.data.lines} /> : card.type === 'approval' && <List items={card.impact} label="A yes would" />}
        {asks && (
          <p className="k-t13 k-m">
            <Deadline of={asks} />
          </p>
        )}
      </NeedsQuestion>
    </div>
  )
}
