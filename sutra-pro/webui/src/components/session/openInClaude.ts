import type { TranscriptResume } from '../../api/sessionFeed'
import { copyText } from '../../api/teamExports'
import { resumeCommand } from './format'

/** What the button "Open in Claude Code" does: the app cannot open a terminal, so it copies the command that opens the session there. Says what came of it. */
export async function openInClaude(read: () => Promise<TranscriptResume | null>): Promise<string> {
  let at: TranscriptResume | null
  try {
    at = await read()
  } catch {
    return 'Sutra Pro did not answer. Try it again.'
  }
  if (!at) return 'This session is not on this computer any more.'
  return (await copyText(resumeCommand(at.cwd, at.session_id))) ? 'The command is copied. Paste it in a terminal.' : NOT_COPIED
}
export const NOT_COPIED = 'The browser did not let it be copied.'
