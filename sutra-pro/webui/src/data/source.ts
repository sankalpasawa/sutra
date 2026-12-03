import { LIVE } from '../api/config'
import * as live from '../api/live'
import {
  mockAppInfo,
  mockAttentionItems,
  mockProjects,
  mockProviders,
  mockUsage,
  vaultGlobalGraph,
  vaultNote as mockVaultNote,
  vaultTree,
} from './mock'
import type { AppInfo, AttentionItem, GraphData, Project, ProviderStatus, Usage, VaultNote, VaultTreeDept } from '../api/types'

/** The data source: tries the live endpoint when in live mode, and falls back to
 *  mock on any error (endpoint missing, backend down, 404). So the UI always runs,
 *  and lights up with real data wherever an endpoint exists — the single place the
 *  mock-vs-live decision lives. */
async function liveOrMock<T>(fn: () => Promise<T>, fallback: T, label: string): Promise<T> {
  if (!LIVE) return fallback
  try {
    return await fn()
  } catch (err) {
    if (import.meta.env.DEV) console.warn(`[sutra] live ${label} unavailable, using mock`, err)
    return fallback
  }
}

export const getProjects = (): Promise<Project[]> => liveOrMock(live.fetchProjects, mockProjects, '/api/projects')

export const getAttention = (): Promise<AttentionItem[]> =>
  liveOrMock(live.fetchAttention, mockAttentionItems, '/api/needs-you')

export const getProviders = (): Promise<ProviderStatus[]> =>
  liveOrMock(live.fetchProviders, mockProviders, '/api/connectors/status')
export const getUsage = (): Promise<Usage> => liveOrMock(live.fetchUsage, mockUsage, '/api/usage')
export const getAppInfo = (): Promise<AppInfo> => liveOrMock(live.fetchAppInfo, mockAppInfo, '/api/health')

// Vault: mock today; auto-upgrades to /api/vault/* when sutra-vault-be lands.
export const getVaultTree = (): Promise<VaultTreeDept[]> =>
  liveOrMock(live.fetchVaultTree, vaultTree, '/api/vault/tree')
export const getVaultNote = (id: string): Promise<VaultNote> =>
  liveOrMock(() => live.fetchVaultNote(id), mockVaultNote(id), '/api/vault/doc')
export const getVaultGlobalGraph = (): Promise<GraphData> =>
  liveOrMock(live.fetchVaultGlobalGraph, vaultGlobalGraph, '/api/vault/graph')

export { createProject } from '../api/live'
