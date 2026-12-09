import type { ReactElement } from 'react'
import type { StudioPart } from '../../api/teamRun'
import { TeamAvatar } from './TeamAvatar'
import { PERSONAS } from './persona'

/** The three pencil lines of a part that is not made yet. */
const Lines = (): ReactElement => (
  <span className="team-lines" aria-hidden="true">
    <i />
    <i />
    <i />
  </span>
)

/** The state tag of a part, in words (the colour of the card says it too, but a colour alone is not a state). */
export const STATE_TAG: Record<StudioPart['st'], string> = { doing: 'Working', fix: 'Fixing', ask: 'Needs you', done: 'Done', bad: 'Failed', next: 'Next' }

/** A finished part that is not a clean finish, told apart from Done by code's own flags: its last checks did not pass (D598), or it waits for its real run on the
 *  Requester's own files (D597). The engine's status stays done in both; a part with both is told by the checks. */
export type DoneFlag = 'checks_failed' | 'awaiting_real_run'

export const doneFlag = (part: StudioPart): DoneFlag | null =>
  part.st !== 'done' ? null : part.checksFailed ? 'checks_failed' : part.awaitingRealRun ? 'awaiting_real_run' : null

export const FLAG_WORDS: Record<DoneFlag, { tag: string; title: string }> = {
  checks_failed: { tag: 'Checks failed', title: 'Built, but its checks did not pass.' },
  awaiting_real_run: { tag: 'Built, waiting for its real run', title: 'Built. It waits for its real run on your own files.' },
}

/** One block of the output: its number and its state tag on a head line, the person on it tagged, its name, three lines until it is made, and a
 *  note. `waiting` is whether the run is running or waits on an answer, which decides what "next" says. Opens the part's record. */
export function PartCard({
  part,
  index,
  waiting,
  onOpen,
}: {
  part: StudioPart
  index: number
  waiting: boolean
  onOpen: (sec: string) => void
}): ReactElement {
  const who = PERSONAS[part.person]
  const working = part.st === 'doing' || part.st === 'fix'
  const flag = doneFlag(part)
  const note = part.st === 'next' ? (waiting ? `${who.name} next` : 'Not made in this run') : part.st === 'bad' ? "Couldn't be made" : ''
  return (
    <button type="button" className={`team-part ${part.st}`} data-who={part.person} onClick={() => onOpen(part.sec)}>
      <span className="team-part-head">
        <span className="team-part-n" aria-hidden="true">
          {String(index).padStart(2, '0')}
        </span>
        <span
          className="team-state"
          data-st={part.st}
          data-flag={flag ?? undefined}
          title={flag ? FLAG_WORDS[flag].title : part.st === 'done' ? `${who.name} finished this` : undefined}
        >
          {part.st === 'done' && !flag && <span aria-hidden="true">✓ </span>}
          {flag ? FLAG_WORDS[flag].tag : part.fixing && part.st === 'doing' ? 'Fixing' : STATE_TAG[part.st]}
        </span>
      </span>
      {working && (
        <span className="team-tag">
          <TeamAvatar who={part.person} size={20} />
          <span className="trunc">{`${who.name} is ${part.fixing || part.st === 'fix' ? 'fixing' : who.verb} this`}</span>
        </span>
      )}
      {part.st === 'ask' && (
        <span className="team-tag">
          <TeamAvatar who={part.person} size={20} />
          <span className="trunc">Parked on your answer</span>
        </span>
      )}
      <b className="team-part-name">{part.name}</b>
      <Lines />
      {note && <small className="team-part-note">{note}</small>}
    </button>
  )
}

/** The placeholder of a plan that is not written yet: what Asha is doing with the request, and two blank cards after it. Shown only
 *  while the run is running or waits on an answer. */
export function PartSkeleton({ running, planning }: { running: boolean; planning: boolean }): ReactElement {
  const asha = PERSONAS.asha
  return (
    <div className="team-parts team-skeleton">
      <div className={`team-part ${running ? 'doing' : 'ask'}`} data-who="asha">
        <span className="team-tag">
          <TeamAvatar who="asha" size={20} />
          <span className="trunc">{running ? `${asha.name} is ${planning ? 'planning' : 'reading'} this` : 'Waits on your answer'}</span>
        </span>
        <b className="team-part-name">{!running ? 'The plan comes right after your answer' : planning ? 'Splitting the work into parts' : 'Reading what you asked for'}</b>
        <Lines />
        <small className="team-part-note">The plan shows up here, part by part, with who makes each one.</small>
      </div>
      <div className="team-part next" aria-hidden="true">
        <b className="team-part-name">&nbsp;</b>
        <Lines />
      </div>
      <div className="team-part next" aria-hidden="true">
        <b className="team-part-name">&nbsp;</b>
        <Lines />
      </div>
    </div>
  )
}
