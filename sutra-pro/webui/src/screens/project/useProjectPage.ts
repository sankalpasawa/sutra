import { useCallback, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import type { DraftSeed } from '../../components/chat/Composer'
import { useArchivedBanner } from '../../hooks/useArchivedBanner'
import type { ProjectData } from '../../hooks/useProjectDetail'
import { useTeamList } from '../../hooks/useTeamList'
import type { Run, RunView } from '../team/RunContext'
import { madeCount } from '../team/files/fileTree'
import { buildNest } from '../team/map/nest'
import type { Nest } from '../team/map/nest'
import { pageOf } from '../team/page/PageView'
import { writeView } from '../team/run/address'
import { eventsOf } from '../team/run/events'
import { handsOf } from '../team/run/hands'
import type { Hand } from '../team/run/hands'
import { standingOf } from '../team/run/standing'
import { useWide } from '../team/run/useWide'
import type { Project } from './ProjectContext'
import { asksOf } from './projectAsks'
import { newestFirst, ofTeam, projectEvents } from './projectEvents'
import { buildProjectNest, projectHands, split, stepNames, stepsOf, under, waitsOf } from './projectNest'
import type { TeamPart } from './projectNest'
import { projectStanding } from './projectStanding'
import { readProjectView } from './projectView'
import { useTeams } from './useTeams'
import type { TeamRead } from './useTeams'
import { wholeMap, wholeState } from './wholeRun'

const NO_ASKS = { items: [], reload: () => undefined }

/** The team's own tree, as its own page draws it. */
function nestOf({ state, map }: TeamRead, name: string): Nest | null {
  if (!map || !state) return null
  return buildNest(map, name, { busy: new Set(state.live.map((l) => l.key)), asks: new Set(state.paused?.workflow ? [state.paused.workflow] : []), live: state.status === 'running', quiet: state.quietS !== null })
}

/** What belongs to one step of what is kept for all of them, without the step in front. */
const handsIn = (hands: ReadonlyMap<string, Hand>, step: string): ReadonlyMap<string, Hand> =>
  new Map([...hands].flatMap(([id, h]) => (split(id).key === step ? [[split(id).id, h] as const] : [])))

/** Everything that the page of a project needs, from its own record and from those of its teams. */
export function useProjectPage(data: ProjectData, again: () => void): { project: Project; hasPage: boolean; words: { h1: string; sub: string } | null } {
  const { snapshot, audit, messages } = data, { id, title = '' } = snapshot.project
  const [params, setParams] = useSearchParams()
  const wide = useWide(), archived = useArchivedBanner().archived
  const list = useTeamList().teams
  const steps = useMemo(() => stepsOf(snapshot.nodes ?? []), [snapshot.nodes])
  const { byStep: teams, ready, failed: lost, reload: readTeams } = useTeams(steps)
  const [words, setHeadline] = useState<{ h1: string; sub: string } | null>(null)
  const [asked, setAsked] = useState<DraftSeed | null>(null)
  const [chatOf, setChat] = useState('')
  const name = title || 'A project'

  const names = useMemo(() => {
    const byDept = new Map(steps.map((n) => [n.dept_id, teams.get(n.id)?.dept.name] as const))
    return stepNames(steps, (dept) => byDept.get(dept) || list.find((t) => t.id === dept)?.name || '')
  }, [steps, teams, list])
  const asks = useMemo(() => asksOf(snapshot, teams), [snapshot, teams])
  const parts = useMemo(
    () => steps.map((node): TeamPart => {
      const team = teams.get(node.id), called = names.get(node.id) as string
      return { node, name: called, nest: team ? nestOf(team, called) : null, asks: asks.some((a) => a.step === node.id), waits: waitsOf(node, steps, names), lost: lost.includes(node.id) }
    }),
    [steps, teams, names, asks, lost],
  )
  const nest = useMemo(() => buildProjectNest(name, parts), [name, parts])
  const hands = useMemo(() => projectHands([...teams].flatMap(([key, t]) => (t.state ? [{ key, hands: handsOf(t.state) }] : []))), [teams])
  const standing = useMemo(() => projectStanding({ snapshot, steps, names, nest, teams, hands, asks, lost }), [snapshot, steps, names, nest, teams, hands, asks, lost])
  const events = useMemo(
    () => newestFirst([
      ...projectEvents(snapshot.project, audit, messages, names),
      ...[...teams].flatMap(([step, t]) => {
        const own = parts.find((p) => p.node.id === step)?.nest ?? null
        if (!t.state) return []
        return eventsOf({ state: t.state, chat: t.chat, nest: own, hands: handsIn(hands, step), part: true, dept: t.dept }).map((e) => (parts.length > 1 ? ofTeam(e, names.get(step) ?? '') : e)).map((e) => ({ ...e, key: under(step, e.key), flow: e.flow && (nest.byId.get(under(step, e.flow.id)) ?? null) }))
      }),
    ]),
    [snapshot.project, audit, messages, names, teams, parts, hands, nest],
  )

  const teamFiles = useMemo(
    () => new Map(parts.flatMap(({ node, nest: own }) => {
      const team = teams.get(node.id)
      return own && team?.state ? [[node.id, madeCount(own, team.made, team.state)] as const] : []
    })),
    [parts, teams],
  )
  const hasPage = [...teams.values()].some((t) => pageOf(t.made) !== null)
  const view = useMemo(() => readProjectView(params, { steps, hasPage, wide }), [params, steps, hasPage, wide])
  const go = useCallback(
    (to: Partial<RunView>) => {
      const next = { ...view, ...to }
      if (to.tab !== undefined && to.at === undefined) Object.assign(next, { at: '', through: false })
      setParams((prev) => writeView(prev, next, wide), { replace: next.at === view.at })
    },
    [view, wide, setParams],
  )
  const reload = useCallback(() => {
    again()
    readTeams()
  }, [again, readTeams])
  const ask = useCallback(
    (text: string, step = '') => {
      if (step) setChat(step)
      setAsked({ text })
      go({ side: 'chat', of: '' })
    },
    [go],
  )

  const project = useMemo((): Project => {
    const first = steps.find((n) => teams.has(n.id)), deptOf = new Map(steps.map((n) => [n.id, n.dept_id ?? '']))
    const state = wholeState(snapshot, steps, teams)
    const whole: Run = {
      deptId: first?.dept_id ?? '', name, dept: teams.get(first?.id ?? '')?.dept ?? {}, run: undefined, state, chat: [], asks: NO_ASKS, archived, map: wholeMap(id, teams, names), mapError: '', nest, hands, standing, made: null,
      view, go, setHeadline, ask, asked, reload, expect: reload, answered: '', events, teamFiles, worked: snapshot.minutes ? snapshot.minutes * 60 : null,
    }
    const runOf = (step: string): Run | null => {
      const t = teams.get(step), called = names.get(step)
      if (!t?.state || called === undefined) return null
      const own = parts.find((p) => p.node.id === step)?.nest ?? null, mine = handsIn(hands, step)
      const inside = (at: string): string => (split(at).key === step ? split(at).id : '')
      return {
        ...whole, deptId: deptOf.get(step) ?? '', name: called, dept: t.dept, run: t.run, state: t.state, chat: t.chat, map: t.map, nest: own, hands: mine, made: t.made, team: called, events: undefined, teamFiles: undefined, worked: undefined,
        standing: standingOf({ state: t.state, chat: t.chat, asks: [], dept: t.dept, name: called, nest: own, hands: mine }),
        view: { ...view, at: inside(view.at), of: inside(view.of), file: inside(view.file) },
        go: (to) =>
          go({
            ...to,
            // the whole of a team is its circle in the project
            ...(to.at !== undefined ? { at: under(step, to.at) || step } : {}),
            ...(to.of !== undefined ? { of: under(step, to.of) || (to.side === 'chat' || to.side === '' ? '' : step) } : {}),
            ...(to.file !== undefined ? { file: under(step, to.file) } : {}),
          }),
        ask: (text) => ask(text, step),
      }
    }
    return { id, name, snapshot, audit, messages, steps, names, parts, teams, ready, lost, asks, whole, runOf, chatOf, setChat, reload }
  }, [snapshot, steps, teams, name, archived, id, names, nest, hands, standing, view, go, ask, asked, reload, events, teamFiles, parts, audit, messages, ready, lost, asks, chatOf])
  return { project, hasPage, words }
}
