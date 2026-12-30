import { useEffect, useState } from 'react'
import type { ReactElement } from 'react'
import { Link } from 'react-router-dom'
import { limitNews } from '../../api/limits'
import { fetchSandbox, shouldAsk } from '../../api/sandbox'
import type { SandboxInfo } from '../../api/sandbox'
import { Mark } from '../../components/ui/Mark'
import { useLimits } from '../../hooks/useSettings'
import { GateRoom } from './GateRoom'

/** What holds new work back, said where it is asked for: builders that cannot run a command because the closed room is not there, and a limit that is
 *  used up. Nothing is drawn while neither is so. `asking`: the window that asks for what is missing is open; when it closes, the room is read again. */
export function StartWaits({ asking }: { asking: boolean }): ReactElement | null {
  const [room, setRoom] = useState<SandboxInfo | null>(null)
  const [open, setOpen] = useState(false)
  const limits = useLimits()
  useEffect(() => {
    if (asking || open) return undefined
    let alive = true
    fetchSandbox().then((got) => alive && setRoom(got), () => undefined) // the run itself says what is wrong
    return () => {
      alive = false
    }
  }, [asking, open])

  // while the window still asks by itself, there is nothing to say twice
  const closed = room !== null && (room.state === 'needs_setup' || room.state === 'broken') && !room.bypass.on && !shouldAsk(room)
  const news = limits.state.status === 'ready' ? limitNews(limits.state.data) : null
  if (!closed && !news?.waits) return null
  return (
    <div className="st-waits k-t14">
      {closed && (
        <p className="k-row">
          <Mark state="ask" size={15} />
          <span>{room.setup.phase === 'running' ? 'The closed room for builders is being set up.' : 'No builder can run commands until the closed room is set up.'}</span>
          {room.setupPossible ? (
            <button type="button" className="k-lk blue" onClick={() => setOpen(true)}>
              Set it up
            </button>
          ) : (
            <Link className="k-lk blue" to="/logs?tab=health">
              See why
            </Link>
          )}
        </p>
      )}
      {news?.waits && (
        <p className="k-row">
          <Mark state="stop" size={15} />
          <span>{news.start}</span>
          <Link className="k-lk blue" to="/settings?group=usage">
            Open the limits
          </Link>
        </p>
      )}
      {open && <GateRoom onReady={() => setOpen(false)} onClose={() => setOpen(false)} />}
    </div>
  )
}
