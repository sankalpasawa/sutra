import { useEffect, useState } from 'react'
import type { ReactElement } from 'react'
import { api } from '../../api/client'
import { stopWords } from '../../lib/projectText'
import type { FullMessage, LiveTurnView, Via } from '../../hooks/useLiveChat'
import { faceOf } from '../../lib/faces'
import type { FaceKind } from '../../lib/faces'
import { plainMessage } from '../../lib/addressed'
import type { FlowNames } from '../../lib/addressed'
import { beforeAgain } from '../../lib/again'
import { howLong, when } from '../../lib/when'
import { ClampText } from '../ui/ClampText'
import { Face } from '../ui/Face'
import { Icon } from '../ui/Icon'
import { Mark } from '../ui/Mark'
import { ThinkingRow } from '../session/ThinkingRow'
import { ToolLine } from '../session/ToolLine'
import { ChatCardView } from './ChatCardView'
import { OpenAsk, isAsking } from './OpenAsk'
import type { Asked } from './asked'
import { toToolBlock } from './blocks'
import { Markdown } from './markdown'
import { storedId } from './hitlink'
import { isBlank, isBrokeOff, liveParts, messageParts } from './messageModel'
import type { Part } from './messageModel'

/** Who answers in a chat: their face, and their number when they are a builder. */
export interface Speaker {
  kind: FaceKind
  no?: number
}

/** One part of what was said: words, a thought, tool calls, a card. Files and notices stand under it (Tail). */
function Body({ part, answered, id = 0 }: { part: Part; answered?: boolean; id?: number }): ReactElement | null {
  switch (part.t) {
    case 'text':
      return part.streaming ? (
        <Markdown text={part.text} streaming />
      ) : (
        <ClampText text={part.text}>
          <Markdown text={part.text} />
        </ClampText>
      )
    case 'thinking':
      return part.open ? null : <ThinkingRow block={{ kind: 'thinking', id: 'thought', label: 'Thought', text: '', durationMs: null, expandable: false }} />
    case 'tools':
      return (
        <div className="ch-tools">
          {part.blocks.map((b) => (
            <ToolLine key={b.id} tool={toToolBlock(b)} />
          ))}
        </div>
      )
    case 'card':
      return isAsking(part.card) && !answered && id > 0 ? <OpenAsk card={part.card} messageId={id} /> : <ChatCardView card={part.card} answered={answered} />
    default:
      return null
  }
}

/** The files that went with a message, and what became of it when it has not arrived. */
function Tail({ parts, onRetry, onDrop }: { parts: Part[]; onRetry?: (via?: Via) => void; onDrop?: () => void }): ReactElement {
  const names = parts.flatMap((p) => (p.t === 'files' ? p.names : []))
  return (
    <>
      {names.length > 0 && (
        <ul className="ch-files" aria-label="Files">
          {names.map((n, i) => (
            <li key={i} title={n}>
              <Icon name="file" size={13} />
              <span className="k-ell">{n}</span>
            </li>
          ))}
        </ul>
      )}
      {parts.map((p, i) =>
        p.t === 'notice' ? (
          <p key={i} className={`k-t12 ${p.tone === 'bad' ? 'k-bad' : 'k-m'}`} role={p.tone === 'bad' ? 'alert' : undefined}>
            {p.retry && onRetry ? beforeAgain(p.text) : p.text}{' '}
            {p.retry && onRetry && (
              <>
                {p.over ? (
                  <>
                    <button type="button" className="k-lk blue" title="This chat answers itself" onClick={() => onRetry('chat')}>
                      Ask the chat
                    </button>
                    <button type="button" className="k-lk blue ch-drop" title="They start a new run with it, up to your usual budget" onClick={() => onRetry('team')}>
                      Let the team do it
                    </button>
                  </>
                ) : (
                  <button type="button" className="k-lk blue" onClick={() => onRetry()}>
                    Try again
                  </button>
                )}
                {onDrop && (
                  <button type="button" className="k-lk ch-drop" onClick={onDrop}>
                    Take it out
                  </button>
                )}
              </>
            )}
          </p>
        ) : null,
      )}
    </>
  )
}

/** A question of the team that is over, or that is answered below: what it asked and its choices, the one that was taken with a check. */
const Question = ({ asked, flows }: { asked: Asked; flows?: FlowNames }): ReactElement => (
  <>
    <ClampText text={asked.body}>
      <Markdown text={plainMessage(asked.body, flows)} />
    </ClampText>
    {asked.options.length > 0 && <ul className="ch-opts" aria-label="The choices">
      {asked.options.map((o, i) => (
        <li key={i} className={i === asked.taken ? 'on' : undefined}>
          {/* no empty ring beside the others: it would look like something to press */}
          {i === asked.taken ? <Mark state="done" size={15} label="taken" /> : <i className="ch-opt" aria-hidden="true" />}
          <span className="k-gr k-wrap">
            {o.label}
            {o.note && <span className="ask-note">{o.note}</span>}
          </span>
        </li>
      ))}
    </ul>}
    {asked.said && (
      <ClampText text={asked.said} className="k-wrap">
        You answered: “{asked.said}”
      </ClampText>
    )}
  </>
)

/** A run that a fault broke off, and why, as far as its record has words for you. */
function BrokeOff({ task }: { task?: string }): ReactElement {
  const [why, setWhy] = useState('')
  useEffect(() => {
    let alive = true
    if (task)
      api.get<{ outcome?: string }>(`/api/tasks/${encodeURIComponent(task)}`).then(
        (t) => alive && setWhy(stopWords(t.outcome, null)),
        () => undefined,
      )
    return () => {
      alive = false
    }
  }, [task])
  const known = why !== '' && why !== 'Something went wrong'
  return <p>{known ? `The run stopped: ${why.charAt(0).toLowerCase()}${why.slice(1)}.` : 'Something went wrong, and the run stopped.'} Nothing that was built is lost.</p>
}

/** One message of the chat: yours in a bubble at the right, an answer beside the face of whoever gave it, a note of the app itself as one quiet
 *  line. It draws what `messageParts` says; a message with nothing to show is not drawn. */
export function Message({ m, speaker, hit = false, asked, words, flows, onRetry, onDrop }: { m: FullMessage; speaker: Speaker; hit?: boolean; asked?: Asked; words?: string; flows?: FlowNames; onRetry: (id: string, via?: Via) => void; onDrop: (id: string) => void }): ReactElement | null {
  const parts = messageParts(m)
  if (isBlank(parts)) return null
  const at = { 'data-mid': m.id, 'aria-current': hit ? ('true' as const) : undefined }
  const said = when(m.at)
  if (m.role === 'user')
    return (
      <div className="ch-you" {...at} title={said || undefined}>
        {m.text.trim() !== '' && (
          <div className="ch-bubble">
            <ClampText text={words ?? m.text} lines={8} className="ch-plain" />
          </div>
        )}
        <Tail parts={parts} onRetry={(via) => onRetry(m.id, via)} onDrop={() => onDrop(m.id)} />
      </div>
    )
  const body = parts.filter((p) => p.t !== 'files' && p.t !== 'notice').map((p) => (p.t === 'text' ? { ...p, text: plainMessage(p.text, flows) } : p))
  if (isBrokeOff(m))
    return (
      <div className="ch-note" {...at} title={said || undefined}>
        <BrokeOff task={m.taskId} />
      </div>
    )
  if (m.role === 'system' || m.kind === 'note')
    return (
      <div className="ch-note" {...at} title={said || undefined}>
        {body.map((p, i) => (
          <Body key={i} part={p} />
        ))}
        <Tail parts={parts} />
      </div>
    )
  const kind = faceOf(m.who) ?? speaker.kind
  return (
    <div className={`ch-msg${m.kind === 'error' ? ' error' : ''}`} {...at}>
      <Face kind={kind} no={kind === speaker.kind ? speaker.no : undefined} size={24} />
      <div className="ch-said">
        {asked ? <Question asked={asked} flows={flows} /> : body.map((p, i) => <Body key={i} part={p} answered={m.answered} id={storedId(m.id)} />)}
        <Tail parts={parts} onRetry={() => onRetry(m.id)} />
        {said && (
          <time className="k-t12 k-m k-num" dateTime={m.at} title={m.via?.model || m.via?.provider || undefined}>
            {said}
          </time>
        )}
      </div>
    </div>
  )
}

const DOING: Partial<Record<LiveTurnView['state'], string>> = {
  accepted: 'Starting…',
  connecting: 'Connecting…',
  running: 'Thinking…',
  backoff: 'Trying again…',
  stopping: 'Stopping…',
  stopped: 'Stopped.',
}
/** After this much silence in the middle of an answer the chat says how long it has been quiet. */
const QUIET_MS = 15_000

/** The answer that is being written now. */
export function Answering({ turn, speaker, onRetry }: { turn: LiveTurnView; speaker: Speaker; onRetry: (id: number) => void }): ReactElement {
  const parts = liveParts(turn.blocks)
  const quiet = turn.state === 'running' && turn.idleMs > QUIET_MS
  // while words arrive they say enough; before the first one, and in every other state, one line says what goes on
  const words = quiet ? `Quiet for ${howLong(turn.idleMs / 1000)}` : turn.state !== 'running' || isBlank(parts) || parts.some((p) => p.t === 'thinking' && p.open) ? DOING[turn.state] : undefined
  return (
    <div className="ch-msg" aria-live="polite">
      <Face kind={speaker.kind} no={speaker.no} size={24} state={turn.state === 'stopped' || turn.state === 'failed' ? 'idle' : 'work'} />
      <div className="ch-said" title={turn.model || turn.provider || undefined}>
        {parts.map((p, i) => (
          <Body key={i} part={p} />
        ))}
        {words && (
          <span className={turn.state === 'stopped' ? 'k-m' : 'k-shine'} role="status">
            {words}
          </span>
        )}
        {turn.state === 'failed' && (
          <p className="k-t12 k-bad" role="alert">
            {beforeAgain(turn.error ?? 'The model could not answer.')}{' '}
            {turn.messageId != null && (
              <button type="button" className="k-lk blue" onClick={() => onRetry(turn.messageId as number)}>
                Try again
              </button>
            )}
          </p>
        )}
      </div>
    </div>
  )
}
