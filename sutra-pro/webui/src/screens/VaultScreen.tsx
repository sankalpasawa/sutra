import { useState } from 'react'
import type { ReactElement } from 'react'
import { defaultVaultNoteId } from '../data/mock'
import { useVaultGlobalGraph, useVaultNote, useVaultTree } from '../hooks/useVault'
import { VaultTree } from './vault/VaultTree'
import { NoteReader } from './vault/NoteReader'
import { LinksPane } from './vault/LinksPane'
import { GlobalGraphOverlay } from './vault/GlobalGraphOverlay'

/** Vault (deck screen 11): a read-only Obsidian-style view over agent artifacts
 *  — a department→agent tree, a note reader with frontmatter chips + [[wikilinks]],
 *  and a right pane with the local graph (Three.js), outgoing links and backlinks.
 *  "Open graph" shows the whole corpus. Data comes through the source layer, which
 *  serves /api/vault/* in live mode and mock otherwise (user-facing name "Vault",
 *  never "Obsidian"). */
export function VaultScreen(): ReactElement {
  const [selectedId, setSelectedId] = useState(defaultVaultNoteId)
  const [globalOpen, setGlobalOpen] = useState(false)
  const tree = useVaultTree()
  const note = useVaultNote(selectedId)
  const globalGraph = useVaultGlobalGraph()

  return (
    <div className="vault">
      <VaultTree tree={tree} selectedId={selectedId} onSelect={setSelectedId} />
      <NoteReader note={note} onOpenGraph={() => setGlobalOpen(true)} onNavigate={setSelectedId} />
      <LinksPane note={note} onSelect={setSelectedId} />
      {globalOpen && (
        <GlobalGraphOverlay
          data={globalGraph}
          selectedId={selectedId}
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
