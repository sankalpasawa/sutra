/** One run for the tests of its right column, its menu and its questions: the page's shared reading (screens/team/RunContext), filled the way
 *  screens/TeamScreen fills it, from a state as the server sends it. Test-only: never import this from production source. */
import { useMemo, useState } from 'react'
import type { ReactElement, ReactNode } from 'react'
import { render } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { vi } from 'vitest'
import type { NeedsYouItem } from '../api/attention'
import type { MapFile, MapWorkflow, RunMap } from '../api/runMap'
import { mapChatRow, mapTeamState } from '../api/teamRun'
import type { ArtifactList, ChatRow } from '../api/teamRun'
import type { DraftSeed } from '../components/chat/Composer'
import { RunContext } from '../screens/team/RunContext'
import type { Run, RunView } from '../screens/team/RunContext'
import { buildNest } from '../screens/team/map/nest'
import { handsOf } from '../screens/team/run/hands'
import { standingOf } from '../screens/team/run/standing'
import fixture from './fixtures/teamState.web-design.json'

export const TEAM = 'web-design'
export const TASK = 'tsk_0123456789ab'
/** The run of the fixture began at 09:00:00 on 1 December 2026, by the clock of this computer. */
export const T0 = new Date(2026, 11, 1, 9, 0, 0).getTime() / 1000
/** The id of a run that began at that moment (Unix seconds): the engine writes it in UTC, and the rows of the run by the clock of the computer. */
export const runAt = (seconds: number, tail = '0001'): string => `j2-${new Date(seconds * 1000).toISOString().slice(0, 19).replace(/[-:]/g, '').replace('T', '-')}-${tail}`

export const file = (path: string): MapFile => ({ path, size: 10, t: '' })
export const flow = (id: string, over: Partial<MapWorkflow> = {}): MapWorkflow => ({
  id, name: `Name of ${id}`, status: 'done', box: '', atoms: 'closed', checks: { passed: 3, run: 3 }, reads: [], out: [], purpose: '', covers: [], method: '', stage: 'build', cycle: 1, later: '', revises: '', plans: [], files: [], given: [], ...over,
})
/** One finished call of a builder or a function: it ended at `t` after `seconds`. */
export const call = (id: number, fn: string, t: string, seconds: number, usd = 0): object => ({ id, fn, step: 6, t, seconds, usd })
/** Who is at work now: {W-2: since when (Unix seconds)}. */
export const live = (who: Record<string, number>, tool = ''): object => Object.fromEntries(Object.entries(who).map(([key, since]) => [key, { call: 1, since, step: 6, tool, tools: 1 }]))
export const said = (id: number, who: string, text: string, t = '09:00:05', to_user = who !== 'user'): ChatRow => mapChatRow({ id, who, text, t, to_user })!
/** An open question of the team, as the page has read it from `GET /api/needs-you`. */
export const ask = (over: Partial<NeedsYouItem> = {}): NeedsYouItem => ({
  messageId: 41, sessionId: 'cs_ask000000001', kind: 'question', deptId: TEAM, deptName: 'sutra-pulse', text: 'Which colour should the site lean on?', options: ['Blue (recommended)', 'Green'], askedAt: '2026-12-01T09:00:00Z', waitingS: 120, stale: false, changeId: null, ...over,
})

export interface Given {
  /** The parts of the state that differ from the fixture (a run at work with nothing in it), as the server writes them. */
  state?: Record<string, unknown>
  chat?: ChatRow[]
  asks?: NeedsYouItem[]
  /** The answer that was just given. */
  answered?: string
  /** null: the map is still read; with `mapError` it could not be. */
  flows?: MapWorkflow[] | null
  mapError?: string
  /** A saved run's id. */
  run?: string
  archived?: boolean
  made?: ArtifactList | null
  dept?: Partial<Run['dept']>
  view?: Partial<RunView>
}

const NO_MAP: Omit<RunMap, 'workflows'> = { run: '', live: true, state: '', stateStatus: '', checks: { passed: 0, run: 0 }, nodes: [], edges: [], groups: [], notRecorded: [] }

export interface Mounted {
  /** What the address would say now. */
  view: () => RunView
  /** Every change of the address that was asked for. */
  went: Array<Partial<RunView>>
  reload: ReturnType<typeof vi.fn>
  expect: ReturnType<typeof vi.fn>
  asksReload: ReturnType<typeof vi.fn>
  /** What a tab put in the place of the headline. */
  setHeadline: ReturnType<typeof vi.fn>
  /** The same run, a moment later. */
  now: (over: Given) => void
  /** Where the router stands: another page, when something led there. */
  path: () => string
}

/** Draws `ui` in the page of a run. The changes of its address are kept here instead of in the browser's. */
export function mountRun(ui: ReactNode, given: Given = {}): Mounted {
  const m = { went: [] as Array<Partial<RunView>>, reload: vi.fn(), expect: vi.fn(), asksReload: vi.fn(), setHeadline: vi.fn() }
  let view: RunView = { tab: 'map', at: '', through: false, side: 'chat', of: '', file: '' }
  let path = ''
  function Page({ g }: { g: Given }): ReactElement {
    const [now, setNow] = useState<RunView>({ tab: 'map', at: '', through: false, side: 'chat', of: '', file: '', ...given.view })
    const [asked, setAsked] = useState<DraftSeed | null>(null)
    view = now
    const l = useLocation()
    path = l.pathname + l.search
    const run = useMemo((): Run => {
      const state = mapTeamState({ ...fixture, run_id: runAt(T0), ...(g.run ? { saved: g.run, run_id: g.run, status: 'saved' } : {}), ...g.state })
      const chat = g.chat ?? []
      const dept = { id: TEAM, name: 'sutra-pulse', session_id: 'cs_27a6fc733411', live_task_id: TASK, ...g.dept } as Run['dept']
      const name = dept.name || TEAM
      const asks = g.asks ?? []
      const map = g.flows === null ? null : { ...NO_MAP, state: state.outcome, workflows: g.flows ?? [] }
      const nest = map && buildNest(map, name, { busy: new Set(state.live.map((x) => x.key)), asks: new Set(state.paused?.workflow ? [state.paused.workflow] : []), live: state.status === 'running' })
      const hands = handsOf(state)
      const go = (to: Partial<RunView>): void => {
        m.went.push(to)
        setNow((v) => ({ ...v, ...to }))
      }
      return {
        deptId: TEAM, name, dept, run: g.run, state, chat, asks: { items: asks, reload: m.asksReload }, archived: g.archived ?? false,
        map, mapError: g.mapError ?? '', nest, hands, standing: standingOf({ state, chat, asks, dept, name, nest, hands }), made: g.made ?? null,
        view: now, go, setHeadline: m.setHeadline, asked, reload: m.reload, expect: m.expect, answered: g.answered ?? '',
        ask: (text) => {
          setAsked({ text })
          go({ side: 'chat', of: '' })
        },
      }
    }, [g, now, asked])
    return <RunContext.Provider value={run}>{ui}</RunContext.Provider>
  }
  const page = (g: Given): ReactElement => (
    <MemoryRouter initialEntries={[`/team/${TEAM}`]}>
      <Page g={g} />
    </MemoryRouter>
  )
  const drawn = render(page(given))
  let last = given
  return { ...m, view: () => view, path: () => path, now: (over) => drawn.rerender(page((last = { ...last, ...over }))) }
}
