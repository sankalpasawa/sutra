import { ApiError } from '../api/client'
import { uploadAttachment } from '../api/attachments'
import type { FileCarry } from '../api/attachments'
import { startInProject } from '../api/compose'
import { readBase64 } from '../api/newProject'

const why = (err: unknown): string => (err instanceof Error ? err.message : '')

/** Send a request to a project that exists: its files first (one that the server already holds goes by its id), then its words. Throws one plain sentence when either did not arrive. */
export async function sendRequest(project: { id: string; name: string }, text: string, files: ReadonlyArray<File | FileCarry>, usd: number | null): Promise<void> {
  const refs: FileCarry[] = []
  for (const file of files) {
    if (!(file instanceof File)) {
      refs.push({ id: file.id, name: file.name })
      continue
    }
    try {
      const ref = await uploadAttachment(project.id, file.name, await readBase64(file))
      refs.push({ id: ref.id, name: ref.name || file.name })
    } catch (err) {
      throw new Error(`${file.name} did not arrive. ${why(err)}`)
    }
  }
  try {
    await startInProject(project.id, text, refs, usd)
  } catch (err) {
    const status = err instanceof ApiError ? err.status : 0
    throw new Error(status === 409 ? `${project.name} is at work, or waits for your answer. A new request can begin when that is over.` : status === 403 ? 'This project was deleted.' : why(err))
  }
}
