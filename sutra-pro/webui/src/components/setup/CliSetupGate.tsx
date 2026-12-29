import { useEffect, useState } from 'react'
import type { ReactElement } from 'react'
import { useLocation } from 'react-router-dom'
import { CHAT_ROUTE, fetchSetup } from '../../api/cliSetup'
import { GateModel } from '../../screens/start/GateModel'

/** Asks for Claude where a chat is open and no model can answer (D685). "Not now" closes it: it asks again the next time such a page is opened, never
 *  twice for the same one. It asks the programs themselves, so one that was installed a minute ago counts. It says nothing while an install is already
 *  running, and nothing when the read fails: a broken read must never lock the owner out of a chat. Start and New project ask when a request is sent
 *  (screens/start/useGate). */
export function CliSetupGate(): ReactElement | null {
  const { pathname } = useLocation()
  const [missing, setMissing] = useState(false)
  useEffect(() => {
    setMissing(false)
    if (!CHAT_ROUTE.test(pathname)) return
    let current = true
    fetchSetup(true)
      .then((s) => current && setMissing(!s.ready && !s.providers.some((p) => p.job?.state === 'running')))
      .catch(() => undefined)
    return () => {
      current = false
    }
  }, [pathname])
  const close = (): void => setMissing(false)
  return missing ? <GateModel onReady={close} onClose={close} /> : null
}
