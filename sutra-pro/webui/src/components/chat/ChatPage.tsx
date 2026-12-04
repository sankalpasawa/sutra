/** ChatPage — a standalone full-height view of one chat, for the `/chat/:sid` route the switcher and
 *  in-chat search open. It mounts the same <LiveChat> with the tab strip, so every chat in the app is
 *  reachable from every other. The session's own title fills the header (LiveChat reads it). */
import type { ReactElement } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { LiveChat } from './LiveChat'

export function ChatPage(): ReactElement {
  const { sid } = useParams<{ sid: string }>()
  const navigate = useNavigate()
  const variant = sid === 'cs_org' ? 'org' : 'team'
  return (
    <div className="lc-page">
      <LiveChat sid={sid} variant={variant} showSwitcher onOpenChat={(s) => navigate(`/chat/${s}`)} onClose={() => navigate(-1)} />
    </div>
  )
}
