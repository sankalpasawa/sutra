import type { ReactElement } from 'react'
import { nodeName, type NodeMessage, type ProjectSnapshot } from '../../api/project'
import { textOf, verdictPrefix } from './projectText'

/** "What the steps said to each other" (project_view.js `messagesHtml`): the inter-step hand-off
 *  log in plain words, the engine's own wording left out. */
export function HandoffLog({
  messages,
  snapshot,
}: {
  messages: NodeMessage[]
  snapshot: ProjectSnapshot
}): ReactElement | null {
  const list = (messages ?? []).filter((m) => m && typeof m === 'object')
  if (list.length === 0) return null
  const byId = new Map((snapshot.nodes ?? []).map((n) => [n.id, n]))
  const name = (id: string | undefined): string => (id && byId.has(id) ? nodeName(byId.get(id)) : 'A step')

  return (
    <section className="pw-msgs-sec" aria-labelledby="pw-msgs-h">
      <h2 id="pw-msgs-h">What the steps said to each other</h2>
      <ol className="pw-timeline">
        {list.map((m) => {
          const text = verdictPrefix(m.body) + textOf(m.body)
          const shown = text.length > 240 ? text.slice(0, 240) + '...' : text || '(handed in its work)'
          return (
            <li key={m.seq}>
              <b>{name(m.from?.node_id)}</b> {shown}
            </li>
          )
        })}
      </ol>
    </section>
  )
}
