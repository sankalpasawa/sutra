import { useMemo, useState } from 'react'
import type { ReactElement } from 'react'
import type { VaultTreeDept } from '../api/types'
import { useVaultGlobalGraph, useVaultNote, useVaultTree } from '../hooks/useVault'
import { VaultTree } from './vault/VaultTree'
import { NoteReader } from './vault/NoteReader'
import { LinksPane } from './vault/LinksPane'
import { GlobalGraphOverlay } from './vault/GlobalGraphOverlay'

/** The id of the first note in the tree, so the reader opens on real content
 *  (the live vault) instead of a hardcoded mock id. */
function firstNoteId(tree: VaultTreeDept[]): string {
  for (const dept of tree) for (const agent of dept.agents) if (agent.notes.length) return agent.notes[0].id
  return ''
}

/** Vault (deck screen 11): a read-only Obsidian-style view over agent artifacts
 *  — a department→agent tree, a note reader with frontmatter chips + [[wikilinks]],
 *  and a right pane with the local graph (Three.js), outgoing links and backlinks.
 *  "Open graph" shows the whole corpus. Data comes through the source layer, which
 *  serves /api/vault/* in live mode and mock otherwise (user-facing name "Vault",
 *  never "Obsidian"). */
export function VaultScreen(): ReactElement {
  const tree = useVaultTree()
  const [selectedId, setSelectedId] = useState('')
  const firstId = useMemo(() => firstNoteId(tree), [tree])
  const activeId = selectedId || firstId
  const note = useVaultNote(activeId)
  const [globalOpen, setGlobalOpen] = useState(false)
  const globalGraph = useVaultGlobalGraph()

  return (
    <div className="vault">
      <VaultTree tree={tree} selectedId={activeId} onSelect={setSelectedId} />
      <NoteReader note={note} onOpenGraph={() => setGlobalOpen(true)} onNavigate={setSelectedId} />
      <LinksPane note={note} onSelect={setSelectedId} />
      {globalOpen && (
        <GlobalGraphOverlay
          data={globalGraph}
          selectedId={activeId}
          onClose={() => setGlobalOpen(false)}
          onSelect={(id) => {
            setSelectedId(id)
            setGlobalOpen(false)
          }}
        />
      )}
    </div>
  )
}
