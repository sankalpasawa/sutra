/** Files that travel with the first message (D451, old start_files.js + attach_bar.js). A file
 *  is stored once by content hash, then carried with the words as `files: [{id, name}]`; a ready
 *  file can be kept with the project ("Add to project"). No field is invented — the wire is:
 *
 *    POST /api/teams/{dept}/attachments   {name, content_b64} -> AttachmentRef
 *                                         sutra_app/orchestrator/api/project_context.py:157-164; UploadIn chat_v2.py:85-87
 *    POST /api/chats/{sid}/attachments    {name, content_b64} -> AttachmentRef          (the org chat's own upload when no project is picked)
 *                                         sutra_app/orchestrator/api/chat_v2.py:226-233
 *    POST /api/teams/{dept}/files/promote {attachment_id, name?} -> FileOut              "Add to project"
 *                                         sutra_app/orchestrator/api/project_context.py:139-143; PromoteIn :49-52
 *
 *  AttachmentRef (connectors/chat_models.py:27-33): {id: sha256 hex, name, kind: image|pdf|text, size}.
 *  These are plain stores — no model call, no quota — so they are reached by the owner attaching a
 *  file in the served app; the tests exercise them with a stubbed fetch (RULE 1 / RULE 6).
 */
import { api } from './client'

/** One file the store holds (AttachmentRef, chat_models.py:27-33). */
export interface AttachmentRef {
  id: string
  name: string
  kind: 'image' | 'pdf' | 'text'
  size: number
}

/** The reference carried with the words on a send (`files: [{id, name}]`, commands.py say(..., files)). */
export interface FileCarry {
  id: string
  name: string
}

/** One file as the composer tracks it: uploading, then ready (with its stored ref), or failed. */
export interface ComposerFile {
  /** a per-file key, stable across re-renders (not the content hash). */
  key: string
  name: string
  size: number
  status: 'uploading' | 'ready' | 'error'
  /** the content hash once stored. */
  id?: string
  kind?: AttachmentRef['kind']
  /** true once kept with the project ("Add to project"). */
  inProject?: boolean
  /** the server's words on a failed upload / promote. */
  error?: string
}

/** One file's ceiling (connectors/attachments.py:29). */
export const MAX_FILE_BYTES = 20 * 1024 * 1024

const enc = encodeURIComponent

/** Base64 of a file's bytes, for the `content_b64` field. Chunked so a large file does not blow the
 *  call stack. Browser-only (btoa); in a non-DOM runner the caller passes a stub. */
export function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk))
  }
  return btoa(binary)
}

/** Read a File into base64 (the upload body). Kept separate so tests can pass a plain blob. */
export async function fileToBase64(file: Blob): Promise<string> {
  const buf = await file.arrayBuffer()
  return bytesToBase64(new Uint8Array(buf))
}

/** The upload url for the current scope: a picked project's team, else the org chat's own store. */
export function uploadPath(dept: string): string {
  return dept.trim()
    ? `/api/teams/${enc(dept.trim())}/attachments`
    : `/api/chats/cs_org/attachments`
}

/** POST {name, content_b64} → AttachmentRef. Stores the file once by content hash. */
export async function uploadAttachment(dept: string, name: string, content_b64: string): Promise<AttachmentRef> {
  return api.post<AttachmentRef>(uploadPath(dept), { name, content_b64 })
}

/** POST /api/teams/{dept}/files/promote {attachment_id, name?} → FileOut. Keeps a carried file with
 *  the project. Only valid once a project is picked (a dept is required). */
export async function promoteToProject(dept: string, attachmentId: string, name?: string): Promise<{ id?: string; name?: string; already?: boolean }> {
  return api.post(`/api/teams/${enc(dept.trim())}/files/promote`, name ? { attachment_id: attachmentId, name } : { attachment_id: attachmentId })
}

/** Pure: the `files` references for a send — only the files that are ready (start_files.js refs()).
 *  A file still uploading or failed is not sent (the composer blocks the send and says so). */
export function carryRefs(files: ComposerFile[]): FileCarry[] {
  return files.filter((f) => f.status === 'ready' && f.id).map((f) => ({ id: f.id as string, name: f.name }))
}

/** Pure: why a send is blocked, or '' when it may go (start_files.js blocked()). All or nothing:
 *  a file still uploading or failed holds the send. */
export function blockedReason(files: ComposerFile[]): string {
  if (files.some((f) => f.status === 'uploading')) return 'A file is still uploading. Wait for it to finish.'
  if (files.some((f) => f.status === 'error')) return 'A file could not be attached. Remove it, or attach it again.'
  return ''
}

/** Pure: the sentence for a failed upload (start_files.js refusal), from an ApiError-like value. */
export function uploadRefusal(status: number | undefined, message: string | undefined): string {
  if (status === 404) return 'One of the files is no longer stored. Remove it and attach it again.'
  if (status === 409) return 'The team is working. Your files are still here; send again when it is free.'
  if (status === 403) return (message ?? '').trim() || 'This project was deleted.'
  return (message ?? '').trim() || 'That did not work. Try again.'
}
