/** Team run: what the native team page (`/team/:deptId`) reads from the engine. One team (a department, id `web-design`)
 *  has one live run and any number of saved runs; this module is the wire for both.
 *
 *  Routes (all reads, no token; every one answers for `?dept=`, and for a saved run `&run=`):
 *    GET /api/departments/{id}                       sutra_app/orchestrator/api/departments.py -> DepartmentOut | 404 not_found
 *    GET /api/state?dept=&since=[&run=]              sutra_app/engine/api/state.py -> engine/views.py `state`: the run's snapshot
 *        (engine/j2.py `snapshot`): status, step, goal, paused, outcome, studio (engine/j2_studio.py `build`), chat[since:]
 *        and `total` (the chat rows the run holds). 404 {error:"no such run"} when the team has no run yet.
 *    GET /api/artifacts?dept=[&run=]                 engine/views.py -> engine/j2_artifacts.py `listing`: {deliverables, records}
 *
 *  The mappers keep what the server sent and invent nothing: a missing field is its empty value, never a sample. */
import { api } from './client'
import type { DepartmentWire } from './orgTeams'

const enc = encodeURIComponent
const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)
const str = (v: unknown): string => (typeof v === 'string' ? v : '')
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])

/* ---------------- the wire, mapped ---------------- */

/** One row of the run's chat (the part the page reads: who spoke, the words, and the flags the phase rules use). */
export interface ChatRow {
  id: string
  who: string
  text: string
  /** The Client Lead speaking to the owner (not an internal note). */
  toUser: boolean
  /** The message waits on the owner's answer. */
  pause: boolean
  /** What it asks about, in the engine's word ("info", "limit"); not there when it asks nothing. */
  asks?: string
  /** The clock time it was written ("14:02:40"), '' when the row has none. */
  t: string
}

export interface PausedAsk {
  kind: string
  msg: string
  label: string
  questions: string[]
  /** The workflow that waits for the answer ("W-6"), '' when the question is about the whole run. */
  workflow: string
}

/** One agent working now (state.live: {function-or-workflow-id: {call, since, step, tool, tools}}, no text). */
export interface LiveAgent {
  key: string
  since: number
  step: number
  tool: string
}

/** One finished model call of the run (call_log). `fn` is a function ("audit") or the workflow that its builder worked on ("W-4"). */
export interface CallRow {
  id: number
  fn: string
  step: number
  /** The clock time it ended. */
  t: string
  /** The moment it ended (Unix seconds), for a call that an earlier run made and this one took over: its clock time belongs to another day. */
  at: number | null
  seconds: number
  usd: number
}

/** How one thing came out: `remark` is met with something said about it, `unchecked` could not be checked, which is no fault that was found. */
export type Judged = 'passed' | 'remark' | 'unchecked' | 'wrong'
/** The Reviewer's own word and flag as one of the four, the way the server reads them (`point_state`, sutra_app/orchestrator/run_tries.py). */
export function judgedAs(verdict: string, pass: unknown): Judged {
  if (verdict === 'PASS_WITH_WARNING') return 'remark'
  if (verdict === 'BLOCKED_BY_EVIDENCE' || verdict === 'TO_BE_CONFIRMED') return 'unchecked'
  return verdict === 'PASS' || pass === true ? 'passed' : 'wrong'
}

/** What the last check of the run said about one thing that you asked for. */
export interface Verdict {
  text: string
  met: boolean
  how: Judged
  /** How it was proved, or what is missing, in the Reviewer's words. */
  note: string
}

export interface DocFile {
  md: string
  label: string
  kind: string
}

/** The one word for a live run that has nothing under way (D611): every page that would say "Working" for such a run says this instead. */
export const WAITING_WORD = 'Waiting'

export interface TeamState {
  /** running | waiting | idle | saved ... as the engine says it. */
  status: string
  step: number
  /** The saved run's name when the page shows a saved run, else ''. */
  saved: string
  /** The page type the run builds (`page` of the snapshot: its output, else one of its stages), '' when it builds no page. */
  page: string
  doc: boolean
  docsetFiles: DocFile[]
  files: string[]
  versions: number
  outcome: string
  error: string
  paused: PausedAsk | null
  partsDone: number
  partsTotal: number
  live: LiveAgent[]
  /** How many chat rows the run holds (`total`): what the page's own copy must add up to. */
  total: number
  /** The Decide for me switch as the engine holds it (`decide_for_me`): the team answers its own questions. */
  decideForMe: boolean
  /** Seconds a live, running run has had nothing active (`quiet.seconds`, D611: nobody thinking, no part under way, no model call, nothing new published for the declared silent time, `config.silent_after_s`); null while anything is active. */
  quietS: number | null
  /** D744 (R-95): files this run saved in the project folder that were changed there since (`folder_changed`), else null. */
  folderChanged: { folder: string; files: string[] } | null
  /** The run's id; it says when the run began ("j2-20260512-140200"). */
  runId: string
  /** Dollars used and allowed; null for a run that does not count in dollars. `unpriced`: the calls that came without a price, where somebody counts them. */
  usd: { used: number; limit: number | null; unpriced?: number } | null
  calls: CallRow[]
  /** What the run is for, in a sentence or two, as the Chief of Staff wrote it down; '' before that. */
  goal: string
  /** What you asked for, each in one line, as the Chief of Staff wrote it down. */
  wanted: string[]
  /** The newest check of the whole run against what you asked for; empty before the first one. */
  verdicts: Verdict[]
  /** What came out of every check of the whole, the oldest first: how many things it looked at, and how many of them were not met. */
  audits: Array<{ open: number; of: number }>
  /** How many of them each review did not let pass, by the round of the plan that it looked at. */
  sentBack: ReadonlyMap<number, number>
}

export function mapChatRow(raw: unknown): ChatRow | null {
  if (!isObj(raw)) return null
  return {
    id: raw.id === null || raw.id === undefined ? '' : String(raw.id),
    who: str(raw.who),
    text: str(raw.text),
    toUser: raw.to_user === true,
    pause: !!raw.pause,
    ...(str(raw.pause) && { asks: str(raw.pause) }),
    t: str(raw.t),
  }
}

/** What an agent does now, in the engine's words; the tools it has through a server carry a name for machines ("mcp__page__run_command"). */
const toolWords = (tool: string): string => tool.replace(/\bmcp__\w+?__(\w+)/g, (_, name: string) => name.replace(/_/g, ' '))

function mapPaused(raw: unknown): PausedAsk | null {
  if (!isObj(raw)) return null
  return {
    kind: str(raw.kind),
    msg: raw.msg === null || raw.msg === undefined ? '' : String(raw.msg),
    label: str(raw.label),
    questions: list(raw.questions)
      .map((q) => (isObj(q) ? str(q.question) : str(q)))
      .filter(Boolean),
    workflow: str(raw.workflow),
  }
}

const mapCalls = (raw: unknown): CallRow[] =>
  list(raw).flatMap((c) => (isObj(c) && str(c.fn) ? [{ id: num(c.id), fn: str(c.fn), step: num(c.step), t: str(c.t), at: Date.parse(str(c.at)) / 1000 || null, seconds: num(c.seconds), usd: num(c.usd) }] : []))

/** The rows of the newest audit, one for each thing that was asked for. */
const mapVerdicts = (raw: unknown): Verdict[] => {
  const last = list(raw).filter(isObj).pop()
  return list(last?.results).flatMap((r) => {
    if (!isObj(r) || !str(r.criterion)) return []
    const how = judgedAs(str(r.verdict), r.pass)
    return [{ text: str(r.criterion), met: how === 'passed' || how === 'remark', how, note: str(r.note) }]
  })
}

const came = (all: readonly Verdict[]): { open: number; of: number } => ({ open: all.filter((v) => !v.met).length, of: all.length })

const mapSentBack = (raw: unknown): ReadonlyMap<number, number> => new Map(list(raw).flatMap((a) => (isObj(a) && typeof a.cycle === 'number' ? [[a.cycle, list(a.results).filter((r) => isObj(r) && r.pass === false).length] as const] : [])))

function mapDocFile(raw: unknown): DocFile | null {
  if (!isObj(raw) || !str(raw.md)) return null
  return { md: str(raw.md), label: str(raw.label), kind: str(raw.kind) }
}

/** The state of one run, as the page reads it. Pure. */
export function mapTeamState(raw: unknown): TeamState {
  const r = isObj(raw) ? raw : {}
  const studio = isObj(r.studio) ? r.studio : {}
  const goal = isObj(r.goal) ? r.goal : {}
  const live = isObj(r.live) ? r.live : {}
  return {
    status: str(r.status),
    step: num(r.step),
    saved: str(r.saved),
    page: str(r.page),
    doc: !!r.doc,
    docsetFiles: list(r.docset_files).map(mapDocFile).filter((d): d is DocFile => d !== null),
    files: list(r.files).map(str).filter(Boolean),
    versions: num(r.versions),
    outcome: str(r.outcome),
    error: str(r.error),
    paused: mapPaused(r.paused),
    partsDone: num(studio.done),
    partsTotal: num(studio.total),
    // nobody is at work in a run that does not run: what an agent was at when it stopped stays in the record
    live: (r.status === 'running' ? Object.entries(live) : [])
      .map(([key, e]) => ({ key, since: isObj(e) ? num(e.since) : 0, step: isObj(e) ? num(e.step) : 0, tool: isObj(e) ? toolWords(str(e.tool)) : '' }))
      .sort((a, b) => a.since - b.since),
    total: num(r.total),
    decideForMe: r.decide_for_me === true,
    folderChanged: isObj(r.folder_changed) && list(r.folder_changed.files).length > 0
      ? { folder: str(r.folder_changed.folder), files: list(r.folder_changed.files).map(str).filter(Boolean) }
      : null,
    quietS: isObj(r.quiet) && typeof r.quiet.seconds === 'number' && r.quiet.seconds >= 0 ? r.quiet.seconds : null, // the server sends `quiet` only while nothing is active: a number is the fact, and 0 is one (a sub-second silent time)
    runId: str(r.run_id) || str(r.saved),
    usd: isObj(r.usd) && typeof r.usd.used === 'number' ? { used: r.usd.used, limit: typeof r.usd.limit === 'number' && r.usd.limit > 0 ? r.usd.limit : null } : null,
    calls: mapCalls(r.call_log),
    goal: str(goal.statement),
    wanted: list(goal.done_when).map(str).filter(Boolean),
    verdicts: mapVerdicts(r.audits),
    audits: list(r.audits).flatMap((a) => (isObj(a) ? [came(mapVerdicts([a]))] : [])),
    sentBack: mapSentBack(r.audits),
  }
}

/** What GET /api/state answered: the state, and the chat rows it carried (the `since` slice). */
export interface StateRead {
  state: TeamState
  rows: ChatRow[]
}

export function mapStateRead(raw: unknown): StateRead {
  const r = isObj(raw) ? raw : {}
  return { state: mapTeamState(r), rows: list(r.chat).map(mapChatRow).filter((c): c is ChatRow => c !== null) }
}

/* ---------------- artifacts and records ---------------- */

/** One deliverable of the run (j2_artifacts.listing): a page, a document, an image, data... */
export interface Deliverable {
  name: string
  label: string
  /** page | doc | image | data | ... */
  form: string
  file: string
  version: number | null
}

export interface ArtifactList {
  deliverables: Deliverable[]
  /** The run's records (screenshots, checks, the team's notes): shown as one count. */
  records: number
}

export function mapArtifacts(raw: unknown): ArtifactList {
  const r = isObj(raw) ? raw : {}
  // each file once: a run on Windows names some of its files a second time, with that computer's own separators
  const seen = new Set<string>()
  const deliverables = list(r.deliverables).flatMap((d): Deliverable[] => {
    const file = isObj(d) ? str(d.file).replaceAll('\\', '/') : ''
    if (!isObj(d) || !str(d.name) || (file && seen.has(file))) return []
    seen.add(file)
    return [{ name: str(d.name), label: str(d.label) || str(d.name), form: str(d.form), file, version: typeof d.version === 'number' ? d.version : null }]
  })
  return { deliverables, records: list(r.records).length }
}

/** One question of the run's board (board/1): who asked whom, and what came back (D890). */
export interface BoardQuestion {
  id: string
  askedBy: string
  to: string
  question: string
  /** '' while nobody has answered. */
  answer: string
  answeredBy: string
  /** `answered`, `refused`, `unanswered`, `routed to Identity`, `open`: the engine's own words. */
  status: string
}

export const boardQuestions = (raw: unknown): BoardQuestion[] =>
  list(raw).flatMap((e): BoardQuestion[] =>
    isObj(e) && str(e.id) && str(e.question)
      ? [{ id: str(e.id), askedBy: str(e.asked_by), to: str(e.to), question: str(e.question), answer: str(e.answer), answeredBy: str(e.answered_by), status: str(e.status) }]
      : [],
  )

/* ---------------- reads ---------------- */

const withRun = (run?: string): string => (run ? `&run=${enc(run)}` : '')

/** GET /api/departments/{id}: the team's own row; an unknown team is an ApiError with status 404. */
export async function fetchDepartment(dept: string): Promise<DepartmentWire> {
  const raw = await api.get<unknown>(`/api/departments/${enc(dept)}`)
  return isObj(raw) ? (raw as DepartmentWire) : {}
}

/** GET /api/state?dept=&since=[&run=]: the run's state and the chat rows after the first `since`. An ApiError with status 404 means
 *  the team has no run (or, with `run`, no such saved run). */
export async function fetchTeamState(dept: string, since: number, run?: string): Promise<StateRead> {
  return mapStateRead(await api.get<unknown>(`/api/state?dept=${enc(dept)}&since=${since}${withRun(run)}`))
}

/** The download link of a document the run wrote (`/file/<md>?dept=[&run=]`, engine/api/files.py): a file, not a page of the old app. */
export const fileHref = (dept: string, md: string, run?: string): string =>
  `/file/${md.split('/').map(enc).join('/')}?dept=${enc(dept)}${withRun(run)}`

/** GET /api/artifacts?dept=[&run=]. */
export async function fetchArtifacts(dept: string, run?: string): Promise<ArtifactList> {
  return mapArtifacts(await api.get<unknown>(`/api/artifacts?dept=${enc(dept)}${withRun(run)}`))
}

/** GET /api/board?dept=[&run=]: every question of the run, in the order asked: the live board while it runs, else its board.json. */
export async function fetchBoard(dept: string, run?: string): Promise<BoardQuestion[]> {
  const raw = await api.get<unknown>(`/api/board?dept=${enc(dept)}${withRun(run)}`)
  return boardQuestions(isObj(raw) ? raw.entries : null)
}
