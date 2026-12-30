import { useEffect, useRef } from 'react'
import type { ReactElement } from 'react'
import { Link } from 'react-router-dom'
import { CLAUDE_PAGE, SETUP_LINK } from '../../api/cliSetup'
import type { SetupStep, StepState } from '../../api/cliSetup'
import { useCliSetup } from '../../hooks/useCliSetup'
import { Button } from '../../components/ui/Button'
import { Dialog } from '../../components/ui/Dialog'
import { Mark } from '../../components/ui/Mark'
import type { State } from '../../components/ui/Mark'
import '../../styles/start-page.css'

const MARK: Record<StepState, State> = { pending: 'next', running: 'live', waiting: 'ask', done: 'done', failed: 'bad', skipped: 'done' }
const OVER: ReadonlySet<StepState> = new Set(['done', 'skipped'])

/** Several steps of the server's job as one: what runs or went wrong first, done only when all are. */
function join(steps: SetupStep[], done: boolean): { state: State; detail: string } {
  if (done) return { state: 'done', detail: '' }
  const now = steps.find((s) => s.state === 'failed') ?? steps.find((s) => s.state === 'running' || s.state === 'waiting') ?? steps.find((s) => !OVER.has(s.state))
  if (!now) return { state: steps.length ? 'done' : 'next', detail: '' }
  // between two steps of one line the line goes on: it is not "not started" again
  const begun = now.state === 'pending' && steps.some((s) => OVER.has(s.state))
  return { state: begun ? 'live' : MARK[now.state], detail: now.detail }
}

/** Claude is missing, or nobody is signed in: gets it, opens the sign-in and tries it, one line per step (D685). Nothing is downloaded before the
 *  owner presses the button. `kept` says that a request waits behind this window. */
export function GateModel({ kept, onReady, onClose }: { kept?: boolean; onReady: () => void; onClose: () => void }): ReactElement {
  const s = useCliSetup()
  const claude = s.status?.providers.find((p) => p.name === 'claude')
  const job = claude?.job ?? null
  const ready = s.status?.ready === true
  useEffect(() => {
    if (ready) onReady()
  }, [ready, onReady])

  const steps = job?.steps ?? []
  const some = (...ids: string[]): SetupStep[] => steps.filter((x) => ids.includes(x.id))
  const get = join(some('download', 'install', 'locate'), claude?.installed === true && !some('download', 'install', 'locate').some((x) => x.state === 'running'))
  const sign = join(some('sign_in'), claude?.signedIn === true)
  const test = join(some('verify'), false)
  const waiting = steps.find((x) => x.id === 'sign_in' && x.state === 'waiting')
  const running = job?.state === 'running'
  const over = job?.state === 'failed' || job?.state === 'cancelled'

  // the installer opens the page itself; the button opens it again when it was closed or blocked
  const openPage = (): void => void (waiting?.url && window.open(waiting.url, '_blank', 'noopener'))
  const main = running
    ? { label: 'Sign in', off: !waiting?.url, go: openPage }
    : { label: over ? 'Try again' : claude?.installed ? 'Sign in' : 'Get Claude Code', off: !claude?.canInstall || s.busy, go: () => s.begin('claude') }

  // this computer cannot run the installer: the owner gets it from its own page, then says that it is there
  const byHand = !!claude && !claude.canInstall && !claude.installed
  const line = (state: State, head: string, text: string): ReactElement => (
    <li>
      <Mark state={state} />
      <div className="k-gr">
        <div className="k-b5">{head}</div>
        <div className="k-t13 k-m k-wrap">{text}</div>
      </div>
    </li>
  )
  const looked = useRef(false)
  const wrong = s.note || (over ? job?.reason || 'It stopped before the end.' : '') || (claude && !claude.canInstall && !byHand ? claude.blocker : '') || (s.failed && !s.status ? 'Sutra Pro could not look whether Claude is here.' : '')
  return (
    <Dialog
      title="The teams need Claude to work"
      width={520}
      onClose={onClose}
      foot={
        <>
          <Button
            look="ghost"
            icon="folder"
            title="Look again for a Claude Code that is on this computer"
            onClick={() => {
              looked.current = true
              void s.recheck()
            }}
          >
            I have it already
          </Button>
          <span className="k-gr" />
          <Button look="ghost" onClick={onClose}>
            Not now
          </Button>
          {byHand ? (
            <a className="btn primary" href={CLAUDE_PAGE} target="_blank" rel="noreferrer noopener">
              Get it from claude.com
            </a>
          ) : (
            <Button look="primary" disabled={main.off} onClick={main.go}>
              {main.label}
            </Button>
          )}
        </>
      }
    >
      <p>{kept ? 'Your request is kept. It starts as soon as Claude is here.' : 'You can write as soon as Claude is here.'}</p>
      <ul className="gt-steps" aria-live="polite">
        {line(get.state, 'Getting Claude Code', get.detail || (get.state === 'done' ? 'It is on this computer' : byHand ? 'It cannot be installed from here on this computer. Get it from its page, then press “I have it already”.' : 'From claude.ai, then it installs itself'))}
        {line(sign.state, 'Sign in', sign.detail || (sign.state === 'done' ? 'Signed in' : 'A page opens. Use the account that has your plan.'))}
        {line(test.state, 'A last look', test.detail || 'That it runs, and that you are signed in. It costs nothing.')}
      </ul>
      {waiting?.code && (
        <p className="k-t13">
          The page asks for this code: <b className="k-num">{waiting.code}</b>
        </p>
      )}
      {looked.current && !running && !claude?.installed && s.status && (
        <p className="k-t13 k-m" role="status">
          It was not found where programs usually are.{' '}
          <Link className="k-lk blue" to={SETUP_LINK()} onClick={onClose}>
            Say where it is
          </Link>
        </p>
      )}
      {wrong && (
        <p className="k-t13 k-bad" role="alert">
          {wrong}
        </p>
      )}
    </Dialog>
  )
}
