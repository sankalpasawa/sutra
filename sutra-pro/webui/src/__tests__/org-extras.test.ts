import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchTeamRows, mapTeamRows } from '../api/orgTeams'
import { DEPARTMENTS_FIXTURE, NEEDS_FIXTURE } from '../test/fixtures/orgTeams'
import { teamRulesFixture } from '../test/fixtures/org/rules'
import { addRule, fetchRules, mapRules, putRules, removeRule } from '../api/teamRules'
import { mapAtom, mapNode, type NodeDetailWire } from '../api/node'
import { noteSegments } from '../components/org/DriftNotes'
import { addressOf } from '../components/org/OrgNodeCard'

const json = (status: number, body: unknown): Response => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

/* ---------------- team cards ---------------- */
describe('mapTeamRows (the Agent Org cards read the shared rows)', () => {
  const cards = mapTeamRows(DEPARTMENTS_FIXTURE, NEEDS_FIXTURE)
  it('marks a team with an open item as needing the owner, and carries its purpose', () => {
    expect(cards[0].name).toBe('Growth')
    expect(cards[0].word).toBe('Needs your answer') // growth is in NEEDS_FIXTURE
    expect(cards[0].purpose).toBe('Bring Sutra Pro to the people who need it')
    expect(cards[1].purpose).toBe('Keep the lights on')
  })
  it('orders the five function agents and reads a "done" idle team', () => {
    expect(cards[0].functions.map((f) => f.fn)).toEqual(['identity', 'adaptation', 'priority', 'coordination', 'audit'])
    expect(cards[0].functions.map((f) => f.who)).toEqual([
      'Asha, talks to you',
      'Planner, plans the work',
      'Budget lead, picks what comes first',
      'Scheduler, hands out the work',
      'Nora, checks the work',
    ])
    expect(cards[1].word).toBe('Done') // ops is idle with last_status done
    expect(cards[1].functions).toEqual([])
  })
  it('a card has no link of its own: the page builds /team/<id> from the id', () => {
    expect(Object.keys(cards[0])).not.toContain('href')
  })
})

describe('fetchTeamRows', () => {
  let calls: string[] = []
  afterEach(() => vi.unstubAllGlobals())
  it('reads exactly GET /api/departments and GET /api/needs-you', async () => {
    calls = []
    vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
      const call = `${init.method ?? 'GET'} ${url}`
      calls.push(call)
      if (call === 'GET /api/departments') return Promise.resolve(json(200, DEPARTMENTS_FIXTURE))
      if (call === 'GET /api/needs-you') return Promise.resolve(json(200, NEEDS_FIXTURE))
      throw new Error(`unexpected call ${call}`)
    })
    const rows = await fetchTeamRows()
    expect(calls.sort()).toEqual(['GET /api/departments', 'GET /api/needs-you'])
    expect(rows[0].word).toBe('Needs your answer')
  })
})

/* ---------------- standing rules ---------------- */
describe('team rules', () => {
  let calls: Array<{ method: string; path: string; body: unknown }> = []
  const serve = (): void => {
    calls = []
    vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
      calls.push({ method: init.method ?? 'GET', path: String(url).split('?')[0], body: init.body ? JSON.parse(String(init.body)) : undefined })
      return Promise.resolve(json(200, teamRulesFixture('web')))
    })
  }
  afterEach(() => vi.unstubAllGlobals())

  it('maps the wire into a view with a fullness flag', () => {
    const v = mapRules(teamRulesFixture('web'))
    expect(v.rules).toHaveLength(2)
    expect(v.pack?.name).toBe('Money movement')
    expect(v.full).toBe(false)
  })
  it('GET /api/departments/{id}/rules', async () => {
    serve()
    await fetchRules('web')
    expect(calls).toEqual([{ method: 'GET', path: '/api/departments/web/rules', body: undefined }])
  })
  it('rejects an id that is not an id, with no request', async () => {
    serve()
    await expect(fetchRules('bad id!')).rejects.toMatchObject({ status: 404 })
    expect(calls).toEqual([])
  })
  it('PUT sends the whole list + rev', async () => {
    serve()
    await putRules('web', [{ tag: 'custom', text: 'Keep it short.' }], 'rev9')
    expect(calls).toEqual([{ method: 'PUT', path: '/api/departments/web/rules', body: { rules: [{ tag: 'custom', text: 'Keep it short.' }], rev: 'rev9' } }])
  })
  it('addRule appends a line, removeRule drops one — both re-save with the current rev', async () => {
    serve()
    const current = mapRules(teamRulesFixture('web'))
    await addRule(current, '  Always ship on Fridays  ')
    expect(calls[0].body).toEqual({ rules: [...current.rules, { tag: 'custom', text: 'Always ship on Fridays' }], rev: current.rev })
    serve()
    await removeRule(current, 0)
    expect((calls[0].body as { rules: unknown[] }).rules).toEqual([current.rules[1]])
  })
})

/* ---------------- node atom "produced" + module, go-to-tab ---------------- */
describe('node details enrichment', () => {
  it('reads what a function atom produced and the module that did the work', () => {
    const atom = mapAtom({
      id: 'r1:W-1.a1',
      schema: 'work-atom/0.3',
      node_id: 'web.identity',
      state: 'closed',
      goal: 'Write the charter',
      attempt: 1,
      ts_open: '2026-12-03T09:00:00Z',
      body: { produced: [{ name: 'A one-line charter', form: 'note' }], model: 'sonnet' },
    })
    expect(atom.made).toEqual(['A one-line charter (note)'])
    expect(atom.module).toBe('Claude (sonnet)')
  })
  it('a refused atom produced nothing; a code builder names "code, no AI call"', () => {
    const refused = mapAtom({ id: 'a', schema: 'work-atom/0.3', node_id: 'n', state: 'refused', goal: 'g', attempt: 0, ts_open: 't', body: { produced: [{ name: 'x' }], refusal: { message: 'nope' } } })
    expect(refused.made).toEqual([])
    expect(refused.reason).toBe('nope')
    const builder = mapAtom({ id: 'b', schema: 'atom/1', node_id: 'n', state: 'closed', goal: 'g', attempt: 1, ts_open: 't', body: { how: { kind: 'code' }, output: ['site/index.html'] } })
    expect(builder.module).toBe('code, no AI call')
    expect(builder.made).toEqual(['site/index.html'])
  })
  it('gives a function node its go-to-agent link and a team node its deptId', () => {
    const fn: NodeDetailWire = { node: { id: 'web.audit', kind: 'function', label: 'Audit', status: 'idle', fn: 'audit', dept_id: 'web', meta: {} } }
    expect(mapNode(fn).goAgent).toEqual({ fn: 'audit', label: 'Go to the Audit agent' })
    const team: NodeDetailWire = { node: { id: 'web', kind: 'department', label: 'Web', status: 'idle', dept_id: 'web', meta: {} } }
    expect(mapNode(team).deptId).toBe('web')
    expect(mapNode(team).goAgent).toBeNull()
  })
})

/* ---------------- drift notes + card address (pure) ---------------- */
describe('noteSegments', () => {
  it('splits a note sentence into text + node buttons at the exact labels', () => {
    const segs = noteSegments({ kind: 'overlap', nodes: [{ id: 'menu', label: 'Menu' }, { id: 'pages', label: 'Pages' }], words: 'Menu looks a lot like Pages' })
    expect(segs).toEqual([{ id: 'menu', label: 'Menu' }, ' looks a lot like ', { id: 'pages', label: 'Pages' }])
  })
})

describe('addressOf', () => {
  it('reads the team-down-to-node path for a deep division, nothing for a team', () => {
    const nodes = [
      { id: 'root', kind: 'root' as const, name: 'Root', parent_id: null, position: 0 },
      { id: 'site', kind: 'department' as const, name: 'Bakery site', parent_id: 'root', position: 0 },
      { id: 'menu', kind: 'division' as const, name: 'Menu', parent_id: 'site', position: 0 },
    ]
    expect(addressOf(nodes, 'menu')).toBe('Bakery site > Menu')
    expect(addressOf(nodes, 'site')).toBe('')
  })
})
