import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactElement } from 'react'
import { motion } from 'framer-motion'
import { useParams, useSearchParams } from 'react-router-dom'
import type { DepartmentWire } from '../api/orgTeams'
import type { DraftSeed } from '../components/chat/Composer'
import { useSilence } from '../api/reach'
import type { RunMap } from '../api/runMap'
import { mapTeamState } from '../api/teamRun'
import { ArchivedBanner } from '../components/ArchivedBanner'
import { NotThere, Whole } from '../components/NotThere'
import { LinkButton } from '../components/ui/Button'
import { Nothing } from '../components/ui/States'
import { useArchivedBanner } from '../hooks/useArchivedBanner'
import { useHeld } from '../hooks/useSettings'
import { HEARTBEAT_RUNNING_MS, useArtifacts, useRunMap, useTeamDept, useTeamRun, useWorked } from '../hooks/useTeamRun'
import { teamRoute } from '../lib/routes'
import { useFade } from '../motion/transitions'
import { RunContext } from './team/RunContext'
import type { Run, RunTab, RunView } from './team/RunContext'
import { around, buildNest, enter, isPlanned } from './team/map/nest'
import { MapView } from './team/map/MapView'
import { FilesView } from './team/files/FilesView'
import { PageView, pageOf } from './team/page/PageView'
import { PlanView } from './team/plan/PlanView'
import { ResultView } from './team/result/ResultView'
import { Headline } from './team/run/Headline'
import { Idle } from './team/run/Idle'
import { RunBar } from './team/run/RunBar'
import { StopNote } from './team/run/StopNote'
import { Strip, useMinute } from './team/run/Strip'
import { readView, writeView } from './team/run/address'
import { goesOn, handsOf } from './team/run/hands'
import { comesOf, comingWords, isOpen, isReady, isRunning, settled, takenAlong } from './team/phase'
import { isSend, standingOf } from './team/run/standing'
import { useWide } from './team/run/useWide'
import { StartWaits } from './start/StartWaits'
import { RunSide } from './team/side/RunSide'
import { useTeamAsks } from './team/useTeamAsks'
import '../styles/run.css'

/** The page of a project, `/team/:deptId`: one run, how it stands, and everything in it. It reads the engine's own routes (api/teamRun.ts) once and gives
 *  them to its views (team/RunContext). `?run=<j2-...>` shows a saved run; the rest of the address is team/run/address.ts. */
export function TeamScreen(): ReactElement {
  const { deptId } = useParams()
  const { read, reload } = useTeamDept(deptId)

  if (read.status !== 'ready') return <NotThere read={read} none={`There is no project called ${deptId ?? ''}`.trim()} onRetry={reload} />
  return <TeamPage key={deptId} deptId={deptId as string} dept={read.dept} onDept={reload} />
}

const NOTHING = mapTeamState({})
/** A request that was taken and has written nothing yet: a run in its first second, with nothing planned. */
const BEGINS = mapTeamState({ status: 'running' })
const NO_PLAN: RunMap = { run: '', live: true, state: '', checks: { passed: 0, run: 0 }, workflows: [], nodes: [], edges: [], groups: [] }
/** The newest work ended and left no record that could say so: its chat does. */
const BROKE = ['stopped', 'crashed', 'cancelled']

function TeamPage({ deptId, dept, onDept }: { deptId: string; dept: DepartmentWire; onDept: () => void }): ReactElement {
  const [params, setParams] = useSearchParams()
  const run = params.get('run') || undefined
  const archived = useArchivedBanner()
  const { read, reload, expect, coming } = useTeamRun(deptId, run, !run && isOpen(dept))
  const asks = useTeamAsks(deptId)
  const wide = useWide()
  const [words, setHeadline] = useState<{ h1: string; sub: string } | null>(null)
  const [given, setGiven] = useState('')

  const ready = read.status === 'ready', works = ready && isRunning(read.state)
  const recorded = ready && (read.chat.length > 0 || read.state.saved !== '' || works)
  const comes = run || works || read.status === 'loading' ? null : (comesOf(dept, recorded) ?? (coming && !recorded ? 'start' : null)), fresh = comes !== null && !recorded
  const held = useHeld(comes === 'turn')
  const state = useMemo(() => (fresh ? BEGINS : ready ? settled(read.state, dept) : NOTHING), [fresh, ready, read, dept])
  const chat = useMemo(() => (ready ? read.chat : []), [ready, read])
  const stamp = recorded ? `${state.runId}|${state.total}|${state.status}|${state.versions}|${state.calls.length}|${state.live.map((l) => l.key).join()}` : ''
  const drawn = useRunMap(deptId, run, stamp), readMap = drawn.reload
  // from the first second of a run on its circle stays where it is while the plan is read for the first time
  const began = useRef(false)
  if (fresh) began.current = true
  const map = fresh || (began.current && works && !drawn.map && !drawn.error) ? NO_PLAN : drawn.map, error = fresh ? '' : drawn.error
  const { list: made } = useArtifacts(deptId, run, stamp)
  // the project's own row says which task can go on, and how the last one ended: it changes with the run
  useEffect(() => {
    if (state.status) onDept()
  }, [state.runId, state.status, state.outcome, onDept])
  // until the request that was taken begins, only that row says how it stands
  useEffect(() => {
    if (comes === null) return
    const beat = setInterval(onDept, HEARTBEAT_RUNNING_MS)
    return () => clearInterval(beat)
  }, [comes, onDept])

  const name = dept.name || deptId
  const nest = useMemo(() => {
    if (!map) return null
    const waits = new Set(state.paused?.workflow ? [state.paused.workflow] : [])
    return buildNest(map, name, { busy: new Set(state.live.map((l) => l.key)), asks: waits, live: state.status === 'running', quiet: state.quietS !== null })
  }, [map, name, state])
  const hands = useMemo(() => handsOf(state), [state])
  const standing = useMemo(() => {
    const s = standingOf({ state, chat, asks: asks.items, dept, name, nest, hands })
    const goes = isPlanned(nest) ? { h1: 'It goes on from where it stopped.', sub: 'The first builder is on its way.' } : given ? { h1: 'It goes on with your answer.', sub: 'The plan comes next.' } : { h1: 'It plans again.', sub: `It takes ${takenAlong(chat)} along.` }
    const words = coming && comes !== 'turn' && s.kind !== 'working' ? { word: 'Starting', ...goes } : comes && comingWords(comes, dept, recorded, held)
    return words ? { ...s, ...words, kind: 'working' as const, badge: 'wait' as const } : s
  }, [state, chat, asks.items, dept, name, nest, hands, coming, given, comes, recorded, held])

  const hasResult = isReady(state) || isSend(state)
  // a run that stopped after its work was judged: what it came to can be read, though it is not what the run opens on
  const judged = !hasResult && state.status !== 'running' && state.verdicts.length > 0
  const page = state.page !== '' || pageOf(made) !== null
  const tabs = useMemo((): RunTab[] => [...(hasResult ? (['result'] as const) : []), 'map', ...(judged ? (['result'] as const) : page && !hasResult ? (['page'] as const) : []), 'plan', 'files'], [hasResult, judged, page])
  const view = useMemo(() => readView(params, { tabs, docs: state.docsetFiles, wide }), [params, tabs, state.docsetFiles, wide])
  const tree = useRef(nest)
  tree.current = nest
  const goOn = useCallback(
    (answer = '', anew = false) => {
      setGiven(answer)
      expect(!anew && isPlanned(tree.current))
    },
    [expect],
  )
  const go = useCallback(
    (to: Partial<RunView>) => {
      const next = { ...view, ...to }, now = tree.current
      if (to.at === undefined && to.tab !== undefined && to.tab !== 'map') Object.assign(next, { at: '', through: false })
      else if (to.at === undefined && now && next.tab === 'map' && !next.through && to.of && (to.side === 'workflow' || to.side === 'agent')) {
        // the circles come to the workflow that opens at the right
        const place = around(now, enter(now, now.root, view.at), to.of)
        next.at = place === now.root ? '' : place.id
      }
      setParams((prev) => writeView(prev, next, wide), { replace: next.at === view.at && next.tab === view.tab })
    },
    [view, wide, setParams],
  )
  const [asked, setAsked] = useState<DraftSeed | null>(null)
  const ask = useCallback(
    (text: string) => {
      setAsked({ text }) // a new object each time: one ask, one fill
      go({ side: 'chat', of: '' })
    },
    [go],
  )
  const again = useCallback(() => {
    reload()
    readMap()
    onDept()
  }, [reload, readMap, onDept])

  const fade = useFade(view.tab)
  const silent = useSilence() !== 0
  const worked = useWorked(deptId, state.runId, standing.kind, works, useMinute(works && !silent))
  const value = useMemo(
    (): Run => ({ deptId, name, dept, run, state, chat, asks, archived: archived.archived, map, mapError: error, nest, hands, standing, made, view, go, setHeadline, ask, asked, reload: again, expect: goOn, answered: coming ? given : '' }),
    [deptId, name, dept, run, state, chat, asks, archived.archived, map, error, nest, hands, standing, made, view, go, ask, asked, again, goOn, coming, given],
  )

  if (read.status === 'loading' || read.status === 'error') return <NotThere read={read} onRetry={reload} />
  if (read.status === 'empty' && run)
    return (
      <Whole>
        <Nothing title="That saved run could not be found" text="It may have been removed.">
          <LinkButton to={teamRoute(deptId)}>Back to {name}</LinkButton>
        </Nothing>
      </Whole>
    )
  const begun = recorded || fresh
  const strip = view.tab !== 'result' && begun
  return (
    <RunContext.Provider value={value}>
      <div className="k-screen">
        <section className="k-pg" aria-label={name}>
          <RunBar tabs={tabs} off={!begun} />
          <ArchivedBanner archived={archived.archived} note={archived.note} />
          {begun ? (
            <>
              <Headline standing={standing} words={view.tab === 'map' || view.tab === 'result' ? words : null} usd={state.usd} worked={worked} since={goesOn(chat)} />
              {comes === 'turn' && <StartWaits asking={false} limit={held} />}
              {(view.tab !== 'map' || !nest || enter(nest, nest.root, view.at) !== nest.root) && <StopNote />}
              <motion.div animate={fade} className="run-body" data-tab={view.tab}>
                {fresh ? <MapView /> : view.tab === 'result' ? <ResultView /> : view.tab === 'page' ? <PageView /> : view.tab === 'plan' ? <PlanView /> : view.tab === 'files' ? <FilesView /> : <MapView />}
              </motion.div>
              {strip && <Strip live={works || fresh} />}
            </>
          ) : (
            <Idle />
          )}
        </section>
        {(begun || params.has('side') || BROKE.includes(dept.last_status ?? '')) && <RunSide />}
      </div>
    </RunContext.Provider>
  )
}
