/** Team run: what the native team page (`/team/:deptId`) reads from the engine. One team (a department, id `web-design`)
 *  has one live run and any number of saved runs; this module is the wire for both.
 *
 *  Routes (all reads, no token; every one answers for `?dept=`, and for a saved run `&run=`):
 *    GET /api/departments/{id}                       sutra_app/orchestrator/api/departments.py -> DepartmentOut | 404 not_found
 *    GET /api/state?dept=&since=[&run=]              sutra_app/engine/api/state.py -> engine/views.py:342 `state`: the run's snapshot
 *        (engine/j2.py:4944 `snapshot`): status, step, goal, paused, outcome, studio (engine/j2_studio.py `build`), chat[since:]
 *        and `total` (the chat rows the run holds). 404 {error:"no such run"} when the team has no run yet.
 *    GET /api/artifacts?dept=[&run=]                 engine/views.py:680 -> engine/j2_artifacts.py:222 `listing`: {deliverables, records}
 *    GET /api/record?dept=&sec=|&art=[&run=]         engine/views.py:776 -> j2_studio.record / deliverable_record; 404 {error:"no such part"}
 *
 *  The mappers keep what the server sent and invent nothing: a missing field is its empty value, never a sample. */
import { api } from './client'
import type { DepartmentWire } from './orgTeams'

const enc = encodeURIComponent
const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)
const str = (v: unknown): string => (typeof v === 'string' ? v : '')
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])

/* ---------------- the five people ---------------- */

export type PersonKey = 'asha' | 'mira' | 'kabir' | 'dev' | 'nora'
export const PERSON_KEYS: readonly PersonKey[] = ['asha', 'mira', 'kabir', 'dev', 'nora']
export const isPersonKey = (v: unknown): v is PersonKey => typeof v === 'string' && (PERSON_KEYS as readonly string[]).includes(v)

/* ---------------- the wire, mapped ---------------- */

/** One part of the plan (j2_studio.parts): one per section of the output. `st`: doing, done, ask, bad, fix (a fix is coming), next. */
export type PartState = 'doing' | 'done' | 'ask' | 'bad' | 'fix' | 'next'
const PART_STATES: readonly string[] = ['doing', 'done', 'ask', 'bad', 'fix', 'next']

export interface StudioPart {
  sec: string
  name: string
  /** The document it belongs to (prd, hld, lld, site, ...), '' when none. */
  doc: string
  kind: string
  person: PersonKey
  st: PartState
  fixing: boolean
  fixes: number
  workflows: string[]
  /** Done and not flagged by code: the one boolean the server decides "finished" with (`settled`, D614), so a flag added there needs no edit here. Absent in an older run: `isSettled` then reads the two flags below. */
  settled?: boolean
  /** Built (the engine's status stays done) but waiting for its real run on the Requester's own files: no passing real run yet (`awaiting_real_run`, D597). Absent in an older run. */
  awaitingRealRun?: boolean
  /** Built, but its last checks did not pass (`checks_failed`, D598): the engine's status stays done. Absent in an older run. */
  checksFailed?: boolean
}

/** One line of the team stream (j2_studio.stream): a person (`who`) or a backstage role, and what they did. */
export interface StreamLine {
  id: string
  t: string
  who: PersonKey | ''
  role: string
  text: string
  /** False on the line of a build that is not a clean finish (its checks failed, or it waits for its real run): no tick beside it (`settled`, D614). */
  settled: boolean
}

/** One row of the run's chat (the part the page reads: who spoke, the words, and the flags the phase rules use). */
export interface ChatRow {
  id: string
  who: string
  text: string
  /** The Client Lead speaking to the owner (not an internal note). */
  toUser: boolean
  /** The message waits on the owner's answer. */
  pause: boolean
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
  seconds: number
  usd: number
}

/** What the last check of the run said about one thing that you asked for. */
export interface Verdict {
  text: string
  met: boolean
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
  siteName: string
  outputLabel: string
  /** The page type the run builds (`page` of the snapshot: its output, else one of its stages), '' when it builds no page. */
  page: string
  docset: string[]
  doc: boolean
  docsetFiles: DocFile[]
  files: string[]
  versions: number
  outcome: string
  error: string
  paused: PausedAsk | null
  parts: StudioPart[]
  stream: StreamLine[]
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
  /** Dollars used and allowed; null for a run that does not count in dollars. */
  usd: { used: number; limit: number | null } | null
  calls: CallRow[]
  /** What you asked for, as the Chief of Staff wrote it down. */
  wanted: string[]
  /** The newest check of the whole run against what you asked for; empty before the first one. */
  verdicts: Verdict[]
}

export function mapPart(raw: unknown): StudioPart | null {
  if (!isObj(raw) || !str(raw.sec)) return null
  const st = str(raw.st)
  return {
    sec: str(raw.sec),
    name: str(raw.name) || 'A part',
    doc: str(raw.doc),
    kind: str(raw.kind),
    person: isPersonKey(raw.person) ? raw.person : 'mira',
    st: (PART_STATES.includes(st) ? st : 'next') as PartState,
    fixing: raw.fixing === true,
    fixes: num(raw.fixes),
    workflows: list(raw.workflows).map(str).filter(Boolean),
    ...(typeof raw.settled === 'boolean' ? { settled: raw.settled } : {}),
    ...(raw.awaiting_real_run === true ? { awaitingRealRun: true } : {}),
    ...(raw.checks_failed === true ? { checksFailed: true } : {}),
  }
}

export function mapStream(raw: unknown): StreamLine | null {
  if (!isObj(raw) || !str(raw.text)) return null
  return {
    id: raw.id === null || raw.id === undefined ? '' : String(raw.id),
    t: str(raw.t),
    who: isPersonKey(raw.who) ? raw.who : '',
    role: str(raw.role),
    text: str(raw.text),
    settled: raw.settled !== false,
  }
}

export function mapChatRow(raw: unknown): ChatRow | null {
  if (!isObj(raw)) return null
  return {
    id: raw.id === null || raw.id === undefined ? '' : String(raw.id),
    who: str(raw.who),
    text: str(raw.text),
    toUser: raw.to_user === true,
    pause: !!raw.pause,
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
  list(raw).flatMap((c) => (isObj(c) && str(c.fn) ? [{ id: num(c.id), fn: str(c.fn), step: num(c.step), t: str(c.t), seconds: num(c.seconds), usd: num(c.usd) }] : []))

/** The rows of the newest audit, one for each thing that was asked for. */
const mapVerdicts = (raw: unknown): Verdict[] => {
  const last = list(raw).filter(isObj).pop()
  return list(last?.results).flatMap((r) => (isObj(r) && str(r.criterion) ? [{ text: str(r.criterion), met: r.pass === true, note: str(r.note) }] : []))
}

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
  const parts = list(studio.parts).map(mapPart).filter((p): p is StudioPart => p !== null)
  return {
    status: str(r.status),
    step: num(r.step),
    saved: str(r.saved),
    siteName: str(goal.site_name),
    outputLabel: str(r.output_label),
    page: str(r.page),
    docset: list(r.docset).map(str).filter(Boolean),
    doc: !!r.doc,
    docsetFiles: list(r.docset_files).map(mapDocFile).filter((d): d is DocFile => d !== null),
    files: list(r.files).map(str).filter(Boolean),
    versions: num(r.versions),
    outcome: str(r.outcome),
    error: str(r.error),
    paused: mapPaused(r.paused),
    parts,
    stream: list(studio.stream).map(mapStream).filter((s): s is StreamLine => s !== null),
    partsDone: num(studio.done),
    partsTotal: num(studio.total),
    live: Object.entries(live)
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
    wanted: list(goal.done_when).map(str).filter(Boolean),
    verdicts: mapVerdicts(r.audits),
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
  const deliverables = list(r.deliverables).flatMap((d): Deliverable[] => {
    if (!isObj(d) || !str(d.name)) return []
    return [{ name: str(d.name), label: str(d.label) || str(d.name), form: str(d.form), file: str(d.file), version: typeof d.version === 'number' ? d.version : null }]
  })
  return { deliverables, records: list(r.records).length }
}

export interface RecordLine {
  text: string
  /** true met, false not met, null when the record does not say. */
  met: boolean | null
}

/** What one workflow of a part runs on (D558): the model and effort the plan picked, its template and skills, and why. */
export interface PartHow {
  workflow: string
  model: string
  effort: string
  template: string
  skills: string[]
  reason: string
  /** D805: the library template this workflow's run decided on (its `templates.json` decision), or null when it asked none. */
  library: PartLibrary | null
  /** D805: when `template` names the workflow's own template (D628 "W-6 template v1", kept with the run, not in the library): its files and checks. */
  workflowTemplate: WorkflowTemplate | null
}

export interface PartLibrary {
  template: string
  version: number | null
  kind: string
  action: string
  reason: string
  tooFewFacts: { facts: number; least: number } | null
}

export interface WorkflowTemplate {
  label: string
  version: number | null
  files: Array<{ path: string; format: string; fields: string[]; checks: string[] }>
}

const whole0 = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.trunc(v) : null)
const strs = (v: unknown): string[] => list(v).filter((x): x is string => typeof x === 'string' && x.trim() !== '')

function partLibrary(v: unknown): PartLibrary | null {
  if (!isObj(v) || !str(v.template)) return null
  const f = v.too_few_facts
  return {
    template: str(v.template),
    version: whole0(v.version),
    kind: str(v.kind),
    action: str(v.action),
    reason: str(v.reason),
    tooFewFacts: isObj(f) && whole0(f.facts) !== null && whole0(f.least) !== null ? { facts: whole0(f.facts) as number, least: whole0(f.least) as number } : null,
  }
}

function workflowTemplate(v: unknown): WorkflowTemplate | null {
  if (!isObj(v) || !str(v.label)) return null
  return {
    label: str(v.label),
    version: whole0(v.version),
    files: list(v.files).flatMap((f) => (isObj(f) && str(f.path) ? [{ path: str(f.path), format: str(f.format), fields: strs(f.fields), checks: strs(f.checks) }] : [])),
  }
}

/** One part's record (j2_studio.record): goal, method, output and check, what it runs on, and its history. */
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

export interface PartRecord {
  goal: string
  method: string
  output: RecordLine[]
  check: RecordLine[]
  checked: boolean
  /** Empty for a run saved before D558, and for a part whose workflows have no certainty zone. */
  how: PartHow[]
  history: Array<{ name: string; fix: boolean; done: boolean }>
  /** What this part's workflows asked, or were asked (D890); empty when none, and from an older server. */
  questions: BoardQuestion[]
}

const recordLines = (raw: unknown): RecordLine[] =>
  list(raw).flatMap((o): RecordLine[] => (isObj(o) && str(o.text) ? [{ text: str(o.text), met: typeof o.met === 'boolean' ? o.met : null }] : []))

const partHow = (raw: unknown): PartHow[] =>
  list(raw).flatMap((h): PartHow[] =>
    isObj(h) && str(h.workflow) && str(h.model)
      ? [
          {
            workflow: str(h.workflow),
            model: str(h.model),
            effort: str(h.effort),
            template: str(h.template),
            skills: list(h.skills).filter((s): s is string => typeof s === 'string'),
            reason: str(h.reason),
            library: partLibrary(h.library),
            workflowTemplate: workflowTemplate(h.workflow_template),
          },
        ]
      : [],
  )

export function mapPartRecord(raw: unknown): PartRecord {
  const r = isObj(raw) ? raw : {}
  return {
    goal: str(r.goal),
    method: str(r.method),
    output: recordLines(r.output),
    check: recordLines(r.check),
    checked: r.checked === true,
    how: partHow(r.how),
    history: list(r.history).flatMap((h) => (isObj(h) ? [{ name: str(h.name), fix: h.fix === true, done: typeof h.settled === 'boolean' ? h.settled : h.status === 'done' }] : [])),
    questions: boardQuestions(r.questions),
  }
}

/** A whole deliverable's record (j2_studio.deliverable_record). */
export interface DeliverableRecord {
  goal: string
  method: Array<{ sec: string; name: string; person: PersonKey; done: boolean }>
  file: string
  partsDone: number
  parts: number
  itemsMet: number
  items: number
}

export function mapDeliverableRecord(raw: unknown): DeliverableRecord {
  const r = isObj(raw) ? raw : {}
  const out = isObj(r.output) ? r.output : {}
  const check = isObj(r.check) ? r.check : {}
  return {
    goal: str(r.goal),
    method: list(r.method).flatMap((p) =>
      isObj(p) && str(p.sec) ? [{ sec: str(p.sec), name: str(p.name), person: isPersonKey(p.person) ? p.person : 'mira', done: typeof p.settled === 'boolean' ? p.settled : p.st === 'done' }] : [],
    ),
    file: str(out.file),
    partsDone: num(check.parts_done),
    parts: num(check.parts),
    itemsMet: num(check.items_met),
    items: num(check.items),
  }
}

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

/** GET /api/record?dept=&sec=[&run=]: one part's record. An ApiError with status 404 means "This part has no record." */
export async function fetchPartRecord(dept: string, sec: string, run?: string): Promise<PartRecord> {
  return mapPartRecord(await api.get<unknown>(`/api/record?dept=${enc(dept)}&sec=${enc(sec)}${withRun(run)}`))
}

/** GET /api/board?dept=[&run=]: every question of the run, in the order asked: the live board while it runs, else its board.json. */
export async function fetchBoard(dept: string, run?: string): Promise<BoardQuestion[]> {
  const raw = await api.get<unknown>(`/api/board?dept=${enc(dept)}${withRun(run)}`)
  return boardQuestions(isObj(raw) ? raw.entries : null)
}

/** GET /api/record?dept=&art=[&run=]: one deliverable's record. */
export async function fetchDeliverableRecord(dept: string, art: string, run?: string): Promise<DeliverableRecord> {
  return mapDeliverableRecord(await api.get<unknown>(`/api/record?dept=${enc(dept)}&art=${enc(art)}${withRun(run)}`))
}
