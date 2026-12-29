/** New project: the owner names a project, may give it a folder of their own (and says what the
 *  team may do there), may add files, and may send its first request with a budget.
 *
 *  The contract, read from the backend (paths under sutra_app/orchestrator/):
 *
 *    POST /api/teams               {name, folder?, access?: "edit"|"read"} -> 201 {team: DepartmentOut, folder, access}
 *                                  api/teams.py:25-29 (TeamIn, closed), :55-58 (route), team_admin.py:124-142 (create).
 *                                  A project is a team (D426): made by code, no model call, no credits. The folder is
 *                                  checked (team_admin.py:282-286); without one the server makes Documents/Sutra Pro/<name>.
 *    POST /api/teams/{id}/files    {name, content_b64} -> 201 FileOut      api/project_context.py:127-137, UploadIn api/chat_v2.py:85-87 (D451)
 *    POST /api/projects            {client_id, text, team_id, usd_budget?, failure_policy?, decide_for_me?} -> 202 {message_id, turn, duplicate: false, client_id}
 *                                  a repeated client_id -> 200 {duplicate: true, message_id, client_id}
 *                                  api/projects.py (StartBody, closed and strict; the route, D326). It has no name or folder field.
 *                                  `team_id` is the id POST /api/teams just answered: the first request is planned INSIDE the team it
 *                                  made, so a new project is its own world and never runs in an older team.
 *                                  `usd_budget` is the Budget chip's dollars at API price for this one request (D423, carried by
 *                                  this route since D516). The route's work-credits `budget` is never sent from here (D423).
 *    GET  /api/projects?client_id= -> ProjectOut[]   the project that POST started; [] until its plan is made (api/projects.py:132-142, D334)
 *    GET  /api/chats/cs_org/messages?after=<message_id - 1> -> MessagePage   the request is the owner's line `message_id` of the org chat: its `state`
 *                                  turns `error` when the plan could not be made, with the reason as the next `kind: "error"` line (`planFailureOf`)
 *
 *  This is how the old Create project box sends the same choices (sutra_app/ui/static/js/create_project.js:42-51, :218).
 *  A refusal is the app's envelope {error: {code, message, details}} (errors.py:92-93, api/deps.py:81-86); a refusal of
 *  POST /api/teams names its field in `details.field` (team_admin.py:57-59, 120, 151, 263, 286). */
import { api, ApiError } from './client'
import { fetchChatHistory } from './chat'
import { fetchEngineSettings, fmtUsd } from './engineSettings'
import { ORG_SESSION_ID } from './orgChat'

/* ---------------- limits, each the server's own ---------------- */

/** A project name, after whitespace is collapsed (team_admin.py:39, clean_name :53-60). */
export const NAME_CHARS = 80
/** StartBody.text (api/projects.py:68). */
export const BRIEF_CHARS = 200000 // D638: as long as a message (was 8000)
/** The folder field of the old box (create_project.js:72); TeamIn.folder takes up to 1100 (api/teams.py:28). */
export const FOLDER_CHARS = 1024
/** One file (connectors/attachments.py:29, its sentence at :117). */
export const MAX_FILE_BYTES = 20 * 1024 * 1024
/** Files of one project (orchestrator/project_context.py:29; the old box's sentence, create_project.js:105). */
export const MAX_PROJECT_FILES = 50

/* ---------------- the kinds of file the store takes ----------------
 *
 *  POST /api/teams/{id}/files stores the bytes through the same AttachmentStore as every other
 *  attachment (api/project_context.py:137-144 -> connectors/attachments.py `AttachmentStore.save`),
 *  so a kind it will not take is refused here BEFORE anything is created — the old box did exactly
 *  this with ChatSearch.checkFile (create_project.js:105, chat_search.js:87-97), and its lists are
 *  the server's own (connectors/attachments.py:30-38, `limits()` :49-51). */

/** TEXT_EXT (connectors/attachments.py:30-34), without the dot. */
export const TEXT_EXT: readonly string[] = [
  'txt', 'md', 'markdown', 'csv', 'tsv', 'json', 'jsonl', 'log', 'yaml', 'yml', 'toml', 'ini', 'xml', 'html', 'htm',
  'css', 'js', 'jsx', 'ts', 'tsx', 'py', 'sql', 'sh', 'rb', 'go', 'java', 'rs', 'c', 'h', 'cc', 'cpp', 'hpp', 'cs',
  'php', 'swift', 'kt', 'scala', 'lua', 'r', 'tex', 'ipynb', 'tf', 'gradle', 'properties', 'conf', 'cfg', 'bat', 'ps1',
]
/** TEXT_NAMES: text by their whole name, with no extension (connectors/attachments.py:35). */
export const TEXT_NAMES: readonly string[] = ['makefile', 'dockerfile', 'readme', 'license']
/** The image and PDF types `sniff` knows (connectors/attachments.py:29, `limits()` :51). */
export const BINARY_EXT: readonly string[] = ['gif', 'jpeg', 'jpg', 'pdf', 'png', 'webp']
/** WORD_EXT: the one office format the store reads (connectors/attachments.py:36). */
export const WORD_EXT: readonly string[] = ['docx']
/** OFFICE_REFUSED: refused by name, with a sentence of their own (connectors/attachments.py:37). */
export const OFFICE_REFUSED: readonly string[] = ['xls', 'xlsx', 'ppt', 'pptx']
/** _BLOCKED (connectors/attachments.py:38): names that usually hold a secret are never stored as text. */
const SECRET_NAME = /^(\.env.*|id_rsa.*|credentials.*|.*\.pem|.*\.key)$/i
/** _KINDS (connectors/attachments.py:41), the words in the server's own refusal. */
export const KINDS = 'images, PDFs, Word and text files'

/** The extension, lower case and without the dot; '' for a name that has none (a leading dot is part
 *  of the name, not an extension: `.env` -> '', as in chat_search.js:33 and os.path.splitext). */
export function extOf(name: string): string {
  const i = name.lastIndexOf('.')
  return i > 0 ? name.slice(i + 1).toLowerCase() : ''
}

/** Why a file of this name would be refused, '' when the store takes it. The server's own sentences,
 *  without the name in front of them (the page writes the name once; see `fileLine`):
 *  connectors/attachments.py:128-146, the old box's check chat_search.js:87-97. */
export function checkFileType(rawName: string): string {
  const name = rawName.trim()
  const ext = extOf(name)
  if (OFFICE_REFUSED.includes(ext)) return 'Excel and PowerPoint files cannot be attached. Save it as CSV or PDF, or paste the text.'
  if (ext === 'doc') return 'Save it as a .docx Word file to attach it.'
  const takes =
    BINARY_EXT.includes(ext) ||
    WORD_EXT.includes(ext) ||
    (!SECRET_NAME.test(name) && (TEXT_EXT.includes(ext) || (ext === '' && TEXT_NAMES.includes(name.toLowerCase()))))
  return takes ? '' : `Only ${KINDS} can be attached.`
}

/* ---------------- files dropped on the box (create_project.js:266-273) ---------------- */

/** Whether a drag carries files at all — AttachBar.hasFiles (attach_bar.js:80-83). A dragover that
 *  answers true is the one the page takes over, so the browser does not open the file instead. */
export function hasFiles(transfer: unknown): boolean {
  if (transfer === null || typeof transfer !== 'object') return false
  try {
    return Array.from((transfer as DataTransfer).types ?? []).includes('Files')
  } catch {
    return false
  }
}

/** The dropped files, or null for "this drop is not files" — AttachBar.filesOf (attach_bar.js:70-78). */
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
/** What the old box says when a call fails without a sentence of its own (create_project.js:25). */
export const FAILED = 'That did not work. Try again.'

export type Access = 'edit' | 'read'
/** The two answers to "Allow Sutra Pro's team to read and edit files in <path>?" (create_project.js:24; connectors/workdir.py:57). */
export const ACCESS_WORDS: Record<Access, string> = { edit: 'Read and edit', read: 'Read only' }

export const ACCESS_SAYS: Record<Access, string> = { edit: 'The team may read and change it', read: 'The team may only read it' }

/* ---------------- request bodies (what this page sends) ---------------- */

/** TeamIn (api/teams.py:25-29). `access` goes only with a folder, as in the old box. */
export interface TeamIn {
  name: string
  folder?: string
  access?: Access
}

/** The fields of StartBody this page sends; failure_policy and decide_for_me keep their defaults. */
export interface StartIn {
  client_id: string
  text: string
  /** The team POST /api/teams made for this project (its `team.id`): the server plans the request inside it. */
  team_id: string
  /** D516: the Budget chip's dollars for this one request. Left out for the team's own default. */
  usd_budget?: number
}

/* ---------------- pure helpers ---------------- */

const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)
const str = (v: unknown): string => (typeof v === 'string' ? v : '')

/** The name as the server keeps it: whitespace collapsed (team_admin.py:55). */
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
 *  waits for its trust answer (create_project.js:35-40); a first request may be at most BRIEF_CHARS long. */
export function canCreate(f: FormInput): boolean {
  const name = cleanName(f.name)
  if (!name || name.length > NAME_CHARS || f.busy === true || f.editingFolder) return false
  if (f.folder.trim() && !f.access) return false
  const brief = f.brief.trim()
  if (brief.length > BRIEF_CHARS) return false
  return true
}

/** The body of POST /api/teams, as the old box builds it (create_project.js:42-51). */
export function teamBody(name: string, folder: string, access: Access | null): TeamIn {
  const out: TeamIn = { name: cleanName(name) }
  const path = folder.trim()
  if (path) {
    out.folder = path
    out.access = access === 'read' ? 'read' : 'edit'
  }
  return out
}

/** The body of POST /api/projects, or null when there is no first request. The ONE builder of a first request for a just-made team
 *  (the form, Asha and a dropped folder all send it through `useNewProject`): it always names the team (`team_id`, the id
 *  POST /api/teams answered), so the request is planned inside the new team and never in an older one. Nothing else is sent for a
 *  default: no `usd_budget` unless the owner set an amount on the Budget chip (D423, D516) — an absent
 *  field means the team's own budget. No credits are ever sent (D423). */
export function startBody(brief: string, clientId: string, teamId: string, usd: number | null = null): StartIn | null {
  const text = brief.trim()
  if (!text) return null
  return {
    client_id: clientId,
    text,
    team_id: teamId,
    ...(usd == null ? {} : { usd_budget: usd }),
  }
}

/** A client_id the server accepts (^[A-Za-z0-9_-]{8,64}$, api/projects.py:67); kept for a retry, so a
 *  second send of the same request starts nothing (D326). */
export function newClientId(): string {
  const raw =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `web-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`
  return raw.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64)
}

/** Where a project with no chosen folder keeps its work (team_admin.py:288-294; the old box's words, create_project.js:30-33).
 *  Before a name is typed the folder has none yet, so the line says it will be named after the project instead of printing a placeholder. */
export function savedIn(name: string, win: boolean): string {
  const clean = cleanName(name)
  if (!clean) return 'Saved in ' + ['Documents', 'Sutra Pro'].join(win ? '\\' : '/') + ', in a folder named after the project'
  return 'Saved in ' + ['Documents', 'Sutra Pro', clean].join(win ? '\\' : '/')
}

/** The folder a project with no folder of its own gets, as the server stores it (`~/Documents/Sutra Pro/<name>`; on Windows the old box
 *  wrote it from Documents, with no `~`). '' until a name is typed: the folder is named for it. */
export function sutraFolder(name: string, win: boolean): string {
  const clean = cleanName(name)
  if (!clean) return ''
  return win ? ['Documents', 'Sutra Pro', clean].join('\\') : ['~', 'Documents', 'Sutra Pro', clean].join('/')
}

/* ---------------- what Sutra will and will not do on its own for this project ----------------
 *
 *  The confirmation after Create says only what the settings of THIS project say. GET /api/engine/settings?dept=<team id> answers
 *  `effective` = the values a run of that team reads (engine/api/settings.py settings_view: defaults < all-teams file < the team's file),
 *  and that includes the locked ones. D452 (docs/DECISIONS.md:3201): a planned real run goes without approval, so "nothing runs until
 *  you say yes" is never written here. What a team does ask for is a decision, a permission, or a limit it hits (api/projects.py
 *  approvals; the usd_budget hint, engineSettings.ts), and what an email does is `send_mode` (engine/j2_send.py MODES). */

export type SendMode = 'dry-run' | 'mock' | 'live'

/** The three settings the confirmation reads; null for one the answer did not hold in a readable form. */
export interface RunPromises {
  /** `effective.usd_budget`: what one run may use, in dollars at API price. */
  usd: number | null
  /** `effective.send_mode` (locked). */
  send: SendMode | null
  /** `effective.decide_for_me`: the team answers its own questions with the suggested option. */
  decideForMe: boolean | null
}

/** Pure: GET /api/engine/settings?dept= -> the three settings, each null when it is missing or not of the type the engine writes. */
export function runPromisesOf(raw: unknown): RunPromises {
  const eff = isObj(raw) && isObj(raw.effective) ? raw.effective : {}
  const usd = eff.usd_budget
  const send = eff.send_mode
  return {
    usd: typeof usd === 'number' && Number.isFinite(usd) && usd > 0 ? usd : null,
    send: send === 'dry-run' || send === 'mock' || send === 'live' ? send : null,
    decideForMe: typeof eff.decide_for_me === 'boolean' ? eff.decide_for_me : null,
  }
}

/** Pure: the sentences of the confirmation, in order, each one a fact of the settings (nothing for a setting that could not be read).
 *  `usd` is the amount the owner set on the Budget chip for this one request, null when they left the team's own. */
export function runPromiseLines(p: RunPromises, usd: number | null): string[] {
  const lines: string[] = []
  if (usd != null) lines.push(`This request may use up to ${fmtUsd(usd)} (API price) and asks you before it goes over.`)
  else if (p.usd != null) lines.push(`A run stays inside ${fmtUsd(p.usd)} (API price) and asks you before it goes over.`)
  if (p.decideForMe === true) lines.push('Decide for me is on for this team: it answers its own questions with the suggested option.')
  else if (p.decideForMe === false) lines.push('When the team needs a decision or hits a limit, it asks you in Attention and waits.')
  if (p.send === 'dry-run') lines.push('Emails Sutra writes are drafts: nothing is sent. A program a team builds asks you before it sends anything.')      // R-33: send_mode covers Sutra's own emails; a built program's real run has its own send question
  else if (p.send === 'live') lines.push('Emails a team writes are sent for real, because the locked setting send_mode is live.')
  else if (p.send === 'mock') lines.push('Emails a team writes are not sent: send_mode is mock, which only records them.')
  return lines
}

/** GET /api/engine/settings?dept=<team id> (a read: no token): what a run of the new project will use. */
export async function fetchRunPromises(teamId: string): Promise<RunPromises> {
  return runPromisesOf(await fetchEngineSettings(teamId))
}

/** Why each chosen file would be refused, '' when it can go: the server's own sentences, checked before
 *  anything is read, created or sent (connectors/attachments.py:115-146; create_project.js:105). Size
 *  first, then the kind, then the project's ceiling — the order the old box checked in (a refused kind
 *  is a failed chip whatever else is waiting, chat_search.js:87-97 before the count). */
export function checkFiles(files: ReadonlyArray<{ name: string; size: number }>): string[] {
  let ready = 0
  return files.map((f) => {
    let problem = ''
    if (!(f.size > 0)) problem = 'That file is empty'
    else if (f.size > MAX_FILE_BYTES) problem = 'Files can be up to 20 MB'
    else if (checkFileType(f.name)) problem = checkFileType(f.name)
    else if (ready >= MAX_PROJECT_FILES) problem = `A project can hold ${MAX_PROJECT_FILES} files.`
    if (!problem) ready += 1
    return problem
  })
}

/** One line of the files that could not be added: the server's sentence often starts with the name already. */
export function fileLine(name: string, message: string): string {
  return message.startsWith(name) ? message : `${name}: ${message}`
}

/* ---------------- what a chip says about a file (attach_bar.js:42-50, :57-66) ---------------- */

const SIZE_UNITS = ['B', 'KB', 'MB'] as const

/** A file's size in the chip's own words — AttachBar.size (attach_bar.js:42-47): bytes whole,
 *  KB and MB to one decimal, anything that is not a finite size 0 B. */
export function fileSize(bytes: number): string {
  let v = Number.isFinite(bytes) ? Math.max(0, bytes) : 0
  let i = 0
  while (v >= 1024 && i < SIZE_UNITS.length - 1) {
    v /= 1024
    i += 1
  }
  return `${i === 0 ? String(Math.round(v)) : v.toFixed(1)} ${SIZE_UNITS[i]}`
}

export type FileKind = 'image' | 'pdf' | 'text'

/** The images a name alone marks as one (attach_bar.js:38). */
const IMAGE_EXT = /\.(png|jpe?g|gif|webp)$/i

/** What a file is, from its name — AttachBar.kindOf (attach_bar.js:50) with nothing uploaded yet,
 *  so the server's own `kind` is not there to ask: image, pdf, else text. */
export function fileKind(name: string): FileKind {
  if (IMAGE_EXT.test(name.trim())) return 'image'
  if (/\.pdf$/i.test(name.trim())) return 'pdf'
  return 'text'
}

/** The three letters the kind tile shows — AttachBar's TILE (attach_bar.js:39). */
export const KIND_TILE: Record<FileKind, string> = { image: 'IMG', pdf: 'PDF', text: 'TXT' }

export type RefusalField = 'name' | 'folder' | 'access'

export interface Refusal {
  status: number
  code: string
  message: string
  field: RefusalField | null
}

/** The app's error envelope → its code, its sentence and the field it is about. */
export function refusalOf(status: number, body: unknown): Refusal {
  const err = isObj(body) && isObj(body.error) ? body.error : null
  const details = err && isObj(err.details) ? err.details : null
  const f = details ? details.field : undefined
  return {
    status,
    code: str(err?.code),
    message: str(err?.message).trim() || FAILED,
    field: f === 'name' || f === 'folder' || f === 'access' ? f : null,
  }
}

/** A refused write, with what the server said. Still an ApiError for callers that only check that. */
export class RefusedError extends ApiError {
  readonly code: string
  readonly field: RefusalField | null

  constructor(r: Refusal) {
    super(r.status, r.message)
    this.name = 'RefusedError'
    this.code = r.code
    this.field = r.field
  }
}

/** What the page shows of the made project: POST /api/teams' answer (api/teams.py:58; DepartmentOut models.py:635-643). */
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

export interface StartAccepted {
  duplicate: boolean
  turn: 'started' | 'queued' | null
  /** The owner's line of this request in the org chat (`cs_org`): where the server later says whether the plan could be made. null when the answer carried none. */
  messageId: number | null
}

/** POST /api/projects' answer: 202 {message_id, turn, duplicate: false} or 200 {duplicate: true, message_id} (api/projects.py:152-157; Accepted models.py:587-589). */
export function mapStartAccepted(raw: unknown): StartAccepted {
  const r = isObj(raw) ? raw : {}
  return {
    duplicate: r.duplicate === true,
    turn: r.turn === 'started' || r.turn === 'queued' ? r.turn : null,
    messageId: typeof r.message_id === 'number' && Number.isInteger(r.message_id) && r.message_id >= 1 ? r.message_id : null,
  }
}

/** The id of the project a POST started (GET /api/projects?client_id=, ProjectOut models.py:787-803), null until it exists. */
export function firstProjectId(rows: unknown): string | null {
  if (!Array.isArray(rows)) return null
  const first: unknown = rows[0]
  return isObj(first) && str(first.id) ? str(first.id) : null
}

/* ---------------- when the plan of a first request ends without a project ---------------- */

/** How long the confirmation waits for a project with no word from the server: a plan may be stuck, or the stream may have dropped, and the
 *  button must never stay disabled for ever. After this the button opens the team's page and says so (120 seconds). */
export const PLAN_WAIT_MS = 120_000

/** Pure: GET /api/chats/cs_org/messages?after=<message_id - 1> -> why the plan of the owner's line `messageId` ended with no project, or null while it has not.
 *
 *  A first request is the owner's line `messageId` of the org chat. When its plan cannot be made the server turns that line's `state` to `error` and
 *  writes the reason as an agent line of `kind: "error"` after it (agent/runner.py `_write_cards`, `_finish_error`; `recover()` does the same for a line an
 *  app that stopped left pending). So only THIS line counts: another request's `error` is not this plan's. The sentence is the server's own, the newest
 *  error line after this one (the queue runs one request at a time, so it is the one written with this line's state); '' when the page holds none. */
export function planFailureOf(page: unknown, messageId: number): string | null {
  const rows: unknown[] = isObj(page) && Array.isArray(page.messages) ? page.messages : []
  const mine = rows.find((r) => isObj(r) && r.id === messageId && r.role === 'user')
  if (!isObj(mine) || mine.state !== 'error') return null
  for (let i = rows.length - 1; i >= 0; i -= 1) {
    const r = rows[i]
    if (isObj(r) && typeof r.id === 'number' && r.id > messageId && r.role === 'agent' && r.kind === 'error') return str(r.text).trim()
  }
  return ''
}

/** GET /api/chats/cs_org/messages from the owner's line on (a read: no token): see `planFailureOf`. */
export async function fetchPlanFailure(messageId: number): Promise<string | null> {
  return planFailureOf(await fetchChatHistory(ORG_SESSION_ID, messageId - 1), messageId)
}

export const isWindows = (platform: string = typeof navigator === 'undefined' ? '' : navigator.platform): boolean =>
  /Win/i.test(platform)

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

/** A write that keeps the server's refusal: the shared client keeps only the status, and the page needs
 *  the sentence and the field. Same token header as api.post (D81). */
async function post(path: string, body: unknown): Promise<unknown> {
  let res: Response
  try {
    res = await fetch(path, {
      method: 'POST',
      headers: { 'X-Sutra-Token': api.token, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
  } catch {
    throw new RefusedError({ status: 0, code: 'network', message: FAILED, field: null })
  }
  if (!res.ok) {
    let parsed: unknown = null
    try {
      parsed = await res.json()
    } catch {
      parsed = null
    }
    throw new RefusedError(refusalOf(res.status, parsed))
  }
  try {
    return await res.json()
  } catch {
    return null
  }
}

/** POST /api/teams: makes the project (its team, agents and folder) without a model call. */
export async function createTeam(body: TeamIn): Promise<TeamMade> {
  return mapTeamMade(await post('/api/teams', body), body.name)
}

/** POST /api/teams/{id}/files: one file kept with the project; every run and chat of it can read it. */
export async function addProjectFile(teamId: string, name: string, contentB64: string): Promise<void> {
  await post(`/api/teams/${encodeURIComponent(teamId)}/files`, { name, content_b64: contentB64 })
}

/** POST /api/projects: the first request, in the owner's words, with its dollar budget when one was set. This starts work (a planner call). */
export async function startFirstRequest(body: StartIn): Promise<StartAccepted> {
  return mapStartAccepted(await post('/api/projects', body))
}

/** GET /api/projects?client_id= (a read: no token needed). */
export async function findStartedProject(clientId: string): Promise<string | null> {
  return firstProjectId(await api.get<unknown>(`/api/projects?client_id=${encodeURIComponent(clientId)}`))
}

/** A file's bytes as base64 (UploadIn.content_b64), read in the page; the old box's sentences (create_project.js:195-203). */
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
