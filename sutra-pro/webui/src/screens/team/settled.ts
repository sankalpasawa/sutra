import type { StudioPart, TeamState } from '../../api/teamRun'

/** One rule for "settled" (D614): done, and not flagged by code as waiting for its real run (D597) or as having failed its checks (D598). The server decides
 *  it once per part (`settled`, from `j2_studio.UNSETTLED`) and counts the same way, so a number counted here never disagrees with the header's `done`, and a
 *  flag added there needs no edit here. Every mark, tick, count and state word of a finished part on the team page reads this rule (the plan rail, the cards,
 *  the page's part rows, the drawer, the records, the activity list); none tests `st === 'done'` to say a part is finished. An older run has no `settled`:
 *  then the two flags decide. */
export const isSettled = (p: StudioPart): boolean => p.settled ?? (p.st === 'done' && !p.awaitingRealRun && !p.checksFailed)

/** How many parts are built, by that one rule: the parts the run lists that `isSettled` says are. A run that lists none (the count alone came) is read from the
 *  server's own `done`, which counts the same way (D614). The plan rail, the dock's Plan button, the header's bar and Asha's progress line all read this one number. */
export const settledCount = (s: Pick<TeamState, 'parts' | 'partsDone'>): number => (s.parts.length > 0 ? s.parts.filter(isSettled).length : s.partsDone)

/** The one sentence for that count, "3 of 11 parts built"; the compact "3/11" on a rail or a button carries it as its label. '' while the plan has no parts. */
export const builtWords = (built: number, total: number): string => (total > 0 ? `${built} of ${total} parts built` : '')
export const partsBuilt = (s: Pick<TeamState, 'parts' | 'partsDone' | 'partsTotal'>): string => builtWords(settledCount(s), s.partsTotal)

/** A finished part that is not a clean finish, told apart from Done by code's own flags: its last checks did not pass (D598), or it waits for its real run on the
 *  Requester's own files (D597). The engine's status stays done in both; a part with both is told by the checks. `unsettled`: the server says it is not
 *  settled by a flag this page has no words for yet. */
export type DoneFlag = 'checks_failed' | 'awaiting_real_run' | 'unsettled'

export const doneFlag = (part: StudioPart): DoneFlag | null =>
  part.st !== 'done' || isSettled(part) ? null : part.checksFailed ? 'checks_failed' : part.awaitingRealRun ? 'awaiting_real_run' : 'unsettled'

export const FLAG_WORDS: Record<DoneFlag, { tag: string; title: string }> = {
  checks_failed: { tag: 'Checks failed', title: 'Built, but its checks did not pass.' },
  awaiting_real_run: { tag: 'Built, waiting for its real run', title: 'Built. It waits for its real run on your own files.' },
  unsettled: { tag: 'Not finished', title: 'Built, but not a clean finish.' },
}
