import type { ReactElement } from 'react'
import type { ProjectApproval } from '../../api/attention'
import { when } from '../../lib/when'

export type Limit = Pick<ProjectApproval, 'about' | 'until' | 'late'>

/** Until when a permission of a project waits, and what no answer comes to (D296): the project stops, also when the computer sleeps or the app is closed. */
export const Deadline = ({ of: { about, until, late } }: { of: Limit }): ReactElement => (
  <>
    <b>No answer until {when(until)}</b>{' '}
    {late
      ? 'counts as a no.'
      : `${about === 'review' ? 'ends the project as it is' : 'stops the whole project'}. So does this computer when it sleeps, and Sutra Pro when it is closed before that.`}
  </>
)
