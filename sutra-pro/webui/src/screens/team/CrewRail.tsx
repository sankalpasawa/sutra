import type { ReactElement } from 'react'
import type { PersonKey } from '../../api/teamRun'
import { TeamAvatar } from './TeamAvatar'
import { CREW, PERSONAS } from './persona'
import type { CrewLine } from './crew'
import { HowTeamWorks } from './HowTeamWorks'
import { builtWords } from './settled'

export interface DockPlan {
  done: number
  total: number
  open: boolean
  onToggle: () => void
}
export interface DockChat {
  open: boolean
  /** Asha has a question: the Chat button carries a pip and says so. */
  ask: boolean
  onToggle: () => void
}

/** YOUR TEAM: the five people, each with a face and one line of what they are doing. Below 820px the rail is a dock of faces
 *  (the lines stay in each face's accessible name) with a Plan button, which opens the plan, and a Chat button (j2_ui.html sDock
 *  :1331-1335). Above 820px the two buttons are not drawn: the plan is in the rail and Chat is in the header. */
export function CrewRail({
  lines,
  open,
  onOpen,
  plan,
  chat,
}: {
  lines: Record<PersonKey, CrewLine>
  /** The person whose Claude session is open in the side panel, when one is. */
  open: PersonKey | null
  /** A person is a button: it opens their Claude session. */
  onOpen: (who: PersonKey) => void
  plan: DockPlan
  chat: DockChat
}): ReactElement {
  return (
    <section className="team-crew" aria-labelledby="team-crew-h">
      <h2 id="team-crew-h" className="team-kicker">
        Your team
      </h2>
      <ul className="team-crew-list">
        {CREW.map((k) => {
          const p = PERSONAS[k]
          const l = lines[k]
          return (
            <li
              key={k}
              className={`team-mate${l.busy ? ' busy' : ''}${l.ask ? ' ask' : ''}${l.parked ? ' park' : ''}`}
              data-who={k}
              aria-label={`${p.name}, ${p.role}${l.line ? `: ${l.line}` : ''}`}
            >
              <button type="button" className="team-mate-btn" aria-pressed={open === k} title={`Open ${p.name}'s session`} onClick={() => onOpen(k)}>
                <span className="team-face">
                  <TeamAvatar who={k} size={42} />
                  {l.ask && k === 'asha' && <i className="team-pip" aria-hidden="true" />}
                </span>
                <span className="team-mate-text">
                  <span className="team-mate-name trunc">
                    <b>{p.name}</b> <span className="team-role">· {p.role}</span>
                  </span>
                  <small className="team-mate-line clamp-2">{l.line}</small>
                </span>
                {l.busy && (
                  <span className="team-typing" aria-hidden="true">
                    <i />
                    <i />
                    <i />
                  </span>
                )}
              </button>
            </li>
          )
        })}
      </ul>
      <div className="team-dock-btns">
        <button type="button" className={`btn ctl${plan.open ? ' on' : ''}`} aria-expanded={plan.open} aria-controls="team-plan" title={builtWords(plan.done, plan.total) || undefined} onClick={plan.onToggle}>
          <span className="lbl">{plan.total > 0 ? `Plan ${plan.done}/${plan.total}` : 'Plan'}</span>
        </button>
        <button
          type="button"
          className={`btn ctl${chat.open ? ' on' : ''}`}
          aria-pressed={chat.open}
          aria-label={chat.ask ? 'Chat, 1 question' : undefined}
          onClick={chat.onToggle}
        >
          <span className="lbl">Chat</span>
          {chat.ask && <i className="team-dock-pip" aria-hidden="true" />}
        </button>
      </div>
      <HowTeamWorks />
    </section>
  )
}
