import { useEffect, useState } from 'react'
import type { ReactElement } from 'react'
import { actionRefusal, setDecideForMe } from '../../api/teamActions'
import { fetchArtifacts } from '../../api/teamRun'
import { MenuShell } from '../team/MenuShell'
import { CopyFolderItem, DownloadItem, StartOverItem } from '../team/menuItems'

/** The Decide for me switch as a menu item, bound to the project's `decide_for_me`. The owner's switch is the team's (`POST /api/settings?dept=`:
 *  the same one the team page has): a click shows at once, the engine's answer then wins, and a refusal puts the old value back and says why.
 *  Turning it ON answers the project's open questions at once; turning it OFF applies to what the project asks next only, as the server does. */
function DecideItem({ dept, value, onNote }: { dept: string | undefined; value: boolean; onNote: (text: string) => void }): ReactElement {
  const [own, setOwn] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)
  const shown = own ?? value
  // a newer state from the project (another tab, the run itself) replaces whatever this click showed
  useEffect(() => setOwn(null), [value])

  async function flip(): Promise<void> {
    if (busy || !dept) return
    const next = !shown
    setOwn(next)
    setBusy(true)
    onNote('')
    try {
      const now = await setDecideForMe(dept, next)
      setOwn(now)
      onNote(now ? 'Decide for me is on: Sutra answers the questions it may for you.' : 'Decide for me is off: questions come to you.')
    } catch (err) {
      setOwn(null)
      onNote(actionRefusal('decide', err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <button type="button" role="menuitemcheckbox" aria-checked={shown} className="team-menu-item" disabled={!dept || busy} onClick={() => void flip()}>
      <span className={`team-menu-switch${shown ? ' on' : ''}`}>
        <span className="team-switch-track" aria-hidden="true">
          <i />
        </span>
        <span className="lbl">Decide for me</span>
      </span>
      {!dept && <small className="team-menu-sub">Available once the plan has a team</small>}
    </button>
  )
}

/** The project header's "..." menu: Decide for me, Download all files (one zip of what the plan's team made), Copy folder path and Start
 *  over (with what it throws away). The last three act on the team the plan runs in; before the plan has one they are not offered. The
 *  count of files is read when the menu opens. */
export function ProjectMenu({
  dept,
  decideForMe,
  partsDone,
  onNote,
  onReset,
}: {
  dept: string | undefined
  decideForMe: boolean
  /** How many parts of the plan are done: what Start over throws away. */
  partsDone: number
  onNote: (text: string) => void
  /** Start over went through: read the project again. */
  onReset: () => void
}): ReactElement {
  const [files, setFiles] = useState(0)
  function read(): void {
    if (!dept) return
    fetchArtifacts(dept)
      .then((list) => setFiles(list.deliverables.length + list.records))
      .catch(() => setFiles(0))
  }
  return (
    <MenuShell onOpen={read}>
      {(close) => (
        <>
          <DecideItem dept={dept} value={decideForMe} onNote={onNote} />
          {dept && (
            <>
              <DownloadItem dept={dept} count={files} onDone={close} />
              <CopyFolderItem dept={dept} onNote={onNote} onDone={close} />
              <StartOverItem dept={dept} finished={partsDone} disabled={false} onNote={onNote} onDone={close} onReset={onReset} />
            </>
          )}
        </>
      )}
    </MenuShell>
  )
}
