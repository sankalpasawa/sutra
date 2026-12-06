import type { ReactElement } from 'react'
import { PERSONAS } from '../team/persona'
import { TeamAvatar } from '../team/TeamAvatar'
// the classic faces take their paint (--av-*) from the team page's own sheet, where those variables live
import '../../styles/team.css'

/** The words the Asha style speaks in (deck 06). The greeting has no name: Sutra does not know the owner's, so it never guesses one. */
export const ASHA_GREETING = 'Hi there.'
export const ASHA_PLACEHOLDER = 'Tell me what you want, in your own words. I will ask if anything is unclear.'

/** Asha above the composer, as the one the owner talks to (deck 06): her portrait, her name and role, and the greeting. The portrait follows the
 *  owner's avatar style (Settings, Appearance) like every other place Asha is drawn. */
export function AshaGreeter(): ReactElement {
  const asha = PERSONAS.asha
  return (
    <div className="start-asha">
      {/* `.team` is the scope that holds the faces' paint; start-tray.css strips its page layout from this one wrapper */}
      <span className="team start-asha-face">
        <TeamAvatar who="asha" size={52} />
      </span>
      <div className="start-asha-who">
        <b>{asha.name}</b>
        <span>Your {asha.role.toLowerCase()}</span>
      </div>
      <p className="start-asha-hi">{ASHA_GREETING}</p>
    </div>
  )
}
