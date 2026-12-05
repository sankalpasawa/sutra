/** The Library catalog: the finished work a team's runs produced (D475, D500, D501). The contract
 *  is the engine views (sutra_app/engine/views.py: `catalog` :498, `program_view` :579) and the
 *  routers sutra_app/engine/api/library.py (GET /api/catalog), files.py (GET /api/artifact, /view)
 *  and artifact_files.py (GET /api/artifact/program, POST /api/artifact/open|folder).
 *
 *    GET  /api/catalog?dept=                       the whole catalog; we read `artifacts` (Shelf 1,
 *                                                  this team's finished runs) and `library_artifacts`
 *    GET  /api/artifact?name=&run=&dept=           one file's TEXT (served only from the run's own list, <=2MB)
 *    GET  /view?name=&run=&dept=                    the same file as a readable page, for a sandboxed frame
 *    GET  /api/artifact/program?run=&type=&dept=   what a run recorded about the program it built (names only)
 *    POST /api/artifact/open   {name, run}          open one file with the computer's own program (token)
 *    POST /api/artifact/folder {name, run}          show that file in its folder (token)
 *
 *  Every engine route carries `?dept=` (the team). A file is named by its run and its path in the
 *  run's own artifact folder; the path never comes from the client untrusted — the server picks it
 *  out of the run's own list. */
import { api } from './client'

/* ---------------- wire shapes (views.run_artifacts :3129, views.catalog :498) ---------------- */

export interface LiveArtifactFile {
  path: string
  bytes?: number
  sha256?: string
}

export interface LiveArtifact {
  id: string
  run: string
  type: string
  label: string
  tag?: string
  data_file?: string | null
  listing?: { folder?: string; files?: LiveArtifactFile[] } | null
  business?: string
  business_type?: string
  date?: string
  mock?: unknown
  status?: string
  checks?: Record<string, unknown>
  file: string
  files?: string[]
  preview?: string | null
  sections?: unknown[]
  /** views.artifact_extra (:527): the form of the type, and whether that form makes a program. */
  form?: string | null
  is_program?: boolean
}

/** GET /api/catalog (views.catalog). We read the two shelves we show. */
export interface LiveCatalog {
  schema?: string
  artifacts?: LiveArtifact[]
  library_artifacts?: unknown[]
}

/** GET /api/artifact/program (views.program_view → program_facts.facts). */
export interface LiveProgram {
  run: string
  type: string
  program: {
    entry?: string[]
    command?: string[] | null
    folder?: string
    given?: string[]
    real_run?: { status?: string; time?: string | null } | null
    tests?: Array<{ file: string; pass?: boolean; time?: string | null; evidence?: string }>
  } | null
}

/* ---------------- UI shapes ---------------- */

export interface ArtifactFile {
  path: string
  bytes: number | null
}

export interface ArtifactCheck {
  label: string
  value: string
}

export interface Artifact {
  id: string
  run: string
  type: string
  label: string
  tag: string
  /** The artifact's folder (with trailing slash) when it is a folder of files, else ''. */
  folder: string
  /** The run-relative name of a single-file artifact, else ''. */
  file: string
  files: ArtifactFile[]
  dataFile: string | null
  business: string
  businessType: string
  date: string
  status: string
  isProgram: boolean
  form: string | null
  checks: ArtifactCheck[]
}

export interface Catalog {
  artifacts: Artifact[]
}

export type FileKind = 'frame' | 'markdown' | 'image' | 'text' | 'code' | 'table' | 'json' | 'download'

export interface ProgramFacts {
  entry: string[]
  command: string | null
  folder: string
  given: string[]
  realRun: { status: string; time: string | null } | null
  tests: Array<{ file: string; pass: boolean; time: string | null; evidence: string }>
}

export type FileRole = 'entry' | 'test' | 'code'

export interface GroupedFiles {
  scripts: Array<{ path: string; bytes: number | null; role: FileRole; test?: ProgramFacts['tests'][number] }>
  documents: ArtifactFile[]
  data: ArtifactFile[]
  other: ArtifactFile[]
}

/* ---------------- pure helpers ---------------- */

const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)
const str = (v: unknown): string => (typeof v === 'string' ? v : '')
const intOrNull = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

/** A plain path inside a run folder: no leading slash, no empty / dot / dot-dot part, no backslash/NUL
 *  (library_ext.js `plainPath`). */
export function plainPath(p: unknown): p is string {
  return (
    typeof p === 'string' &&
    p !== '' &&
    !p.startsWith('/') &&
    !p.split('/').some((x) => x === '' || x === '.' || x === '..') &&
    // eslint-disable-next-line no-control-regex
    !/[\\\u0000]/.test(p)
  )
}

/** The file's name in its run: "<folder>/<path>", or '' when either part is not a plain path
 *  (library_ext.js `fileName`). */
export function fileName(folder: string, path: string): string {
  const f = folder.replace(/\/+$/, '')
  return plainPath(f) && plainPath(path) ? `${f}/${path}` : ''
}

const extOf = (p: string): string => {
  const m = /\.([a-z0-9]+)$/.exec(p.split('/').pop()?.toLowerCase() ?? '')
  return m ? m[1] : ''
}

/** Only a finished WEBSITE or page a team built is shown in a (sandboxed) frame. A document, a table or a picture is never one. */
const FRAME = new Set(['html', 'htm'])
/** A picture, by extension, and the media type its bytes are shown as (the artifact route answers most of them as text/plain). */
const IMAGE_TYPES: ReadonlyMap<string, string> = new Map([
  ['png', 'image/png'], ['jpg', 'image/jpeg'], ['jpeg', 'image/jpeg'], ['gif', 'image/gif'], ['webp', 'image/webp'], ['svg', 'image/svg+xml'],
])
const TEXT = new Set(['txt', 'log'])
const CODE = new Set([
  'py', 'js', 'mjs', 'ts', 'tsx', 'jsx', 'sh', 'rb', 'go', 'rs', 'java', 'c', 'h', 'cpp', 'css', 'sql', 'yaml', 'yml', 'toml', 'ini',
])

/** Which viewer a file of an artifact uses: the page frame for a built page only, markdown.tsx for a document, an image, text, code, a
 *  paged table, JSON, or download. */
export function viewerFor(path: string): FileKind {
  const ext = extOf(path)
  if (FRAME.has(ext)) return 'frame'
  if (ext === 'md' || ext === 'markdown') return 'markdown'
  if (IMAGE_TYPES.has(ext)) return 'image'
  if (TEXT.has(ext)) return 'text'
  if (CODE.has(ext)) return 'code'
  if (ext === 'csv' || ext === 'tsv') return 'table'
  if (ext === 'json') return 'json'
  return 'download'
}

/** The media type a picture file is shown as ('' for anything that is not one). */
export const imageTypeOf = (path: string): string => IMAGE_TYPES.get(extOf(path)) ?? ''

/* program grouping (library_ext.js) */
const CODE_EXT = new Set([
  'py', 'js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx', 'sh', 'bash', 'zsh', 'rb', 'go', 'rs', 'java', 'kt', 'swift', 'c', 'h', 'cpp', 'hpp',
  'cs', 'php', 'pl', 'lua', 'r', 'sql', 'css', 'scss',
])
const DOC_EXT = new Set(['md', 'markdown', 'txt', 'rst', 'html', 'htm', 'pdf', 'docx', 'doc'])
const DATA_EXT = new Set(['json', 'jsonl', 'csv', 'tsv', 'yaml', 'yml', 'toml', 'ini', 'cfg', 'conf', 'env', 'xml', 'plist', 'properties', 'lock'])

/** Group a program's files by what the run recorded (library_ext.js `groupFiles`): Scripts (the entry
 *  script, the test scripts, then other code), Documents, Data and settings, Other files. Grouping is
 *  by the run's own record and the kind of file an extension is — a file's name is never looked at. */
export function groupFiles(files: readonly ArtifactFile[], program: ProgramFacts | null): GroupedFiles {
  const entry = new Set(program?.entry ?? [])
  const tests = new Map((program?.tests ?? []).filter((t) => typeof t.file === 'string').map((t) => [t.file, t]))
  const out: GroupedFiles = { scripts: [], documents: [], data: [], other: [] }
  for (const f of files) {
    if (!plainPath(f.path)) continue
    const ext = extOf(f.path)
    if (entry.has(f.path)) out.scripts.push({ path: f.path, bytes: f.bytes, role: 'entry' })
    else if (tests.has(f.path)) out.scripts.push({ path: f.path, bytes: f.bytes, role: 'test', test: tests.get(f.path) })
    else if (CODE_EXT.has(ext)) out.scripts.push({ path: f.path, bytes: f.bytes, role: 'code' })
    else if (DOC_EXT.has(ext)) out.documents.push(f)
    else if (DATA_EXT.has(ext)) out.data.push(f)
    else out.other.push(f)
  }
  const rank: Record<FileRole, number> = { entry: 0, test: 1, code: 2 }
  out.scripts.sort((a, b) => rank[a.role] - rank[b.role])
  return out
}

/** The owner's words for a run's checks (views.run_artifacts `checks`), as rows for the Summary shelf. */
function mapChecks(raw: unknown): ArtifactCheck[] {
  const c = isObj(raw) ? raw : {}
  const out: ArtifactCheck[] = []
  const wf = isObj(c.workflows) ? c.workflows : null
  if (wf && typeof wf.done === 'number' && typeof wf.of === 'number') out.push({ label: 'Workflows done', value: `${wf.done} of ${wf.of}` })
  const cond = isObj(c.conditions) ? c.conditions : null
  if (cond && typeof cond.met === 'number' && typeof cond.of === 'number') out.push({ label: 'Conditions met', value: `${cond.met} of ${cond.of}` })
  const dw = isObj(c.done_when) ? c.done_when : null
  if (dw && typeof dw.passed === 'number' && typeof dw.of === 'number') out.push({ label: 'Done-when passed', value: `${dw.passed} of ${dw.of}` })
  if (typeof c.data_valid === 'boolean') out.push({ label: 'Data valid', value: c.data_valid ? 'yes' : 'no' })
  return out
}

function mapArtifact(raw: LiveArtifact): Artifact {
  const folderRaw = raw.listing && typeof raw.listing.folder === 'string' ? raw.listing.folder : ''
  const files: ArtifactFile[] = (raw.listing?.files ?? [])
    .filter((f) => f && typeof f.path === 'string')
    .map((f) => ({ path: str(f.path), bytes: intOrNull(f.bytes) }))
  const file = str(raw.file)
  return {
    id: str(raw.id),
    run: str(raw.run),
    type: str(raw.type),
    label: str(raw.label) || str(raw.type),
    tag: str(raw.tag),
    folder: folderRaw ? `${folderRaw.replace(/\/+$/, '')}/` : file.endsWith('/') ? file : '',
    file: file.endsWith('/') ? '' : file,
    files,
    dataFile: typeof raw.data_file === 'string' && raw.data_file ? raw.data_file : null,
    business: str(raw.business),
    businessType: str(raw.business_type),
    date: str(raw.date),
    status: str(raw.status),
    isProgram: raw.is_program === true,
    form: typeof raw.form === 'string' ? raw.form : null,
    checks: mapChecks(raw.checks),
  }
}

/** GET /api/catalog → the finished-work artifacts, newest run first (the server already orders runs). */
export function mapCatalog(raw: unknown): Catalog {
  const c = isObj(raw) ? raw : {}
  const artifacts = (Array.isArray(c.artifacts) ? c.artifacts : [])
    .filter(isObj)
    .filter((a) => typeof a.run === 'string' && typeof a.type === 'string')
    .map((a) => mapArtifact(a as unknown as LiveArtifact))
  return { artifacts }
}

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

/** The same file as a readable page, for a sandboxed (`sandbox=""`) frame (library_ext.js `/view`). */
export const viewUrl = (dept: string, name: string, run: string): string => `/view?${fileQuery(name, run, dept)}`

/* ---------------- calls ---------------- */

const deptQ = (dept: string): string => (dept ? `?dept=${encodeURIComponent(dept)}` : '')

/** GET /api/catalog (read). */
export async function fetchCatalog(dept: string): Promise<Catalog> {
  return mapCatalog(await api.get<unknown>(`/api/catalog${deptQ(dept)}`))
}

/** GET /api/artifact (read): one file's text, served only from the run's own list (<=2MB). */
export async function fetchArtifactText(dept: string, name: string, run: string): Promise<string> {
  // the file route answers text/plain, not JSON — go through fetch and attach the token like client.ts.
  const res = await fetch(artifactUrl(dept, name, run), { headers: { 'X-Sutra-Token': api.token }, cache: 'no-store' })
  if (!res.ok) throw new Error(`GET /api/artifact -> ${res.status}`)
  return res.text()
}

/** GET /api/artifact (read): one picture's bytes, typed by its extension (the route answers most pictures as text/plain, which an
 *  <img> will not take for an SVG), served only from the run's own list (<=2MB). */
export async function fetchArtifactImage(dept: string, name: string, run: string): Promise<Blob> {
  const res = await fetch(artifactUrl(dept, name, run), { headers: { 'X-Sutra-Token': api.token }, cache: 'no-store' })
  if (!res.ok) throw new Error(`GET /api/artifact -> ${res.status}`)
  return new Blob([await res.arrayBuffer()], { type: imageTypeOf(name) })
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
