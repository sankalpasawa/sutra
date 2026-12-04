import type { ReactElement, ReactNode } from 'react'
import { useMemo, useState } from 'react'
import type { ChatThread } from '../../api/types'
import type { ThreadMessage } from '../../api/chat'
import { MAX_MESSAGE_CHARS } from '../../api/chat'
import { useChatThread } from '../../hooks/useChatThread'
import { answerDecision } from '../../data/source'
import { parseChatText } from './chatMarkdown'
import { Icon } from '../../components/ui/Icon'
import { Avatar, AGENT_COLOR } from '../../components/ui/Avatar'
import '../../styles/chat.css'

function whoColor(who: string): string {
  if (who === 'Asha') return 'var(--accent)'
  if (who === 'Identity') return AGENT_COLOR.identity
  return 'var(--blue)'
}

type AnswerState = 'idle' | 'sending' | 'sent' | 'failed'

/** An agent's reply rendered from the safe markdown subset; the owner's own line stays plain. */
function MessageBody({ m }: { m: ThreadMessage }): ReactElement {
  if (m.role === 'user') return <>{m.text}</>
  const blocks = parseChatText(m.text)
  return (
    <>
      {blocks.map((b, i) =>
        b.type === 'code' ? (
          <pre key={i} className="msg-code">
            <code>{b.text}</code>
          </pre>
        ) : (
          <p key={i} className="msg-para">
            {b.spans.map((s, j): ReactNode =>
              s.t === 'code' ? (
                <code key={j} className="msg-inline-code">
                  {s.v}
                </code>
              ) : s.t === 'strong' ? (
                <strong key={j}>{s.v}</strong>
              ) : (
                <span key={j}>{s.v}</span>
              ),
            )}
          </p>
        ),
      )}
    </>
  )
}

/** The persistent right-hand chat column (deck screens 00/03/04).
 *
 *  With a chat session id (`sid`) in the served app it is a live thread: it loads the
 *  session's history, streams the agent's reply in as it is stored, and the composer POSTs
 *  the owner's line with honest pending/sent/failed state. Without a `sid` (or in dev/tests)
 *  it shows the thread it was handed and the composer appends locally — the behaviour it had
 *  before wiring, so nothing regresses. The decision card is unchanged: it POSTs a step's
 *  question or an approval through answerDecision. */
export function ChatPanel({
  thread,
  sid,
  onClose,
}: {
  thread: ChatThread
  sid?: string
  onClose?: () => void
}): ReactElement {
  const fallback = useMemo<ThreadMessage[]>(
    () => thread.messages.map((m) => ({ id: m.id, role: m.role, who: m.role === 'user' ? 'user' : thread.who, text: m.text, kind: 'text' })),
    [thread.messages, thread.who],
  )
  const chat = useChatThread(sid, fallback)
  const [text, setText] = useState('')
  const [chosen, setChosen] = useState<number | null>(null)
  const [answer, setAnswer] = useState<AnswerState>('idle')
  const canSend = text.trim().length > 0 && chat.canSend
  const decision = thread.decision

  const authorOf = (m: ThreadMessage): string =>
    m.role === 'user' ? 'You' : m.who && m.who !== 'user' && m.who !== 'sutra' ? m.who : thread.who

  const submit = (): void => {
    const body = text.trim()
    if (!body || !chat.canSend) return
    chat.send(body)
    setText('')
  }

  const choose = (i: number): void => {
    if (answer === 'sending' || answer === 'sent') return
    setChosen(i)
    if (!decision?.answer) return // a preview decision (no live target): selection only
    setAnswer('sending')
    answerDecision(decision.answer, i)
      .then(() => setAnswer('sent'))
      .catch(() => setAnswer('failed'))
  }

  return (
    <aside className="chat" aria-label={`Chat with ${thread.who}`}>
      <div className="chat-head">
        <Avatar initials={thread.who.charAt(0)} color={whoColor(thread.who)} size={26} />
        <div className="chat-who">
          <div className="chat-name">{thread.who}</div>
          <div className="chat-blurb">{thread.blurb}</div>
        </div>
        <button type="button" className="iconbtn" aria-label="Close chat" onClick={onClose}>
          <Icon name="close" />
        </button>
      </div>

      <div className="chat-scroll">
        {chat.status === 'error' && (
          <div className="chat-note chat-note-bad" role="alert">
            {chat.error ?? 'This chat could not load.'}
          </div>
        )}

        {chat.messages.map((m) => (
          <div key={m.id} className={`msg msg-${m.role}${m.send === 'failed' ? ' msg-failed' : ''}`}>
            <div className="msg-who">{authorOf(m)}</div>
            <div className="msg-text">
              <MessageBody m={m} />
            </div>
            {m.send === 'pending' && <div className="msg-state">Sending…</div>}
            {m.send === 'failed' && (
              <div className="msg-state msg-state-bad">
                <span>{m.error ?? 'Not sent.'}</span>
                <button type="button" className="msg-retry" onClick={() => chat.retry(m.id)}>
                  Try again
                </button>
              </div>
            )}
          </div>
        ))}

        {chat.replying && (
          <div className="chat-typing" role="status" aria-live="polite">
            <span className="chat-typing-dot" />
            <span className="chat-typing-dot" />
            <span className="chat-typing-dot" />
            <span className="chat-typing-label">{thread.who} is replying…</span>
          </div>
        )}

        {thread.log.length > 0 && (
          <div className="chat-log">
            {thread.log.map((l) => (
              <div key={l.id} className="log-line">
                <span className="log-dot" />
                {l.text}
              </div>
            ))}
          </div>
        )}

        {decision && (
          <div className="decision">
            <div className="decision-kicker">{thread.who} needs you</div>
            <div className="decision-title bric">{decision.title}</div>
            <div className="decision-options">
              {decision.options.map((o, i) => (
                <button
                  key={i}
                  type="button"
                  className={`decision-opt${chosen === i ? ' chosen' : ''}`}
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
              <div className={`decision-status ${answer}`} role="status">
                {answer === 'sending'
                  ? 'Sending your answer…'
                  : answer === 'sent'
                    ? 'Sent — the team carries on.'
                    : 'Could not send that — pick again to retry.'}
              </div>
            )}
          </div>
        )}
      </div>

      {!chat.canSend ? (
        <div className="chat-readonly" role="note">
          This chat is read-only.
        </div>
      ) : (
        <form
          className="chat-composer"
          onSubmit={(e) => {
            e.preventDefault()
            submit()
          }}
        >
          <input
            type="text"
            value={text}
            maxLength={MAX_MESSAGE_CHARS}
            onChange={(e) => setText(e.target.value)}
            placeholder={`Ask ${thread.who} anything…`}
            aria-label={`Message ${thread.who}`}
          />
          <button type="submit" className="chat-send" aria-label="Send" disabled={!canSend}>
            <Icon name="send" size={16} />
          </button>
        </form>
      )}
    </aside>
  )
}
