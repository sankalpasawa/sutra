import { useEffect, useRef, useState } from 'react'
import type { KeyboardEvent, ReactElement, ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { quietNodeView } from '../../api/node'
import type { AtomView, NodeView } from '../../api/node'
import { useNode } from '../../hooks/useNode'
import { useTeamQuiet } from '../../hooks/useTeamQuiet'
import { teamRoute } from '../../lib/routes'
import { LiveChat } from '../chat/LiveChat'
import { AgentSession } from '../session/AgentSession'
import { Icon } from '../ui/Icon'
import { Pill } from '../ui/Pill'
import { StandingRules } from './StandingRules'
import '../../styles/node-drawer.css'

type DrawerTab = 'details' | 'chat' | 'session'
const TABS: Array<{ id: DrawerTab; label: string }> = [
  { id: 'details', label: 'Details' },
  { id: 'chat', label: 'Chat' },
  { id: 'session', label: 'Session' },
]

const FOCUSABLE = 'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])'

/** A right-side drawer for one graph node: a Details tab (goal, task, context, work
 *  atoms, constraints, hands-to, usage), a Chat tab (the one shared LiveChat, bound to the
 *  node's chat session) and a Session tab (the node's Claude session, AgentSession).
 *  Drop-in: `<NodeDrawer nodeId={id} onClose={fn} />`. Esc closes it, focus is trapped
 *  while it is open and returns to where it was on close. In the served app both tabs
 *  read the real endpoints; there is never a sample node. */
export function NodeDrawer({ nodeId, onClose }: { nodeId: string; onClose: () => void }): ReactElement {
  const state = useNode(nodeId)
  const [tab, setTab] = useState<DrawerTab>('details')
  const panelRef = useRef<HTMLDivElement>(null)

  // Focus trap + return (kept local so the drawer is self-contained).
  useEffect(() => {
    const returnTo = document.activeElement as HTMLElement | null
    const first = panelRef.current?.querySelector<HTMLElement>(FOCUSABLE)
    ;(first ?? panelRef.current)?.focus()
    return () => returnTo?.focus?.()
  }, [])

  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') {
      e.stopPropagation()
      onClose()
      return
    }
    if (e.key !== 'Tab' || !panelRef.current) return
    const items = Array.from(panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE))
    if (items.length === 0) return
    const firstEl = items[0]
    const lastEl = items[items.length - 1]
    const active = document.activeElement
    if (e.shiftKey && active === firstEl) {
      e.preventDefault()
      lastEl.focus()
    } else if (!e.shiftKey && active === lastEl) {
      e.preventDefault()
      firstEl.focus()
    }
  }

  const read = state.status === 'ready' ? state.node : null
  const quiet = useTeamQuiet(read && read.status === 'running' && read.deptId ? [read.deptId] : []) // D621: the verdict the graph and the cards use, read once for all of them
  const node = read && quietNodeView(read, quiet)
  const heading = node ? node.title : 'Node'

  return (
    <div className="nodedrawer-overlay" onMouseDown={onClose}>
      <aside
        className="nodedrawer"
        role="dialog"
        aria-modal="true"
        aria-label={`${heading} details`}
        ref={panelRef}
        tabIndex={-1}
        onKeyDown={onKeyDown}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <header className="nd-head">
          <div className="nd-head-main">
            <h2 className="nd-title bric">{heading}</h2>
            {node && (
              <div className="nd-sub">
                <span className="nd-kind">{node.kindWord}</span>
                <Pill tone={node.tone} dot>
                  {node.statusWord}
                </Pill>
              </div>
            )}
          </div>
          <button type="button" className="iconbtn nd-close" aria-label="Close" onClick={onClose}>
            <Icon name="close" />
          </button>
        </header>

        {node && node.detail && <p className="nd-now">{node.detail}</p>}

        <div className="nd-tabs" role="tablist" aria-label="Node">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              id={`nd-tab-${t.id}`}
              aria-selected={tab === t.id}
              aria-controls={`nd-panel-${t.id}`}
              className={`nd-tab${tab === t.id ? ' on' : ''}`}
              onClick={() => setTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className={`nd-body${tab === 'details' ? '' : ' nd-body-fill'}`}>
          {state.status === 'loading' && <p className="nd-muted">Loading this node…</p>}
          {state.status === 'missing' && <p className="nd-muted">This node no longer exists.</p>}
          {state.status === 'error' && (
            <div className="nd-error" role="alert">
              <p>{state.message}</p>
              <button type="button" className="btn" onClick={state.reload}>
                Try again
              </button>
            </div>
          )}

          {node && tab === 'details' && (
            <div role="tabpanel" id="nd-panel-details" aria-labelledby="nd-tab-details">
              <DetailsTab node={node} />
            </div>
          )}
          {node && tab === 'chat' && (
            <div role="tabpanel" id="nd-panel-chat" aria-labelledby="nd-tab-chat" className="nd-chatpanel">
              {node.sessionId ? (
                <LiveChat sid={node.sessionId} variant="node" who={nodeWho(node)} deptId={node.deptId ?? undefined} />
              ) : (
                <p className="nd-muted nd-nochat">{NO_CHAT}</p>
              )}
            </div>
          )}
          {node && tab === 'session' && (
            <div role="tabpanel" id="nd-panel-session" aria-labelledby="nd-tab-session" className="nd-chatpanel">
              {node.sessionId ? <AgentSession sessionId={node.sessionId} variant="inline" /> : <p className="nd-muted nd-nochat">{NO_CHAT}</p>}
            </div>
          )}
        </div>
      </aside>
    </div>
  )
}

const NO_CHAT = 'This node has no chat yet.'

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1)
}

/** Who the chat is with: the function's name, else the node's own label. */
const nodeWho = (node: NodeView): string => (node.fn ? capitalize(node.fn) : node.label)

function Section({ title, children }: { title: string; children: ReactNode }): ReactElement {
  return (
    <section className="nd-sec">
      <h3 className="nd-sec-title">{title}</h3>
      {children}
    </section>
  )
}

const emptyLine = (text: string): ReactElement => <p className="nd-empty">{text}</p>

function DetailsTab({ node }: { node: NodeView }): ReactElement {
  return (
    <div className="nd-details">
      {node.usage && <p className="nd-usage">{node.usage}</p>}
      {node.stats && <p className="nd-stats">{node.stats}</p>}

      {node.isFunction && (
        <Section title="Goal">{node.goal ? <p>{node.goal}</p> : emptyLine('No goal on record.')}</Section>
      )}

      <Section title="Task">
        {node.task ? <p>{node.task}</p> : node.isFunction ? emptyLine('No standing task.') : emptyLine('—')}
        {node.liveTask && node.liveTask.title && (
          <p className="nd-working">
            Working for: {node.liveTask.title}
            {node.liveTask.status && <span className="nd-muted"> ({node.liveTask.status})</span>}
          </p>
        )}
        {node.waitOn && <p className="nd-wait">Waiting on {node.waitOn}</p>}
      </Section>

      {node.isFunction && (
        <Section title="Context">
          {node.context.length ? (
            <ul className="nd-list">
              {node.context.map((c, i) => (
                <li key={i}>{c}</li>
              ))}
            </ul>
          ) : (
            emptyLine('Nothing on record.')
          )}
        </Section>
      )}

      <Section title={`Work atoms${node.atomsTotal ? ` (${node.atomsTotal})` : ''}`}>
        {node.atoms.length ? (
          <div className="nd-atoms">
            {node.atoms.map((a) => (
              <AtomCard key={a.id} atom={a} />
            ))}
          </div>
        ) : (
          emptyLine('No work atoms yet.')
        )}
      </Section>

      {node.isFunction && (
        <Section title="Constraints">
          {node.constraints.length ? (
            <ul className="nd-list nd-dont">
              {node.constraints.map((c, i) => (
                <li key={i}>{c}</li>
              ))}
            </ul>
          ) : (
            emptyLine('None on record.')
          )}
        </Section>
      )}

      {node.isFunction && (
        <Section title="Hands to">
          {node.handsTo.length ? (
            <div className="nd-chips">
              {node.handsTo.map((h, i) => (
                <span key={i} className="nd-chip">
                  {h}
                </span>
              ))}
            </div>
          ) : (
            emptyLine('No hand-offs.')
          )}
        </Section>
      )}

      {/* A team's standing rules: add / remove the lines its agents always follow. */}
      {node.kind === 'department' && node.deptId && (
        <Section title="Standing rules">
          <StandingRules deptId={node.deptId} />
        </Section>
      )}

      {/* A function's work lives in its agent panel on the team page. */}
      {node.goAgent && node.deptId && (
        <p className="nd-gotab">
          <Link className="linkbtn" to={teamRoute(node.deptId, { agent: node.goAgent.fn })}>
            {node.goAgent.label}
          </Link>
        </p>
      )}
    </div>
  )
}

function AtomCard({ atom }: { atom: AtomView }): ReactElement {
  return (
    <details className="nd-atom" data-state={atom.state}>
      <summary>
        <Pill tone={atom.tone}>{atom.stateWord}</Pill>
        {atom.attempt >= 1 && <span className="nd-atom-try">attempt {atom.attempt} of 3</span>}
        <span className="nd-atom-goal">{atom.goal}</span>
        <code className="nd-code">{atom.shortId}</code>
      </summary>
      {atom.constraints.length > 0 && (
        <div className="nd-atom-row">
          <b>Constraints</b>
          <ul className="nd-list">
            {atom.constraints.map((c, i) => (
              <li key={i}>{c}</li>
            ))}
          </ul>
        </div>
      )}
      {atom.context.length > 0 && (
        <div className="nd-atom-row">
          <b>Context</b>
          <ul className="nd-list">
            {atom.context.map((c, i) => (
              <li key={i}>{c}</li>
            ))}
          </ul>
        </div>
      )}
      <div className="nd-atom-row">
        <b>Output</b>{' '}
        {atom.made.length > 0 ? (
          <ul className="nd-list">
            {atom.made.map((m, i) => (
              <li key={i}>{m}</li>
            ))}
          </ul>
        ) : (
          <span className="nd-empty">{atom.state === 'refused' ? 'not started' : atom.state === 'open' && atom.attempt === 0 ? 'nothing yet' : 'not recorded for this atom'}</span>
        )}
      </div>
      {atom.module && (
        <div className="nd-atom-row nd-muted">
          <b>Module</b> {atom.module}
        </div>
      )}
      {atom.reason && (
        <div className="nd-atom-row">
          <b>Reason</b> {atom.reason}
        </div>
      )}
      {atom.usage && <div className="nd-atom-row nd-muted">{atom.usage}</div>}
    </details>
  )
}
