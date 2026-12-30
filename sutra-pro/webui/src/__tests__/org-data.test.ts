import { afterEach, describe, expect, it } from 'vitest'
import { fetchChanges, fetchChart, fetchChartNotes, fetchImpact, fetchStanding, fetchTeamCosts, putPurpose } from '../api/org'
import { mapTeamRows } from '../api/orgTeams'
import { mapSectionsDoc } from '../api/sections'
import type { ProjectSnapshot } from '../api/project'
import { companyCircles } from '../screens/org/circles'
import { neighbours } from '../screens/org/neighbours'
import { headline, lastUsed, orgGroups, orgTeams } from '../screens/org/teams'
import type { OrgTeam } from '../screens/org/teams'
import { CHANGES, CHART, DEPARTMENTS, NOTES, SECTIONS, STANDING } from '../test/fixtures/org/company'
import { errorEnvelope, routeFetch } from '../test/liveHarness'
import type { Harness, RouteTable } from '../test/liveHarness'

let h: Harness
const serve = (table: RouteTable): Harness => (h = routeFetch(table))
afterEach(() => h?.restore())

async function company(over: { sections?: object } = {}): Promise<OrgTeam[]> {
  serve({ 'GET /api/chart/standing': STANDING })
  return orgTeams(mapTeamRows(DEPARTMENTS, []), await fetchStanding(), mapSectionsDoc(over.sections ?? SECTIONS))
}

describe('what the server says of the company', () => {
  it('the parts of a team are found through every level under it', async () => {
    serve({ 'GET /api/chart': CHART })
    const chart = await fetchChart()
    expect([chart.version, chart.parts.get('shop')]).toEqual([7, ['Till', 'Coins']])
  })
  it('the changes: newest first, by whom, and without the rows that changed nothing', async () => {
    serve({ 'GET /api/chart/changes?limit=500&newest=true': [...CHANGES].reverse() })
    const list = await fetchChanges()
    expect(list.map((c) => c.seq)).toEqual([11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1])
    expect(list.slice(0, 4).map((c) => [c.by, c.status])).toEqual([['team', 'pending_approval'], ['team', 'applied'], ['you', 'applied'], ['app', 'rejected']])
  })
  it('costs, notes and what a yes would do', async () => {
    serve({
      'GET /api/ops/usage?period=all&include_stub=0': { teams: [{ key: 'shop', usd: 2 }, { key: 'menu' }] },
      'GET /api/chart/notes': { notes: [...NOTES.notes, { kind: 'quiet', words: '' }] },
      'GET /api/chart/changes/chg-0011/impact': { lines: ['One.'], notes: ['Two.'] },
    })
    expect([...(await fetchTeamCosts('all'))]).toEqual([['shop', 2], ['menu', 0]])
    expect((await fetchChartNotes()).map((n) => n.kind)).toEqual(['no_purpose', 'quiet', 'overlap', 'quiet'])
    expect(await fetchImpact('chg-0011')).toEqual({ lines: ['One.', 'Two.'], refused: false, taken: false })
  })
  it('an answer of another shape is an empty one, never a sample', async () => {
    serve({ 'GET /api/chart/standing': {}, 'GET /api/chart/changes?limit=500&newest=true': null, 'GET /api/chart/notes': {}, 'GET /api/chart': {} })
    expect([(await fetchStanding()).size, await fetchChanges(), await fetchChartNotes(), (await fetchChart()).parts.size]).toEqual([0, [], [], 0])
  })
})

describe('a new purpose', () => {
  const POST = 'POST /api/chart/changes'
  const sent = (): Array<{ base_revision: number; ops: unknown }> => h.calls().filter((c) => c.method === 'POST').map((c) => c.body as { base_revision: number; ops: unknown })
  it('is one change of the chart that was just read', async () => {
    serve({ 'GET /api/chart': CHART, [POST]: {} })
    await putPurpose('shop', '  Sells the bread  ')
    expect(sent()).toMatchObject([{ base_revision: 7, ops: [{ op: 'rename', node: 'shop', name: null, purpose: 'Sells the bread' }] }])
  })
  it('goes out once more when the chart has moved, and only once', async () => {
    let version = 7
    serve({ 'GET /api/chart': () => ({ ...CHART, version: version++ }), [POST]: () => (version === 8 ? errorEnvelope(409, 'stale', 'moved') : {}) })
    await putPurpose('shop', 'Sells')
    expect(sent().map((b) => b.base_revision)).toEqual([7, 8])
    h.restore()
    serve({ 'GET /api/chart': CHART, [POST]: () => errorEnvelope(409, 'stale', 'moved') })
    await expect(putPurpose('shop', 'Sells')).rejects.toMatchObject({ status: 409 })
    expect(sent()).toHaveLength(2)
    h.restore()
    serve({ 'GET /api/chart': CHART, [POST]: () => errorEnvelope(422, 'rules', 'no') })
    await expect(putPurpose('shop', 'Sells')).rejects.toMatchObject({ status: 422 })
    expect(sent()).toHaveLength(1)
  })
})

describe('the teams, one list for the map, the list and the card', () => {
  it('how each one stands, in words', async () => {
    const said = Object.fromEntries((await company()).map((t) => [t.id, [t.state, t.word, t.says]]))
    expect(said).toEqual({
      shop: ['live', '2 of 8', '2 of 8 built'],
      letters: ['ask', 'needs you', 'needs you'],
      menu: ['done', 'ready', 'ready'],
      card: ['done', 'ready', 'ready'],
      sign: ['next', 'waits', 'waits for its turn'],
      data: ['stop', 'stopped', 'stopped'],
      new: ['next', 'not started', 'not started'],
      old: ['done', 'ready', 'ready'],
    })
  })
  it('a team whose checks did not pass never says plain "ready"', () => {
    const [t] = orgTeams(mapTeamRows([{ id: 'a', name: 'A', node_status: 'done_unchecked' }], []), null, mapSectionsDoc(null))
    expect([t!.state, t!.word]).toEqual(['done', 'not all passed'])
  })
  it('stand together by section, then by shared project, then the rest; an archived team stands nowhere', async () => {
    const teams = await company(), groups = orgGroups(teams, mapSectionsDoc(SECTIONS))
    expect(groups.map((g) => [g.name, g.teams.map((t) => t.id)])).toEqual([['Cafe', ['shop', 'letters']], ['Front of house', ['card', 'sign']], ['No section', ['menu', 'data', 'new']]])
    expect(teams.find((t) => t.id === 'old')!.archived).toBe(true)
  })
  it('one team alone in a project needs no circle of its own', async () => {
    const teams = (await company()).filter((t) => t.id !== 'sign')
    expect(orgGroups(teams, mapSectionsDoc(null)).map((g) => g.name)).toEqual(['No section'])
  })
  it('the sentence over the page counts who is at work and who waits', async () => {
    const teams = await company()
    expect(headline(teams)).toBe('7 teams: 1 at work, 1 waits for you.')
    expect(headline(teams.filter((t) => t.id === 'menu'))).toBe('1 team, and none is at work.')
    expect(headline([])).toBe('You have no team yet.')
  })
  it('when a team was last used', async () => {
    const teams = await company(), now = new Date('2026-05-12T10:36:00Z')
    const of = (id: string): string => lastUsed(teams.find((t) => t.id === id)!, now)
    expect([of('shop'), of('menu'), of('new')]).toEqual(['now', '2 days ago', 'not yet'])
    expect(lastUsed({ ...teams[0]!, state: 'done' }, now)).toMatch(/^36 min/)
    expect(lastUsed({ ...teams[0]!, state: 'done', standing: null }, now)).toBe('')
  })
})

describe('the company as circles', () => {
  it('every team that is not archived is one circle, once, in the circle of its group', async () => {
    const teams = await company(), tree = companyCircles(orgGroups(teams, mapSectionsDoc(SECTIONS)))
    expect(tree.kids.map((k) => [k.id, k.kids.map((x) => x.id)])).toEqual([['group:sec_cafe01', ['shop', 'letters']], ['group:prj_1', ['card', 'sign']], ['menu', []], ['data', []], ['new', []]])
    expect(tree.kids[0]).toMatchObject({ state: 'ask', word: '2 teams' })
    expect(tree.kids[0]!.kids[0]).toMatchObject({ word: '2 of 8', part: 0.25 })
  })
  it('too many loose teams for one ring share a circle, unless nothing else stands in the company', () => {
    const many = Array.from({ length: 40 }, (_, i): OrgTeam => ({ id: `t${i}`, name: `T ${i}`, purpose: '', state: 'done', word: 'ready', says: 'ready', part: 1, standing: null, archived: false, open: false, news: false, sessionId: null }))
    const loose = { id: '', name: 'No section', teams: many.slice(1) }
    expect(companyCircles([{ id: 's', name: 'S', teams: many.slice(0, 1) }, loose]).kids.map((k) => k.kids.length)).toEqual([1, 39])
    expect(companyCircles([loose]).kids).toHaveLength(39)
  })
})

it('the teams beside a team are those whose steps stand right before and right after its own', () => {
  const plan = {
    nodes: [['1', 'words'], ['2', 'look'], ['3', 'look'], ['4', 'pages']].map(([id, dept_id]) => ({ id, dept_id })),
    edges: [{ kind: 'depends_on', from: '1', to: '2' }, { kind: 'depends_on', from: '2', to: '3' }, { kind: 'depends_on', from: '3', to: '4' }, { kind: 'other', from: '4', to: '1' }],
  } as unknown as ProjectSnapshot
  expect(neighbours(plan, 'look').map((n) => n.id)).toEqual(['words', 'pages'])
  expect(neighbours(plan, 'words').map((n) => n.id)).toEqual(['look'])
  expect(neighbours({ nodes: [], edges: [] } as unknown as ProjectSnapshot, 'look')).toEqual([])
})
