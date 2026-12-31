import { useMemo, useRef, useState } from 'react'
import type { ReactElement } from 'react'
import type { Finding, RunDiagnostic } from '../../api/diagnostics'
import { Button } from '../../components/ui/Button'
import { FindBox, Seg, Select } from '../../components/ui/controls'
import { Disclosure } from '../../components/ui/Disclosure'
import { Icon } from '../../components/ui/Icon'
import { Row, Table } from '../../components/ui/lists'
import { Mark } from '../../components/ui/Mark'
import { Pager } from '../../components/ui/Pager'
import { Nothing } from '../../components/ui/States'
import { pageSlice, usePagedList } from '../../hooks/usePagedList'
import { clockSeconds } from '../../lib/when'
import type { Open } from './panels'
import { Item, Person } from './pieces'
import { holesOf, isShown, SORT } from './recordRows'
import type { RecordRow, Show } from './recordRows'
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
  const holes = holesOf(d)
  if (holes.length === 0) return null
  return (
    <Disclosure title="What the record does not hold" meta={String(holes.length)} className="rr-fold">
      <ul className="rr-items">
        {holes.map((h, i) => (
          <Item key={i} mark="off" title={h.what}>
            {h.text}
          </Item>
        ))}
      </ul>
    </Disclosure>
  )
}

export function RecordTab({ run, rows: newest, oldest, onOldest, first = 'all', on, onOpen, onSave }: { run: Run; rows: RecordRow[]; oldest: boolean; onOldest: (oldest: boolean) => void; first?: Show; on?: number; onOpen: (o: Open) => void; onSave: () => void }): ReactElement {
  const [show, setShow] = useState<Show>(first)
  const rows = useMemo(() => (oldest ? [...newest].reverse() : newest), [newest, oldest])
  const [who, setWho] = useState('')
  const [find, setFind] = useState('')
  const top = useRef<HTMLDivElement>(null)
  const nameOf = (r: RecordRow): string => whoIs(r.who, run.builders).name
  const people = useMemo(() => [...new Set(rows.map((r) => whoIs(r.who, run.builders).name))].sort(), [rows, run.builders])
  const words = find.trim().toLowerCase()
  const picked = rows.filter((r) => isShown(r, show) && (!who || nameOf(r) === who) && (!words || `${r.no} ${r.text} ${r.whole ?? ''} ${nameOf(r)}`.toLowerCase().includes(words)))
  const list = usePagedList({ total: picked.length, defaultSize: 25, sizes: [25, 100, 200], mode: 'state', resetOn: [show, who, find, oldest] })
  const n = (s: Show): number => rows.filter((r) => isShown(r, s)).length
  return (
    <>
      <div className="st-tools rr-tools">
        <Seg small label="Which records" value={show} onChange={setShow} options={SHOWS.filter(([s]) => s === 'all' || s === show || n(s) > 0).map(([value, label]) => ({ value, label: `${label} ${n(value).toLocaleString('en-US')}` }))} />
        <Select small width={130} label="Who" value={who} onChange={setWho} options={[{ value: '', label: 'Everyone' }, ...people.map((p) => ({ value: p, label: p }))]} />
        <span className="k-gr" />
        <FindBox label="Find a record" width={170} value={find} onChange={setFind} />
        <Button icon={oldest ? 'down' : 'up'} onClick={() => onOldest(!oldest)}>
          {oldest ? 'Newest first' : 'Oldest first'}
        </Button>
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
            <Table label={`Records, the ${oldest ? 'oldest' : 'newest'} first`} cols={COLS}>
              {pageSlice(picked, list).map((r) => (
                <Row
                  key={r.no}
                  on={on === r.no}
                  onOpen={() => onOpen({ kind: 'row', row: r })}
                  cells={[
                    <span key="n" className="k-num k-m">{r.no}</span>,
                    <span key="t" className="k-num k-m">{clockSeconds(r.at)}</span>,
                    <Person key="w" who={whoIs(r.who, run.builders)} size={22} />,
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
          <Pager list={list} label="Records" headingRef={top} />
        </div>
      )}
      <Makers findings={run.d.findings.filter((f) => f.github)} onOpen={onOpen} />
      <div className="rr-folds">
        <Holes d={run.d} />
      </div>
    </>
  )
}
