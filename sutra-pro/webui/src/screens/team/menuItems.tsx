import { useId, useState } from 'react'
import type { ReactElement } from 'react'
import { actionRefusal, resetTeam } from '../../api/teamActions'
import { archiveHref, copyText, fetchFolderPath } from '../../api/teamExports'

const START_OVER_CONFIRM = 'Start over? The team forgets this run and begins again. What it already made stays in its saved runs.'

/** The cost line under "Start over": what the owner loses, counted from the plan's own parts. A part whose checks failed or that waits for its real run is
 *  built, so it is counted here (it is thrown away all the same), though it is not counted finished anywhere else. */
export function startOverCost(built: number): string {
  return built > 0 ? `Throws away the ${built} built ${built === 1 ? 'part' : 'parts'}` : 'Nothing built yet'
}

/** "Download all files": ONE zip of every file the team made, a plain link that the browser saves (`download`), to the archive route. It is
 *  not offered as a link while the team has made nothing (the route answers 404 then); the line under it says so. */
export function DownloadItem({ dept, run, count, onDone }: { dept: string; run?: string; count: number; onDone: () => void }): ReactElement {
  if (count <= 0) {
    return (
      <button type="button" role="menuitem" className="team-menu-item" disabled aria-label="Download all files">
        Download all files
        <small className="team-menu-sub">Nothing made yet</small>
      </button>
    )
  }
  return (
    <a role="menuitem" className="team-menu-item" aria-label="Download all files" href={archiveHref(dept, run)} download="" onClick={onDone}>
      Download all files
      <small className="team-menu-sub">{`One zip of ${count} ${count === 1 ? 'file' : 'files'}`}</small>
    </a>
  )
}

/** "Copy folder path": the team's folder written `~/...`, put on the clipboard. The deck's share link is not built (the app serves only
 *  127.0.0.1, so a link would lead nowhere). The words it answers with go to `onNote`. */
export function CopyFolderItem({ dept, onNote, onDone }: { dept: string; onNote: (text: string) => void; onDone: () => void }): ReactElement {
  async function copy(): Promise<void> {
    onDone()
    onNote('')
    try {
      const path = await fetchFolderPath(dept)
      if (!path) return onNote('This project has no folder yet.')
      onNote((await copyText(path)) ? `Copied ${path}` : `Could not copy. The folder is ${path}`)
    } catch {
      onNote('The folder could not be read. Try again.')
    }
  }
  return (
    <button type="button" role="menuitem" className="team-menu-item" onClick={() => void copy()}>
      Copy folder path
    </button>
  )
}

/** "Start over" with its cost and its confirm. Nothing is sent unless the owner says yes; a run that is going on refuses it. */
export function StartOverItem({
  dept,
  finished,
  disabled,
  onNote,
  onDone,
  onReset,
}: {
  dept: string
  finished: number
  disabled: boolean
  onNote: (text: string) => void
  onDone: () => void
  /** Start over went through: read the run again. */
  onReset: () => void
}): ReactElement {
  const [busy, setBusy] = useState(false)
  const sub = useId()
  async function startOver(): Promise<void> {
    onDone()
    if (!window.confirm(START_OVER_CONFIRM)) return
    setBusy(true)
    onNote('')
    try {
      await resetTeam(dept)
      onReset()
    } catch (err) {
      onNote(actionRefusal('reset', err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <button type="button" role="menuitem" className="team-menu-item" aria-label="Start over" aria-describedby={sub} disabled={disabled || busy} onClick={() => void startOver()}>
      Start over
      <small id={sub} className="team-menu-sub">
        {startOverCost(finished)}
      </small>
    </button>
  )
}
