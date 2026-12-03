import type { ReactElement } from 'react'
import { Placeholder } from '../components/common/Placeholder'

/** Screens whose full build lands in later chunks. Each keeps its route live so
 *  the shell is navigable now. */

export function AttentionScreen(): ReactElement {
  return (
    <Placeholder kicker="Later" title="Attention">
      Everything waiting on you, across projects.
    </Placeholder>
  )
}

export function SettingsScreen(): ReactElement {
  return (
    <Placeholder kicker="Chunk 4" title="Settings &amp; logs">
      Usage, cost, the Atom log and health. Wired to the backend in chunk 4.
    </Placeholder>
  )
}
