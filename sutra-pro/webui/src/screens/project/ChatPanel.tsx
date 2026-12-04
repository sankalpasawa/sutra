/** The project's persistent right-hand chat column. It mounts the shared <LiveChat> (the same
 *  component Start and the node drawer use) for the team chat, and keeps the project's own decision
 *  card + progress log, which it renders at the end of the transcript. With a session id in the
 *  served app it is a live team chat; without one (dev/tests) <LiveChat> shows the handed-in thread
 *  and the composer appends locally — nothing regresses. */
import type { ReactElement } from 'react'
import { useMemo, useState } from 'react'
import type { ChatThread } from '../../api/types'
import type { ThreadMessage } from '../../api/chat'
import { LiveChat } from '../../components/chat/LiveChat'
import { chatHitHref } from '../../components/chat/hitlink'
import { answerDecision } from '../../data/source'
import { useNavigate } from 'react-router-dom'

type AnswerState = 'idle' | 'sending' | 'sent' | 'failed'

export function ChatPanel({
  thread,
  sid,
  deptId,
  onClose,
}: {
  thread: ChatThread
  sid?: string
  deptId?: string
  onClose?: () => void
}): ReactElement {
  const navigate = useNavigate()
  const fallback = useMemo<ThreadMessage[]>(
    () => thread.messages.map((m) => ({ id: m.id, role: m.role, who: m.role === 'user' ? 'user' : thread.who, text: m.text, kind: 'text' })),
    [thread.messages, thread.who],
  )
  const [chosen, setChosen] = useState<number | null>(null)
  const [answer, setAnswer] = useState<AnswerState>('idle')
  const decision = thread.decision

  const choose = (i: number): void => {
    if (answer === 'sending' || answer === 'sent') return
    setChosen(i)
    if (!decision?.answer) return
    setAnswer('sending')
    answerDecision(decision.answer, i)
      .then(() => setAnswer('sent'))
      .catch(() => setAnswer('failed'))
  }

  return (
    <LiveChat
      sid={sid}
      variant="team"
      who={thread.who}
      blurb={thread.blurb}
      deptId={deptId}
      fallback={fallback}
      onClose={onClose}
      // carry the matched message id so a search hit lands on that line, not the newest
      onOpenChat={(s, messageId) => navigate(chatHitHref(s, messageId))}
    >
      {thread.log.length > 0 && (
        <div className="lc-log">
          {thread.log.map((l) => (
            <div key={l.id} className="lc-log-line">
              <span className="lc-log-dot" />
              {l.text}
            </div>
          ))}
        </div>
      )}
      {decision && (
        <div className="lc-decision">
          <div className="lc-decision-kicker">{thread.who} needs you</div>
          <div className="lc-decision-title">{decision.title}</div>
          <div className="lc-decision-options">
            {decision.options.map((o, i) => (
              <button
                key={i}
                type="button"
                className={`lc-decision-opt${chosen === i ? ' chosen' : ''}`}
                aria-pressed={chosen === i}
                disabled={answer === 'sending' || answer === 'sent'}
                onClick={() => choose(i)}
              >
                <div className="do-title">{o.title}</div>
                {o.detail && <div className="do-detail">{o.detail}</div>}
              </button>
            ))}
          </div>
          {decision.answer && answer !== 'idle' && (
            <div className={`lc-decision-status ${answer}`} role="status">
              {answer === 'sending' ? 'Sending your answer…' : answer === 'sent' ? 'Sent — the team carries on.' : 'Could not send that — pick again to retry.'}
            </div>
          )}
        </div>
      )}
    </LiveChat>
  )
}
