import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReactElement } from 'react'
import { useSearchParams } from 'react-router-dom'
import { fetchVaultResolve } from '../api/live'
import { useVaultGlobalGraph, useVaultNote, useVaultTree } from '../hooks/useVault'
import { VaultTree } from './vault/VaultTree'
import { NoteReader } from './vault/NoteReader'
import { LinksPane } from './vault/LinksPane'
import { GlobalGraphOverlay } from './vault/GlobalGraphOverlay'

/** A vault note is a `.md` path; the graph also draws runs, builders and clusters, which are not notes. */
const isNotePath = (id: string): boolean => /\.md$/i.test(id)

/** Vault (deck screen 11): a read-only Obsidian-style view over agent artifacts — a department > run > note tree, a note reader
 *  with frontmatter chips and [[wikilinks]], and a right pane with the local graph (Three.js), outgoing links and backlinks.
 *  "Open graph" shows the whole corpus. The selected note is the address (`/vault?note=<path>`): a link, a backlink, a graph click,
 *  a search hit and a [[wikilink]] all set it, and with none nothing is open (D536). Data is /api/vault/* only (user-facing name
 *  "Vault", never "Obsidian"). */
export function VaultScreen(): ReactElement {
  const [params, setParams] = useSearchParams()
  const noteId = params.get('note') ?? ''
  const tree = useVaultTree()
  const note = useVaultNote(noteId)
  const [globalOpen, setGlobalOpen] = useState(false)
  const globalGraph = useVaultGlobalGraph(globalOpen)
  const [notice, setNotice] = useState('')

  const openNote = useCallback(
    (id: string): void => {
      if (!isNotePath(id)) return
      setNotice('')
      setParams((prev) => {
        const next = new URLSearchParams(prev)
        next.set('note', id)
        return next
      })
    },
    [setParams],
  )

  // the note the [[wikilink]] is resolved from; a late answer for a note the person has left is dropped
  const from = useRef(noteId)
  from.current = noteId
  useEffect(() => setNotice(''), [noteId])
  const followLink = useCallback(
    (target: string): void => {
      const source = from.current
      fetchVaultResolve(target, source).then(
        (path) => {
          if (from.current !== source) return
          if (path) openNote(path)
          else setNotice(`“${target}” is not a note.`)
        },
        (e: unknown) => {
          if (from.current !== source) return
          setNotice(e instanceof Error && e.message ? e.message : `“${target}” could not be opened.`)
        },
      )
    },
    [openNote],
  )

  return (
    <div className="vault">
      <VaultTree state={tree} selectedId={noteId} onSelect={openNote} />
      <NoteReader id={noteId} state={note} notice={notice} onOpenGraph={() => setGlobalOpen(true)} onWikilink={followLink} />
      <LinksPane state={note} onSelect={openNote} />
      {globalOpen && (
        <GlobalGraphOverlay
          state={globalGraph}
          selectedId={noteId}
          onClose={() => setGlobalOpen(false)}
          onSelect={(id) => {
            if (!isNotePath(id)) return
            openNote(id)
            setGlobalOpen(false)
          }}
        />
      )}
    </div>
  )
}
