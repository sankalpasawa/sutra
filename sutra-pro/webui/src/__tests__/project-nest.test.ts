/** A project of several teams as circles, as columns of the plan and as one list of files. Everything here is counted from records; nothing reaches a server. */
import { describe, expect, it } from 'vitest'
import { deptsOf, type ProjectNode } from '../api/project'
import { buildNest, flowsIn, pathTo } from '../screens/team/map/nest'
import type { Nest, Now } from '../screens/team/map/nest'
import { fileTree } from '../screens/team/files/fileTree'
import type { RunFiles } from '../screens/team/files/useRunFiles'
import { listOfTeams } from '../screens/project/filesOfTeams'
import { buildProjectNest, projectHands, split, stepNames, stepsOf, under, waitsOf } from '../screens/project/projectNest'
import type { TeamPart } from '../screens/project/projectNest'
import { readProjectView } from '../screens/project/projectView'
import { BOX, flowOf, nameColumn } from '../screens/project/teamFlow'
import { file, flow } from '../test/runKit'
import { LAUNCH, PAGES, WORDS, projectSnapshot } from '../test/fixtures/project/wire'

const NOW: Now = { busy: new Set(), asks: new Set(), live: true }
const team = (flows: Parameters<typeof buildNest>[0]['workflows'], now: Partial<Now> = {}): Nest => buildNest({ workflows: flows, groups: [] }, 'A team', { ...NOW, ...now })
const node = (id: string, over: Partial<ProjectNode> = {}): ProjectNode => ({ ...(projectSnapshot().nodes[1] as ProjectNode), id, depends_on: [], ...over })
const part = (n: ProjectNode, over: Partial<TeamPart> = {}): TeamPart => ({ node: n, name: n.id, nest: null, asks: false, waits: [], ...over })
const hand = (from: number, to: number | null) => ({ builder: 1, from, to, seconds: 1, usd: 0, calls: 1 })

describe('the ids of a team inside a project', () => {
  it('the id of the step stands in front, and comes off again', () => {
    expect(under('nd_1', 'W-4')).toBe('nd_1/W-4')
    expect(under('nd_1', '')).toBe('')
    expect(split('nd_1/site/index.html')).toEqual({ key: 'nd_1', id: 'site/index.html' })
    expect(split('nd_1')).toEqual({ key: 'nd_1', id: '' })
  })
})

describe('buildProjectNest', () => {
  const words = team([flow('W-1', { files: [file('a.md')] }), flow('W-2', { reads: ['W-1'], given: ['a.md'] })])
  const pages = team([flow('W-1'), flow('W-2', { status: 'registered', atoms: 'open', checks: { passed: 0, run: 0 } })], { busy: new Set(['W-2']) })

  it('two teams that both have a W-1 keep their own: ids, files, reads and the way up', () => {
    const nest = buildProjectNest('The site', [part(node('nd_a', { state: 'done' }), { nest: words }), part(node('nd_b', { state: 'running' }), { nest: pages })])
    expect(nest.byId.get('nd_a/W-1')?.flow?.files[0]?.path).toBe('nd_a/a.md')
    expect(nest.byId.get('nd_a/W-2')?.flow?.reads).toEqual(['nd_a/W-1'])
    expect(nest.byId.get('nd_a/W-2')?.flow?.given).toEqual(['nd_a/a.md'])
    expect(nest.byId.get('nd_b/W-1')).not.toBe(nest.byId.get('nd_a/W-1'))
    expect(pathTo(nest.byId.get('nd_b/W-2')!).map((n) => n.id)).toEqual(['run', 'nd_b', 'nd_b/W-2'])
    // the team's own tree is only read: it still belongs to the team
    expect(words.byId.get('W-1')?.parent).toBe(words.root)
  })
  it('counts the workflows of all teams', () => {
    const { root } = buildProjectNest('The site', [part(node('nd_a'), { nest: words }), part(node('nd_b'), { nest: pages })])
    expect([root.total, root.done]).toEqual([4, 3])
    expect(flowsIn(root)).toHaveLength(4)
  })

  const alone = (over: Partial<ProjectNode>, more: Partial<TeamPart> = {}) => {
    const k = buildProjectNest('x', [part(node('nd_a', over), more)]).root.kids[0]!
    return [k.state, k.says]
  }
  it.each([
    [{ state: 'planned' }, {}, ['next', 'not started']],
    [{ state: 'planned' }, { waits: ['Words'] }, ['next', 'waits for Words']],
    [{ state: 'queued' }, { waits: ['Words', 'Look', 'Pages'] }, ['next', 'waits for Words, Look and 1 more']],
    [{ state: 'running' }, {}, ['live', 'is planning']],
    [{ state: 'running', role: 'reviewer' }, {}, ['live', 'at work']],
    [{ state: 'running' }, { asks: true }, ['ask', 'needs you']],
    [{ state: 'awaiting_approval' }, { asks: true }, ['ask', 'needs you']],
    // one question holds the whole plan: the other steps have none
    [{ state: 'awaiting_approval' }, {}, ['next', 'waits for your yes']],
    [{ state: 'awaiting_approval' }, { waits: ['Words'] }, ['next', 'waits for Words']],
    [{ state: 'awaiting_system' }, {}, ['next', 'waits for your yes']],
    [{ state: 'done' }, {}, ['done', 'done']],
    [{ state: 'failed' }, {}, ['bad', 'did not finish']],
    [{ state: 'expired' }, {}, ['bad', 'ran out of time']],
    [{ state: 'cancelled', failure_reason: 'stopped by you' }, {}, ['stop', 'stopped']],
    [{ state: 'cancelled', failure_reason: 'stopped by you', run_id: null }, {}, ['next', 'not started']],
    [{ state: 'cancelled', failure_reason: 'cancelled: a step it needed did not finish', run_id: null }, {}, ['stop', 'left out']],
    [{ state: 'cancelled', failure_reason: 'waiting task tsk_1 did not finish', run_id: null }, {}, ['stop', 'left out']],
    [{ state: 'cancelled', failure_reason: 'not approved: you said no', run_id: null }, {}, ['stop', 'left out']],
    [{ state: 'cancelled', failure_reason: 'a step it needed was not approved', run_id: null }, {}, ['stop', 'left out']],
  ] as Array<[Partial<ProjectNode>, Partial<TeamPart>, string[]]>)('a team without workflows says how it stands: %o %o', (over, more, said) => {
    expect(alone(over, more)).toEqual(said)
  })
  it('a team whose workflows are all built is at work until its step ends, and one that broke off is broken', () => {
    const built = team([flow('W-1')])
    expect(alone({ state: 'running' }, { nest: built })).toEqual(['live', undefined])
    expect(alone({ state: 'done' }, { nest: built })).toEqual(['done', undefined])
    expect(alone({ state: 'failed' }, { nest: built })).toEqual(['bad', undefined])
    expect(alone({ state: 'cancelled' }, { nest: pages })).toEqual(['stop', undefined])
  })
  it('a team at work whose check failed is at work: its workflow is red, and the team is only when it broke off', () => {
    const fixing = team([flow('W-1'), flow('W-2', { atoms: 'verify_failed', checks: { passed: 1, run: 3 } })], { busy: new Set(['W-2']) })
    expect(fixing.byId.get('W-2')?.state).toBe('bad')
    expect(alone({ state: 'running' }, { nest: fixing })).toEqual(['live', undefined])
    expect(alone({ state: 'failed' }, { nest: fixing })).toEqual(['bad', undefined])
  })
  it('a team at work that has a workflow which the closed app cut off is at work, and one that is stopped is stopped', () => {
    const cut = team([flow('W-1'), flow('W-2', { stopped: true }), flow('W-3', { status: 'registered', atoms: 'open', checks: { passed: 0, run: 0 } })])
    expect(cut.byId.get('W-2')?.state).toBe('stop')
    expect(alone({ state: 'running' }, { nest: cut })).toEqual(['live', undefined])
    expect(alone({ state: 'running' }, { nest: team([flow('W-1', { stopped: true, notNeeded: true })]) })).toEqual(['live', undefined])
    expect(alone({ state: 'cancelled' }, { nest: cut })).toEqual(['stop', undefined])
    // nobody has been at work in it for a while: the project says so too
    expect(alone({ state: 'running' }, { nest: team([flow('W-1'), flow('W-2', { status: 'running' })], { busy: new Set(['W-2']), quiet: true }) })).toEqual(['wait', undefined])
  })
})

describe('the steps of a project', () => {
  const { nodes } = projectSnapshot(), steps = stepsOf(nodes)
  const called = stepNames(steps, (id) => ({ words: 'Words', pages: 'Pages' })[id] ?? '')

  it('the planner is no step, and a step is called by its team', () => {
    expect(steps.map((n) => n.id)).toEqual([WORDS, PAGES, LAUNCH])
    expect([...called.values()]).toEqual(['Words', 'Pages', 'Put it online'])
    expect(deptsOf(nodes)).toEqual(['words', 'pages', 'launch'])
  })
  it('two steps of one team are told apart by what each is for, and the reviewer has its own name', () => {
    const two = [node('a', { dept_id: 'words', title: 'Write' }), node('b', { dept_id: 'words', title: 'Correct' }), node('c', { role: 'reviewer' })]
    expect([...stepNames(two, () => 'Words').values()]).toEqual(['Write', 'Correct', 'The check of the whole'])
  })
  it('waits only for what is not finished', () => {
    expect(waitsOf(steps[2]!, steps, called)).toEqual(['Pages'])
    expect(waitsOf(steps[1]!, steps, called)).toEqual([])
  })
})

describe('the builders of all teams', () => {
  it('are numbered together, and one who is free takes the next work of any team', () => {
    const hands = projectHands([
      { key: 'a', hands: new Map([['W-1', hand(0, 100)], ['W-2', hand(200, null)]]) },
      { key: 'b', hands: new Map([['W-1', hand(50, 150)], ['W-2', hand(210, null)]]) },
    ])
    expect(Object.fromEntries([...hands].map(([id, h]) => [id, h.builder]))).toEqual({ 'a/W-1': 1, 'b/W-1': 2, 'a/W-2': 1, 'b/W-2': 2 })
  })
})

describe('the plan as columns', () => {
  const step = (id: string, ...depends_on: string[]) => ({ id, depends_on })
  const column = (f: ReturnType<typeof flowOf>, id: string): number => [...new Set(f.boxes.map((b) => b.x))].sort((a, b) => a - b).indexOf(f.boxes.find((b) => b.id === id)!.x)

  it('a team stands one column behind the last of the teams that it waits for', () => {
    const f = flowOf([step('launch', 'pages', 'words'), step('words'), step('look'), step('pages', 'words', 'look')])
    expect(['words', 'look', 'pages', 'launch'].map((id) => column(f, id))).toEqual([0, 0, 1, 2])
    expect(f.lines.map((l) => `${l.from}>${l.to}`).sort()).toEqual(['look>pages', 'pages>launch', 'words>launch', 'words>pages'])
  })
  it('no two boxes lie on each other and all lie on the page', () => {
    const f = flowOf(Array.from({ length: 12 }, (_, i) => step(`s${i}`, ...(i > 2 ? [`s${i % 3}`] : []))))
    for (const [i, a] of f.boxes.entries()) {
      expect(a.x >= 0 && a.y >= 0 && a.x + BOX.w <= f.width && a.y + BOX.h <= f.height).toBe(true)
      for (const b of f.boxes.slice(i + 1)) expect(Math.abs(a.x - b.x) >= BOX.w || Math.abs(a.y - b.y) >= BOX.h).toBe(true)
    }
  })
  it('where the window is smaller the gaps give way first, and only then is it wider than its place', () => {
    const three = [step('a'), step('b', 'a'), step('c', 'b')], wide = (room?: number): number => flowOf(three, 0, room).width
    expect(wide()).toBe(wide(1400)) // no wider than on the page that it was drawn for
    expect([855, 700].map(wide)).toEqual([855, 700])
    expect(wide(400)).toBe(3 * BOX.w + 2 * 56)
  })
  it('a box is as wide as the longest name asks for, up to a limit, and the lines begin at its edge', () => {
    const two = [step('words'), step('pages', 'words')]
    expect(flowOf(two, 5).wide).toBe(BOX.w)
    // so is the column of the names under them: short names leave the room to what the teams read
    expect([5, 24, 80].map(nameColumn)).toEqual(['minmax(112px, 128px)', 'minmax(112px, 210px)', `minmax(112px, ${BOX.most}px)`])
    const long = flowOf(two, 26)
    expect(long.wide).toBeGreaterThan(240)
    expect(long.lines[0]!.d.startsWith(`M${long.wide} `)).toBe(true)
    expect(flowOf(two, 90).wide).toBe(BOX.most)
  })
  it('a plan that waits in a circle, or for a step that is not there, still has a place for every team', () => {
    const f = flowOf([step('a', 'b'), step('b', 'a'), step('c', 'gone')])
    expect(f.boxes.map((b) => b.id).sort()).toEqual(['a', 'b', 'c'])
    expect(f.lines.some((l) => l.from === 'gone')).toBe(false)
    expect(flowOf([])).toMatchObject({ boxes: [], lines: [] })
  })
})

describe('the address of a project', () => {
  const steps = stepsOf(projectSnapshot().nodes)
  const view = (q: string, hasPage = false) => readProjectView(new URLSearchParams(q), { steps, hasPage, wide: true })

  it('opens the map, and what older links call the views', () => {
    expect(view('').tab).toBe('map')
    expect(view('tab=work').tab).toBe('map')
    expect(view('tab=result').tab).toBe('files')
    expect(view('tab=result', true).tab).toBe('page')
  })
  it('offers the page only when a team made one', () => {
    expect(view('tab=page').tab).toBe('map')
    expect(view('tab=page', true).tab).toBe('page')
  })
  it('a team can be named instead of its step', () => {
    expect(view('team=pages').at).toBe(PAGES)
    expect(view(`team=pages&at=${WORDS}`).at).toBe(WORDS)
  })
})

describe('the files of all teams', () => {
  const upload = (id: string, name: string, size: number) => ({ id, name, size, enabled: true }) as RunFiles['yours'][number]
  const filesFor = (path: string, yours: RunFiles['yours'] = []): RunFiles => {
    const list = { deliverables: [], records: [] } as unknown as RunFiles['list']
    return { tree: fileTree(team([flow('W-1', { files: [file(path)] })]), list, { docsetFiles: [], folderChanged: null }), list, yours, docs: [], tests: null, receipts: [], questions: [] }
  }
  it('stand in one folder for each team, opened by the step and called by their own path', () => {
    const { tree } = listOfTeams([{ step: 'nd_a', name: 'Words', files: filesFor('out/voice.md') }, { step: 'nd_b', name: 'Pages', files: filesFor('index.html') }])
    expect(tree.made).toMatchObject([
      { id: 'nd_a', name: 'Words', files: [{ path: 'nd_a/out/voice.md', title: 'out/voice.md', name: 'voice.md' }] },
      { id: 'nd_b', name: 'Pages', files: [{ path: 'nd_b/index.html' }] },
    ])
  })
  it('a file of yours that two teams were given stands there once; another of the same name does too', () => {
    const { yours } = listOfTeams([
      { step: 'a', name: 'A', files: filesFor('x.md', [upload('f1', 'prices.csv', 10)]) },
      { step: 'b', name: 'B', files: filesFor('y.md', [upload('f9', 'prices.csv', 10), upload('f8', 'prices.csv', 11)]) },
    ])
    expect(yours.map((f) => f.open)).toEqual(['a/:you/f1', 'b/:you/f8'])
  })
})
