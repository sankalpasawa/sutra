import type { ReactElement } from 'react'
import { useState } from 'react'
import type { ChatThread, ChatMessage } from '../../api/types'
import { Icon } from '../../components/ui/Icon'
import { Avatar, AGENT_COLOR } from '../../components/ui/Avatar'

function whoColor(who: string): string {
  if (who === 'Asha') return 'var(--accent)'
  if (who === 'Identity') return AGENT_COLOR.identity
  return 'var(--blue)'
}

/** The persistent right-hand chat column (deck screens 00/03/04). Shows the
 *  thread's messages, the progress log and an optional decision card. The
 *  composer appends the owner's message optimistically and a decision option is
 *  selectable; persisting them to the backend chat session + the agent's
 *  streamed reply land with the chat-session wiring (needs a live run). */
export function ChatPanel({ thread, onClose }: { thread: ChatThread; onClose?: () => void }): ReactElement {
  const [messages, setMessages] = useState<ChatMessage[]>(thread.messages)
  const [text, setText] = useState('')
  const [chosen, setChosen] = useState<number | null>(null)
  const canSend = text.trim().length > 0

  const send = (): void => {
    const body = text.trim()
    if (!body) return
    setMessages((prev) => [...prev, { id: `local-${prev.length}`, role: 'user', text: body }])
    setText('')
    // TODO(chat-wiring): POST to /api/chats/{sid}/messages once the chat session
    // id is threaded here; the agent's reply then streams back over /api/events.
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
        {messages.map((m) => (
          <div key={m.id} className={`msg msg-${m.role}`}>
            {m.text}
          </div>
        ))}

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

        {thread.decision && (
          <div className="decision">
            <div className="decision-kicker">{thread.who} needs you</div>
            <div className="decision-title bric">{thread.decision.title}</div>
            <div className="decision-options">
              {thread.decision.options.map((o, i) => (
                <button
                  key={i}
                  type="button"
                  className={`decision-opt${chosen === i ? ' chosen' : ''}`}
                  aria-pressed={chosen === i}
                  onClick={() => setChosen(i)}
                >
                  <div className="do-title">{o.title}</div>
                  <div className="do-detail">{o.detail}</div>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      <form
        className="chat-composer"
        onSubmit={(e) => {
          e.preventDefault()
          send()
        }}
      >
        <input
          type="text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={`Ask ${thread.who} anything…`}
          aria-label={`Message ${thread.who}`}
        />
        <button type="submit" className="chat-send" aria-label="Send" disabled={!canSend}>
          <Icon name="send" size={16} />
        </button>
      </form>
    </aside>
  )
}
