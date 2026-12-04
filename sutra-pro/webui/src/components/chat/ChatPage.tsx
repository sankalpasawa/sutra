/** ChatPage — a standalone full-height view of one chat, for the `/chat/:sid` route the switcher and
 *  in-chat search open. It mounts the same <LiveChat> with the tab strip, so every chat in the app is
 *  reachable from every other. The session's own title fills the header (LiveChat reads it).
 *
 *  A search hit opens `/chat/<sid>?m=<message id>` (hitlink.ts): the `?m=` is read here and handed to
 *  <LiveChat>, which scrolls to that message and marks it. Opening a hit in the chat already shown
 *  only changes the query, so the same mount lands on the new line. */
import type { ReactElement } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { LiveChat } from './LiveChat'
import { chatHitHref, focusMessageIdFrom } from './hitlink'

export function ChatPage(): ReactElement {
  const { sid } = useParams<{ sid: string }>()
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const variant = sid === 'cs_org' ? 'org' : 'team'
  return (
    <div className="lc-page">
      <LiveChat
        sid={sid}
        variant={variant}
        showSwitcher
        focusMessageId={focusMessageIdFrom(params)}
        onOpenChat={(s, messageId) => navigate(chatHitHref(s, messageId))}
        onClose={() => navigate(-1)}
      />
    </div>
  )
}
