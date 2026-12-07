import type { ReactElement } from 'react'
import './chat-controls.css'

/** The one control that sits above a chat's message box: Pause (a project) or Stop (a team's run), with the words of a refusal under it.
 *  What the button does is the page's own (`onClick`); this only draws it where the owner's hand already is. */
export function ChatControls({ label, busy, error, note, onClick }: { label: string; busy: boolean; error?: string; note?: string; onClick: () => void }): ReactElement {
  return (
    <div className="chat-controls">
      <button type="button" className="btn ghost ctl" disabled={busy} onClick={onClick}>
        <span className="lbl">{busy ? 'Sending…' : label}</span>
      </button>
      {note && !error && (
        <span className="chat-controls-note ok" role="status">
          {note}
        </span>
      )}
      {error && (
        <span className="chat-controls-note" role="alert">
          {error}
        </span>
      )}
    </div>
  )
}
