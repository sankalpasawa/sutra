/** The files of a finished run, as the computer has them: what may be done with one, and what the run recorded about a program it made. The
 *  contract is sutra_app/engine/api/files.py and artifact_files.py.
 *
 *    GET  /api/artifact?name=&run=&dept=           one file's text (served only from the run's own list, at most 2 MB)
 *    GET  /api/artifact/program?run=&type=&dept=   what a run recorded about the program it built (names only)
 *    POST /api/artifact/open   {name, run}         open one file with the computer's own program (token)
 *    POST /api/artifact/folder {name, run}         show that file in its folder (token)
 *
 *  Every engine route carries `?dept=` (the team). A file is named by its run and its path in the run's own folder. */
import { extOf } from '../lib/files'
import { api } from './client'

export interface ProgramFacts {
  entry: string[]
  command: string | null
  folder: string
  given: string[]
  realRun: { status: string; time: string | null } | null
  tests: Array<{ file: string; pass: boolean; time: string | null; evidence: string }>
}

/* ---------------- pure helpers ---------------- */

const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)
const str = (v: unknown): string => (typeof v === 'string' ? v : '')
/** A picture, by extension, and the media type its bytes are shown as (the artifact route answers most of them as text/plain). */
const IMAGE_TYPES: ReadonlyMap<string, string> = new Map([
  ['png', 'image/png'], ['jpg', 'image/jpeg'], ['jpeg', 'image/jpeg'], ['gif', 'image/gif'], ['webp', 'image/webp'], ['svg', 'image/svg+xml'],
])
/** The media type a picture file is shown as ('' for anything that is not one). */
export const imageTypeOf = (path: string): string => IMAGE_TYPES.get(extOf(path)) ?? ''

export function mapProgram(raw: unknown): ProgramFacts | null {
  const top = isObj(raw) ? raw : {}
  const p = isObj(top.program) ? top.program : null
  if (!p) return null
  const rr = isObj(p.real_run) ? p.real_run : null
  return {
    entry: (Array.isArray(p.entry) ? p.entry : []).filter((x): x is string => typeof x === 'string'),
    command: Array.isArray(p.command) ? p.command.map(String).join(' ') : null,
    folder: str(p.folder),
    given: (Array.isArray(p.given) ? p.given : []).filter((x): x is string => typeof x === 'string'),
    realRun: rr ? { status: str(rr.status), time: typeof rr.time === 'string' ? rr.time : null } : null,
    tests: (Array.isArray(p.tests) ? p.tests : [])
      .filter(isObj)
      .map((t) => ({ file: str(t.file), pass: t.pass === true, time: typeof t.time === 'string' ? t.time : null, evidence: str(t.evidence) })),
  }
}

/* ---------------- URLs ---------------- */

const deptAmp = (dept: string): string => (dept ? `&dept=${encodeURIComponent(dept)}` : '')
const fileQuery = (name: string, run: string, dept: string): string =>
  `name=${encodeURIComponent(name)}&run=${encodeURIComponent(run)}${deptAmp(dept)}`

/** The raw file, for a download link (library_ext.js `fileUrl('/api/artifact', ...)`). */
export const artifactUrl = (dept: string, name: string, run: string): string => `/api/artifact?${fileQuery(name, run, dept)}`

/* ---------------- calls ---------------- */

const deptQ = (dept: string): string => (dept ? `?dept=${encodeURIComponent(dept)}` : '')

/** GET /api/artifact (read): one file's text, served only from the run's own list (<=2MB). */
export async function fetchArtifactText(dept: string, name: string, run: string): Promise<string> {
  return (await api.raw(artifactUrl(dept, name, run))).text()
}

/** GET /api/artifact/program (read): what the run recorded about a program; null when there is none. */
export async function fetchProgram(dept: string, run: string, type: string): Promise<ProgramFacts | null> {
  const q = `?run=${encodeURIComponent(run)}&type=${encodeURIComponent(type)}${deptAmp(dept)}`
  return mapProgram(await api.get<unknown>(`/api/artifact/program${q}`))
}

export interface FileAction {
  ok: boolean
  /** The plain words to show when it is not ok. */
  error: string
}

/** Asks the computer to open a file or to show it in its folder. The engine decides what may be opened, and its refusal (409 `{ok: false, error}`) comes back
 *  as its own words. */
export async function fileAction(path: string, body: object): Promise<FileAction> {
  try {
    await api.post(path, body)
    return { ok: true, error: '' }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'The computer could not open it.' }
  }
}

/** POST /api/artifact/open (token): open one file of the run with the computer's own program. */
export const openArtifactFile = (dept: string, name: string, run: string): Promise<FileAction> => fileAction(`/api/artifact/open${deptQ(dept)}`, { name, run })
/** POST /api/artifact/folder (token): show that file in its folder. */
export const showArtifactInFolder = (dept: string, name: string, run: string): Promise<FileAction> => fileAction(`/api/artifact/folder${deptQ(dept)}`, { name, run })
