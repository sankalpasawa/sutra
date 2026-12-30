import type { State } from '../ui/Mark'
import type { TeamRow, TeamTone } from '../../api/orgTeams'

const STATE: Record<TeamTone, State> = { needs: 'ask', making: 'live', problem: 'bad', done: 'done', idle: 'next' }

/** The mark of a project. One at work whose run has had nothing active for a while waits (D611): `quietS` is only set then. */
export function teamState(t: Pick<TeamRow, 'tone' | 'quietS' | 'stopped' | 'queued'>): State {
  if (t.queued) return 'next'
  if (t.stopped) return 'stop'
  return t.tone === 'making' && t.quietS !== undefined ? 'wait' : STATE[t.tone]
}
