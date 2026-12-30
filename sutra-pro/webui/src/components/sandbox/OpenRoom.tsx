import type { ReactElement } from 'react'
import type { UseSandbox } from '../../hooks/useSandbox'
import { Button } from '../ui/Button'
import { Mark } from '../ui/Mark'
import './sandbox.css'

/** Work without the closed room was allowed (D574): the line stands until the room is closed again, because a switch that was turned on once is soon forgotten. */
export function OpenRoom({ room }: { room: UseSandbox }): ReactElement | null {
  if (!room.info?.bypass.on) return null
  return (
    <section className="k-cd sbx-open" aria-label="The closed room is open">
      <Mark state="bad" />
      <div className="k-gr k-t14">
        Builders can touch every file of this computer.
        {room.note && (
          <div className="k-bad" role="alert">
            {room.note}
          </div>
        )}
      </div>
      <Button small disabled={room.busy} onClick={() => void room.bypass(false)}>
        Close it again
      </Button>
    </section>
  )
}
