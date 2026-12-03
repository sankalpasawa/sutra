import type { ReactElement } from 'react'
import { useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAttention } from '../hooks/useAttention'
import type { AttentionItem, AttentionKind } from '../api/types'

/** Per-kind label, the action verb, and the colour class. */
const KIND: Record<AttentionKind, { label: string; verb: string; cls: string }> = {
  approval: { label: 'Approval', verb: 'Review', cls: 'k-approval' },
  decision: { label: 'Decision', verb: 'Decide', cls: 'k-decision' },
  question: { label: 'Question', verb: 'Answer', cls: 'k-question' },
  blocked: { label: 'Blocked', verb: 'Unblock', cls: 'k-blocked' },
}

interface Group {
  projectId: string
  projectName: string
  items: AttentionItem[]
}

function groupByProject(items: AttentionItem[]): Group[] {
  const map = new Map<string, Group>()
  for (const it of items) {
    const key = it.projectId || it.projectName
    const g = map.get(key) ?? { projectId: it.projectId, projectName: it.projectName, items: [] }
    g.items.push(it)
    map.set(key, g)
  }
  return [...map.values()]
}

/** Attention — the owner's cross-project inbox: questions, approvals and
 *  decisions an agent paused for. Not in the concept deck as its own frame, so
 *  it inherits the deck's warm-paper system (tokens + .bric/.topbar/.sub). Each
 *  item's action opens the project where the owner answers. */
export function AttentionScreen(): ReactElement {
  const items = useAttention()
  const navigate = useNavigate()
  const groups = useMemo(() => (items ? groupByProject(items) : []), [items])

  const openProject = (projectId: string): void => {
    if (projectId) navigate(`/project/${projectId}`)
  }

  return (
    <div className="att">
      <div className="topbar att-top">
        <div>
          <h1 className="bric">Attention</h1>
          <div className="sub">
            Everything waiting on you, across every project — questions, approvals and decisions. Agents keep working;
            they pause here only when they need you.
          </div>
        </div>
        {items && items.length > 0 && <div className="att-count">{items.length} waiting</div>}
      </div>

      <div className="att-scroll">
        {items === null ? (
          <div className="att-loading" aria-busy="true" aria-label="Loading what needs you">
            <div className="att-skel" />
            <div className="att-skel" />
            <div className="att-skel" />
          </div>
        ) : items.length === 0 ? (
          <div className="att-empty">
            <div className="att-empty-badge">All clear</div>
            <h2 className="bric">Nothing needs you right now</h2>
            <p>
              When an agent has a question, an approval, or a decision, it appears here — grouped by project, the
              longest-waiting first.
            </p>
          </div>
        ) : (
          groups.map((g) => (
            <section className="att-group" key={g.projectId || g.projectName}>
              <div className="att-ghd">
                <button
                  className="att-gname"
                  type="button"
                  onClick={() => openProject(g.projectId)}
                  disabled={!g.projectId}
                >
                  {g.projectName}
                </button>
                <span className="att-gn">{g.items.length}</span>
              </div>
              <ul className="att-list">
                {g.items.map((it) => (
                  <li className={`att-item ${KIND[it.kind].cls}`} key={it.id}>
                    <span className="att-kind">{KIND[it.kind].label}</span>
                    <div className="att-body">
                      <div className="att-title">{it.title}</div>
                      {it.detail && <div className="att-detail">{it.detail}</div>}
                      <div className="att-meta">
                        <span className="att-from">
                          {it.from}
                          {it.worker ? ` · ${it.worker}` : ''}
                        </span>
                        {it.waited && <span className="att-waited">waited {it.waited}</span>}
                      </div>
                    </div>
                    <button className="att-act" type="button" onClick={() => openProject(it.projectId)}>
                      {KIND[it.kind].verb}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))
        )}
      </div>
    </div>
  )
}
