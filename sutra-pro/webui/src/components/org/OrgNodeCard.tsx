/** OrgNodeCard — the small card for a clicked org-chart node (ports orgchart_view.paintCard). It shows
 *  the node's name, its address for a deep division, its purpose and, when the selected change touched it,
 *  the change tag; and the node actions: Open team page and See the team's sessions (a team, both inside the app), Show in graph,
 *  Open chat. */
import type { ReactElement } from 'react'
import { Icon } from '../ui/Icon'
import type { ChartNodeOut, NodeMark } from '../../api/graph'

/** "Bakery site > Menu": the team and the divisions down to the node ("" for a team or the root). */
export function addressOf(nodes: ChartNodeOut[], id: string): string {
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const chain: string[] = []
  const seen = new Set<string>()
  let current = byId.get(id)
  while (current && !seen.has(current.id) && current.kind !== 'root') {
    seen.add(current.id)
    chain.push((current.name ?? '').trim() || current.id)
    current = current.parent_id ? byId.get(current.parent_id) : undefined
  }
  return chain.length > 1 ? chain.reverse().join(' > ') : ''
}

export function OrgNodeCard({
  node,
  nodes,
  mark,
  onClose,
  onShowInGraph,
  onOpenChat,
  onOpenTeam,
  onOpenSessions,
}: {
  node: ChartNodeOut
  nodes: ChartNodeOut[]
  mark?: NodeMark
  onClose: () => void
  onShowInGraph: (id: string) => void
  onOpenChat: (id: string) => void
  /** Open the team's own page (/team/<id>). */
  onOpenTeam: (id: string) => void
  /** Open the team's Claude sessions (a panel inside the app). */
  onOpenSessions: (id: string) => void
}): ReactElement {
  const address = addressOf(nodes, node.id)
  const name = (node.name ?? '').trim() || node.id
  return (
    <aside className="ocard" role="region" aria-label={name}>
      <div className="ochead">
        <h4>{name}</h4>
        <button type="button" className="occlose" onClick={onClose} aria-label="Close">
          <Icon name="close" size={16} />
        </button>
      </div>
      {address && <p className="ocaddr">{address}</p>}
      {node.purpose && <p className="ocpurpose">{node.purpose}</p>}
      {mark && <p className="octag">{mark.tag}</p>}
      <div className="ocacts">
        {node.kind === 'department' && (
          <>
            <button type="button" className="ocbtn" onClick={() => onOpenTeam(node.id)}>
              Open team page
            </button>
            <button type="button" className="ocbtn" onClick={() => onOpenSessions(node.id)}>
              See the team's sessions
            </button>
          </>
        )}
        <button type="button" className="ocbtn" onClick={() => onShowInGraph(node.id)}>
          Show in graph
        </button>
        <button type="button" className="ocbtn" onClick={() => onOpenChat(node.id)}>
          Open chat
        </button>
      </div>
    </aside>
  )
}
