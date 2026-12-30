import { useState } from 'react'
import type { ReactElement } from 'react'
import { fetchEarlier, fetchRounds } from '../../../api/runPanels'
import type { EarlierRun } from '../../../api/runPanels'
import type { TeamState } from '../../../api/teamRun'
import { Button } from '../../../components/ui/Button'
import { Icon } from '../../../components/ui/Icon'
import { Mark } from '../../../components/ui/Mark'
import type { State } from '../../../components/ui/Mark'
import { SidePanel } from '../../../components/ui/Page'
import { ListRow } from '../../../components/ui/lists'
import { money } from '../../../lib/money'
import { teamRoute } from '../../../lib/routes'
import { howLong, runWhen } from '../../../lib/when'
import { useRun } from '../RunContext'
import { awaits, flowsIn } from '../map/nest'
import type { Nest, NestNode } from '../map/nest'
import type { Hand } from '../run/hands'
import { Coming, FlowLine, NotRead } from './parts'
import { useRead } from '../../../hooks/useRead'
import { stampOf } from './words'
import { sentence, several } from '../../../lib/words'

export interface Version {
  no: number
  flows: NestNode[]
  files: number
  /** When its first workflow began (Unix seconds); null while none has. */
  at: number | null
  /** What this round was asked for: your change, or what the Reviewer sent back; of the plan itself what it built. Then the version that took its place. */
  what: string
}

/** The versions of a run: one per round of the plan, the newest first. The first round is the plan, each later one a change of yours or of the Reviewer. */
export function versionsOf(nest: Nest, hands: ReadonlyMap<string, Hand>, asked: ReadonlyMap<number, string>, sentBack: TeamState['sentBack'] = new Map()): Version[] {
  const rounds = new Map<number, NestNode[]>()
  for (const n of flowsIn(nest.root)) {
    const c = n.flow?.cycle ?? 1
    rounds.set(c, [...(rounds.get(c) ?? []), n])
  }
  const order = [...rounds].sort((a, b) => a[0] - b[0])
  // a version that is replaced as a whole names the newest of those that hold its work now
  const after = (flows: readonly NestNode[]): number =>
    flows.every((n) => n.state === 'off') ? Math.max(...flows.map((n) => order.findIndex(([c]) => c === (nest.byId.get(n.flow?.later ?? '')?.flow?.cycle ?? NaN)) + 1)) : 0
  return order
    .map(([cycle, flows], i): Version => {
      const begins = flows.map((n) => hands.get(n.id)?.from).filter((t): t is number => typeof t === 'number')
      const names = flows.filter((n) => n.state === 'done' || awaits(n) || (n.state === 'off' && n.flow?.files.length)).map((n) => n.name)
      const built = names.length === 0 ? `Nothing of it ${i === order.length - 1 ? 'is built yet' : 'was built'}.` : `${names.slice(0, 3).join(', ')}${names.length > 3 ? ` and ${names.length - 3} more` : ''}.`
      const back = sentBack.get(cycle - 1) ?? 0
      return { no: i + 1, flows, files: new Set(flows.flatMap((n) => n.flow?.files.map((f) => f.path) ?? [])).size, at: begins.length ? Math.min(...begins) : null, what: [asked.get(cycle) ? sentence(asked.get(cycle)!) : back ? `The Reviewer sent ${several(back, 'thing')} back.` : built, after(flows) > i + 1 ? `Version ${after(flows)} took its place.` : ''].filter(Boolean).join(' ') }
    })
    .reverse()
}

const ENDED: Readonly<Record<string, { mark: State; words: string }>> = {
  done: { mark: 'done', words: '' },
  running: { mark: 'live', words: 'at work' },
  waiting: { mark: 'ask', words: 'waits for you' },
  crashed: { mark: 'bad', words: 'it broke off' },
  failed: { mark: 'bad', words: 'it broke off' },
}
const endOf = (r: EarlierRun): { mark: State; words: string } => ENDED[r.status] ?? { mark: 'stop', words: 'stopped' }

/** The versions of this run, and the runs that this project had before it. */
export function EarlierPanel({ onClose }: { onClose: () => void }): ReactElement {
  const { deptId, run, state, nest, hands, chooser } = useRun()
  const stamp = `${run ?? ''}|${stampOf(state)}`
  const rounds = useRead(() => fetchRounds(deptId, run), stamp)
  const runs = useRead(() => fetchEarlier(deptId), stamp)
  const versions = nest ? versionsOf(nest, hands, rounds.read.status === 'ready' ? rounds.read.data : new Map(), state.sentBack) : []
  const now = run ?? state.runId
  const earlier = runs.read.status === 'ready' ? runs.read.data.filter((r) => r.id !== now) : []
  return (
    <SidePanel label="Earlier versions and runs" sign={<Icon name="history" size={16} />} title="Earlier versions" onClose={onClose}>
      {chooser}
      {(!nest || versions.length > 0) && <p className="k-t13 k-m">A change that you ask for makes a new version, and so does work that the Reviewer sends back. Its files take the place of the ones before.</p>}
      {nest ? (
        <ul className="rs-cards">
          {versions.map((v, i) => (
            <VersionRow key={v.no} v={v} now={i === 0} />
          ))}
        </ul>
      ) : (
        <Coming label="Loading the versions" />
      )}
      <section className="k-cd rs-runs">
        <h3>{chooser ? 'Earlier runs of this team' : 'Earlier runs of this project'}</h3>
        {runs.read.status === 'loading' ? (
          <Coming label="Loading the earlier runs" />
        ) : runs.read.status === 'failed' ? (
          <NotRead what="The earlier runs" onRetry={runs.again} />
        ) : earlier.length === 0 ? (
          <p className="k-t13 k-m">None. This is the first one.</p>
        ) : (
          earlier.map((r) => {
            const end = endOf(r)
            return <ListRow key={r.id} sign={<Mark state={end.mark} size={14} label={end.words || 'done'} />} head={r.title || 'A run without a name'} sub={[runWhen(r.at), r.usd !== null && money(r.usd), r.worked !== null && howLong(r.worked), end.words].filter(Boolean).join(', ')} to={teamRoute(deptId, { run: r.id })} title={r.title} />
          })
        )}
      </section>
    </SidePanel>
  )
}

function VersionRow({ v, now }: { v: Version; now: boolean }): ReactElement {
  const { go } = useRun()
  const [open, setOpen] = useState(false)
  return (
    <li>
      <div className="k-row rs-version">
        <span className="k-b6">Version {v.no}</span>
        <span className="k-gr k-t12 k-m">{runWhen(v.at)}</span>
        {now && <span className="k-t12 k-m">now</span>}
      </div>
      <p className="k-t14 k-f2 k-wrap">{v.what}</p>
      <div className="k-row">
        <span className="k-gr k-t13 k-m">{several(v.files, 'file')}</span>
        <Button small look="ghost" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? 'Close it' : 'Look'}
        </Button>
      </div>
      {open && (
        <ul>
          {v.flows.map((n) => (
            <FlowLine key={n.id} n={n} end={several(n.flow?.files.length ?? 0, 'file')} onOpen={() => go({ side: 'workflow', of: n.id })} />
          ))}
        </ul>
      )}
    </li>
  )
}
