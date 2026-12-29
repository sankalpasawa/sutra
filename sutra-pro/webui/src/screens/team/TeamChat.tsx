import { useState } from 'react'
import type { ReactElement } from 'react'
import type { ChatRow, TeamState } from '../../api/teamRun'
import { NeedsQuestion } from '../../components/ask/NeedsQuestion'
import type { DraftSeed } from '../../components/chat/Composer'
import { LiveChat } from '../../components/chat/LiveChat'
import { Button } from '../../components/ui/Button'
import { Mark } from '../../components/ui/Mark'
import { useNeedsAnswers } from '../../hooks/useNeedsAnswers'
import { JOB } from '../../lib/faces'
import { DecideSwitch } from './DecideSwitch'
import { chatPlaceholder, isAsking, isRunning } from './phase'
import { chatStatus } from './chatStatus'
import type { TeamAskList } from './useTeamAsks'

/** The chat of a project, at the right of its page: with the Chief of Staff, on the project's own chat session. The open question stands at its
 *  foot, in the place of the message box, until it is answered or put off with Later. */
export function TeamChat({
  deptId,
  sessionId,
  state,
  chat,
  asks,
  archived,
  seed,
  numbers,
  folded,
  onFold,
}: {
  deptId: string
  /** The project's chat, or null when the engine has not made one. */
  sessionId: string | null
  state: TeamState
  chat: ChatRow[]
  asks: TeamAskList
  archived: boolean
  /** Words the message box starts with ("Ask about it"); null when nobody asked. */
  seed: DraftSeed | null
  /** The numbers this page gives its builders, by workflow id. */
  numbers: Readonly<Record<string, number>>
  folded: boolean
  onFold: (folded: boolean) => void
}): ReactElement {
  const answers = useNeedsAnswers(asks.reload)
  const [later, setLater] = useState<ReadonlySet<number>>(new Set())
  const frozen = archived || !!state.saved
  const open = frozen ? [] : asks.items
  const now = open.find((i) => !later.has(i.messageId))
  const { words, face } = chatStatus(state, chat, asks.items)
  const card = now && answers.cardProps(now)

  return (
    <LiveChat
      variant="team"
      sid={sessionId ?? undefined}
      deptId={deptId}
      who={JOB.identity}
      state={face}
      status={words}
      side={<DecideSwitch deptId={deptId} value={state.decideForMe} disabled={frozen} />}
      fold={{ folded, onFold }}
      numbers={numbers}
      placeholder={chatPlaceholder(state, chat, asks.items)}
      draftSeed={seed ?? undefined}
      teamWorking={isRunning(state) && !frozen && !isAsking(state, chat, asks.items)}
      foot={
        now && card ? (
          <div className="k-cd ask ch-ask">
            <NeedsQuestion
              item={now}
              sending={card.answer}
              onOption={card.onOption}
              onDecide={card.onDecide}
              onSend={card.onSend}
              onLater={() => setLater((s) => new Set([...s, now.messageId]))}
            />
          </div>
        ) : undefined
      }
    >
      {sessionId === null && <p className="ch-none">The {JOB.identity} has no chat with this project yet. It starts with the first thing you ask for.</p>}
      {!now && open.length > 0 && (
        <div className="k-row" style={{ gap: 10 }}>
          <Mark state="ask" />
          <span className="k-gr k-t13">{open.length === 1 ? 'One question waits for you.' : `${open.length} questions wait for you.`}</span>
          <Button small onClick={() => setLater(new Set())}>
            Answer
          </Button>
        </div>
      )}
    </LiveChat>
  )
}
