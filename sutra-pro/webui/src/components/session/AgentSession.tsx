import { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ReactElement } from 'react'
import { PAGE_LIMIT, reasonCopy, transcriptDownloadHref } from '../../api/sessionFeed'
import { useCallSessions } from '../../hooks/useCallSessions'
import { RING_EVENTS, useSessionFeed } from '../../hooks/useSessionFeed'
import type { SessionFeed } from '../../hooks/useSessionFeed'
import { SLOP, distance } from '../chat/scroll'
import { beforeAgain } from '../../lib/again'
import { JOB, faceOf, isJob } from '../../lib/faces'
import { CopyButton } from '../ui/CopyButton'
import { ConversationView, noneKept } from './ConversationView'
import { RawView, matchTotal, rawLine, withheldText } from './RawView'
import { SessionHeader } from './SessionHeader'
import { useStableList } from './stableList'
import type { SessionMode, SessionState } from './SessionHeader'
import { fmtCost, fmtDuration, resumeCommand, startedLabel } from './format'
import { ENGINE_NOT_KEPT, buildConversation } from './sessionModel'
import type { SessionTail, Turn } from './sessionModel'
import { growText, terminalText } from './terminalText'
import '../../styles/session.css'

// xterm.js is loaded when the Terminal tab is first opened, never with the app
const TerminalView = lazy(() => import('./TerminalView'))

export interface AgentSessionProps {
  /** a chat session id (cs_...). Precedence: sessionId > nodeId > deptId(+agent,+runId) */
  sessionId?: string
  /** a graph node id: the node's chat session */
  nodeId?: string
  /** a team: with `agent` that agent's session, without it the team's active chat session */
  deptId?: string
  /** a function name (identity..audit) or a step ref; only with deptId */
  agent?: string
  /** pins the run for agent lookups (omit = the live run, else the latest) */
  runId?: string
  /** default 'conversation'; the host controls it only when it passes `onModeChange` */
  mode?: SessionMode
  onModeChange?: (mode: SessionMode) => void
  /** density only */
  variant?: 'column' | 'panel' | 'inline'
  /** the state of the agent's row (`TeamAgent.state`) when the host has one: a session opened by its id knows nothing else about the
   *  agent, so the header would call a failed or stopped agent "Done" */
  agentState?: string
  /** a host bumps it to read now */
  refreshKey?: string | number
  /** renders the close button when given */
  onClose?: () => void
}

/** An engine step's node states (schema.py `nodes.state`) that are not finished work: when its session is no longer live, it stopped
 *  before it was done. `running` is left out: the agent rows of a Claude team (`agent_nodes.state`) use it too, between live turns. */
const UNFINISHED = new Set(['waiting', 'waiting_on_you', 'left_open', 'idle', 'not_made'])

/** The header state of a session that is not live, from its agent's row state. Two vocabularies reach it: an engine step's node state, in
 *  the engine's own words (j2_map.py WORDS: `filed` "filed and checked", `done_unchecked` "done · checks did not pass", `fault` failed),
 *  and a Claude team agent's row state (`failed`, `cancelled`, `expired`, `done`, ...). A failed or faulted agent failed, a cancelled or
 *  expired one was stopped, a step whose checks did not pass says so, an unfinished step says so; anything else is done, as before. */
export function endedState(rowState: string | undefined): SessionState {
  if (rowState === 'failed' || rowState === 'fault') return 'failed'
  if (rowState === 'cancelled' || rowState === 'expired') return 'stopped'
  if (rowState === 'done_unchecked') return 'unchecked'
  if (rowState !== undefined && UNFINISHED.has(rowState)) return 'unfinished'
  return 'done'
}

const numberWord = (n: number): string => n.toLocaleString('en-US')

/** The real facts of the loaded session: started, how long, tokens, a recorded cost. Nothing is estimated. */
function metaParts(feed: SessionFeed, turns: Turn[]): string[] {
  const parts: string[] = []
  const first = feed.events[0]?.ts ?? null
  const started = feed.meta?.started_at ?? first
  if (started || feed.events.length > 0) parts.push(startedLabel(started))
  const from = feed.meta?.started_at ? Date.parse(feed.meta.started_at) : NaN
  const to = feed.meta?.last_at ? Date.parse(feed.meta.last_at) : NaN
  if (Number.isFinite(from) && Number.isFinite(to) && to >= from) parts.push(fmtDuration(to - from))
  let tin: number | null = null
  let tout: number | null = null
  for (const t of turns) {
    if (t.footer.input !== null) tin = (tin ?? 0) + t.footer.input
    if (t.footer.output !== null) tout = (tout ?? 0) + t.footer.output
  }
  if (tin !== null || tout !== null) {
    parts.push(`in ${numberWord(tin ?? 0)} / out ${numberWord(tout ?? 0)} tokens${feed.hasEarlier ? ' in the loaded events' : ''}`)
  }
  let cost: number | null = null
  if (feed.source === 'engine') {
    for (const t of turns) if (t.footer.costUsd !== null) cost = (cost ?? 0) + t.footer.costUsd
  } else {
    cost = turns.length > 0 ? turns[turns.length - 1].footer.costUsd : null
    cost ??= feed.meta?.usd ?? null
  }
  if (cost !== null) parts.push(fmtCost(cost))
  return parts
}

/** The one component that draws a Claude session: the conversation the way Claude desktop shows it, or every raw event.
 *  It reads the real session through `useSessionFeed` (nothing is sample data) and says what it is doing in every state. */
export function AgentSession({
  sessionId,
  nodeId,
  deptId,
  agent,
  runId,
  mode: modeProp,
  onModeChange,
  variant = 'column',
  agentState,
  refreshKey,
  onClose,
}: AgentSessionProps): ReactElement {
  const feed = useSessionFeed({ sessionId, nodeId, deptId, agent, runId }, { refreshKey })
  const { status } = feed
  // a poll that found nothing new still builds a new array: keep the list (and everything keyed on it) as it was
  const events = useStableList(feed.events)

  // ---- mode: the host's when it passes onModeChange, else ours
  const [ownMode, setOwnMode] = useState<SessionMode>(modeProp ?? 'conversation')
  const mode: SessionMode = onModeChange ? (modeProp ?? 'conversation') : ownMode
  const setQuery = feed.setQuery
  const changeMode = (next: SessionMode): void => {
    if (next !== 'raw' && feed.q !== '') setQuery('') // a whole-session search belongs to Raw
    if (!onModeChange) setOwnMode(next)
    onModeChange?.(next)
  }

  // ---- what to draw
  // a tool call with no result is Running only while the session is: the model is told where the loaded events stand
  const tail: SessionTail = feed.windowed ? 'cut' : feed.live ? 'live' : 'ended'
  const turns = useMemo(() => (feed.source === 'none' ? [] : buildConversation(events, feed.source, tail)), [events, feed.source, tail])

  // ---- the terminal (D891): the agent's calls with what each one's Claude session holds, the running one's too
  const terminal = mode === 'terminal'
  const callSessions = useCallSessions(feed.resolved?.sid ?? null, events, feed.liveCall, terminal && feed.source === 'engine')
  const liveText = useRef({ call: -1, text: '' })
  if (feed.liveCall) {
    const same = liveText.current.call === feed.liveCall.call
    liveText.current = { call: feed.liveCall.call, text: growText(same ? liveText.current.text : '', feed.liveCall.text) }
  }
  const grown = feed.liveCall ? liveText.current.text : ''
  const text = useMemo(
    () => (terminal && feed.source !== 'none' ? terminalText({ events, messages: feed.messages, agent: feed.agent?.name ?? '', earlier: feed.hasEarlier, windowed: feed.windowed, source: feed.source, tail, sessions: callSessions.sessions, running: callSessions.running, liveCall: feed.liveCall, liveText: grown }) : ''),
    [terminal, events, feed.messages, feed.agent?.name, feed.hasEarlier, feed.windowed, feed.source, tail, callSessions, feed.liveCall, grown],
  )

  // ---- raw toolbar state
  const [wrap, setWrap] = useState(false)
  const [needle, setNeedle] = useState('')
  const [active, setActive] = useState(0)
  const matches = useMemo(() => (mode === 'raw' ? matchTotal(events, needle) : 0), [mode, events, needle])
  // what "Copy all" copies: made when the loaded events change (in the Raw view), not on every render
  const allLines = useMemo(() => (mode === 'raw' ? events.map(rawLine).join('\n') : ''), [mode, events])

  // ---- scroll: follow the newest event until the reader moves up
  const scrollRef = useRef<HTMLDivElement>(null)
  const [following, setFollowing] = useState(true)
  const [seenEnd, setSeenEnd] = useState(0)
  const newestEnd = events.length > 0 ? events[events.length - 1].end : 0
  const firstOff = events.length > 0 ? events[0].off : 0
  const unseen = following ? 0 : events.filter((e) => e.off >= seenEnd).length

  const onScroll = (): void => setFollowing(distance(scrollRef.current) <= SLOP)

  useLayoutEffect(() => {
    const el = scrollRef.current
    if (el && following && !feed.windowed) {
      el.scrollTop = el.scrollHeight
      setSeenEnd(newestEnd)
    }
  }, [newestEnd, following, mode, status, feed.windowed])

  // "Load earlier events" prepends above the reader: keep what they were looking at where it was
  const anchor = useRef<{ height: number; top: number } | null>(null)
  const loadEarlier = (): void => {
    const el = scrollRef.current
    if (el) anchor.current = { height: el.scrollHeight, top: el.scrollTop }
    feed.loadEarlier()
  }
  useLayoutEffect(() => {
    const el = scrollRef.current
    const a = anchor.current
    if (el && a && !feed.loadingEarlier) {
      el.scrollTop = a.top + (el.scrollHeight - a.height)
      anchor.current = null
    }
  }, [firstOff, feed.loadingEarlier])

  const jumpToLatest = (): void => {
    if (feed.windowed) feed.jumpToLatest()
    setFollowing(true)
    const el = scrollRef.current
    if (el) el.scrollTop = el.scrollHeight
    setSeenEnd(newestEnd)
  }

  // the current match comes into view
  useEffect(() => {
    if (mode !== 'raw' || matches === 0) return
    const mark = scrollRef.current?.querySelector(`[data-match="${active}"]`)
    if (mark && typeof mark.scrollIntoView === 'function') mark.scrollIntoView({ block: 'nearest' })
  }, [active, matches, needle, mode])

  const step = useCallback(
    (by: 1 | -1): void => {
      if (matches > 0) setActive((i) => (i + by + matches) % matches)
    },
    [matches],
  )

  // ---- the header
  const ready = status === 'ready'
  const resolvedAgent = feed.resolved?.agent
  const key = resolvedAgent?.agent ?? ''
  const name = isJob(key) ? JOB[key] : resolvedAgent?.label || feed.agent?.name || 'Claude session'
  const model = resolvedAgent?.effective?.model || feed.meta?.model || turns.find((t) => t.footer.model)?.footer.model || ''
  const state: SessionState | null = !ready ? null : feed.live ? 'running' : endedState(resolvedAgent?.state ?? agentState)
  const resume = feed.resume ? resumeCommand(feed.resume.cwd, feed.resume.session_id) : null
  const sid = feed.resolved?.sid ?? null

  const showToolbar = mode === 'raw' && (ready || feed.q !== '')
  const withheld = withheldText(feed.skipped)

  let body: ReactElement
  if (status === 'resolving') {
    body = (
      <p className="as-msg" role="status">
        Finding the session...
      </p>
    )
  } else if (status === 'loading') {
    body = (
      <div className="as-skeleton" role="status" aria-label="Loading the session">
        {[0, 1, 2, 3].map((i) => (
          <span key={i} className="as-skel-line" />
        ))}
      </div>
    )
  } else if (status === 'error') {
    body = (
      <div className="as-msg" role="alert">
        <p>{beforeAgain(feed.error ?? 'The session could not be read.')}</p>
        <button type="button" className="as-btn" onClick={feed.refresh}>
          Try again
        </button>
      </div>
    )
  } else if (status === 'empty') {
    body = <p className="as-msg">{reasonCopy(feed.reason)}</p>
  } else {
    body = (
      <>
        {feed.windowed && (
          <p className="as-note as-window" role="status">
            Showing an older window. Jump to latest reloads the tail.
          </p>
        )}
        {feed.droppedOldest > 0 && !feed.windowed && (
          <p className="as-note as-ring" role="status">
            {`Showing the newest ${numberWord(RING_EVENTS)} events. ${numberWord(feed.droppedOldest)} older ${feed.droppedOldest === 1 ? 'event' : 'events'} left this view.`}
          </p>
        )}
        {feed.hasEarlier && (
          <div className="as-earlier">
            <button type="button" className="as-btn" onClick={loadEarlier} disabled={feed.loadingEarlier}>
              {feed.loadingEarlier ? 'Loading earlier events...' : `Load ${PAGE_LIMIT} earlier events`}
            </button>
          </div>
        )}
        {!terminal && noneKept(turns) && <p className="as-note as-not-kept">{ENGINE_NOT_KEPT}</p>}
        {mode === 'raw' ? (
          events.length === 0 ? (
            <p className="as-msg">No event matches that search.</p>
          ) : (
            <RawView events={events} needle={needle} active={active} wrap={wrap} />
          )
        ) : terminal ? null : turns.length === 0 && !feed.live ? (
          <p className="as-msg">The call has ended. Its record is not written yet.</p>
        ) : (
          <ConversationView turns={turns} sid={sid} live={feed.live} liveCall={feed.liveCall} />
        )}
        {mode === 'raw' && withheld !== '' && <p className="as-withheld">{withheld}</p>}
      </>
    )
  }

  return (
    <section className={`agent-session as-${variant}`} aria-label="Claude session" data-mode={mode}>
      <SessionHeader
        name={name}
        face={faceOf(key || feed.agent?.name)}
        chip={model}
        state={state}
        mode={mode}
        onMode={changeMode}
        resume={resume}
        meta={ready ? metaParts(feed, turns) : []}
        onClose={onClose}
      />
      {showToolbar && (
        <div className="as-toolbar" role="toolbar" aria-label="Raw events">
          <input
            type="search"
            className="as-search"
            aria-label="Search the loaded events"
            placeholder="Search events"
            value={needle}
            onChange={(e) => {
              setNeedle(e.target.value)
              setActive(0)
            }}
          />
          {needle.trim() !== '' && (
            <span className="as-count as-num" role="status">
              {matches === 0 ? 'No matches in the loaded events' : `${matches} ${matches === 1 ? 'match' : 'matches'} in the loaded events`}
            </span>
          )}
          <button type="button" className="as-btn" onClick={() => step(-1)} disabled={matches === 0} aria-label="Previous match">
            Prev
          </button>
          <button type="button" className="as-btn" onClick={() => step(1)} disabled={matches === 0} aria-label="Next match">
            Next
          </button>
          <button type="button" className="as-btn" onClick={() => setQuery(needle)} disabled={needle.trim() === ''}>
            Search the whole session
          </button>
          {feed.q !== '' && (
            <button type="button" className="as-btn" onClick={() => setQuery('')}>
              Clear the whole-session search
            </button>
          )}
          <button type="button" className="as-btn" aria-pressed={wrap} onClick={() => setWrap((w) => !w)}>
            Wrap
          </button>
          <CopyButton label="loaded events" value={allLines} text="Copy all" className="as-btn" ariaLabel="Copy all loaded events, one JSON per line" />
          {sid !== null && (
            <a className="as-btn as-btn-link" href={transcriptDownloadHref(sid)} download="session.jsonl">
              Download
            </a>
          )}
        </div>
      )}
      {feed.q !== '' && mode === 'raw' && (
        <p className="as-note as-qnote">Showing the events of the whole session that match &ldquo;{feed.q}&rdquo;.</p>
      )}
      {ready && feed.error !== null && (
        <p className="as-note as-refresh-error" role="alert">
          The session could not be refreshed: {beforeAgain(feed.error)}{' '}
          <button type="button" className="as-link" onClick={feed.refresh}>
            Try again
          </button>
        </p>
      )}
      {terminal && ready ? (
        <>
          {feed.windowed || feed.droppedOldest > 0 || feed.hasEarlier ? body : null}
          <Suspense
            fallback={
              <p className="as-msg" role="status">
                Opening the terminal...
              </p>
            }
          >
            <TerminalView text={text} label={`${name}, terminal`} />
          </Suspense>
        </>
      ) : (
        <div className="as-bodywrap">
          <div className="as-scroll" ref={scrollRef} onScroll={onScroll} tabIndex={0} role="region" aria-label={mode === 'raw' ? 'Raw events' : 'Conversation'}>
            {body}
          </div>
          {ready && (feed.windowed || (!following && (feed.live || unseen > 0))) && (
            <button type="button" className="as-jump" onClick={jumpToLatest}>
              Jump to latest{unseen > 0 ? ` (${unseen} new)` : ''}
            </button>
          )}
        </div>
      )}
      {ready && (
        <div className="as-bar as-num">
          <span className="as-bar-text">
            {terminal ? 'View only' : `${events.length} ${events.length === 1 ? 'event' : 'events'} loaded`}
            {feed.live ? ', following live' : ''}
            {terminal && feed.liveCall && feed.liveCall.tool !== '' ? `. Now: ${feed.liveCall.tool}` : ''}
          </span>
          {!feed.live && (
            <button type="button" className="as-link" onClick={feed.refresh}>
              Refresh
            </button>
          )}
        </div>
      )}
    </section>
  )
}
