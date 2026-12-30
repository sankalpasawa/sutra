import type { ReactElement } from 'react'
import { IconButton } from '../ui/Button'
import { Face } from '../ui/Face'
import { Icon } from '../ui/Icon'
import type { Person } from './Talk'

export type SessionState = 'running' | 'done' | 'unchecked' | 'unfinished' | 'failed' | 'stopped'

const STATE_WORDS: Record<SessionState, string> = {
  running: 'Running',
  done: 'Done',
  unchecked: 'Checks failed',
  unfinished: 'Not finished',
  failed: 'Failed',
  stopped: 'Stopped',
}

/** The head of a session in a column: whose it is, the model, how it stands, and its real facts. `state` is null while nothing is loaded. */
export function SessionHeader({ of, model, state, facts, onClose }: { of: Person; model: string; state: SessionState | null; facts: string; onClose?: () => void }): ReactElement {
  return (
    <header className="as-header">
      {of.face ? <Face kind={of.face} size={24} state={state === 'running' ? 'work' : 'idle'} /> : <Icon name={of.sign ?? 'code'} size={16} />}
      <div className="k-gr">
        <p className="as-by">
          <b className="k-b6 k-ell" title={of.name}>
            {of.name}
          </b>
          {model && <span className="k-t13 k-m k-ell">{model}</span>}
          {state !== null && (
            <span className={`k-t13 ${state === 'failed' ? 'k-bad' : 'k-m'}`} data-state={state}>
              {STATE_WORDS[state]}
            </span>
          )}
        </p>
        {facts && <p className="k-t12 k-m k-num">{facts}</p>}
      </div>
      {onClose && <IconButton icon="x" label="Close the session" onClick={onClose} />}
    </header>
  )
}
