import { useEffect, useState } from 'react'
import type { ReactElement } from 'react'
import { useNavigate } from 'react-router-dom'
import { ProgressBar } from '../../components/ui/ProgressBar'
import { actionRefusal, continueTask, setDecideForMe } from '../../api/teamActions'
import { fileHref } from '../../api/teamRun'
import type { ChatRow, TeamState } from '../../api/teamRun'
import type { TeamRow } from '../../api/orgTeams'
import { StatusDot } from '../../components/shell/StatusDot'
import { BadgeAnchor } from '../../components/ui/BadgeAnchor'
import { Icon } from '../../components/ui/Icon'
import { useNeedsYouCount } from '../../hooks/useNeedsYouCount'
import { LiveLineButton } from '../project/LiveLineButton'
import { teamLiveLine } from '../project/liveLine'
import { HeaderMenu } from './HeaderMenu'
import { TeamAvatar } from './TeamAvatar'
import type { Progress } from './journey'
import { isReady, isRunning } from './phase'
import type { TeamAsks } from './phase'
import { useTeamDecisions } from './useTeamDecisions'
import '../../styles/team-chat.css'

export interface OutputLink {
  label: string
  href: string
  /** A file the owner keeps (a document), not a page to look at. */
  download: boolean
}

/** What the run made, once it is ready (ports j2_ui.html sTop :1305-1310): the site (`/site/latest`), else the first document. The
 *  links are the run's own files, not a page of the old app. */
export function outputLink(s: TeamState, dept: string, run?: string): OutputLink | null {
  if (!isReady(s)) return null
  if (!s.doc && s.versions > 0) {
    return { label: 'Open the site', href: `/site/latest?dept=${encodeURIComponent(dept)}${run ? `&run=${encodeURIComponent(run)}` : ''}`, download: false }
  }
  const md = s.docsetFiles[0]?.md ?? s.files[0]
  if (!md) return null
  return { label: 'Download', href: fileHref(dept, md, run), download: s.doc || s.docset.length > 0 }
}

/** D744 (R-95): "Open the site" shows the team's version; files changed in the project folder since (a chat with the model, the owner)
 *  are only there, so the header says which and where. */
export function folderChangedNote(c: { folder: string; files: string[] }): string {
  const names = c.files.slice(0, 5).join(', ') + (c.files.length > 5 ? ` and ${c.files.length - 5} more` : '')
  return `Changed in the project folder since the team's version: ${names}. Open the site shows the team's version; the changed copy is in ${c.folder}.`
}

/** The Decide for me switch. A click shows at once; the engine's answer then wins, and a refusal puts the old value back and says why. */
function DecideSwitch({ deptId, value, disabled, onNote }: { deptId: string; value: boolean; disabled: boolean; onNote: (t: string) => void }): ReactElement {
  const [own, setOwn] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)
  const shown = own ?? value
  // a newer state from the engine (another tab, the run itself) replaces whatever this click showed
  useEffect(() => setOwn(null), [value])

  async function flip(): Promise<void> {
    if (busy || disabled) return
    const next = !shown
    setOwn(next)
    setBusy(true)
    onNote('')
    try {
      const now = await setDecideForMe(deptId, next)
      setOwn(now)
      onNote(now ? 'Decide for me is on: the team answers its own questions.' : 'Decide for me is off: questions come to you.')
    } catch (err) {
      setOwn(null)
      onNote(actionRefusal('decide', err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <button type="button" role="switch" aria-checked={shown} className={`team-switch${shown ? ' on' : ''}`} disabled={disabled} onClick={() => void flip()}>
      <span className="team-switch-track" aria-hidden="true">
        <i />
      </span>
      <span className="lbl">Decide for me</span>
    </button>
  )
}

/** The bar above the page: the project's title under its crumb, the live line (who is doing what, with the team's own dot, the one the
 *  sidebar draws for it; it opens "Decisions so far"), how far along it is, and what the owner can do: Decide for me, the attention bell,
 *  Chat with Asha, Agent view, the output, and the menu (Download all files, Copy folder path, Start over, Stop). */
export function TeamHeader({
  deptId,
  run,
  title,
  row,
  crumb,
  progress,
  state,
  chat,
  asks,
  fileCount,
  archived,
  liveTaskId,
  continueTaskId,
  chatOpen,
  agentsOpen,
  onChat,
  onAgents,
  onReset,
}: {
  deptId: string
  run: string | undefined
  title: string
  /** The team as every list shows it (useTeamList): its dot is the one the sidebar draws. Null until that list has the team. */
  row: TeamRow | null
  /** Where the team sits, "Clients / sutra-pulse" (crumb.ts); '' draws none. */
  crumb: string
  progress: Progress | null
  state: TeamState
  /** The run's chat rows and the team's open items: what the live line says follows them. */
  chat: ChatRow[]
  asks: TeamAsks
  /** How many files the run's Files tab lists: what "Download all files" holds. */
  fileCount: number
  archived: boolean
  liveTaskId: string | null
  /** D699: the stopped task "Continue from where it stopped" continues; null shows no button. */
  continueTaskId: string | null
  chatOpen: boolean
  agentsOpen: boolean
  onChat: () => void
  onAgents: () => void
  onReset: () => void
}): ReactElement {
  const [note, setNote] = useState('')
  const [continuing, setContinuing] = useState(false)
  async function onContinue(taskId: string): Promise<void> {
    setContinuing(true)
    setNote('')
    try {
      await continueTask(taskId)
      setNote('Continuing from where it stopped.')
      onReset()
    } catch (err) {
      setNote(actionRefusal('continue', err))
    } finally {
      setContinuing(false)
    }
  }
  const navigate = useNavigate()
  const attention = useNeedsYouCount()
  const decisions = useTeamDecisions(deptId)
  const line = teamLiveLine(state, chat, asks)
  const frozen = archived || !!state.saved
  const out = outputLink(state, deptId, run)
  return (
    <header className="team-head">
      <div className="team-head-main">
        {crumb && <div className="team-crumb trunc">{crumb}</div>}
        <h1 className="team-title bric trunc" title={title}>
          {title}
        </h1>
        <div className="team-status">
          {row && <StatusDot tone={row.tone} word={row.word} still={row.quietS !== undefined} />}
          <LiveLineButton line={line} feed={decisions.feed} onOpen={decisions.load} />
        </div>
      </div>
      {progress && (
        <div className="team-progress">
          <ProgressBar done={progress.pct} total={100} label={progress.label} />
        </div>
      )}
      <div className="team-actions tb">
        {continueTaskId && !frozen && !isRunning(state) && (
          <button type="button" className="btn primary ctl" disabled={continuing} onClick={() => void onContinue(continueTaskId)}>
            <span className="lbl">Continue from where it stopped</span>
          </button>
        )}
        <DecideSwitch deptId={deptId} value={state.decideForMe} disabled={frozen} onNote={setNote} />
        <button
          type="button"
          className="iconbtn ctl ctl-icon"
          aria-label={attention > 0 ? `Attention, ${attention} waiting` : 'Attention'}
          onClick={() => navigate('/attention')}
        >
          <BadgeAnchor icon="bell" count={attention} />
        </button>
        <button type="button" className={`btn ctl${chatOpen ? ' on' : ''}`} aria-pressed={chatOpen} onClick={onChat}>
          <TeamAvatar who="asha" size={22} />
          <span className="lbl">Chat with Asha</span>
        </button>
        <button type="button" className={`btn ctl${agentsOpen ? ' on' : ''}`} aria-pressed={agentsOpen} onClick={onAgents}>
          <Icon name="users" size={15} />
          <span className="lbl">Agent view</span>
        </button>
        {out && (
          <a className="btn primary ctl" href={out.href} target={out.download ? undefined : '_blank'} rel="noreferrer" download={out.download ? '' : undefined}>
            <Icon name="file" size={15} />
            <span className="lbl">{out.label}</span>
          </a>
        )}
        <HeaderMenu
          deptId={deptId}
          run={run}
          running={isRunning(state)}
          liveTaskId={liveTaskId}
          disabled={frozen}
          fileCount={fileCount}
          partsDone={state.parts.filter((p) => p.st === 'done').length} // built, flagged or not: Start over throws all of them away
          onNote={setNote}
          onReset={onReset}
        />
        {out && !out.download && state.folderChanged && (
          <p className="tb-note team-act-note" role="note">
            {folderChangedNote(state.folderChanged)}
          </p>
        )}
        {note && (
          <p className="tb-note team-act-note" role="status">
            {note}
          </p>
        )}
      </div>
    </header>
  )
}
