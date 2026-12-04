import type { ReactElement, ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'
import type { ThreadMessage } from '../../api/chat'
import { MAX_MESSAGE_CHARS } from '../../api/chat'
import { ORG_PHASE_LABEL } from '../../api/orgChat'
import { useOrgChat } from '../../hooks/useOrgChat'
import { parseChatText } from '../project/chatMarkdown'
import { Avatar } from '../../components/ui/Avatar'
import { Icon } from '../../components/ui/Icon'
// Reuse the shared chat classes (the author line, markdown, send-state, typing dots and
// notes) and add the org-only frame on top.
import '../../styles/chat.css'
import '../../styles/org-chat.css'

/** Who the org conversation is with — the company-wide chat agent. */
const ORG_WHO = 'Sutra'
const ORG_BLURB = "Your company's chat agent"

/** An agent reply rendered from the safe markdown subset (the same parser the project chat
 *  uses); the owner's own line stays plain. */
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

/** The persistent org-level conversation on Home — the old desktop home.html
 *  #schat/#smsgs/#sprog, now in React. It loads and shows the ongoing `cs_org` thread,
 *  streams the agent's reply in, shows the progress phase, and its composer POSTs the owner's
 *  line. This is an addition to Start: the "What should we make next?" composer above it still
 *  creates a project and navigates away, untouched. */
export function OrgChat(): ReactElement {
  const chat = useOrgChat()
  const [text, setText] = useState('')
  const canSend = text.trim().length > 0 && chat.canSend
  const scrollRef = useRef<HTMLDivElement>(null)

  // Keep the newest line in view as the thread grows or a reply streams in.
  useEffect(() => {
    const el = scrollRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [chat.messages, chat.replying])

  const submit = (): void => {
    const body = text.trim()
    if (!body || !chat.canSend) return
    chat.send(body)
    setText('')
  }

  const showEmpty = chat.status === 'ready' && chat.messages.length === 0

  return (
    <section className="org-chat" aria-label={`Conversation with ${ORG_WHO}`}>
      <header className="org-chat-head">
        <Avatar initials={ORG_WHO.charAt(0)} color="var(--accent)" size={26} />
        <div className="org-chat-who">
          <div className="org-chat-name">{ORG_WHO}</div>
          <div className="org-chat-blurb">{ORG_BLURB}</div>
        </div>
        {chat.phase && (
          <span className="org-chat-phase" title="What the chat agent is doing now">
            {ORG_PHASE_LABEL[chat.phase]}
          </span>
        )}
      </header>

      <div className="org-chat-scroll" ref={scrollRef}>
        {chat.status === 'error' && (
          <div className="chat-note chat-note-bad" role="alert">
            {chat.error ?? 'This conversation could not load.'}
          </div>
        )}

        {chat.status === 'loading' && (
          <div className="org-chat-note" role="status">
            Loading the conversation…
          </div>
        )}

        {showEmpty && (
          <div className="org-chat-note">
            No conversation yet. Say hello, or ask about anything the teams are working on.
          </div>
        )}

        {chat.messages.map((m) => (
          <div key={m.id} className={`msg msg-${m.role}${m.send === 'failed' ? ' msg-failed' : ''}`}>
            <div className="msg-who">{m.role === 'user' ? 'You' : ORG_WHO}</div>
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
            <span className="chat-typing-label">{ORG_WHO} is replying…</span>
          </div>
        )}
      </div>

      {chat.canSend ? (
        <form
          className="org-chat-composer"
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
            placeholder={`Message ${ORG_WHO}…`}
            aria-label={`Message ${ORG_WHO}`}
          />
          <button type="submit" className="org-chat-send" aria-label="Send" disabled={!canSend}>
            <Icon name="send" size={16} />
          </button>
        </form>
      ) : (
        <div className="chat-readonly" role="note">
          This conversation is read-only.
        </div>
      )}
    </section>
  )
}
