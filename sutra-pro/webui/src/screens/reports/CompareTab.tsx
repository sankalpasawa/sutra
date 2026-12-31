import type { CSSProperties, ReactElement } from 'react'
import type { RunCard } from '../../api/diagnostics'
import { Select } from '../../components/ui/controls'
import { Row, Table } from '../../components/ui/lists'
import { Nothing } from '../../components/ui/States'
import type { Loaded } from '../../hooks/useSettings'
import { moneyCell } from '../../lib/money'
import { runNames } from '../../lib/runNames'
import type { RunName } from '../../lib/runNames'
import { clock, day } from '../../lib/when'
import { Part, Ready } from '../../components/ui/settings'
import { begin, namedRun } from './again'
import { linesOf, middleOf, pairsOf, sideOf } from './compareRuns'
import type { Pair, Side } from './compareRuns'
import type { Run } from './runModel'
import { clip } from './words'

export const MIDDLE = 'middle'
/** How a run reads in the field, which is narrow: its day is never cut, as runs of one project often have one name. A run of another project names it. */
const line = (c: RunCard, names: ReadonlyMap<string, RunName>, team: string): string => `with ${c.team_id === team ? '' : `${clip(c.team, 16)}: `}${clip(names.get(c.task_id)!.name, 26)}, ${names.get(c.task_id)!.when}`
/** The runs to compare with: the other runs of the same project first, then the rest. */
export function choices(run: Run, cards: readonly RunCard[]): RunCard[] {
  const others = cards.filter((c) => c.task_id !== run.d.run.task_id)
  return [...others.filter((c) => c.team_id === run.d.run.team_id), ...others.filter((c) => c.team_id !== run.d.run.team_id)]
}

function Bar({ value, most, other }: { value: number | null; most: number; other?: boolean }): ReactElement {
  return (
    <span className={`rr-pair-bar${other ? ' other' : ''}`} style={{ '--part': value ? Math.max(0.005, value / most) : 0 } as CSSProperties}>
      {value !== null && <i aria-hidden="true" />}
      <span className="k-num k-t12">{value === null ? 'not in it' : moneyCell(value)}</span>
    </span>
  )
}
function Costs({ pairs, mine, other }: { pairs: Pair[]; mine: string; other: string }): ReactElement {
  const most = Math.max(...pairs.flatMap((p) => [p.mine ?? 0, p.other ?? 0]), 0.0001)
  return (
    <ul className="rr-pairs" aria-label="Cost of each part in both runs">
      {pairs.map((p, i) => (
        <li key={i}>
          <span className="k-ell k-t14" title={p.name}>
            {p.name}
          </span>
          <span>
            <span className="sr-only">{`${mine}: `}</span>
            <Bar value={p.mine} most={most} />
            <span className="sr-only">{`, ${other}: `}</span>
            <Bar value={p.other} most={most} other />
          </span>
        </li>
      ))}
    </ul>
  )
}

function Sides({ mine, other, mineName, otherName, judge, select }: { mine: Side; other: Side; mineName: string; otherName: string; judge: boolean; select: ReactElement }): ReactElement {
  const lines = linesOf(mine, other, judge)
  const cols = [{ name: '', width: 'minmax(0,1fr)' }, { name: mineName, width: '76px', right: true }, { name: otherName, width: '76px', right: true }, { name: 'Difference', width: '128px', right: true }, ...(judge ? [{ name: 'Verdict', width: '56px' }] : [])]
  return (
    <Part title="Side by side" end={select}>
      <div className={`st-table rr-sides${judge ? ' judged' : ''}`}>
        <Table label="Two runs side by side" cols={cols}>
          {lines.map((l) => (
            <Row key={l.name} cells={[l.name, <span key="m" className="k-b5">{l.mine}</span>, <span key="o" className="k-m">{l.other}</span>, <span key="d" className="k-t13 k-m">{l.diff || 'the same'}</span>, ...(judge ? [<span key="v" className={`k-t13 ${l.verdict === 'better' ? 'k-b5' : 'k-m'}`}>{l.verdict}</span>] : [])]} />
          ))}
        </Table>
      </div>
    </Part>
  )
}

/** Two runs of one day are told apart by their clock time, else by their day. */
function shortName(card: RunCard, beside: number): string {
  const d = new Date(begin(card) * 1000)
  const same = new Date(beside * 1000).toDateString() === d.toDateString()
  return same ? clock(d) : day(d)
}

/** Two runs beside each other. `theirs` is the read of the other run; null stands for the middle of all runs. */
export function CompareTab({ run, cards, other, theirs, onPick }: { run: Run; cards: RunCard[]; other: string; theirs: Loaded<Run | null>; onPick: (task: string) => void }): ReactElement {
  const all = choices(run, cards)
  if (all.length === 0) return <Nothing left title="There is no other run yet" text="When this or another project has run once more, the two stand beside each other here." />
  const names = runNames(all.map(namedRun))
  const select = (
    <Select small width={320} label="Compare with" value={other} onChange={onPick} options={[...all.map((c) => ({ value: c.task_id, label: line(c, names, run.d.run.team_id) })), { value: MIDDLE, label: 'with the middle of all runs' }]} />
  )
  const card = all.find((c) => c.task_id === other)
  const mine = sideOf(run)
  const mineName = 'This run'
  return (
    <Ready state={theirs} what="the other run">
      {(b) => {
        const otherName = b === null ? 'Middle' : card ? shortName(card, run.from) : 'Other'
        const sides = <Sides mine={mine} other={b === null ? middleOf(cards) : sideOf(b)} mineName={mineName} otherName={otherName} judge={b !== null && b.d.run.team_id === run.d.run.team_id} select={select} />
        return (
          <div className="rr-two rr-compare">
            {sides}
            {b === null ? (
              <p className="k-t13 k-m rr-pre">Half of your runs took or cost more than the middle, half of them less. It is worked out from the newest {cards.length} runs.</p>
            ) : (
              <Part
                title="Cost of each part"
                end={
                  <span className="rr-key k-t13" aria-hidden="true">
                    <span>
                      <i />
                      {mineName}
                    </span>
                    <span className="k-m">
                      <i className="other" />
                      {otherName}
                    </span>
                  </span>
                }
              >
                <Costs pairs={pairsOf(run, b)} mine={mineName} other={otherName} />
              </Part>
            )}
          </div>
        )
      }}
    </Ready>
  )
}
