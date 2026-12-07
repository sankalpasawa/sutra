/** What the confidence judge and Audit wrote for a run, as the server reads it back from the run's own files (D569). Reads only.
 *
 *    GET /api/audit-scores?dept=[&run=]     sutra_app/engine/api/audit_scores.py -> engine/audit_scores.py
 *        {workflow: {score, gate, passed}, steps: [{ref, name, score, passed, verdict, verdict_passed, items: [{item, verdict, passed}]}],
 *         files: [{path, result, passed, items: [n]}]}
 *
 *  `workflow` is the RUN as a whole (the plan's confidence against the gate); each `steps` row is one workflow the run registered (`W-3`), with the
 *  judge's score of it and the verdict of the done-when items it covers; each `files` row is a file the run made, by the path `GET /api/artifacts` lists, with
 *  the weakest verdict among the items its makers cover. Audit gives a verdict word and a pass flag per item, never a number, and the judge a number per
 *  workflow, never a verdict: nothing here turns one into the other, and a value the server did not send is null. A team with no run, or a run with nothing
 *  scored, is a valid body with `score: null` and empty lists. */
import { api } from './client'

const enc = encodeURIComponent
const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const str = (v: unknown): string => (typeof v === 'string' ? v : '')
const word = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null)
const flag = (v: unknown): boolean | null => (typeof v === 'boolean' ? v : null)
/** A score is a number from 0 to 1 and nothing else; anything outside it is not a score. */
const unit = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1 ? v : null)
const natural = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 1

export interface RunScore {
  /** The plan's confidence, 0 to 1; null when the run has none. */
  score: number | null
  /** The score a workflow needs to pass (0.80); null only for a body that names none (no line is drawn then). */
  gate: number | null
  /** score >= gate; null with no score. */
  passed: boolean | null
}

/** Audit's row for one done-when item: its number, the verdict word as Audit wrote it (`PASS`, `NEEDS_REVISION`, ...) and its pass flag. */
export interface ItemResult {
  item: number
  verdict: string
  passed: boolean | null
}

export interface StepScore {
  /** The workflow's id in its run: `W-3`. */
  ref: string
  name: string
  /** The judge's score of the workflow; null when it was not scored. */
  score: number | null
  /** score >= gate; null with no score. */
  passed: boolean | null
  /** The weakest verdict among `items`; null when Audit judged none of the items the workflow covers. */
  verdict: string | null
  /** Audit's pass flag of the row `verdict` is of; null with no verdict, or when the row has no flag. */
  verdictPassed: boolean | null
  items: ItemResult[]
}

export interface FileResult {
  /** The file's path in the run's folder: the `file` of `GET /api/artifacts` and what `/api/artifact` is asked by. */
  path: string
  /** The weakest verdict among the items its makers cover; null when Audit judged none. */
  result: string | null
  passed: boolean | null
  items: number[]
}

/** A file Audit judged: `result` is a verdict word, not null. */
export type JudgedFile = FileResult & { result: string }

export interface AuditScores {
  workflow: RunScore
  steps: StepScore[]
  files: FileResult[]
}

/** The body, read as typed rows. A row the server did not send is not made; a field it left out is null (a number) or '' (a name). Pure. */
export function mapAuditScores(raw: unknown): AuditScores {
  const r = isObj(raw) ? raw : {}
  const w = isObj(r.workflow) ? r.workflow : {}
  const steps = list(r.steps).flatMap((s): StepScore[] => {
    if (!isObj(s) || !word(s.ref)) return []
    const items = list(s.items).flatMap((i): ItemResult[] => (isObj(i) && natural(i.item) && word(i.verdict) ? [{ item: i.item, verdict: str(i.verdict), passed: flag(i.passed) }] : []))
    return [{ ref: str(s.ref), name: str(s.name), score: unit(s.score), passed: flag(s.passed), verdict: word(s.verdict), verdictPassed: flag(s.verdict_passed), items }]
  })
  const files = list(r.files).flatMap((f): FileResult[] => {
    if (!isObj(f) || !word(f.path)) return []
    return [{ path: str(f.path), result: word(f.result), passed: flag(f.passed), items: list(f.items).filter(natural) }]
  })
  return { workflow: { score: unit(w.score), gate: unit(w.gate), passed: flag(w.passed) }, steps, files }
}

/** GET /api/audit-scores?dept=[&run=]: what the judge and Audit scored for the team's run (the current one without `run`). A refusal throws. */
export async function fetchAuditScores(dept: string, run?: string): Promise<AuditScores> {
  return mapAuditScores(await api.get<unknown>(`/api/audit-scores?dept=${enc(dept)}${run ? `&run=${enc(run)}` : ''}`))
}

/** The result Audit wrote for one file, by its exact path; null when the run recorded none (nothing is drawn then). */
export function resultOf(scores: AuditScores | null, file: string): JudgedFile | null {
  const row = scores?.files.find((f) => f.path === file)
  return row && row.result !== null ? { ...row, result: row.result } : null
}
