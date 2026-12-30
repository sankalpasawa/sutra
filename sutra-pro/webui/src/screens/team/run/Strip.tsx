import { useEffect, useState } from 'react'
import type { ReactElement } from 'react'
import { Button } from '../../../components/ui/Button'
import { Face } from '../../../components/ui/Face'
import { Icon } from '../../../components/ui/Icon'
import type { IconName } from '../../../components/ui/Icon'
import { clock, day, runDay, runWhen } from '../../../lib/when'
import { useRun } from '../RunContext'
import { awaits, flowsIn, isMade } from '../map/nest'
import type { NestNode, Nest } from '../map/nest'
import { FlowName } from './FlowName'
import { atWorkIn } from './hands'
import { eventsOf } from './events'
import type { RunEvent } from './events'

const SHOWN = 3
const ICONS: ReadonlyArray<[RegExp, IconName]> = [[/^Read/i, 'file'], [/^(Writ|Wrote|Edit|Chang)/i, 'pen'], [/^R[au]n/i, 'term'], [/^Look|search|grep|glob/i, 'search']]
/** The sign of what somebody does ("Reading price.ts") or did ("Read price.ts"). */
export const toolIcon = (tool: string, other: IconName = 'work'): IconName => ICONS.find(([re]) => re.test(tool))?.[1] ?? other

/** What can begin as soon as a builder is free: not started, and everything it reads is built, being built or being fixed. */
export function upNext(nest: Nest, n = 2): NestNode[] {
  const ready = (id: string): boolean => {
    const n = nest.byId.get(id)
    return !n || isMade(n) || n.state === 'live' || n.state === 'bad'
  }
  return flowsIn(nest.root).filter((x) => x.state === 'next' && !awaits(x) && !x.flow?.unbuilt && (x.flow?.reads ?? []).every(ready)).slice(0, n)
}

/** The words of one event, with its workflow as a button. */
export function EventWords({ e, onOpen }: { e: RunEvent; onOpen?: (flow: NestNode) => void }): ReactElement {
  const f = e.flow
  const name = f && <FlowName n={f} />
  return (
    <>
      {e.before} {f && (onOpen ? <button type="button" className="k-lk" onClick={() => onOpen(f)}>{name}</button> : name)}
      {e.after}
    </>
  )
}

/** The head over the last things that happened: when that was. */
export function lately(at: number, now = Date.now() / 1000): string {
  if (now - at < 600) return 'Just now'
  const d = runDay(at, new Date(now * 1000)), hour = new Date(at * 1000).getHours()
  if (d === 'today') return `This ${hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening'}`
  return d === 'yesterday' ? 'Yesterday' : `On ${d}`
}

/** The foot of the page while a run works or has stopped: who is at work and what each does this minute, then what just happened. Three rows in all. */
export function Strip({ live }: { live: boolean }): ReactElement {
  const run = useRun()
  const { state, nest, hands, go, standing } = run
  const open = (n: NestNode): void => go({ side: 'workflow', of: n.id })
  const calls = new Map(state.live.map((l) => [l.key, l]))
  const crew = live && nest ? [...new Set([...state.live.flatMap((l) => nest.byId.get(l.key) ?? []), ...atWorkIn(nest, hands)])].map((n) => ({ n, l: calls.get(n.id) })) : []
  const more = crew.length > SHOWN ? crew.length - (SHOWN - 1) : 0
  const shown = crew.slice(0, more ? SHOWN - 1 : SHOWN)
  const events = (run.events ?? eventsOf(run)).filter((e) => !e.inside).slice(0, SHOWN - shown.length - (more ? 1 : 0))
  const next = live && nest && state.step > 5 ? upNext(nest) : [] // while the plan is still made nothing is next
  const past = shown.length || live || !events[0] || (standing.kind === 'asks' && day(events[0].at) === 'today') ? '' : lately(events[0].at)
  const title = shown.length ? 'At work now' : live || !events[0] ? 'Just now' : past || 'Before it asked you'
  // a row of another day than the title speaks of says its own
  const about = past ? day(events[0]!.at) : 'today', times = events.map((e) => (day(e.at) === about ? clock(e.at) : runWhen(e.at))), far = times.some((t) => t.length > 5)
  return (
    <section className="run-strip" aria-label={shown.length ? 'At work now' : 'What happened last'}>
      <header>
        <span className="k-b5">{title}</span>
        <span className="k-gr k-ell run-next">{next.length > 0 && `Next: ${next.map((n) => n.name).join(', then ')}`}</span>
        {(shown.length > 0 || events.length > 0) && (
          <Button look="ghost" small end="right" onClick={() => go({ side: 'activity', of: '' })}>
            All activity
          </Button>
        )}
      </header>
      {shown.length === 0 && events.length === 0 && <p className="k-m">What the team does stands here.</p>}
      {shown.map(({ l, n }) => (
        <div key={n.id} className="run-line">
          <Face kind="builder" size={18} state="work" no={hands.get(n.id)?.builder} />
          <button type="button" className="k-lk k-b5 k-ell run-who" onClick={() => open(n)}>
            <FlowName n={n} />
          </button>
          <Icon name={l?.tool ? toolIcon(l.tool) : 'clock'} size={14} />
          <span className={`k-ell${l?.tool ? ' k-shine' : ' k-m'}`}>{l ? l.tool || 'starting' : 'between two steps'}</span>
        </div>
      ))}
      {more > 0 && (
        <button type="button" className="k-lk run-line k-m" onClick={() => go({ tab: 'plan' })}>
          {`and ${more} more at work`}
        </button>
      )}
      {events.map((e, i) => (
        <div key={e.key} className="run-line k-m">
          <span className={`k-num run-when${far ? ' far' : ''}`}>{times[i]}</span>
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
