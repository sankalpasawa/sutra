import { useEffect, useRef } from 'react'
import type { ReactElement } from 'react'
import { useSearchParams } from 'react-router-dom'
import '../../styles/cli-setup.css'
import type { SetupJob, SetupProvider, SetupProviderInfo, StepState } from '../../api/cliSetup'
import { useCliSetup } from '../../hooks/useCliSetup'
import { Group } from './parts'

const MARK: Record<StepState, string> = { pending: '', running: '', waiting: '', done: '✓', failed: '!', skipped: '–' }
const STATE_WORDS: Record<StepState, string> = {
  pending: 'waiting its turn',
  running: 'in progress',
  waiting: 'waiting for you',
  done: 'done',
  failed: 'failed',
  skipped: 'not needed',
}

function pill(p: SetupProviderInfo): { text: string; tone: 'ok' | 'warn' | 'idle' } {
  if (p.installed && p.signedIn) return { text: 'Ready', tone: 'ok' }
  if (p.installed) return { text: 'Installed, not signed in', tone: 'warn' }
  return { text: 'Not installed', tone: 'idle' }
}

/** The steps of one install, each with its state in words (never colour alone), the link and code of a sign-in when it shows one, and the
 *  last lines the installer printed. */
function Progress({ job }: { job: SetupJob }): ReactElement {
  return (
    <div role="group" aria-label={`${job.label} setup`} aria-live="polite">
      <ol className="cs-steps">
        {job.steps.map((s) => (
          <li key={s.id} className="cs-step" data-state={s.state} data-step={s.id}>
            <span className="cs-mark" aria-hidden="true">
              {MARK[s.state]}
            </span>
            <span>
              <span className="cs-label">{s.label}</span> <span className="sg-hint">({STATE_WORDS[s.state]})</span>
              {s.detail && <span className="cs-detail">{s.detail}</span>}
              {s.state === 'waiting' && s.url && (
                <span className="cs-detail">
                  If no window opened, go to{' '}
                  <a className="sg-link" href={s.url} target="_blank" rel="noreferrer noopener">
                    {s.url}
                  </a>
                  {s.code && (
                    <>
                      {' '}
                      and enter <code className="cs-code">{s.code}</code>
                    </>
                  )}
                </span>
              )}
            </span>
          </li>
        ))}
      </ol>
      {job.state === 'failed' && (
        <p className="cs-fail" role="alert">
          {job.reason || 'The setup stopped.'}
        </p>
      )}
      {job.state === 'cancelled' && <p className="sg-hint">Stopped.</p>}
      {job.state === 'done' && (
        <p className="sg-ok-text" role="status">
          {job.label} is installed and signed in. You can open a chat now.
        </p>
      )}
      {job.log.length > 0 && job.state !== 'done' && (
        <pre className="cs-log" aria-label="Installer output">
          {job.log.slice(-8).join('\n')}
        </pre>
      )}
    </div>
  )
}

/** Settings > Set up a model (D638): installs the Claude Code or Codex command-line tool for the owner, step by step, then signs it in and checks it
 *  runs. Reached from the Settings index and from the question the shell asks when a chat has no model (/settings?group=setup&install=<provider>
 *  starts that install once, so the owner lands on the progress, not on a button to press again). */
export function SetupGroup(): ReactElement {
  const s = useCliSetup()
  const [params, setParams] = useSearchParams()
  const asked = params.get('install')
  const started = useRef(false)

  useEffect(() => {
    if (started.current || (asked !== 'claude' && asked !== 'codex') || !s.status) return
    started.current = true
    const target = s.status.providers.find((p) => p.name === asked)
    const next = new URLSearchParams(params)
    next.delete('install')
    setParams(next, { replace: true })
    if (target && !(target.installed && target.signedIn) && target.canInstall && target.job?.state !== 'running') s.begin(asked as SetupProvider)
  }, [asked, s, params, setParams])

  const running = s.running
  return (
    <Group
      id="setup"
      title="Set up a model"
      lede="Sutra Pro needs the Claude Code or the Codex command-line tool to run chats. If neither is on this computer, it can download, install and sign it in for you, and check that it answers."
    >
      {s.failed && !s.status && (
        <div className="set-empty sg-failed" role="alert">
          The setup state could not be read right now.{' '}
          <button type="button" className="sg-link" onClick={s.recheck}>
            Try again
          </button>
        </div>
      )}
      {!s.status && !s.failed && (
        <div className="set-empty" role="status">
          Looking for Claude Code and Codex…
        </div>
      )}
      {s.status && (
        <div className="cs-cards">
          {s.status.providers.map((p) => {
            const mine = p.job
            const tag = pill(p)
            const ready = p.installed && p.signedIn
            return (
              <section key={p.name} className="cs-card" data-provider={p.name} data-ready={ready}>
                <div className="cs-head">
                  <h3 className="cs-name">{p.label}</h3>
                  <span className="cs-pill" data-tone={tag.tone}>
                    {tag.text}
                  </span>
                </div>
                {p.path && p.installed && <span className="cs-detail">Found at {p.path}</span>}
                {!ready && !mine && p.canInstall && <span className="cs-detail">Sutra Pro installs it with: {p.how}.</span>}
                {!ready && !p.canInstall && <span className="cs-detail">{p.blocker}</span>}
                {mine && <Progress job={mine} />}
                <div className="cs-acts">
                  {!ready && p.canInstall && (
                    <button type="button" className="btn primary sg-btn" disabled={s.busy || running} onClick={() => s.begin(p.name)}>
                      {p.job?.state === 'running' ? 'Setting up…' : mine?.state === 'failed' || mine?.state === 'cancelled' ? 'Try again' : p.installed ? 'Sign in' : `Download and set up ${p.label}`}
                    </button>
                  )}
                  {mine?.state === 'running' && running && (
                    <button type="button" className="btn ghost sg-btn" onClick={() => s.stop(mine.id)}>
                      Stop
                    </button>
                  )}
                  {!ready && !running && (
                    <button type="button" className="btn ghost sg-btn" onClick={s.recheck}>
                      Check again
                    </button>
                  )}
                </div>
              </section>
            )
          })}
          {s.note && (
            <p className="cs-fail" role="alert">
              {s.note}
            </p>
          )}
        </div>
      )}
    </Group>
  )
}
