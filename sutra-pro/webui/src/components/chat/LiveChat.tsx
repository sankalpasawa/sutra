/** LiveChat — the ONE live chat component the whole app mounts: Start (the org chat), a project (the
 *  team chat) and the node drawer all render `<LiveChat sid=… variant=… />`. It owns the header, the
 *  optional chat switcher, in-chat search, the provider pill, the streaming transcript (tool calls and
 *  thinking drawn with the shared session cards), scroll pinning with a "N new messages below" pill, the
 *  Agents tab, the Session view (this chat's Claude session) and the composer. The brain is useLiveChat; this file is the view. Migration of chat_live_view.js +
 *  chat_view.js + chat_switch.js glue.
 */
import type { ReactElement, ReactNode } from 'react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { fetchNode } from '../../api/node'
import { useLiveChat } from '../../hooks/useLiveChat'
import type { FullMessage, LiveTurnView } from '../../hooks/useLiveChat'
import type { ChatSessionOut, TeamAgent, ThreadMessage } from '../../api/chat'
import { ORG_PHASE_LABEL } from '../../api/orgChat'
import { Avatar, AGENT_COLOR } from '../ui/Avatar'
import { ClampText } from '../ui/ClampText'
import { Icon } from '../ui/Icon'
import { Markdown } from './markdown'
import { toToolBlock } from './blocks'
import { isBlank, liveParts, messageParts } from './messageModel'
import type { Part } from './messageModel'
import { AgentSession } from '../session/AgentSession'
import { AgentSessionPanel } from '../session/AgentSessionPanel'
import { ThinkingRow } from '../session/ThinkingRow'
import { ToolCard } from '../session/ToolCard'
import { ChatCardView } from './ChatCardView'
import { Composer } from './Composer'
import type { DraftSeed } from './Composer'
import { ProviderPill } from './ProviderPill'
import { ChatSearchBox } from './ChatSearchBox'
import { ChatSwitcher } from './ChatSwitcher'
import { AgentsTab } from './AgentsTab'
import { distance, lastId, newCount, pillLabel } from './scroll'
import { messageKey } from './hitlink'
import '../../styles/session.css'
import '../../styles/livechat.css'
import '../../styles/livechat-hit.css'

function whoColor(who: string): string {
  if (who === 'Asha') return 'var(--accent)'
  if (who === 'Identity') return AGENT_COLOR.identity
  if (who === 'sutra' || who === 'Sutra') return 'var(--accent)'
  return 'var(--blue)'
}

/* ---------------- one part of a message ---------------- */
/** A part of a message that sits in the body bubble (files and notices sit below it). */
function BodyPart({ part, user }: { part: Part; user: boolean }): ReactElement | null {
  switch (part.t) {
    case 'text':
      if (part.streaming) return <Markdown text={part.text} streaming />
      return user ? (
        <ClampText text={part.text} className="lc-plain">
          {part.text}
        </ClampText>
      ) : (
        <ClampText text={part.text}>
          <Markdown text={part.text} />
        </ClampText>
      )
    case 'thinking':
      // a thought that is still going has no record to open yet; a settled one is the shared row (the chat keeps no thinking text).
      return part.open ? (
        <div className="lc-cards">
          <div className="as-row as-think as-think-empty" data-kind="thinking">
            <span className="as-badge as-badge-think" aria-hidden="true">
              &hellip;
            </span>
            <span className="as-main trunc">Thinking&hellip;</span>
            <span className="as-end" />
          </div>
        </div>
      ) : (
        <div className="lc-cards">
          <ThinkingRow block={{ kind: 'thinking', id: 'thought', label: 'Thought', text: '', durationMs: null, expandable: false }} />
        </div>
      )
    case 'tools':
      return (
        <div className="lc-cards">
          {part.blocks.map((b) => (
            <ToolCard key={b.id} tool={toToolBlock(b)} />
          ))}
        </div>
      )
    case 'card':
      return <ChatCardView card={part.card} />
    default:
      return null
  }
}

const inBody = (p: Part): boolean => p.t !== 'files' && p.t !== 'notice'

/** The notices and the file list that sit under the body bubble. */
function Tail({ parts, onRetry }: { parts: Part[]; onRetry?: () => void }): ReactElement {
  const names = parts.flatMap((p) => (p.t === 'files' ? p.names : []))
  return (
    <>
      {names.length > 0 && (
        <ul className="lc-msg-files">
          {names.map((n, i) => (
            <li key={i} title={n}>
              <Icon name="file" size={12} />
              <span className="lc-msg-file">{n}</span>
            </li>
          ))}
        </ul>
      )}
      {parts.map((p, i) =>
        p.t === 'notice' ? (
          <div key={i} className={`lc-sendstate${p.tone === 'bad' ? ' bad' : ''}`}>
            <span>{p.text}</span>
            {p.retry && onRetry && (
              <button type="button" className="linkbtn" onClick={onRetry}>
                Try again
              </button>
            )}
          </div>
        ) : null,
      )}
    </>
  )
}

/* ---------------- one stored message ---------------- */
/** Draws what `messageParts` says and nothing else: a message with nothing to show is not drawn (null),
 *  so there is never a head with no body under it. */
function MessageView({ m, who, onRetrySend, hit = false }: { m: FullMessage; who: string; onRetrySend: (id: string) => void; hit?: boolean }): ReactElement | null {
  const parts = messageParts(m)
  if (isBlank(parts)) return null
  const role = m.role
  const author = role === 'user' ? 'You' : m.who && m.who !== 'user' && m.who !== 'sutra' ? m.who : who
  const via = m.via
  const body = parts.filter(inBody)

  return (
    <div
      className={`lc-msg lc-${role}${m.send === 'failed' ? ' failed' : ''}${m.kind === 'error' ? ' error' : ''}${m.kind === 'note' ? ' note' : ''}${hit ? ' lc-hit' : ''}`}
      data-mid={m.id}
      aria-current={hit ? 'true' : undefined}
    >
      <div className="lc-msg-head">
        <span className="lc-msg-who">{author}</span>
        {via?.provider && role !== 'user' && <span className="lc-via">{via.model || via.provider}</span>}
      </div>
      {body.length > 0 && (
        <div className="lc-msg-body">
          {body.map((p, i) => (
            <BodyPart key={i} part={p} user={role === 'user'} />
          ))}
        </div>
      )}
      <Tail parts={parts} onRetry={() => onRetrySend(m.id)} />
    </div>
  )
}

/* ---------------- the turn streaming right now ---------------- */
function LiveTurn({ turn, who, onStop, onRetry }: { turn: LiveTurnView; who: string; onStop: () => void; onRetry: (id: number) => void }): ReactElement {
  const stateLabel: Record<string, string> = {
    accepted: 'Starting…',
    connecting: 'Connecting…',
    running: '',
    backoff: 'Retrying…',
    stopping: 'Stopping…',
    done: '',
    stopped: 'Stopped',
    failed: '',
  }
  const parts = liveParts(turn.blocks)
  // the model has said and done nothing yet: one bubble with a working indicator, never a bare head.
  const working = turn.state === 'running' && isBlank(parts)
  return (
    <div className="lc-msg lc-agent lc-live" aria-live="polite">
      <div className="lc-msg-head">
        <span className="lc-msg-who">{turn.who || who}</span>
        {turn.provider && <span className="lc-via">{turn.model || turn.provider}</span>}
      </div>
      {(!isBlank(parts) || working) && (
        <div className="lc-msg-body">
          {parts.map((p, i) => (
            <BodyPart key={i} part={p} user={false} />
          ))}
          {working && (
            <span className="lc-dots lc-working" role="img" aria-label="Working">
              <span />
              <span />
              <span />
            </span>
          )}
        </div>
      )}
      {turn.state !== 'running' && turn.state !== 'done' && stateLabel[turn.state] !== '' && (
        <div className="lc-turn-state" role="status">
          <span className="lc-dots" aria-hidden="true">
            <span />
            <span />
            <span />
          </span>
          {stateLabel[turn.state]}
          {turn.state === 'running' && turn.idleLimitS && turn.idleMs > 2000 ? ` (quiet ${Math.round(turn.idleMs / 1000)}s)` : ''}
        </div>
      )}
      {turn.state === 'failed' && (
        <div className="lc-sendstate bad">
          <span>{turn.error ?? 'The model could not answer.'}</span>
          {turn.messageId != null && (
            <button type="button" className="linkbtn" onClick={() => onRetry(turn.messageId as number)}>
              Try again
            </button>
          )}
        </div>
      )}
      {(turn.state === 'running' || turn.state === 'connecting' || turn.state === 'accepted') && (
        <button type="button" className="lc-stop-inline" onClick={onStop}>
          Stop
        </button>
      )}
    </div>
  )
}

/** A figure the session does not carry: the panel prints a dash for anything that is not a number. */
const NOT_SENT = null as unknown as number

/** The agent row of a chat whose session is an agent's (function or step); `null` for a team or company chat, which has no such row.
 *  Only what the session itself says goes in: the figures the server did not send stay empty, so the panel shows a dash. */
function sessionAgent(session: ChatSessionOut | undefined, live: boolean): TeamAgent | null {
  if (!session || (session.kind !== 'function' && session.kind !== 'step')) return null
  return {
    agent: session.node_id,
    label: session.title,
    kind: session.kind,
    title: session.title,
    session_id: session.id,
    node_id: session.node_id,
    run_id: session.run_id ?? null,
    task_id: null,
    state: live ? 'running' : session.status,
    live,
    status: session.status,
    own: null,
    effective: { provider: session.connector, model: session.model },
    usage: { calls: NOT_SENT, usd: NOT_SENT, tokens_in: NOT_SENT, tokens_out: NOT_SENT, by_purpose: {} },
    last_at: null,
  }
}

/** The team an agent chat belongs to, for the wide dialog (it follows that team's agent row): the opener's own `deptId`, else the team of
 *  the chat's node (`GET /api/graph/nodes/{id}`), read only once the dialog is asked for. Undefined while unknown or when the node has none. */
function useAgentDept(given: string | undefined, nodeId: string | undefined, wanted: boolean): string | undefined {
  const [found, setFound] = useState<{ node: string; dept: string } | null>(null)
  useEffect(() => {
    if (given || !wanted || !nodeId) return
    let alive = true
    fetchNode(nodeId).then(
      (n) => {
        if (alive && n.deptId) setFound({ node: nodeId, dept: n.deptId })
      },
      () => {
        /* no team to follow: the dialog keeps the facts it was opened with */
      },
    )
    return () => {
      alive = false
    }
  }, [given, wanted, nodeId])
  return given ?? (found !== null && found.node === nodeId ? found.dept : undefined)
}

/** How many of the newest messages a chat shows; "Show earlier messages" adds this many more. */
const WINDOW = 100

/* ---------------- the component ---------------- */
export interface LiveChatProps {
  sid?: string
  variant?: 'org' | 'team' | 'node'
  who?: string
  blurb?: string
  deptId?: string
  fallback?: ThreadMessage[]
  onClose?: () => void
  /** open another chat. `messageId` is the message a search hit matched, when the caller came from
   *  one: the route carries it as `?m=<id>` (hitlink.ts) so the chat lands on that line. */
  onOpenChat?: (sid: string, messageId?: number) => void
  /** land on one stored message instead of the newest: scroll to it and mark it. Fed by the
   *  `?m=<id>` of /chat/:sid (ChatPage), which an in-chat search hit writes. */
  focusMessageId?: number
  showSwitcher?: boolean
  /** The message box's hint, when the caller knows better than the composer's own (the team page's follows the run). */
  placeholder?: string
  /** Words the message box starts with when the caller asks (the team page's "Ask for a change"); see Composer's `DraftSeed`. */
  draftSeed?: DraftSeed
  /** extra content (a decision card, a progress log) rendered at the end of the transcript. */
  children?: ReactNode
  /** A control that sits just above the message box (Pause, Stop), outside the scrolling transcript. */
  controls?: ReactNode
  /** D698: the team's run is working (the team page): the box writes to the run, where Asha (Identity) answers at once. */
  teamWorking?: boolean
}

export function LiveChat(props: LiveChatProps): ReactElement {
  const { sid, variant = 'team', who = 'Sutra', blurb = '', deptId, fallback = [], onClose, onOpenChat, focusMessageId, showSwitcher = false, placeholder, draftSeed, children, controls, teamWorking } = props
  const chat = useLiveChat(sid, fallback)
  const [panel, setPanel] = useState<'none' | 'search' | 'model' | 'agents' | 'session'>('none')
  const [wide, setWide] = useState(false)
  const scrollRef = useRef<HTMLDivElement>(null)
  const hitKey = focusMessageId != null ? messageKey(focusMessageId) : ''
  // a chat opened at one message starts parked, so the pinning below never yanks the reader
  // off the line the search hit matched.
  const [parked, setParked] = useState(hitKey !== '')
  const [seenId, setSeenId] = useState(0)
  const prevCount = useRef(chat.messages.length)
  const [hit, setHit] = useState(hitKey)
  const hitDone = useRef('')
  // the newest WINDOW messages are drawn; one button shows WINDOW more (a client-side window over the loaded tail).
  const [shown, setShown] = useState(WINDOW)
  const grow = useRef<number | null>(null)
  useEffect(() => setShown(WINDOW), [sid])

  useEffect(() => {
    if (panel === 'model' && !chat.providers) chat.loadProviders()
  }, [panel, chat])

  // scroll pinning: follow the newest line unless the reader moved up.
  useLayoutEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const grew = chat.messages.length > prevCount.current
    prevCount.current = chat.messages.length
    const atBottom = distance(el) <= 24
    if (!parked && (atBottom || grew)) {
      el.scrollTop = el.scrollHeight
      setSeenId(lastId(chat.messages))
    }
  }, [chat.messages, chat.live, parked])

  // a search hit opened this chat at one message (`?m=<id>` -> focusMessageId): stop following the
  // newest line, and mark that message. Opening another hit in the same chat re-arms this.
  useEffect(() => {
    setHit(hitKey)
    hitDone.current = ''
    if (hitKey !== '') setParked(true)
  }, [hitKey])

  // …then put it in view, once the history that holds it has arrived.
  useLayoutEffect(() => {
    if (hit === '' || hitDone.current === hit) return
    const el = scrollRef.current
    if (!el) return
    const node = el.querySelector<HTMLElement>(`[data-mid="${hit}"]`)
    if (!node) return
    hitDone.current = hit
    node.scrollIntoView?.({ block: 'center' })
    // jsdom and any browser that refuses scrollIntoView still land near the line.
    el.scrollTop = Math.max(0, node.offsetTop - Math.floor(el.clientHeight / 3))
  }, [hit, chat.messages])

  // a search hit older than the window opens the window to it.
  const hitAt = hit === '' ? -1 : chat.messages.findIndex((m) => m.id === hit)
  const count = Math.max(shown, hitAt >= 0 ? chat.messages.length - hitAt : 0)
  const hidden = Math.max(0, chat.messages.length - count)
  const visible = hidden > 0 ? chat.messages.slice(hidden) : chat.messages

  // after earlier messages are drawn above, keep the reader on the line they were reading.
  useLayoutEffect(() => {
    const el = scrollRef.current
    if (!el || grow.current === null) return
    el.scrollTop += el.scrollHeight - grow.current
    grow.current = null
  }, [count])

  const showEarlier = (): void => {
    grow.current = scrollRef.current?.scrollHeight ?? null
    setShown(count + WINDOW)
  }

  const onScroll = (): void => {
    const el = scrollRef.current
    if (!el) return
    const d = distance(el)
    if (d <= 24) {
      setParked(false)
      setSeenId(lastId(chat.messages))
    } else if (el.scrollTop < (el as HTMLElement & { _prev?: number })._prev! - 1) {
      setParked(true)
    }
    ;(el as HTMLElement & { _prev?: number })._prev = el.scrollTop
  }

  const jumpLatest = (): void => {
    const el = scrollRef.current
    if (!el) return
    el.scrollTop = el.scrollHeight
    setParked(false)
    setSeenId(lastId(chat.messages))
  }

  // the Session view reads now whenever the chat moves: a stored message arrives, or the streaming turn gains a block or changes state.
  const liveSeq = `${chat.session?.live?.seq ?? ''}:${lastId(chat.messages)}:${chat.live?.state ?? ''}:${chat.live?.blocks.length ?? 0}`
  // "Open wide" is the panel of an AGENT's session (its facts are an agent row); a team or company chat has no such row.
  const wideAgent = sessionAgent(chat.session, chat.live !== null)
  // the dialog follows its team's agent row: a chat opened with no team (the /chat/:sid page) finds it from its node
  const wideDept = useAgentDept(deptId, wideAgent?.node_id, wide)

  const pending = newCount(chat.messages, seenId)
  const pill = pillLabel(pending, { live: chat.replying && parked })
  const title = variant === 'org' ? 'Company' : who && who !== 'Sutra' ? who : chat.session?.title || who

  return (
    <aside className="lc" aria-label={`Chat with ${title}`}>
      <header className="lc-head">
        <Avatar initials={title.charAt(0)} color={whoColor(who)} size={26} />
        <div className="lc-who">
          <div className="lc-name">{title}</div>
          {blurb && <div className="lc-blurb">{blurb}</div>}
        </div>
        {/* the org conversation's progress phase (GET /api/chats/{sid} `phase`, org sessions only —
            models.py:218). The old Home drew it as the #sprog strip; it is the chat's own state, so
            it belongs to the one chat component, not to a second org-only panel. */}
        {variant === 'org' && chat.session?.phase && (
          <span className="lc-phase" title="What the chat agent is doing now">
            {ORG_PHASE_LABEL[chat.session.phase]}
          </span>
        )}
        <div className="lc-head-tools">
          <button type="button" className={`iconbtn${panel === 'search' ? ' on' : ''}`} aria-label="Search this chat" aria-pressed={panel === 'search'} onClick={() => setPanel((p) => (p === 'search' ? 'none' : 'search'))}>
            <Icon name="search" size={15} />
          </button>
          {sid && (
            <button type="button" className="as-btn" aria-pressed={panel === 'session'} onClick={() => setPanel((p) => (p === 'session' ? 'none' : 'session'))}>
              Session
            </button>
          )}
          {panel === 'session' && wideAgent && (
            <button type="button" className="as-btn" onClick={() => setWide(true)}>
              Open wide
            </button>
          )}
          <button type="button" className={`iconbtn${panel === 'model' ? ' on' : ''}`} aria-label="Model and provider" aria-pressed={panel === 'model'} onClick={() => setPanel((p) => (p === 'model' ? 'none' : 'model'))}>
            <Icon name="tune" size={15} />
          </button>
          {variant !== 'org' && deptId && (
            <button type="button" className={`iconbtn${panel === 'agents' ? ' on' : ''}`} aria-label="The team's agents" aria-pressed={panel === 'agents'} onClick={() => setPanel((p) => (p === 'agents' ? 'none' : 'agents'))}>
              <Icon name="org" size={15} />
            </button>
          )}
          {onClose && (
            <button type="button" className="iconbtn" aria-label="Close chat" onClick={onClose}>
              <Icon name="close" size={15} />
            </button>
          )}
        </div>
      </header>

      {showSwitcher && onOpenChat && <ChatSwitcher activeSid={sid} onOpen={onOpenChat} />}

      {panel === 'search' && <ChatSearchBox session={chat.session} deptId={deptId} onOpen={(s, mid) => onOpenChat?.(s, mid)} />}
      {panel === 'model' && chat.providers && <ProviderPill providers={chat.providers} onChoose={(b) => void chat.choose(b)} />}

      {panel === 'session' && sid ? (
        <AgentSession sessionId={sid} variant="column" refreshKey={liveSeq} onClose={() => setPanel('none')} />
      ) : panel === 'agents' ? (
        <AgentsTab deptId={deptId} activeSid={sid} onOpen={(s) => onOpenChat?.(s)} />
      ) : (
        <>
          <div className="lc-scroll" ref={scrollRef} onScroll={onScroll} tabIndex={0}>
            {chat.status === 'error' && (
              <div className="lc-note bad" role="alert">
                {chat.error ?? 'This chat could not load.'}
              </div>
            )}
            {chat.status === 'ready' && chat.messages.length === 0 && !chat.live && (
              <div className="lc-empty">No messages yet.</div>
            )}
            {hidden > 0 && (
              <button type="button" className="lc-earlier" onClick={showEarlier}>
                Show earlier messages
              </button>
            )}
            {visible.map((m) => (
              <MessageView key={m.id} m={m} who={who} onRetrySend={chat.retrySend} hit={hit !== '' && m.id === hit} />
            ))}
            {chat.live && chat.live.state !== 'done' && <LiveTurn turn={chat.live} who={who} onStop={chat.stop} onRetry={chat.retryTurn} />}
            {children}
          </div>
          {pill && (
            <button type="button" className="lc-jump" onClick={jumpLatest}>
              {pill}
            </button>
          )}
          {controls}
          <Composer
            sid={sid}
            who={title}
            /* the org chat opens on "Tell the team" (POST /messages — the staged path that plans the
               brief into projects), as the old Home composer did (home.js:557 `mode: "team"`, its
               label there "Plan with Sutra"); every other chat keeps the composer's own default. */
            defaultMode={variant === 'org' ? 'team' : undefined}
            placeholder={placeholder}
            seed={draftSeed}
            canSend={chat.canSend}
            canAskModel={chat.canAskModel}
            isAgentChat={chat.isAgentChat}
            teamWorking={teamWorking}
            replying={chat.replying}
            onSendTeam={chat.sendToTeam}
            onAskModel={(t, o) => chat.askModel(t, o)}
            onSteer={chat.steer}
            onStop={chat.stop}
          />
        </>
      )}
      {wide && wideAgent && <AgentSessionPanel agent={wideAgent} deptId={wideDept} onClose={() => setWide(false)} />}
    </aside>
  )
}
