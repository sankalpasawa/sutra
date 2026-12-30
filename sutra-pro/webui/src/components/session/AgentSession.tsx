import { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ReactElement, ReactNode } from 'react'
import { whatHappened } from '../../api/client'
import { PAGE_LIMIT, fetchTranscript, reasonCopy, transcriptDownloadHref } from '../../api/sessionFeed'
import { useCallSessions } from '../../hooks/useCallSessions'
import { RING_EVENTS, useSessionFeed } from '../../hooks/useSessionFeed'
import type { SessionFeed } from '../../hooks/useSessionFeed'
import { beforeAgain } from '../../lib/again'
import { JOB, faceOf, isJob } from '../../lib/faces'
import { money, tokens } from '../../lib/money'
import { when } from '../../lib/when'
import { modelName } from '../../screens/settings/usage/usageWords'
import { SLOP, distance } from '../chat/scroll'
import { Button } from '../ui/Button'
import { Failed, Nothing, Waiting } from '../ui/States'
import { RawTools } from './RawTools'
import { RawView, matchTotal, rawLine, withheldText } from './RawView'
import { SessionBar } from './SessionBar'
import type { SessionMode } from './SessionBar'
import { SessionHeader } from './SessionHeader'
import type { SessionState } from './SessionHeader'
import { Talk, nameIn } from './Talk'
import type { People } from './Talk'
import { fmtDuration } from './format'
import { ENGINE_NOT_KEPT, buildConversation } from './sessionModel'
import type { SessionTail, Turn } from './sessionModel'
import { useStableList } from './stableList'
import { noneKept, talkOf, talkText } from './talkModel'
import { growText, plainTerminal, terminalText } from './terminalText'
import '../../styles/session.css'

// xterm.js is loaded when the Terminal tab is first opened, never with the app
const TerminalView = lazy(() => import('./TerminalView'))

/** What a page that draws its own head over the session can say about it. */
export interface SessionFacts {
  /** When its first record was written; null while it loads and when nobody knows. */
  since: string | null
  /** It is shown from its first word on; null while that is not known yet. */
  whole: boolean | null
  live: boolean
}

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
  /** `page` has a page's room, the others a column's. */
  variant?: 'column' | 'panel' | 'page'
  /** the state of the agent's row (`TeamAgent.state`) when the host has one: a session opened by its id knows nothing else about the
   *  agent, so the header would call a failed or stopped agent "Done" */
  agentState?: string
  /** a host bumps it to read now */
  refreshKey?: string | number
  /** renders the close button when given */
  onClose?: () => void
  /** The page's own head in place of the session's. The session then opens at its first word, as far back as it can be held. */
  head?: (facts: SessionFacts) => ReactNode
  /** The names and faces of the people in it, where the page knows them. */
  people?: People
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

/** The real facts of the loaded session: since when, how long, tokens, a recorded cost. Nothing is estimated. */
function factsText(feed: SessionFeed, turns: Turn[]): string {
  const from = feed.meta?.started_at ?? feed.events[0]?.ts ?? null
  const took = feed.meta?.last_at && feed.meta.started_at ? Date.parse(feed.meta.last_at) - Date.parse(feed.meta.started_at) : NaN
  const sum = (key: 'input' | 'output' | 'costUsd'): number | null => turns.reduce<number | null>((n, t) => (t.footer[key] === null ? n : (n ?? 0) + t.footer[key]), null)
  const read = sum('input')
  const written = sum('output')
  // a session of Claude keeps its own running total, an engine's agent the price of each call
  const cost = feed.source === 'engine' ? sum('costUsd') : (turns[turns.length - 1]?.footer.costUsd ?? feed.meta?.usd ?? null)
  return [
    when(from) && `since ${when(from)}`,
    took >= 0 && fmtDuration(took),
    (read !== null || written !== null) && `${tokens(read ?? 0)} tokens read, ${tokens(written ?? 0)} written${feed.hasEarlier ? ' in what is loaded' : ''}`,
    cost !== null && money(cost),
  ]
    .filter(Boolean)
    .join(', ')
}

/** The one component that shows a session: as a conversation, as its raw lines, or as a terminal. It reads the real session through
 *  `useSessionFeed` (nothing is sample data) and says what it is doing in every state. */
export function AgentSession({ sessionId, nodeId, deptId, agent, runId, mode: modeProp, onModeChange, variant = 'column', agentState, refreshKey, onClose, head, people }: AgentSessionProps): ReactElement {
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

  // ---- the steps of an engine agent's calls (D891), the running one's too: the conversation and the terminal are made of them
  const terminal = mode === 'terminal'
  const calls = useCallSessions(feed.resolved?.sid ?? null, events, feed.liveCall, mode !== 'raw' && feed.source === 'engine')
  const liveText = useRef({ call: -1, text: '' })
  if (feed.liveCall) {
    const same = liveText.current.call === feed.liveCall.call
    liveText.current = { call: feed.liveCall.call, text: growText(same ? liveText.current.text : '', feed.liveCall.text) }
  }
  const grown = feed.liveCall ? liveText.current.text : ''
  const text = useMemo(
    () => (terminal && feed.source !== 'none' ? terminalText({ events, messages: feed.messages, agent: feed.agent?.name ?? '', earlier: feed.hasEarlier, windowed: feed.windowed, source: feed.source, tail, sessions: calls.sessions, running: calls.running, liveCall: feed.liveCall, liveText: grown }) : ''),
    [terminal, events, feed.messages, feed.agent?.name, feed.hasEarlier, feed.windowed, feed.source, tail, calls, feed.liveCall, grown],
  )
  const ofTeam = Boolean(feed.agent ?? feed.resolved?.agent)
  const talk = useMemo(() => (mode === 'conversation' ? talkOf({ turns, told: ofTeam ? 'app' : 'you', calls, liveText: grown }) : []), [mode, turns, ofTeam, calls, grown])

  // ---- the search of the raw lines
  const [wrap, setWrap] = useState(false)
  const [needle, setNeedle] = useState('')
  const [active, setActive] = useState(0)
  const matches = useMemo(() => (mode === 'raw' ? matchTotal(events, needle) : 0), [mode, events, needle])

  // ---- scroll: follow the newest event until the reader moves up
  const scrollRef = useRef<HTMLDivElement>(null)
  const [following, setFollowing] = useState(!head)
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

  // A page of its own opens at the first word: what came before is read until it is all here, or as much as is held at once. One that goes on
  // is followed at its end.
  const fromStart = head !== undefined && status === 'ready' && feed.q === ''
  const more = fromStart && feed.hasEarlier && !feed.windowed && events.length + PAGE_LIMIT <= RING_EVENTS && feed.error === null
  const { loadEarlier: readEarlier } = feed
  useEffect(() => {
    if (more && !feed.loadingEarlier) readEarlier()
  }, [more, feed.loadingEarlier, readEarlier, firstOff])
  const opened = useRef(false)
  useEffect(() => {
    if (!fromStart || opened.current) return
    opened.current = true
    if (feed.live) setFollowing(true)
    else setSeenEnd(newestEnd)
  }, [fromStart, feed.live, newestEnd])

  // "Show what came before" prepends above the reader: keep what they were looking at where it was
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
    if (mark && typeof mark.scrollIntoView === 'function') mark.scrollIntoView({ block: 'nearest', inline: 'center' })
  }, [active, matches, needle, mode])

  const step = useCallback(
    (by: 1 | -1): void => {
      if (matches > 0) setActive((i) => (i + by + matches) % matches)
    },
    [matches],
  )

  // ---- the head
  const ready = status === 'ready'
  const resolvedAgent = feed.resolved?.agent
  const key = resolvedAgent?.agent ?? feed.agent?.name ?? ''
  const cast = useMemo<People>(
    () => people ?? { me: { name: isJob(key) ? JOB[key] : resolvedAgent?.label || feed.agent?.name || 'Claude', face: faceOf(key), sign: 'code' } },
    [people, key, resolvedAgent?.label, feed.agent?.name],
  )
  const state: SessionState | null = !ready ? null : feed.live ? 'running' : endedState(resolvedAgent?.state ?? agentState)
  const model = resolvedAgent?.effective?.model || feed.meta?.model || turns.find((t) => t.footer.model)?.footer.model || ''
  const sid = feed.resolved?.sid ?? null
  // an engine's agent has a session for each call: the newest one that was kept is the one to go on with
  const lastKept = turns.reduce<number | null>((id, t) => (t.call?.session ? t.call.id : id), null)
  const resume = feed.resume ? () => Promise.resolve(feed.resume) : sid !== null && lastKept !== null ? () => fetchTranscript(sid, { call: lastKept, limit: 1 }).then((p) => p.resume) : null
  const shownText = (): string => (mode === 'raw' ? events.map(rawLine).join('\n') : terminal ? plainTerminal(text) : talkText(talk, nameIn(cast)))
  const before = ready && (feed.hasEarlier || feed.windowed || feed.droppedOldest > 0)

  let body: ReactElement
  if (status === 'resolving' || status === 'loading') body = <Waiting rows={6} label="Loading the session" />
  else if (status === 'error') body = <Failed title="The session could not be read" error={feed.error} onRetry={feed.refresh} />
  else if (status === 'empty') body = <Nothing left title={reasonCopy(feed.reason)} />
  else
    body = (
      <>
        {feed.windowed && (
          <p className="as-note" role="status">
            This is an older part of the session. What came after it is not loaded.
          </p>
        )}
        {feed.droppedOldest > 0 && !feed.windowed && (
          <p className="as-note" role="status">
            {`The newest ${RING_EVENTS.toLocaleString('en-US')} records are shown. ${feed.droppedOldest.toLocaleString('en-US')} older ${feed.droppedOldest === 1 ? 'one' : 'ones'} left this view.`}
          </p>
        )}
        {feed.hasEarlier && !more && (
          <div className="as-earlier">
            <Button small onClick={loadEarlier} disabled={feed.loadingEarlier}>
              {feed.loadingEarlier ? 'Loading what came before' : 'Show what came before'}
            </Button>
          </div>
        )}
        {!terminal && noneKept(turns) && <p className="as-note">{ENGINE_NOT_KEPT}</p>}
        {mode === 'raw' ? (
          events.length === 0 ? (
            <Nothing left title={`No line with “${feed.q}”`} />
          ) : (
            <RawView events={events} needle={needle} active={active} wrap={wrap} />
          )
        ) : terminal ? null : talk.length === 0 && !feed.live ? (
          <Nothing left title="This call has ended" text="Its record is not written yet." />
        ) : (
          <Talk talk={talk} people={cast} live={feed.live} onSteps={calls.ask} />
        )}
        {mode === 'raw' && withheldText(feed.skipped) !== '' && <p className="as-note">{withheldText(feed.skipped)}</p>}
      </>
    )

  return (
    <section className={`agent-session as-${variant}`} aria-label="Claude session" data-mode={mode}>
      {head ? (
        head({ since: ready && feed.q === '' ? (feed.meta?.started_at ?? events[0]?.ts ?? null) : null, whole: !ready || more || feed.q !== '' ? null : !before, live: feed.live })
      ) : (
        <SessionHeader of={cast.me} model={model && modelName(model)} state={state} facts={ready ? factsText(feed, turns) : ''} onClose={onClose} />
      )}
      <SessionBar mode={mode} onMode={changeMode} text={shownText} download={ready && sid !== null ? transcriptDownloadHref(sid) : null} resume={resume} narrow={variant !== 'page'} />
      {mode === 'raw' && (ready || feed.q !== '') && (
        <RawTools
          needle={needle}
          onNeedle={(next) => {
            setNeedle(next)
            setActive(0)
          }}
          looking={feed.status === 'resolving' || feed.status === 'loading'}
          matches={matches}
          onStep={step}
          whole={feed.q}
          onWhole={setQuery}
          wrap={wrap}
          onWrap={() => setWrap((w) => !w)}
        />
      )}
      {feed.q !== '' && mode === 'raw' && <p className="as-note">Only the lines of the whole session with “{feed.q}” are shown.</p>}
      {ready && feed.error !== null && (
        <p className="as-note k-ask" role="alert">
          The session could not be read again: {beforeAgain(whatHappened(feed.error).text)}{' '}
          <button type="button" className="k-lk blue" onClick={feed.refresh}>
            Try again
          </button>
        </p>
      )}
      {terminal && ready ? (
        <>
          {before ? body : null}
          <Suspense
            fallback={
              <p className="as-note" role="status">
                Opening the terminal
              </p>
            }
          >
            <TerminalView text={text} label={`${cast.me.name}, terminal`} />
          </Suspense>
          <p className="as-foot k-t12 k-m">
            It is there to read, not to type in.{feed.live && feed.liveCall?.tool ? ` Now: ${feed.liveCall.tool}.` : ''}
          </p>
        </>
      ) : (
        <div className="as-bodywrap">
          <div className="as-scroll" ref={scrollRef} onScroll={onScroll} tabIndex={0} role="region" aria-label={mode === 'raw' ? 'Raw lines' : 'Conversation'}>
            {body}
          </div>
          {ready && (feed.windowed || (!following && (feed.live || unseen > 0))) && (
            <Button small className="as-jump" onClick={jumpToLatest}>
              Go to the newest{unseen > 0 ? ` (${unseen} new)` : ''}
            </Button>
          )}
        </div>
      )}
    </section>
  )
}
