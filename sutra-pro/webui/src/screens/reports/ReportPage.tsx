import { useMemo, useState } from 'react'
import type { ReactElement } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { fetchOverview, fetchRunDiagnostic } from '../../api/diagnostics'
import type { RunDiagnostic } from '../../api/diagnostics'
import { saveFile } from '../../lib/saveFile'
import { Button, IconButton, LinkButton } from '../../components/ui/Button'
import { Tabs } from '../../components/ui/controls'
import { Menu } from '../../components/ui/Menu'
import type { MenuEntry } from '../../components/ui/Menu'
import { Page } from '../../components/ui/Page'
import { Nothing } from '../../components/ui/States'
import { Note } from '../../components/ui/Toast'
import { useLiveData } from '../../hooks/useSettings'
import { rawRoute, reportRoute, teamRoute } from '../../lib/routes'
import type { ReportTab } from '../../lib/routes'
import { runName, runNames } from '../../lib/runNames'
import { date, day } from '../../lib/when'
import { several } from '../../lib/words'
import { Ready } from '../../components/ui/settings'
import { draftOfRun } from '../recipes/fromRun'
import type { Proof } from './advice'
import { begin, namedRun, runsOf } from './again'
import { agentCount, AgentsTab } from './AgentsTab'
import { CompareTab, choices, MIDDLE } from './CompareTab'
import { compareWords, cutWords, middleOf, sideOf } from './compareRuns'
import { agentsHead, recordHead, summaryHead, timeHead, workHead } from './heads'
import type { Head } from './heads'
import { ReportPanel } from './panels'
import type { Open } from './panels'
import { Item, usePanelKeys } from './pieces'
import { recordOf } from './recordRows'
import { RecordTab } from './RecordTab'
import { readRun } from './runModel'
import { SummaryTab } from './SummaryTab'
import { TimeTab } from './TimeTab'
import { markOf, minutes } from './words'
import { WorkTab } from './WorkTab'

const TABS: ReadonlyArray<{ key: ReportTab; label: string }> = [
  { key: 'summary', label: 'Summary' },
  { key: 'work', label: 'Work' },
  { key: 'time', label: 'Time and money' },
  { key: 'agents', label: 'Agents' },
  { key: 'compare', label: 'Compare' },
  { key: 'record', label: 'Full record' },
]
const CRUMBS = [{ label: 'Logs', to: '/logs?tab=health' }, { label: 'Run reports', to: reportRoute() }]
const OTHERS = 8

const save = (d: RunDiagnostic): void => saveFile(new Blob([JSON.stringify(d, null, 2)], { type: 'application/json' }), `run-report-${d.run.run_id ?? d.run.task_id}.json`)

/** What stood there already when the run began: said once, and in no number of the page. */
function WentOn({ from }: { from: RunDiagnostic['run']['goes_on_from'] }): ReactElement | null {
  if (!from) return null
  return (
    <p className="k-t14 k-m">
      {`It went on from the run of ${from.started_at !== null ? date(from.started_at) : 'an earlier day'}: ${several(from.there, 'workflow')} ${from.there === 1 ? 'was' : 'were'} there already, ${from.built || 'none'} ${from.built === 1 ? 'was' : 'were'} built. `}
      {from.task_id && <Link className="k-lk blue" to={reportRoute(from.task_id)}>The report of that run</Link>}
    </p>
  )
}

/** The report of one run, in six views. `beside` is the run it is compared with. */
export function ReportPage({ task, tab, beside }: { task: string; tab: ReportTab; beside: string | null }): ReactElement {
  const navigate = useNavigate()
  /** What a tip leads to: it stands open in the view. */
  const show = (useLocation().state as { show?: Proof['show'] } | null)?.show
  const { state, reload } = useLiveData(() => fetchRunDiagnostic(task), task)
  const overview = useLiveData(() => fetchOverview())
  const [open, setOpen] = useState<Open | null>(null)
  const [note, setNote] = useState('')
  const [oldest, setOldest] = useState(false)
  const run = useMemo(() => (state.status === 'ready' ? readRun(state.data) : null), [state])
  const rows = useMemo(() => (run && tab === 'record' ? recordOf(run) : []), [run, tab])
  const cards = useMemo(() => (overview.state.status === 'ready' ? runsOf(overview.state.data) : []), [overview.state])
  // what stands beside it when nobody chose: the run of the same project before it, else another one of the project, else the middle of all
  const mine = run ? choices(run, cards).filter((c) => c.team_id === run.d.run.team_id) : []
  const other = beside ?? (mine.find((c) => begin(c) < (run?.from ?? 0)) ?? mine[0])?.task_id ?? MIDDLE
  const ready = overview.state.status !== 'loading' || beside !== null
  const wanted = tab === 'compare' && ready && other !== MIDDLE ? other : ''
  const theirs = useLiveData(() => (wanted ? fetchRunDiagnostic(wanted).then(readRun) : Promise.resolve(null)), wanted)
  const close = usePanelKeys(open !== null, () => setOpen(null))
  const go = (to: { tab?: ReportTab; beside?: string }): void => {
    setOpen(null)
    navigate(reportRoute(task, to.tab ?? tab, to.beside), { replace: to.beside !== undefined })
  }

  const prove = (p: Proof): void => {
    setOpen(null)
    navigate(reportRoute(task, p.tab), { state: { show: p.show } })
  }

  if (!run)
    return (
      <Page label="Run report" crumbs={CRUMBS} title="Run report" h1={state.status === 'error' ? 'This report could not be read.' : 'One moment.'}>
        {state.status === 'error' ? (
          <Nothing left title="There is nothing to show" text="The run may be gone with its project, or Sutra Pro does not answer.">
            <Button icon="refresh" onClick={() => void reload()}>
              Try again
            </Button>
            <LinkButton look="ghost" to={reportRoute()}>
              Every run
            </LinkButton>
          </Nothing>
        ) : (
          <Ready state={state} what="the report" rows={6}>
            {() => null}
          </Ready>
        )}
      </Page>
    )

  const { d } = run
  const title = runName(d.run.title, d.run.request)
  const names = runNames(cards.map(namedRun))
  const onCall = (n: number): void => {
    const row = recordOf(run).find((r) => r.call?.n === n)
    if (!row) return
    go({ tab: 'record' })
    setOpen({ kind: 'row', row })
  }
  const compareHead = (): Head => {
    if (theirs.state.status !== 'ready' || !ready) return { h1: 'One moment.' }
    const b = theirs.state.data
    const card = cards.find((c) => c.task_id === other)
    if (b === null) return cards.length > 1 ? { h1: compareWords(sideOf(run), middleOf(cards)), sub: 'Set beside the middle of all your runs.' } : { h1: 'There is nothing to compare yet.' }
    const elsewhere = b.d.run.team_id !== d.run.team_id
    return { h1: compareWords(sideOf(run), sideOf(b)), sub: `Set beside “${runName(b.d.run.title, b.d.run.request)}”, ${(card && names.get(card.task_id)?.when) ?? day(b.from)}.${elsewhere ? ` That was asked of another project, ${b.d.run.team}: the numbers may differ because the work does.` : cutWords(sideOf(run), sideOf(b)) ? ` ${cutWords(sideOf(run), sideOf(b))}` : ''}` }
  }
  const head: Head = tab === 'work' ? workHead(run) : tab === 'time' ? timeHead(run) : tab === 'agents' ? agentsHead(run, agentCount(run)) : tab === 'compare' ? compareHead() : tab === 'record' ? recordHead(run, rows.length, oldest) : summaryHead(run)
  const finished = d.run.status === 'done' || d.run.status === 'done_with_open_items'
  const recipe = async (): Promise<void> => {
    try {
      navigate('/recipes', { state: { recipeDraft: await draftOfRun(d.run.team_id, d.run.team, d.run.run_id ?? undefined), recipeDraftFrom: d.run.team } })
    } catch {
      setNote('The recipe could not be made. Try again.')
    }
  }
  const items: Array<MenuEntry | false> = [
    { label: title, sub: [names.get(d.run.task_id)?.when ?? day(run.from), run.wall !== null ? minutes(run.wall) : ''].filter(Boolean).join(', '), mark: markOf(d.run.status), on: true, onPick: () => undefined },
    ...mine.slice(0, OTHERS).map((c) => ({ label: names.get(c.task_id)!.name, sub: [names.get(c.task_id)!.when, c.wall_seconds !== null ? minutes(c.wall_seconds) : ''].filter(Boolean).join(', '), mark: markOf(c.status), to: reportRoute(c.task_id, tab) })),
    { label: 'Every run', icon: 'chart', to: reportRoute() },
    '-',
    { label: 'Bring it up to date', icon: 'refresh', onPick: () => void reload() },
    { label: 'Save as a file', icon: 'download', onPick: () => save(d) },
    { label: 'What the agents said', icon: 'code', to: rawRoute({ team: d.run.team_id, run: d.run.run_id }) },
    { label: 'Make it a recipe', icon: 'recipe', off: finished ? undefined : 'When the work is finished', onPick: () => void recipe() },
  ]
  return (
    <>
      <Page
        label="Run report"
        crumbs={CRUMBS}
        title={title}
        shows={tab}
        tabs={<Tabs label="The report" items={TABS} on={tab} onPick={(key) => go({ tab: key })} />}
        actions={<Menu label="More for this report" items={items} trigger={(p) => <IconButton icon="more" label="Another run, save, what was said" {...p} />} />}
        h1={head.h1}
        sub={
          <>
            {head.sub}
            {d.run.run_id && <span className="rr-block k-t13">{`Run number ${d.run.run_id.replace(/^j2/, 'J2')}`}</span>}
          </>
        }
        meta={d.run.team_gone ? <span className="k-t13 k-m">Its project is gone</span> : <LinkButton to={teamRoute(d.run.team_id, { run: d.run.run_id ?? undefined })}>Open the run</LinkButton>}
        right={open && <ReportPanel open={open} run={run} onClose={close} onCall={onCall} />}
      >
        <div className="rr">
          <WentOn from={d.run.goes_on_from} />
          {tab === 'summary' && (
            <SummaryTab
              run={run}
              onOpen={setOpen}
              onProof={prove}
              recipe={
                finished ? (
                  <Item key="recipe" mark="next" title={<button type="button" className="k-lk" onClick={() => void recipe()}>Make it a recipe</button>}>
                    Then you ask for the same again with one press.
                  </Item>
                ) : undefined
              }
            />
          )}
          {tab === 'work' && <WorkTab run={run} show={show} on={open?.kind === 'flow' ? open.id : undefined} onOpen={setOpen} />}
          {tab === 'time' && <TimeTab run={run} show={show} />}
          {tab === 'agents' && <AgentsTab run={run} show={show} on={open?.kind === 'agent' ? open.key : undefined} onOpen={setOpen} />}
          {tab === 'compare' && <CompareTab run={run} cards={cards} other={other} theirs={ready ? theirs.state : { status: 'loading' }} onPick={(id) => go({ beside: id })} />}
          {tab === 'record' && <RecordTab run={run} rows={rows} oldest={oldest} onOldest={setOldest} first={show === 'faults' ? 'faults' : 'all'} on={open?.kind === 'row' ? open.row.no : undefined} onOpen={setOpen} onSave={() => save(d)} />}
        </div>
      </Page>
      <Note text={note} onClose={() => setNote('')} />
    </>
  )
}
