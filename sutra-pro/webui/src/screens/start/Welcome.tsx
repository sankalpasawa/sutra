import type { ReactElement } from 'react'
import { useEffect, useRef } from 'react'
import { humanBytes, modelName } from '../../api/welcome'
import type { WelcomeFacts, WelcomeModel } from '../../api/welcome'
import { useWelcome } from '../../hooks/useWelcome'
import '../../styles/start-home.css'

/** The first-run welcome card (old welcome.js). Four facts read from this machine, each a reading:
 *  which model can answer, where the files are, what leaves the computer, what Sutra does alone. A
 *  focus-trapped modal; "Got it" stores the acknowledgement, "Not now" hides it for this load. */
function ModelRow({ m }: { m: WelcomeModel }): ReactElement {
  const name = modelName(m.name)
  if (m.state === 'ready') {
    return (
      <li className="sw-model" data-state="ready">
        <b>{name}</b> <span className="sw-chip sw-ok">Ready</span>
      </li>
    )
  }
  if (m.state === 'stub') {
    return (
      <li className="sw-model" data-state="stub">
        <b>{name}</b> <span className="sw-why">{m.why}</span>
      </li>
    )
  }
  return (
    <li className="sw-model" data-state={m.state === 'blocked' ? 'blocked' : 'not_ready'}>
      <b>{name}</b> <span className="sw-chip sw-bad">{m.state === 'blocked' ? 'Waiting' : 'Cannot answer'}</span>{' '}
      <span className="sw-why">{m.why}</span>
      {m.fix && (
        <span className="sw-fix">
          To fix it: <code>{m.fix}</code>
        </span>
      )}
    </li>
  )
}

function Facts({ facts }: { facts: WelcomeFacts }): ReactElement {
  const answering = facts.models.some((m) => m.state === 'ready' || m.state === 'stub')
  const head =
    facts.models.length === 0
      ? 'Sutra could not read which models are installed on this machine.'
      : answering
        ? 'These models can answer on this machine:'
        : 'Nothing can answer yet. Until one of these is set up, a message will not get a reply:'
  const usd = facts.autonomy.usd_budget
  const budget = usd && usd > 0 ? `inside a budget of $${Number.isInteger(usd) ? usd : usd.toFixed(2)} (API price) for each run` : 'inside a budget for each run'
  const mail =
    facts.autonomy.send_mode === 'live'
      ? 'Emails a team writes are sent for real (you can change that in Settings, Engine).'
      : facts.autonomy.send_mode === 'dry-run'
        ? 'Emails Sutra writes are drafts: nothing is sent. A program a team builds asks you before it sends anything.'
        : ''
  return (
    <>
      <section className="sw-fact">
        <h3>
          <span className="sw-num" aria-hidden="true">
            1
          </span>{' '}
          Which model answers
        </h3>
        <p>{head}</p>
        {facts.models.length > 0 && (
          <ul className="sw-models">
            {facts.models.map((m) => (
              <ModelRow key={m.name} m={m} />
            ))}
          </ul>
        )}
      </section>

      <section className="sw-fact">
        <h3>
          <span className="sw-num" aria-hidden="true">
            2
          </span>{' '}
          Where your files are
        </h3>
        <p>
          {facts.data.dir ? (
            <>
              Everything lives in one folder: <code className="sw-dir">{facts.data.dir}</code>.
            </>
          ) : (
            'Everything lives in one folder on this computer.'
          )}
        </p>
        <p>
          The database is {humanBytes(facts.data.db_bytes)}; {humanBytes(facts.data.free_bytes)} is free on that disk.
          {facts.data.backup && (
            <>
              {' '}
              Back it up any time with <code>{facts.data.backup}</code>.
            </>
          )}
        </p>
      </section>

      <section className="sw-fact">
        <h3>
          <span className="sw-num" aria-hidden="true">
            3
          </span>{' '}
          What leaves this computer
        </h3>
        <p>
          Your messages go only to the Claude or Codex program on this computer, signed in with your own subscription.
          Sutra never uses an API key and refuses one if it finds it.
        </p>
        {facts.egress.scrub !== false && (
          <p>
            Anything shaped like a key, token or password is removed from a chat message before it leaves. No usage data
            is sent to Sutra.
          </p>
        )}
      </section>

      <section className="sw-fact">
        <h3>
          <span className="sw-num" aria-hidden="true">
            4
          </span>{' '}
          What Sutra does alone, and what it asks
        </h3>
        <p>
          Teams plan and work by themselves {budget}. When one needs a decision or hits a limit it asks you in{' '}
          <b>Attention</b> and waits; it does not guess.
        </p>
        {mail && <p>{mail}</p>}
      </section>
    </>
  )
}

export function Welcome(): ReactElement | null {
  const { facts, gotIt, notNow } = useWelcome()
  const boxRef = useRef<HTMLDivElement>(null)
  const gotItRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (facts) gotItRef.current?.focus({ preventScroll: true })
  }, [facts])

  if (!facts) return null

  // keep Tab inside the dialog; Esc is "Not now"
  function onKeyDown(e: React.KeyboardEvent): void {
    if (e.key === 'Escape') {
      e.preventDefault()
      notNow()
      return
    }
    if (e.key !== 'Tab') return
    const items = Array.from(boxRef.current?.querySelectorAll('button') ?? [])
    if (items.length === 0) return
    const first = items[0]
    const last = items[items.length - 1]
    const active = document.activeElement
    if (e.shiftKey && active === first) {
      e.preventDefault()
      last.focus()
    } else if (!e.shiftKey && active === last) {
      e.preventDefault()
      first.focus()
    }
  }

  return (
    <div className="sw-overlay" onKeyDown={onKeyDown}>
      <div className="sw-box" role="dialog" aria-modal="true" aria-labelledby="sw-title" ref={boxRef} tabIndex={-1}>
        <h2 id="sw-title" className="bric">
          Welcome to Sutra Pro
        </h2>
        <p className="sw-lead">Four things to know before your first message. The first two were read from this computer just now.</p>
        <Facts facts={facts} />
        <div className="sw-acts">
          <button type="button" className="btn primary sw-got" ref={gotItRef} onClick={gotIt}>
            Got it
          </button>
          <button type="button" className="btn ghost sw-later" onClick={notNow}>
            Not now
          </button>
          <span className="sw-hint">Got it hides this for good. Not now hides it until you reload.</span>
        </div>
      </div>
    </div>
  )
}
