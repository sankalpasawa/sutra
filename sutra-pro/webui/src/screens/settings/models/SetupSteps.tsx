import type { ReactElement, ReactNode } from 'react'
import type { SetupJob, SetupStep, StepState } from '../../../api/cliSetup'
import { CopyButton } from '../../../components/ui/CopyButton'
import { Icon } from '../../../components/ui/Icon'
import { Mark } from '../../../components/ui/Mark'
import type { State } from '../../../components/ui/Mark'

const MARKS: Record<StepState, State> = { pending: 'next', running: 'live', waiting: 'ask', done: 'done', skipped: 'done', failed: 'bad' }
const WORDS: Record<StepState, string> = { pending: 'not started', running: 'going on', waiting: 'waits for you', done: 'done', skipped: 'not needed', failed: 'did not work' }

function Line({ state, name, sub, end }: { state: StepState; name: ReactNode; sub?: ReactNode; end?: ReactNode }): ReactElement {
  return (
    <li className="mk-step" data-state={state}>
      <Mark state={MARKS[state]} size={16} label={WORDS[state]} />
      <div className="k-gr">
        <div className={`k-t14 ${state === 'pending' ? 'k-m' : 'k-b5'}`}>{name}</div>
        {sub && <div className="k-t13 k-m">{sub}</div>}
      </div>
      {end}
    </li>
  )
}

/** The page a sign-in opened, and the code it asks for. */
export function SignInLine({ url, code, detail }: { url: string; code: string; detail?: string }): ReactElement {
  return (
    <Line
      state="waiting"
      name="Sign in on the page that opened"
      sub={
        code ? (
          <>
            The page asks for this code: <span className="st-code k-b6 mk-code">{code}</span> <CopyButton value={code} label="Code" className="k-lk blue" />
          </>
        ) : (
          detail
        )
      }
      end={
        url ? (
          <a className="btn" href={url} target="_blank" rel="noreferrer noopener">
            <Icon name="open" size={14} />
            Open the page again
          </a>
        ) : undefined
      }
    />
  )
}

/** What a step is called once it is done. */
const DONE: Record<string, string> = { download: 'Downloaded', install: 'Installed', locate: 'Connected to Sutra Pro', sign_in: 'Signed in', verify: 'It runs' }

function one(s: SetupStep): ReactElement {
  if (s.state === 'waiting' && s.id === 'sign_in') return <SignInLine key={s.id} url={s.url} code={s.code} detail={s.detail} />
  const name = (s.state === 'done' && DONE[s.id]) || s.label
  const sub = s.detail || (s.id === 'verify' && s.state === 'pending' ? 'It looks whether the program answers. That costs nothing.' : '')
  return <Line key={s.id} state={s.state} name={name} sub={sub === name ? '' : sub} />
}

/** The steps of one set-up as the server runs them, with the page and the code of the sign-in, and what the installer printed for whoever wants to read it. */
export function SetupSteps({ job }: { job: SetupJob }): ReactElement {
  return (
    <div role="group" aria-label={`Setting up ${job.label}`} aria-live="polite">
      <ol className="mk-steps">{job.steps.map(one)}</ol>
      {job.state === 'failed' && (
        <p className="k-t14 k-bad" role="alert">
          {job.reason || 'It stopped before it was ready.'}
        </p>
      )}
      {job.state === 'cancelled' && <p className="k-t13 k-m">You stopped it. Nothing else was changed.</p>}
      {job.log.length > 0 && job.state !== 'done' && (
        <details className="mk-log">
          <summary className="k-t13 k-m">What the installer says</summary>
          <pre className="k-cb">{job.log.slice(-8).join('\n')}</pre>
        </details>
      )}
    </div>
  )
}
