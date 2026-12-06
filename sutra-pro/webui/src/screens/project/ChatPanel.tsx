/** The project's persistent right-hand chat column. It mounts the shared <LiveChat> (the same
 *  component Start and the node drawer use) for the team chat, and keeps the project's own progress log, which it renders at the end
 *  of the transcript. With a session id in the served app it is a live team chat; without one <LiveChat> shows the handed-in thread
 *  read-only and its composer stays closed. The project's open question is answered where it is drawn, on The work tab
 *  (WaitingCards), never here. */
import type { ReactElement } from 'react'
import { useMemo } from 'react'
import type { ChatThread } from '../../api/types'
import type { ThreadMessage } from '../../api/chat'
import { LiveChat } from '../../components/chat/LiveChat'
import { chatHitHref } from '../../components/chat/hitlink'
import { useNavigate } from 'react-router-dom'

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
    </LiveChat>
  )
}
