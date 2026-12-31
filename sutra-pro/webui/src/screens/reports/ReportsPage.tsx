import { useMemo, useRef, useState } from 'react'
import type { ComponentProps, ReactElement } from 'react'
import { useNavigate } from 'react-router-dom'
import { fetchOverview, OVERVIEW_LIMIT, OVERVIEW_MOST } from '../../api/diagnostics'
import type { RunCard } from '../../api/diagnostics'
import { Button, IconButton, LinkButton } from '../../components/ui/Button'
import { FindBox, Select } from '../../components/ui/controls'
import { Row, Table } from '../../components/ui/lists'
import { Mark, Status } from '../../components/ui/Mark'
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
import { Fold, Item } from './pieces'
import { ENDING, findingTitle, heldUpBy, markOf, minutes, openIssues, resultOf, WEIGHT } from './words'

const AGAIN = [{ name: 'What came up again', width: 'minmax(0,1fr)' }, { name: 'In', width: '80px' }, { name: 'Time lost', width: '100px', right: true }, { name: '', width: '226px', right: true }]
/** With `clock` a day has a time beside it, and takes the room for it from the names; the `whens` of another year have that as well, and both names give room for it. */
const runCols = (whens: readonly string[], clock = whens.some((w) => w.includes(':')), year = whens.some((w) => / \d{4}/.test(w)), last = 'Held up by'): ComponentProps<typeof Table>['cols'] => [
  { name: 'Run', width: `minmax(0,${year ? 3 : 1}fr)` },
  { name: 'Project', width: year ? 'minmax(0,2fr)' : clock ? '110px' : '122px' },
  { name: 'When', width: `${(clock ? 106 : 62) + (year ? 38 : 0)}px` },
  { name: 'Took', width: '70px', right: true },
  { name: 'Cost', width: '56px', right: true },
  { name: 'First try', width: '56px', right: true },
  { name: last, width: '148px' },
  { name: '', width: '24px' },
]
const PROJECTS = [{ name: 'Project', width: 'minmax(0,1fr)' }, { name: 'Runs', width: '64px', right: true }, { name: 'In full', width: '64px', right: true }, { name: 'How it stands', width: '184px' }]
/** The two numbers that the page begins with. */
type Sum = 'full' | 'look'
const SUMS: Record<Sum, { says: string; has: (r: RunCard) => boolean }> = {
  full: { says: 'finished in full', has: (r) => r.status === 'done' },
  look: { says: 'need a look', has: (r) => r.serious > 0 },
}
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

/** How many runs came to their end with nothing left open, and how many have an open problem that matters. Each number shows its runs. */
function Numbers({ runs, on, onPick }: { runs: RunCard[]; on: Sum | ''; onPick: (sum: Sum | '') => void }): ReactElement {
  return (
    <dl className="rr-figs few">
      {(Object.keys(SUMS) as Sum[]).map((key) => {
        const n = runs.filter(SUMS[key].has).length
        return (
          <div key={key}>
            <dd className="k-num">{n}</dd>
            <dt className="k-t13 k-m">
              {key === 'look' && n === 1 ? 'needs a look' : SUMS[key].says}{' '}
              {n > 0 && (
                <button type="button" className="k-lk blue" aria-pressed={on === key} aria-label={`${on === key ? 'Show every run' : 'Show them'}: ${SUMS[key].says}`} onClick={() => onPick(on === key ? '' : key)}>
                  {on === key ? 'Show every run' : 'Show them'}
                </button>
              )}
            </dt>
          </div>
        )
      })}
    </dl>
  )
}

/** Every project with how its runs went. A line shows the runs of that project. */
function Projects({ runs, on, onPick }: { runs: RunCard[]; on: string; onPick: (team: string) => void }): ReactElement {
  const by = new Map<string, RunCard[]>()
  for (const r of runs) by.set(r.team_id, [...(by.get(r.team_id) ?? []), r])
  const rows = [...by].map(([id, mine]) => ({ id, name: mine[0]!.team, runs: mine.length, full: mine.filter(SUMS.full.has).length, look: mine.filter(SUMS.look.has).length })).sort((a, b) => Number(b.look > 0) - Number(a.look > 0) || a.name.localeCompare(b.name))
  return (
    <Fold title="How each project stands" meta={String(rows.length)}>
      <div className="st-table rr-projects">
        <Table label="How each project stands" cols={PROJECTS}>
          {rows.map((p) => (
            <Row
              key={p.id}
              on={on === p.id}
              onOpen={() => onPick(p.id)}
              cells={[
                <span key="n" className="k-ell">{p.name}</span>,
                p.runs,
                p.full,
                <Status key="s" state={p.look ? 'bad' : 'done'} size={15}>{p.look ? `Needs attention${p.runs > 1 ? `, ${several(p.look, 'run')}` : ''}` : 'Looking good'}</Status>,
              ]}
            />
          ))}
        </Table>
      </div>
    </Fold>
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
  const [sum, setSum] = useState<Sum | ''>('')
  /** The runs whose result and problems stand open under their line. */
  const [more, setMore] = useState<readonly string[]>([])
  /** The two runs to compare; null while nobody chooses. */
  const [two, setTwo] = useState<string[] | null>(null)
  const top = useRef<HTMLDivElement>(null)
  const runs = useMemo(() => (state.status === 'ready' ? runsOf(state.data) : []), [state])
  const names = useMemo(() => runNames(runs.map(namedRun)), [runs])
  const again = useMemo(() => (state.status === 'ready' ? againOf(state.data) : []), [state])
  const group = again.find((a) => a.key === why)
  const words = find.trim().toLowerCase()
  const picked = runs.filter((r) => (!project || r.team_id === project) && (!end || markOf(r.status) === end) && (!group || group.runs.includes(r.task_id)) && (!sum || SUMS[sum].has(r)) && (!words || `${r.title} ${names.get(r.task_id)!.name} ${r.team} ${heldUpBy(r)?.text ?? ''}`.toLowerCase().includes(words)))
  const list = usePagedList({ total: state.status === 'ready' ? picked.length : null, defaultSize: 25, sizes: [25, 50, 100], mode: 'state', resetOn: [project, end, find, why, sum] })
  const shown = pageSlice(picked, list)
  const projects = [...new Map(runs.map((r) => [r.team_id, r.team]))].sort((a, b) => a[1].localeCompare(b[1]))
  const every = (): void => {
    setProject('')
    setEnd('')
    setFind('')
    setWhy('')
    setSum('')
  }
  // one question at a time: a number and a reason together would show a list that fits neither of their counts
  const pickSum = (next: Sum | ''): void => {
    every()
    setSum(next)
  }
  const pickWhy = (next: string): void => {
    setSum('')
    setWhy(next)
  }
  const pickProject = (team: string): void => {
    every()
    setProject(team)
    top.current?.focus()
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
    const issues = openIssues(r)
    const wide = more.includes(r.task_id)
    const mark = markOf(r.status)
    const called = names.get(r.task_id)!
    const name = (
      <span className="rr-person">
        {two && <input type="checkbox" className="rr-check" checked={two.includes(r.task_id)} onChange={() => choose(r.task_id)} aria-label={`Compare ${called.name}, ${when(begin(r))}`} />}
        <Mark state={mark} size={16} label={ENDING[mark]} />
        <span className="k-ell" title={called.name}>{called.name}</span>
      </span>
    )
    const line = (
      <Row
        on={two?.includes(r.task_id)}
        onOpen={two ? undefined : () => navigate(reportRoute(r.task_id))}
        cells={[
          name,
          <span key="p" className="k-f2 k-ell rr-block">{r.team}</span>,
          <span key="w" className="k-t13 k-m" title={when(begin(r))}>{called.when}</span>,
          r.wall_seconds !== null && <span className="k-m">{minutes(r.wall_seconds)}</span>,
          r.usd !== null && <span className="k-m">{moneyCell(r.usd)}</span>,
          r.first_try && `${r.first_try.passed} of ${r.first_try.of}`,
          sum === 'look' ? <span key="h" className="k-t13 k-f2 k-ell rr-block" title={issues[0] && findingTitle(issues[0])}>{issues[0] && findingTitle(issues[0])}</span> : <span key="h" className={`k-t13 k-ell rr-block ${held?.yours ? 'k-ask' : 'k-m'}`} title={held?.text}>{held?.text ?? 'nothing'}</span>,
          <IconButton key="o" small icon="down" className="rr-unfold" aria-expanded={wide} label={`The result and the problems of ${called.name}`} onClick={() => setMore(wide ? more.filter((x) => x !== r.task_id) : [...more, r.task_id])} />,
        ]}
      />
    )
    return (
      <div key={r.task_id} role="rowgroup">
        {line}
        {wide && (
          <div role="row" className="rr-why">
            <div role="cell">
              <p className="k-t13 k-f2">{resultOf(r)}{issues.length === 0 && ' No problem is open.'}</p>
              {issues.length > 0 && (
                <ul className="rr-items" aria-label={`Open problems of ${called.name}`}>
                  {issues.map((i, n) => (
                    <Item key={`${i.fingerprint}${n}`} mark={i.severity === 'high' ? 'bad' : 'off'} title={findingTitle(i)}>
                      {WEIGHT[i.severity]}
                    </Item>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
      </div>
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
              <Numbers runs={runs} on={sum} onPick={pickSum} />
              <CameUp list={again} on={why} onPick={pickWhy} />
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
                {sum && (
                  <p className="k-t13 k-m">
                    {`${several(picked.length, 'run')}: ${sum === 'look' && picked.length === 1 ? 'needs a look' : SUMS[sum].says}. `}
                    <button type="button" className="k-lk blue" onClick={() => setSum('')}>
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
                    <Table label="Runs, the newest first" cols={runCols(shown.map((r) => names.get(r.task_id)!.when), undefined, undefined, sum === 'look' ? 'Most important' : undefined)}>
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
              {projects.length > 1 && <Projects runs={runs} on={project} onPick={pickProject} />}
            </>
          )
        }
      </Ready>
    </SettingsFrame>
  )
}
