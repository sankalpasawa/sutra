/** The org / graph / teams / rules cluster has ONE runtime path, the network (D540): a read that fails shows an honest empty or error
 *  state, never a sample org, team or rule. Every URL below is exact (`routeFetch` throws on any other), and
 *  every POST/PUT is the stub only. */
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { useOrgChart } from '../hooks/useOrgChart'
import { useSharedLibrary } from '../hooks/useSharedLibrary'
import { useTeamRules } from '../hooks/useTeamRules'
import { CHANGES_FIXTURE, CHART_FIXTURE, CHART_VIEW_FIXTURE, WORKFLOW_FIXTURE } from '../test/fixtures/org/graph'
import { teamRulesFixture } from '../test/fixtures/org/rules'
import { errorEnvelope, routeFetch, type Harness, type RouteTable } from '../test/liveHarness'

let net: Harness | null = null
const serve = (table: RouteTable): Harness => {
  net = routeFetch(table)
  return net
}
const asked = (h: Harness): string[] => h.calls().map((c) => `${c.method} ${c.url}`)

afterEach(() => {
  cleanup()
  net?.restore()
  net = null
})

const DOWN = (): Response => errorEnvelope(500, 'internal', 'down')

describe('useOrgChart reads only the network', () => {
  const READS = {
    'GET /api/graph?level=chart': WORKFLOW_FIXTURE,
    'GET /api/chart': CHART_VIEW_FIXTURE,
    'GET /api/chart/notes': { notes: [], total: 0 },
    'GET /api/chart/changes?limit=50&newest=true': CHANGES_FIXTURE,
  }

  it('starts empty and loading (no sample org painted first), then fills from exactly the four reads', async () => {
    const h = serve(READS)
    const { result } = renderHook(() => useOrgChart())
    expect(result.current.status).toBe('loading')
    expect(result.current.workflowWire.nodes).toEqual([])
    expect(result.current.chartNodes).toEqual([])
    expect(result.current.changes).toEqual([])
    await waitFor(() => expect(result.current.status).toBe('ready'))
    expect(result.current.chartNodes.map((n) => n.id)).toEqual(CHART_FIXTURE.map((n) => n.id))
    expect(result.current.changes).toHaveLength(2)
    expect(asked(h).sort()).toEqual(Object.keys(READS).sort())
    expect(h.unmatched()).toEqual([])
  })

  it('a team filter and the Detail level change the one graph URL, nothing else', async () => {
    const h = serve({ ...READS, 'GET /api/graph?level=full&dept=growth': WORKFLOW_FIXTURE })
    const { result } = renderHook(() => useOrgChart({ level: 'full', deptFilter: 'growth' }))
    await waitFor(() => expect(result.current.status).toBe('ready'))
    expect(asked(h)).toContain('GET /api/graph?level=full&dept=growth')
    expect(asked(h)).not.toContain('GET /api/graph?level=chart')
  })

  it('a failed first read is the error state with an empty org, never the sample one', async () => {
    serve({ ...READS, 'GET /api/graph?level=chart': DOWN })
    const { result } = renderHook(() => useOrgChart())
    await waitFor(() => expect(result.current.status).toBe('error'))
    expect(result.current.workflowWire).toEqual({ nodes: [], edges: [] })
    expect(result.current.chartNodes).toEqual([])
    expect(result.current.changes).toEqual([])
  })
})

describe('useTeamRules reads only the network', () => {
  it('loads exactly GET /api/departments/web/rules and shows what the server answered', async () => {
    const h = serve({ 'GET /api/departments/web/rules': teamRulesFixture('web') })
    const { result } = renderHook(() => useTeamRules('web'))
    expect(result.current.status).toBe('loading')
    await waitFor(() => expect(result.current.status).toBe('ready'))
    if (result.current.status === 'ready') expect(result.current.rules.rules.map((r) => r.text)).toEqual(['Keep the hero copy under 12 words.', 'Never promise a launch date we have not agreed.'])
    expect(asked(h)).toEqual(['GET /api/departments/web/rules'])
  })

  it('with no team it reads nothing and never invents a rule list', async () => {
    const h = serve({})
    const { result } = renderHook(() => useTeamRules(null))
    await new Promise((r) => setTimeout(r, 20))
    expect(result.current.status).toBe('loading')
    expect(h.calls()).toEqual([])
  })

  it('a failed read is the error state', async () => {
    serve({ 'GET /api/departments/web/rules': DOWN })
    const { result } = renderHook(() => useTeamRules('web'))
    await waitFor(() => expect(result.current.status).toBe('error'))
  })

  it('adding a line PUTs the whole list with its rev, and shows what the server sent back', async () => {
    const saved = { ...teamRulesFixture('web'), rules: [...teamRulesFixture('web').rules, { tag: 'custom', text: 'Keep it short' }], rev: 'rev2' }
    const h = serve({ 'GET /api/departments/web/rules': teamRulesFixture('web'), 'PUT /api/departments/web/rules': saved })
    const { result } = renderHook(() => useTeamRules('web'))
    await waitFor(() => expect(result.current.status).toBe('ready'))
    act(() => result.current.add('Keep it short'))
    await waitFor(() => expect(asked(h)).toContain('PUT /api/departments/web/rules'))
    const put = h.calls().find((c) => c.method === 'PUT')
    expect(put?.body).toEqual({ rules: [...teamRulesFixture('web').rules, { tag: 'custom', text: 'Keep it short' }], rev: 'abc123def456' })
    await waitFor(() => {
      if (result.current.status === 'ready') expect(result.current.rules.rules).toHaveLength(3)
      else throw new Error('not ready')
    })
  })
})

describe('useSharedLibrary reads only the network', () => {
  it('useSharedLibrary: loading first (no sample repo), the error state when the read fails', async () => {
    const h = serve({ 'GET /api/shared-library?dept=web': DOWN })
    const { result } = renderHook(() => useSharedLibrary('web'))
    expect(result.current.status).toBe('loading')
    await waitFor(() => expect(result.current.status).toBe('error'))
    expect(asked(h)).toEqual(['GET /api/shared-library?dept=web'])
  })
})
