/** A project's files, instructions, earlier-context memory and the exact text a
 *  chat or a run would be given of it (D451). Every route is under the team prefix
 *  `/api/teams/{dept}` — a project IS a team (D426). Reads need no token; writes go
 *  through `api.*` which attaches X-Sutra-Token.
 *
 *  Backend: sutra_app/orchestrator/api/project_context.py (L = the line of the route decorator `@router.<verb>(...)`)
 *    files        get_files            L125   FilesOut      (project_files.py FileOut L66, TotalsOut L92, FilesOut L98)
 *    file text    get_file_content     L129   FileContentOut (project_files.py FileContentOut L78; D515) — the owner's viewer reads ONE file's own text.
 *                                             404 `not_found` (not this project's row, a dot-name, a credential-shaped name, bytes that are gone or
 *                                             that escape the store), 422 `validation` (an image/PDF kept for reference, or bytes that are not text).
 *    add file     post_file            L137   201 FileOut   (body UploadIn {name, content_b64})
 *    patch file   patch_file           L153   FileOut       (body {enabled?, name?})
 *    remove file  delete_file          L157   204
 *    remove all   delete_files         L162   204
 *    instructions get_instructions     L179   InstructionsOut (project_memory.py L55)
 *    save instr   put_instructions     L183   InstructionsOut (body {text, rev?}; 409 busy when rev stale: project_memory.py Stale L48)
 *    memory       get_memory           L189   MemoryOut      (project_memory.py L71; entries newest first)
 *    mem on/off   put_memory_settings  L193   MemoryOut      (body {enabled})
 *    replace mem  put_memory           L197   MemoryOut      (body {entries:[{n?,text,on}], rev?})
 *    add line     post_memory          L202   201 EntryOut   (body {text}; project_memory.py EntryOut L62)
 *    delete line  delete_memory        L206   MemoryOut      (path n >= 1)
 *    context      get_context          L212   preview        (project_delivery.py preview L37-L52)
 *
 *  The project route carries a `prj_` run id, but these routes key on the team's
 *  dept slug (DEPT_ID_RE, e.g. "pulse") — see api/projectContext resolveDept. */
import { api } from './client'

/* ---------------- wire shapes (snake_case, exactly as the server sends) ---------------- */

interface RawFile {
  id: string
  name: string
  kind: string
  size: number
  chars: number
  enabled: boolean
  added_at: string
  reference_only: boolean
  already?: boolean
}
interface RawFileContent {
  id: string
  name: string
  kind: string
  size: number
  text: string
  chars: number
  truncated: boolean
  max_bytes: number
}
interface RawLimits {
  max_files: number
  max_bytes: number
  max_chars: number
  instructions_chars: number
  memory_entries: number
  entry_chars: number
  whole_chars: number
}
interface RawFiles {
  files: RawFile[]
  totals: { files: number; bytes: number; chars: number }
  mode: string
  limits: RawLimits
}
interface RawInstructions {
  text: string
  rev: string
  updated_at: string | null
  max_chars: number
}
interface RawEntry {
  n: number
  text: string
  source: string
  at: string
  ref: string
  on: boolean
}
interface RawMemory {
  enabled: boolean
  entries: RawEntry[]
  rev: string
  max_entries: number
  entry_chars: number
}
interface RawPart {
  name: string
  chars: number
  cut: boolean
  mode: string
}
interface RawContext {
  off: boolean
  mode: string
  sig?: string
  chat_stable: string
  chat_context: string
  run_block: string
  parts: RawPart[]
  files_used: string[]
  files_total: number
  memory_on: boolean
  sizes: { chat_stable: number; chat_context: number; run_block: number }
}

/* ---------------- the UI's shapes (camelCase) ---------------- */

export type FileKind = 'text' | 'image' | 'pdf' | string
export interface CtxFile {
  id: string
  name: string
  kind: FileKind
  size: number
  /** text characters that reach the model; 0 for an image/PDF (reference only) */
  chars: number
  enabled: boolean
  addedAt: string
  /** image/PDF: kept for reference, its content is not read */
  referenceOnly: boolean
}
/** One project file's own text, as the content endpoint serves it (D515). */
export interface FileContent {
  id: string
  name: string
  kind: FileKind
  /** the whole file's bytes, as the project's record has them */
  size: number
  text: string
  /** characters of `text` (what is shown), not of the whole file */
  chars: number
  /** `text` is the file's opening only: everything past `maxBytes` was left out */
  truncated: boolean
  maxBytes: number
}
export interface FilesLimits {
  maxFiles: number
  maxBytes: number
  maxChars: number
  instructionsChars: number
  memoryEntries: number
  entryChars: number
  wholeChars: number
}
/** How the enabled files reach a chat (FR-10). */
export type FilesMode = 'whole' | 'excerpts' | 'none' | string
export interface FilesView {
  files: CtxFile[]
  totals: { files: number; bytes: number; chars: number }
  mode: FilesMode
  limits: FilesLimits
}
export interface Instructions {
  text: string
  /** content hash — sent back on save so a stale write is refused (409) */
  rev: string
  updatedAt: string | null
  maxChars: number
}
export type EntrySource = 'run' | 'chat' | 'owner' | 'history' | string
export interface MemoryEntry {
  n: number
  text: string
  source: EntrySource
  at: string
  ref: string
  on: boolean
}
export interface Memory {
  enabled: boolean
  /** newest first */
  entries: MemoryEntry[]
  rev: string
  maxEntries: number
  entryChars: number
}
export interface ContextPart {
  name: string
  chars: number
  cut: boolean
  mode: string
}
export interface ContextPreview {
  /** project context switched off on this computer (SUTRA_PROJECT_CONTEXT=0) */
  off: boolean
  mode: FilesMode
  chatStable: string
  chatContext: string
  runBlock: string
  parts: ContextPart[]
  filesUsed: string[]
  filesTotal: number
  memoryOn: boolean
  sizes: { chatStable: number; chatContext: number; runBlock: number }
}

/* ---------------- pure mappers (wire -> UI) ---------------- */

export function mapFile(r: RawFile): CtxFile {
  return {
    id: r.id,
    name: r.name,
    kind: r.kind,
    size: r.size,
    chars: r.chars,
    enabled: r.enabled,
    addedAt: r.added_at,
    referenceOnly: r.reference_only,
  }
}

export function mapFileContent(r: RawFileContent): FileContent {
  return {
    id: r.id,
    name: r.name,
    kind: r.kind,
    size: r.size,
    text: r.text ?? '',
    chars: r.chars ?? (r.text ?? '').length,
    truncated: r.truncated === true,
    maxBytes: r.max_bytes,
  }
}

export function mapFiles(r: RawFiles): FilesView {
  const l = r.limits
  return {
    files: (r.files ?? []).map(mapFile),
    totals: r.totals,
    mode: r.mode,
    limits: {
      maxFiles: l.max_files,
      maxBytes: l.max_bytes,
      maxChars: l.max_chars,
      instructionsChars: l.instructions_chars,
      memoryEntries: l.memory_entries,
      entryChars: l.entry_chars,
      wholeChars: l.whole_chars,
    },
  }
}

export function mapInstructions(r: RawInstructions): Instructions {
  return { text: r.text, rev: r.rev, updatedAt: r.updated_at, maxChars: r.max_chars }
}

export function mapEntry(e: RawEntry): MemoryEntry {
  return { n: e.n, text: e.text, source: e.source, at: e.at, ref: e.ref, on: e.on }
}

export function mapMemory(r: RawMemory): Memory {
  return {
    enabled: r.enabled,
    entries: (r.entries ?? []).map(mapEntry),
    rev: r.rev,
    maxEntries: r.max_entries,
    entryChars: r.entry_chars,
  }
}

export function mapContext(r: RawContext): ContextPreview {
  return {
    off: r.off,
    mode: r.mode,
    chatStable: r.chat_stable,
    chatContext: r.chat_context,
    runBlock: r.run_block,
    parts: (r.parts ?? []).map((p) => ({ name: p.name, chars: p.chars, cut: p.cut, mode: p.mode })),
    filesUsed: r.files_used ?? [],
    filesTotal: r.files_total,
    memoryOn: r.memory_on,
    sizes: {
      chatStable: r.sizes?.chat_stable ?? 0,
      chatContext: r.sizes?.chat_context ?? 0,
      runBlock: r.sizes?.run_block ?? 0,
    },
  }
}

/* ---------------- resolving the team/dept id ---------------- */

/** The project page addresses a `prj_` run id, but context routes key on the team's
 *  dept slug. The run snapshot (GET /api/projects/{id}) freezes the plan's caps, whose
 *  steps each name their team: caps.plan[*].dept. Returns the first named dept, or null
 *  (a project not yet planned has no caps.plan). */
export function deptFromSnapshot(snap: unknown): string | null {
  const caps = (snap as { caps?: { plan?: Array<{ dept?: unknown }> } } | null)?.caps
  const plan = Array.isArray(caps?.plan) ? caps.plan : []
  for (const step of plan) {
    const dept = typeof step?.dept === 'string' ? step.dept.trim() : ''
    if (dept) return dept
  }
  return null
}

/** The {dept} to use for a project's context routes. Prefers an explicit `deptId`
 *  the snapshot mapper may carry (forward-compatible), then the run snapshot's
 *  caps.plan dept, and last the project id itself (the old UI's plain id). A read:
 *  no model-quota cost. */
export async function resolveDept(detail: { id: string; deptId?: string }): Promise<string> {
  const explicit = detail.deptId?.trim()
  if (explicit) return explicit
  try {
    const snap = await api.get<unknown>(`/api/projects/${encodeURIComponent(detail.id)}`)
    const dept = deptFromSnapshot(snap)
    if (dept) return dept
  } catch {
    // fall through to the plain id
  }
  return detail.id
}

const base = (dept: string): string => `/api/teams/${encodeURIComponent(dept)}`

/* ---------------- reads ---------------- */

export const fetchFiles = (dept: string): Promise<FilesView> =>
  api.get<RawFiles>(`${base(dept)}/files`).then(mapFiles)

/** D515: ONE file's own text, for the owner's viewer. A read — no token, no model quota.
 *  The file is named by its project row id (`pf_...`); a path is never sent, and the server
 *  builds it from the row. Refusals: 404 for a row that is not this project's, a dot-name or
 *  a credential-shaped name (the same words as a missing file), 422 for an image, a PDF or
 *  bytes that are not text. */
export const fetchFileContent = (dept: string, fileId: string): Promise<FileContent> =>
  api.get<RawFileContent>(`${base(dept)}/files/${encodeURIComponent(fileId)}/content`).then(mapFileContent)

export const fetchInstructions = (dept: string): Promise<Instructions> =>
  api.get<RawInstructions>(`${base(dept)}/instructions`).then(mapInstructions)

export const fetchMemory = (dept: string): Promise<Memory> =>
  api.get<RawMemory>(`${base(dept)}/memory`).then(mapMemory)

export const fetchContext = (dept: string, message = ''): Promise<ContextPreview> =>
  api
    .get<RawContext>(message ? `${base(dept)}/context?message=${encodeURIComponent(message)}` : `${base(dept)}/context`)
    .then(mapContext)

/* ---------------- writes (none cost model quota) ---------------- */

/** Keep one file with the project. `contentB64` is the file's bytes, base64 (no data: prefix). */
export const addFile = (dept: string, file: { name: string; contentB64: string }): Promise<CtxFile> =>
  api.post<RawFile>(`${base(dept)}/files`, { name: file.name, content_b64: file.contentB64 }).then(mapFile)

/** The "Use in this project" switch, and a rename — either or both. */
export const patchFile = (
  dept: string,
  fileId: string,
  change: { enabled?: boolean; name?: string },
): Promise<CtxFile> => api.patch<RawFile>(`${base(dept)}/files/${encodeURIComponent(fileId)}`, change).then(mapFile)

export const removeFile = (dept: string, fileId: string): Promise<void> =>
  api.del<void>(`${base(dept)}/files/${encodeURIComponent(fileId)}`)

export const removeAllFiles = (dept: string): Promise<void> => api.del<void>(`${base(dept)}/files`)

/** Free text that goes in front of every run and chat of the project. `rev` guards
 *  against overwriting a change made in another window (409 `busy`). */
export const saveInstructions = (dept: string, text: string, rev?: string): Promise<Instructions> =>
  api.put<RawInstructions>(`${base(dept)}/instructions`, rev ? { text, rev } : { text }).then(mapInstructions)

export const setMemoryEnabled = (dept: string, enabled: boolean): Promise<Memory> =>
  api.put<RawMemory>(`${base(dept)}/memory/settings`, { enabled }).then(mapMemory)

/** Add one line of the owner's own. */
export const addMemoryLine = (dept: string, text: string): Promise<MemoryEntry> =>
  api.post<RawEntry>(`${base(dept)}/memory`, { text }).then(mapEntry)

export const deleteMemoryLine = (dept: string, n: number): Promise<Memory> =>
  api.del<RawMemory>(`${base(dept)}/memory/${n}`).then(mapMemory)

/** Replace the whole list: a kept `n` keeps that entry's source/date, a missing `n` is
 *  a new owner line, what is left out is deleted. `rev` guards a stale write. */
export const putMemory = (
  dept: string,
  entries: Array<{ n?: number; text: string; on: boolean }>,
  rev?: string,
): Promise<Memory> =>
  api.put<RawMemory>(`${base(dept)}/memory`, rev ? { entries, rev } : { entries }).then(mapMemory)

/* ---------------- a file's bytes -> base64 (browser only) ---------------- */

/** Read a File as base64 (the data: prefix stripped), for addFile. */
export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('That file could not be read.'))
    reader.onload = () => resolve(String(reader.result).split(',').slice(1).join(','))
    reader.readAsDataURL(file)
  })
}
