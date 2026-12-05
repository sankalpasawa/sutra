import { useEffect, useState } from 'react'
import type { GraphData, VaultNote, VaultTree } from '../api/types'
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

/** The whole-corpus graph, fetched the first time `enabled` turns true (the overlay opens), then kept. */
export function useVaultGlobalGraph(enabled: boolean): Loaded<GraphData> {
  const [state, setState] = useState<Loaded<GraphData>>({ status: 'loading', data: null, error: '' })
  useEffect(() => {
    if (!enabled) return
    let alive = true
    fetchVaultGlobalGraph().then(
      (data) => alive && setState({ status: 'ready', data, error: '' }),
      (e: unknown) => alive && setState({ status: 'error', data: null, error: failure(e) }),
    )
    return () => {
      alive = false
    }
  }, [enabled])
  return state
}
