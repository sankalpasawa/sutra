import { useState } from 'react'
import type { ReactElement } from 'react'
import { createPortal } from 'react-dom'
import { useSandbox } from '../../hooks/useSandbox'
import type { UseSandbox } from '../../hooks/useSandbox'
import { Button } from '../ui/Button'
import { Confirm } from '../ui/Dialog'
import './sandbox.css'

/** What the owner is told about builder commands, on Windows (D571, D768). The first sentence is the server's (`builder_note`): it says whether they run in the sandbox now. */
export const BUILDER_EXPLAIN =
  'The closed room covers real runs, test reruns, package installs and the commands builders run. The files builders write go only into their own folder.'

/** The owner's switch "run without the sandbox" (D574): Windows only, and only while the sandbox is on and not ready. Off by default. Turning it on is a question (the dialog below);
 *  turning it off is one click. The server keeps it, and removes it the moment the sandbox is ready (a ready sandbox is always used), so it is asked again if the sandbox breaks later. */
export const BYPASS_HINT = 'On a PC that uses made-up data only, you can run real work without the closed room.'
export const BYPASS_BUTTON = 'Run without the closed room'
export const BYPASS_TITLE = 'Run without the closed room on this PC?'
export const BYPASS_WARNING =
  'Commands the team runs will not be fenced: they can read and change what this Windows user can. Use it only with made-up data, or with a PC and folders you trust.'
export const BYPASS_YES = 'Yes, run without it'
export const BYPASS_CANCEL = 'Cancel'
export const BYPASS_STATUS = 'Not fenced'
export const BYPASS_ON = 'Real runs you start now are not run in the closed room. Commands the team runs can read and change what this Windows user can.'
export const BYPASS_OFF = 'Turn it off'

/** The sandbox's state as it is now (not the stored setting), in plain words, with the way forward: the setup button when it could work here, "Check again", the setup's own progress
 *  and ending, the owner's switch to run without the sandbox (with its confirmation) or, while it is on, the status "Not fenced" and a one-click "Turn it off", and (on Windows) the
 *  honest line about builder commands. Drawn by Settings > Engine and by a refused real run in the project chat. */
export function SandboxCard(): ReactElement {
  return <SandboxState sandbox={useSandbox()} />
}

/** The same, for a page that reads the sandbox itself (Settings, Engine says it in the closed group too). */
export function SandboxState({ sandbox }: { sandbox: UseSandbox }): ReactElement {
  const { info, loaded, busy, note, setup, check, bypass } = sandbox
  const [asking, setAsking] = useState(false)
  if (!loaded) return <p className="sbx-line k-m">Looking at the closed room…</p>
  if (!info) {
    return (
      <div className="sbx" data-state="unreadable">
        <p className="sbx-line" role="alert">
          The closed room could not be looked at.
        </p>
        <div className="sbx-acts">
          <Button disabled={busy} onClick={() => void check()}>
            Check again
          </Button>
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
      {canSwitch && <p className="sbx-line k-m">{BYPASS_HINT}</p>}
      {info.builderNote && (
        <p className="sbx-line k-m">
          {info.builderNote} {BUILDER_EXPLAIN}
        </p>
      )}
      {(windows || info.setupPossible) && (
        <div className="sbx-acts">
          {info.setupPossible && (
            <Button disabled={busy || running} onClick={() => void setup()}>
              Set up the closed room
            </Button>
          )}
          {windows && (
            <Button disabled={busy || running} onClick={() => void check()}>
              Check again
            </Button>
          )}
          {canSwitch && (
            <Button disabled={busy} onClick={() => setAsking(true)}>
              {BYPASS_BUTTON}
            </Button>
          )}
          {info.bypass.on && (
            <Button disabled={busy} onClick={() => void bypass(false)}>
              {BYPASS_OFF}
            </Button>
          )}
        </div>
      )}
      {asking &&
        createPortal(<Confirm bad title={BYPASS_TITLE} text={BYPASS_WARNING} yes={BYPASS_YES} no={BYPASS_CANCEL} busy={busy} onYes={() => void yes()} onClose={() => setAsking(false)} />, document.body)}
    </div>
  )
}
