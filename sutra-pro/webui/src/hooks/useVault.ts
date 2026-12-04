import { useEffect, useState } from 'react'
import type { GraphData, VaultNote, VaultTreeDept } from '../api/types'
import { LIVE } from '../api/config'
import { getVaultGlobalGraph, getVaultNote, getVaultTree } from '../data/source'
import { vaultGlobalGraph, vaultNote as mockVaultNote, vaultTree } from '../data/mock'

const NO_GRAPH: GraphData = { nodes: [], edges: [] }

/** What the reader shows before a live note arrives (and for an empty vault). */
export const EMPTY_NOTE: VaultNote = {
  id: '',
  title: '',
  crumb: '',
  chips: [],
  lede: '',
  body: '',
  links: [],
  backlinks: [],
  graph: NO_GRAPH,
}

/** The vault views. Served app: /api/vault/* — they start empty and fill in, never a
 *  flash of the sample vault. Vite dev / tests: the mock, synchronously. */
export function useVaultTree(): VaultTreeDept[] {
  const [tree, setTree] = useState<VaultTreeDept[]>(() => (LIVE ? [] : vaultTree))
  useEffect(() => {
    if (!LIVE) return
    let alive = true
    getVaultTree()
      .then((t) => {
        if (alive) setTree(t)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [])
  return tree
}

export function useVaultNote(id: string): VaultNote {
  const [note, setNote] = useState<VaultNote>(() => (LIVE ? EMPTY_NOTE : mockVaultNote(id)))
  useEffect(() => {
    if (!LIVE) {
      setNote(mockVaultNote(id))
      return
    }
    if (!id) return
    let alive = true
    getVaultNote(id)
      .then((n) => {
        if (alive) setNote(n)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [id])
  return note
}

export function useVaultGlobalGraph(): GraphData {
  const [graph, setGraph] = useState<GraphData>(() => (LIVE ? NO_GRAPH : vaultGlobalGraph))
  useEffect(() => {
    if (!LIVE) return
    let alive = true
    getVaultGlobalGraph()
      .then((g) => {
        if (alive) setGraph(g)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [])
  return graph
}
