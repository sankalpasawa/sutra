import { howLong } from '../../lib/when'

/** A length of time that is recorded in milliseconds: "<1 s", "41 s", "2 min"; '' when it is not known. */
export const tookMs = (ms: number | null): string => (ms === null ? '' : ms < 1000 ? '<1 s' : howLong(Math.round(ms / 1000)))

/** One word for a POSIX shell: as is when it holds only safe characters, else single-quoted (a quote inside it is closed, escaped and reopened). */
function shellWord(word: string): string {
  return /^[\w@%+=:,./~-]+$/.test(word) ? word : `'${word.replace(/'/g, `'\\''`)}'`
}

/** `cd <cwd> && claude --resume <uuid>`; a folder or an id with spaces, quotes, `;`, `$(` or any other shell character is single-quoted. */
export function resumeCommand(cwd: string, sessionId: string): string {
  return `cd ${shellWord(cwd)} && claude --resume ${shellWord(sessionId)}`
}
