import '../styles/settings-groups.css'
import type { ReactElement } from 'react'
import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useSettings, useTeams } from '../hooks/useSettings'
import { getTheme, setTheme, type Theme } from '../lib/theme'
import type { ProviderStatus } from '../api/types'
import { GROUPS, Group, groupDomId, type GroupId } from './settings/parts'
import { ModelsGroup } from './settings/ModelsGroup'
import { WorkdirGroup } from './settings/WorkdirGroup'
import { LimitsGroup, NoticesGroup } from './settings/LimitsGroups'
import { RecurringGroup } from './settings/RecurringGroup'
import { NotesGroup } from './settings/NotesGroup'
import { EngineGroup } from './settings/EngineGroup'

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

const isGroup = (v: string | null): v is GroupId => GROUPS.some((g) => g.id === v)
/** How long after a jump the scroll position does not move the index (the jump's own scroll would). */
const JUMP_HOLD_MS = 900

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

/** Settings &amp; logs — every setting of Sutra Pro on this machine, in groups: connectors, models, the working folder,
 *  usage, limits, notifications, recurring work, notes, the engine, appearance and the app itself. Each group reads its
 *  own /api/* route and writes through it (see api/settings.ts, api/engineSettings.ts); in vite dev / tests the groups
 *  show sample data and save nothing. The index on the left jumps to a group; /settings?group=<id> opens at one. */
export function SettingsScreen(): ReactElement {
  const { providers, usage, appInfo, failed } = useSettings()
  const teams = useTeams()
  const [theme, setThemeState] = useState<Theme>(() => getTheme())
  const [params, setParams] = useSearchParams()
  const asked = params.get('group')
  const [active, setActive] = useState<GroupId>(isGroup(asked) ? asked : GROUPS[0].id)
  const scrollRef = useRef<HTMLDivElement>(null)
  const navRef = useRef<HTMLElement>(null)
  const jumped = useRef<{ id: string; at: number }>({ id: '', at: 0 })
  const frame = useRef(0)

  // A link to /settings?group=<id> (from anywhere in the app) opens at that group.
  useEffect(() => {
    if (!isGroup(asked)) return
    setActive(asked)
    if (jumped.current.id === asked) return // the index already scrolled there
    jumped.current = { id: asked, at: Date.now() }
    document.getElementById(groupDomId(asked))?.scrollIntoView?.({ block: 'start' })
  }, [asked])

  useEffect(
    () => () => {
      if (frame.current && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(frame.current)
    },
    [],
  )

  // In a narrow window the index is a row that scrolls sideways: keep the current group's button in view.
  useEffect(() => {
    const nav = navRef.current
    const btn = nav?.querySelector<HTMLElement>('[aria-current="true"]')
    if (!nav || !btn || nav.scrollWidth <= nav.clientWidth) return
    const b = btn.getBoundingClientRect()
    const n = nav.getBoundingClientRect()
    if (b.left < n.left || b.right > n.right) nav.scrollLeft += b.left - n.left - 16
  }, [active])

  const jump = (id: GroupId): void => {
    setActive(id)
    jumped.current = { id, at: Date.now() }
    const reduce = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
    document.getElementById(groupDomId(id))?.scrollIntoView?.({ block: 'start', behavior: reduce ? 'auto' : 'smooth' })
    setParams({ group: id }, { replace: true })
  }

  /** The index follows the scroll: the current group is the last one whose top has passed the top of the pane. */
  const onScroll = (): void => {
    if (frame.current || typeof requestAnimationFrame !== 'function') return
    frame.current = requestAnimationFrame(() => {
      frame.current = 0
      const box = scrollRef.current
      if (!box || Date.now() - jumped.current.at < JUMP_HOLD_MS) return
      const top = box.getBoundingClientRect().top + 40
      let current: GroupId = GROUPS[0].id
      for (const g of GROUPS) {
        const el = document.getElementById(groupDomId(g.id))
        if (el && el.getBoundingClientRect().top <= top) current = g.id
      }
      setActive(current)
    })
  }

  const pickTheme = (t: Theme): void => {
    setTheme(t)
    setThemeState(t)
  }

  return (
    <div className="set">
      <div className="topbar set-top">
        <div>
          <h1 className="bric">Settings &amp; logs</h1>
          <div className="sub">
            Your connectors and models, what the agents have spent and may spend, their standing work, and how Sutra Pro is set up on this
            machine.
          </div>
        </div>
        <Link to="/logs" className="btn">
          Logs &amp; diagnostics
        </Link>
      </div>

      <div className="sg-body">
        <nav className="sg-index" aria-label="Settings groups" ref={navRef}>
          {GROUPS.map((g) => (
            <button key={g.id} type="button" aria-current={active === g.id ? 'true' : undefined} onClick={() => jump(g.id)}>
              {g.label}
            </button>
          ))}
        </nav>

        <div className="set-scroll sg-scroll" ref={scrollRef} onScroll={onScroll}>
          <div className="sg-inner">
            <Group id="connectors" title="Connectors">
              <div className="set-provs">
                {failed.providers ? (
                  <div className="set-empty" role="alert">
                    The connectors could not be read right now.
                  </div>
                ) : providers === null ? (
                  <div className="set-prov set-skel" aria-busy="true" />
                ) : providers.length === 0 ? (
                  <div className="set-empty">No connectors detected.</div>
                ) : (
                  providers.map((p) => <ProviderCard key={p.name} p={p} />)
                )}
              </div>
            </Group>

            <ModelsGroup providers={providers} />

            <WorkdirGroup />

            <Group id="usage" title="Usage & cost">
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
              {failed.usage ? (
                <div className="set-empty" role="alert">
                  Usage could not be read right now.
                </div>
              ) : usage && usage.rows.length > 0 ? (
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
              ) : usage ? (
                <div className="set-empty">No calls yet. Usage appears here once your agents start working.</div>
              ) : (
                <div className="set-empty" role="status">
                  Reading usage…
                </div>
              )}
            </Group>

            <LimitsGroup />

            <NoticesGroup />

            <RecurringGroup teams={teams.state} />

            <NotesGroup />

            <EngineGroup teams={teams.state} dataDir={appInfo?.dataDir ?? ''} />

            <Group id="appearance" title="Appearance">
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
            </Group>

            <Group id="about" title="About this app">
              {failed.appInfo && (
                <div className="set-empty" role="alert">
                  The app’s details could not be read right now.
                </div>
              )}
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
            </Group>
          </div>
        </div>
      </div>
    </div>
  )
}
