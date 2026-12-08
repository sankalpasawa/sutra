/** E2E CONTRACT GATE — every read the migrated UI depends on, run against a REAL server.
 *
 *  This calls the app's OWN fetchers and mappers (not a copy), so it fails when an endpoint
 *  is missing, renamed, or returns a shape the UI cannot map. That is the gap unit tests with
 *  a stubbed fetch cannot see. READS ONLY: nothing here starts a project, run, recipe or chat
 *  turn, so it never spends model quota.
 *
 *  Run: `E2E_BASE=http://127.0.0.1:8781 npm run test:e2e` (the beta), or :8782 for the release. */
import { E2E_ON } from './setup'

import { ApiError, api } from '../api/client'
import { fetchFileContent, fetchFiles } from '../api/projectContext'
import { fetchAppearance } from '../api/appearance'
import { fetchAgentCounters } from '../api/agentCounters'
import { fetchAuditScores } from '../api/auditScores'
import { fetchNeedsYou, fetchHeadsUp } from '../api/attention'
import { fetchChats, fetchChatHistory, fetchChatSession } from '../api/chat'
import { fetchEngineSettings, fetchUsdBudget } from '../api/engineSettings'
import { mapChartNotes, mapOrgChartView, mapWorkflowGraph } from '../api/graph'
import type { ChartNotesOut, ChartViewOut, GraphViewOut } from '../api/graph'
import { fetchProjects, fetchVaultTree, fetchUsage, fetchAppInfo } from '../api/live'
import { fetchOpsInfo, fetchDoctor, fetchConnectors } from '../api/logs'
import { fetchSkills } from '../api/libraryItems'
import { fetchOutputSettings } from '../api/output'
import { fetchDepartments } from '../api/rawchat'
import { fetchRecipes } from '../api/recipes'
import { fetchSectionsDoc } from '../api/sections'
import { fetchTranscript, transcriptDownloadHref } from '../api/sessionFeed'
import { fetchTeamState } from '../api/teamRun'
import { fetchModels, fetchWorkdir, fetchLimits, fetchRecurring, fetchNotes } from '../api/settings'
import { fetchWelcome } from '../api/welcome'
import { fetchWorkCount, fetchWorkPage, fetchWorkTags } from '../api/work'

const ORG = 'cs_org'

/** Each case: the feature it backs, and the app's own call. A case passes when the call
 *  resolves (the endpoint answered and the mapper accepted it). */
const CASES: { feature: string; call: () => Promise<unknown> }[] = [
  // '' = the unscoped (no ?dept) read, which is what the start composer uses
  { feature: 'Start · output-type pick', call: () => fetchOutputSettings('') },
  { feature: 'Start · first-run welcome', call: () => fetchWelcome() },
  { feature: 'Attention · needs-you', call: () => fetchNeedsYou() },
  { feature: 'Attention · heads-up lanes', call: () => fetchHeadsUp() },
  // D423: the default the Start composer's Budget chip draws itself from (effective.usd_budget)
  { feature: 'Start · run budget default', call: () => fetchUsdBudget('') },
  { feature: 'Sidebar · projects', call: () => fetchProjects() },
  { feature: 'Sidebar · sections', call: () => fetchSectionsDoc() },
  // The Agent Org reads, at the exact routes useOrgChart issues (hooks/useOrgChart.ts), through the app's own mappers.
  { feature: 'Agent Org · workflow graph', call: async () => mapWorkflowGraph((await api.get<GraphViewOut>('/api/graph?level=chart')) ?? {}) },
  {
    feature: 'Agent Org · org chart',
    call: async () => {
      const chart = await api.get<ChartViewOut>('/api/chart')
      return mapOrgChartView(Array.isArray(chart?.nodes) ? chart.nodes : [])
    },
  },
  { feature: 'Agent Org · chart drift notes', call: async () => mapChartNotes((await api.get<ChartNotesOut>('/api/chart/notes')) ?? {}) },
  { feature: 'Agent Org · chart change log', call: () => api.get<unknown[]>('/api/chart/changes?limit=50&newest=true') },
  { feature: 'Chat · session list', call: () => fetchChats() },
  { feature: 'Chat · history (org)', call: () => fetchChatHistory(ORG) },
  { feature: 'Chat · session state (org)', call: () => fetchChatSession(ORG) },
  { feature: 'Work · list', call: () => fetchWorkPage({ q: '', tag: '', status: '' }, 1, 50) },
  { feature: 'Work · count', call: () => fetchWorkCount({ q: '', tag: '', status: '' }) },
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
  // The session transcript: the exact record behind a chat (GET /api/chats/{sid}/transcript). The org chat may have no turn yet:
  // that is a 200 page with `source: "none"` and a reason, never an error. Reads only; it starts nothing and spends no quota.
  { feature: 'Session · transcript (org chat)', call: () => fetchTranscript(ORG, {}) },
  {
    feature: 'Session · transcript download href',
    call: async () => {
      const res = await fetch(transcriptDownloadHref(ORG))
      if (!res.ok) throw new Error(`GET ${transcriptDownloadHref(ORG)} answered ${res.status}`)
      return res.headers.get('content-disposition') ?? 'ok'
    },
  },
  // The team page reads (GET /api/state?dept=): the first team there is, or an honest "no team yet" on a fresh install.
  {
    feature: 'Team · run state',
    call: async () => {
      const first = (await fetchDepartments())[0]
      return first ? fetchTeamState(first.id, 0) : 'no team yet'
    },
  },
  // D569: what the judge and Audit scored for the team's current run, read from the run's files (GET /api/audit-scores?dept=): valid and empty for a team with no run.
  {
    feature: 'Team · audit scores',
    call: async () => {
      const first = (await fetchDepartments())[0]
      return first ? fetchAuditScores(first.id) : 'no team yet'
    },
  },
  // D578: what the function agents did, counted from the run's own files (GET /api/agent-counters?dept=): every count null for a team with no run.
  {
    feature: 'Team · agent counters',
    call: async () => {
      const first = (await fetchDepartments())[0]
      return first ? fetchAgentCounters(first.id) : 'no team yet'
    },
  },
  // Library · skills: only what an agent made (an empty page on a machine where none did).
  { feature: 'Library · skills (agent-made only)', call: () => fetchSkills({ offset: 0, limit: 24 }) },
]

describe.skipIf(!E2E_ON)('E2E contract gate — the migrated UI against a live backend', () => {
  it.each(CASES)('$feature reads real data', async ({ call }) => {
    const value = await call()
    expect(value).toBeDefined()
  })

  /** The session transcript, for whatever sessions this machine has: a session with no turn answers a 200 page `source: "none"` with a
   *  reason, one with a turn answers its events, and an id that belongs to nobody answers the app's own `not_found` envelope (a route that
   *  does not exist answers the framework's bare 404, no `code`). Reads only. */
  it.runIf(E2E_ON)('Session · transcript: no turn, a turn, and no such session', async () => {
    const sessions = await fetchChats()
    expect(sessions.length).toBeGreaterThan(0)
    for (const s of sessions.slice(0, 12)) {
      const page = await fetchTranscript(s.id, {})
      expect(['claude', 'engine', 'none']).toContain(page.source)
      expect(Array.isArray(page.events)).toBe(true)
      if (page.source === 'none') {
        expect(page.events).toEqual([])
        expect(typeof page.reason).toBe('string')
        expect(page.reason).not.toBe('')
      }
    }
    const refused = await fetchTranscript('cs_ffffffffffff', {}).catch((e: unknown) => e)
    expect(refused).toBeInstanceOf(ApiError)
    expect((refused as ApiError).status).toBe(404)
    expect((refused as ApiError).code).toBe('not_found')
  })

  /** D515 — the Files tab's file reader, checked without a fixture: nothing is uploaded, nothing
   *  is removed, and no project, run or chat turn is started.
   *
   *  Two ways to prove it, whichever this machine's data allows:
   *    * a team that HAS a readable file: its text is read through the app's own fetcher, so a
   *      missing route, a renamed path or a shape the mapper cannot take fails here.
   *    * no file anywhere: a well-formed id that belongs to nobody must come back as the APP's
   *      own `not_found` envelope. A route that does not exist answers the framework's bare 404
   *      instead (no `code`), which is exactly the gap this case is here to catch. */
  it.runIf(E2E_ON)('Project · a file’s text (D515)', async () => {
    const teams = await fetchDepartments()
    for (const team of teams.slice(0, 10)) {
      const listing = await fetchFiles(team.id).catch(() => null)
      const readable = listing?.files.find((f) => !f.referenceOnly)
      if (!readable) continue
      const got = await fetchFileContent(team.id, readable.id)
      expect(got.id).toBe(readable.id)
      expect(typeof got.text).toBe('string')
      expect(typeof got.truncated).toBe('boolean')
      expect(got.maxBytes).toBeGreaterThan(0)
      return
    }
    const dept = teams[0]?.id
    if (!dept) return // a brand-new install with no team at all: nothing to address the route with
    const refused = await fetchFileContent(dept, 'pf_000000000000').catch((e: unknown) => e)
    expect(refused).toBeInstanceOf(ApiError)
    expect((refused as ApiError).status).toBe(404)
    expect((refused as ApiError).code).toBe('not_found') // the app's envelope, so the route is really there
  })
})
