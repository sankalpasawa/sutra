import { ApiError } from '../../api/client'
import { uploadAttachment } from '../../api/attachments'
import type { FileCarry } from '../../api/attachments'
import { projectSendRefusal } from '../../api/compose'
import { readBase64 } from '../../api/newProject'
import { sendToProjectWithBudget } from '../../api/runBudget'

/** Send a request to a project that exists: its files first, then its words. Throws one plain sentence when either did not arrive. */
export async function sendRequest(project: { id: string; name: string }, text: string, files: ReadonlyArray<File>, usd: number | null): Promise<void> {
  const refs: FileCarry[] = []
  for (const file of files) {
    try {
      const ref = await uploadAttachment(project.id, file.name, await readBase64(file))
      refs.push({ id: ref.id, name: ref.name || file.name })
    } catch {
      throw new Error(`${file.name} could not be read. Try again, or take it out.`)
    }
  }
  try {
    await sendToProjectWithBudget(project.id, text, refs, usd)
  } catch (err) {
    throw new Error(err instanceof ApiError ? projectSendRefusal(err.status, project.name) : 'Sutra Pro could not be reached. Check that it is still open.')
  }
}
