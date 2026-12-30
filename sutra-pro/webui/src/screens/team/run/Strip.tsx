import { useEffect, useState } from 'react'
import type { ReactElement } from 'react'
import { Button } from '../../../components/ui/Button'
import { Face } from '../../../components/ui/Face'
import { Icon } from '../../../components/ui/Icon'
import type { IconName } from '../../../components/ui/Icon'
import { Wf } from '../../../components/ui/lists'
import { clock, day } from '../../../lib/when'
import { useRun } from '../RunContext'
import { flowsIn } from '../map/nest'
import type { NestNode, Nest } from '../map/nest'
import { eventsOf } from './events'
import type { RunEvent } from './events'

const SHOWN = 3
const ICONS: ReadonlyArray<[RegExp, IconName]> = [[/^Reading/i, 'file'], [/^(Writing|Editing|Changing)/i, 'pen'], [/^Running/i, 'term'], [/search|grep|glob/i, 'search']]
export const toolIcon = (tool: string): IconName => ICONS.find(([re]) => re.test(tool))?.[1] ?? 'work'

/** What can begin as soon as a builder is free: not started, and everything it reads is built or being built. */
export function upNext(nest: Nest, n = 2): NestNode[] {
  const ready = (id: string): boolean => ['done', 'live', 'off'].includes(nest.byId.get(id)?.state ?? 'off')
  return flowsIn(nest.root).filter((x) => x.state === 'next' && (x.flow?.reads ?? []).every(ready)).slice(0, n)
}

/** The words of one event, with its workflow as a button. */
export function EventWords({ e, onOpen }: { e: RunEvent; onOpen?: (flow: NestNode) => void }): ReactElement {
  const f = e.flow
  const name = f && <Wf tag={f.tag} name={f.name} />
  return (
    <>
      {e.before} {f && (onOpen ? <button type="button" className="k-lk" onClick={() => onOpen(f)}>{name}</button> : name)}
      {e.after}
    </>
  )
}

/** The foot of the page while a run works or has stopped: who is at work and what each does this minute, then what just happened. Three rows in all. */
export function Strip({ live }: { live: boolean }): ReactElement {
  const run = useRun()
  const { state, nest, hands, go } = run
  const open = (n: NestNode): void => go({ side: 'workflow', of: n.id })
  const crew = live && nest ? state.live.map((l) => ({ l, n: nest.byId.get(l.key) ?? null })).filter((x): x is { l: (typeof state.live)[number]; n: NestNode } => x.n !== null) : []
  const more = crew.length > SHOWN ? crew.length - (SHOWN - 1) : 0
  const shown = crew.slice(0, more ? SHOWN - 1 : SHOWN)
  const events = eventsOf(run).filter((e) => !e.inside).slice(0, SHOWN - shown.length - (more ? 1 : 0))
  const next = live && nest ? upNext(nest) : []
  const when = events[0] ? day(events[0].at) : ''
  return (
    <section className="run-strip" aria-label={shown.length ? 'At work now' : 'What happened last'}>
      <header>
        <span className="k-b5">{shown.length ? 'At work now' : live || when === 'today' || !when ? 'Just now' : when[0]!.toUpperCase() + when.slice(1)}</span>
        <span className="k-gr k-ell run-next">{next.length > 0 && `Next: ${next.map((n) => n.name).join(', then ')}`}</span>
        <Button look="ghost" small end="right" onClick={() => go({ side: 'activity', of: '' })}>
          All activity
        </Button>
      </header>
      {shown.map(({ l, n }) => (
        <div key={l.key} className="run-line">
          <Face kind="builder" size={18} state="work" no={hands.get(l.key)?.builder} />
          <button type="button" className="k-lk k-b5 k-ell run-who" onClick={() => open(n)}>
            <Wf tag={n.tag} name={n.name} />
          </button>
          <Icon name={l.tool ? toolIcon(l.tool) : 'clock'} size={14} />
          <span className={`k-ell${l.tool ? ' k-shine' : ' k-m'}`}>{l.tool || 'starting'}</span>
        </div>
      ))}
      {more > 0 && (
        <button type="button" className="k-lk run-line k-m" onClick={() => go({ tab: 'plan' })}>
          {`and ${more} more at work`}
        </button>
      )}
      {events.map((e) => (
        <div key={e.key} className="run-line k-m">
          <span className="k-num run-when">{clock(e.at)}</span>
          {e.who ? <Face kind={e.who} size={18} no={e.no} /> : <span className="run-you"><Icon name={e.sign ?? 'user'} size={14} /></span>}
          <span className="k-ell">
            <EventWords e={e} onOpen={open} />
          </span>
        </div>
      ))}
    </section>
  )
}

/** The clock of the page: the minute moves while a run works. */
export function useMinute(on: boolean): number {
  const [now, setNow] = useState(() => Date.now() / 1000)
  useEffect(() => {
    if (!on) return
    setNow(Date.now() / 1000)
    const beat = setInterval(() => setNow(Date.now() / 1000), 30_000)
    return () => clearInterval(beat)
  }, [on])
  return now
}
