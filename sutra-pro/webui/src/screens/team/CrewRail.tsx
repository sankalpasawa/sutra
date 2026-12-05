import type { ReactElement } from 'react'
import type { PersonKey } from '../../api/teamRun'
import { TeamAvatar } from './TeamAvatar'
import { CREW, PERSONAS } from './persona'
import type { CrewLine } from './crew'
import { HowTeamWorks } from './HowTeamWorks'

/** YOUR TEAM: the five people, each with a face and one line of what they are doing. Below 820px the rail is a dock of faces
 *  (the lines stay in each face's accessible name). */
export function CrewRail({
  lines,
  open,
  onOpen,
}: {
  lines: Record<PersonKey, CrewLine>
  /** The person whose Claude session is open in the side panel, when one is. */
  open: PersonKey | null
  /** A person is a button: it opens their Claude session. */
  onOpen: (who: PersonKey) => void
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
      <HowTeamWorks />
    </section>
  )
}
