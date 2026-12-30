/** New project: the owner names a project, may give it a folder of their own (and says what the
 *  team may do there), may add files, and may send its first request with a budget.
 *
 *  The contract, read from the backend (paths under sutra_app/orchestrator/):
 *
 *    POST /api/teams               {name, folder?, access?: "edit"|"read"} -> 201 {team: DepartmentOut, folder, access}
 *                                  TeamIn, api/teams.py -> TeamAdmin.create, team_admin.py
 *                                  A project is a team (D426): made by code, no model call, no credits. The folder is
 *                                  checked; without one the server makes Documents/Sutra Pro/<name>.
 *    POST /api/teams/{id}/files    {name, content_b64} -> 201 FileOut      api/project_context.py, UploadIn api/chat_v2.py (D451)
 *    POST /api/say?dept=           the first request, sent to the project like any other (D708)      hooks/useNewProject.ts
 *
 *  A refusal is the app's envelope {error: {code, message, details}} (errors.py, api/deps.py); a refusal of
 *  POST /api/teams names its field in `details.field`. */
import { api, ApiError } from './client'

/* ---------------- limits, each the server's own ---------------- */

/** A project name, after whitespace is collapsed (team_admin.py NAME_CHARS, clean_name). */
export const NAME_CHARS = 80
/** The longest request a run is given (MAX_REQUEST_CHARS, orchestrator/errors.py). A line of a chat may be longer. */
export const REQUEST_CHARS = 100000
/** The folder's path. TeamIn.folder takes up to 1100. */
export const FOLDER_CHARS = 1024
/** One file (connectors/attachments.py MAX_BYTES). */
export const MAX_FILE_BYTES = 20 * 1024 * 1024
/** Files of one project (project_context.py MAX_FILES). */
export const MAX_PROJECT_FILES = 50
/** Files that go with one request to a project that is there (SAY_FILES_MAX, engine/views.py). */
export const MAX_REQUEST_FILES = 10

/* ---------------- the kinds of file the store takes ----------------
 *
 *  POST /api/teams/{id}/files stores the bytes through the same AttachmentStore as every other
 *  attachment (connectors/attachments.py `AttachmentStore.save`), so a kind it will not take is refused
 *  here BEFORE anything is created. The lists are the server's own. */

/** TEXT_EXT, without the dot. */
export const TEXT_EXT: readonly string[] = [
  'txt', 'md', 'markdown', 'csv', 'tsv', 'json', 'jsonl', 'log', 'yaml', 'yml', 'toml', 'ini', 'xml', 'svg', 'html', 'htm',
  'css', 'js', 'jsx', 'ts', 'tsx', 'py', 'sql', 'sh', 'rb', 'go', 'java', 'rs', 'c', 'h', 'cc', 'cpp', 'hpp', 'cs',
  'php', 'swift', 'kt', 'scala', 'lua', 'r', 'tex', 'ipynb', 'tf', 'gradle', 'properties', 'conf', 'cfg', 'bat', 'ps1',
]
/** TEXT_NAMES: text by their whole name, with no extension. */
export const TEXT_NAMES: readonly string[] = ['makefile', 'dockerfile', 'readme', 'license']
/** The image and PDF types `sniff` knows. */
export const BINARY_EXT: readonly string[] = ['gif', 'jpeg', 'jpg', 'pdf', 'png', 'webp']
/** WORD_EXT: the one office format the store reads. */
export const WORD_EXT: readonly string[] = ['docx']
/** OFFICE_REFUSED: refused by name, with a sentence of their own. */
export const OFFICE_REFUSED: readonly string[] = ['xls', 'xlsx', 'ppt', 'pptx']
/** _BLOCKED: names that usually hold a secret are never stored as text. */
const SECRET_NAME = /^(\.env.*|id_rsa.*|credentials.*|.*\.pem|.*\.key)$/i
/** The extension, lower case and without the dot; '' for a name that has none (a leading dot is part
 *  of the name, not an extension: `.env` -> '', as os.path.splitext has it). */
export function extOf(name: string): string {
  const i = name.lastIndexOf('.')
  return i > 0 ? name.slice(i + 1).toLowerCase() : ''
}

/** Why a file of this name would be refused, in the few words that stand beside it, '' when the store takes it (connectors/attachments.py, `save`). */
export function checkFileType(rawName: string): string {
  const name = rawName.trim()
  const ext = extOf(name)
  if (OFFICE_REFUSED.includes(ext)) return 'save it as CSV or PDF'
  if (ext === 'doc') return 'save it as .docx'
  const takes =
    BINARY_EXT.includes(ext) ||
    WORD_EXT.includes(ext) ||
    (!SECRET_NAME.test(name) && (TEXT_EXT.includes(ext) || (ext === '' && TEXT_NAMES.includes(name.toLowerCase()))))
  return takes ? '' : 'not a kind it can read'
}

/* ---------------- files dropped on the box ---------------- */

/** Whether a drag carries files at all. A dragover that
 *  answers true is the one the page takes over, so the browser does not open the file instead. */
export function hasFiles(transfer: unknown): boolean {
  if (transfer === null || typeof transfer !== 'object') return false
  try {
    return Array.from((transfer as DataTransfer).types ?? []).includes('Files')
  } catch {
    return false
  }
}

/** The dropped files, or null for "this drop is not files". */
export function filesOf(transfer: unknown): File[] | null {
  if (transfer === null || typeof transfer !== 'object') return null
  const dt = transfer as DataTransfer
  let list: File[] = []
  try {
    list = Array.from(dt.files ?? []).filter(Boolean)
  } catch {
    list = []
  }
  if (list.length === 0 && dt.items) {
    try {
      list = Array.from(dt.items)
        .filter((i) => i && i.kind === 'file' && typeof i.getAsFile === 'function')
        .map((i) => i.getAsFile())
        .filter((f): f is File => Boolean(f))
    } catch {
      list = []
    }
  }
  return list.length ? list : null
}
export type Access = 'edit' | 'read'
/** What each answer means for the owner's own folder (`access`, connectors/workdir.py). */
export const ACCESS_SAYS: Record<Access, string> = { edit: 'The team may read and change it', read: 'The team may only read it' }

/* ---------------- request bodies (what this page sends) ---------------- */

/** TeamIn (api/teams.py). `access` goes only with a folder. */
export interface TeamIn {
  name: string
  folder?: string
  access?: Access
}

/* ---------------- pure helpers ---------------- */

const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)
const str = (v: unknown): string => (typeof v === 'string' ? v : '')

/** The name as the server keeps it: whitespace collapsed (clean_name). */
export const cleanName = (raw: string): string => raw.replace(/\s+/g, ' ').trim()

export interface FormInput {
  name: string
  /** The chosen folder, '' for none. */
  folder: string
  /** null while the trust question is open. */
  access: Access | null
  /** The folder path field is open with an unconfirmed path (a browser has no folder dialog). */
  editingFolder: boolean
  brief: string
  busy?: boolean
}

/** Create stays disabled until a name is typed (D426: 1 to 80 characters) and while a picked folder
 *  waits for its trust answer; a first request may be at most REQUEST_CHARS long. */
export function canCreate(f: FormInput): boolean {
  const name = cleanName(f.name)
  if (!name || name.length > NAME_CHARS || f.busy === true || f.editingFolder) return false
  if (f.folder.trim() && !f.access) return false
  return tooLong(f.brief) === ''
}

/** Why a request is too long to send, with the numbers and what to do; '' when it fits. The server counts letters as this does, an emoji once. */
export function tooLong(request: string): string {
  const words = request.trim(), letters = words.length > REQUEST_CHARS ? [...words].length : 0
  return letters > REQUEST_CHARS ? `Your request has ${letters.toLocaleString('en-US')} letters. ${REQUEST_CHARS.toLocaleString('en-US')} fit. Put the long part into a file.` : ''
}

/** The body of POST /api/teams. */
export function teamBody(name: string, folder: string, access: Access | null): TeamIn {
  const out: TeamIn = { name: cleanName(name) }
  const path = folder.trim()
  if (path) {
    out.folder = path
    out.access = access === 'read' ? 'read' : 'edit'
  }
  return out
}

/** The folder a project with no folder of its own gets, as the server stores it (`~/Documents/Sutra Pro/<name>`; on Windows it
 *  is shown from Documents on, with no `~`). '' until a name is typed: the folder is named for it. */
export function sutraFolder(name: string, win: boolean): string {
  const clean = cleanName(name)
  if (!clean) return ''
  return win ? ['Documents', 'Sutra Pro', clean].join('\\') : ['~', 'Documents', 'Sutra Pro', clean].join('/')
}

/** Why each chosen file would be refused, '' when it can go: the server's own rules, checked before anything is read, created or sent. Its size
 *  first, then its kind, then how many go along (`most`). */
export function checkFiles(files: ReadonlyArray<{ name: string; size: number }>, most = MAX_PROJECT_FILES): string[] {
  let ready = 0
  return files.map((f) => {
    let problem = ''
    if (!(f.size > 0)) problem = 'empty'
    else if (f.size > MAX_FILE_BYTES) problem = `over ${MAX_FILE_BYTES / (1024 * 1024)} MB`
    else if (checkFileType(f.name)) problem = checkFileType(f.name)
    else if (ready >= most) problem = `only ${most} go along`
    if (!problem) ready += 1
    return problem
  })
}

/** The field of the form that a refusal is about (`details.field` of the server's envelope); null when it is about none of them. */
export function refusedField(err: unknown): 'name' | 'folder' | null {
  const field = err instanceof ApiError && isObj(err.details) ? err.details.field : null
  return field === 'name' ? 'name' : field === 'folder' || field === 'access' ? 'folder' : null
}

/** What the page shows of the made project: POST /api/teams' answer (DepartmentOut, models.py). */
export interface TeamMade {
  id: string
  name: string
  folder: string
  access: Access
}

export function mapTeamMade(raw: unknown, typed: string): TeamMade {
  const r = isObj(raw) ? raw : {}
  const team = isObj(r.team) ? r.team : {}
  return {
    id: str(team.id),
    name: str(team.name) || cleanName(typed),
    folder: str(r.folder),
    access: r.access === 'read' ? 'read' : 'edit',
  }
}

/** The desktop app's folder dialog (desktop/src/preload.js: window.sutraDesktop.chooseFolder(), D125): the
 *  chosen absolute path, or null when closed. null in a browser, which can only take a typed path. */
export function desktopFolderPicker(host: unknown = typeof window === 'undefined' ? undefined : window): (() => Promise<string | null>) | null {
  const bridge = isObj(host) || typeof host === 'function' ? (host as { sutraDesktop?: unknown }).sutraDesktop : undefined
  if (!isObj(bridge) || typeof bridge.chooseFolder !== 'function') return null
  const choose = bridge.chooseFolder as () => unknown
  return async () => {
    const picked = await choose.call(bridge)
    return typeof picked === 'string' && picked.trim() ? picked.trim() : null
  }
}

/* ---------------- the calls ---------------- */

/** POST /api/teams: makes the project (its team, agents and folder) without a model call. */
export async function createTeam(body: TeamIn): Promise<TeamMade> {
  return mapTeamMade(await api.post<unknown>('/api/teams', body), body.name)
}

/** POST /api/teams/{id}/files: one file kept with the project; every run and chat of it can read it. */
export async function addProjectFile(teamId: string, name: string, contentB64: string): Promise<void> {
  await api.post(`/api/teams/${encodeURIComponent(teamId)}/files`, { name, content_b64: contentB64 })
}

/** A file's bytes as base64 (UploadIn.content_b64), read in the page. */
export function readBase64(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    if (typeof FileReader !== 'function') {
      reject(new Error('This browser cannot read files.'))
      return
    }
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('That file could not be read.'))
    reader.onload = () => resolve(String(reader.result).split(',').slice(1).join(','))
    reader.readAsDataURL(file)
  })
}
