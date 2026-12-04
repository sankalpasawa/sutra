/** E2E CONTRACT GATE — every read the migrated UI depends on, run against a REAL server.
 *
 *  This calls the app's OWN fetchers and mappers (not a copy), so it fails when an endpoint
 *  is missing, renamed, or returns a shape the UI cannot map. That is the gap unit tests with
 *  a stubbed fetch cannot see. READS ONLY: nothing here starts a project, run, recipe or chat
 *  turn, so it never spends model quota.
 *
 *  Run: `E2E_BASE=http://127.0.0.1:8781 npm run test:e2e` (the beta), or :8782 for the release. */
import { E2E_ON } from './setup'

import { fetchAppearance } from '../api/appearance'
import { fetchNeedsYou, fetchHeadsUp } from '../api/attention'
import { fetchChats, fetchChatHistory, fetchChatSession, fetchAttachmentLimits } from '../api/chat'
import { fetchEngineSettings, fetchUsdBudget } from '../api/engineSettings'
import { fetchWorkflowGraph, fetchOrgChartGraph, fetchChartNotes } from '../api/graph'
import { fetchProjects, fetchVaultTree, fetchUsage, fetchAppInfo } from '../api/live'
import { fetchOpsInfo, fetchDoctor, fetchConnectors } from '../api/logs'
import { fetchOrgHistory, fetchOrgSession } from '../api/orgChat'
import { fetchOutputSettings } from '../api/output'
import { fetchDepartments } from '../api/rawchat'
import { fetchRecipes } from '../api/recipes'
import { fetchSectionsDoc } from '../api/sections'
import { fetchModels, fetchWorkdir, fetchLimits, fetchRecurring, fetchNotes } from '../api/settings'
import { fetchWelcome } from '../api/welcome'
import { fetchWork, fetchWorkTags } from '../api/work'

const ORG = 'cs_org'

/** Each case: the feature it backs, and the app's own call. A case passes when the call
 *  resolves (the endpoint answered and the mapper accepted it). */
const CASES: { feature: string; call: () => Promise<unknown> }[] = [
  { feature: 'Start · org chat session', call: () => fetchOrgSession() },
  { feature: 'Start · org chat history', call: () => fetchOrgHistory() },
  // '' = the unscoped (no ?dept) read, which is what the start composer uses
  { feature: 'Start · output-type pick', call: () => fetchOutputSettings('') },
  { feature: 'Start · first-run welcome', call: () => fetchWelcome() },
  { feature: 'Attention · needs-you', call: () => fetchNeedsYou() },
  { feature: 'Attention · heads-up lanes', call: () => fetchHeadsUp() },
  // D423: the default the Start composer's Budget chip draws itself from (effective.usd_budget)
  { feature: 'Start · run budget default', call: () => fetchUsdBudget('') },
  { feature: 'Sidebar · projects', call: () => fetchProjects() },
  { feature: 'Sidebar · sections', call: () => fetchSectionsDoc() },
  { feature: 'Agent Org · workflow graph', call: () => fetchWorkflowGraph() },
  { feature: 'Agent Org · org chart', call: () => fetchOrgChartGraph() },
  { feature: 'Agent Org · chart drift notes', call: () => fetchChartNotes() },
  { feature: 'Chat · session list', call: () => fetchChats() },
  { feature: 'Chat · history (org)', call: () => fetchChatHistory(ORG) },
  { feature: 'Chat · session state (org)', call: () => fetchChatSession(ORG) },
  { feature: 'Chat · attachment limits', call: () => fetchAttachmentLimits() },
  { feature: 'Work · list', call: () => fetchWork({ q: '', tag: '', status: '' }, 50) },
  { feature: 'Work · tag vocabulary', call: () => fetchWorkTags() },
  { feature: 'Recipes · list', call: () => fetchRecipes(false) },
  { feature: 'Vault · tree', call: () => fetchVaultTree() },
  { feature: 'Raw chat · departments', call: () => fetchDepartments() },
  { feature: 'Logs · app info', call: () => fetchOpsInfo() },
  { feature: 'Logs · doctor/health', call: () => fetchDoctor() },
  { feature: 'Logs · connectors', call: () => fetchConnectors() },
  { feature: 'Settings · engine settings', call: () => fetchEngineSettings('') },
  { feature: 'Settings · models', call: () => fetchModels() },
  { feature: 'Settings · working folder', call: () => fetchWorkdir() },
  { feature: 'Settings · limits', call: () => fetchLimits() },
  { feature: 'Settings · recurring work', call: () => fetchRecurring() },
  { feature: 'Settings · notes', call: () => fetchNotes() },
  { feature: 'Settings · usage & cost', call: () => fetchUsage() },
  { feature: 'Settings · avatars/appearance', call: () => fetchAppearance() },
  { feature: 'About · app version', call: () => fetchAppInfo() },
]

describe.skipIf(!E2E_ON)('E2E contract gate — the migrated UI against a live backend', () => {
  it.each(CASES)('$feature reads real data', async ({ call }) => {
    const value = await call()
    expect(value).toBeDefined()
  })
})
