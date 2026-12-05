import { useState } from 'react'
import type { ReactElement } from 'react'
import type { VaultTreeDept } from '../../api/types'
import { Icon } from '../../components/ui/Icon'

/** The department → agent → note tree (read-only projection of the run folders). */
export function VaultTree({
  tree,
  selectedId,
  onSelect,
}: {
  tree: VaultTreeDept[]
  selectedId: string
  onSelect: (id: string) => void
}): ReactElement {
  const [collapsed, setCollapsed] = useState<Set<string>>(
    () => new Set(tree.filter((d) => d.collapsed).map((d) => d.dept)),
  )
  const toggle = (dept: string): void =>
    setCollapsed((prev) => {
      const next = new Set(prev)
      if (next.has(dept)) next.delete(dept)
      else next.add(dept)
      return next
    })

  return (
    <aside className="vtree" aria-label="Vault">
      <div className="vtree-hd">
        <h2 className="bric">Vault</h2>
        <button type="button" className="iconbtn" aria-label="New note" title="New note">
          <Icon name="plus" size={16} />
        </button>
      </div>
      <div className="vtree-find" aria-hidden="true">
        <Icon name="search" size={15} />
        Search the vault
      </div>
      <div className="vtree-scroll">
        {tree.map((dept) => {
          const isCollapsed = collapsed.has(dept.dept)
          return (
            <div className="vfolder" key={dept.dept}>
              <button
                type="button"
                className="vfrow"
                onClick={() => toggle(dept.dept)}
                aria-expanded={!isCollapsed}
              >
                <span className={`vchev${isCollapsed ? '' : ' open'}`}>
                  <Icon name="chevron" size={12} />
                </span>
                <Icon name={dept.icon === 'unfiled' ? 'file' : 'folder'} size={14} className="vficon" />
                {dept.dept}
              </button>
              {!isCollapsed &&
                dept.agents.map((agent) => (
                  <div key={agent.label}>
                    <div className="vagent">
                      <span className="vwho" style={{ background: agent.color }}>
                        {agent.initials}
                      </span>
                      {agent.label}
                    </div>
                    {agent.notes.map((n) => (
                      <button
                        key={n.id}
                        type="button"
                        className={`vnote${n.id === selectedId ? ' sel' : ''}`}
                        onClick={() => onSelect(n.id)}
                      >
                        <Icon name="file" size={14} className="vmd" />
                        {n.title}
                      </button>
                    ))}
                  </div>
                ))}
            </div>
          )
        })}
      </div>
    </aside>
  )
}
