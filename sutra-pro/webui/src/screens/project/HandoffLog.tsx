import { useMemo, type ReactElement } from 'react'
import { nodeName, type NodeMessage, type ProjectSnapshot } from '../../api/project'
import { Pagination } from '../../components/ui/Pagination'
import { pageSlice, usePagedList } from '../../hooks/usePagedList'
import { textOf, verdictPrefix } from './projectText'

/** The hand-offs on one page, and the page sizes the owner may pick. */
export const HANDOFFS_PER_PAGE = 25
export const HANDOFF_PAGE_SIZES = [25, 50, 100] as const

/** "What the steps said to each other" (project_view.js `messagesHtml`): the inter-step hand-off
 *  log in plain words, the engine's own wording left out,
 *  newest first, a page at a time (the hook reads every message, not the first 500). */
export function HandoffLog({
  messages,
  snapshot,
}: {
  messages: NodeMessage[]
  snapshot: ProjectSnapshot
}): ReactElement | null {
  const list = useMemo(() => (messages ?? []).filter((m) => m && typeof m === 'object').reverse(), [messages])
  const pager = usePagedList({ total: list.length, defaultSize: HANDOFFS_PER_PAGE, sizes: HANDOFF_PAGE_SIZES, mode: 'state' })
  if (list.length === 0) return null
  const byId = new Map((snapshot.nodes ?? []).map((n) => [n.id, n]))
  const name = (id: string | undefined): string => (id && byId.has(id) ? nodeName(byId.get(id)) : 'A step')

  return (
    <section className="pw-msgs-sec" aria-labelledby="pw-msgs-h">
      <h2 id="pw-msgs-h" tabIndex={-1} data-paged-heading>
        What the steps said to each other
      </h2>
      <ol className="pw-timeline">
        {pageSlice(list, pager).map((m) => {
          const text = verdictPrefix(m.body) + textOf(m.body)
          const shown = text.length > 240 ? text.slice(0, 240) + '...' : text || '(handed in its work)'
          return (
            <li key={m.seq}>
              <b>{name(m.from?.node_id)}</b> {shown}
            </li>
          )
        })}
      </ol>
      <Pagination list={pager} label="What the steps said" />
    </section>
  )
}
