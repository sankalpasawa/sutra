import { useEffect, useState } from 'react'
import type { ReactElement } from 'react'
import { SETUP_LINK, fetchSetup } from '../../../api/cliSetup'
import type { SetupProvider } from '../../../api/cliSetup'
import { Button, LinkButton } from '../../../components/ui/Button'
import { Status } from '../../../components/ui/Mark'
import { useRun } from '../RunContext'
import { useGoOn } from './useGoOn'

/** A run that a sign-out stopped goes on in two steps: sign in, and go on. It says which of them is done. */
export function StopNote(): ReactElement | null {
  const { standing, state, run } = useRun()
  return standing.kind === 'signed-out' && !run ? <TwoSteps provider={/codex/i.test(state.error || state.outcome) ? 'codex' : 'claude'} /> : null
}

function TwoSteps({ provider }: { provider: SetupProvider }): ReactElement {
  const on = useGoOn()
  const [signedIn, setSignedIn] = useState<boolean | null>(null)
  useEffect(() => {
    let alive = true
    const look = (): void => {
      fetchSetup(true)
        .then((s) => alive && setSignedIn(s.providers.some((p) => p.name === provider && p.installed && p.signedIn)))
        .catch(() => undefined) // not known: the gate asks before it goes on
    }
    look()
    window.addEventListener('focus', look) // you come back from signing in
    return () => {
      alive = false
      window.removeEventListener('focus', look)
    }
  }, [provider])
  const name = provider === 'codex' ? 'Codex' : 'Claude'
  return (
    <div className="run-note">
      <span className="k-b6">To go on</span>
      <Status state={signedIn ? 'done' : 'ask'}>{signedIn ? `You are signed in to ${name}` : `Sign in to ${name}`}</Status>
      {signedIn === false && (
        <LinkButton small to={SETUP_LINK(provider)} icon="key">
          Sign in
        </LinkButton>
      )}
      <span className="k-gr" />
      {on.refused && (
        <span role="alert" className="k-t13 k-bad">
          {on.refused}
        </span>
      )}
      {on.can && (
        <Button look="primary" icon="play" disabled={on.busy || signedIn === false} onClick={on.start}>
          Go on
        </Button>
      )}
      {on.gate}
    </div>
  )
}
