import type { ChatRow, TeamState } from '../../../api/teamRun'
import type { FaceState } from '../../../components/ui/Face'
import { WAITING_WORD, isAsking, isFailed, isReady, isRunning } from '../phase'
import type { TeamAsks } from '../phase'

/** The line under the name over a project's chat, and what the face beside it does. A run that is live with nothing under way says Waiting,
 *  never that it works (D611). */
export function chatStatus(s: TeamState, chat: ChatRow[], asks: TeamAsks = []): { words: string; face: FaceState } {
  if (isAsking(s, chat, asks) || (!s.saved && asks.length > 0)) return { words: 'Waits for you', face: 'wait' }
  if (isFailed(s)) return { words: 'The work stopped', face: 'idle' }
  if (isReady(s)) return { words: 'The work is done', face: 'idle' }
  if (!isRunning(s)) return { words: s.saved ? 'An earlier run' : 'Nothing is running', face: 'idle' }
  return s.quietS !== null ? { words: WAITING_WORD, face: 'idle' } : { words: 'Nothing needs you', face: 'work' }
}
