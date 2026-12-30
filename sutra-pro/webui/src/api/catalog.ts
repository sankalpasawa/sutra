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
import { api, refusalText } from './client'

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
  // the file route answers text/plain, not JSON — go through fetch and attach the token like client.ts.
  const res = await fetch(artifactUrl(dept, name, run), { headers: { 'X-Sutra-Token': api.token }, cache: 'no-store' })
  if (!res.ok) throw new Error(refusalText(res.status))
  return res.text()
}

/** GET /api/artifact/program (read): what the run recorded about a program; null when there is none. */
export async function fetchProgram(dept: string, run: string, type: string): Promise<ProgramFacts | null> {
  const q = `?run=${encodeURIComponent(run)}&type=${encodeURIComponent(type)}${deptAmp(dept)}`
  return mapProgram(await api.get<unknown>(`/api/artifact/program${q}`))
}

/** POST /api/artifact/open (token): open one file of the run with the computer's own program.
 *  The server decides what may be opened; its refusal comes back as plain words. */
export async function openArtifactFile(dept: string, name: string, run: string): Promise<{ ok: boolean; error: string }> {
  return callFileAction('open', dept, name, run)
}

/** POST /api/artifact/folder (token): show that file in its folder. */
export async function showArtifactInFolder(dept: string, name: string, run: string): Promise<{ ok: boolean; error: string }> {
  return callFileAction('folder', dept, name, run)
}

async function callFileAction(
  action: 'open' | 'folder',
  dept: string,
  name: string,
  run: string,
): Promise<{ ok: boolean; error: string }> {
  // a refusal is 409 {ok:false, error:"<plain words>"} — read the body directly so those words survive
  // (client.ts's ApiError does not carry this engine body). The token is attached as client.ts does.
  let res: Response
  try {
    res = await fetch(`/api/artifact/${action}${deptQ(dept)}`, {
      method: 'POST',
      headers: { 'X-Sutra-Token': api.token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, run }),
    })
  } catch {
    return { ok: false, error: 'The app is not responding.' }
  }
  let data: unknown = null
  try {
    data = await res.json()
  } catch {
    data = null
  }
  const body = isObj(data) ? data : {}
  if (res.ok && body.ok === true) return { ok: true, error: '' }
  const error = typeof body.error === 'string' && body.error && body.error !== 'dept_required' ? body.error : 'The computer could not open it.'
  return { ok: false, error }
}
