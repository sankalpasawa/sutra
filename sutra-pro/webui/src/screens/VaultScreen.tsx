import { useState } from 'react'
import type { ReactElement } from 'react'
import { defaultVaultNoteId, vaultNote, vaultTree } from '../data/mock'
import { VaultTree } from './vault/VaultTree'
import { NoteReader } from './vault/NoteReader'
import { LinksPane } from './vault/LinksPane'
import { GlobalGraphOverlay } from './vault/GlobalGraphOverlay'

/** Vault (deck screen 11): a read-only Obsidian-style view over agent artifacts
 *  — a department→agent tree, a note reader with frontmatter chips + [[wikilinks]],
 *  and a right pane with the local graph (Three.js), outgoing links and backlinks.
 *  "Open graph" shows the whole corpus. User-facing name is "Vault", never "Obsidian". */
export function VaultScreen(): ReactElement {
  const [selectedId, setSelectedId] = useState(defaultVaultNoteId)
  const [globalOpen, setGlobalOpen] = useState(false)
  const note = vaultNote(selectedId)

  return (
    <div className="vault">
      <VaultTree tree={vaultTree} selectedId={selectedId} onSelect={setSelectedId} />
      <NoteReader note={note} onOpenGraph={() => setGlobalOpen(true)} onNavigate={setSelectedId} />
      <LinksPane note={note} onSelect={setSelectedId} />
      {globalOpen && (
        <GlobalGraphOverlay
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
