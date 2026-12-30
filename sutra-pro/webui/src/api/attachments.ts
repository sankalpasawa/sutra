/** Files that travel with a request (D451): each is stored once by the hash of its content, then goes with the words as `files: [{id, name}]`.
 *
 *    POST /api/teams/{dept}/attachments   {name, content_b64} -> AttachmentRef      sutra_app/orchestrator/api/project_context.py */
import { api } from './client'

/** One file the store holds (connectors/chat_models.py AttachmentRef). */
export interface AttachmentRef {
  id: string
  name: string
  kind: 'image' | 'pdf' | 'text'
  size: number
}

/** What goes with the words of a request. */
export interface FileCarry {
  id: string
  name: string
}

export const uploadAttachment = (dept: string, name: string, content_b64: string): Promise<AttachmentRef> =>
  api.post<AttachmentRef>(`/api/teams/${encodeURIComponent(dept)}/attachments`, { name, content_b64 })
