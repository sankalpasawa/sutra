// @vitest-environment node
import { loadFixtures } from '../../scripts/layout/fixture-server.mjs'
import config from '../../scripts/layout/config.mjs'

// The webui has no @types/node, so the Node built-ins are loaded untyped (as layout-fixture-server.test.ts does).
/* eslint-disable @typescript-eslint/no-explicit-any */
const load = (name: string): Promise<any> => import(/* @vite-ignore */ name)
const { readFileSync, readdirSync } = await load('node:fs')
const { join } = await load('node:path')
const { cwd } = await load('node:process')

/** The empty state of the layout audit: `src/test/fixtures/live-empty/*.json` laid over `live/` (config.states.empty), served when
 *  LAYOUT_STATE=empty, and `npm run test:layout` runs both states. Fixture mode used to draw data-rich screens only, so a defect that
 *  lives in an empty state (the 10.5px "All clear" badge) was found only on a live server. */

const root = join(cwd(), 'src', 'test', 'fixtures')
const dirs = (state: string): string[] => config.states[state]!.map((d) => join(root, d))
const table = (state: string): Map<string, any> => loadFixtures(dirs(state))!
const overrides = (): Map<string, any> => loadFixtures([join(root, 'live-empty')])!
const keysOf = (m: Map<string, unknown>) => [...m.keys()].sort()

describe('the states the audit runs', () => {
  it('full serves live/; empty serves live/ with live-empty/ laid over it, in that order', () => {
    expect(config.states).toEqual({ full: ['live'], empty: ['live', 'live-empty'] })
  })

  it('npm run test:layout runs both states, full first', () => {
    const pkg = JSON.parse(readFileSync(join(cwd(), 'package.json'), 'utf8'))
    expect(pkg.scripts['test:layout']).toBe('node scripts/layout/run-parallel.mjs --state=full,empty')
  })

  it('the empty state adds exactly the team that has not run yet, and the full state adds nothing', () => {
    expect(config.emptyRoutes).toEqual(['/team/sutra-pulse'])
    expect(config.routes).not.toContain('/team/sutra-pulse')
  })

  it('run.mjs audits each page in a tab of its own (a shared tab hangs on the fourth navigation)', () => {
    const run = readFileSync(join(cwd(), 'scripts', 'layout', 'run.mjs'), 'utf8')
    expect(run).toMatch(/withFreshTab\(browser, openTab, async \(tab\) => \{\s*const \{ records, writes, problems \} = await auditPage\(tab,/)
    expect(run).not.toMatch(/openAuditTab\(chrome\.wsUrl\)/)
  })
})

describe('live-empty: what the server sends when there is nothing', () => {
  it('only holds URLs the full set also knows, plus the team that has not run yet (no URL is a stale override)', () => {
    const full = table('full')
    const extra = keysOf(overrides()).filter((u) => !full.has(u))
    expect(extra).toEqual(['/api/artifacts?dept=sutra-pulse', '/api/departments/sutra-pulse', '/api/engine/settings?dept=sutra-pulse', '/api/map?dept=sutra-pulse', '/api/state?dept=sutra-pulse&since=0', '/api/teams/sutra-pulse/folder'])
  })

  it('overrides exactly these URLs of the full set (every one that carries data); the rest is shared', () => {
    const full = table('full')
    const replaced = keysOf(overrides()).filter((u) => full.has(u))
    expect(replaced).toEqual(
      [
        '/api/atoms/log?after=0&limit=500',
        '/api/chart',
        '/api/chart/changes?limit=500&newest=true',
        '/api/chart/notes',
        '/api/chart/standing',
        '/api/chats?own=true',
        '/api/chats/cs_org/messages?after=0&limit=200',
        '/api/chats/cs_org/transcript?limit=100',
        '/api/chats/cs_org_files/messages?after=0&limit=200',
        '/api/connectors/workdir',
        '/api/departments',
        '/api/diagnostics/overview?limit=50',
        '/api/heads-up',
        '/api/limits',
        '/api/needs-you',
        '/api/notes',
        '/api/ops/info',
        '/api/ops/usage?period=month&include_stub=0',
        '/api/ops/welcome',
        '/api/projects',
        '/api/recipes',
        '/api/recipes?archived=1',
        '/api/recurring',
        '/api/results',
        '/api/sections',
        '/api/tasks?limit=100',
        '/api/teams/folders',
        '/api/usage?include_stub=0&newest=true&limit=50',
        '/api/vault/graph?scope=global',
        '/api/vault/library?kind=skill&offset=0&limit=1',
        '/api/vault/library?kind=skill&offset=0&limit=10',
        '/api/vault/library?kind=template&offset=0&limit=1',
        '/api/vault/library?kind=template&offset=0&limit=10',
        '/api/vault/tree',
        '/api/work/count',
        '/api/work/tags',
        '/api/work?limit=25',
      ].sort(),
    )
  })

  it('every list is empty and every count is 0 once laid over the full set', () => {
    const t = table('empty')
    for (const url of ['/api/departments', '/api/projects', '/api/needs-you', '/api/heads-up', '/api/work?limit=25', '/api/work/tags', '/api/recipes', '/api/recipes?archived=1', '/api/recurring', '/api/results', '/api/atoms/log?after=0&limit=500']) {
      expect([url, t.get(url)]).toEqual([url, []])
    }
    expect(t.get('/api/sections')).toEqual({ version: 1, sections: [] })
    expect(t.get('/api/work/count')).toMatchObject({ total: 0, since: null })
    expect(t.get('/api/chart/notes')).toEqual({ notes: [], total: 0 })
    expect(t.get('/api/notes').notes).toEqual([])
    expect(t.get('/api/usage?include_stub=0&newest=true&limit=50')).toEqual({ rows: [], totals: { calls: 0, usd: null, tokens_in: null, tokens_out: null } })
    expect(t.get('/api/ops/usage?period=month&include_stub=0')).toMatchObject({ totals: { calls: 0, usd: null }, days: [], atoms: [] })
    expect(t.get('/api/teams/folders')).toEqual([])
    expect(t.get('/api/vault/library?kind=template&offset=0&limit=10')).toMatchObject({ items: [], total: 0 })
    const tree = t.get('/api/vault/tree')
    expect([tree.departments, tree.unfiled, tree.notes, tree.transcripts, tree.library, tree.doc_rows]).toEqual([[], [], [], [], { templates: [], skills: [] }, 0])
    expect(t.get('/api/vault/library?kind=skill&offset=0&limit=10')).toMatchObject({ items: [], total: 0 })
    expect(t.get('/api/chats/cs_org_files/messages?after=0&limit=200').messages).toEqual([])
  })

  it('the org chart is the root alone and its change log has the one line the server writes at the start', () => {
    const t = table('empty')
    expect(t.get('/api/chart').nodes.map((n: any) => n.id)).toEqual(['root'])
    expect(t.get('/api/chart/standing')).toEqual([])
    expect(t.get('/api/chart/changes?limit=500&newest=true').map((c: any) => c.summary)).toEqual(['Started the org chart'])
    expect(t.get('/api/chats?own=true').map((c: any) => c.id)).toEqual(['cs_org'])
  })

  it('the first-run chat has only the greeting, and the welcome card is due', () => {
    const t = table('empty')
    expect(t.get('/api/chats/cs_org/messages?after=0&limit=200').messages.map((m: any) => m.text)).toEqual(['Hello. Tell me what you need and I will give it to the right team.'])
    expect(t.get('/api/ops/welcome').seen).toBe(false)
  })

  it('the team that has not run yet: no chat, no step, no goal, no deliverable', () => {
    const t = table('empty')
    expect(t.get('/api/artifacts?dept=sutra-pulse')).toEqual({ deliverables: [], records: [] })
    expect(t.get('/api/state?dept=sutra-pulse&since=0')).toMatchObject({ chat: [], total: 0, status: 'idle', step: 0, goal: null, done: false })
    expect(t.get('/api/departments/sutra-pulse')).toMatchObject({ id: 'sutra-pulse', name: 'sutra-pulse', last_status: null, live_task_id: null })
  })

  it('the full set keeps its data (the overlay does not leak into it)', () => {
    const t = table('full')
    expect(t.get('/api/departments').length).toBeGreaterThan(0)
    expect(t.get('/api/work/count')).toMatchObject({ total: 4 })
    expect(t.has('/api/departments/sutra-pulse')).toBe(false)
  })

  it('holds no private content: no home path, no owner name', () => {
    const dir = join(root, 'live-empty')
    for (const f of readdirSync(dir).filter((n: string) => n.endsWith('.json'))) {
      const text = readFileSync(join(dir, f), 'utf8')
      expect([f, /\/Users\/|\/home\/|\/tmp\/sutra/.test(text)]).toEqual([f, false])
    }
  })
})
