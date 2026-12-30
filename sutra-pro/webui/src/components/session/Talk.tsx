import type { ReactElement } from 'react'
import { plainMessage } from '../../lib/addressed'
import type { FlowNames } from '../../lib/addressed'
import { faceOf } from '../../lib/faces'
import type { FaceKind } from '../../lib/faces'
import { clock, when } from '../../lib/when'
import { Markdown } from '../chat/markdown'
import { ClampText } from '../ui/ClampText'
import { Face } from '../ui/Face'
import { Icon } from '../ui/Icon'
import type { IconName } from '../ui/Icon'
import { OpenLine } from './OpenLine'
import { ThinkingRow } from './ThinkingRow'
import { OrphanLine, ToolLine } from './ToolLine'
import { who } from './readableCall'
import type { Part, Said } from './talkModel'

/** Somebody of a session: by a face, or by a sign when they have none. */
export interface Person {
  name: string
  face?: FaceKind
  no?: number
  sign?: IconName
}
/** The people of a session, as the page that shows it knows them. */
export interface People {
  /** Whose session it is. */
  me: Person
  /** Somebody else of the team, by the engine's name. */
  of?: (key: string) => Person
  flows?: FlowNames
}

const APP: Person = { name: 'The app', sign: 'box' }
const YOU: Person = { name: 'You', sign: 'user' }

function personOf(key: string, people: People): Person {
  if (key === 'agent') return people.me
  const name = who(key)
  if (name === 'You') return YOU
  if (key === 'app' || /^(system|validator)\b/i.test(key)) return APP
  const role = /^W-[\d.]+/.exec(key)?.[0] ?? key.toLowerCase()
  return (faceOf(role) && people.of?.(role)) || { name, face: faceOf(role), sign: 'user' }
}
export const nameIn = (people: People) => (s: Said): string => (s.helper ? `A helper of ${people.me.name}` : personOf(s.who, people).name)

const Sign = ({ of, live }: { of: Person; live?: boolean }): ReactElement =>
  of.face ? (
    <Face kind={of.face} no={of.no} size={24} state={live ? 'work' : 'idle'} />
  ) : (
    <span className="as-app" aria-hidden="true">
      <Icon name={of.sign ?? 'user'} size={13} />
    </span>
  )

const Texts = ({ items }: { items: ReadonlyArray<{ label: string; text: string }> }): ReactElement => (
  <>
    {items.map((x) => (
      <div key={x.label} role="group" aria-label={x.label}>
        <p className="as-note">{x.label}</p>
        <pre className="as-code">{x.text}</pre>
      </div>
    ))}
  </>
)
const Details = ({ items }: { items: ReadonlyArray<{ label: string; value: string }> }): ReactElement | null =>
  items.length === 0 ? null : (
    <dl className="as-details k-t13">
      {items.map((d) => (
        <div key={d.label}>
          <dt className="k-m">{d.label}</dt>
          <dd className="k-f2 k-wrap">{d.value}</dd>
        </div>
      ))}
    </dl>
  )

function PartView({ part, onSteps }: { part: Part; onSteps: (session: string) => void }): ReactElement {
  switch (part.kind) {
    case 'tool':
      return <ToolLine tool={part.tool} />
    case 'orphan':
      return <OrphanLine output={part.output} cut={part.cut} />
    case 'thinking':
      return <ThinkingRow block={part.block} />
    case 'given':
      return (
        <OpenLine icon="note" head="What it was given" sub={part.sub}>
          {() => (
            <>
              <Details items={part.details} />
              <Texts items={part.texts} />
            </>
          )}
        </OpenLine>
      )
    case 'answer':
      return (
        <OpenLine icon="list" head="Its whole answer" sub={part.sub}>
          {() => (
            <>
              <Details items={part.details} />
              <Texts items={[{ label: 'As it was written', text: part.raw }]} />
            </>
          )}
        </OpenLine>
      )
    case 'note':
      return (
        <p className="as-note" title={part.title}>
          {part.text}
        </p>
      )
    case 'steps':
      return part.state === 'gone' ? (
        <p className="as-note">Its steps are not on this computer any more.</p>
      ) : part.state === 'reading' ? (
        <p className="as-note" role="status">
          Loading its steps
        </p>
      ) : (
        <p className="as-note" role={part.state === 'failed' ? 'alert' : undefined}>
          {part.state === 'failed' && 'Its steps could not be read. '}
          <button type="button" className="k-lk blue" onClick={() => onSteps(part.session)}>
            {part.state === 'failed' ? 'Try again' : 'Show its steps, and what came back'}
          </button>
        </p>
      )
  }
}

function Turn({ said, people, live, onSteps }: { said: Said; people: People; live: boolean; onSteps: (session: string) => void }): ReactElement {
  const person = said.helper ? { name: nameIn(people)(said), sign: 'users' as const } : personOf(said.who, people)
  const text = said.plain ? said.text : plainMessage(said.text, people.flows)
  const time = clock(said.at)
  return (
    <section className={`as-said${said.helper ? ' helper' : ''}`} aria-label={[person.name, time].filter(Boolean).join(', ')}>
      <Sign of={person} live={live} />
      <div className="as-body">
        <p className="as-by">
          <b className="k-b6">{person.name}</b>
          {said.to && <span className="k-m">to {said.to === 'helper' ? 'a helper' : personOf(said.to, people).name}</span>}
          {time && (
            <time className="k-num k-t12 k-m" title={[when(said.at), said.facts].filter(Boolean).join('. ')}>
              {time}
            </time>
          )}
        </p>
        {text.trim() !== '' && (
          <ClampText text={text} lines={8} className={`as-words${said.plain ? ' plain' : ''}`}>
            {said.plain ? text : <Markdown text={text} />}
          </ClampText>
        )}
        {said.parts.map((p) => (
          <PartView key={p.id} part={p} onSteps={onSteps} />
        ))}
      </div>
    </section>
  )
}

/** Who said what, the oldest first, and under it what they did. While the session goes on, its last line says so. */
export function Talk({ talk, people, live, onSteps }: { talk: readonly Said[]; people: People; live: boolean; onSteps: (session: string) => void }): ReactElement {
  return (
    <div className="as-talk">
      {talk.map((s, i) => (
        <Turn key={s.id} said={s} people={people} live={live && i === talk.length - 1 && s.who === 'agent'} onSteps={onSteps} />
      ))}
      {live && (
        <p className="as-now k-t13 k-m" role="status">
          <span className="as-dots" aria-hidden="true">
            <span />
            <span />
            <span />
          </span>
          {people.me.name} is at work
        </p>
      )}
    </div>
  )
}
