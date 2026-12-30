/** What the teams made, all projects together: one row per ended run that left something (GET /api/results, sutra_app/orchestrator/results.py), the
 *  newest first. A count that a run did not record is null, never zero. A read needs no token. */
import { baseName, extOf, fileKind } from '../lib/files'
import type { FileKind } from '../lib/files'
import { api } from './client'
import { nameMatches } from './sections'

export interface ResultFile {
  /** Its name in the run, as `/api/artifact` takes it. */
  path: string
  bytes: number | null
}
export interface ResultPart {
  type: string
  /** What it is, in the words of the run's own record: "Website", "Research report". */
  label: string
  isProgram: boolean
  fileCount: number
  files: ResultFile[]
}
export interface Count {
  passed: number
  of: number
}
export interface Result {
  team: string
  teamName: string
  run: string
  /** The request it belongs to (`tsk_...`). */
  task: string
  /** The run came to its end; otherwise it was stopped or broke off, and this is what it left. */
  finished: boolean
  /** It came to its end with something left open. */
  withOpen: boolean
  endedAt: string | null
  title: string
  fileCount: number
  parts: ResultPart[]
  /** The workflows that were built, and the things you asked for that are there, of the ones that were looked at. */
  workflows: Count | null
  asked: Count | null
  /** How many things you asked for nobody looked at: they are not known to be missing. */
  unchecked: number
}

type Raw = Record<string, unknown>
const obj = (v: unknown): Raw => (v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Raw) : {})
const list = (v: unknown): Raw[] => (Array.isArray(v) ? v.map(obj) : [])
const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '')
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null)
const count = (v: unknown): Count | null => {
  const c = obj(v)
  const of = num(c.of)
  return of ? { passed: Math.min(num(c.passed) ?? 0, of), of } : null
}

/** A part that the record names by its file is called by what kind of file it is. */
const KIND: Record<FileKind, string> = { markdown: 'Text', text: 'Text', json: 'Data', table: 'Table', image: 'Picture', frame: 'Page', code: 'Code', download: 'File' }
const partName = (label: string): string => (/^\S+\.[a-z0-9]{1,5}$/i.test(label) && extOf(label) ? KIND[fileKind(label)] : label) || 'Result'

export function mapResults(raw: unknown): Result[] {
  return list(raw).flatMap((r): Result[] => {
    const parts = list(r.parts).map((p): ResultPart => {
      const files = list(p.files).flatMap((f): ResultFile[] => (str(f.path) ? [{ path: str(f.path), bytes: num(f.bytes) }] : []))
      return { type: str(p.type), label: partName(str(p.label)), isProgram: p.is_program === true, fileCount: num(p.file_count) ?? files.length, files }
    })
    if (!str(r.team) || !str(r.run) || parts.length === 0) return []
    const checks = obj(r.checks)
    return [
      {
        team: str(r.team),
        teamName: str(r.team_name) || str(r.team),
        run: str(r.run),
        task: str(r.task),
        finished: r.status === 'done' || r.status === 'done_with_open_items',
        withOpen: r.status === 'done_with_open_items',
        endedAt: str(r.ended_at) || null,
        title: str(r.title) || 'A result',
        fileCount: num(r.file_count) ?? parts.reduce((n, p) => n + p.fileCount, 0),
        parts,
        workflows: count(checks.workflows),
        asked: count(checks.asked),
        unchecked: num(checks.unchecked) ?? 0,
      },
    ]
  })
}

export const fetchResults = async (): Promise<Result[]> => mapResults(await api.get<unknown>('/api/results'))

/** The files whose name has every one of these words (`findWords`), of the newest run first; of a file that several runs of a team left, the newest. */
export function filesNamed(all: readonly Result[], words: string[]): Array<{ of: Result; path: string }> {
  const taken = new Set<string>()
  return all.flatMap((r) =>
    r.parts
      .flatMap((p) => p.files)
      .filter(({ path }) => nameMatches(baseName(path), words) && !taken.has(`${r.team}/${path}`) && taken.add(`${r.team}/${path}`))
      .map(({ path }) => ({ of: r, path })),
  )
}

/** The kinds a result is of, each once. */
export const kindsOf = (r: Result): string[] => [...new Set(r.parts.map((p) => p.label))]

/** The results that match what is typed, by project and by kind; an empty filter lets everything through. */
export function findResults(all: readonly Result[], f: { team?: string; kind?: string; q?: string }): Result[] {
  const words = (f.q ?? '').toLowerCase().split(/\s+/).filter(Boolean)
  return all.filter((r) => {
    if (f.team && r.team !== f.team) return false
    if (f.kind && !kindsOf(r).includes(f.kind)) return false
    const text = [r.title, r.teamName, ...kindsOf(r), ...r.parts.flatMap((p) => p.files.map((x) => x.path))].join('\n').toLowerCase()
    return words.every((w) => text.includes(w))
  })
}
