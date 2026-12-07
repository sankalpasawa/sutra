import { useEffect, useState } from 'react'
import type { ReactElement } from 'react'
import { shouldAsk } from '../../api/sandbox'
import { useSandbox } from '../../hooks/useSandbox'
import { Dialog } from '../ui/Dialog'
import './sandbox.css'

/** The words of the question (D571), plain, no jargon: what it is for, what it does to the PC, and that Windows asks once. */
export const PROMPT_TITLE = 'Set up the sandbox on this PC?'
export const PROMPT_WHY =
  'Sutra Pro runs real work in a sandbox so it cannot touch your other files or the network freely. Without it, real runs do not start.'
export const PROMPT_WHAT = 'Setting it up adds a local sandbox user and its rules to this PC, once. Windows will ask for permission once.'
export const PROMPT_RUNNING_HINT = 'You can close this window; the setup goes on.'

/** Once per page load, no matter how often the shell mounts: a question is never asked twice in a session. */
let asked = false

/** The shell's one up-front question: on Windows, when the sandbox needs its one-time setup, setup could work here, and the owner has not said
 *  "Not now" (the server remembers that), a dialog asks "Yes, set it up" or "Not now". Yes is the explicit click (one POST, one Windows prompt, never
 *  silent) and the dialog then shows the progress and the ending in words. Not now, Escape and the close control all mean Not now: the server keeps
 *  the answer. It is drawn only after the first read answered, as an overlay, so nothing behind it moves. Never on macOS or Linux, never when the
 *  sandbox is ready, off on purpose or broken, never when this PC cannot allow it. */
export function SandboxPrompt(): ReactElement | null {
  const box = useSandbox()
  const [open, setOpen] = useState(false)
  const { info } = box

  useEffect(() => {
    if (!asked && info && shouldAsk(info)) {
      asked = true
      setOpen(true)
    }
  }, [info])

  if (!open || !info) return null
  const idle = info.setup.phase === 'idle'
  const running = info.setup.phase === 'running'
  const close = (): void => {
    setOpen(false)
    if (idle) void box.notNow() // "Not now": kept by the server. After a Yes, closing only hides the window.
  }
  return (
    <Dialog title={PROMPT_TITLE} onClose={close}>
      <div className="dlg-body">
        {idle ? (
          <>
            <p>{PROMPT_WHY}</p>
            <p>{PROMPT_WHAT}</p>
          </>
        ) : (
          <>
            {info.setup.sentence && <p role="status">{info.setup.sentence}</p>}
            {running && <p className="sbx-line sg-hint">{PROMPT_RUNNING_HINT}</p>}
          </>
        )}
        {box.note && (
          <p role="alert" className="sbx-note">
            {box.note}
          </p>
        )}
      </div>
      <div className="dlg-acts">
        {idle ? (
          <>
            <button type="button" className="btn primary" disabled={box.busy} onClick={() => void box.setup()}>
              Yes, set it up
            </button>
            <button type="button" className="btn ghost" disabled={box.busy} onClick={close}>
              Not now
            </button>
          </>
        ) : (
          !running && (
            <>
              <button type="button" className="btn ghost" disabled={box.busy} onClick={() => void box.check()}>
                Check again
              </button>
              <button type="button" className="btn primary" onClick={close}>
                Done
              </button>
            </>
          )
        )}
      </div>
    </Dialog>
  )
}
