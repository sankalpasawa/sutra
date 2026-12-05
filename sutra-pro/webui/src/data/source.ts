import { LIVE } from '../api/config'
import * as live from '../api/live'
import {
  agentOrgGraph,
  mockAppInfo,
  mockAttentionItems,
  mockProjects,
  mockProviders,
  mockSkills,
  mockTemplates,
  mockUsage,
  vaultGlobalGraph,
  vaultNote as mockVaultNote,
  vaultTree,
} from './mock'
import type {
  AppInfo,
  AttentionItem,
  GraphData,
  Project,
  ProjectDetail,
  ProviderStatus,
  Skill,
  Template,
  Usage,
  VaultNote,
  VaultTreeDept,
} from '../api/types'

/** The data source — the single place the mock-vs-live decision lives. In the served
 *  app (LIVE) it calls the real endpoint and lets an error propagate, so the screen
 *  shows an empty or error state — NEVER sample data. Outside it (vite dev / tests, no
 *  backend) it returns the mock. */
async function liveOrMock<T>(fn: () => Promise<T>, mock: T, label: string): Promise<T> {
  if (!LIVE) return mock
  try {
    return await fn()
  } catch (err) {
    if (import.meta.env.DEV) console.warn(`[sutra] live ${label} failed`, err)
    throw err
  }
}

export const getProjects = (): Promise<Project[]> => liveOrMock(live.fetchProjects, mockProjects, '/api/projects')

export const getAttention = (): Promise<AttentionItem[]> =>
  liveOrMock(live.fetchAttention, mockAttentionItems, '/api/needs-you')

export const getProviders = (): Promise<ProviderStatus[]> =>
  liveOrMock(live.fetchProviders, mockProviders, '/api/connectors/status')
export const getUsage = (): Promise<Usage> => liveOrMock(live.fetchUsage, mockUsage, '/api/usage')
export const getAppInfo = (): Promise<AppInfo> => liveOrMock(live.fetchAppInfo, mockAppInfo, '/api/health')

// Vault (SUTRA_VAULT_V1): /api/vault/*.
export const getVaultTree = (): Promise<VaultTreeDept[]> =>
  liveOrMock(live.fetchVaultTree, vaultTree, '/api/vault/tree')
export const getVaultNote = (id: string): Promise<VaultNote> =>
  liveOrMock(() => live.fetchVaultNote(id), mockVaultNote(id), '/api/vault/doc')
export const getVaultGlobalGraph = (): Promise<GraphData> =>
  liveOrMock(live.fetchVaultGlobalGraph, vaultGlobalGraph, '/api/vault/graph')

/** One project's page (GET /api/projects/{id} + its hand-off log). A project that does
 *  not exist rejects with ApiError(404) and the page says so — never a sample project.
 *  (Vite dev / tests read the mock synchronously in useProjectDetail.) */
export const getProjectDetail = (id: string): Promise<ProjectDetail> => live.fetchProjectDetail(id)

/** The app-wide library (templates + skills): the vault's library section. */
export const getLibrary = (): Promise<{ templates: Template[]; skills: Skill[] }> =>
  liveOrMock(live.fetchLibrary, { templates: mockTemplates, skills: mockSkills }, '/api/vault/tree (library)')

/** The org chart as the Agent Org graph (GET /api/chart). */
export const getOrgChart = (): Promise<GraphData> => liveOrMock(live.fetchOrgChart, agentOrgGraph, '/api/chart')

/** The owner's sidebar sections (GET /api/sections). */

export { answerDecision, createProject } from '../api/live'
