/** Files that travel with a request or a message (D451): each is stored once by the hash of its content, then goes with the words by its id. Which ones can go is
 *  `checkFiles` (api/newProject.ts).
 *
 *    POST /api/teams/{dept}/attachments   {name, content_b64} -> AttachmentRef      sutra_app/orchestrator/api/project_context.py
 *    POST /api/chats/{sid}/attachments    the same                                  sutra_app/orchestrator/api/chat_v2.py */
import { api } from './client'
import { checkFileType, readBase64 } from './newProject'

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

/** Stores a file at the address of its team or its chat. */
export const uploadAttachment = async (at: string, file: File): Promise<AttachmentRef> => api.post<AttachmentRef>(at, { name: file.name, content_b64: await readBase64(file) })

/** What stands under a list with files in red; '' when there are none. */
export function notTaken(names: readonly string[]): string {
  if (names.length === 0) return ''
  const kinds = names.some((name) => checkFileType(name)) ? ' The team can read images, PDFs, Word and text files.' : ''
  return `${names.length === 1 ? 'The file in red is' : `The ${names.length} files in red are`} not taken along.${kinds}`
}

/** The files that are pasted into a box. A table or a text of an office program brings a picture of itself along: there the words are meant. */
export function pastedFiles(data: DataTransfer | null): File[] {
  return data?.getData?.('text/html') && data.getData('text/plain') ? [] : Array.from(data?.files ?? [])
}
