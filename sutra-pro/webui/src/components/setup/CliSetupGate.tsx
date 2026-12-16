import { useEffect, useState } from 'react'
import type { ReactElement } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { CHAT_ROUTE, SETUP_LINK, fetchSetup } from '../../api/cliSetup'
import type { SetupProvider, SetupStatus } from '../../api/cliSetup'
import { Dialog } from '../ui/Dialog'

export const GATE_TITLE = 'Sutra Pro needs a model to run this'
export const GATE_WHY =
  'Chats and projects run on the Claude Code or the Codex command-line tool, and neither is set up on this computer yet. Sutra Pro can download and install one for you, sign you in and check that it works. It takes a few minutes.'
export const GATE_SIGN_IN = 'A model is installed but not signed in yet. Sutra Pro can walk you through signing in.'

/** The question the shell asks (D685) when the owner opens a chat, a project or a team and no model can run: "Should I download it or not?"
 *  Yes goes to Settings > Set up a model and starts that install there, so the progress is on screen; "Not now" closes it (it asks again the next
 *  time a chat is opened, never twice for the same page). It asks the CLIs themselves (a status command, no model call), so a CLI installed in Terminal a minute ago counts; it says nothing while an install is already
 *  running, and says nothing when the read fails: a broken read must never lock the owner out of a chat. */
export function CliSetupGate(): ReactElement | null {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const [status, setStatus] = useState<SetupStatus | null>(null)

  useEffect(() => {
    setStatus(null)
    if (!CHAT_ROUTE.test(pathname)) return
    let current = true
    fetchSetup(true)
      .then((s) => {
        if (current && !s.ready && !s.providers.some((p) => p.job?.state === 'running')) setStatus(s)
      })
      .catch(() => undefined)
    return () => {
      current = false
    }
  }, [pathname])

  if (!status) return null
  const choices = status.providers.filter((p) => p.canInstall)
  const installedOnly = status.providers.find((p) => p.installed && !p.signedIn)
  const close = (): void => setStatus(null)
  const go = (provider?: SetupProvider): void => {
    setStatus(null)
    navigate(SETUP_LINK(provider))
  }
  return (
    <Dialog title={GATE_TITLE} onClose={close}>
      <div className="dlg-body">
        <p>{installedOnly ? GATE_SIGN_IN : GATE_WHY}</p>
        {choices.length === 0 && !installedOnly && <p>{status.providers.map((p) => p.blocker).filter(Boolean)[0]}</p>}
      </div>
      <div className="dlg-acts">
        {installedOnly ? (
          <button type="button" className="btn primary" onClick={() => go(installedOnly.name)}>
            Sign in to {installedOnly.label}
          </button>
        ) : (
          choices.map((p, i) => (
            <button key={p.name} type="button" className={i === 0 ? 'btn primary' : 'btn'} onClick={() => go(p.name)}>
              Download {p.label}
            </button>
          ))
        )}
        {choices.length === 0 && !installedOnly && (
          <button type="button" className="btn primary" onClick={() => go()}>
            Open setup
          </button>
        )}
        <button type="button" className="btn ghost" onClick={close}>
          Not now
        </button>
      </div>
    </Dialog>
  )
}
