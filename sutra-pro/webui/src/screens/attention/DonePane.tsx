import type { ReactElement } from 'react'
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { fetchRunDiagnostic } from '../../api/diagnostics'
import { saveAsRecipe } from '../../api/recipes'
import { fetchDecisions } from '../../api/runPanels'
import type { Decision } from '../../api/runPanels'
import { newRun, startFromRun } from '../../api/startFrom'
import { Button, LinkButton } from '../../components/ui/Button'
import { Mark } from '../../components/ui/Mark'
import { errorWords } from '../../hooks/useNeedsAnswers'
import { projectRoute, teamRoute } from '../../lib/routes'
import { clock, day, howLong } from '../../lib/when'
import { useGate } from '../start/useGate'
import type { Finished } from './entries'

/** Decisions of the team that are named here; the run's own page has them all. */
const FEW = 5

/** Finished work: what came out, what the team settled without asking, and a box to start again from it. */
export function DonePane({ done, onStarted }: { done: Finished; onStarted: (words: string) => void }): ReactElement {
  const { result: r } = done
  const { usd, seconds, decisions } = useMore(done)
  const passed = r?.asked ?? r?.workflows
  const facts = [
    r && `${r.parts.map((p) => p.label).join(', ')}, ${r.fileCount} ${r.fileCount === 1 ? 'file' : 'files'}.`,
    passed && `${passed.passed} of ${passed.of} ${r?.asked ? 'checks passed' : 'workflows built'}.`,
    [usd === null ? '' : `$${usd.toFixed(2)}`, seconds === null ? '' : howLong(seconds)].filter(Boolean).join(', '),
  ].filter(Boolean)
  return (
    <>
      <p className="k-row k-t12 at-from">
        <Mark state="done" size={14} />
        {done.deptName}, {day(done.at)} {clock(done.at)}
      </p>
      <h2 className="at-h k-wrap">{done.title}</h2>
      <p className="k-t14 k-f2">
        {facts.join(' ')}
        {done.withOpen && ' Something was left open: its page says what.'}
      </p>
      <Doors done={done} />
      {decisions.length > 0 && (
        <section className="at-decided" aria-label="What the team decided">
          <h3 className="k-t14 k-b6">What the team decided without asking</h3>
          <ul>
            {decisions.slice(0, FEW).map((d) => (
              <li key={d.id}>
                <span className="k-wrap">{d.text}</span>
                {d.about && <span className="k-t13 k-m k-wrap">{d.about}</span>}
              </li>
            ))}
          </ul>
          {decisions.length > FEW && <p className="k-t13 k-m">{decisions.length - FEW} more stand on its page.</p>}
        </section>
      )}
      <Again key={done.taskId} done={done} onStarted={onStarted} />
    </>
  )
}

/** What the list does not carry: the money, the time, and what the team settled itself. Each is left out when it cannot be read. */
function useMore({ taskId, deptId, result }: Finished): { usd: number | null; seconds: number | null; decisions: Decision[] } {
  const [more, setMore] = useState<{ usd: number | null; seconds: number | null; decisions: Decision[] }>({ usd: null, seconds: null, decisions: [] })
  const run = result?.run
  useEffect(() => {
    let alive = true
    fetchRunDiagnostic(taskId).then(
      (d) => alive && setMore((m) => ({ ...m, usd: d.totals?.usd ?? null, seconds: d.totals?.wall_seconds ?? null })),
      () => undefined,
    )
    fetchDecisions(deptId, run).then(
      (decisions) => alive && setMore((m) => ({ ...m, decisions })),
      () => undefined,
    )
    return () => {
      alive = false
    }
  }, [taskId, deptId, run])
  return more
}

function Doors({ done }: { done: Finished }): ReactElement {
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const [refused, setRefused] = useState('')
  const recipe = async (projectId: string): Promise<void> => {
    setBusy(true)
    setRefused('')
    try {
      const draft = await saveAsRecipe(projectId)
      navigate('/recipes', { state: { recipeDraft: draft, recipeDraftFrom: done.title } })
    } catch (err) {
      setRefused(errorWords(err))
      setBusy(false)
    }
  }
  return (
    <>
      <div className="k-row at-acts">
        <LinkButton look="primary" to={done.projectId ? projectRoute(done.projectId, { tab: 'result' }) : teamRoute(done.deptId, { run: done.result?.run, tab: 'result' })}>
          Open the result
        </LinkButton>
        {done.projectId && (
          <Button icon="recipe" disabled={busy} onClick={() => void recipe(done.projectId!)}>
            Save as a recipe
          </Button>
        )}
      </div>
      {refused && (
        <p className="k-bad k-t13" role="alert">
          {refused}
        </p>
      )}
    </>
  )
}

/** A new run of the same project: from this result with a change, or without looking back. */
function Again({ done, onStarted }: { done: Finished; onStarted: (words: string) => void }): ReactElement {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [refused, setRefused] = useState('')
  const { pass, gate } = useGate()
  const words = text.trim()
  const start = async (act: () => Promise<unknown>): Promise<void> => {
    if (!words || busy) return
    setBusy(true)
    setRefused('')
    try {
      if (!(await pass())) return
      await act()
      setText('')
      onStarted(`${done.deptName} is at work again.`)
    } catch (err) {
      setRefused(errorWords(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="k-cd at-again" aria-label="Start again from this">
      <h3 className="k-t14 k-b6">Start again from this</h3>
      <textarea className="k-in" rows={2} value={text} disabled={busy} aria-label="What should be different" placeholder="What should be different" onChange={(e) => setText(e.target.value)} />
      {refused && (
        <p className="k-bad k-t13" role="alert">
          {refused}
        </p>
      )}
      <div className="k-row at-acts">
        <span className="k-t13 k-m k-gr">The team reads the last result first.</span>
        <Button look="ghost" disabled={busy || !words} title="A new run that takes nothing over" onClick={() => void start(() => newRun(done.deptId, words))}>
          Start without it
        </Button>
        <Button disabled={busy || !words} onClick={() => void start(() => startFromRun(done.deptId, done.taskId, words))}>
          {busy ? 'Starting…' : 'Start'}
        </Button>
      </div>
      {gate}
    </section>
  )
}
