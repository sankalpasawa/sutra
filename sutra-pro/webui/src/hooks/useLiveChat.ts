/** useLiveChat — the brain of the live chat engine the whole app mounts. Migration of
 *  chat_live_view.js + chat_live_store.js + chat_live_client.js + chat_view.js + chat_composer.js
 *  into one React hook. It:
 *    - loads the session (GET /api/chats/{sid}) and its history (GET /api/chats/{sid}/messages),
 *    - streams a live reply in via the SSE `chat.live` / `chat.partial` frames (api/events.ts,
 *      topic 'chat'), through the intake (components/chat/liveIntake.ts), seeding itself from the
 *      turn snapshot (GET /api/chats/{sid}/turn) on a gap or when it attaches to a turn in flight,
 *    - sends the owner's line two ways: to the team (POST /api/chats/{sid}/messages) or straight to
 *      the chat model (POST /api/chats/{sid}/direct, Ask/Do), with honest pending/sent/failed state,
 *    - steers an agent (POST /api/chats/{sid}/steer), stops a turn (…/direct/stop) and retries the
 *      last one (…/direct/retry), and pins the provider/model/effort (PUT …/choice).
 *
 *  With no sid (a project whose chat session has not resolved, or has none) there is nothing to read or
 *  send: it shows the `fallback` thread the caller already holds (real messages, read-only) and the
 *  composer is closed. It never appends a line locally, so nothing looks sent that went nowhere.
 *
 *  RULE 5/7: the quota-spending writes (direct / retry / team send / steer) are WIRED here; they are
 *  invoked only by the owner at runtime, and the tests exercise them with a stubbed fetch.
 */
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react'
import { subscribeEvents } from '../api/events'
import { ApiError } from '../api/client'
import {
  fetchChatTail,
  fetchChatSession,
  fetchChatTurn,
  mapChatMessageFull,
  postDirect,
  putChoice,
  retryDirect,
  sendChatMessage,
  stopDirect,
  postSteer,
  fetchProviders,
} from '../api/chat'
import type { ChatBlock, ChatMessageFull, ChatSessionOut, DirectPost, Effort, ProvidersOut } from '../api/chat'
import type { ThreadMessage } from '../api/chat'
import { createLiveIntake, fromPartial } from '../components/chat/liveIntake'
import type { IntakeAction, LiveEvent } from '../components/chat/liveIntake'
import { toolKind } from '../components/chat/blocks'
import type { BlockView } from '../components/chat/messageModel'
import { changeUnsent, useUnsent } from '../lib/unsent'
import type { UnsentLine } from '../lib/unsent'

export type ChatStatus = 'loading' | 'ready' | 'error'

export interface LiveTurnView {
  generationId: string
  messageId: number | null
  state: string
  attempt: number
  provider: string
  model: string
  blocks: BlockView[]
  /** the agent whose turn this is, when a `chat.partial` named it (an agent's chat). */
  who?: string
  idleMs: number
  idleLimitS: number | null
  replyId: number | null
  error?: string
  exit?: string
  unsupported?: boolean
}

/** A stored message with the fields the live column needs (blocks/turn/attempt/via). */
export type FullMessage = ReturnType<typeof mapChatMessageFull>

export interface LiveChatView {
  status: ChatStatus
  /** why the chat, or what it allows, could not be read; `reload` asks again. */
  error?: string
  reload: () => void
  /** stored messages, oldest first (superseded retry replies filtered out), plus the owner's
   *  optimistic lines whose stored twin has not arrived yet. */
  messages: FullMessage[]
  session?: ChatSessionOut
  /** the reply streaming right now, or null. */
  live: LiveTurnView | null
  /** a reply is streaming (live turn running, or the session reports one). */
  replying: boolean
  canSend: boolean
  /** the session kinds that accept a direct 'ask the model' (org/department/division). */
  canAskModel: boolean
  /** an agent chat (function/step): only a steer note is accepted. */
  isAgentChat: boolean
  /** send the owner's line to the team, with the files that go with it (POST /messages, D451). */
  sendToTeam: (text: string, files?: ReadonlyArray<{ id: string; name: string }>) => void
  /** ask the chat model directly (POST /direct); `ask` uses the Ask mode (DV-1). */
  askModel: (text: string, opts?: { ask?: boolean; attachments?: string[]; names?: string[] }) => void
  /** write a note to an agent, read at its next call (POST /steer). */
  steer: (text: string) => void
  /** stop the turn that is answering (POST /direct/stop). */
  stop: () => void
  /** answer the owner's last line again (POST /direct/retry). */
  retryTurn: (messageId: number) => void
  /** retry a failed optimistic line (team/direct send that never reached the server). */
  retrySend: (id: string) => void
  /** take a failed line away. */
  dropSend: (id: string) => void
  /** pin the provider / model / effort (PUT /choice); refetches the pill after. */
  choose: (body: { provider: string | null; model?: string; effort?: Effort }) => Promise<void>
  providers?: ProvidersOut
  loadProviders: () => void
}

/** Every line of this visit has a key of its own. */
let written = 0
const errText = (err: unknown): string => (err instanceof ApiError || err instanceof Error ? err.message : 'Something went wrong')
const CHAT_EVENTS = new Set(['chat.message', 'chat.choice', 'chat.archived'])
const TERMINAL_TYPES = new Set(['turn.done', 'turn.stopped', 'turn.failed'])

/* ---------------- the live-turn reducer (pure; exported for tests) ---------------- */

/** A wire block type as the view's three: a tool result is part of its tool call. */
const blockTypeOf = (v: unknown): BlockView['type'] => (v === 'thinking' ? 'thinking' : v === 'tool_use' || v === 'tool_result' ? 'tool_use' : 'text')

function emptyTurn(gen: string, messageId: number | null): LiveTurnView {
  return { generationId: gen, messageId, state: 'accepted', attempt: 1, provider: '', model: '', blocks: [], idleMs: 0, idleLimitS: null, replyId: null }
}

function applyEvent(state: LiveTurnView, ev: LiveEvent): LiveTurnView {
  const p = ev.payload
  const blocks = state.blocks
  const findIdx = (id: string | null): number => (id === null ? -1 : blocks.findIndex((b) => b.id === id))
  switch (ev.type) {
    case 'turn.accepted':
      return { ...state, state: 'accepted', attempt: (p.attemptNo as number) || state.attempt }
    case 'turn.connecting':
      return { ...state, state: 'connecting', provider: (p.provider as string) || state.provider, model: (p.model as string) || state.model }
    case 'turn.started':
      return { ...state, state: 'running', provider: (p.provider as string) || state.provider, model: (p.model as string) || state.model, idleLimitS: (p.idleLimitS as number | null) ?? state.idleLimitS }
    case 'attempt.failed':
      return { ...state, state: 'backoff' }
    case 'attempt.restart':
      return { ...state, state: 'running', blocks: [] }
    case 'block.start': {
      if (ev.blockId === null || findIdx(ev.blockId) >= 0) return state
      const next: BlockView = { id: ev.blockId, type: blockTypeOf(p.blockType), kind: toolKind(p.kind), name: (p.name as string) || '', title: '', target: '', status: 'open', text: '', isError: false, truncated: false, output: '' }
      return { ...state, blocks: [...blocks, next] }
    }
    case 'block.update': {
      const i = findIdx(ev.blockId)
      if (i < 0) return state
      const copy = blocks.slice()
      copy[i] = { ...copy[i], title: (p.title as string) || copy[i].title, target: (p.target as string) || copy[i].target }
      return { ...state, blocks: copy }
    }
    case 'block.delta': {
      const i = findIdx(ev.blockId)
      if (i < 0) return state
      const copy = blocks.slice()
      copy[i] = { ...copy[i], text: copy[i].text + String(p.delta ?? '') }
      return { ...state, blocks: copy }
    }
    case 'block.end': {
      const i = findIdx(ev.blockId)
      if (i < 0) return state
      const copy = blocks.slice()
      const text = typeof p.text === 'string' && p.text !== '' && copy[i].text === '' ? (p.text as string) : copy[i].text
      copy[i] = { ...copy[i], status: (p.status as BlockView['status']) || 'ok', isError: p.isError === true, truncated: p.truncated === true, text }
      return { ...state, blocks: copy }
    }
    case 'heartbeat':
      return { ...state, idleMs: (p.idleMs as number) || 0, idleLimitS: (p.idleLimitS as number | null) ?? state.idleLimitS }
    case 'turn.stopping':
      return { ...state, state: 'stopping' }
    case 'turn.done':
      return { ...state, state: 'done', replyId: (p.replyId as number | null) ?? null }
    case 'turn.stopped':
      return { ...state, state: 'stopped', replyId: (p.replyId as number | null) ?? null, exit: (p.exit as string) || '' }
    case 'turn.failed':
      return { ...state, state: 'failed', replyId: (p.replyId as number | null) ?? null, error: (p.message as string) || 'The model could not answer.' }
    default:
      return state
  }
}

export function applyLiveAction(state: LiveTurnView | null, action: IntakeAction): LiveTurnView | null {
  switch (action.type) {
    case 'unsupported':
      return { ...(state ?? emptyTurn('', null)), unsupported: true }
    case 'snapshot.none':
      return null
    case 'snapshot': {
      const s = action.snap
      return {
        generationId: s.generationId,
        messageId: s.messageId,
        state: s.state || 'running',
        attempt: s.attemptNo || 1,
        provider: s.provider,
        model: s.model,
        idleMs: 0,
        idleLimitS: s.idleLimitS,
        replyId: null,
        blocks: s.blocks.map((b) => ({
          id: b.id,
          type: blockTypeOf(b.type),
          kind: toolKind(b.kind),
          name: b.name,
          title: b.title,
          target: b.target,
          status: (b.status as BlockView['status']) || 'open',
          text: b.text,
          isError: b.isError,
          truncated: b.truncated,
          output: '',
        })),
      }
    }
    case 'event': {
      const ev = action.ev
      if (!ev.known) return state
      const base = state && state.generationId === ev.gen ? state : emptyTurn(ev.gen, ev.messageId)
      return applyEvent(base, ev)
    }
    case 'partial': {
      // the flag-off direct path and an agent's chat: a cumulative text (reset+full) or incremental delta into one
      // text block, plus the tool the agent is on (`tool`) as a row. The end of the turn (done, nothing left to say)
      // clears the live turn: the settled line arrives from the store.
      if (action.done && action.delta === '') return null
      const base = state ?? emptyTurn('partial', action.messageId)
      const existing = base.blocks.find((b) => b.id === 'partial')
      const text = action.cumulative || action.reset ? action.delta : (existing?.text ?? '') + action.delta
      const blocks: BlockView[] = []
      if (text !== '' || !action.tool)
        blocks.push({ id: 'partial', type: 'text', kind: 'other', name: '', title: '', target: '', status: action.done ? 'ok' : 'open', text, isError: false, truncated: false, output: '' })
      if (action.tool) blocks.push({ id: 'partial-tool', type: 'tool_use', kind: 'other', name: '', title: action.tool, target: '', status: action.done ? 'ok' : 'open', text: '', isError: false, truncated: false, output: '' })
      return { ...base, state: action.done ? 'done' : 'running', blocks, ...(action.who ? { who: action.who } : {}) }
    }
    default:
      return state
  }
}

type TurnAction = { kind: 'actions'; list: IntakeAction[] } | { kind: 'clear' }
function turnReducer(state: LiveTurnView | null, action: TurnAction): LiveTurnView | null {
  if (action.kind === 'clear') return null
  return action.list.reduce<LiveTurnView | null>((acc, a) => applyLiveAction(acc, a), state)
}

/* ---------------- the hook ---------------- */

export function useLiveChat(sid: string | undefined, fallback: ThreadMessage[] = []): LiveChatView {
  const hasSession = !!sid

  const [stored, setStored] = useState<FullMessage[]>(() => (hasSession ? [] : (fallback as FullMessage[])))
  const pending = useUnsent(sid)
  const [status, setStatus] = useState<ChatStatus>(() => (hasSession ? 'loading' : 'ready'))
  const [error, setError] = useState<string | undefined>(undefined)
  const [closed, setClosed] = useState<string | undefined>(undefined) // why the session itself could not be read
  const [asked, setAsked] = useState(0)
  const [session, setSession] = useState<ChatSessionOut | undefined>(undefined)
  const [providers, setProviders] = useState<ProvidersOut | undefined>(undefined)
  const [turn, dispatchTurn] = useReducer(turnReducer, null)
  const readyRef = useRef(!hasSession)
  const intakeRef = useRef(sid ? createLiveIntake(sid) : null)
  const snapshotting = useRef(false)

  // with no session the view follows the handed-in `fallback` thread when it changes.
  useEffect(() => {
    if (!hasSession) {
      setStored(fallback as FullMessage[])
      setStatus('ready')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasSession, fallback.length, fallback[0]?.id])

  const reloadHistory = useCallback((targetSid: string, alive: () => boolean) => {
    fetchChatTail(targetSid)
      .then((page) => {
        if (!alive()) return
        setStored((page.messages as ChatMessageFull[]).map(mapChatMessageFull))
        readyRef.current = true
        setStatus('ready')
        setError(undefined)
      })
      .catch((err: unknown) => {
        if (!alive()) return
        if (!readyRef.current) {
          setStatus('error')
          setError(errText(err))
        }
      })
  }, [])

  // the live turn's snapshot: seed from GET /api/chats/{sid}/turn, apply the buffered frames after it.
  const grabSnapshot = useCallback((targetSid: string, alive: () => boolean) => {
    const intake = intakeRef.current
    if (!intake || snapshotting.current) return
    snapshotting.current = true
    intake.beginSnapshot()
    fetchChatTurn(targetSid)
      .then((snap) => {
        if (!alive()) return
        dispatchTurn({ kind: 'actions', list: intake.applySnapshot(snap) })
      })
      .catch(() => {
        if (alive()) intake.failSnapshot()
      })
      .finally(() => {
        snapshotting.current = false
      })
  }, [])

  useEffect(() => {
    if (!sid) return
    let alive = true
    const isAlive = (): boolean => alive
    readyRef.current = false
    intakeRef.current = createLiveIntake(sid)
    dispatchTurn({ kind: 'clear' })
    setStatus('loading')
    setError(undefined)
    setClosed(undefined)
    changeUnsent(sid, (now) => now.filter((p) => p.send !== 'sent')) // the history that is read now has them

    reloadHistory(sid, isAlive)
    fetchChatSession(sid)
      .then((s) => {
        if (!alive) return
        setSession(s)
        if (s.live) grabSnapshot(sid, isAlive) // attach to a turn already in flight
      })
      .catch((err: unknown) => alive && setClosed(errText(err)))

    const unsubscribe = subscribeEvents((e) => {
      if (!alive) return
      const intake = intakeRef.current
      if (!intake) return
      if (e.type === 'chat.live') {
        const actions = intake.push(e.data)
        handleIntake(actions, sid, isAlive)
      } else if (e.type === 'chat.partial') {
        handleIntake(fromPartial(e.data, { sid }), sid, isAlive)
      } else if (CHAT_EVENTS.has(e.type)) {
        const data = e.data as { session_id?: string } | null
        if (data?.session_id === sid) {
          reloadHistory(sid, isAlive)
          if (e.type === 'chat.choice') void refreshProviders(sid, isAlive)
          if (e.type !== 'chat.message')
            fetchChatSession(sid)
              .then((s) => alive && setSession(s))
              .catch(() => {})
        }
      }
    }, ['chat'])

    function handleIntake(actions: IntakeAction[], target: string, aliveFn: () => boolean): void {
      if (actions.length === 0) return
      if (actions.some((a) => a.type === 'gap')) grabSnapshot(target, aliveFn)
      dispatchTurn({ kind: 'actions', list: actions })
      if (actions.some((a) => a.type === 'event' && TERMINAL_TYPES.has(a.ev.type))) reloadHistory(target, aliveFn)
    }

    function refreshProviders(target: string, aliveFn: () => boolean): Promise<void> {
      return fetchProviders(target)
        .then((p) => {
          if (aliveFn()) setProviders(p)
        })
        .catch(() => {})
    }

    return () => {
      alive = false
      unsubscribe()
    }
  }, [sid, asked, reloadHistory, grabSnapshot])

  // drop the live turn once its settled reply has landed in the stored history.
  useEffect(() => {
    if (turn && turn.replyId != null && stored.some((m) => m.id === `m-${turn.replyId}`)) dispatchTurn({ kind: 'clear' })
  }, [turn, stored])

  /* ---- sends ---- */
  const mark = useCallback(
    (key: string, what: Partial<UnsentLine>): void => {
      if (sid) changeUnsent(sid, (now) => now.map((p) => (p.key === key ? { ...p, ...what } : p)))
    },
    [sid],
  )
  const postTeam = useCallback(
    (line: UnsentLine) => {
      if (!sid) return
      sendChatMessage(sid, line.text, line.files).then(
        (res) => mark(line.key, { send: 'sent', serverId: res.message_id }),
        (err: unknown) => mark(line.key, { send: 'failed', error: errText(err) }),
      )
    },
    [sid, mark],
  )

  const postAsk = useCallback(
    (line: UnsentLine) => {
      if (!sid) return
      const body: DirectPost = { text: line.text, attachments: line.files?.map((f) => f.id), names: line.files?.map((f) => f.name), client_id: line.key.replace(/[^A-Za-z0-9_-]/g, '') + Math.random().toString(36).slice(2, 10) }
      postDirect(sid, body, line.ask ? 'ask' : 'do').then(
        (res) => mark(line.key, { send: 'sent', serverId: res.message_id ?? undefined }),
        (err: unknown) => mark(line.key, { send: 'failed', error: errText(err) }),
      )
    },
    [sid, mark],
  )
  const post = useCallback((line: UnsentLine): void => (line.via === 'team' ? postTeam(line) : postAsk(line)), [postTeam, postAsk])
  const add = useCallback(
    (line: Omit<UnsentLine, 'key' | 'send'>): void => {
      if (!sid || !line.text) return
      const next: UnsentLine = { ...line, key: `p-${(written += 1)}`, send: 'pending' }
      changeUnsent(sid, (now) => [...now, next])
      post(next)
    },
    [sid, post],
  )

  const sendToTeam = useCallback((raw: string, files?: UnsentLine['files']) => add({ text: raw.trim(), via: 'team', files }), [add])

  const askModel = useCallback(
    (raw: string, opts: { ask?: boolean; attachments?: string[]; names?: string[] } = {}) =>
      add({ text: raw.trim(), via: 'direct', ask: opts.ask === true, files: opts.attachments?.map((id, i) => ({ id, name: opts.names?.[i] ?? '' })) }),
    [add],
  )

  const steer = useCallback(
    (raw: string) => {
      const text = raw.trim()
      if (!text || !sid) return
      void postSteer(sid, text).catch(() => {})
    },
    [sid],
  )

  const stop = useCallback(() => {
    if (!sid) return
    void stopDirect(sid).catch(() => {})
  }, [sid])

  const retryTurn = useCallback(
    (messageId: number) => {
      if (!sid) return
      void retryDirect(sid, messageId).catch(() => {})
    },
    [sid],
  )

  const retrySend = useCallback(
    (id: string) => {
      const line = pending.find((p) => p.key === id)
      if (!line) return
      mark(id, { send: 'pending', error: undefined })
      post(line)
    },
    [pending, mark, post],
  )
  const dropSend = useCallback(
    (id: string) => {
      if (sid) changeUnsent(sid, (now) => now.filter((p) => p.key !== id))
    },
    [sid],
  )
  const reload = useCallback(() => setAsked((n) => n + 1), [])

  const loadProviders = useCallback(() => {
    if (!sid) return
    fetchProviders(sid)
      .then((p) => setProviders(p))
      .catch(() => {})
  }, [sid])

  const choose = useCallback(
    async (body: { provider: string | null; model?: string; effort?: Effort }): Promise<void> => {
      if (!sid) return
      await putChoice(sid, body)
      await fetchProviders(sid)
        .then((p) => setProviders(p))
        .catch(() => {})
    },
    [sid],
  )

  /* ---- derived ---- */
  const kind = session?.kind
  const isAgentChat = kind === 'function' || kind === 'step'
  const canAskModel = kind === 'org' || kind === 'department' || kind === 'division'
  const writable = !!session && session.writable && session.status === 'active' && !isAgentChat
  const replying = Boolean(turn && !['done', 'stopped', 'failed'].includes(turn.state)) || Boolean(session?.live)

  const messages = useMemo<FullMessage[]>(() => {
    // stored history minus superseded retry replies, then the still-unmatched optimistic lines.
    const visible = stored.filter((m) => !('superseded' in m && m.superseded))
    const seen = new Set(visible.map((m) => m.id))
    const extra = pending
      .filter((p) => !(p.serverId != null && seen.has(`m-${p.serverId}`)))
      .map<FullMessage>((p) => ({ id: p.key, role: 'user', who: 'user', text: p.text, kind: 'text', attachments: p.files?.map((f) => ({ ...f })), send: p.send, error: p.error } as FullMessage))
    return [...visible, ...extra]
  }, [stored, pending])

  return {
    status,
    error: error ?? closed,
    reload,
    messages,
    session,
    live: turn,
    replying,
    canSend: writable,
    canAskModel,
    isAgentChat,
    sendToTeam,
    askModel,
    steer,
    stop,
    retryTurn,
    retrySend,
    dropSend,
    choose,
    providers,
    loadProviders,
  }
}

export type { ChatBlock }
