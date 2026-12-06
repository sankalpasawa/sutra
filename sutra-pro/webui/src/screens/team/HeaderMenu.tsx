import { useState } from 'react'
import type { ReactElement } from 'react'
import { actionRefusal, isTaskId, stopTask } from '../../api/teamActions'
import { fetchDepartment } from '../../api/teamRun'
import { MenuShell } from './MenuShell'
import { CopyFolderItem, DownloadItem, START_OVER_CONFIRM, StartOverItem } from './menuItems'
import '../../styles/team-chat.css'

export { START_OVER_CONFIRM }

/** The header's "..." menu: Stop while the run is running, Download all files (one zip), Copy folder path, and Start over (after a
 *  confirm, with what it throws away). Stop and Start over are the owner's click only and are off for a project that was deleted or a
 *  saved run (`disabled`); the downloads still work there. The words they answer with go to `onNote`. The task to stop is read again when
 *  the menu opens, because the page read the team once and a run may have started since. */
export function HeaderMenu({
  deptId,
  run,
  running,
  liveTaskId,
  disabled,
  fileCount,
  partsDone,
  onNote,
  onReset,
}: {
  deptId: string
  /** The saved run the page shows (`?run=`), when it shows one. */
  run?: string
  running: boolean
  /** `DepartmentOut.live_task_id` as the page first read it. */
  liveTaskId: string | null
  /** Archived or saved: nothing here can change the team. */
  disabled: boolean
  /** How many files the run's Files tab lists (what "Download all files" would hold). */
  fileCount: number
  /** How many parts of the plan are finished (what Start over throws away). */
  partsDone: number
  onNote: (text: string) => void
  /** Start over went through: read the run again. */
  onReset: () => void
}): ReactElement {
  const [taskId, setTaskId] = useState<string | null>(liveTaskId)
  const [busy, setBusy] = useState(false)
  const canStop = running && isTaskId(taskId)

  function read(): void {
    fetchDepartment(deptId)
      .then((d) => setTaskId(typeof d.live_task_id === 'string' ? d.live_task_id : null))
      .catch(() => undefined) // keep the id the page read; a refused stop says so
  }

  async function stop(close: () => void): Promise<void> {
    close()
    if (!isTaskId(taskId)) return
    setBusy(true)
    onNote('')
    try {
      await stopTask(taskId)
      onNote('Stopping. The team will stop in a moment.')
    } catch (err) {
      onNote(actionRefusal('stop', err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <MenuShell disabled={busy} onOpen={read}>
      {(close) => (
        <>
          {canStop && !disabled && (
            <button type="button" role="menuitem" className="team-menu-item" onClick={() => void stop(close)}>
              Stop
            </button>
          )}
          <DownloadItem dept={deptId} run={run} count={fileCount} onDone={close} />
          <CopyFolderItem dept={deptId} onNote={onNote} onDone={close} />
          <StartOverItem dept={deptId} finished={partsDone} disabled={disabled} onNote={onNote} onDone={close} onReset={onReset} />
        </>
      )}
    </MenuShell>
  )
}
