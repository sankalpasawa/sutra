import { useMemo } from 'react'
import { fetchStanding } from '../api/org'
import { fetchVaultTree } from '../api/vault'
import { useRead } from '../screens/team/side/useRead'
import { vaultMap } from '../screens/vault/tree'
import type { VaultMap } from '../screens/vault/tree'

/** Every note of the Vault in its place. Which teams are one project comes from another answer; without it each team stands for itself. */
export function useVault(): { status: 'loading' | 'ready' | 'failed'; map: VaultMap | null; error?: unknown; again: () => void } {
  const { read, again } = useRead(async () => Promise.all([fetchVaultTree(), fetchStanding().catch(() => null)]), 'vault')
  const data = read.status === 'ready' ? read.data : null
  const map = useMemo(() => {
    if (!data) return null
    const [shelves, standing] = data
    return vaultMap(shelves, standing && new Map([...standing].map(([id, s]) => [id, s.project])))
  }, [data])
  return { status: read.status, map, error: read.status === 'failed' ? read.error : undefined, again }
}
