import { useState } from 'react'
import type { ReactElement } from 'react'
import {
  CLI_PATH_REFUSED,
  CONN_STATE_DOT,
  CONN_STATE_LABEL,
  TEST_REFUSED,
  failureWords,
  saveCliPath,
  testConnector,
  testWords,
} from '../../api/settings'
import type { ConnectorDetail } from '../../api/settings'
import { useConnectors, useWriter } from '../../hooks/useSettings'
import { useCodexSignIn } from '../../hooks/useCodexSignIn'
import { PlanMeter, planLine } from '../../components/ui/PlanMeter'
import { Group, LoadState, WriteLine } from './parts'

function num(n: number): string {
  return n.toLocaleString()
}

/** Codex device sign-in: start → show the link + one-time code → poll until signed in. Shown only for Codex while it
 *  is not signed in. On success the connectors are read again so the card flips to Ready. */
function CodexSignIn({ onSignedIn }: { onSignedIn: () => void }): ReactElement {
  const s = useCodexSignIn(onSignedIn)
  if (s.phase === 'signed_in') {
    return <p className="set-prov-detail sg-ok-text">Signed in. Codex is ready.</p>
  }
  if (s.phase === 'pending' && s.start) {
    return (
      <div className="set-signin" role="group" aria-label="Codex sign-in">
        <p className="sg-hint">
          Open this link and enter the one-time code to sign Codex in. This window checks every few seconds and flips to Ready by itself.
        </p>
        <p className="set-signin-row">
          <a className="sg-link" href={s.start.url} target="_blank" rel="noreferrer noopener">
            {s.start.url}
          </a>
        </p>
        <p className="set-signin-row">
          <span className="sg-label">Code</span>
          <code className="set-code">{s.start.code}</code>
        </p>
        <div className="sg-row">
          <span className="sg-status" role="status" aria-live="polite">
            Waiting for you to sign in…
          </span>
          <button type="button" className="btn ghost sg-btn" onClick={s.cancel}>
            Cancel
          </button>
        </div>
      </div>
    )
  }
  return (
    <div className="sg-row">
      <button type="button" className="btn primary sg-btn" disabled={s.busy} onClick={s.begin}>
        {s.phase === 'starting' ? 'Starting…' : 'Sign in to Codex'}
      </button>
      {s.note && (
        <span className={`sg-status ${s.phase === 'failed' || s.phase === 'expired' ? 'error' : ''}`} role="status" aria-live="polite">
          {s.note}
        </span>
      )}
    </div>
  )
}

/** The CLI-path chooser: write the full path of a provider's command-line file, or forget the choice. */
function CliPath({ provider, onSaved }: { provider: string; onSaved: () => void }): ReactElement {
  const w = useWriter()
  const [path, setPath] = useState('')
  const save = (value: string | null): void => {
    void w.run(
      () => saveCliPath(provider, value),
      (r) => {
        onSaved()
        return value === null
          ? 'Forgotten. The command found on your PATH is used again.'
          : r.installed
            ? `Using ${r.path}.`
            : `Saved ${r.path}, but it could not be run yet.`
      },
      (err) => failureWords(err, 'That file could not be saved. Try again.', CLI_PATH_REFUSED),
      'cli',
    )
  }
  return (
    <details className="set-cli">
      <summary className="sg-link">Choose the command-line file</summary>
      <p className="sg-hint">
        By default Sutra Pro runs the command it finds on your PATH. Point it at a specific file if you keep more than one, or if it is not on the
        PATH.
      </p>
      <div className="sg-row">
        <input
          className="sg-input sg-grow"
          type="text"
          autoComplete="off"
          spellCheck={false}
          placeholder="~/.local/bin/claude"
          value={path}
          aria-label={`Command-line file for ${provider}`}
          onChange={(e) => setPath(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              save(path)
            }
          }}
        />
        <button type="button" className="btn primary sg-btn" disabled={w.busy || path.trim() === ''} onClick={() => save(path)}>
          Use this file
        </button>
        <button
          type="button"
          className="btn ghost sg-btn"
          disabled={w.busy}
          onClick={() => {
            setPath('')
            save(null)
          }}
        >
          Forget
        </button>
      </div>
      <WriteLine note={w.note} target="cli" />
    </details>
  )
}

function ProviderCard({ p, onChanged }: { p: ConnectorDetail; onChanged: () => void }): ReactElement {
  const w = useWriter()
  const [result, setResult] = useState<string>('')
  const runTest = (): void => {
    setResult('')
    void w.run(
      () => testConnector(p.name),
      (t) => {
        setResult(testWords(t))
        return ''
      },
      (err) => failureWords(err, `${p.label} did not answer. Try again.`, TEST_REFUSED),
      'test',
    )
  }
  return (
    <div className="set-prov" data-provider={p.name} data-state={p.state}>
      <div className="set-prov-hd">
        <span className={`set-dot ${CONN_STATE_DOT[p.state]}`} />
        <span className="set-prov-name">{p.label}</span>
        {p.version && <span className="set-prov-ver">v{p.version}</span>}
        <span className="set-prov-state">{CONN_STATE_LABEL[p.state]}</span>
      </div>
      {p.detail && <div className="set-prov-detail">{p.detail}</div>}
      {planLine(p.quota) && <div className="set-prov-detail sg-mono">{planLine(p.quota)}</div>}
      <PlanMeter quota={p.quota} />
      <div className="set-prov-today">
        <span>
          <b>{num(p.today.calls)}</b> calls
        </span>
        <span>
          <b>{num(p.today.tokens)}</b> tokens
        </span>
        <span>
          <b>${p.today.usd.toFixed(2)}</b> today
        </span>
      </div>
      {p.choosable && p.name === 'codex' && p.state !== 'ready' && <CodexSignIn onSignedIn={onChanged} />}
      {p.choosable && (
        <div className="sg-row set-prov-acts">
          <button type="button" className="btn ghost sg-btn" disabled={w.busy || p.state === 'not_installed'} onClick={runTest}>
            {w.busy ? 'Testing…' : 'Test connection'}
          </button>
          {result ? (
            <span className="sg-status ok" role="status" aria-live="polite">
              {result}
            </span>
          ) : (
            <WriteLine note={w.note} target="test" />
          )}
        </div>
      )}
      {p.choosable && <CliPath provider={p.name} onSaved={onChanged} />}
    </div>
  )
}

/** Connectors: each AI provider on this machine — its sign-in and health (Ready / Not signed in / Limited / Out of
 *  quota), its plan windows, a one-call Test, the Codex device sign-in and the command-line-file chooser.
 *  GET /api/connectors/status; the test, sign-in and path writes are the owner's own clicks. */
export function ConnectorsGroup(): ReactElement {
  const res = useConnectors()
  const data = res.state.status === 'ready' ? res.state.data : null
  return (
    <Group id="connectors" title="Connectors">
      <LoadState state={res.state} what="the connectors" onRetry={() => void res.reload()} />
      {data && (
        <div className="set-provs">
          {data.length === 0 ? (
            <div className="set-empty">No connectors detected.</div>
          ) : (
            data.map((p) => <ProviderCard key={p.name} p={p} onChanged={() => void res.reload()} />)
          )}
        </div>
      )}
    </Group>
  )
}
