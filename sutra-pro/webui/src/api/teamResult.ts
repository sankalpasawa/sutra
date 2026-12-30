/** Team result: what the Result and Files tabs of the native team page (`/team/:deptId`) read from the engine.
 *
 *  Routes (all answer for `?dept=` and, for a saved run, `&run=`; the reads need no token, the two POSTs do):
 *    GET  /api/artifacts/groups?dept=[&run=]                      engine/j2_artifacts.py `groups`: the rows (each with `real_runs`) and `main`
 *    GET  /api/run-output?dept=&id=[&run=]                        engine/api/run_output.py: the record `run_output/<id>.json` (schema run-output/1); 404 when none
 *    GET  /api/run-output/result?dept=&id=&limit=&offset=[&run=]  one part of the copied main result: JSON {text, offset, next, size, eof, name}
 *    GET  /api/run-output/result?dept=&id=[&run=]                 a picture result: its bytes, inline (an <img src>)
 *    GET  /api/run-output/result?dept=&id=[&run=]&download=1      the copied result as a download
 *    GET  /api/run-output/view?dept=&id=[&run=]                   the copied result as a page for a SANDBOXED frame (HTML, SVG)
 *    POST /api/run-output/open|folder?dept=[&run=]  {id}          open the file with the computer's own program / show it in its folder (token)
 *    GET  /api/artifacts?dept=[&run=]                             engine/j2_artifacts.py `listing`: {deliverables, records}, rows with `file`
 *    GET  /api/artifact?name=&dept=[&run=]                        one file's text (a file of the run's own list, at most 2 MB)
 *    GET  /view?name=&dept=[&run=]                                the same file as a page for a sandboxed frame
 *
 *  The mappers keep what the server sent and invent nothing: a missing field is its empty value, never a sample. */
import { api } from './client'

const enc = encodeURIComponent
const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)
const str = (v: unknown): string => (typeof v === 'string' ? v : '')
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])

const withRun = (run?: string): string => (run ? `&run=${enc(run)}` : '')

/** The most of a copied result one request asks for (run_output.json `chunk_bytes`: the server never sends more, so a larger ask is cut to this). */
export const RESULT_CHUNK = 262144
/** The bytes of one PAGE of a text result (the numbered pager of the Result tab). A request asks for a page plus `PAGE_SLACK` bytes, so a character that
 *  starts in the page and ends after it still arrives whole: the page and its slack must fit in one `RESULT_CHUNK`. */
export const RESULT_PAGE = 250000
/** The most bytes of one UTF-8 character that can stand past a page's last byte (a 4-byte character that starts on the page's last byte). */
export const PAGE_SLACK = 3
/** A document or a page larger than this is read as text, in parts, not shown in a frame (run_output.json `render_cap_bytes`). */
export const RENDER_CAP = 1048576

/* ---------------- the real runs of a team ---------------- */

/** One real run the team made (a receipt row of `/api/artifacts/groups` that names its record). */
export interface RealRun {
  /** The receipt id, `rr-<workflow>-<n>`: what every `run-output` route is asked by. */
  id: string
  workflow: string
  /** When the receipt was written (ISO), '' when it did not say. */
  t: string
  /** The exit code; null when the run was stopped at its time limit or did not say. */
  exit: number | null
  /** The main result's path in the owner's folder ('' when the run left no single result). */
  result: string
}

/** One earlier copy of a document the run kept (`site/<type>-v<N>.md`). */
export interface DocCopy {
  /** `v3`: the engine's own label. */
  label: string
  file: string
}

/** One row of the Documents group of `/api/artifacts/groups`: a design document (PRD, HLD, LLD) with the copies the run kept of it, or
 *  a folder of built files with the workflows whose checks named each file. */
export interface DocRow {
  id: string
  /** The type's tag: PRD, HLD, Agent PRD ... ('' when the row has none). */
  tag: string
  /** The document as it is now ('' for a folder). */
  docFile: string
  /** True when the newest kept copy is byte for byte the current document (the engine sets the row's own `file` then). */
  latestIsCurrent: boolean
  copies: DocCopy[]
  /** The workflow ids that wrote it. */
  madeIn: string[]
  /** A folder row's files, each with the workflows whose checks named it. */
  files: Array<{ file: string; name: string; madeBy: Array<{ id: string; name: string }> }>
}

export interface GroupsRead {
  /** The runs that have a record, oldest first (the last is the latest). */
  runs: RealRun[]
  /** The id of the output type the run made ('' when none). */
  main: string
  /** The Documents group's rows: what the document and code viewers say about who made a file and which copies the run kept. */
  docs: DocRow[]
}

const LINK = /^run_output\/(rr-[\w.-]+)\.json$/

/** The receipt id a row names, only when its `run_output` link and its `id` agree ('' otherwise: an id of another shape is never asked for). */
function idOf(r: Record<string, unknown>): string {
  const m = LINK.exec(str(r.run_output))
  return m && str(r.id) === m[1] ? m[1] : ''
}

const COPY = /^v\d+$/

/** The rows of the Documents group (`documents`), the ones that name a file. Pure. */
export function mapDocRows(raw: unknown): DocRow[] {
  const r = isObj(raw) ? raw : {}
  const out: DocRow[] = []
  for (const g of list(r.groups)) {
    if (!isObj(g) || g.id !== 'documents') continue
    for (const row of list(g.rows)) {
      if (!isObj(row) || !str(row.id)) continue
      out.push({
        id: str(row.id),
        tag: str(row.name),
        docFile: str(row.doc_file),
        latestIsCurrent: str(row.doc_file) !== '' && str(row.file) !== '',
        copies: list(row.docs).flatMap((c): DocCopy[] => (isObj(c) && COPY.test(str(c.label)) && str(c.file) ? [{ label: str(c.label), file: str(c.file) }] : [])),
        madeIn: list(row.made_in).map(str).filter(Boolean),
        files: list(row.files).flatMap((f) =>
          isObj(f) && str(f.file)
            ? [{ file: str(f.file), name: str(f.name), madeBy: list(f.made_by).flatMap((m) => (isObj(m) && str(m.id) ? [{ id: str(m.id), name: str(m.name) }] : [])) }]
            : [],
        ),
      })
    }
  }
  return out
}

/** The real runs with a record, from every row of every group; oldest first, ties in the order the server listed them. Pure. */
export function mapGroups(raw: unknown): GroupsRead {
  const r = isObj(raw) ? raw : {}
  const seen = new Set<string>()
  const runs: RealRun[] = []
  for (const g of list(r.groups)) {
    if (!isObj(g)) continue
    for (const row of list(g.rows)) {
      if (!isObj(row)) continue
      for (const rr of list(row.real_runs)) {
        if (!isObj(rr)) continue
        const id = idOf(rr)
        if (!id || seen.has(id)) continue
        seen.add(id)
        runs.push({ id, workflow: str(rr.workflow), t: str(rr.t), exit: typeof rr.exit === 'number' ? rr.exit : null, result: str(rr.result) })
      }
    }
  }
  const ordered = runs.map((x, i) => ({ x, i })).sort((a, b) => (a.x.t < b.x.t ? -1 : a.x.t > b.x.t ? 1 : a.i - b.i))
  return { runs: ordered.map((o) => o.x), main: str(r.main), docs: mapDocRows(raw) }
}

/** GET /api/artifacts/groups?dept=[&run=]. */
export async function fetchGroups(dept: string, run?: string): Promise<GroupsRead> {
  return mapGroups(await api.get<unknown>(`/api/artifacts/groups?dept=${enc(dept)}${withRun(run)}`))
}

/* ---------------- the record of one real run ---------------- */

export type RunStatus = 'passed' | 'partial' | 'failed' | 'not_judged' | ''
const STATUSES: readonly string[] = ['passed', 'partial', 'failed', 'not_judged']

/** The last lines a stream printed (redacted by the engine). */
export interface PrintedTail {
  tail: string
  linesTotal: number
  truncated: boolean
}

export interface MainResult {
  path: string
  size: number
  /** The engine kept a copy of it (at most 5 MB). */
  copied: boolean
  /** The copy is text (so it is read in parts); else a picture or a file with no preview. */
  text: boolean
  lines: number
}

export interface RunRecord {
  receipt: string
  status: RunStatus
  exit: number | null
  timedOut: boolean
  /** A real-data dry run: it read the real data and sent nothing. */
  dryRun: boolean
  /** The folder it wrote in, the home folder written `~` by the engine. */
  folderShown: string
  command: string[]
  startedAt: string
  endedAt: string
  stdout: PrintedTail
  stderr: PrintedTail
  created: string[]
  changed: string[]
  deleted: string[]
  filesTruncated: boolean
  main: MainResult | null
  /** The files the plan's `expect.created` names (several are listed and none is picked). */
  results: string[]
  summary: { text: string; by: string } | null
}

const mapTail = (raw: unknown): PrintedTail => {
  const r = isObj(raw) ? raw : {}
  return { tail: str(r.tail), linesTotal: num(r.lines_total), truncated: r.truncated === true }
}
const paths = (raw: unknown): string[] =>
  list(raw)
    .map((x) => (isObj(x) ? str(x.path) : ''))
    .filter(Boolean)

/** The record `run-output/1`, or null when it is anything else. Pure. */
export function mapRunRecord(raw: unknown): RunRecord | null {
  if (!isObj(raw) || raw.schema !== 'run-output/1') return null
  const files = isObj(raw.files) ? raw.files : {}
  const mr = isObj(raw.main_result) ? raw.main_result : null
  const sum = isObj(raw.summary) ? raw.summary : null
  const folderShown = str(raw.folder_shown) || str(raw.folder)
  const full = str(raw.folder)
  return {
    receipt: str(raw.receipt),
    status: (STATUSES.includes(str(raw.status)) ? str(raw.status) : '') as RunStatus,
    exit: typeof raw.exit === 'number' ? raw.exit : null,
    timedOut: raw.timed_out === true,
    dryRun: raw.dry_run === true,
    folderShown,
    command: list(raw.command).map(String),
    startedAt: str(raw.started_at),
    endedAt: str(raw.ended_at),
    stdout: mapTail(raw.stdout),
    stderr: mapTail(raw.stderr),
    created: paths(files.created),
    changed: paths(files.changed),
    deleted: paths(files.deleted),
    filesTruncated: raw.files_truncated === true,
    main: mr && str(mr.path) ? { path: str(mr.path), size: num(mr.size), copied: mr.copied === true, text: mr.text === true, lines: num(mr.lines) } : null,
    results: list(raw.results).map(String).filter(Boolean),
    summary: sum && str(sum.text) ? { text: tilde(full, folderShown, str(sum.text)), by: str(sum.by) } : null,
  }
}

/** The home folder is what the record's folder has before the part `folder_shown` writes after "~": a path under it reads "~/…", as the
 *  card's folder line does. A longer name that only starts the same way (/home/ann2 for /home/ann) is left as written. */
export function tilde(full: string, shown: string, text: string): string {
  if (shown[0] !== '~' || !full.endsWith(shown.slice(1))) return text
  const home = full.slice(0, full.length - shown.length + 1)
  if (home.length < 2) return text
  return text
    .split(home)
    .map((piece, i) => (i && !/^[\w.-]/.test(piece) ? '~' + piece : (i ? home : '') + piece))
    .join('')
}

/** GET /api/run-output?dept=&id=[&run=]: the record. An ApiError with status 404 means the run left no record the app can read. */
export async function fetchRunOutput(dept: string, id: string, run?: string): Promise<RunRecord | null> {
  return mapRunRecord(await api.get<unknown>(`/api/run-output?dept=${enc(dept)}&id=${enc(id)}${withRun(run)}`))
}

/** One part of a text result. */
export interface ResultPart {
  text: string
  offset: number
  next: number
  size: number
  eof: boolean
}

/** GET /api/run-output/result?dept=&id=&limit=&offset=[&run=]: at most `limit` bytes of the copied text result from `offset`, never half a character. */
export async function fetchRunOutputResult(dept: string, id: string, offset: number, limit: number, run?: string): Promise<ResultPart> {
  const raw = await api.get<unknown>(`/api/run-output/result?dept=${enc(dept)}&id=${enc(id)}&limit=${limit}&offset=${offset}${withRun(run)}`)
  const r = isObj(raw) ? raw : {}
  return { text: str(r.text), offset: num(r.offset), next: num(r.next), size: num(r.size), eof: r.eof === true }
}

/** The src of a picture result (its bytes, inline with their own media type). */
export const resultPictureSrc = (dept: string, id: string, run?: string): string => `/api/run-output/result?dept=${enc(dept)}&id=${enc(id)}${withRun(run)}`
/** The copied result as a download. */
export const resultDownloadHref = (dept: string, id: string, run?: string): string => `${resultPictureSrc(dept, id, run)}&download=1`
/** The copied result as a page for a sandboxed frame (HTML with no script, an SVG drawn as a picture). */
export const resultFrameSrc = (dept: string, id: string, run?: string): string => `/api/run-output/view?dept=${enc(dept)}&id=${enc(id)}${withRun(run)}`

export interface FileAction {
  ok: boolean
  /** The plain words to show when it is not ok. */
  error: string
}

/** POST /api/run-output/open|folder?dept=[&run=] {id} (token). The engine decides what may be opened and refuses in plain words (409
 *  `{ok:false, error}`); the body is read directly so those words survive (client.ts's ApiError does not carry this engine body). */
async function act(action: 'open' | 'folder', dept: string, id: string, run?: string): Promise<FileAction> {
  let res: Response
  try {
    res = await fetch(`/api/run-output/${action}?dept=${enc(dept)}${withRun(run)}`, {
      method: 'POST',
      headers: { 'X-Sutra-Token': api.token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ id }),
    })
  } catch {
    return { ok: false, error: 'The app is not responding.' }
  }
  let body: unknown = null
  try {
    body = await res.json()
  } catch {
    body = null
  }
  const b = isObj(body) ? body : {}
  if (res.ok && b.ok === true) return { ok: true, error: '' }
  return { ok: false, error: str(b.error) || 'The computer could not open it.' }
}

export const openRunOutput = (dept: string, id: string, run?: string): Promise<FileAction> => act('open', dept, id, run)
export const showRunOutputFolder = (dept: string, id: string, run?: string): Promise<FileAction> => act('folder', dept, id, run)

/* ---------------- the files of a run ---------------- */

/** One file of the run's own list (a deliverable or a record). */
export interface RunFile {
  /** What the team calls it. */
  name: string
  /** The file's path in the run's folder: what `/api/artifact` is asked by. */
  file: string
  /** page | doc | image | data | ... as the output type says. */
  form: string
  /** The output type it belongs to. */
  type: string
  /** The newest build the run kept of it (`site/<type>-v<N>.md`); null when the run keeps no versions of it. */
  version?: number | null
  /** When that version was written, as the engine says it (`2026-11-30T19:01:00`); '' when it did not say. */
  time?: string
  /** The workflows (`W-3`) whose output it is: who made it, for the viewer bar's check chip and its provenance. */
  workflows?: string[]
}

export interface FileList {
  deliverables: RunFile[]
  records: RunFile[]
}

/** The files of a list, each once. A run on Windows names some of its files a second time, with that computer's own separators. */
function mapRows(raw: unknown): RunFile[] {
  const seen = new Set<string>()
  const path = (d: unknown): string => (isObj(d) ? str(d.file).replaceAll('\\', '/') : '')
  return list(raw).flatMap((d): RunFile[] => {
    const file = path(d)
    if (!isObj(d) || !file || seen.has(file)) return []
    seen.add(file)
    const name = str(d.name) || str(d.label) || file
    return [
      {
        name: name.replaceAll('\\', '/') === file ? file : name,
        file,
        form: str(d.form),
        type: str(d.type),
        version: typeof d.version === 'number' && Number.isFinite(d.version) ? d.version : null,
        time: str(d.time),
        workflows: list(d.workflows).map(str).filter(Boolean),
      },
    ]
  })
}

export function mapFileList(raw: unknown): FileList {
  const r = isObj(raw) ? raw : {}
  return { deliverables: mapRows(r.deliverables), records: mapRows(r.records) }
}

/** GET /api/artifacts?dept=[&run=]: the deliverables and the records, with their files. */
export async function fetchFileList(dept: string, run?: string): Promise<FileList> {
  return mapFileList(await api.get<unknown>(`/api/artifacts?dept=${enc(dept)}${withRun(run)}`))
}

const fileQuery = (dept: string, name: string, run?: string): string => `name=${enc(name)}&dept=${enc(dept)}${withRun(run)}`

/** A file as a download or a text read (`/api/artifact`). */
export const fileSrc = (dept: string, name: string, run?: string): string => `/api/artifact?${fileQuery(dept, name, run)}`
/** The same file as a page, for a frame that is sandboxed (`sandbox=""`). */
export const fileFrameSrc = (dept: string, name: string, run?: string): string => `/view?${fileQuery(dept, name, run)}`

/** The page that a run builds, as the browser opens it (`/site/latest`): the newest version. */
export const siteHref = (dept: string, run?: string): string => `/site/latest?dept=${enc(dept)}${withRun(run)}`

/** GET /api/artifact?name=&dept=[&run=]: one file's text, served only from the run's own list (at most 2 MB). The route answers text/plain,
 *  not JSON, so it goes through fetch and carries the token as client.ts does. A refusal throws. */
export async function fetchFileText(dept: string, name: string, run?: string): Promise<string> {
  const res = await fetch(fileSrc(dept, name, run), { headers: { 'X-Sutra-Token': api.token }, cache: 'no-store' })
  if (!res.ok) throw new Error(`GET /api/artifact -> ${res.status}`)
  return res.text()
}
