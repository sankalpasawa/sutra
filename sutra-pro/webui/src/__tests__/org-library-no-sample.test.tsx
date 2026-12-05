/** The org / graph / teams / rules cluster has ONE runtime path, the network (D540): a read that fails shows an honest empty or error
 *  state, never a sample org, team, rule, catalog or program. Every URL below is exact (`routeFetch` throws on any other), and
 *  every POST/PUT is the stub only. */
import { act, cleanup, fireEvent, renderHook, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { useCatalog } from '../hooks/useCatalog'
import { useOrgChart } from '../hooks/useOrgChart'
import { useRules } from '../hooks/useRules'
import { useSharedLibrary } from '../hooks/useSharedLibrary'
import { useTeamRules } from '../hooks/useTeamRules'
import { CHANGES_FIXTURE, CHART_FIXTURE, CHART_VIEW_FIXTURE, WORKFLOW_FIXTURE } from '../test/fixtures/org/graph'
import { teamRulesFixture } from '../test/fixtures/org/rules'
import { DEPARTMENTS, PACKS, SHARED_STATUS, libraryPage, teamRules, templateRows, wireArtifact } from '../test/fixtures/library'
import { mountLibrary, teardownLibrary } from '../test/libraryKit'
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
  teardownLibrary()
})

const RULES = [
  { tag: 'always', text: 'Keep it plain.' },
  { tag: 'ask', text: 'Ask before emailing.' },
]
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

describe('useCatalog / useSharedLibrary / useRules read only the network', () => {
  it('useCatalog: loading, never a sample artifact; no team reads nothing; a failure is the error state', async () => {
    const h = serve({ 'GET /api/catalog?dept=web': DOWN })
    const none = renderHook(() => useCatalog(null))
    expect(none.result.current.status).toBe('missing')
    expect(h.calls()).toEqual([])
    const { result } = renderHook(() => useCatalog('web'))
    expect(result.current.status).toBe('loading')
    await waitFor(() => expect(result.current.status).toBe('error'))
    expect(asked(h)).toEqual(['GET /api/catalog?dept=web'])
  })

  it('useSharedLibrary: loading first (no sample repo), the error state when the read fails', async () => {
    const h = serve({ 'GET /api/shared-library?dept=web': DOWN })
    const { result } = renderHook(() => useSharedLibrary('web'))
    expect(result.current.status).toBe('loading')
    await waitFor(() => expect(result.current.status).toBe('error'))
    expect(asked(h)).toEqual(['GET /api/shared-library?dept=web'])
  })

  it('useRules: the rules and the packs are the two reads; one failing is the error state', async () => {
    const h = serve({ 'GET /api/departments/web/rules': DOWN, 'GET /api/packs': PACKS })
    const { result } = renderHook(() => useRules('web'))
    expect(result.current.status).toBe('loading')
    await waitFor(() => expect(result.current.status).toBe('error'))
    expect(asked(h).sort()).toEqual(['GET /api/departments/web/rules', 'GET /api/packs'])
  })

  it('useRules: a save is a PUT stub call and a refused one changes nothing on screen', async () => {
    const h = serve({
      'GET /api/departments/web/rules': teamRules(RULES),
      'GET /api/packs': PACKS,
      'PUT /api/departments/web/rules': () => errorEnvelope(500, 'internal', 'down'),
    })
    const { result } = renderHook(() => useRules('web'))
    await waitFor(() => expect(result.current.status).toBe('ready'))
    let out = { ok: true, error: '' }
    await act(async () => {
      out = await result.current.save({ rules: [{ tag: 'never', text: 'x' }], rev: 'abc123def456' })
    })
    expect(out.ok).toBe(false)
    expect(asked(h).filter((c) => c.startsWith('PUT'))).toEqual(['PUT /api/departments/web/rules'])
    expect(result.current.status).toBe('ready')
    if (result.current.status === 'ready') expect(result.current.rules.rules.map((r) => r.text)).toEqual(['Keep it plain.', 'Ask before emailing.'])
  })
})

describe('the Library team panel reads the one shared team list', () => {
  const base = {
    'GET /api/departments': DEPARTMENTS,
    'GET /api/needs-you': [],
    'GET /api/packs': PACKS,
    'GET /api/vault/library?kind=template&offset=0&limit=24': libraryPage('template', templateRows(1, 1), 1, 0, 24),
  }

  it('the team choice lists the teams the server has, and only those', async () => {
    const { net: n } = await mountLibrary('/library?tab=catalog', { ...base, 'GET /api/catalog?dept=web': { schema: 'library/1', artifacts: [] }, 'GET /api/shared-library?dept=web': SHARED_STATUS })
    const picker = await screen.findByRole('combobox', { name: 'Pick a team' })
    await waitFor(() => expect([...picker.querySelectorAll('option')].map((o) => o.textContent)).toEqual(['Web', 'Web design']))
    expect(n.calls().map((c) => `${c.method} ${c.url}`).sort()).toEqual(['GET /api/catalog?dept=web', 'GET /api/departments', 'GET /api/needs-you', 'GET /api/shared-library?dept=web'])
  })

  it('when the teams cannot load, Rules says so and shows no sample team or rule', async () => {
    await mountLibrary('/library?tab=rules', { ...base, 'GET /api/departments': DOWN })
    expect(await screen.findByRole('alert')).toHaveTextContent('Teams could not load right now.')
    expect(screen.queryByText('Growth')).toBeNull()
    expect(screen.queryByText(/Keep the brand voice/)).toBeNull()
    expect(screen.queryByRole('option', { name: 'Operations' })).toBeNull()
  })
})

describe('a program shows only what the server recorded', () => {
  const program = wireArtifact(1, {
    id: 'j2-run1/csv-tidy',
    type: 'csv-tidy',
    label: 'CSV tidy tool',
    tag: 'PROGRAM',
    is_program: true,
    file: 'program/',
    listing: { folder: 'program', files: [{ path: 'main.py', bytes: 20 }, { path: 'test_main.py', bytes: 30 }] },
    files: ['main.py', 'test_main.py'],
  })
  const PROGRAM_URL = 'GET /api/artifact/program?run=j2-run1&type=csv-tidy&dept=web'
  const table = (facts: RouteTable[string]): RouteTable => ({
    'GET /api/departments': DEPARTMENTS,
    'GET /api/needs-you': [],
    'GET /api/shared-library?dept=web': SHARED_STATUS,
    'GET /api/catalog?dept=web': { schema: 'library/1', artifacts: [program] },
    [PROGRAM_URL]: facts,
  })

  async function openHumanShelf(t: RouteTable): Promise<Harness> {
    const { net: n } = await mountLibrary('/library?tab=catalog&team=web', t)
    fireEvent.click(await screen.findByRole('button', { name: /CSV tidy tool/ }))
    fireEvent.click(await screen.findByRole('tab', { name: 'Human-readable' }))
    await screen.findByRole('button', { name: 'main.py' })
    return n
  }

  it('the recorded entry, command and test are drawn from GET /api/artifact/program', async () => {
    const n = await openHumanShelf(
      table({ program: { entry: ['main.py'], command: ['python', 'main.py'], folder: 'program', given: [], real_run: { status: 'passed', time: '2026-11-28T10:00:00Z' }, tests: [{ file: 'test_main.py', pass: true, evidence: '7 passed' }] } }),
    )
    await screen.findByText('runs with python main.py')
    expect(screen.getByText('passed · 7 passed')).toBeInTheDocument()
    expect(n.calls().map((c) => `${c.method} ${c.url}`)).toContain(PROGRAM_URL)
  })

  it('when the server recorded nothing, no entry, command or test is invented', async () => {
    await openHumanShelf(table({}))
    expect(screen.getByRole('button', { name: 'test_main.py' })).toBeInTheDocument()
    expect(screen.queryByText(/runs with/)).toBeNull()
    expect(screen.queryByText(/3 passed/)).toBeNull()
    expect(screen.queryByText('entry script')).toBeNull()
  })

  it('a failed read leaves the files listed but invents no facts', async () => {
    await openHumanShelf(table(DOWN))
    expect(screen.queryByText(/runs with/)).toBeNull()
    expect(screen.queryByText(/3 passed/)).toBeNull()
    expect(screen.queryByText('entry script')).toBeNull()
  })
})
