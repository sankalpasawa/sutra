import type { ReactElement } from 'react'
import { Placeholder } from '../components/common/Placeholder'

/** Vault — the Obsidian view (deck screen 11): note reader + frontmatter chips,
 *  [[wikilinks]], a department→agent tree, and a right pane with the local graph,
 *  outgoing links and backlinks. The graph is a Three.js view (chunk 3); it reads
 *  the read-only /api/vault/* projection (mocked until those endpoints land). */
export function VaultScreen(): ReactElement {
  return (
    <div className="main">
      <Placeholder kicker="Chunk 3" title="Vault">
        The note reader, the department→agent tree and the local graph + backlinks are built in chunk 3,
        over the read-only /api/vault/* projection.
      </Placeholder>
    </div>
  )
}
