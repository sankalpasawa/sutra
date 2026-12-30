import type { ReactElement } from 'react'
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { errorWords } from '../../api/client'
import { fetchRunDiagnostic } from '../../api/diagnostics'
import { fetchRecipes, saveAsRecipe } from '../../api/recipes'
import { fetchDecisions } from '../../api/runPanels'
import type { Decision } from '../../api/runPanels'
import { Button, LinkButton } from '../../components/ui/Button'
import { Mark } from '../../components/ui/Mark'
import { money } from '../../lib/money'
import { projectRoute, teamRoute } from '../../lib/routes'
import { clock, day, howLong } from '../../lib/when'
import { draftOfRun } from '../recipes/fromRun'
import { Again } from './Again'
import type { Finished } from './entries'
import { useWhose } from './useWhose'

/** Decisions of the team that are named here; the run's own page has them all. */
const FEW = 5

/** Finished work: what came out, what the team settled without asking, and a box to start again from it. */
export function DonePane({ done, onStarted }: { done: Finished; onStarted: (words: string) => void }): ReactElement {
  const { result: r } = done
  const whose = useWhose()
  const { usd, seconds, recipe, decisions } = useMore(done)
  const passed = r?.asked ?? r?.workflows
  const facts = [
    r && `${r.parts.map((p) => p.label).join(', ')}, ${r.fileCount} ${r.fileCount === 1 ? 'file' : 'files'}.`,
    passed && `${passed.passed} of ${passed.of} ${r?.asked ? 'checks passed' : 'workflows built'}.`,
    [usd === null ? '' : money(usd), seconds === null ? '' : howLong(seconds)].filter(Boolean).join(', '),
  ].filter(Boolean)
  return (
    <>
      <p className="k-row k-t12 at-from">
        <Mark state="done" size={14} />
        {whose(done)}, {day(done.at)} {clock(done.at)}
      </p>
      <h2 className="at-h k-wrap">{done.title}</h2>
      <p className="k-t14 k-f2">
        {facts.join(' ')}
        {done.withOpen && ' Something was left open: its page says what.'}
      </p>
      <Doors done={done} recipe={recipe} />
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
      <Again key={done.taskId} deptId={done.deptId} deptName={done.deptName} taskId={done.taskId} onStarted={onStarted} />
    </>
  )
}

interface More {
  usd: number | null
  seconds: number | null
  /** The name of the recipe that its request began with. */
  recipe: string | null
  decisions: Decision[]
}
const OF_RECIPE = /^Use my recipe “([^”]+)”/

/** What the list does not carry: the money, the time, its recipe, and what the team settled itself. Each is left out when it cannot be read. */
function useMore({ taskId, deptId, result }: Finished): More {
  const [more, setMore] = useState<More>({ usd: null, seconds: null, recipe: null, decisions: [] })
  const run = result?.run
  useEffect(() => {
    let alive = true
    fetchRunDiagnostic(taskId).then(
      (d) => alive && setMore((m) => ({ ...m, usd: d.totals?.usd ?? null, seconds: d.totals?.wall_seconds ?? null, recipe: OF_RECIPE.exec(d.run?.request ?? '')?.[1] ?? null })),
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

function Doors({ done, recipe }: { done: Finished; recipe: string | null }): ReactElement {
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const [refused, setRefused] = useState('')
  const go = async (act: () => Promise<void>): Promise<void> => {
    setBusy(true)
    setRefused('')
    try {
      await act()
    } catch (err) {
      setRefused(errorWords(err))
      setBusy(false)
    }
  }
  const openRecipe = async (): Promise<void> => {
    const { own, starters } = await fetchRecipes(false)
    const kept = [...own, ...starters].find((r) => r.title === recipe)
    if (!kept) throw new Error(`No recipe is called “${recipe}” any more.`)
    navigate(`/recipes?recipe=${encodeURIComponent(kept.id)}`)
  }
  const saveRecipe = async (): Promise<void> => {
    const draft = done.projectId ? await saveAsRecipe(done.projectId) : await draftOfRun(done.deptId, done.title, done.result?.run)
    navigate('/recipes', { state: { recipeDraft: draft, recipeDraftFrom: done.title } })
  }
  return (
    <>
      <div className="k-row at-acts">
        <LinkButton look="primary" to={done.projectId ? projectRoute(done.projectId, { tab: 'result' }) : teamRoute(done.deptId, { run: done.result?.run, tab: 'result' })}>
          Open the result
        </LinkButton>
        {recipe ? (
          <Button icon="recipe" disabled={busy} onClick={() => void go(openRecipe)}>
            Its recipe
          </Button>
        ) : (
          <Button icon="recipe" disabled={busy} onClick={() => void go(saveRecipe)}>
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
