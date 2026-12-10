import { useState } from 'react'
import type { ReactElement } from 'react'
import { createPortal } from 'react-dom'
import { useSandbox } from '../../hooks/useSandbox'
import { Dialog } from '../ui/Dialog'
import './sandbox.css'

/** What the owner is told about builder commands, on a PC where they are not fenced (D571). The first sentence is the server's (`builder_note`). */
export const BUILDER_EXPLAIN =
  'The sandbox covers real runs, test reruns and package installs. The commands builders run themselves (Bash, Write, Edit) are not fenced on Windows.'

/** The owner's switch "run without the sandbox" (D574): Windows only, and only while the sandbox is on and not ready. Off by default. Turning it on is a question (the dialog below);
 *  turning it off is one click. The server keeps it, and removes it the moment the sandbox is ready (a ready sandbox is always used), so it is asked again if the sandbox breaks later. */
export const BYPASS_HINT = 'On a PC that uses made-up data only, you can run real work without the sandbox.'
export const BYPASS_BUTTON = 'Run without the sandbox'
export const BYPASS_TITLE = 'Run without the sandbox on this PC?'
export const BYPASS_WARNING =
  'Commands the team runs will not be fenced: they can read and change what this Windows user can. Use it only with made-up data, or with a PC and folders you trust.'
export const BYPASS_YES = 'Yes, run without the sandbox'
export const BYPASS_CANCEL = 'Cancel'
export const BYPASS_STATUS = 'Not fenced'
export const BYPASS_ON = 'Real runs you start now are not run in the sandbox. Commands the team runs can read and change what this Windows user can.'
export const BYPASS_OFF = 'Turn it off'

/** The sandbox's state as it is now (not the stored setting), in plain words, with the way forward: the setup button when it could work here, "Check again", the setup's own progress
 *  and ending, the owner's switch to run without the sandbox (with its confirmation) or, while it is on, the status "Not fenced" and a one-click "Turn it off", and the honest line about
 *  builders: that they have no shell on this computer (D628), else (on Windows) that their commands are not fenced. Drawn by Settings > Engine and by a refused real run in the project chat. */
export function SandboxCard(): ReactElement {
  const { info, loaded, busy, note, setup, check, bypass } = useSandbox()
  const [asking, setAsking] = useState(false)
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
  const canSwitch = info.bypass.available && !info.bypass.on
  const yes = async (): Promise<void> => {
    await bypass(true) // the one PUT, with the explicit confirm; the card then shows the server's answer, or its refusal in words
    setAsking(false)
  }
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
      {info.bypass.on && (
        <p className="sbx-line sbx-unfenced" role="status">
          <span className="sbx-badge">{BYPASS_STATUS}</span> {BYPASS_ON}
        </p>
      )}
      {canSwitch && <p className="sbx-line sg-hint">{BYPASS_HINT}</p>}
      {/* D628: with no shell there are no builder commands to call unfenced, so the server's line replaces that note */}
      {info.builderShellOff ? (
        <p className="sbx-line sg-hint" data-builder-shell="off">
          {info.builderShellOff}
        </p>
      ) : (
        info.builderNote && (
          <p className="sbx-line sg-hint">
            {info.builderNote} {BUILDER_EXPLAIN}
          </p>
        )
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
          {canSwitch && (
            <button type="button" className="btn ghost sg-btn" disabled={busy} onClick={() => setAsking(true)}>
              {BYPASS_BUTTON}
            </button>
          )}
          {info.bypass.on && (
            <button type="button" className="btn ghost sg-btn" disabled={busy} onClick={() => void bypass(false)}>
              {BYPASS_OFF}
            </button>
          )}
        </div>
      )}
      {asking &&
        createPortal(
          <Dialog title={BYPASS_TITLE} onClose={() => setAsking(false)}>
            <div className="dlg-body">
              <p>{BYPASS_WARNING}</p>
            </div>
            <div className="dlg-acts">
              <button type="button" className="btn primary" disabled={busy} onClick={() => void yes()}>
                {BYPASS_YES}
              </button>
              <button type="button" className="btn ghost" disabled={busy} onClick={() => setAsking(false)}>
                {BYPASS_CANCEL}
              </button>
            </div>
          </Dialog>,
          document.body,
        )}
    </div>
  )
}
