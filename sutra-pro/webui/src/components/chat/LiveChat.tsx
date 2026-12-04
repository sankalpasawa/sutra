/** LiveChat — the ONE live chat component the whole app mounts: Start (the org chat), a project (the
 *  team chat) and the node drawer all render `<LiveChat sid=… variant=… />`. It owns the header, the
 *  optional chat switcher, in-chat search, the provider pill, the streaming transcript (with the tool
 *  fold and the activity line), scroll pinning with a "N new messages below" pill, the Agents tab, and
 *  the composer. The brain is useLiveChat; this file is the view. Migration of chat_live_view.js +
 *  chat_view.js + chat_switch.js glue.
 */
import type { ReactElement, ReactNode } from 'react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useLiveChat } from '../../hooks/useLiveChat'
import type { FullMessage, LiveTurnView } from '../../hooks/useLiveChat'
import type { ThreadMessage } from '../../api/chat'
import { ORG_PHASE_LABEL } from '../../api/orgChat'
import { Avatar, AGENT_COLOR } from '../ui/Avatar'
import { Icon } from '../ui/Icon'
import { Markdown } from './markdown'
import { fromStoredBlocks, foldLineFromView, kindWord, statusWord } from './blocks'
import type { ViewBlock } from './blocks'
import { Composer } from './Composer'
import { ProviderPill } from './ProviderPill'
import { ChatSearchBox } from './ChatSearchBox'
import { ChatSwitcher } from './ChatSwitcher'
import { AgentsTab } from './AgentsTab'
import { distance, lastId, newCount, pillLabel } from './scroll'
import { messageKey } from './hitlink'
import '../../styles/livechat.css'
import '../../styles/livechat-hit.css'

function whoColor(who: string): string {
  if (who === 'Asha') return 'var(--accent)'
  if (who === 'Identity') return AGENT_COLOR.identity
  if (who === 'sutra' || who === 'Sutra') return 'var(--accent)'
  return 'var(--blue)'
}

/* ---------------- the settled tool-call fold ---------------- */
function ToolFold({ view }: { view: ViewBlock[] }): ReactElement | null {
  const tools = view.filter((b) => b.type === 'tool_use')
  const [open, setOpen] = useState(false)
  if (tools.length === 0) return null
  const label = foldLineFromView(tools)
  return (
    <div className="lc-fold">
      <button type="button" className="lc-fold-sum" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <Icon name="chevron" size={12} />
        {label}
      </button>
      {open && (
        <ul className="lc-fold-list">
          {tools.map((b) => (
            <li key={b.id} className={`lc-fold-item kind-${b.kind}${b.isError ? ' failed' : ''}`}>
              <b>{b.name || kindWord(b.kind)}</b>
              {b.title && <code>{b.title}</code>}
              <small className={`lc-fold-st st-${b.status}`}>{statusWord(b.status)}</small>
              {b.output && <pre className="lc-fold-out">{b.output.slice(0, 2000)}</pre>}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/* ---------------- one stored message ---------------- */
function MessageView({ m, who, onRetrySend, hit = false }: { m: FullMessage; who: string; onRetrySend: (id: string) => void; hit?: boolean }): ReactElement {
  const role = m.role
  const author = role === 'user' ? 'You' : m.who && m.who !== 'user' && m.who !== 'sutra' ? m.who : who
  const failed = m.kind === 'error'
  const view = role === 'user' ? [] : fromStoredBlocks(m.blocks, { failed })
  const attachments = m.attachments
  const via = m.via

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
      <div className="lc-msg-body">
        {role === 'user' ? (
          <span className="lc-plain">{m.text}</span>
        ) : (
          <>
            {view.some((b) => b.type === 'tool_use') && <ToolFold view={view} />}
            {view.some((b) => b.type === 'thinking') && <div className="lc-think">Thought for a moment</div>}
            <Markdown text={m.text} />
          </>
        )}
      </div>
      {attachments && attachments.length > 0 && (
        <ul className="lc-msg-files">
          {attachments.map((a, i) => (
            <li key={i}>
              <Icon name="file" size={12} /> {String(a.name ?? 'file')}
            </li>
          ))}
        </ul>
      )}
      {m.send === 'pending' && <div className="lc-sendstate">Sending…</div>}
      {m.send === 'failed' && (
        <div className="lc-sendstate bad">
          <span>{m.error ?? 'Not sent.'}</span>
          <button type="button" className="linkbtn" onClick={() => onRetrySend(m.id)}>
            Try again
          </button>
        </div>
      )}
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
  const tools = turn.blocks.filter((b) => b.type === 'tool_use') as unknown as ViewBlock[]
  const toolSummary = tools.length > 0 ? foldLineFromView(tools) : ''
  return (
    <div className="lc-msg lc-agent lc-live" aria-live="polite">
      <div className="lc-msg-head">
        <span className="lc-msg-who">{who}</span>
        {turn.provider && <span className="lc-via">{turn.model || turn.provider}</span>}
      </div>
      <div className="lc-msg-body">
        {tools.length > 0 && <div className="lc-activity">{toolSummary}</div>}
        {turn.blocks.map((b) => {
          if (b.type === 'text') return <Markdown key={b.id} text={b.text} streaming />
          if (b.type === 'thinking')
            return (
              <div key={b.id} className="lc-think">
                {b.status === 'open' ? 'Thinking…' : 'Thought for a moment'}
              </div>
            )
          return (
            <div key={b.id} className={`lc-tool st-${b.status} kind-${b.kind}`}>
              <span className="lc-tool-title">{b.title || kindWord(b.kind)}</span>
              {b.target && <span className="lc-tool-target">{b.target}</span>}
              <span className="lc-tool-st">{statusWord(b.status)}</span>
            </div>
          )
        })}
      </div>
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
  /** extra content (a decision card, a progress log) rendered at the end of the transcript. */
  children?: ReactNode
}

export function LiveChat(props: LiveChatProps): ReactElement {
  const { sid, variant = 'team', who = 'Sutra', blurb = '', deptId, fallback = [], onClose, onOpenChat, focusMessageId, showSwitcher = false, children } = props
  const chat = useLiveChat(sid, fallback)
  const [panel, setPanel] = useState<'none' | 'search' | 'model' | 'agents'>('none')
  const scrollRef = useRef<HTMLDivElement>(null)
  const hitKey = focusMessageId != null ? messageKey(focusMessageId) : ''
  // a chat opened at one message starts parked, so the pinning below never yanks the reader
  // off the line the search hit matched.
  const [parked, setParked] = useState(hitKey !== '')
  const [seenId, setSeenId] = useState(0)
  const prevCount = useRef(chat.messages.length)
  const [hit, setHit] = useState(hitKey)
  const hitDone = useRef('')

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

      {panel === 'agents' ? (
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
            {chat.messages.map((m) => (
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
          <Composer
            sid={sid}
            who={title}
            /* the org chat opens on "Tell the team" (POST /messages — the staged path that plans the
               brief into projects), as the old Home composer did (home.js:557 `mode: "team"`, its
               label there "Plan with Sutra"); every other chat keeps the composer's own default. */
            defaultMode={variant === 'org' ? 'team' : undefined}
            canSend={chat.canSend}
            canAskModel={chat.canAskModel}
            isAgentChat={chat.isAgentChat}
            replying={chat.replying}
            onSendTeam={chat.sendToTeam}
            onAskModel={(t, o) => chat.askModel(t, o)}
            onSteer={chat.steer}
            onStop={chat.stop}
          />
        </>
      )}
    </aside>
  )
}
