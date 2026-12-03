import { useEffect, useState } from 'react'
import type { GraphData, VaultNote, VaultTreeDept } from '../api/types'
import { LIVE } from '../api/config'
import { getVaultGlobalGraph, getVaultNote, getVaultTree } from '../data/source'
import { vaultGlobalGraph, vaultNote as mockVaultNote, vaultTree } from '../data/mock'

/** The vault views read through the source so they auto-upgrade to /api/vault/*
 *  when it lands. In mock mode they return mock synchronously (no loading flash);
 *  in live mode they fetch and refine. */
export function useVaultTree(): VaultTreeDept[] {
  const [tree, setTree] = useState<VaultTreeDept[]>(vaultTree)
  useEffect(() => {
    if (LIVE) getVaultTree().then(setTree).catch(() => {})
  }, [])
  return tree
}

export function useVaultNote(id: string): VaultNote {
  const [note, setNote] = useState<VaultNote>(() => mockVaultNote(id))
  useEffect(() => {
    setNote(mockVaultNote(id))
    if (LIVE) getVaultNote(id).then(setNote).catch(() => {})
  }, [id])
  return note
}

export function useVaultGlobalGraph(): GraphData {
  const [graph, setGraph] = useState<GraphData>(vaultGlobalGraph)
  useEffect(() => {
    if (LIVE) getVaultGlobalGraph().then(setGraph).catch(() => {})
  }, [])
  return graph
}
