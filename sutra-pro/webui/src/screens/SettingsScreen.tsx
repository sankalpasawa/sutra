import type { ReactElement } from 'react'
import { useState } from 'react'
import { useSettings } from '../hooks/useSettings'
import { getTheme, setTheme, type Theme } from '../lib/theme'
import type { ProviderStatus } from '../api/types'

function money(usd: number | null | undefined): string {
  if (usd == null) return '—'
  return `$${usd.toFixed(2)}`
}
function num(n: number | null | undefined): string {
  return n == null ? '—' : n.toLocaleString()
}

const THEMES: { key: Theme; label: string }[] = [
  { key: 'system', label: 'System' },
  { key: 'light', label: 'Light' },
  { key: 'dark', label: 'Dark' },
]

function ProviderCard({ p }: { p: ProviderStatus }): ReactElement {
  const dot = p.signedIn && p.health.state === 'ok' ? 'ok' : p.installed ? 'warn' : 'idle'
  const state = !p.installed ? 'Not installed' : p.signedIn ? 'Signed in' : 'Not signed in'
  return (
    <div className="set-prov">
      <div className="set-prov-hd">
        <span className={`set-dot ${dot}`} />
        <span className="set-prov-name">{p.name}</span>
        {p.version && <span className="set-prov-ver">v{p.version}</span>}
        <span className="set-prov-state">{state}</span>
      </div>
      {p.detail && <div className="set-prov-detail">{p.detail}</div>}
      <div className="set-prov-today">
        <span>
          <b>{num(p.today.calls)}</b> calls
        </span>
        <span>
          <b>{num(p.today.tokens)}</b> tokens
        </span>
        <span>
          <b>{money(p.today.usd)}</b> today
        </span>
      </div>
    </div>
  )
}

/** Settings &amp; logs — the owner's connectors, what the agents have spent, how
 *  the app is set up, and the theme. Connectors + usage + about come live from
 *  /api/connectors/status, /api/usage, /api/health + /api/config (mock fallback);
 *  the theme control writes through lib/theme. */
export function SettingsScreen(): ReactElement {
  const { providers, usage, appInfo } = useSettings()
  const [theme, setThemeState] = useState<Theme>(() => getTheme())

  const pickTheme = (t: Theme): void => {
    setTheme(t)
    setThemeState(t)
  }

  return (
    <div className="set">
      <div className="topbar set-top">
        <div>
          <h1 className="bric">Settings &amp; logs</h1>
          <div className="sub">Your connectors, what the agents have spent, and how Sutra Pro is set up on this machine.</div>
        </div>
      </div>

      <div className="set-scroll">
        <section className="set-section">
          <h2 className="set-h2">Connectors</h2>
          <div className="set-provs">
            {providers === null ? (
              <div className="set-prov set-skel" aria-busy="true" />
            ) : providers.length === 0 ? (
              <div className="set-empty">No connectors detected.</div>
            ) : (
              providers.map((p) => <ProviderCard key={p.name} p={p} />)
            )}
          </div>
        </section>

        <section className="set-section">
          <h2 className="set-h2">Usage &amp; cost</h2>
          <div className="set-tiles">
            <div className="set-tile">
              <div className="set-tile-n">{num(usage?.totals.calls)}</div>
              <div className="set-tile-l">calls</div>
            </div>
            <div className="set-tile">
              <div className="set-tile-n">{money(usage?.totals.usd)}</div>
              <div className="set-tile-l">spent</div>
            </div>
            <div className="set-tile">
              <div className="set-tile-n">{num(usage?.totals.tokensIn)}</div>
              <div className="set-tile-l">tokens in</div>
            </div>
            <div className="set-tile">
              <div className="set-tile-n">{num(usage?.totals.tokensOut)}</div>
              <div className="set-tile-l">tokens out</div>
            </div>
          </div>
          {usage && usage.rows.length > 0 ? (
            <table className="set-table">
              <thead>
                <tr>
                  <th>Provider</th>
                  <th>Model</th>
                  <th className="r">Cost</th>
                  <th className="r">Tokens</th>
                  <th className="r">Time</th>
                </tr>
              </thead>
              <tbody>
                {usage.rows.map((r, i) => (
                  <tr key={i}>
                    <td>{r.provider ?? '—'}</td>
                    <td className="set-mono">{r.model ?? '—'}</td>
                    <td className="r">{money(r.usd)}</td>
                    <td className="r">{num((r.tokensIn ?? 0) + (r.tokensOut ?? 0))}</td>
                    <td className="r">{r.seconds != null ? `${r.seconds.toFixed(1)}s` : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div className="set-empty">No calls yet. Usage appears here once your agents start working.</div>
          )}
        </section>

        <section className="set-section">
          <h2 className="set-h2">Appearance</h2>
          <div className="set-seg" role="group" aria-label="Theme">
            {THEMES.map((t) => (
              <button
                key={t.key}
                type="button"
                className={`set-seg-btn ${theme === t.key ? 'on' : ''}`}
                aria-pressed={theme === t.key}
                onClick={() => pickTheme(t.key)}
              >
                {t.label}
              </button>
            ))}
          </div>
        </section>

        <section className="set-section">
          <h2 className="set-h2">About this app</h2>
          <dl className="set-kv">
            <div>
              <dt>Version</dt>
              <dd>{appInfo ? appInfo.version : '—'}</dd>
            </div>
            <div>
              <dt>Database schema</dt>
              <dd>{appInfo ? `v${appInfo.schema}` : '—'}</dd>
            </div>
            <div>
              <dt>Connector</dt>
              <dd>{appInfo?.connector ?? '—'}</dd>
            </div>
            <div>
              <dt>Engine</dt>
              <dd>{appInfo?.engine ?? '—'}</dd>
            </div>
            <div>
              <dt>Data folder</dt>
              <dd className="set-mono">{appInfo?.dataDir || '—'}</dd>
            </div>
            <div>
              <dt>Network</dt>
              <dd>{appInfo ? (appInfo.offline ? 'Offline' : 'Online') : '—'}</dd>
            </div>
          </dl>
        </section>
      </div>
    </div>
  )
}
