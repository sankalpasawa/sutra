import type { ReactElement } from 'react'
import type { ChatThread } from '../../api/types'
import { Icon } from '../../components/ui/Icon'
import { Avatar, AGENT_COLOR } from '../../components/ui/Avatar'

function whoColor(who: string): string {
  if (who === 'Asha') return 'var(--accent)'
  if (who === 'Identity') return AGENT_COLOR.identity
  return 'var(--blue)'
}

/** The persistent right-hand chat column (deck screens 00/03/04). Shows the
 *  thread's messages, progress log and, when present, an "{who} needs you"
 *  decision card. */
export function ChatPanel({ thread }: { thread: ChatThread }): ReactElement {
  return (
    <aside className="chat" aria-label={`Chat with ${thread.who}`}>
      <div className="chat-head">
        <Avatar initials={thread.who.charAt(0)} color={whoColor(thread.who)} size={26} />
        <div className="chat-who">
          <div className="chat-name">{thread.who}</div>
          <div className="chat-blurb">{thread.blurb}</div>
        </div>
        <button type="button" className="iconbtn" aria-label="Close chat">
          <Icon name="close" />
        </button>
      </div>

      <div className="chat-scroll">
        {thread.messages.map((m) => (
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
                <button key={i} type="button" className="decision-opt">
                  <div className="do-title">{o.title}</div>
                  <div className="do-detail">{o.detail}</div>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      <form className="chat-composer" onSubmit={(e) => e.preventDefault()}>
        <input
          type="text"
          placeholder={`Ask ${thread.who} anything…`}
          aria-label={`Message ${thread.who}`}
        />
        <button type="submit" className="chat-send" aria-label="Send">
          <Icon name="send" size={16} />
        </button>
      </form>
    </aside>
  )
}
