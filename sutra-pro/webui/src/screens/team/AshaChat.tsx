import type { ReactElement } from 'react'
import type { DraftSeed } from '../../components/chat/Composer'
import { LiveChat } from '../../components/chat/LiveChat'
import { TeamAsk } from './TeamAsk'
import type { AshaProgress } from './phase'
import type { TeamAskList } from './useTeamAsks'
import '../../styles/team-chat.css'

/** Where the run is, at the foot of Asha's chat (j2_ui.html sChat :1290-1292): one sentence, how many parts are built, and a track. */
function ChatProgress({ progress }: { progress: AshaProgress }): ReactElement {
  return (
    <div className="team-prog" role="status" aria-label="Where the run is">
      <div className="team-prog-txt">
        <span className="trunc">{progress.sentence}</span>
        {progress.built && <small className="trunc">{progress.built}</small>}
      </div>
      <div className="team-prog-track" role="progressbar" aria-label="Progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress.pct}>
        <i style={{ width: `${progress.pct}%` }} />
      </div>
    </div>
  )
}

/** Chat with Asha: the one shared `LiveChat`, on the team's own chat session (`DepartmentOut.session_id`, never a `needs-you` row),
 *  with Asha's open questions and the run's progress at the end of the thread, and a message box whose hint follows the run. */
export function AshaChat({
  asks,
  sessionId,
  archived,
  progress,
  placeholder,
  seed,
  deptId,
  onClose,
}: {
  asks: TeamAskList
  /** The team's chat session, or null when the engine has not made one. */
  sessionId: string | null
  archived: boolean
  progress: AshaProgress
  /** The message box's hint; undefined keeps the chat's own. */
  placeholder: string | undefined
  /** Words the message box starts with (an "Ask for a change" on the Page tab); null when nobody asked. */
  seed: DraftSeed | null
  deptId: string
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
      <LiveChat variant="team" sid={sessionId} who="Asha" blurb="Your Client Lead" deptId={deptId} placeholder={placeholder} draftSeed={seed ?? undefined} onClose={onClose}>
        <TeamAsk asks={asks} disabled={archived} />
        <ChatProgress progress={progress} />
      </LiveChat>
    </div>
  )
}
