import { useEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, ReactElement } from 'react'
import type { VaultNode, VaultTree as VaultTreeModel } from '../../api/types'
import { Fold } from '../../components/ui/Fold'
import { Icon } from '../../components/ui/Icon'
import { Pagination } from '../../components/ui/Pagination'
import { ancestorsOf, useDisclosureSet, useTreeNav } from '../../hooks/useDisclosure'
import type { DisclosureSet } from '../../hooks/useDisclosure'
import { pageSlice, usePagedList } from '../../hooks/usePagedList'
import { SEARCH_MAX, useVaultSearch } from '../../hooks/useVaultSearch'
import type { Loaded } from '../../hooks/useVault'

/** A group lists at most this many children at once; more are paged (D537). */
export const GROUP_PAGE = 50

interface Ctx {
  set: DisclosureSet
  selectedId: string
  /** The selected note and every group above it: the way a reveal is found on the page of a long group. */
  chain: ReadonlySet<string>
  onSelect: (id: string) => void
}

const indent = (level: number): CSSProperties => ({ '--lvl': level }) as CSSProperties

function NoteRow({ node, level, ctx }: { node: VaultNode; level: number; ctx: Ctx }): ReactElement {
  const selected = node.noteId === ctx.selectedId
  return (
    <button
      type="button"
      role="treeitem"
      data-node={node.key}
      aria-level={level}
      aria-current={selected ? 'true' : undefined}
      aria-disabled={node.missing ? true : undefined}
      className={`vrow vnote ic-lines${selected ? ' sel' : ''}${node.missing ? ' missing' : ''}`}
      style={indent(level)}
      title={node.missing ? 'This note is listed but no longer on disk' : undefined}
      onClick={() => {
        if (!node.missing && node.noteId) ctx.onSelect(node.noteId)
      }}
    >
      <Icon name="file" size={14} className="vmd" />
      <span className="vlabel">{node.label}</span>
    </button>
  )
}

function GroupRow({ node, level, ctx }: { node: VaultNode; level: number; ctx: Ctx }): ReactElement {
  const open = ctx.set.isOpen(node.key)
  return (
    <>
      <button
        type="button"
        role="treeitem"
        data-node={node.key}
        aria-level={level}
        aria-expanded={open}
        className="vrow vgroup"
        style={indent(level)}
        onClick={() => ctx.set.toggle(node.key)}
      >
        <span className="vchev" data-open={open ? 'true' : 'false'} aria-hidden="true">
          <Icon name="chevron" size={14} />
        </span>
        <Icon name="folder" size={14} className="vficon" />
        <span className="vlabel">{node.label}</span>
        <span className="vcount">{node.count.toLocaleString()}</span>
      </button>
      <Fold open={open}>
        <div role="group" aria-label={node.label}>
          <Rows nodes={node.children} level={level + 1} label={node.label} ctx={ctx} />
        </div>
      </Fold>
    </>
  )
}

/** The children of one group, `GROUP_PAGE` at a time. A new selection inside the group turns to the page that holds it. */
function Rows({ nodes, level, label, ctx }: { nodes: VaultNode[]; level: number; label: string; ctx: Ctx }): ReactElement {
  const list = usePagedList({ total: nodes.length, defaultSize: GROUP_PAGE, mode: 'state' })
  const at = nodes.findIndex((n) => ctx.chain.has(n.key))
  const handled = useRef('')
  const { setPage } = list
  useEffect(() => {
    if (!ctx.selectedId || handled.current === ctx.selectedId) return
    handled.current = ctx.selectedId
    if (at >= 0) setPage(Math.floor(at / GROUP_PAGE) + 1)
  }, [ctx.selectedId, at, setPage])
  return (
    <>
      {pageSlice(nodes, list).map((n) =>
        n.kind === 'note' ? <NoteRow key={n.key} node={n} level={level} ctx={ctx} /> : <GroupRow key={n.key} node={n} level={level} ctx={ctx} />,
      )}
      {nodes.length > GROUP_PAGE && (
        <div className="vpager">
          <Pagination list={list} label={label} />
        </div>
      )}
    </>
  )
}

function Message({ children, alert = false }: { children: string; alert?: boolean }): ReactElement {
  return (
    <p className="vtree-msg" role={alert ? 'alert' : 'status'}>
      {children}
    </p>
  )
}

/** The department > run > note tree (read-only projection of the run folders), the library, the owner's notes and the transcripts.
 *  Every group starts CLOSED and nothing is selected for you: a selection (from the address, a link or the graph) opens exactly the
 *  groups above it, once, and the person's own opens and closes are never undone. The search box replaces the tree with a paged
 *  result list while it holds text, and the tree comes back, as it was, when it is cleared. */
export function VaultTree({
  state,
  selectedId,
  onSelect,
}: {
  state: Loaded<VaultTreeModel>
  selectedId: string
  onSelect: (id: string) => void
}): ReactElement {
  const tree = state.data
  const set = useDisclosureSet()
  const treeRef = useRef<HTMLDivElement>(null)
  useTreeNav(treeRef)
  const [query, setQuery] = useState('')
  const search = useVaultSearch(query)

  const parentOf = tree?.parentOf
  const chain = useMemo<ReadonlySet<string>>(() => {
    if (!parentOf || !selectedId || !parentOf.has(selectedId)) return new Set()
    return new Set([...ancestorsOf(parentOf, selectedId), selectedId])
  }, [parentOf, selectedId])
  const { reveal } = set
  useEffect(() => {
    if (chain.size > 0) reveal([...chain].filter((k) => k !== selectedId))
  }, [chain, selectedId, reveal])

  const ctx: Ctx = { set, selectedId, chain, onSelect }
  const searching = search.active

  let body: ReactElement
  if (searching) {
    const settled = search.answered !== '' && search.answered === search.term
    body = (
      <>
        <h3 className="vsr-hd" data-paged-heading tabIndex={-1}>
          Results
        </h3>
        {search.error ? (
          <Message alert>{search.error}</Message>
        ) : search.rows.length > 0 ? (
          <ul className="vhits">
            {search.rows.map((h) => (
              <li key={h.id}>
                <button type="button" className="vhit" aria-current={h.id === selectedId ? 'true' : undefined} onClick={() => onSelect(h.id)}>
                  <span className="vhit-title">{h.title}</span>
                  {h.where !== '' && <span className="vhit-where">{h.where}</span>}
                  {h.snippet !== '' && <span className="vhit-snip">{h.snippet}</span>}
                </button>
              </li>
            ))}
          </ul>
        ) : settled && !search.busy ? (
          <Message>{`No notes match “${search.answered}”.`}</Message>
        ) : (
          <Message>Searching…</Message>
        )}
      </>
    )
  } else if (state.status === 'loading') {
    body = <Message>Loading the vault…</Message>
  } else if (state.status === 'error') {
    body = <Message alert>{state.error}</Message>
  } else if (!tree || tree.roots.length === 0) {
    body = <Message>Nothing has been filed in the vault yet.</Message>
  } else {
    body = (
      <div role="tree" aria-label="Vault notes" ref={treeRef}>
        <Rows nodes={tree.roots} level={1} label="Vault" ctx={ctx} />
      </div>
    )
  }

  return (
    <aside className="vtree" aria-label="Vault">
      <div className="vtree-hd">
        <h2 className="bric">Vault</h2>
        {tree && tree.roots.length > 0 && !searching && (
          <button type="button" className="vcollapse" onClick={set.collapseAll}>
            Collapse all
          </button>
        )}
      </div>
      <label className="vsearch">
        <Icon name="search" size={14} />
        <input
          type="search"
          value={query}
          placeholder="Search the vault"
          aria-label="Search the vault"
          maxLength={SEARCH_MAX}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setQuery('')
          }}
        />
      </label>
      {tree?.truncated && !searching && (
        <p className="vtrunc" role="note">
          {`Showing the newest ${tree.rows.toLocaleString()} notes`}
        </p>
      )}
      <div className="vtree-scroll">{body}</div>
      {searching && <Pagination list={search.list} label="Search results" busy={search.busy} />}
    </aside>
  )
}
