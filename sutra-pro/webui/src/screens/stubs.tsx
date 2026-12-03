import type { ReactElement } from 'react'
import { Placeholder } from '../components/common/Placeholder'

/** Screens whose full build lands in later chunks. Each keeps its route live so
 *  the shell is navigable now. */

export function NeedsYouScreen(): ReactElement {
  return (
    <Placeholder kicker="Chunk 2" title="Needs you">
      Everything waiting on you, across projects. Built in chunk 2.
    </Placeholder>
  )
}

export function AgentOrgScreen(): ReactElement {
  return (
    <Placeholder kicker="Chunk 3" title="Agent Org">
      The agent org node graph — a Three.js spatial view. Built in chunk 3.
    </Placeholder>
  )
}

export function LibraryScreen(): ReactElement {
  return (
    <Placeholder kicker="Chunk 2" title="Library">
      Templates &amp; skills — reuse / extend / create. Design owned by a peer session; built in chunk 2.
    </Placeholder>
  )
}

export function NewProjectScreen(): ReactElement {
  return (
    <Placeholder kicker="Chunk 2" title="New project">
      The new-project flow — name it, let Asha set it up, or drop a folder. Built in chunk 2.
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
