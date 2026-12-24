import type { ReactElement } from 'react'
import { CopyButton } from '../ui/CopyButton'
import { Icon } from '../ui/Icon'

export type SessionMode = 'conversation' | 'raw' | 'terminal'
export type SessionState = 'running' | 'done' | 'unchecked' | 'unfinished' | 'failed' | 'stopped'

export interface SessionHeaderProps {
  /** who the session belongs to ("Identity", "Writer", "Claude session") */
  name: string
  /** the chip after the name: "function · claude-sonnet" */
  chip: string
  /** null while nothing is loaded (no chip then) */
  state: SessionState | null
  mode: SessionMode
  onMode: (mode: SessionMode) => void
  /** `cd <cwd> && claude --resume <uuid>`; null when the chat row did not record them (no button then) */
  resume: string | null
  /** real facts only: started, duration, tokens, a recorded cost */
  meta: string[]
  onClose?: () => void
}

const STATE_WORDS: Record<SessionState, string> = {
  running: 'Running',
  done: 'Done',
  unchecked: 'Checks failed',
  unfinished: 'Not finished',
  failed: 'Failed',
  stopped: 'Stopped',
}

/** The header of a session: letter badge, name and chip, state, then (right) the mode switch, "Open in Claude Code" and close.
 *  Focus order is name area (not focusable), mode switch, resume, close. Controls share one height (`--control-h-sm`). */
export function SessionHeader({ name, chip, state, mode, onMode, resume, meta, onClose }: SessionHeaderProps): ReactElement {
  const letter = (name.trim().charAt(0) || 'C').toUpperCase()
  return (
    <header className="as-header">
      <div className="as-header-row as-row">
        <span className="as-letter" aria-hidden="true">
          {letter}
        </span>
        <div className="as-who">
          <span className="as-name trunc" title={name}>
            {name}
          </span>
          {chip !== '' && (
            <span className="as-chip trunc" title={chip}>
              {chip}
            </span>
          )}
          {state !== null && (
            <span className={`as-state as-state-${state}`} data-state={state}>
              {state === 'running' && (
                <span className="as-dots" aria-hidden="true">
                  <span />
                  <span />
                  <span />
                </span>
              )}
              {STATE_WORDS[state]}
            </span>
          )}
        </div>
        <div className="as-controls">
          <div className="as-switch" role="group" aria-label="View">
            <button type="button" className="as-btn" aria-pressed={mode === 'conversation'} onClick={() => onMode('conversation')}>
              Conversation
            </button>
            <button type="button" className="as-btn" aria-pressed={mode === 'raw'} onClick={() => onMode('raw')}>
              Raw
            </button>
            <button type="button" className="as-btn" aria-pressed={mode === 'terminal'} onClick={() => onMode('terminal')}>
              Terminal
            </button>
          </div>
          {resume !== null && (
            <CopyButton
              label="Claude Code command"
              value={resume}
              text="Open in Claude Code"
              ariaLabel="Open in Claude Code: copy the command that resumes this session"
              className="as-btn"
            />
          )}
          {onClose && (
            <button type="button" className="as-btn as-btn-icon" onClick={onClose} aria-label="Close the session">
              <Icon name="close" size={14} />
            </button>
          )}
        </div>
      </div>
      {meta.length > 0 && <p className="as-meta as-num">{meta.join(' · ')}</p>}
    </header>
  )
}
