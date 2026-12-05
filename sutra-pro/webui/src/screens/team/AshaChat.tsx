import type { ReactElement } from 'react'
import { LiveChat } from '../../components/chat/LiveChat'
import { TeamAsk } from './TeamAsk'
import '../../styles/team-chat.css'

/** Chat with Asha: the one shared `LiveChat`, on the team's own chat session (`DepartmentOut.session_id`, never a `needs-you` row),
 *  with Asha's open questions at the end of the thread. */
export function AshaChat({
  deptId,
  sessionId,
  archived,
  onClose,
}: {
  deptId: string
  /** The team's chat session, or null when the engine has not made one. */
  sessionId: string | null
  archived: boolean
  onClose: () => void
}): ReactElement {
  if (!sessionId) {
    return (
      <div className="team-chat">
        <p className="team-side-state">Asha has no chat with this team yet. It starts with the first thing you ask her to make.</p>
        <button type="button" className="btn" onClick={onClose}>
          Close
        </button>
      </div>
    )
  }
  return (
    <div className="team-chat">
      <LiveChat variant="team" sid={sessionId} who="Asha" blurb="Your Client Lead" deptId={deptId} onClose={onClose}>
        <TeamAsk deptId={deptId} disabled={archived} />
      </LiveChat>
    </div>
  )
}
