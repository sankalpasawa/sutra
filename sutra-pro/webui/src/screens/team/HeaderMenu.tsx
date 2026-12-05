import { useEffect, useId, useRef, useState } from 'react'
import type { KeyboardEvent, ReactElement } from 'react'
import { actionRefusal, isTaskId, resetTeam, stopTask } from '../../api/teamActions'
import { fetchDepartment } from '../../api/teamRun'
import { Icon } from '../../components/ui/Icon'
import '../../styles/team-chat.css'

export const START_OVER_CONFIRM = 'Start over? The team forgets this run and begins again. What it already made stays in its saved runs.'

/** The header's "..." menu: Start over (after a confirm), and Stop while the run is running. Both are the owner's click only; the
 *  words they answer with go to `onNote`. The task to stop is read again when the menu opens, because the page read the team
 *  once and a run may have started since. */
export function HeaderMenu({
  deptId,
  running,
  liveTaskId,
  disabled,
  onNote,
  onReset,
}: {
  deptId: string
  running: boolean
  /** `DepartmentOut.live_task_id` as the page first read it. */
  liveTaskId: string | null
  /** Archived or saved: nothing here can change the team. */
  disabled: boolean
  onNote: (text: string) => void
  /** Start over went through: read the run again. */
  onReset: () => void
}): ReactElement {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [taskId, setTaskId] = useState<string | null>(liveTaskId)
  const root = useRef<HTMLDivElement>(null)
  const menuId = useId()

  useEffect(() => {
    if (!open) return
    let alive = true
    fetchDepartment(deptId)
      .then((d) => alive && setTaskId(typeof d.live_task_id === 'string' ? d.live_task_id : null))
      .catch(() => undefined) // keep the id the page read; a refused stop says so
    const away = (e: MouseEvent): void => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', away)
    return () => {
      alive = false
      document.removeEventListener('mousedown', away)
    }
  }, [open, deptId])

  const canStop = running && isTaskId(taskId)

  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') {
      e.stopPropagation()
      setOpen(false)
    }
  }

  async function startOver(): Promise<void> {
    setOpen(false)
    if (!window.confirm(START_OVER_CONFIRM)) return
    setBusy(true)
    onNote('')
    try {
      await resetTeam(deptId)
      onReset()
    } catch (err) {
      onNote(actionRefusal('reset', err))
    } finally {
      setBusy(false)
    }
  }

  async function stop(): Promise<void> {
    setOpen(false)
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
    <div className="team-menu" ref={root} onKeyDown={onKeyDown}>
      <button
        type="button"
        className="iconbtn team-menu-btn"
        aria-label="More actions"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        disabled={disabled || busy}
        onClick={() => setOpen((o) => !o)}
      >
        <Icon name="more" size={16} />
      </button>
      {open && (
        <div id={menuId} className="team-menu-pop" role="menu" aria-label="More actions">
          {canStop && (
            <button type="button" role="menuitem" className="team-menu-item" onClick={() => void stop()}>
              Stop
            </button>
          )}
          <button type="button" role="menuitem" className="team-menu-item" onClick={() => void startOver()}>
            Start over
          </button>
        </div>
      )}
    </div>
  )
}
