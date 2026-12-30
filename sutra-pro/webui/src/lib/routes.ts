/** routes.ts — the ONE place that builds an in-app route. No screen hand-builds `/project/`, `/team/`, `/d/`, `/p/`
 *  or `?view=`; it calls a builder here and hands the string to React Router (`<Link to>` / `navigate`). The app
 *  uses a HashRouter, so the browser URL is `/webui/#<route>`; these strings are the router's side of the hash.
 *
 *  Vocabulary: a PROJECT in the owner's words is a TEAM (a department, id `web-design`, page `/team/:deptId`);
 *  a multi-team PLAN is an orchestrator project (id `prj_<12 hex>`, page `/project/:id`). The two id shapes never
 *  mix: `GET /api/projects/<teamId>` is a 404. `routeOfRef` decides by id shape.
 *
 *  Pure (no React). Builders do not validate, they encode: an unknown or invalid id is the caller's job
 *  (`isPlanId` / `isTeamId`). Query keys are alphabetical and empty or undefined params are left out, so one target is
 *  always one string. */
import { DEPT_ID_RE } from '../api/teams'
import type { LibraryTab } from '../screens/library/libraryParams'

/** `prj_` plus 12 lowercase hex digits: an orchestrator project (a multi-team plan). */
const PLAN_ID_RE = /^prj_[0-9a-f]{12}$/

export const isPlanId = (id: unknown): id is string => typeof id === 'string' && PLAN_ID_RE.test(id)
/** engine/spec.py:36 — a department id (a team). Plan ids contain `_`, which a team id never does. */
export const isTeamId = (id: unknown): id is string => typeof id === 'string' && DEPT_ID_RE.test(id)

type Param = string | number | null | undefined

/** `?a=1&b=2` with empty values left out; '' when nothing is left. Every builder lists its keys in alphabetical order
 *  (the tests pin the exact strings), so one target is always one string. */
function query(params: Record<string, Param>): string {
  const parts = Object.keys(params)
    .filter((k) => params[k] !== undefined && params[k] !== null && String(params[k]) !== '')
    .map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(String(params[k]))}`)
  return parts.length ? `?${parts.join('&')}` : ''
}

/** The agent panels a team page can open (`?agent=`): the five engine roles and the five named helpers. */
export type TeamAgent = 'identity' | 'adaptation' | 'priority' | 'coordination' | 'audit' | 'asha' | 'mira' | 'kabir' | 'dev' | 'nora'
/** The centre tabs of a team page: the Page tab (a team that builds a page), the four that are always there (Map, D682, beside How it was made), the run's Digest, and one tab per design document (`doc-prd`, `doc-hld`). */
export type TeamTab = 'page' | 'result' | 'files' | 'how' | 'map' | 'digest' | `doc-${string}`

export interface TeamRouteOpts {
  agent?: TeamAgent | string
  run?: string
  tab?: TeamTab
  /** Opens Asha's chat on the team page (`chat=1`). */
  chat?: boolean
  /** On the Files tab, the run file to open (`file=digest.py`: its path in the run or its bare name). */
  file?: string
  /** What stands at the right of the run, and what it is about (`side=workflow&of=W-4`: that workflow). */
  side?: string
  of?: string
}

/** `/team/:deptId` — the native team page. */
export function teamRoute(id: string, o: TeamRouteOpts = {}): string {
  return `/team/${encodeURIComponent(id)}${query({ agent: o.agent, chat: o.chat ? '1' : undefined, file: o.file, of: o.of, run: o.run, side: o.side, tab: o.tab })}`
}

/** The tabs of a plan's page: the work, the Page tab (only when a team of the plan has made a page), the Result, the Files and how it was made. */
export type ProjectTab = 'work' | 'page' | 'result' | 'files' | 'how'

export interface ProjectRouteOpts {
  tab?: ProjectTab
  /** The team whose page the Page tab shows, when the plan has more than one that made a page. */
  team?: string
}

/** `/project/:prjId` — a multi-team plan (plan ids only), on a tab and, for the Page tab, a team. */
export function projectRoute(prj: string, o: ProjectRouteOpts = {}): string {
  return `/project/${encodeURIComponent(prj)}${query({ tab: o.tab, team: o.team })}`
}

/** The query of a plan page's address as the page itself writes it when a tab or a team is picked (the path stays where it is): the very string
 *  `projectRoute` ends with. */
export function projectParams(o: ProjectRouteOpts = {}): URLSearchParams {
  return new URLSearchParams(query({ tab: o.tab, team: o.team }))
}

export interface LibraryRouteOpts {
  /** The tab the Library opens on; none is the Templates tab. */
  tab?: LibraryTab
  /** The template or skill to show and select on the Templates or Skills tab, as the Library writes it (`libraryEntry`: `name@version`). */
  entry?: string
  /** D805: which template of that name, when two share it (`library/<artifact>/<section>/<slug>`, the card's `family`). */
  family?: string
}

/** `/library?<params>`: a Library address the Library writes itself (its own key order, `libraryParams`), e.g. a card's link that keeps the search. */
export function libraryAddress(params: URLSearchParams): string {
  const q = params.toString()
  return `/library${q ? `?${q}` : ''}`
}

/** `/library` — the Library on a tab, with an entry opened on it. */
export function libraryRoute(o: LibraryRouteOpts = {}): string {
  return `/library${query({ entry: o.entry, family: o.family, tab: o.tab })}`
}

export interface AgentOrgRouteOpts {
  view?: 'workflow' | 'chart'
  /** A graph node id, e.g. `web-design.adaptation`. */
  node?: string
  /** A change-log sequence number. */
  change?: number | string
}

/** `/agent-org` with an optional view, selected node and change. */
export function agentOrgRoute(o: AgentOrgRouteOpts = {}): string {
  return `/agent-org${query({ change: o.change, node: o.node, view: o.view })}`
}

/** `/raw`: what was said, word for word, of a team, one of its runs and one of its agents (a function's key or a workflow's id). */
export function rawRoute(o: { team: string; run?: string | null; fn?: string | null }): string {
  return `/raw${query({ fn: o.fn, run: o.run, team: o.team })}`
}

/** `/team/:deptId/knows`: what every request of a project begins with: its files, its rules, what it remembers. */
export const knowsRoute = (id: string): string => `/team/${encodeURIComponent(id)}/knows`

/** The report of one run, by its task (`tsk_...`): time, money and faults. Without a task, all reports. */
export const reportRoute = (task?: string | null): string => `/settings/diagnostics${query({ run: task, view: task ? 'summary' : undefined })}`

/** Where to open a thing that can be a plan, a team, or both: a plan id wins (it is the more specific page), then a
 *  team id; '/' when neither is a valid id. */
export function routeOfRef(ref: { projectId?: string | null; deptId?: string | null }): string {
  if (isPlanId(ref.projectId)) return projectRoute(ref.projectId)
  if (isTeamId(ref.deptId)) return teamRoute(ref.deptId)
  return '/'
}
