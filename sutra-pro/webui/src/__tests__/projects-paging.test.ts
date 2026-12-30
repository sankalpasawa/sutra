import { fetchProjects } from '../api/live'
import { routeFetch, type Harness, type RouteTable } from '../test/liveHarness'

/** GET /api/projects answers 50 rows when no limit is sent and never says how many there are (api/projects.py `limit: int = 50`, the store
 *  clamps it to 200, newest first). The sidebar's "Multi-team plans" count and its "See all N in Work" must be for ALL the plans, so
 *  `fetchProjects` reads on until a page comes back short. Exact URLs: a URL the table does not hold fails the test. */

let h: Harness | null = null
afterEach(() => {
  const stray = h?.unmatched() ?? []
  h?.restore()
  h = null
  expect(stray).toEqual([])
})

/** `n` plans, newest first: Plan n ... Plan 1. */
const plans = (n: number): Record<string, unknown>[] =>
  Array.from({ length: n }, (_, i) => ({ id: `prj_${String(n - i).padStart(12, '0')}`, title: `Plan ${n - i}`, status: 'running', paused: false, created_at: '2026-12-01T09:00:00Z' }))

/** A server that holds `all` and answers like the route: `limit` defaults to 50, the store clamps it to 200. */
function serve(all: Record<string, unknown>[], extra: RouteTable = {}): RouteTable {
  const table: RouteTable = { 'GET /api/projects': all.slice(0, 50), ...extra }
  for (let offset = 50; offset <= all.length + 200; offset += 1) {
    table[`GET /api/projects?limit=200&offset=${offset}`] = all.slice(offset, offset + 200)
  }
  return table
}

const reads = (): string[] => h!.calls().map((c) => `${c.method} ${c.url}`)

describe('fetchProjects reads every page', () => {
  it('under 50 plans is one read of the route\'s own page', async () => {
    h = routeFetch(serve(plans(49)))
    expect(await fetchProjects()).toHaveLength(49)
    expect(reads()).toEqual(['GET /api/projects'])
  })

  it('60 plans: the first 50, then ?limit=200&offset=50 for the other 10, newest first, none lost', async () => {
    h = routeFetch(serve(plans(60)))
    const got = await fetchProjects()
    expect(reads()).toEqual(['GET /api/projects', 'GET /api/projects?limit=200&offset=50'])
    expect(got).toHaveLength(60)
    expect(got[0]).toEqual({ id: 'prj_000000000060', name: 'Plan 60', state: 'running', paused: false, teams: 0, waiting: 0 })
    expect(got[59].name).toBe('Plan 1')
  })

  it('exactly 50 plans: a full page asks once more, and the empty answer ends it', async () => {
    h = routeFetch(serve(plans(50)))
    expect(await fetchProjects()).toHaveLength(50)
    expect(reads()).toEqual(['GET /api/projects', 'GET /api/projects?limit=200&offset=50'])
  })

  it('450 plans: 50, then 200 at offset 50, then 200 at offset 250, then an empty page at offset 450', async () => {
    h = routeFetch(serve(plans(450)))
    expect(await fetchProjects()).toHaveLength(450)
    expect(reads()).toEqual([
      'GET /api/projects',
      'GET /api/projects?limit=200&offset=50',
      'GET /api/projects?limit=200&offset=250',
      'GET /api/projects?limit=200&offset=450',
    ])
  })

  it('a plan seen on two pages (one was started between the reads) is kept once, and the next offset counts the rows READ', async () => {
    const all = plans(60)
    const second = [all[49], ...all.slice(50)] // the 50th row came round again on the second page
    h = routeFetch({ 'GET /api/projects': all.slice(0, 50), 'GET /api/projects?limit=200&offset=50': second })
    const got = await fetchProjects()
    expect(got.map((p) => p.name)).toEqual(all.map((p) => p.title))
    expect(reads()).toEqual(['GET /api/projects', 'GET /api/projects?limit=200&offset=50'])
  })

  it('the third read\'s offset counts the rows READ (250), not the rows kept (249) after a repeat', async () => {
    const all = plans(400)
    const second = [all[49], ...all.slice(50, 249)] // 200 rows, the first of them one the first page already gave
    h = routeFetch({ 'GET /api/projects': all.slice(0, 50), 'GET /api/projects?limit=200&offset=50': second, 'GET /api/projects?limit=200&offset=250': all.slice(250, 400) })
    const got = await fetchProjects()
    expect(reads()).toEqual(['GET /api/projects', 'GET /api/projects?limit=200&offset=50', 'GET /api/projects?limit=200&offset=250'])
    expect(got).toHaveLength(399) // 50 + 199 + 150: one repeat dropped
  })

  it('a failed later page rejects: the caller keeps the list it had', async () => {
    h = routeFetch({ 'GET /api/projects': plans(50), 'GET /api/projects?limit=200&offset=50': () => new Response('{}', { status: 500 }) })
    await expect(fetchProjects()).rejects.toThrow()
  })
})
