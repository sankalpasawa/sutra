import type { ReactElement } from 'react'
import { useSandbox } from '../../hooks/useSandbox'
import './sandbox.css'

/** What the owner is told about builder commands, on a PC where they are not fenced (D571). The first sentence is the server's (`builder_note`). */
export const BUILDER_EXPLAIN =
  'The sandbox covers real runs, test reruns and package installs. The commands builders run themselves (Bash, Write, Edit) are not fenced on Windows.'
/** The way out for a PC that uses made-up data only (the server's refusal of a real run says the same). */
export const WITHOUT_SANDBOX = 'To run without a sandbox on a PC that uses made-up data, set J2_SANDBOX=0 and start Sutra Pro again.'

/** The sandbox's state as it is now (not the stored setting), in plain words, with the way forward: the setup button when it could work here, "Check again", the setup's own progress
 *  and ending, and (on Windows) the honest line about builder commands. Drawn by Settings > Engine and by a refused real run in the project chat. */
export function SandboxCard(): ReactElement {
  const { info, loaded, busy, note, setup, check } = useSandbox()
  if (!loaded) return <p className="sbx-line sg-hint">Reading the sandbox…</p>
  if (!info) {
    return (
      <div className="sbx" data-state="unreadable">
        <p className="sbx-line" role="alert">
          The sandbox state could not be read.
        </p>
        <div className="sbx-acts">
          <button type="button" className="btn ghost sg-btn" disabled={busy} onClick={() => void check()}>
            Check again
          </button>
        </div>
      </div>
    )
  }
  const windows = info.platform === 'win32'
  const running = info.setup.phase === 'running'
  return (
    <div className="sbx" data-state={info.state}>
      <p className="sbx-line">{info.reason}</p>
      {info.setup.sentence && (
        <p className="sbx-line" role="status">
          {info.setup.sentence}
        </p>
      )}
      {note && (
        <p className="sbx-line sbx-note" role="alert">
          {note}
        </p>
      )}
      {windows && (info.state === 'needs_setup' || info.state === 'broken') && <p className="sbx-line sg-hint">{WITHOUT_SANDBOX}</p>}
      {info.builderNote && (
        <p className="sbx-line sg-hint">
          {info.builderNote} {BUILDER_EXPLAIN}
        </p>
      )}
      {(windows || info.setupPossible) && (
        <div className="sbx-acts">
          {info.setupPossible && (
            <button type="button" className="btn primary sg-btn" disabled={busy || running} onClick={() => void setup()}>
              Set up the sandbox
            </button>
          )}
          {windows && (
            <button type="button" className="btn ghost sg-btn" disabled={busy || running} onClick={() => void check()}>
              Check again
            </button>
          )}
        </div>
      )}
    </div>
  )
}
