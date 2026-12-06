import type { ReactElement } from 'react'
import type { ChatRow, TeamState } from '../../api/teamRun'
import { isApproval, needsYou } from './phase'
import type { TeamAsks } from './phase'
import './team-banner.css'

/** Wait for the question's card (the chat opens a moment after the click) and put focus on it; with no card, on the chat's message box. */
export function focusAnswer(tries = 40): void {
  const card = document.querySelector<HTMLElement>('[data-ask-card]')
  if (card) return card.focus()
  if (tries <= 0) return document.querySelector<HTMLElement>('.team-side textarea')?.focus()
  requestAnimationFrame(() => focusAnswer(tries - 1))
}

/** The banner at the top of the centre pane while the team waits on the owner: it says so and "Answer" opens Asha's chat on the
 *  question. Nothing is drawn when nothing waits (and never on a saved run, which does not wait). `onAnswer` opens the chat; the banner
 *  then moves focus to the question's card. */
export function TeamBanner({ state, chat, asks, onAnswer }: { state: TeamState; chat: ChatRow[]; asks: TeamAsks; onAnswer: () => void }): ReactElement | null {
  // the page's own reading of "the team waits" (phase.ts): an open question, running or not; a saved run never waits
  if (state.saved || needsYou(state, chat, asks).length === 0) return null
  const ok = isApproval(state, asks)
  return (
    <div className="team-banner" role="status">
      <p className="team-banner-text">
        <b>{ok ? 'Asha needs your OK.' : 'Asha has a question for you.'}</b> <span>{ok ? 'The team waits on it.' : 'The team waits on your answer.'}</span>
      </p>
      <button
        type="button"
        className="btn primary ctl"
        onClick={() => {
          onAnswer()
          focusAnswer()
        }}
      >
        <span className="lbl">Answer</span>
      </button>
    </div>
  )
}
