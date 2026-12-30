import { useState } from 'react'
import type { ReactElement, ReactNode } from 'react'
import { Link } from 'react-router-dom'
import type { LimitNews } from '../../api/limits'
import { whyNoStart } from '../../api/orgTeams'
import type { TeamRow } from '../../api/orgTeams'
import { shouldAsk } from '../../api/sandbox'
import { OpenRoom } from '../../components/sandbox/OpenRoom'
import { Mark } from '../../components/ui/Mark'
import { useSandbox } from '../../hooks/useSandbox'
import { useHeld } from '../../hooks/useSettings'
import { teamRoute } from '../../lib/routes'
import { GateRoom } from '../../components/setup/GateRoom'

/** What holds new work back, said where it is asked for: builders that cannot run a command because the closed room is not there, and a limit that is
 *  used up. So does the chosen `project` while it is at work or waits for you. Nothing is drawn while none is so. Above the box (`children`) stands that
 *  builders work outside of the closed room. `asking`: the window that asks for what is missing is open; when it closes, the room is read again.
 *  `limit`: the page has read that already. */
export function StartWaits({ asking, project, limit, children }: { asking: boolean; project?: TeamRow; limit?: LimitNews | null; children?: ReactNode }): ReactElement {
  const [open, setOpen] = useState(false)
  const sandbox = useSandbox(asking || open)
  const room = sandbox.info
  const read = useHeld(limit === undefined), news = limit === undefined ? read : limit

  // while the window still asks by itself, there is nothing to say twice
  const closed = room !== null && (room.state === 'needs_setup' || room.state === 'broken') && !room.bypass.on && !shouldAsk(room)
  const why = project ? whyNoStart(project) : ''
  const lines = (closed || news || why) && (
    <div className="st-waits k-t14">
      {project && why && (
        <p className="k-row">
          <Mark state={project.tone === 'needs' ? 'ask' : 'wait'} size={15} />
          <span>
            {project.name} {why}. A new request can begin when that is over.
          </span>
          <Link className="k-lk blue" to={teamRoute(project.id)}>
            Open it
          </Link>
        </p>
      )}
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
      {news && (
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
  return (
    <>
      {children && <OpenRoom room={sandbox} />}
      {children}
      {lines}
    </>
  )
}
