import { useEffect, useMemo, useState } from 'react'
import type { CSSProperties, MouseEvent, ReactElement } from 'react'
import { getRunGraph } from '../../../api/runGraph'
import type { RunGraph } from '../../../api/runGraph'
import { Icon } from '../../../components/ui/Icon'
import { Mark, SAYS } from '../../../components/ui/Mark'
import { Failed, Nothing, Waiting } from '../../../components/ui/States'
import { FindBox, Meter, Seg } from '../../../components/ui/controls'
import { Wf } from '../../../components/ui/lists'
import { moneyCell } from '../../../lib/money'
import { howLong, soFar } from '../../../lib/when'
import { useRun } from '../RunContext'
import { awaits, flowsIn } from '../map/nest'
import type { Nest } from '../map/nest'
import { count, wordOf } from '../map/words'
import type { Hand } from '../run/hands'
import { useMinute } from '../run/Strip'
import { checksIn } from '../run/standing'
import { PICKS, SMALL, countsOf, firstOpen, rowsOf } from './planRows'
import type { Pick, PlanRow } from './planRows'
import { sideBySide } from './sideBySide'

/** The plan as one list: every workflow in the circle it lies in, who has it, how far it is, and what it took. */
export function PlanView(): ReactElement {
  const { nest, mapError, reload } = useRun()
  if (!nest) return <div className="run-plan">{mapError ? <Failed title="The plan could not be read" text={mapError} onRetry={reload} /> : <Waiting rows={8} label="Loading the plan" />}</div>
  if (nest.root.kids.length === 0) return <div className="run-plan"><Nothing title="No plan yet" text="The Planner splits your request into workflows. They stand here as soon as it has." /></div>
  return <Plan nest={nest} />
}

function Plan({ nest }: { nest: Nest }): ReactElement {
  const { deptId, run, state, map, hands, view, go } = useRun()
  const shown = view.side === 'workflow' ? view.of : ''
  const [start] = useState(() => firstOpen(nest, hands, shown))
  const [turned, setTurned] = useState<ReadonlySet<string>>(new Set())
  const [pick, setPick] = useState<Pick>('all')
  const [find, setFind] = useState('')
  const open = useMemo(() => new Set([...start].filter((id) => !turned.has(id)).concat([...turned].filter((id) => !start.has(id)))), [start, turned])
  const [graph, setGraph] = useState<RunGraph | null>(null)
  const working = state.status === 'running'
  useEffect(() => {
    let alive = true
    void getRunGraph(deptId, run).then((g) => alive && setGraph(g))
    return () => {
      alive = false
    }
  }, [deptId, run, map]) // a new map means that the plan moved on
  const beside = sideBySide(graph, nest, working)
  const rows = rowsOf(nest, { open, pick, find }), now = useMinute(working)
  const counts = countsOf(nest)
  const split = nest.root.kids.some((n) => n.kids.length > 0)
  const turn = (id: string): void =>
    setTurned((was) => {
      const now = new Set(was)
      if (!now.delete(id)) now.add(id)
      return now
    })

  return (
    <div className="run-plan">
      <div className="run-plan-tools">
        {counts.all > SMALL ? (
          <Seg
            small
            label="Which workflows"
            value={pick}
            onChange={setPick}
            options={PICKS.filter((p) => counts[p.value] > 0 || p.value === pick).map((p) => ({ value: p.value, label: `${p.words} ${counts[p.value]}` }))}
          />
        ) : (
          <span className="k-t14 k-m">{`${counts.done} of ${counts.all} workflows built`}</span>
        )}
        <span className="k-gr" />
        <FindBox label="Find a workflow" value={find} onChange={setFind} width={220} />
      </div>
      <div className="k-tbl" role="table" aria-label="Every workflow" style={{ '--cols': 'minmax(0, 1fr) 132px 168px 76px' } as CSSProperties}>
        <div className="k-tr th" role="row">
          <div role="columnheader">Workflow</div>
          <div role="columnheader">Who</div>
          <div role="columnheader">{split ? 'Built, time and cost' : 'Time and cost'}</div>
          <div role="columnheader" className="r">Checks</div>
        </div>
        {rows.map((r) => (
          <Line key={r.node.id} row={r} nest={nest} hands={hands} now={now} on={r.node.id === shown} onPress={() => (r.open === null ? go({ side: 'workflow', of: r.node.id }) : turn(r.node.id))} />
        ))}
      </div>
      {rows.length === 0 && <Nothing title="No workflow fits" text="Try another word, or look at all of them." />}
      {beside.length > 0 && rows.length > 0 && <p className="run-beside k-t13 k-m">{beside.join(' ')}</p>}
    </div>
  )
}

function Line({ row: { node, level, open }, nest, hands, now, on, onPress }: { row: PlanRow; nest: Nest; hands: ReadonlyMap<string, Hand>; now: number; on: boolean; onPress: () => void }): ReactElement {
  const checks = checksIn(nest, node), failed = checks.run - checks.passed, bad = failed > 0 && node.state === 'bad'
  const one = open === null, hand = hands.get(node.flow?.id ?? '')
  // a circle that waits says so by its newest version; one of which a part is built has begun
  const word = one || node.kind === 'versions' ? wordOf(node, hands) : node.state === 'next' && flowsIn(node).some((n) => n.state === 'done' || awaits(n)) ? 'not finished' : SAYS[node.state]
  const press = (e: MouseEvent<HTMLElement>): void => {
    if (!(e.target as HTMLElement).closest('button')) onPress()
  }
  return (
    <div className={`k-tr go${on ? ' on' : ''}`} role="row" aria-selected={on || undefined} onClick={press}>
      <div role="cell">
        <button type="button" className="k-lk run-plan-name" style={{ paddingLeft: level * 26 }} aria-expanded={open ?? undefined} onClick={onPress}>
          <span className="run-turn">{!one && <Icon name={open ? 'down' : 'right'} size={14} />}</span>
          <Mark state={node.state} size={15} {...(awaits(node) ? {} : { label: word })} />
          <span className="k-ell k-b5">
            <Wf tag={node.tag} name={node.name} />
          </span>
          {awaits(node) && <span className="k-t13 k-m k-ell">{word}</span>}
        </button>
      </div>
      <div role="cell" className="k-t13 k-f2">{one && hand ? `Builder ${hand.builder}` : ''}</div>
      <div role="cell" className="k-t13 k-m k-num">
        {one ? (
          // while somebody is at it the time goes on, as in its panel
          hand && [hand.to === null ? soFar(now - hand.from) : howLong(hand.seconds), hand.usd > 0 ? moneyCell(hand.usd) : ''].filter(Boolean).join(', ')
        ) : (
          <span className="k-row run-built">
            <Meter value={node.done} total={node.total} width={84} {...(node.total > 0 && node.done === node.total ? { tone: 'ok' as const } : {})} label={`${node.done} of ${node.total} built`} />
            <span aria-hidden="true">{`${count(node.done)} of ${count(node.total)}`}</span>
          </span>
        )}
      </div>
      <div role="cell" className={`r k-t13 ${bad ? 'k-bad' : 'k-m'}`}>{bad ? `${failed} failed` : failed > 0 ? `${checks.passed} of ${checks.run}` : checks.passed > 0 ? checks.passed : ''}</div>
    </div>
  )
}
