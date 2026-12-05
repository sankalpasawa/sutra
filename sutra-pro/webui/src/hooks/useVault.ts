import { useCallback, useEffect, useState } from 'react'
import type { VaultNote, VaultTree } from '../api/types'
import type { VaultGlobalGraph } from '../api/live'
import { fetchVaultGlobalGraph, fetchVaultLinks, fetchVaultLocalGraph, fetchVaultNote, fetchVaultTree } from '../api/live'

/** The vault views, read from /api/vault/* only (SUTRA_VAULT_V1): they start loading, then are ready or say why not. There is no
 *  sample vault to fall back on, so a server without the vault shows the server's own words. */

export interface Loaded<T> {
  status: 'loading' | 'ready' | 'error'
  data: T | null
  error: string
}

const failure = (e: unknown): string => (e instanceof Error && e.message ? e.message : 'The vault could not be read.')

/** The tree, fetched once when the screen opens. */
export function useVaultTree(): Loaded<VaultTree> {
  const [state, setState] = useState<Loaded<VaultTree>>({ status: 'loading', data: null, error: '' })
  useEffect(() => {
    let alive = true
    fetchVaultTree().then(
      (data) => alive && setState({ status: 'ready', data, error: '' }),
      (e: unknown) => alive && setState({ status: 'error', data: null, error: failure(e) }),
    )
    return () => {
      alive = false
    }
  }, [])
  return state
}

export interface VaultNoteState {
  /** `idle`: no note is selected. */
  status: 'idle' | 'loading' | 'ready' | 'error'
  note: VaultNote | null
  error: string
  /** The note itself arrived but its links or its local graph did not. */
  problems: { links?: string; graph?: string }
}

const IDLE: VaultNoteState = { status: 'idle', note: null, error: '', problems: {} }

/** One note: the document first, then its links and its local graph (each fills in on its own, a failure of one never hides the note). */
export function useVaultNote(id: string): VaultNoteState {
  const [held, setHeld] = useState<{ id: string; state: VaultNoteState }>({ id: '', state: IDLE })
  useEffect(() => {
    if (!id) return
    let alive = true
    const patch = (fn: (s: VaultNoteState) => VaultNoteState): void => setHeld((h) => (alive && h.id === id ? { id, state: fn(h.state) } : h))
    setHeld({ id, state: { status: 'loading', note: null, error: '', problems: {} } })
    fetchVaultNote(id).then(
      (note) => {
        if (!alive) return
        patch(() => ({ status: 'ready', note, error: '', problems: {} }))
        fetchVaultLinks(id).then(
          (l) => patch((s) => (s.note ? { ...s, note: { ...s.note, links: l.links, backlinks: l.backlinks } } : s)),
          (e: unknown) => patch((s) => ({ ...s, problems: { ...s.problems, links: failure(e) } })),
        )
        fetchVaultLocalGraph(id).then(
          (graph) => patch((s) => (s.note ? { ...s, note: { ...s.note, graph } } : s)),
          (e: unknown) => patch((s) => ({ ...s, problems: { ...s.problems, graph: failure(e) } })),
        )
      },
      (e: unknown) => patch(() => ({ status: 'error', note: null, error: failure(e), problems: {} })),
    )
    return () => {
      alive = false
    }
  }, [id])
  if (!id) return IDLE
  // the selection moved on and the new note has not been asked for yet: never show the old one under the new address
  return held.id === id ? held.state : { status: 'loading', note: null, error: '', problems: {} }
}

export interface VaultGlobalGraphState extends Loaded<VaultGlobalGraph> {
  /** The group the graph was asked to open (`?expand=`), with the name it had on the cluster that was clicked; null = the whole graph. */
  opened: { group: string; name: string } | null
  /** Open one group of a clustered graph (an `expand=<group>` read), or null to go back to the groups. */
  open: (group: string | null, name?: string) => void
}

/** The whole-corpus graph, read when `enabled` turns true (the overlay opens). Above the server's cap it is clustered (one node per
 *  group): `open(group)` then reads that group's notes (`?expand=<group>`), `open(null)` goes back. The graph on screen stays while the next
 *  one is read, so opening a group never blanks the stage. */
export function useVaultGlobalGraph(enabled: boolean): VaultGlobalGraphState {
  const [state, setState] = useState<Loaded<VaultGlobalGraph>>({ status: 'loading', data: null, error: '' })
  const [opened, setOpened] = useState<{ group: string; name: string } | null>(null)
  const group = opened ? opened.group : null
  useEffect(() => {
    if (!enabled) return
    let alive = true
    setState((prev) => ({ status: 'loading', data: prev.data, error: '' }))
    fetchVaultGlobalGraph(group).then(
      (data) => alive && setState({ status: 'ready', data, error: '' }),
      (e: unknown) => alive && setState((prev) => ({ status: 'error', data: prev.data, error: failure(e) })),
    )
    return () => {
      alive = false
    }
  }, [enabled, group])
  const open = useCallback((next: string | null, name = ''): void => setOpened(next === null ? null : { group: next, name: name || next }), [])
  return { ...state, opened, open }
}
