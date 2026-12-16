import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { parseRunMap } from '../api/runMap'
import { actLabel, buildModel, buildScene, sample, sceneBox, shownStatus, teamName, wrap } from '../screens/team/map/j2Map'
import { pillHit, pillSize } from '../screens/team/map/j2Paint'
import type { Scene, SceneState } from '../screens/team/map/j2Map'
import { fitView, Viewport } from '../screens/team/map/viewport'
import { MAP_POLL_MS, MapTab } from '../screens/team/MapTab'

/** D713: the Map tab in the J2 look. The run's map/1 (GET /api/map) drawn as a Tree or a Line with the Management layer, and the orbit of a
 *  team, an artifact or a workflow. Every node and line comes from the map's records; nothing is invented; the tab only reads. jsdom has no
 *  WebGL: the scene is a stand-in that lists what it was given to draw and lets a test click a node or the empty sky. */

const net = vi.hoisted(() => ({
  urls: [] as string[],
  methods: [] as string[],
  reply: null as unknown,
  fail: '',
}))

vi.mock('../api/client', async (importOriginal) => {
  const real = await importOriginal<typeof import('../api/client')>()
  return {
    ...real,
    api: {
      ...real.api,
      get: vi.fn(async (url: string) => {
        net.urls.push(url)
        net.methods.push('GET')
        if (net.fail) throw new Error(net.fail)
        return net.reply
      }),
    },
  }
})

vi.mock('../three/J2MapScene', () => ({
  default: ({ scene, onPick, onEmpty }: { scene: Scene; onPick: (id: string) => void; onEmpty: () => void }) => (
    <div data-testid="scene">
      {scene.nodes.map((n) => (
        <button key={n.k} type="button" data-t={n.t} data-dim={n.dim ? 'yes' : 'no'} onClick={() => onPick(n.id)}>
          {`node ${n.label}`}
        </button>
      ))}
      {scene.edges.map((e) => (
        <i key={e.k} data-testid="line" data-cls={e.cls} data-k={e.k} />
      ))}
      <button type="button" onClick={onEmpty}>
        empty sky
      </button>
    </div>
  ),
}))

/** The shape `j2_map.build` gave for a real run (nova-f, three specs written from the charter), trimmed. */
const MAP = {
  schema: 'map/1',
  run: 'j2-20261208-082645-6dda',
  live: false,
  status: {
    state: 'Done',
    state_status: 'idle',
    checks: { passed: 3, run: 4 },
  },
  nodes: [
    {
      id: 'person:requester',
      kind: 'person',
      label: 'You',
      status: 'idle',
      detail: '2 messages from you',
      workflows: [],
    },
    {
      id: 'fn:identity',
      kind: 'function',
      label: 'Identity',
      status: 'idle',
      detail: 'last seen: the charter is recorded',
      calls: 4,
      seconds: 12.4,
      tokens: { input: 1200, output: 300 },
      workflows: [],
    },
    {
      id: 'fn:adaptation',
      kind: 'function',
      label: 'Adaptation',
      status: 'running',
      detail: 'planning',
      calls: 7,
      workflows: [],
    },
    {
      id: 'work:charter',
      kind: 'work',
      label: 'Charter',
      status: 'filed',
      tag: 'Charter',
      version: null,
      file: 'goal.json',
      workflows: [],
    },
    {
      id: 'step:charter>W-3',
      kind: 'engine',
      label: 'Write',
      status: 'filed',
      persona: 'Product Manager',
      team: 'Product Manager',
      workflows: ['W-3'],
    },
    {
      id: 'work:W-3',
      kind: 'work',
      label: 'Product plan',
      status: 'filed',
      tag: 'Spec',
      version: 2,
      file: 'artifacts/product-plan.md',
      workflows: ['W-3'],
    },
    {
      id: 'step:W-3>W-4',
      kind: 'engine',
      label: 'Write',
      status: 'running',
      persona: 'Design Lead',
      team: 'Design Lead',
      workflows: ['W-4'],
    },
    {
      id: 'work:W-4',
      kind: 'work',
      label: 'Design guide',
      status: 'running',
      tag: 'Spec',
      version: null,
      file: 'artifacts/design-guide.md',
      workflows: ['W-4'],
    },
    // map/1 repeats an artifact once per file; the same file twice, once with \ and once with /
    {
      id: 'work:W-4',
      kind: 'work',
      label: 'Design guide',
      status: 'running',
      tag: 'Spec',
      version: null,
      file: 'artifacts\\colours.md',
      workflows: ['W-4'],
    },
    {
      id: 'work:W-4',
      kind: 'work',
      label: 'Design guide',
      status: 'running',
      tag: 'Spec',
      version: null,
      file: 'artifacts/colours.md',
      workflows: ['W-4'],
    },
  ],
  edges: [
    {
      from: 'work:charter',
      to: 'step:charter>W-3',
      kind: 'step',
      label: null,
      n: 1,
      source: { file: 'goal.json', field: 'charter' },
    },
    {
      from: 'step:charter>W-3',
      to: 'work:W-3',
      kind: 'step',
      label: null,
      n: 1,
    },
    {
      from: 'work:W-3',
      to: 'step:W-3>W-4',
      kind: 'step',
      label: 'read by W-4',
      n: 1,
      readers: ['W-4'],
      source: {
        file: 'workflows.json',
        workflow: 'W-4',
        field: 'dependencies',
        value: 'product-scope',
      },
    },
    { from: 'step:W-3>W-4', to: 'work:W-4', kind: 'step', label: null, n: 1 },
    { from: 'step:W-3>W-4', to: 'work:W-4', kind: 'step', label: null, n: 1 },
    {
      from: 'person:requester',
      to: 'fn:identity',
      kind: 'speaks_to',
      label: null,
      n: 2,
    },
    {
      from: 'fn:identity',
      to: 'fn:adaptation',
      kind: 'speaks_to',
      label: null,
      n: 1,
    },
    {
      from: 'fn:identity',
      to: 'work:charter',
      kind: 'speaks_to',
      label: 'wrote the charter',
      n: null,
    },
    {
      from: 'nowhere',
      to: 'work:W-4',
      kind: 'handoff',
      label: 'a line to a node the map does not have',
    },
  ],
  workflows: [
    {
      id: 'W-1',
      name: 'image-research',
      status: 'done',
      box: null,
      atoms: 'closed',
      checks: { passed: 1, run: 1 },
      reads: [],
      out: [],
    },
    {
      id: 'W-3',
      name: 'product-scope',
      status: 'done',
      box: 'work:W-3',
      atoms: 'closed',
      checks: { passed: 2, run: 3 },
      reads: [],
      out: ['work:W-3'],
    },
    {
      id: 'W-4',
      name: 'design-guide',
      status: 'running',
      box: 'work:W-4',
      atoms: 'open',
      checks: { passed: 0, run: 0 },
      reads: ['W-3', 'W-1', 'W-99'],
      out: ['work:W-4'],
    },
  ],
  not_recorded: ['version of Charter', 'workflows not placed on the map: W-1'],
}

const model = (raw: unknown = MAP) => buildModel(parseRunMap(raw)!)
const ST: SceneState = {
  view: 'tree',
  focus: '',
  solar: null,
  mgmt: true,
  chords: true,
}

beforeEach(() => {
  net.urls = []
  net.methods = []
  net.reply = MAP
  net.fail = ''
  localStorage.clear()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('the Map model: map/1 read as Sutra’s architecture, nothing invented', () => {
  it('folds an artifact repeated once per file into one, each file once (\\ and / are one file)', () => {
    const M = model()
    expect(M.order.filter((id) => id === 'work:W-4')).toHaveLength(1)
    expect(M.by['work:W-4'].files).toEqual(['artifacts/design-guide.md', 'artifacts/colours.md'])
    expect(M.by['work:charter'].files).toEqual([])
    // a line recorded twice is one line; a line to a node the map does not have is no line
    expect(M.L.map((e) => `${e.from}>${e.to}`)).toEqual([
      'work:charter>step:charter>W-3',
      'step:charter>W-3>work:W-3',
      'work:W-3>step:W-3>W-4',
      'step:W-3>W-4>work:W-4',
    ])
  })

  it('shows a workflow by the J2 status rule: done with its atom open or failing verify did not pass its checks; all abandoned was not made', () => {
    expect(shownStatus({ status: 'done', atoms: 'closed' })).toBe('done')
    expect(shownStatus({ status: 'done', atoms: 'open' })).toBe('done_unchecked')
    expect(shownStatus({ status: 'done', atoms: 'verify_failed' })).toBe('done_unchecked')
    expect(shownStatus({ status: 'registered', atoms: 'abandoned' })).toBe('not_made')
    expect(shownStatus({ status: 'running', atoms: 'open' })).toBe('running')
    const M = model()
    expect(M.wf['W-3'].readBy).toEqual(['W-4'])
    expect(M.wf['W-4'].team).toBe('step:W-3>W-4')
    expect(M.unplaced).toEqual(['W-1'])
  })

  it('names the team the engine calls Web Developer "Workflows", and the functions by their function', () => {
    expect(teamName('Web Developer')).toBe('Workflows')
    expect(teamName('Design Lead')).toBe('Design Lead')
    expect(teamName('')).toBe('Team')
    const raw = {
      ...MAP,
      nodes: MAP.nodes.map((n) => (n.id === 'step:W-3>W-4' ? { ...n, persona: 'Web Developer', team: 'Web Developer' } : n)),
    }
    const sc = buildScene(model(raw), ST)
    expect(sc.at['step:W-3>W-4'].label).toBe('Workflows')
    expect(sc.at['fn:identity'].label).toBe('Identity')
    expect(sc.at['fn:adaptation'].label).toBe('Adaptation')
    expect(sc.at['fn:identity'].sub).toBe('4 calls')
  })

  it('Tree: the Charter on top, each team above what it made, the Management layer above; only recorded lines', () => {
    const sc = buildScene(model(), ST)
    const y = (id: string): number => sc.at[id].y
    expect(y('work:charter')).toBeLessThan(y('step:charter>W-3'))
    expect(y('step:charter>W-3')).toBeLessThan(y('work:W-3'))
    expect(y('work:W-3')).toBeLessThan(y('step:W-3>W-4'))
    expect(y('step:W-3>W-4')).toBeLessThan(y('work:W-4'))
    expect(y('person:requester')).toBeLessThan(y('fn:identity'))
    expect(y('fn:identity')).toBeLessThan(y('work:charter'))
    expect(sc.bands.map((b) => b.label)).toEqual(['YOU', 'MANAGEMENT LAYER', 'TEAMS AND ARTIFACTS'])
    expect(sc.edges.map((e) => e.cls).sort()).toEqual(['acts', 'step', 'step', 'step', 'step', 'talk', 'talk'])
    // function-to-function messages and a function's work show only while a node at their end is lit
    expect(sc.edges.find((e) => e.cls === 'acts')?.weight).toBe('hidden')
    expect(sc.edges.find((e) => e.from === 'fn:identity' && e.to === 'fn:adaptation')?.weight).toBe('hidden')
    expect(sc.edges.find((e) => e.from === 'person:requester')?.weight).toBeUndefined()
    // the same map draws the same
    expect(JSON.stringify(buildScene(model(), ST))).toBe(JSON.stringify(sc))
    // without the Management layer only the work is drawn
    expect(buildScene(model(), { ...ST, mgmt: false }).nodes.map((n) => n.t)).not.toContain('fn')
  })

  it('a focused team keeps what it read and made and the teams next to that; the rest fades and its lines go', () => {
    const sc = buildScene(model(), { ...ST, focus: 'step:charter>W-3' })
    const dim = sc.nodes.filter((n) => n.dim).map((n) => n.id)
    expect(dim).toContain('work:W-4')
    expect(dim).toContain('fn:identity')
    expect(dim).not.toContain('work:charter')
    expect(dim).not.toContain('step:W-3>W-4')
    expect(sc.at['step:charter>W-3'].pill).toEqual({
      label: 'Product Manager',
      sub: '1 workflow · filed and checked',
    })
    expect(sc.edges.every((e) => !dim.includes(e.from) && !dim.includes(e.to))).toBe(true)
  })

  it('Line: one trunk in reading order, the next one joined straight, a read further on as a "given to" arc', () => {
    const sc = buildScene(model(), { ...ST, view: 'line' })
    const trunk = sc.nodes.filter((n) => n.t !== 'fn' && n.t !== 'you').map((n) => n.id)
    expect(trunk).toEqual(['work:charter', 'step:charter>W-3', 'work:W-3', 'step:W-3>W-4', 'work:W-4'])
    expect(new Set(trunk.map((id) => sc.at[id].y)).size).toBe(1)
    expect(sc.edges.filter((e) => e.cls === 'step')).toHaveLength(4)
    // the one function pair is drawn with its count
    expect(sc.edges.find((e) => e.from === 'fn:identity' && e.to === 'fn:adaptation')).toMatchObject({ showLabel: true, label: '1 message' })
  })

  it('a team’s orbit: its artifact the sun, its workflows round it, what it read outside', () => {
    const sc = buildScene(model(), {
      ...ST,
      solar: { kind: 'team', id: 'step:W-3>W-4' },
    })
    expect(sc.nodes[0]).toMatchObject({
      t: 'sun',
      id: 'work:W-4',
      label: 'Design guide',
      sub: '1 workflow · Design Lead',
    })
    expect(sc.where).toBe('Design Lead (team)')
    expect(sc.at['wf:W-4'].label).toBe('W-4 · Design guide')
    // the product plan was given to its step, and its workflow W-3 (another team's) was read by W-4
    expect(sc.at['work:W-3']).toMatchObject({
      t: 'input',
      sub: 'Product Manager',
    })
    expect(sc.edges.find((e) => e.from === 'work:W-3')).toMatchObject({
      to: 'wf:W-4',
      cls: 'reads',
      label: 'W-4 read it',
    })
  })

  it('an artifact’s orbit: its files, the workflows that made it, the team that made it; no line says which workflow wrote a file', () => {
    const sc = buildScene(model(), {
      ...ST,
      solar: { kind: 'art', id: 'work:W-4' },
    })
    expect(sc.nodes.filter((n) => n.t === 'file').map((n) => n.label)).toEqual(['design-guide.md', 'colours.md'])
    expect(sc.edges.filter((e) => e.from.startsWith('file:')).every((e) => e.to === 'work:W-4' && e.cls === 'part')).toBe(true)
    expect(sc.edges.some((e) => e.from.startsWith('wf:') && e.to.startsWith('file:'))).toBe(false)
    expect(sc.edges.find((e) => e.from === 'step:W-3>W-4')).toMatchObject({
      to: 'work:W-4',
      label: 'made it',
      showLabel: true,
    })
    const charter = buildScene(model(), {
      ...ST,
      solar: { kind: 'art', id: 'work:charter' },
    })
    expect(charter.edges.find((e) => e.from === 'fn:identity')).toMatchObject({
      cls: 'acts',
      label: 'wrote the charter',
    })
  })

  it('a workflow’s orbit: what it read left, what read it right, its team above, its artifact below; a read of an unknown workflow is no node', () => {
    const sc = buildScene(model(), { ...ST, solar: { kind: 'wf', id: 'W-4' } })
    expect(sc.nodes[0].label).toBe('W-4 · Design guide')
    expect(sc.at['wf:W-3'].x).toBeLessThan(0)
    expect(sc.at['wf:W-1'].x).toBeLessThan(0)
    expect(sc.at['wf:W-99']).toBeUndefined()
    expect(sc.at['step:W-3>W-4'].y).toBeLessThan(0)
    expect(sc.at['work:W-4'].y).toBeGreaterThan(0)
    expect(buildScene(model(), { ...ST, solar: { kind: 'wf', id: 'W-3' } }).at['wf:W-4'].x).toBeGreaterThan(0)
  })

  it('geometry: lines are sampled end to end, Fit frames the drawing, labels wrap at a space and are never cut', () => {
    const pts = sample(
      {
        kind: 'C',
        p: [
          { x: 0, y: 0 },
          { x: 0, y: 5 },
          { x: 10, y: 5 },
          { x: 10, y: 10 },
        ],
      },
      4,
    )
    expect(pts[0]).toEqual({ x: 0, y: 0 })
    expect(pts[4]).toEqual({ x: 10, y: 10 })
    const b = sceneBox(buildScene(model(), ST))
    const v = fitView(b, 1000, 600)
    expect(v.k).toBeGreaterThan(0.25)
    expect(b.x * v.k + v.x).toBeGreaterThanOrEqual(29)
    expect(wrap('Storage reliability research for offline', 22)).toEqual(['Storage reliability', 'research for offline'])
    expect(wrap('short', 22)).toEqual(['short'])
    const vp = new Viewport()
    vp.set({ x: 0, y: 0, k: 1 })
    vp.zoomAt(100, 0, 0)
    expect(vp.v.k).toBe(3)
  })
})

function Where(): JSX.Element {
  const l = useLocation()
  return <output data-testid="loc">{`${l.pathname}${l.search}`}</output>
}
const show = (live = false, run: string | undefined = 'r', dept = 'nova') => showRun(live, run, dept)
const showRun = (live: boolean, run: string | undefined, dept: string) =>
  render(
    <MemoryRouter initialEntries={['/team/nova?tab=map']}>
      <MapTab dept={dept} run={run} live={live} />
      <Where />
    </MemoryRouter>,
  )
const nodes = (): string[] => screen.queryAllByRole('button', { name: /^node / }).map((b) => b.textContent ?? '')
const node = (label: string): HTMLElement => screen.getByRole('button', { name: `node ${label}` })

describe('the fixes of the map review', () => {
  it('parseRunMap refuses an answer that is not map/1, or has no node list', () => {
    expect(parseRunMap({ ...MAP, schema: 'map/2' })).toBeNull()
    expect(parseRunMap({ schema: 'map/1' })).toBeNull()
    expect(parseRunMap('map/1')).toBeNull()
    expect(parseRunMap(null)).toBeNull()
    expect(parseRunMap(MAP)).not.toBeNull()
  })

  it('a function’s counted lines carry their number: AI calls and audits', () => {
    expect(actLabel({ label: 'calls', n: 6 } as never)).toBe('6 AI calls')
    expect(actLabel({ label: 'calls', n: 1 } as never)).toBe('1 AI call')
    expect(actLabel({ label: 'audits', n: 3 } as never)).toBe('3 audits')
    expect(actLabel({ label: 'wrote the charter', n: null } as never)).toBe('wrote the charter')
    expect(actLabel({ label: null, n: null } as never)).toBe('works on')
  })

  it('a workflow is drawn once in an orbit, when two read each other or one reads itself', () => {
    const raw = { ...MAP, workflows: MAP.workflows.map((w) => (w.id === 'W-3' ? { ...w, reads: ['W-4', 'W-3'] } : w)) }
    const M = model(raw)
    for (const id of ['W-4', 'W-3']) {
      const sc = buildScene(M, { ...ST, solar: { kind: 'wf', id } })
      const ids = sc.nodes.map((n) => n.id)
      expect(new Set(ids).size).toBe(ids.length)
    }
    const w4 = buildScene(M, { ...ST, solar: { kind: 'wf', id: 'W-4' } })
    const pairs = w4.edges.filter((e) => e.cls === 'reads').map((e) => `${e.from}>${e.to}`)
    expect(pairs).toContain('wf:W-3>wf:W-4')
    expect(pairs).toContain('wf:W-4>wf:W-3')
  })

  it('a focused team’s click area covers its whole pill, however long its name', () => {
    for (const label of ['Nova', 'A team with a very long name indeed, longer than the pill used to be']) {
      const pill = { label, sub: '3 workflows · Product plan' }
      const [w, h] = pillHit(pill)
      expect(w).toBeGreaterThanOrEqual(pillSize(pill).w)
      expect(w).toBeGreaterThanOrEqual(140)
      expect(h).toBeGreaterThanOrEqual(pillSize(pill).h)
    }
  })
})

describe('the Map tab', () => {
  it('reads GET /api/map for the team and the saved run, only reads, and draws the Tree with the Management layer', async () => {
    show(false, 'j2-1', 'nova f')
    await screen.findByTestId('scene')
    expect(net.urls).toEqual(['/api/map?dept=nova%20f&run=j2-1'])
    expect(net.methods.every((m) => m === 'GET')).toBe(true)
    expect(nodes()).toEqual([
      'node Charter',
      'node Product Manager',
      'node Product plan',
      'node Design Lead',
      'node Design guide',
      'node Identity',
      'node Adaptation',
      'node You',
    ])
    expect(screen.getAllByTestId('line')).toHaveLength(7)
    expect(screen.getByText('Done')).toBeTruthy()
    expect(screen.getByText('3 of 4 checks passed')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Tree' }).getAttribute('aria-pressed')).toBe('true')
  })

  it('reads the live run without a run id', async () => {
    showRun(false, undefined, 'nova')
    await screen.findByTestId('scene')
    expect(net.urls).toEqual(['/api/map?dept=nova'])
  })

  it('a team: one click focuses it, a second opens its orbit; Back and Esc walk back', async () => {
    show()
    fireEvent.click(await screen.findByRole('button', { name: 'node Product Manager' }))
    expect(screen.getByText(/^Product Manager focused/)).toBeTruthy()
    expect(within(screen.getByRole('complementary', { name: 'Product Manager' })).getByText('Product plan')).toBeTruthy()
    expect(node('Design guide').getAttribute('data-dim')).toBe('yes')
    fireEvent.click(node('Product Manager'))
    expect(screen.getByText('Product Manager (team)')).toBeTruthy()
    expect(nodes()).toContain('node W-3 · Product scope')
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    expect(screen.getByText(/^Product Manager focused/)).toBeTruthy()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByText(/focused/)).toBeNull()
    expect(screen.queryByRole('button', { name: 'Back' })).toBeNull()
    expect(screen.queryByRole('complementary')).toBeNull()
  })

  it('an artifact opens its orbit; in an orbit the first click lights a node and the second opens its own orbit', async () => {
    show()
    fireEvent.click(await screen.findByRole('button', { name: 'node Design guide' }))
    expect(screen.getByText('Design guide (artifact)')).toBeTruthy()
    expect(nodes()).toEqual(expect.arrayContaining(['node design-guide.md', 'node colours.md', 'node W-4 · Design guide', 'node Design Lead']))
    fireEvent.click(node('W-4 · Design guide'))
    const panel = screen.getByRole('complementary', {
      name: 'W-4 · Design guide',
    })
    expect(within(panel).getByText('running now')).toBeTruthy()
    expect(within(panel).getByText('Reads (3)')).toBeTruthy()
    fireEvent.click(node('W-4 · Design guide'))
    expect(screen.getByText('W-4 · Design guide (workflow)')).toBeTruthy()
    // a workflow named in the panel is lit if it is drawn
    fireEvent.click(node('W-3 · Product scope'))
    fireEvent.click(
      within(screen.getByRole('complementary')).getByRole('button', {
        name: 'W-4 · Design guide',
      }),
    )
    expect(screen.getByRole('complementary', { name: 'W-4 · Design guide' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'empty sky' }))
    expect(screen.queryByRole('complementary')).toBeNull()
  })

  it('a function’s panel tells its work, and its button opens the agent’s panel on the team page', async () => {
    show()
    fireEvent.click(await screen.findByRole('button', { name: 'node Identity' }))
    const panel = screen.getByRole('complementary', { name: 'Identity' })
    expect(within(panel).getByText('4 AI calls · 12 s · 1,200 tokens in, 300 out')).toBeTruthy()
    expect(within(panel).getByText('“the charter is recorded”')).toBeTruthy()
    expect(within(panel).getByText('Charter · wrote the charter')).toBeTruthy()
    fireEvent.click(
      within(panel).getByRole('button', {
        name: 'See conversation and thinking',
      }),
    )
    expect(screen.getByTestId('loc').textContent).toBe('/team/nova?tab=map&agent=identity')
  })

  it('Open in Files and Open in How it was made switch the team page’s tab; You opens what needs you', async () => {
    show()
    fireEvent.click(await screen.findByRole('button', { name: 'node Design guide' }))
    fireEvent.click(node('Design guide'))
    fireEvent.click(within(screen.getByRole('complementary', { name: 'Design guide' })).getByRole('button', { name: 'Open in Files' }))
    expect(screen.getByTestId('loc').textContent).toBe('/team/nova?tab=files')
    cleanup()
    show()
    fireEvent.click(await screen.findByRole('button', { name: 'node You' }))
    fireEvent.click(within(screen.getByRole('complementary', { name: 'You' })).getByRole('button', { name: 'Show what needs you' }))
    expect(screen.getByTestId('loc').textContent).toBe('/attention')
  })

  it('switches to the Line view (remembered), and the Management layer can be hidden in the Tree', async () => {
    show()
    await screen.findByTestId('scene')
    fireEvent.click(screen.getByRole('button', { name: 'Line' }))
    expect(screen.getByRole('button', { name: 'Line' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByText(/^The run as one line/)).toBeTruthy()
    expect(localStorage.getItem('sutra:map-view')).toBe('line')
    expect(screen.queryByRole('checkbox', { name: 'Management layer' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Tree' }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Management layer' }))
    expect(nodes()).not.toContain('node Identity')
    expect(nodes()).toContain('node Charter')
  })

  it('finds a node by name and opens it with Enter; lists the workflows and the messages under the map', async () => {
    show()
    await screen.findByTestId('scene')
    const find = screen.getByRole('searchbox', { name: 'Find a node' })
    fireEvent.change(find, { target: { value: 'adapt' } })
    fireEvent.keyDown(find, { key: 'Enter' })
    expect(screen.getByRole('complementary', { name: 'Adaptation' })).toBeTruthy()
    expect(screen.getByText('Workflows (3, 1 not placed on an artifact)')).toBeTruthy()
    expect(screen.getByText('Legend · 2 not recorded')).toBeTruthy()
    expect(screen.getByText('workflows not placed on the map: W-1')).toBeTruthy()
  })

  it('says so when there is nothing to map yet', async () => {
    net.reply = {
      ...MAP,
      nodes: MAP.nodes.filter((n) => n.kind === 'person' || n.kind === 'function'),
      edges: [],
      workflows: [],
    }
    show()
    expect(await screen.findByText(/Nothing to map yet/)).toBeTruthy()
    expect(screen.queryByTestId('scene')).toBeNull()
  })

  it('says so when the map cannot be read, and tries again on request', async () => {
    net.fail = 'GET /api/map -> 500'
    show()
    expect((await screen.findByRole('alert')).textContent).toMatch(/could not be read. GET \/api\/map -> 500/)
    net.fail = ''
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await screen.findByTestId('scene')
    expect(net.urls).toHaveLength(2)
  })

  it('a running run is read again every few seconds; a saved one is not', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const live = showRun(true, undefined, 'nova')
    await waitFor(() => expect(net.urls).toHaveLength(1))
    await act(async () => {
      vi.advanceTimersByTime(MAP_POLL_MS * 2 + 10)
    })
    expect(net.urls.length).toBeGreaterThanOrEqual(3)
    live.unmount()
    net.urls = []
    show(false, 'r')
    await waitFor(() => expect(net.urls).toHaveLength(1))
    await act(async () => {
      vi.advanceTimersByTime(MAP_POLL_MS * 2 + 10)
    })
    expect(net.urls).toHaveLength(1)
  })
})

describe('the Map tab keeps out of other panels and keeps the owner’s view', () => {
  it('Esc pressed in another panel is that panel’s: the map does not walk back', async () => {
    render(
      <MemoryRouter initialEntries={['/team/nova?tab=map']}>
        <MapTab dept="nova" run="r" live={false} />
        <aside aria-label="Agent panel">
          <input aria-label="elsewhere" />
        </aside>
      </MemoryRouter>,
    )
    fireEvent.click(await screen.findByRole('button', { name: 'node Product Manager' }))
    expect(screen.getByText(/^Product Manager focused/)).toBeTruthy()
    const other = screen.getByRole('textbox', { name: 'elsewhere' })
    other.focus()
    fireEvent.keyDown(other, { key: 'Escape' })
    expect(screen.getByText(/^Product Manager focused/)).toBeTruthy()
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(screen.queryByText(/focused/)).toBeNull()
  })

  it('new records from a live run keep the pan and zoom: only a change of the stage’s size refits', async () => {
    const boxes: Array<() => void> = []
    const RO = class {
      cb: () => void
      constructor(cb: () => void) {
        this.cb = cb
      }
      observe() {
        boxes.push(this.cb)
        this.cb()
      }
      disconnect() {}
      unobserve() {}
    }
    vi.stubGlobal('ResizeObserver', RO)
    const w = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(900)
    const h = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(600)
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      showRun(true, undefined, 'nova')
      await screen.findByTestId('scene')
      await act(async () => {
        vi.advanceTimersByTime(400)
      })
      const zoom = () => screen.getByText(/^\d+%$/).textContent
      fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }))
      fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }))
      await act(async () => {
        vi.advanceTimersByTime(400)
      })
      const mine = zoom()
      const fits = vi.spyOn(Viewport.prototype, 'tween')
      net.reply = { ...MAP, status: { ...MAP.status, state: 'Working', state_status: 'running' } }
      await act(async () => {
        vi.advanceTimersByTime(MAP_POLL_MS + 400)
      })
      expect(net.urls.length).toBeGreaterThanOrEqual(2)
      // the poll's answer lands after the timers moved: give a refit, if one were set, the time to run
      await act(async () => {
        vi.advanceTimersByTime(800)
      })
      // no fit was asked for (a glide's progress under fake timers is not exact, so the request itself is what is checked), and the zoom is the owner's
      expect(fits).not.toHaveBeenCalled()
      expect(zoom()).toBe(mine)
    } finally {
      vi.restoreAllMocks()
      w.mockRestore()
      h.mockRestore()
      vi.unstubAllGlobals()
    }
  })
})
