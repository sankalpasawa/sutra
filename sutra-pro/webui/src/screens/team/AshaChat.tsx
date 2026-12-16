import { useState } from 'react'
import type { ReactElement } from 'react'
import { actionRefusal, isTaskId, stopTask } from '../../api/teamActions'
import { fetchDepartment } from '../../api/teamRun'
import type { ChatRow, TeamState } from '../../api/teamRun'
import { ChatControls } from '../../components/chat/ChatControls'
import type { DraftSeed } from '../../components/chat/Composer'
import { LiveChat } from '../../components/chat/LiveChat'
import { TeamAsk } from './TeamAsk'
import { TeamAvatar } from './TeamAvatar'
import { ashaStatus, progressLines } from './chatStatus'
import { isAsking, isRunning } from './phase'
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

/** What the people did, newest at the end: each line with its person's face and the time ("Kabir finished the PRD  9:41"). */
function PersonLines({ state }: { state: TeamState }): ReactElement | null {
  const lines = progressLines(state)
  if (lines.length === 0) return null
  return (
    <ul className="team-lines" aria-label="What the team did">
      {lines.map((l) => (
        <li key={l.id} className="team-line">
          <TeamAvatar who={l.who} size={20} />
          <span className="team-line-text trunc">{l.text}</span>
          {l.time && <time className="team-line-time">{l.time}</time>}
        </li>
      ))}
    </ul>
  )
}

/** Chat with Asha: the one shared `LiveChat`, on the team's own chat session (`DepartmentOut.session_id`, never a `needs-you` row),
 *  with her live status under her name, Asha's open questions, what the people did and the run's progress at the end of the thread, a
 *  Stop control above the message box while the run runs, and a message box whose hint follows the run. */
export function AshaChat({
  asks,
  state,
  chat,
  sessionId,
  archived,
  progress,
  placeholder,
  seed,
  deptId,
  onClose,
}: {
  asks: TeamAskList
  state: TeamState
  chat: ChatRow[]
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
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [note, setNote] = useState('')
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

  /** Stop the run. The task is read again now, because the page read the team once and a run may have started since. */
  async function stop(): Promise<void> {
    setBusy(true)
    setError('')
    setNote('')
    try {
      const d = await fetchDepartment(deptId)
      const task = typeof d.live_task_id === 'string' ? d.live_task_id : null
      if (!isTaskId(task)) return setError('Nothing is running to stop.')
      await stopTask(task)
      setNote('Stopping. The team will stop in a moment.')
    } catch (err) {
      setError(actionRefusal('stop', err))
    } finally {
      setBusy(false)
    }
  }

  const canStop = isRunning(state) && !state.saved && !archived
  return (
    <div className="team-chat">
      <LiveChat
        variant="team"
        sid={sessionId}
        who="Asha"
        blurb={ashaStatus(state, chat, asks.items)}
        deptId={deptId}
        placeholder={placeholder}
        draftSeed={seed ?? undefined}
        onClose={onClose}
        teamWorking={canStop && !isAsking(state, chat, asks.items)}
        controls={canStop ? <ChatControls label="Stop" busy={busy} error={error} note={note} onClick={() => void stop()} /> : undefined}
      >
        <TeamAsk asks={asks} disabled={archived} />
        <PersonLines state={state} />
        <ChatProgress progress={progress} />
      </LiveChat>
    </div>
  )
}
