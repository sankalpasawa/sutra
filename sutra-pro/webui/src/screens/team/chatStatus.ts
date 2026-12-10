/** What Asha's chat says about the run besides the conversation: the live status under her name, and the people's own progress lines
 *  (a face, what they did, the time). Pure: the run's state in, words out; nothing is invented, a line is a line of the team's stream. */
import type { ChatRow, PersonKey, TeamState } from '../../api/teamRun'
import { STEP_PERSON, STEP_WORDS } from './crew'
import { WAITING_WORD, isAsking, isFailed, isReady, isRunning, talk } from './phase'
import type { TeamAsks } from './phase'

/** Under Asha's name: "Waiting for you" while a question is open, the step she is on while she works it ("Pricing the plan"),
 *  "Working with the team" while the others work, "Waiting" when nothing is active, "Done", "Stopped", else her role. */
export function ashaStatus(s: TeamState, chat: ChatRow[], asks: TeamAsks = []): string {
  if (isAsking(s, chat, asks)) return 'Waiting for you'
  if (isFailed(s)) return 'Stopped'
  if (isReady(s)) return 'Done'
  if (!isRunning(s)) return 'Your Client Lead'
  if (s.quietS !== null) return WAITING_WORD // D611: the run is live but nothing is active: never "Working"
  return STEP_PERSON[s.step] === 'asha' && STEP_WORDS[s.step] ? STEP_WORDS[s.step] : 'Working with the team'
}

export interface ProgressLine {
  id: string
  /** The clock time the engine wrote ("09:41"), '' when it wrote none. */
  time: string
  who: PersonKey
  /** "Kabir finished the PRD". */
  text: string
}

/** How many of the newest lines the chat shows. */
export const PROGRESS_LINES = 6

/** The newest lines of the team's stream, oldest first: only the five people's lines (never a backstage role), each with their name. */
export function progressLines(s: TeamState): ProgressLine[] {
  // `talk` already leaves out the backstage roles (no person); the check here is what tells the compiler so
  return talk(s)
    .flatMap((l) => (l.who === '' ? [] : [{ id: l.id, time: l.t, who: l.who, text: `${l.by} ${l.text}` }]))
    .slice(-PROGRESS_LINES)
}
