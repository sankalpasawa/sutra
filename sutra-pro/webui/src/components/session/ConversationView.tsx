import { useEffect, useRef, useState } from 'react'
import type { ReactElement, ReactNode } from 'react'
import { PAGE_LIMIT, fetchTranscript, reasonCopy } from '../../api/sessionFeed'
import type { TranscriptLiveCall } from '../../api/sessionFeed'
import { useDisclosure } from '../../hooks/useDisclosure'
import { beforeAgain } from '../../lib/again'
import { Markdown } from '../chat/markdown'
import { ClampText } from '../ui/ClampText'
import { Icon } from '../ui/Icon'
import { OrphanCard, ToolCard } from './ToolCard'
import { ThinkingRow } from './ThinkingRow'
import { clockLabel, fmtCost, fmtCount, fmtDuration } from './format'
import { ENGINE_CALL_NOT_KEPT, buildConversation } from './sessionModel'
import type { AssistantEntry, Block, Entry, Turn } from './sessionModel'
import { who } from './readableCall'
import type { ReadableTrigger } from './readableCall'

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`

/** The footer of a turn: Claude `Worked for 41 s · 12.3k in · 1.2k out`; an engine call `model · provider · 3.5 s · 800 in / 120 out · $0.01`. */
export function footerText(turn: Turn): string {
  const f = turn.footer
  const parts: string[] = []
  if (turn.source === 'engine') {
    if (f.model) parts.push(f.model)
    if (f.provider) parts.push(f.provider)
    if (f.elapsedMs !== null) parts.push(fmtDuration(f.elapsedMs))
    if (f.input !== null || f.output !== null) parts.push(`${f.input === null ? '?' : fmtCount(f.input)} in / ${f.output === null ? '?' : fmtCount(f.output)} out`)
    if (f.costUsd !== null) parts.push(fmtCost(f.costUsd))
    return parts.join(' · ')
  }
  if (f.elapsedMs !== null) parts.push(`Worked for ${fmtDuration(f.elapsedMs)}`)
  if (f.input !== null) parts.push(`${fmtCount(f.input)} in`)
  if (f.output !== null) parts.push(`${fmtCount(f.output)} out`)
  return parts.join(' · ')
}

/** Records the turn holds that this view does not draw: the ones the model counted, plus blocks of a type it does not know. */
export function otherCount(turn: Turn): number {
  let n = turn.otherRecords
  for (const e of turn.entries) {
    if (e.kind === 'assistant') n += e.blocks.filter((b) => b.kind === 'other').length
  }
  return n
}

function BlockView({ block }: { block: Block }): ReactElement | null {
  switch (block.kind) {
    case 'text':
      // an empty reply is not drawn: no hollow bubble
      return block.text.trim() === '' ? null : (
        <div className="as-text">
          <Markdown text={block.text} />
        </div>
      )
    case 'thinking':
      return <ThinkingRow block={block} />
    case 'tool':
      return <ToolCard tool={block} />
    default:
      return null // an unknown block type is counted ("N other records"), never drawn
  }
}

function hasContent(entry: AssistantEntry): boolean {
  return entry.blocks.some((b) => (b.kind === 'text' ? b.text.trim() !== '' : b.kind !== 'other'))
}

function EntryView({ entry }: { entry: Entry }): ReactElement | null {
  switch (entry.kind) {
    case 'assistant':
      return hasContent(entry) ? (
        <div className="as-assistant" data-message={entry.messageId || undefined}>
          {entry.blocks.map((b) => (
            <BlockView key={b.id} block={b} />
          ))}
        </div>
      ) : null
    case 'orphan':
      return <OrphanCard toolUseId={entry.toolUseId} output={entry.output} cut={entry.cut} />
    case 'system':
      return <p className="as-system">{entry.text}</p>
    case 'unreadable':
      // a quiet row where the record sits; the server's own reason is its tooltip
      return (
        <p className="as-system" title={entry.reason || undefined}>
          A record could not be read
        </p>
      )
    case 'user_text':
      return (
        <div className="as-user-text-entry">
          <ClampText text={entry.text} lines={5} className="as-user-text">
            {entry.text}
          </ClampText>
        </div>
      )
  }
}

const isSub = (e: Entry): boolean => (e.kind === 'assistant' || e.kind === 'orphan' || e.kind === 'user_text') && e.subagent

/** Consecutive subagent entries share one indented, ruled group with the label "Subagent". */
function Entries({ entries }: { entries: Entry[] }): ReactElement {
  const groups: { sub: boolean; items: Entry[] }[] = []
  for (const e of entries) {
    const sub = isSub(e)
    const last = groups[groups.length - 1]
    if (last && last.sub === sub) last.items.push(e)
    else groups.push({ sub, items: [e] })
  }
  return (
    <>
      {groups.map((g) => {
        const body: ReactNode = g.items.map((e) => <EntryView key={e.id} entry={e} />)
        return g.sub ? (
          <div key={g.items[0].id} className="as-subagent">
            <div className="as-sub-tag">Subagent</div>
            {body}
          </div>
        ) : (
          <div key={g.items[0].id} className="as-group">
            {body}
          </div>
        )
      })}
    </>
  )
}

function SystemPrompt({ text }: { text: string }): ReactElement {
  const d = useDisclosure()
  return (
    <div className="as-sysprompt" data-open={d.open ? 'true' : 'false'}>
      <button type="button" className="as-row as-head" {...d.buttonProps}>
        <span className="as-badge" aria-hidden="true">
          <Icon name="note" size={14} />
        </span>
        <span className="as-main trunc">System prompt</span>
        <span className="as-end">
          <span className="as-chev" aria-hidden="true">
            <Icon name="down" size={14} />
          </span>
        </span>
      </button>
      {d.open && (
        <div {...d.panelProps} className="as-panel-body">
          <pre className="as-pre">{text}</pre>
        </div>
      )}
    </div>
  )
}

type Drilled = { status: 'idle' } | { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; turns: Turn[]; note: string }

/** An engine call with a full Claude session behind it (D549): reads that call's session once (`?call=N`, the newest page) and draws it. */
function DrillCard({ sid, call }: { sid: string; call: number }): ReactElement {
  const [state, setState] = useState<Drilled>({ status: 'idle' })
  const alive = useRef(true)
  useEffect(
    () => () => {
      alive.current = false
    },
    [],
  )
  const open = (): void => {
    setState({ status: 'loading' })
    fetchTranscript(sid, { call, limit: PAGE_LIMIT }).then(
      (page) => {
        if (!alive.current) return
        if (page.source !== 'claude' || page.events.length === 0) {
          setState({ status: 'ready', turns: [], note: reasonCopy(page.reason || 'no_turn_yet') })
          return
        }
        setState({
          status: 'ready',
          turns: buildConversation(page.events, 'claude', page.live ? 'live' : 'ended'),
          note: page.prev_before !== null ? `Showing the newest ${PAGE_LIMIT} events of this call's session.` : '',
        })
      },
      (e: unknown) => {
        if (alive.current) setState({ status: 'error', message: e instanceof Error ? e.message : String(e) })
      },
    )
  }
  return (
    <div className="as-drill">
      {state.status === 'idle' && (
        <button type="button" className="as-link" onClick={open}>
          Open the full Claude session
        </button>
      )}
      {state.status === 'loading' && (
        <p className="as-note" role="status">
          Opening the Claude session...
        </p>
      )}
      {state.status === 'error' && (
        <p className="as-note" role="alert">
          {beforeAgain(state.message)}{' '}
          <button type="button" className="as-link" onClick={open}>
            Try again
          </button>
        </p>
      )}
      {state.status === 'ready' && (
        <div className="as-drill-body" aria-label="The full Claude session of this call" role="group">
          <button type="button" className="as-link as-crumb" onClick={() => setState({ status: 'idle' })}>
            {`Call ${call} · back`}
          </button>
          {state.turns.length === 0 ? <p className="as-note">{state.note}</p> : <ConversationView turns={state.turns} sid={null} live={false} liveCall={null} />}
          {state.turns.length > 0 && state.note !== '' && <p className="as-note">{state.note}</p>}
        </div>
      )}
    </div>
  )
}

/** The original system prompt, prompt and reply of a readable engine call, collapsed: nothing is hidden, it is one click away. */
function OriginalCall({ system, prompt, reply }: { system: string | null; prompt: string; reply: string }): ReactElement {
  const d = useDisclosure()
  return (
    <div className="as-sysprompt as-rc-original" data-open={d.open ? 'true' : 'false'}>
      <button type="button" className="as-row as-head" {...d.buttonProps}>
        <span className="as-main trunc">Show the original prompt and reply</span>
        <span className="as-end">
          <span className="as-chev" aria-hidden="true">
            <Icon name="down" size={14} />
          </span>
        </span>
      </button>
      {d.open && (
        <div {...d.panelProps} className="as-panel-body">
          {system !== null && (
            <>
              <div className="as-section-head">System prompt</div>
              <pre className="as-pre">{system}</pre>
            </>
          )}
          <div className="as-section-head">Prompt</div>
          <pre className="as-pre">{prompt}</pre>
          <div className="as-section-head">Reply</div>
          <pre className="as-pre">{reply}</pre>
        </div>
      )}
    </div>
  )
}

/** "Chief of Staff → Reviewer": who wrote it and, when it says, who it is for. */
const fromTo = (from: string, to: string | null): string => (to === null ? who(from) : `${who(from)} → ${who(to)}`)

/** What woke the agent: the latest chat message, its task, or the checks its last try failed. Drawn on the other side, like a message to it. */
function TriggerView({ trigger }: { trigger: ReadableTrigger }): ReactElement {
  const head =
    trigger.kind === 'chat' ? fromTo(trigger.from ?? '', trigger.to) : trigger.kind === 'task' ? `Task: ${trigger.title}` : trigger.title
  return (
    <div className="as-rc-msg as-rc-in" data-kind={trigger.kind}>
      <div className="as-rc-head">
        <span className="as-rc-why">{trigger.kind === 'chat' ? 'Latest message' : trigger.kind === 'task' ? 'Its task' : 'Trying again'}</span>
        <span className="as-rc-who">{head}</span>
      </div>
      {trigger.text !== '' && (
        <ClampText text={trigger.text} lines={5} className="as-user-text">
          {trigger.text}
        </ClampText>
      )}
    </div>
  )
}

/** An engine call read as a conversation: what woke the agent, each message it wrote (from whom, to whom), the labelled details, what it
 *  was looking at, and the original one click away. */
function ReadableCallView({ turn, time }: { turn: Turn; time: string }): ReactElement | null {
  const r = turn.readable
  if (!r) return null
  const { from, trigger, given, messages, details } = r.call
  return (
    <div className="as-rc">
      {trigger && <TriggerView trigger={trigger} />}
      {messages.map((m, i) => (
        <div key={i} className="as-rc-msg as-rc-out">
          <div className="as-rc-head">
            <span className="as-rc-who">{fromTo(from, m.to)}</span>
            {i === 0 && time !== '' && <span className="as-time as-num">{time}</span>}
          </div>
          <div className="as-text">
            <Markdown text={m.text} />
          </div>
        </div>
      ))}
      {details.length > 0 && (
        <dl className="as-rc-details">
          {details.map((d) => (
            <div key={d.label} className="as-rc-detail">
              <dt>{d.label}</dt>
              <dd>{d.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {given.length > 0 && (
        <p className="as-rc-given">
          <span className="as-rc-label">Looking at</span>
          {given.map((g) => `${g.label}: ${g.value}`).join(' · ')}
        </p>
      )}
      <OriginalCall system={turn.systemPrompt} prompt={turn.user?.text ?? ''} reply={r.rawReply} />
    </div>
  )
}

function TurnView({ turn, sid, othersKept }: { turn: Turn; sid: string | null; othersKept: boolean }): ReactElement {
  const footer = footerText(turn)
  const other = otherCount(turn)
  const time = turn.user ? clockLabel(turn.user.ts) : ''
  return (
    <section className="as-turn" data-turn={turn.id}>
      {turn.systemPrompt && !turn.readable && <SystemPrompt text={turn.systemPrompt} />}
      {turn.readable && <ReadableCallView turn={turn} time={time} />}
      {!turn.readable && turn.user && (
        <div className="as-user">
          <div className="as-bubble">
            <ClampText text={turn.user.text} lines={8} className="as-user-text">
              {turn.user.text}
            </ClampText>
          </div>
          {time !== '' && <span className="as-time as-num">{time}</span>}
        </div>
      )}
      <Entries entries={turn.entries} />
      {turn.drillCall !== null && sid !== null && <DrillCard sid={sid} call={turn.drillCall} />}
      {turn.source === 'engine' && turn.drillCall === null && othersKept && <p className="as-note as-not-kept">{ENGINE_CALL_NOT_KEPT}</p>}
      {other > 0 && <p className="as-other">{plural(other, 'other record', 'other records')} (see Raw)</p>}
      {footer !== '' && <p className="as-foot as-num">{footer}</p>}
    </section>
  )
}

/** The three animated dots and "Running": the last row of a live session. */
export function LiveRow({ text }: { text?: string }): ReactElement {
  return (
    <div className="as-live" role="status">
      {text !== undefined && text.trim() !== '' && (
        <div className="as-text as-live-text">
          <Markdown text={text} streaming />
        </div>
      )}
      <div className="as-row as-live-row">
        <span className="as-dots" aria-hidden="true">
          <span />
          <span />
          <span />
        </span>
        <span className="as-main">Running</span>
        <span className="as-end" />
      </div>
    </div>
  )
}

/** An engine session whose calls all kept no Claude session: the whole session is missing the exact record (not one call of it). */
export function noneKept(turns: Turn[]): boolean {
  return turns.length > 0 && turns.every((t) => t.source === 'engine' && t.drillCall === null)
}

/** The conversation, oldest to newest: one block per turn. `sid` lets an engine call drill into its Claude session. */
export function ConversationView({
  turns,
  sid,
  live,
  liveCall,
}: {
  turns: Turn[]
  sid: string | null
  live: boolean
  liveCall: TranscriptLiveCall | null
}): ReactElement {
  // an engine session where some calls kept their Claude session and some did not: the ones that did not say so (when none kept one, the
  // session says it once, above the conversation: see `noneKept`)
  const someKept = turns.some((t) => t.drillCall !== null)
  return (
    <div className="as-conversation">
      {turns.map((t) => (
        <TurnView key={t.id} turn={t} sid={sid} othersKept={someKept} />
      ))}
      {live && <LiveRow text={liveCall?.text} />}
    </div>
  )
}
