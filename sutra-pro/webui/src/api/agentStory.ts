/** What the agents of a run said and did: the reads the project page's agent strip, step stories, agent logs and file list draw from.
 *
 *    GET /api/state?dept=&since=0[&run=]      sutra_app/engine/api/state.py -> engine/views.py `state`: the run's snapshot. Read here: its status and
 *        outcome words, whether it is paused on a question, its chat rows (who spoke, when, the words) and the agents working now (`live`:
 *        {agent: {tool, ...}}). A function speaks as `identity` / `adaptation` / `priority` / `coordination` / `audit`, a builder as its workflow id
 *        `W-3`. 404 = the team has no run yet (an empty story, never an error).
 *    GET /api/activity?dept=&run=&who=        engine/views.py `activity` -> j2_agent.activity: everything one agent did, in order, from the run's own
 *        records: the messages it sent or was sent, its planning, judging and revising, the changes it handled. `{found:false}` = nothing recorded.
 *    GET /api/run-templates?dept=&run=        engine/views.py `run_templates`: the run's library decisions, one per section it filled: the template
 *        used and what was done with it (created, extended, reused or the generic one).
 *    GET /api/artifacts?dept=[&run=]          engine/views.py `artifacts` -> j2_artifacts.listing: the files the run made (`deliverables`), each with
 *        the workflows that wrote it and its version.
 *
 *  Nothing here is invented: a row the server did not send is not drawn, and a missing field is its empty value. Reads only. */
import { withoutOptions } from './attention'
import { toShapeFit, type ShapeFit } from './templateDetail'
import { api, ApiError } from './client'

const enc = encodeURIComponent
const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)
const str = (v: unknown): string => (typeof v === 'string' ? v : '')
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const withRun = (run?: string): string => (run ? `&run=${enc(run)}` : '')

/* ---------------- the run's chat ---------------- */

/** One row of the run's chat: a function or a builder speaking. */
export interface StoryRow {
  id: string
  /** The clock time the engine wrote ("09:00:05"); '' when it did not. */
  t: string
  /** `identity`, `adaptation`, `priority`, `coordination`, `audit`, `validator`, a workflow id (`W-3`), `user` or `system`. */
  who: string
  text: string
  /** The message is a question that waits on the owner. */
  pause: boolean
}

/** An agent working this moment (state.live): the key it is listed under and the tool it is using, when it said so. */
export interface LiveTool {
  key: string
  tool: string
}

export interface Story {
  rows: StoryRow[]
  live: LiveTool[]
  /** The run's own status word (`running`, `waiting`, `saved`, ...). */
  status: string
  /** The run's outcome sentence (`Done ...`, `Stopped ...`, `Crashed ...`); '' while it has none. */
  outcome: string
  /** The run is paused on a question for the owner. */
  paused: boolean
  /** The run id the server answered for ('' for a run it did not name). */
  run: string
  /** Seconds the live run has had nothing active (`quiet.seconds`, D611); null while anything is (the same reading as `TeamState.quietS`). */
  quietS: number | null
}

const EMPTY: Story = { rows: [], live: [], status: '', outcome: '', paused: false, run: '', quietS: null }

export function mapStory(raw: unknown): Story {
  const r = isObj(raw) ? raw : {}
  const rows = list(r.chat).flatMap((c): StoryRow[] => {
    if (!isObj(c) || !str(c.text)) return []
    return [{ id: c.id === null || c.id === undefined ? '' : String(c.id), t: str(c.t), who: str(c.who), text: str(c.text), pause: !!c.pause }]
  })
  const live = isObj(r.live) ? Object.entries(r.live).map(([key, e]) => ({ key, tool: isObj(e) ? str(e.tool) : '' })) : []
  return { rows, live, status: str(r.status), outcome: str(r.outcome), paused: isObj(r.paused), run: str(r.run_id), quietS: isObj(r.quiet) && typeof r.quiet.seconds === 'number' && r.quiet.seconds >= 0 ? r.quiet.seconds : null }
}

/** GET /api/state?dept=&since=0[&run=]. A team without a run (404) has an empty story; any other refusal throws. */
export async function fetchStory(dept: string, run?: string): Promise<Story> {
  try {
    return mapStory(await api.get<unknown>(`/api/state?dept=${enc(dept)}&since=0${withRun(run)}`))
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return EMPTY
    throw e
  }
}

/* ---------------- what one agent did ---------------- */

/** The mark of a log row: a check (done), a question (asked the owner), a cross (scored below the gate), a retry (revised or sent back), or a dot. */
export type LogMark = 'check' | 'question' | 'cross' | 'retry' | 'dot'

/** One row of an agent's log: when, the mark, what it did, and why (the row's own second line, '' when it has none). */
export interface LogRow {
  id: string
  t: string
  mark: LogMark
  what: string
  why: string
  /** Who wrote it, when the row is a message: a function, a workflow's id, or 'user'; '' when the record does not say. */
  from?: string
}

const oneLine = (s: string): string => s.replace(/\s+/g, ' ').trim()

/** The log rows of `GET /api/activity`, newest first. A message the agent sent is a check, a question that waits on the owner a question, a
 *  message it was only sent a dot; a plan, a created workflow and a change are checks; a judge round or a late judgement that says "below" is
 *  a cross, any other a check; a revision is a retry. An AI call is the mechanical record behind these rows (it is in the raw view) and is
 *  not a row. Pure. */
export function mapActivity(raw: unknown): LogRow[] {
  const events = isObj(raw) ? list(raw.events) : []
  const me = isObj(raw) ? str(raw.who) : ''
  const rows: LogRow[] = []
  events.forEach((e, i) => {
    if (!isObj(e)) return
    const kind = str(e.kind)
    const t = str(e.t)
    if (kind === 'msg') {
      const m = isObj(e.msg) ? e.msg : {}
      const what = oneLine(withoutOptions(str(m.text)) || str(m.text))
      if (!what) return
      const from = str(m.from) || str(m.who)
      const sent = m.sent === true || (from !== '' && from === me)
      rows.push({ id: `msg-${str(m.id) || i}`, t, mark: m.pause ? 'question' : sent ? 'check' : 'dot', what, why: sent || !from ? '' : `From ${from}`, from: sent ? me || from : from })
      return
    }
    if (kind === 'call') return
    const what = oneLine(str(e.title))
    if (!what) return
    const why = oneLine(str(e.text)) || oneLine(str(list(e.items)[0]))
    const judged: LogMark = /\bbelow\b/.test(what) && !/\b0 below\b/.test(what) ? 'cross' : /not scored/.test(what) ? 'dot' : 'check'
    rows.push({ id: `${kind}-${i}`, t, mark: kind === 'revise' ? 'retry' : kind === 'judge' ? judged : 'check', what, why })
  })
  return rows.reverse()
}

/** GET /api/activity?dept=&run=&who=: what one agent did in a run, newest first. */
export async function fetchActivity(dept: string, run: string, who: string): Promise<LogRow[]> {
  return mapActivity(await api.get<unknown>(`/api/activity?dept=${enc(dept)}&run=${enc(run)}&who=${enc(who)}`))
}

/* ---------------- the library a run used ---------------- */

/** One library decision of a run: which template a section was filled from, and what was done with it. */
export interface LibraryUse {
  /** The workflow (`W-3`) that asked for it. */
  workflow: string
  template: string
  version: string
  /** `created`, `extended`, `reused` or `generic` (the recorded words). */
  action: string
  section: string
  /** Why the router chose so, in its own words (D805: "no new fields or rules: …"); '' when not recorded. */
  reason: string
  /** The need had fewer facts than a sure match needs (D784); null when it had enough. */
  tooFewFacts: { facts: number; least: number } | null
  /** D819: who chose the template (null before the choice), the picks code refused, and how its required fields fit. */
  chosenBy: 'adaptation' | 'code' | null
  pickRejected: string[]
  shapeFit: ShapeFit[]
}

const few = (v: unknown): { facts: number; least: number } | null =>
  isObj(v) && typeof v.facts === 'number' && typeof v.least === 'number' ? { facts: Math.max(0, Math.trunc(v.facts)), least: Math.max(0, Math.trunc(v.least)) } : null

export function mapLibraryUses(raw: unknown): LibraryUse[] {
  const r = isObj(raw) ? raw : {}
  return list(r.decisions).flatMap((d): LibraryUse[] => {
    if (!isObj(d) || !str(d.template)) return []
    return [
      {
        workflow: str(d.workflow),
        template: str(d.template),
        version: d.version === null || d.version === undefined ? '' : String(d.version),
        action: str(d.action),
        section: str(d.section),
        reason: str(d.reason),
        tooFewFacts: few(d.too_few_facts),
        chosenBy: d.chosen_by === 'adaptation' || d.chosen_by === 'code' ? d.chosen_by : null,
        pickRejected: list(d.pick_rejected).flatMap((x) => (isObj(x) && str(x.why) ? [str(x.why)] : [])),
        shapeFit: list(d.shape_fit).flatMap((x) => toShapeFit(x) ?? []),
      },
    ]
  })
}

/** A run's template decisions and whether the template library was on for it at all (D805: a run without `templates.json` never asked it). */
export interface RunTemplates {
  libraryOn: boolean
  uses: LibraryUse[]
}

export const mapRunTemplates = (raw: unknown): RunTemplates => {
  const uses = mapLibraryUses(raw)
  // an older server sends no `library_on`: a run with decisions had the library on, one without says nothing it cannot know
  return { libraryOn: isObj(raw) && typeof raw.library_on === 'boolean' ? raw.library_on : uses.length > 0, uses }
}

/** GET /api/run-templates?dept=[&run=]: the run's decisions and `library_on`; the live run when `run` is not given. */
export async function fetchRunTemplates(dept: string, run: string | undefined): Promise<RunTemplates> {
  return mapRunTemplates(await api.get<unknown>(`/api/run-templates?dept=${enc(dept)}${run ? `&run=${enc(run)}` : ''}`))
}

/** GET /api/run-templates?dept=&run=: the library entries a run used. */
export async function fetchLibraryUses(dept: string, run: string): Promise<LibraryUse[]> {
  return mapLibraryUses(await api.get<unknown>(`/api/run-templates?dept=${enc(dept)}&run=${enc(run)}`))
}

/* ---------------- what the team made ---------------- */

/** The three groups of a made file. */
export type MadeGroup = 'documents' | 'code' | 'results'

export interface MadeFile {
  /** What the team calls it. */
  name: string
  /** The file's path in the run's folder: what `/api/artifact` is asked by. */
  file: string
  form: string
  /** The workflows that wrote it (`W-6`), oldest first; [] when the run did not record them. */
  workflows: string[]
  /** "2" for version 2; '' when it has none. */
  version: string
  group: MadeGroup
}

const CODE_EXT = /\.(?:html?|css|js|jsx|ts|tsx|py|sh|rb|go|rs|java|c|cpp|sql|ya?ml|toml|php)$/i
const DOC_EXT = /\.(?:md|markdown|txt|docx?|pdf|rtf)$/i

/** Documents (written words), code (a page, a script, a program) or results (anything else it made: data, pictures). The form the output
 *  type names decides, then the file's own extension. Pure. */
export function madeGroup(form: string, file: string): MadeGroup {
  if (form === 'page' || CODE_EXT.test(file)) return 'code'
  if (form === 'document' || form === 'doc' || DOC_EXT.test(file)) return 'documents'
  return 'results'
}

export function mapMade(raw: unknown): MadeFile[] {
  const r = isObj(raw) ? raw : {}
  return list(r.deliverables).flatMap((d): MadeFile[] => {
    if (!isObj(d) || !str(d.file)) return []
    const form = str(d.form)
    const file = str(d.file)
    const workflows = list(d.workflows).filter((w): w is string => typeof w === 'string' && w !== '')
    return [{ name: str(d.name) || str(d.label) || file, file, form, workflows, version: d.version === null || d.version === undefined ? '' : String(d.version), group: madeGroup(form, file) }]
  })
}

/** GET /api/artifacts?dept=[&run=]: the files the run made. */
export async function fetchMade(dept: string, run?: string): Promise<MadeFile[]> {
  return mapMade(await api.get<unknown>(`/api/artifacts?dept=${enc(dept)}${withRun(run)}`))
}
