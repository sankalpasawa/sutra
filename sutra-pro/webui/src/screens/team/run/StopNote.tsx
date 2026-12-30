import { useEffect, useState } from 'react'
import type { ReactElement } from 'react'
import { SETUP_LINK, fetchSetup } from '../../../api/cliSetup'
import type { SetupProvider } from '../../../api/cliSetup'
import { Button, LinkButton } from '../../../components/ui/Button'
import { Icon } from '../../../components/ui/Icon'
import { Mark, Status } from '../../../components/ui/Mark'
import { Card } from '../map/RunCard'
import { useRun } from '../RunContext'
import { useGoOn } from './useGoOn'
import type { GoOn } from './useGoOn'

/** A run that a sign-out stopped goes on in two steps: sign in, and go on. A bar over the plan and the files says which of them is done; on the map a card. */
export function StopNote(): ReactElement | null {
  const { standing, run } = useRun()
  return standing.kind === 'signed-out' && !run ? <Bar /> : null
}

/** `signedIn`: null while nobody knows. The gate asks again before it goes on. */
function useTwoSteps(): { provider: SetupProvider; name: string; signedIn: boolean | null; on: GoOn } {
  const { state } = useRun()
  const on = useGoOn()
  const provider: SetupProvider = /codex/i.test(state.error || state.outcome) ? 'codex' : 'claude'
  const [signedIn, setSignedIn] = useState<boolean | null>(null)
  useEffect(() => {
    let alive = true
    const look = (): void => {
      fetchSetup(true)
        .then((s) => alive && setSignedIn(s.providers.some((p) => p.name === provider && p.installed && p.signedIn)))
        .catch(() => undefined)
    }
    look()
    window.addEventListener('focus', look) // you come back from signing in
    return () => {
      alive = false
      window.removeEventListener('focus', look)
    }
  }, [provider])
  return { provider, name: provider === 'codex' ? 'Codex' : 'Claude', signedIn, on }
}

const SignIn = ({ provider }: { provider: SetupProvider }): ReactElement => (
  <LinkButton small to={SETUP_LINK(provider)} icon="key">
    Sign in
  </LinkButton>
)
const Refused = ({ words }: { words: string }): ReactElement | null =>
  words ? (
    <span role="alert" className="k-t13 k-bad">
      {words}
    </span>
  ) : null

function Bar(): ReactElement {
  const { provider, name, signedIn, on } = useTwoSteps()
  return (
    <div className="run-note">
      <span className="k-b6">To go on</span>
      <Status state={signedIn ? 'done' : 'ask'}>{signedIn ? `You are signed in to ${name}` : `Sign in to ${name}`}</Status>
      {signedIn === false && <SignIn provider={provider} />}
      <span className="k-gr" />
      <Refused words={on.refused} />
      {on.can && (
        <Button look="primary" icon="play" disabled={on.busy || signedIn === false} onClick={on.start}>
          Continue
        </Button>
      )}
      {on.gate}
    </div>
  )
}

/** The same two steps beside the circles. */
export function StopCard({ folded }: { folded: boolean }): ReactElement {
  const { provider, name, signedIn, on } = useTwoSteps()
  return (
    <Card
      label="To go on"
      folded={folded}
      unfolded
      sign={
        <span className="k-avx" aria-hidden="true">
          <Icon name="key" size={14} />
        </span>
      }
      title="To go on"
      sub={signedIn ? 'The first of two things is done.' : 'Two things, one after the other.'}
    >
      <ul className="rm-list steps">
        <li>
          <Mark state={signedIn ? 'done' : 'next'} size={15} label={signedIn ? 'done' : undefined} />
          <span className="k-gr">{`Sign in to ${name}`}</span>
          {signedIn === false && <SignIn provider={provider} />}
        </li>
        <li>
          <Mark state="next" size={15} />
          <span className="k-gr">Go on from there</span>
          {on.can && (
            <Button small look="primary" icon="play" disabled={on.busy || signedIn === false} onClick={on.start}>
              Continue
            </Button>
          )}
        </li>
      </ul>
      <Refused words={on.refused} />
      {on.gate}
    </Card>
  )
}
