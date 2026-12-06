import { useEffect, useState } from 'react'
import type { ReactElement } from 'react'
import { ProgressBar } from '../../components/ui/ProgressBar'
import { actionRefusal, setDecideForMe } from '../../api/teamActions'
import { fileHref } from '../../api/teamRun'
import type { TeamState } from '../../api/teamRun'
import type { TeamRow } from '../../api/orgTeams'
import { StatusDot } from '../../components/shell/StatusDot'
import { Icon } from '../../components/ui/Icon'
import { HeaderMenu } from './HeaderMenu'
import type { Progress } from './journey'
import { isReady, isRunning } from './phase'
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

/** The bar above the page: the project's title under its crumb, where the run is in one plain sentence (with the team's own dot, the
 *  one the sidebar draws for it), how far along it is, and what the owner can do: Decide for me, Chat with Asha, Agent view, the output, and the menu
 *  (Start over, Stop). */
export function TeamHeader({
  deptId,
  run,
  title,
  phase,
  row,
  crumb,
  progress,
  state,
  archived,
  liveTaskId,
  chatOpen,
  agentsOpen,
  onChat,
  onAgents,
  onReset,
}: {
  deptId: string
  run: string | undefined
  title: string
  phase: string
  /** The team as every list shows it (useTeamList): its dot is the one the sidebar draws. Null until that list has the team. */
  row: TeamRow | null
  /** Where the team sits, "Clients / sutra-pulse" (crumb.ts); '' draws none. */
  crumb: string
  progress: Progress | null
  state: TeamState
  archived: boolean
  liveTaskId: string | null
  chatOpen: boolean
  agentsOpen: boolean
  onChat: () => void
  onAgents: () => void
  onReset: () => void
}): ReactElement {
  const [note, setNote] = useState('')
  const frozen = archived || !!state.saved
  const out = outputLink(state, deptId, run)
  return (
    <header className="team-head">
      <div className="team-head-main">
        {crumb && <div className="team-crumb trunc">{crumb}</div>}
        <h1 className="team-title bric trunc" title={title}>
          {title}
        </h1>
        <p className="team-status" role="status">
          {row && <StatusDot tone={row.tone} word={row.word} />}
          <span className="team-status-text trunc">{phase}</span>
        </p>
      </div>
      {progress && (
        <div className="team-progress">
          <ProgressBar done={progress.pct} total={100} label={progress.label} />
        </div>
      )}
      <div className="team-actions tb">
        <DecideSwitch deptId={deptId} value={state.decideForMe} disabled={frozen} onNote={setNote} />
        <button type="button" className={`btn ctl${chatOpen ? ' on' : ''}`} aria-pressed={chatOpen} onClick={onChat}>
          <Icon name="send" size={15} />
          <span className="lbl">Chat with Asha</span>
        </button>
        <button type="button" className={`btn ctl${agentsOpen ? ' on' : ''}`} aria-pressed={agentsOpen} onClick={onAgents}>
          <Icon name="org" size={15} />
          <span className="lbl">Agent view</span>
        </button>
        {out && (
          <a className="btn primary ctl" href={out.href} target={out.download ? undefined : '_blank'} rel="noreferrer" download={out.download ? '' : undefined}>
            <Icon name="file" size={15} />
            <span className="lbl">{out.label}</span>
          </a>
        )}
        <HeaderMenu deptId={deptId} running={isRunning(state)} liveTaskId={liveTaskId} disabled={frozen} onNote={setNote} onReset={onReset} />
        {note && (
          <p className="tb-note team-act-note" role="status">
            {note}
          </p>
        )}
      </div>
    </header>
  )
}
