/** The reads the served Start screen makes on mount, by exact `METHOD /path?query` key, for tests that mount <StartScreen/> against
 *  the live harness (routeFetch). Test-only. Every call is a GET: nothing here starts a run or spends quota. */
import type { RouteTable } from './liveHarness'
import { sessionWire } from './fixtures/chatWire'
import { SANDBOX_MAC } from './fixtures/sandbox'

export const START_TYPES = [
  { name: 'website', label: 'Website', form: 'site', pin: true },
  { name: 'report', label: 'Report', form: 'doc', pin: true },
]

/** The owner's sidebar sections (GET /api/sections): one, folded shut. */
export const START_SECTIONS = { version: 1, sections: [{ id: 'sec_hr0001', name: 'People & HR', teams: [], collapsed: true }] }

export function startReads(over: RouteTable = {}): RouteTable {
  return {
    'GET /api/engine/settings': { output_types: START_TYPES, effective: { output: 'auto', usd_budget: 20 } },
    'GET /api/chats/cs_org': sessionWire({ id: 'cs_org' }),
    'GET /api/chats/cs_org/messages?after=0&limit=200': { messages: [], next_after: 0 },
    'GET /api/sections': START_SECTIONS,
    'GET /api/teams/last': { dept: '' },
    'GET /api/departments': [],
    'GET /api/needs-you': [],
    'GET /api/decided?limit=20': { total: 0, rows: [] },
    'GET /api/ops/welcome': { seen: true, facts: null },
    'GET /api/engine/sandbox': SANDBOX_MAC, // the shell's one question about the Windows sandbox (D571): none on a Mac
    ...over,
  }
}
