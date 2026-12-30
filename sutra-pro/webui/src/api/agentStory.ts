/** What the agents of a run did, and what they took from the Library.
 *
 *    GET /api/activity?dept=&run=&who=        engine/views.py `activity` -> j2_agent.activity: everything one agent did, in order, from the run's own
 *        records: the messages it sent or was sent, its planning, judging and revising, the changes it handled. `{found:false}` = nothing recorded.
 *    GET /api/run-templates?dept=&run=        engine/views.py `run_templates`: the run's library decisions, one per section it filled: the template
 *        used and what was done with it (created, extended, reused or the generic one).
 *
 *  Nothing here is invented: a row the server did not send is not drawn, and a missing field is its empty value. Reads only. */
import { withoutOptions } from './attention'
import { toShapeFit, type ShapeFit } from './templateDetail'
import { api } from './client'

const enc = encodeURIComponent
const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)
const str = (v: unknown): string => (typeof v === 'string' ? v : '')
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])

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

/** GET /api/run-templates?dept=&run=: the library entries a run used. */
export async function fetchLibraryUses(dept: string, run: string): Promise<LibraryUse[]> {
  return mapLibraryUses(await api.get<unknown>(`/api/run-templates?dept=${enc(dept)}&run=${enc(run)}`))
}
