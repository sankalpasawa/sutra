import { useMemo, useRef, useState } from 'react'
import type { ComponentProps, ReactElement } from 'react'
import { useNavigate } from 'react-router-dom'
import { fetchOverview, OVERVIEW_LIMIT, OVERVIEW_MOST } from '../../api/diagnostics'
import type { RunCard } from '../../api/diagnostics'
import { Button, LinkButton } from '../../components/ui/Button'
import { FindBox, Select } from '../../components/ui/controls'
import { Row, Table } from '../../components/ui/lists'
import { Mark } from '../../components/ui/Mark'
import type { State } from '../../components/ui/Mark'
import { Pager } from '../../components/ui/Pager'
import { Nothing } from '../../components/ui/States'
import { pageSlice, usePagedList } from '../../hooks/usePagedList'
import { useLiveData } from '../../hooks/useSettings'
import { moneyCell } from '../../lib/money'
import { reportRoute } from '../../lib/routes'
import { runNames } from '../../lib/runNames'
import { when } from '../../lib/when'
import { capital, several } from '../../lib/words'
import { headOf, Part, Ready } from '../../components/ui/settings'
import { SettingsFrame } from '../../components/ui/SettingsFrame'
import { againOf, begin, namedRun, runsOf } from './again'
import type { Again } from './again'
import { ENDING, heldUpBy, markOf, minutes } from './words'

const AGAIN = [{ name: 'What came up again', width: 'minmax(0,1fr)' }, { name: 'In', width: '80px' }, { name: 'Time lost', width: '100px', right: true }, { name: '', width: '226px', right: true }]
/** With `clock` a day has a time beside it, and takes the room for it from the names; the `whens` of another year have that as well, and both names give room for it. */
const runCols = (whens: readonly string[], clock = whens.some((w) => w.includes(':')), year = whens.some((w) => / \d{4}/.test(w))): ComponentProps<typeof Table>['cols'] => [
  { name: 'Run', width: `minmax(0,${year ? 3 : 1}fr)` },
  { name: 'Project', width: year ? 'minmax(0,2fr)' : clock ? '110px' : '122px' },
  { name: 'When', width: `${(clock ? 106 : 62) + (year ? 38 : 0)}px` },
  { name: 'Took', width: '70px', right: true },
  { name: 'Cost', width: '56px', right: true },
  { name: 'First try', width: '56px', right: true },
  { name: 'Held up by', width: '148px' },
]
const TOP = 3
const ENDS: ReadonlyArray<State> = ['done', 'stop', 'bad', 'live', 'ask', 'wait']

function CameUp({ list, on, onPick }: { list: Again[]; on: string; onPick: (key: string) => void }): ReactElement | null {
  const [all, setAll] = useState(false)
  if (list.length === 0) return null
  return (
    <div className="st-table rr-again">
      <Table label="What came up again" cols={AGAIN}>
        {(all ? list : list.slice(0, TOP)).map((a) => (
          <Row
            key={a.key}
            cells={[
              <span key="t" className="k-b5 k-wrap">{a.title}</span>,
              <button key="n" type="button" className="k-lk k-m" aria-pressed={on === a.key} title="Show these runs" onClick={() => onPick(on === a.key ? '' : a.key)}>
                {several(a.runs.length, 'run')}
              </button>,
              a.lost !== null && minutes(a.lost),
              a.to ? <LinkButton key="g" to={a.to}>{a.go}</LinkButton> : <Button key="g" on={on === a.key} aria-pressed={on === a.key} onClick={() => onPick(on === a.key ? '' : a.key)}>Look at {a.runs.length === 1 ? 'the run' : 'these runs'}</Button>,
            ]}
          />
        ))}
      </Table>
      {list.length > TOP && (
        <button type="button" className="k-lk blue k-t13 rr-more" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? 'Show fewer' : `Show all ${list.length}`}
        </button>
      )}
    </div>
  )
}

/** Run reports: what held your runs up, and every run with what it took and what it cost. */
export function ReportsPage(): ReactElement {
  const navigate = useNavigate()
  const [limit, setLimit] = useState(OVERVIEW_LIMIT)
  const { state } = useLiveData(() => fetchOverview(limit), String(limit))
  const [project, setProject] = useState('')
  const [end, setEnd] = useState<State | ''>('')
  const [find, setFind] = useState('')
  const [why, setWhy] = useState('')
  /** The two runs to compare; null while nobody chooses. */
  const [two, setTwo] = useState<string[] | null>(null)
  const top = useRef<HTMLDivElement>(null)
  const runs = useMemo(() => (state.status === 'ready' ? runsOf(state.data) : []), [state])
  const names = useMemo(() => runNames(runs.map(namedRun)), [runs])
  const again = useMemo(() => (state.status === 'ready' ? againOf(state.data) : []), [state])
  const group = again.find((a) => a.key === why)
  const words = find.trim().toLowerCase()
  const picked = runs.filter((r) => (!project || r.team_id === project) && (!end || markOf(r.status) === end) && (!group || group.runs.includes(r.task_id)) && (!words || `${r.title} ${names.get(r.task_id)!.name} ${r.team} ${heldUpBy(r)?.text ?? ''}`.toLowerCase().includes(words)))
  const list = usePagedList({ total: state.status === 'ready' ? picked.length : null, defaultSize: 25, sizes: [25, 50, 100], mode: 'state', resetOn: [project, end, find, why] })
  const shown = pageSlice(picked, list)
  const projects = [...new Map(runs.map((r) => [r.team_id, r.team]))].sort((a, b) => a[1].localeCompare(b[1]))
  const every = (): void => {
    setProject('')
    setEnd('')
    setFind('')
    setWhy('')
  }
  const choose = (id: string): void => setTwo((had) => (had?.includes(id) ? had.filter((x) => x !== id) : [...(had ?? []).slice(-1), id]))
  const compare = (): void => {
    // the newer of the two is the one that is looked at
    const [a, b] = runs.filter((r) => two?.includes(r.task_id))
    if (a && b) navigate(reportRoute(a.task_id, 'compare', b.task_id))
  }
  const head = headOf(state, 'The reports could not be read.', () =>
    runs.length === 0
      ? { h1: 'No run has a report yet.' }
      : { h1: again[0]?.said ?? 'Nothing held your runs up.', sub: runs.length === 1 ? 'What held up your one run, and what you can do about it.' : `What held up your last ${runs.length} runs, and what you can do about it.` },
  )
  const row = (r: RunCard): ReactElement => {
    const held = heldUpBy(r)
    const mark = markOf(r.status)
    const called = names.get(r.task_id)!
    const name = (
      <span className="rr-person">
        {two && <input type="checkbox" className="rr-check" checked={two.includes(r.task_id)} onChange={() => choose(r.task_id)} aria-label={`Compare ${called.name}, ${when(begin(r))}`} />}
        <Mark state={mark} size={16} label={ENDING[mark]} />
        <span className="k-ell" title={called.name}>{called.name}</span>
      </span>
    )
    return (
      <Row
        key={r.task_id}
        on={two?.includes(r.task_id)}
        onOpen={two ? undefined : () => navigate(reportRoute(r.task_id))}
        cells={[
          name,
          <span key="p" className="k-f2 k-ell rr-block">{r.team}</span>,
          <span key="w" className="k-t13 k-m" title={when(begin(r))}>{called.when}</span>,
          r.wall_seconds !== null && <span className="k-m">{minutes(r.wall_seconds)}</span>,
          r.usd !== null && <span className="k-m">{moneyCell(r.usd)}</span>,
          r.first_try && `${r.first_try.passed} of ${r.first_try.of}`,
          <span key="h" className={`k-t13 k-ell rr-block ${held?.yours ? 'k-ask' : 'k-m'}`} title={held?.text}>{held?.text ?? 'nothing'}</span>,
        ]}
      />
    )
  }
  return (
    <SettingsFrame
      on="Run reports"
      size="table"
      {...head}
      actions={
        runs.length > 1 &&
        !two && (
          <Button look="ghost" onClick={() => setTwo([])}>
            Compare two runs
          </Button>
        )
      }
    >
      <Ready state={state} what="the reports" rows={8} wait={`Reading up to ${limit} runs. This takes longer only the first time after the app was opened.`}>
        {() =>
          runs.length === 0 ? (
            <Nothing left title="No run yet" text="Each run gets a report: what it took, what it cost, what went wrong and what was done about it." />
          ) : (
            <>
              <CameUp list={again} on={why} onPick={setWhy} />
              <Part
                title="Runs"
                end={
                  <div className="rr-filters">
                    <Select small width={158} label="Project" value={project} onChange={setProject} options={[{ value: '', label: 'Every project' }, ...projects.map(([value, label]) => ({ value, label }))]} />
                    <Select<State | ''> small width={128} label="How it ended" value={end} onChange={setEnd} options={[{ value: '', label: 'Every ending' }, ...ENDS.filter((s) => runs.some((r) => markOf(r.status) === s)).map((s) => ({ value: s, label: capital(ENDING[s]) }))]} />
                    <FindBox label="Find a run" width={180} value={find} onChange={setFind} />
                  </div>
                }
              >
                {two && (
                  <div className="rr-choose" role="group" aria-label="Compare two runs">
                    <span className="k-t14 k-gr" aria-live="polite">{two.length === 2 ? 'Two runs are chosen.' : `Choose two runs. ${two.length ? 'One is chosen.' : ''}`}</span>
                    <Button look="ghost" onClick={() => setTwo(null)}>
                      Cancel
                    </Button>
                    <Button look="primary" disabled={two.length !== 2} onClick={compare}>
                      Compare
                    </Button>
                  </div>
                )}
                {group && (
                  <p className="k-t13 k-m">
                    {`${several(picked.length, 'run')}: ${group.title.toLowerCase()}. `}
                    <button type="button" className="k-lk blue" onClick={() => setWhy('')}>
                      Show every run
                    </button>
                  </p>
                )}
                {picked.length === 0 ? (
                  <Nothing left title="No run fits" text="Try other words, or take a filter away.">
                    <Button look="ghost" onClick={every}>
                      Show every run
                    </Button>
                  </Nothing>
                ) : (
                  <div className={`st-table rr-runs${two ? ' choosing' : ''}`} ref={top} tabIndex={-1}>
                    <Table label="Runs, the newest first" cols={runCols(shown.map((r) => names.get(r.task_id)!.when))}>
                      {shown.map(row)}
                    </Table>
                  </div>
                )}
                <Pager list={list} label="Runs" headingRef={top} />
                {runs.length >= limit && limit < OVERVIEW_MOST && (
                  <p className="k-t13 k-m">
                    {`These are the newest ${runs.length} runs. `}
                    <button type="button" className="k-lk blue" onClick={() => setLimit(OVERVIEW_MOST)}>
                      Look further back
                    </button>
                  </p>
                )}
              </Part>
            </>
          )
        }
      </Ready>
    </SettingsFrame>
  )
}
