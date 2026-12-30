import { useMemo, useRef, useState } from 'react'
import type { ReactElement } from 'react'
import type { Finding, RunDiagnostic } from '../../api/diagnostics'
import { Button } from '../../components/ui/Button'
import { FindBox, Seg, Select } from '../../components/ui/controls'
import { Disclosure } from '../../components/ui/Disclosure'
import { Icon } from '../../components/ui/Icon'
import { Row, Table } from '../../components/ui/lists'
import { Mark } from '../../components/ui/Mark'
import { Pagination } from '../../components/ui/Pagination'
import { Nothing } from '../../components/ui/States'
import { pageSlice, usePagedList } from '../../hooks/usePagedList'
import type { Open } from './panels'
import { Item, Person } from './pieces'
import { isShown, SORT } from './recordRows'
import type { RecordRow, Show } from './recordRows'
import { clockS } from './runModel'
import type { Run } from './runModel'
import { findingTitle, whoIs } from './words'

const COLS = [
  { name: 'No.', width: '44px' },
  { name: 'Time', width: '76px' },
  { name: 'Who', width: '160px' },
  { name: 'What happened', width: 'minmax(0,1fr)' },
  { name: 'Kind', width: '96px' },
]
const SHOWS: ReadonlyArray<[Show, string]> = [['all', 'All'], ['faults', 'Faults'], ['message', 'Messages'], ['call', 'Calls'], ['check', 'Tests'], ['file', 'Files']]

/** The faults that may come from Sutra itself, each with a text for a report to its makers. */
function Makers({ findings, onOpen }: { findings: Finding[]; onOpen: (o: Open) => void }): ReactElement | null {
  const [first] = findings
  if (!first) return null
  return (
    <section className="k-cd rr-makers" aria-label="For the makers of Sutra">
      <Mark state="bad" size={18} />
      <div className="k-gr">
        <h2 className="k-t14 k-b5">{findings.length === 1 ? 'One fault may come from Sutra itself, not from this run' : `${findings.length} faults may come from Sutra itself, not from this run`}</h2>
        <p className="k-t13 k-m">{findings.map(findingTitle).join('. ')}. The text for a report to the makers of Sutra is ready.</p>
      </div>
      {findings.length === 1 ? (
        <Button icon="eye" onClick={() => onOpen({ kind: 'finding', finding: first })}>
          Read the text
        </Button>
      ) : (
        <Button icon="eye" onClick={() => onOpen({ kind: 'makers' })}>
          Read the texts
        </Button>
      )}
    </section>
  )
}

/** What the app could not write down or could not check, so nobody takes a silence for a good sign. */
function Holes({ d }: { d: RunDiagnostic }): ReactElement | null {
  const thin = d.coverage.rows.flatMap((r) => {
    const none = d.coverage.dimensions.filter((_, i) => r.cells[i] === 'miss')
    return none.length ? [{ comp: r.comp, none }] : []
  })
  if (d.gaps.length === 0 && thin.length === 0) return null
  return (
    <Disclosure title="What the record does not hold" meta={String(d.gaps.length + thin.length)} className="rr-fold">
      <ul className="rr-items">
        {d.gaps.map((g, i) => (
          <Item key={i} mark="off" title={g.area}>
            {g.text}
          </Item>
        ))}
        {thin.map((t) => (
          <Item key={t.comp} mark="off" title={t.comp}>
            Not written down: {t.none.join(', ')}.
          </Item>
        ))}
      </ul>
    </Disclosure>
  )
}

export function RecordTab({ run, rows, on, onOpen, onSave }: { run: Run; rows: RecordRow[]; on?: number; onOpen: (o: Open) => void; onSave: () => void }): ReactElement {
  const [show, setShow] = useState<Show>('all')
  const [who, setWho] = useState('')
  const [find, setFind] = useState('')
  const top = useRef<HTMLDivElement>(null)
  const nameOf = (r: RecordRow): string => whoIs(r.who, run.builders).name
  const people = useMemo(() => [...new Set(rows.map((r) => whoIs(r.who, run.builders).name))].sort(), [rows, run.builders])
  const words = find.trim().toLowerCase()
  const picked = rows.filter((r) => isShown(r, show) && (!who || nameOf(r) === who) && (!words || `${r.no} ${r.text} ${r.whole ?? ''} ${nameOf(r)}`.toLowerCase().includes(words)))
  const list = usePagedList({ total: picked.length, defaultSize: 25, sizes: [25, 100, 200], mode: 'state', resetOn: [show, who, find] })
  const n = (s: Show): number => rows.filter((r) => isShown(r, s)).length
  return (
    <>
      <div className="st-tools rr-tools">
        <Seg small label="Which records" value={show} onChange={setShow} options={SHOWS.filter(([s]) => s === 'all' || s === show || n(s) > 0).map(([value, label]) => ({ value, label: `${label} ${n(value).toLocaleString('en-US')}` }))} />
        <Select small width={130} label="Who" value={who} onChange={setWho} options={[{ value: '', label: 'Everyone' }, ...people.map((p) => ({ value: p, label: p }))]} />
        <span className="k-gr" />
        <FindBox label="Find a record" width={200} value={find} onChange={setFind} />
        <Button icon="download" onClick={onSave}>
          Save all as a file
        </Button>
      </div>
      {picked.length === 0 ? (
        <Nothing left title={rows.length ? 'No record fits' : 'Nothing was written down'} text={rows.length ? 'Try other words, or take a filter away.' : 'The folder of this run holds no record.'}>
          {rows.length > 0 && (
            <Button
              look="ghost"
              onClick={() => {
                setShow('all')
                setWho('')
                setFind('')
              }}
            >
              Show every record
            </Button>
          )}
        </Nothing>
      ) : (
        <div>
          <div className="st-table rr-record" ref={top} tabIndex={-1}>
            <Table label="Records, the newest first" cols={COLS}>
              {pageSlice(picked, list).map((r) => (
                <Row
                  key={r.no}
                  on={on === r.no}
                  onOpen={() => onOpen({ kind: 'row', row: r })}
                  cells={[
                    <span key="n" className="k-num k-m">{r.no}</span>,
                    <span key="t" className="k-num k-m">{clockS(r.at)}</span>,
                    <Person key="w" who={whoIs(r.who, run.builders)} size={20} />,
                    <span key="x" className="k-ell rr-block" title={r.text}>{r.text}</span>,
                    <span key="k" className={`rr-kind k-t13 ${r.fault ? 'k-bad' : 'k-m'}`}>
                      <Icon name={r.fault ? 'x' : SORT[r.sort].icon} size={14} />
                      {r.fault ? 'fault' : SORT[r.sort].word}
                    </span>,
                  ]}
                />
              ))}
            </Table>
          </div>
          <Pagination list={list} label="Records" headingRef={top} />
        </div>
      )}
      <Makers findings={run.d.findings.filter((f) => f.github)} onOpen={onOpen} />
      <div className="rr-folds">
        <Holes d={run.d} />
      </div>
    </>
  )
}
