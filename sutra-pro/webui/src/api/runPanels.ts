/** What the right column of a run asks the record for: one workflow with its checks and how it was made, and what the team decided without asking.
 *
 *    GET /api/workflow?dept=&id=W-3[&run=]     GET /api/decisions?dept=[&run=]     GET /api/your-file?dept=&name=[&run=]
 *
 *  They read and change nothing. */
import { beganAt } from '../lib/when'
import { api, ApiError } from './client'
import { fetchStanding } from './org'

const enc = encodeURIComponent
const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)
const str = (v: unknown): string => (typeof v === 'string' ? v : '')
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const ofRun = (run?: string): string => (run ? `&run=${enc(run)}` : '')

export interface FlowCheck {
  text: string
  /** null: it has not run yet. */
  met: boolean | null
  /** What was found, when it failed. */
  note: string
}
/** One question between two parts of the team. `to` and `askedBy` are a workflow's id or a function's key. */
export interface FlowAsk {
  id: string
  askedBy: string
  to: string
  question: string
  answer: string
  /** Where it stands without one: open, refused, unanswered, routed to somebody. */
  status: string
}
/** The template of a workflow. `action`: reused, extended, created, generic or none, as the record says it, `own` for one that was made for it; '' for one that belongs to this run alone. */
export interface UsedTemplate {
  name: string
  version: number | null
  action: string
  reason: string
  /** What it asks of each file, in plain words; only of a template that was made for this workflow. */
  files: Array<{ path: string; checks: string[] }>
}
/** A skill that a workflow had. `standing`: how it stood then ("provisional", "proven"), '' for one that is not on trial. */
export interface UsedSkill {
  name: string
  version: number | null
  standing: string
}
export interface FlowDetail {
  id: string
  purpose: string
  /** How the plan says it is to be done, '' when it says nothing. */
  method: string
  checks: FlowCheck[]
  how: { model: string; effort: string; skills: UsedSkill[]; reason: string; template: UsedTemplate | null } | null
  asked: FlowAsk[]
  /** How long each file is that it wrote; a file that is no text has none. */
  lines: Readonly<Record<string, number>>
}

const named = (v: unknown): string => (isObj(v) ? str(v.name) : str(v))

const OWN = /^W-\S+ template v\d+$/
/** "paged-services v1 (provisional)" */
const skillOf = (text: string): UsedSkill => {
  const [, name = text, version, standing = ''] = /^(\S+) v(\d+)(?: \((\w+)\))?$/.exec(text) ?? []
  return { name, version: version ? Number(version) : null, standing }
}

function templateOf(how: Record<string, unknown>): UsedTemplate | null {
  const lib = isObj(how.library) ? how.library : null
  const files = list(isObj(how.workflow_template) ? how.workflow_template.files : null).flatMap((f) => (isObj(f) && str(f.path) ? [{ path: str(f.path), checks: list(f.checks).map(str).filter(Boolean) }] : []))
  if (lib && (str(lib.template) || str(lib.reason))) return { name: str(lib.template), version: typeof lib.version === 'number' ? lib.version : null, action: str(lib.action), reason: str(lib.reason), files }
  // a plan that wanted no template writes "none"; one that was made for the workflow has the engine's number for a name ("W-6 template v1")
  const name = named(how.template), own = OWN.test(name)
  return name && name !== 'none' ? { name: own ? '' : name, version: null, action: own ? 'own' : '', reason: '', files } : null
}

export function mapFlow(raw: unknown): FlowDetail | null {
  if (!isObj(raw) || !str(raw.id)) return null
  const how = isObj(raw.how) ? raw.how : null
  return {
    id: str(raw.id),
    purpose: str(raw.purpose),
    method: str(raw.method),
    checks: list(raw.checks).flatMap((c): FlowCheck[] => (isObj(c) && str(c.text) ? [{ text: str(c.text), met: typeof c.met === 'boolean' ? c.met : null, note: str(c.note) }] : [])),
    how: how && { model: str(how.model), effort: str(how.effort), skills: list(how.skills).map(named).filter(Boolean).map(skillOf), reason: str(how.reason), template: templateOf(how) },
    asked: list(raw.asked).flatMap((e): FlowAsk[] => (isObj(e) && str(e.question) ? [{ id: str(e.id), askedBy: str(e.asked_by), to: str(e.to), question: str(e.question), answer: str(e.answer), status: str(e.status) }] : [])),
    lines: Object.fromEntries(Object.entries(isObj(raw.lines) ? raw.lines : {}).filter((x): x is [string, number] => typeof x[1] === 'number')),
  }
}

/** One workflow of a run; null when the record has none of that name. */
export async function fetchFlow(dept: string, id: string, run?: string): Promise<FlowDetail | null> {
  try {
    return mapFlow(await api.get<unknown>(`/api/workflow?dept=${enc(dept)}&id=${enc(id)}${ofRun(run)}`))
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return null
    throw e
  }
}

/** Something the team settled itself: the answer it gave to its own question (`answer`), or what it assumed where nobody had said (`fact`). */
export interface Decision {
  id: string
  kind: 'answer' | 'fact'
  t: string
  text: string
  /** The question, or the fact that was missing. */
  about: string
  workflow: string
}

export async function fetchDecisions(dept: string, run?: string): Promise<Decision[]> {
  const raw = await api.get<unknown>(`/api/decisions?dept=${enc(dept)}${ofRun(run)}`)
  return list(isObj(raw) ? raw.decisions : null).flatMap((d): Decision[] =>
    isObj(d) && str(d.text) ? [{ id: str(d.id), kind: d.kind === 'fact' ? 'fact' : 'answer', t: str(d.t), text: str(d.text), about: str(d.about), workflow: str(d.workflow) }] : [],
  )
}

/** What the change of each round asked for, by round: the first plan is the request itself and has none. */
export async function fetchRounds(dept: string, run?: string): Promise<ReadonlyMap<number, string>> {
  const raw = await api.get<unknown>(`/api/changes?dept=${enc(dept)}${ofRun(run)}`)
  const rounds = new Map<number, string>()
  for (const c of list(isObj(raw) ? raw.changes : null)) if (isObj(c) && typeof c.cycle === 'number' && str(c.request)) rounds.set(c.cycle, str(c.request))
  return rounds
}

/** What the server knows about the runs of a project, by the run's id. */
const refsOf = async (dept: string): Promise<ReadonlyMap<string, Record<string, unknown>>> =>
  new Map(list(await api.get<unknown>(`/api/departments/${enc(dept)}/runs`)).flatMap((r): Array<[string, Record<string, unknown>]> => (isObj(r) && str(r.run_id) ? [[str(r.run_id), r]] : [])))
const amount = (v: unknown): number | null => (typeof v === 'number' ? v : null)

/** The task that a run belongs to (what its report is asked by); null when the server does not know it any more. */
export const taskOfRun = async (dept: string, run: string): Promise<string | null> => str((await refsOf(dept)).get(run)?.task_id) || null

/** How many seconds a run was at work until now, without the times it waited for you, as its report counts it; null when nobody knows. */
export const fetchWorked = async (dept: string, run: string): Promise<number | null> => amount((await refsOf(dept)).get(run)?.worked_s)

/** The project of several teams that this team is part of: what a recipe is made from. Null for a team that was asked in its own chat. */
export const planOf = async (dept: string): Promise<string | null> => (await fetchStanding()).get(dept)?.project?.id ?? null

/** An earlier run of the project, newest first. `status` is the engine's own word for how it ended, '' when its task is gone. */
export interface EarlierRun {
  id: string
  title: string
  /** When it began (Unix seconds). */
  at: number | null
  status: string
  usd: number | null
  /** Seconds. */
  worked: number | null
}
export async function fetchEarlier(dept: string): Promise<EarlierRun[]> {
  const [runs, known] = await Promise.all([api.get<unknown>(`/api/runlist?dept=${enc(dept)}`), refsOf(dept).catch(() => null)])
  return list(isObj(runs) ? runs.runs : null).flatMap((r): EarlierRun[] => {
    if (!isObj(r) || !str(r.id)) return []
    const ref = known?.get(str(r.id))
    return [{ id: str(r.id), title: str(r.title) || str(r.name) || str(r.brief), at: beganAt(str(r.id)), status: str(ref?.status) || str(r.status), usd: amount(ref?.usd), worked: amount(ref?.worked_s) }]
  })
}

/** A file of the run as you changed it in the project folder; only for a file that the run says you changed (`folder_changed`). */
export async function fetchYourFile(dept: string, name: string, run?: string): Promise<string> {
  const raw = await api.get<unknown>(`/api/your-file?dept=${enc(dept)}&name=${enc(name)}${ofRun(run)}`)
  return isObj(raw) ? str(raw.text) : ''
}
