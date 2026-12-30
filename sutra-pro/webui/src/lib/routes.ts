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

/** `prj_` plus 12 lowercase hex digits: an orchestrator project (a multi-team plan). */
const PLAN_ID_RE = /^prj_[0-9a-f]{12}$/

export const isPlanId = (id: unknown): id is string => typeof id === 'string' && PLAN_ID_RE.test(id)
/** DEPT_ID_RE of engine/spec.py: a department id (a team). Plan ids contain `_`, which a team id never does. */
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

/** The five functions of the engine: their agents can be opened beside a run. */
export type TeamAgent = 'identity' | 'adaptation' | 'priority' | 'coordination' | 'audit'
/** The views of a run (screens/team/RunContext). Result and Page are there only when the run has one. */
export type TeamTab = 'result' | 'map' | 'page' | 'plan' | 'files'

export interface TeamRouteOpts {
  /** One agent of the run at its right: the short form of `side: 'agent', of: agent`. */
  agent?: TeamAgent | string
  run?: string
  tab?: TeamTab
  /** On the Files tab, the run file to open (`file=digest.py`: its path in the run or its bare name). */
  file?: string
  /** What stands at the right of the run, and what it is about (`side=workflow&of=W-4`: that workflow). */
  side?: string
  of?: string
}

/** `/team/:deptId` — the native team page. */
export function teamRoute(id: string, o: TeamRouteOpts = {}): string {
  return `/team/${encodeURIComponent(id)}${query({ file: o.file, of: o.agent || o.of, run: o.run, side: o.agent ? 'agent' : o.side, tab: o.tab })}`
}

/** The views of a project of several teams. Page is there only when one of them has made a page; `result` is what the teams made: the page, else the files. */
export type ProjectTab = 'map' | 'page' | 'plan' | 'files' | 'result'

export interface ProjectRouteOpts {
  tab?: ProjectTab
  /** The team to look at: its circle, its page, its part of the plan, or its files. */
  team?: string
}

/** `/project/:prjId` — a multi-team plan (plan ids only), on a tab and, there, at a team. */
export function projectRoute(prj: string, o: ProjectRouteOpts = {}): string {
  return `/project/${encodeURIComponent(prj)}${query({ tab: o.tab, team: o.team })}`
}

/** A line of Attention in its address (`/attention?open=<key>`): a question by its message, a run by its task. */
export const askKey = (messageId: number): string => `q${messageId}`
export const taskKey = (taskId: string): string => `t${taskId}`

export type LibraryTab = 'templates' | 'skills' | 'artifacts'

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

/** `/vault`: a note, by its path, and the picture of all notes and how they lead to each other. */
export function vaultRoute(o: { note?: string; view?: 'links' } = {}): string {
  return `/vault${query({ note: o.note, view: o.view })}`
}

/** The Agent Org as circles, as a list, and what changed in it. */
export type OrgView = 'map' | 'list' | 'changes'
export interface AgentOrgRouteOpts {
  view?: OrgView
  /** A team, or one of its five functions: `web-design`, `web-design.adaptation`. */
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

/** `/team/:deptId/knows`: what every request of a project begins with: its files, its rules, what it remembers. `project`: the project of several teams
 *  that it was opened from, and leads back to. */
export const knowsRoute = (id: string, project?: string): string => `/team/${encodeURIComponent(id)}/knows${query({ project })}`

/** The views of a run's report. */
export const REPORT_TABS = ['summary', 'work', 'time', 'agents', 'compare', 'record'] as const
export type ReportTab = (typeof REPORT_TABS)[number]

/** The report of one run, by its task (`tsk_...`): time, money and faults. `beside` is the run it is compared with. Without a task, all reports. */
export const reportRoute = (task?: string | null, tab: ReportTab = 'summary', beside?: string): string => `/settings/diagnostics${query({ run: task, tab: tab === 'summary' ? undefined : tab, with: beside })}`

/** Where to open a thing that can be a plan, a team, or both: a plan id wins (it is the more specific page), then a
 *  team id; '/' when neither is a valid id. */
export function routeOfRef(ref: { projectId?: string | null; deptId?: string | null }): string {
  if (isPlanId(ref.projectId)) return projectRoute(ref.projectId)
  if (isTeamId(ref.deptId)) return teamRoute(ref.deptId)
  return '/'
}
