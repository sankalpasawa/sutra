import { useEffect, useState } from 'react'
import type { ReactElement } from 'react'
import { useSandbox } from '../../hooks/useSandbox'
import { Button } from '../../components/ui/Button'
import { Dialog } from '../../components/ui/Dialog'
import { Fold } from '../../components/ui/Fold'
import { Icon } from '../../components/ui/Icon'
import { Mark } from '../../components/ui/Mark'
import '../../styles/start-page.css'

/** The closed room of the builders is not set up on this Windows PC (D571): the one press that does it, with one question of Windows. "Not now" is
 *  kept by the server, so it is not asked again by itself; Escape and the X only close it, and the next request asks again. Working without it (D574) stands folded away behind its own warning, and only when the
 *  server allows it. */
export function GateRoom({ onReady, onClose }: { onReady: () => void; onClose: () => void }): ReactElement {
  const { info, busy, note, setup, notNow, bypass } = useSandbox()
  const [without, setWithout] = useState(false)
  const phase = info?.setup.phase ?? 'idle'
  const ready = info?.state === 'ready' || info?.bypass.on === true
  useEffect(() => {
    if (ready) onReady()
  }, [ready, onReady])

  const later = (): void => {
    if (phase === 'idle') void notNow()
    onClose()
  }
  const failed = phase === 'cancelled' || phase === 'blocked' || phase === 'failed'
  return (
    <Dialog
      title="Set up the closed room for builders?"
      width={520}
      onClose={onClose}
      foot={
        <>
          <Button look="ghost" onClick={later}>
            Not now
          </Button>
          <Button look="primary" disabled={busy || !info || phase === 'running'} onClick={() => void setup()}>
            {failed ? 'Try again' : 'Set it up'}
          </Button>
        </>
      }
    >
      <p>Builders run programs. In a closed room they can touch only the folder of their own project.</p>
      <div className="gt-steps">
        <div className="k-row gt-line" aria-live="polite">
          <Mark state={phase === 'running' ? 'live' : failed ? 'bad' : 'ask'} />
          <div className="k-gr">
            <div className="k-b5">{phase === 'running' ? 'Setting it up' : 'Windows asks you once'}</div>
            <div className="k-t13 k-m">{info?.setup.sentence ?? 'Say yes in the window that opens. It takes about a minute.'}</div>
          </div>
        </div>
      </div>
      {note && (
        <p className="k-t13 k-bad" role="alert">
          {note}
        </p>
      )}
      {info?.bypass.available && (
        <div>
          <button type="button" className="k-lk k-row k-m gt-fold" aria-expanded={without} onClick={() => setWithout((on) => !on)}>
            <Icon name="down" size={14} />
            Work without it
          </button>
          <Fold open={without}>
            <div className="k-cd gt-risk">
              <p>Then a builder could read and change any file that you can. Do this only on a computer with nothing important on it.</p>
              <Button look="bad" disabled={busy} onClick={() => void bypass(true)}>
                I understand, work without it
              </Button>
            </div>
          </Fold>
        </div>
      )}
    </Dialog>
  )
}
