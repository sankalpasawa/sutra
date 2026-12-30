import { useState } from 'react'
import type { ReactElement, ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { fetchRunDiagnostic } from '../../api/diagnostics'
import type { RunDiagnostic } from '../../api/diagnostics'
import { actionRefusal, continueTask, stopTask } from '../../api/teamActions'
import { fetchWorkSummary, summaryErrorWords } from '../../api/work'
import type { WorkItem, WorkTag } from '../../api/work'
import { Button, LinkButton } from '../../components/ui/Button'
import { ClampText } from '../../components/ui/ClampText'
import { Confirm } from '../../components/ui/Dialog'
import { Mark } from '../../components/ui/Mark'
import { SidePanel } from '../../components/ui/Page'
import { Nothing, Waiting } from '../../components/ui/States'
import { KeyValue } from '../../components/ui/lists'
import { money, moneyLimit } from '../../lib/money'
import { reportRoute, teamRoute } from '../../lib/routes'
import { Again } from '../attention/Again'
import { when } from '../../lib/when'
import { WHY } from '../reports/words'
import { capital, listed, several } from '../../lib/words'
import { useGate } from '../../hooks/useGate'
import { useRead } from '../../hooks/useRead'
import { ProjectSteps, RunSteps } from './HowItWent'
import { StartNew } from './StartNew'
import { TagBox } from './TagBox'
import { markOf, namesOf, tookOf } from './words'

interface Tools {
  tags: readonly WorkTag[]
  onSaveTags: (typed: string[]) => Promise<string | null>
  onStarted: (words: string) => void
}

const nameOf = (item: WorkItem): string => namesOf([item]).get(item.key)!.name

/** One piece of work beside the list: what you asked for, how it went, its tags and its figures, and the ways on. */
export function WorkPanel({ item, onClose, ...tools }: Tools & { item: WorkItem | null; onClose: () => void }): ReactElement {
  return (
    <SidePanel label="The open one" title={item ? nameOf(item) : 'Work'} sign={item && <Mark state={markOf(item)} size={18} label={item.statusWord} />} onClose={onClose}>
      {!item ? <Nothing left title="It is not on this page of the list" text="Find it by its words, or turn the page." /> : item.kind === 'task' ? <Task item={item} {...tools} /> : <Project item={item} {...tools} />}
    </SidePanel>
  )
}

const Part = ({ title, children }: { title: string; children: ReactNode }): ReactElement => (
  <section className="k-col wk-part">
    <h3 className="k-t13 k-b6">{title}</h3>
    {children}
  </section>
)

/** What you wrote, when its name does not say all of it, and how it stands: with what ended it (`why`) when its record knows. */
const Asked = ({ item, why = '' }: { item: WorkItem; why?: string }): ReactElement => (
  <div className="k-col wk-asked">
    {item.request && item.request.replace(/\.$/, '') !== nameOf(item) && <ClampText text={`“${item.request}”`} lines={5} className="k-t14 k-f2 k-wrap" />}
    {(item.state !== 'done' || item.status !== 'done') && <p className="k-t13 k-m">{why ? `${item.statusWord}: ${why}` : item.statusWord}.</p>}
  </div>
)

function Task({ item, tags, onSaveTags, onStarted }: Tools & { item: WorkItem }): ReactElement {
  const { read } = useRead(() => fetchRunDiagnostic(item.id), `${item.id}|${item.status}`)
  const d = read.status === 'ready' ? read.data : null
  const [again, setAgain] = useState(false)
  const run = d?.run.run_id ?? undefined
  return (
    <>
      <Asked item={item} why={item.state === 'stopped' && d?.run.stopped_by ? WHY[d.run.stopped_by] : ''} />
      {item.gone ? (
        <div className="k-col wk-asked">
          <p className="k-t14 k-f2">Its project is gone, so nothing new can begin in it. What the run did, and what was said in it, is still in its report.</p>
          <div className="k-row wk-acts">
            <LinkButton to={reportRoute(item.id)}>Open the report</LinkButton>
          </div>
        </div>
      ) : (
        <div className="k-row wk-acts">
          {item.dept && (
            <LinkButton look="primary" to={teamRoute(item.dept, item.state === 'done' ? { run, tab: 'result' } : {})}>
              Open it
            </LinkButton>
          )}
          {(item.state === 'live' || item.state === 'ask') && <Stop item={item} onStopped={onStarted} />}
          {item.state === 'stopped' && <GoOn item={item} planned={!d || d.workflows.length > 0} onStarted={onStarted} />}
          {item.dept && (item.state === 'done' || item.state === 'stopped') && (
            <Button icon="redo" on={again} aria-expanded={again} onClick={() => setAgain(!again)}>
              {item.state === 'done' ? 'Start from this' : 'Start it new'}
            </Button>
          )}
        </div>
      )}
      {again && (item.state === 'done' ? <Again deptId={item.dept} deptName={item.team} taskId={item.id} onStarted={onStarted} /> : <StartNew item={item} onStarted={onStarted} />)}
      {read.status === 'loading' && <Waiting rows={4} label="Loading how it went" />}
      {d && (
        <Part title="How it went">
          <RunSteps d={d} />
        </Part>
      )}
      <Part title="Tags">
        <TagBox item={item} inUse={tags} onSave={onSaveTags} />
      </Part>
      <Facts item={item} d={d} />
    </>
  )
}

/** A plan of several teams has no single run: the server tells how it went. */
function Project({ item, tags, onSaveTags }: Tools & { item: WorkItem }): ReactElement {
  const { read } = useRead(() => fetchWorkSummary(item.id).then((summary) => ({ summary, no: '' }), (err: unknown) => ({ summary: null, no: summaryErrorWords(err).message })), `${item.id}|${item.status}`)
  return (
    <>
      <Asked item={item} />
      {item.route && (
        <div className="k-row wk-acts">
          <LinkButton look="primary" to={item.route}>
            Open it
          </LinkButton>
        </div>
      )}
      <Part title="How it went">
        {read.status === 'ready' ? read.data.summary ? <ProjectSteps summary={read.data.summary} /> : <p className="k-t13 k-m">{read.data.no}</p> : <Waiting rows={3} label="Loading how it went" />}
      </Part>
      <Part title="Tags">
        <TagBox item={item} inUse={tags} onSave={onSaveTags} />
      </Part>
      <Facts item={item} d={null} />
    </>
  )
}

function Facts({ item, d }: { item: WorkItem; d: RunDiagnostic | null }): ReactElement {
  const cost = item.usd ?? d?.totals.usd ?? null
  const limit = d?.budget.usd_limit ?? null
  const files = d?.artifacts.filter((a) => a.file).length ?? 0
  const models = [...new Set((d?.models ?? []).map((m) => capital(m.family)))]
  const took = tookOf(item)
  return (
    <Part title="Facts">
      <KeyValue
        width={72}
        rows={[
          item.kind === 'project' ? ['Project', 'Several teams'] : item.team !== '' && ['Project', item.dept && !item.gone ? <Link className="k-lk blue" to={teamRoute(item.dept)}>{item.team}</Link> : item.team],
          item.createdAt !== '' && ['Asked', when(item.createdAt)],
          took !== '' && ['Took', took],
          cost !== null && ['Cost', `${money(cost)}${limit !== null ? ` of ${moneyLimit(limit)}` : ''}`],
          files > 0 && ['Made', several(files, 'file')],
          models.length > 0 && ['Ran on', listed(models)],
          item.kind === 'task' && item.state !== 'live' && ['Report', <Link className="k-lk blue" to={reportRoute(item.id)}>Time, money and faults</Link>],
        ]}
      />
    </Part>
  )
}

/** `planned`: the run came to a plan, so there is something to go on with; else the team plans again. */
function GoOn({ item, planned, onStarted }: { item: WorkItem; planned: boolean; onStarted: (words: string) => void }): ReactElement {
  const [busy, setBusy] = useState(false)
  const [refused, setRefused] = useState('')
  const { pass, gate } = useGate()
  const go = async (): Promise<void> => {
    setBusy(true)
    setRefused('')
    try {
      if (!(await pass())) return
      await continueTask(item.id)
      onStarted(`${item.team || 'The team'} ${planned ? 'goes on from where it stopped' : 'plans again'}.`)
    } catch (err) {
      setRefused(actionRefusal('continue', err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <Button icon="play" title={planned ? 'From where it stopped, with everything that is built' : 'The plan was not finished. It is made again, from your request and what you have answered.'} disabled={busy} onClick={() => void go()}>
        {busy ? 'Starting…' : planned ? 'Go on' : 'Plan again'}
      </Button>
      {refused && (
        <p className="k-bad k-t13 wk-refused" role="alert">
          {refused}
        </p>
      )}
      {gate}
    </>
  )
}

function Stop({ item, onStopped }: { item: WorkItem; onStopped: (words: string) => void }): ReactElement {
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [refused, setRefused] = useState('')
  const stop = async (): Promise<void> => {
    setBusy(true)
    setRefused('')
    try {
      await stopTask(item.id)
      setAsking(false)
      onStopped(`${item.team || 'The team'} stops.`)
    } catch (err) {
      setRefused(actionRefusal('stop', err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <Button icon="stop" onClick={() => setAsking(true)}>
        Stop
      </Button>
      {asking && <Confirm title="Stop this work?" text="The team stops where it is. What is built stays, and you can go on from there at any time." yes="Stop it" bad busy={busy} error={refused} onYes={() => void stop()} onClose={() => setAsking(false)} />}
    </>
  )
}
