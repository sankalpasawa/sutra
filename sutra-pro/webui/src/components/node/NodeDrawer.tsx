import { useEffect, useRef, useState } from 'react'
import type { KeyboardEvent, ReactElement, ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { LIVE } from '../../api/config'
import { subscribeEvents } from '../../api/events'
import { fetchMessages, mockMessages, mapMessages, postMessage } from '../../api/node'
import type { AtomView, MessageView, NodeView } from '../../api/node'
import { useNode } from '../../hooks/useNode'
import { teamRoute } from '../../lib/routes'
import { Icon } from '../ui/Icon'
import { Pill } from '../ui/Pill'
import { Avatar, AGENT_COLOR } from '../ui/Avatar'
import type { AgentKey } from '../../api/types'
import { StandingRules } from './StandingRules'
import '../../styles/node-drawer.css'

// INTEGRATION (chat-core owns LiveChat): the Chat tab below is a self-contained read-only reader so the
// drawer is never dead. When chat-core lands <LiveChat>, the integrator should replace <ChatTab …/> with
// `<LiveChat sid={node.sessionId} />` — see the integration_snippets in the PR body.

const FOCUSABLE = 'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])'

/** A right-side drawer for one graph node: a Details tab (goal, task, context, work
 *  atoms, constraints, hands-to, usage) and a Chat tab bound to the node's chat session.
 *  Drop-in: `<NodeDrawer nodeId={id} onClose={fn} />`. Esc closes it, focus is trapped
 *  while it is open and returns to where it was on close. In the served app both tabs
 *  read the real endpoints; there is never a sample node. */
export function NodeDrawer({ nodeId, onClose }: { nodeId: string; onClose: () => void }): ReactElement {
  const state = useNode(nodeId)
  const [tab, setTab] = useState<'details' | 'chat'>('details')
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

  const node = state.status === 'ready' ? state.node : null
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
          <button
            type="button"
            role="tab"
            id="nd-tab-details"
            aria-selected={tab === 'details'}
            aria-controls="nd-panel-details"
            className={`nd-tab${tab === 'details' ? ' on' : ''}`}
            onClick={() => setTab('details')}
          >
            Details
          </button>
          <button
            type="button"
            role="tab"
            id="nd-tab-chat"
            aria-selected={tab === 'chat'}
            aria-controls="nd-panel-chat"
            className={`nd-tab${tab === 'chat' ? ' on' : ''}`}
            onClick={() => setTab('chat')}
          >
            Chat
          </button>
        </div>

        <div className="nd-body">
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
              <ChatTab sessionId={node.sessionId} writable={node.writable} who={node.fn ? capitalize(node.fn) : node.label} agentKey={node.fn} />
            </div>
          )}
        </div>
      </aside>
    </div>
  )
}

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1)
}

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

type MsgState =
  | { status: 'loading' }
  | { status: 'ready'; messages: MessageView[] }
  | { status: 'error' }

/** The Chat tab, bound to the node's active chat session. It reads the real messages
 *  (GET /api/chats/{sid}/messages) and wires a composer that POSTs to the same route —
 *  enabled only when the session is writable, since the backend refuses function and
 *  step chats (agent.py:82). */
function ChatTab({
  sessionId,
  writable,
  who,
  agentKey,
}: {
  sessionId: string | null
  writable: boolean
  who: string
  agentKey: string | null
}): ReactElement {
  const [msgs, setMsgs] = useState<MsgState>(() =>
    sessionId ? (LIVE ? { status: 'loading' } : { status: 'ready', messages: mapMessages(mockMessages()) }) : { status: 'ready', messages: [] },
  )
  const [text, setText] = useState('')
  const [send, setSend] = useState<'idle' | 'sending' | 'sent' | 'failed'>('idle')
  const [extra, setExtra] = useState<MessageView[]>([])

  useEffect(() => {
    setExtra([])
    setSend('idle')
    if (!sessionId) {
      setMsgs({ status: 'ready', messages: [] })
      return
    }
    if (!LIVE) {
      setMsgs({ status: 'ready', messages: mapMessages(mockMessages()) })
      return
    }
    let alive = true
    setMsgs({ status: 'loading' })
    const load = (): void => {
      fetchMessages(sessionId)
        .then((r) => {
          if (alive) setMsgs({ status: 'ready', messages: r.messages })
        })
        .catch(() => {
          if (alive) setMsgs((prev) => (prev.status === 'ready' ? prev : { status: 'error' }))
        })
    }
    load()
    const unsubscribe = subscribeEvents((e) => {
      if (e.type === 'chat.message') load()
    }, ['chat'])
    return () => {
      alive = false
      unsubscribe()
    }
  }, [sessionId])

  const canSend = writable && sessionId !== null && text.trim().length > 0 && send !== 'sending'

  const submit = (): void => {
    const body = text.trim()
    if (!body || !sessionId || !writable || send === 'sending') return
    // Optimistic echo; the agent's reply streams back over /api/events and reloads the list.
    setExtra((prev) => [...prev, { id: `local-${prev.length}`, role: 'user', who: 'You', kind: 'text', text: body, at: '', errored: false }])
    setText('')
    setSend('sending')
    postMessage(sessionId, body)
      .then(() => setSend('sent'))
      .catch(() => setSend('failed'))
  }

  const base = msgs.status === 'ready' ? msgs.messages : []
  const all = [...base, ...extra]
  const color = agentKey && agentKey in AGENT_COLOR ? AGENT_COLOR[agentKey as AgentKey] : 'var(--blue)'

  return (
    <div className="nd-chat">
      <div className="nd-chat-scroll">
        {msgs.status === 'loading' && <p className="nd-muted">Loading the conversation…</p>}
        {msgs.status === 'error' && <p className="nd-muted">Could not load this conversation.</p>}
        {msgs.status === 'ready' && !sessionId && <p className="nd-muted">This node has no chat yet.</p>}
        {msgs.status === 'ready' && sessionId && all.length === 0 && <p className="nd-muted">No messages yet.</p>}
        {all.map((m) => (
          <div key={m.id} className={`nd-msg nd-msg-${m.role}${m.errored ? ' nd-msg-error' : ''}`}>
            {m.role !== 'user' && (
              <div className="nd-msg-who">
                <Avatar initials={(m.who || who).charAt(0)} color={color} size={20} />
                <span>{m.who || who}</span>
              </div>
            )}
            <div className="nd-msg-text">{m.text}</div>
          </div>
        ))}
      </div>

      {sessionId && !writable && (
        <p className="nd-readonly">This chat is read-only. Open the team to talk to its agent.</p>
      )}

      {sessionId && writable && (
        <form
          className="nd-composer"
          onSubmit={(e) => {
            e.preventDefault()
            submit()
          }}
        >
          <input
            type="text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={`Message ${who}…`}
            aria-label={`Message ${who}`}
          />
          <button type="submit" className="nd-send" aria-label="Send" disabled={!canSend}>
            <Icon name="send" size={16} />
          </button>
        </form>
      )}
      {send === 'sending' && (
        <div className="nd-send-status" role="status">
          Sending…
        </div>
      )}
      {send === 'failed' && (
        <div className="nd-send-status nd-send-failed" role="status">
          Could not send that — try again.
        </div>
      )}
    </div>
  )
}
