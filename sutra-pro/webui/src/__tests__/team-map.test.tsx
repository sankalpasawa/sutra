import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { parseRunMap } from '../api/runMap'
import { layoutMap } from '../screens/team/map/mapLayout'
import type { MapLayout } from '../screens/team/map/mapLayout'
import { buildSystemMap, connectionsOf, filterMap, neighbourhood, readableName } from '../screens/team/map/systemMap'
import { MAP_POLL_MS, MapTab } from '../screens/team/MapTab'

/** D682: the Map tab. The run's map/1 (GET /api/map) read as Artifact -> Workflow -> Artifact with the agents that run the workflows. Every
 *  node and line comes from the map's records; nothing is invented; the tab only reads. jsdom has no WebGL: the scene is a stand-in that
 *  lists what it was given to draw and lets a test click a card. */

const net = vi.hoisted(() => ({ urls: [] as string[], methods: [] as string[], reply: null as unknown, fail: '' }))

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

vi.mock('../three/SystemMapScene', () => ({
  default: ({ layout, onSelect }: { layout: MapLayout; onSelect: (id: string | null) => void }) => (
    <div data-testid="scene">
      {layout.placed.map((p) => (
        <button key={p.node.id} type="button" data-kind={p.node.kind} onClick={() => onSelect(p.node.id)}>
          {`card ${p.node.label}`}
        </button>
      ))}
      {layout.routed.map((r) => (
        <i key={r.edge.id} data-testid="line" data-kind={r.edge.kind} data-id={r.edge.id} />
      ))}
    </div>
  ),
}))

/** The shape `j2_map.build` gave for a real run (nova-f, three specs written from the charter), trimmed. */
const MAP = {
  schema: 'map/1',
  run: 'j2-20261208-082645-6dda',
  live: false,
  status: { state: 'Done', state_status: 'idle', checks: { passed: 3, run: 4 } },
  nodes: [
    { id: 'person:requester', kind: 'person', label: 'You', status: 'idle', detail: '2 messages from you', workflows: [] },
    { id: 'fn:identity', kind: 'function', label: 'Identity', status: 'idle', detail: 'last seen: the charter is recorded', calls: 4, workflows: [] },
    { id: 'fn:adaptation', kind: 'function', label: 'Adaptation', status: 'running', detail: 'planning', calls: 7, workflows: [] },
    { id: 'work:charter', kind: 'work', label: 'Charter', status: 'filed', tag: 'Charter', version: null, file: 'goal.json', workflows: [] },
    { id: 'step:charter>W-3', kind: 'engine', label: 'Write', status: 'filed', persona: 'Product Manager', team: 'Product Manager', workflows: ['W-3'] },
    { id: 'work:W-3', kind: 'work', label: 'Product plan', status: 'filed', tag: 'Spec', version: 2, file: 'artifacts/product-plan.md', workflows: ['W-3'] },
    { id: 'step:W-3>W-4', kind: 'engine', label: 'Write', status: 'running', persona: 'Design Lead', team: 'Design Lead', workflows: ['W-4'] },
    { id: 'work:W-4', kind: 'work', label: 'Design guide', status: 'running', tag: 'Spec', version: null, file: 'artifacts/design-guide.md', workflows: ['W-4'] },
  ],
  edges: [
    { from: 'work:charter', to: 'step:charter>W-3', kind: 'step', label: null, n: 1, source: { file: 'goal.json', field: 'charter' } },
    { from: 'step:charter>W-3', to: 'work:W-3', kind: 'step', label: null, n: 1 },
    { from: 'work:W-3', to: 'step:W-3>W-4', kind: 'step', label: 'read by W-4', n: 1, readers: ['W-4'], source: { file: 'workflows.json', workflow: 'W-4', field: 'dependencies', value: 'product-scope' } },
    { from: 'step:W-3>W-4', to: 'work:W-4', kind: 'step', label: null, n: 1 },
    { from: 'person:requester', to: 'fn:identity', kind: 'speaks_to', label: null, n: 2 },
    { from: 'fn:identity', to: 'fn:adaptation', kind: 'speaks_to', label: null, n: 1 },
    { from: 'fn:identity', to: 'work:charter', kind: 'speaks_to', label: 'wrote the charter', n: null },
    { from: 'nowhere', to: 'work:W-4', kind: 'handoff', label: 'a line to a node the map does not have' },
  ],
  workflows: [
    { id: 'W-1', name: 'image-research', status: 'done', box: null, atoms: 'closed', checks: { passed: 1, run: 1 }, reads: [], out: [] },
    { id: 'W-3', name: 'product-scope', status: 'done', box: 'work:W-3', atoms: 'closed', checks: { passed: 2, run: 3 }, reads: [], out: ['work:W-3'] },
    { id: 'W-4', name: 'design-guide', status: 'running', box: 'work:W-4', atoms: 'open', checks: { passed: 0, run: 0 }, reads: ['W-3', 'W-1', 'W-99'], out: ['work:W-4'] },
  ],
  not_recorded: ['version of Charter', 'workflows not placed on the map: W-1'],
}

const sysMap = () => buildSystemMap(parseRunMap(MAP)!)

beforeEach(() => {
  net.urls = []
  net.methods = []
  net.reply = MAP
  net.fail = ''
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('the system map model: built from the run map only', () => {
  it('parses map/1 and refuses anything else', () => {
    expect(parseRunMap({ schema: 'graph/1', nodes: [] })).toBeNull()
    expect(parseRunMap({ error: 'no run' })).toBeNull()
    const m = parseRunMap(MAP)!
    expect(m.nodes).toHaveLength(8)
    expect(m.workflows.map((w) => w.id)).toEqual(['W-1', 'W-3', 'W-4'])
    expect(m.edges[2].source).toBe('workflows.json · W-4 · dependencies · product-scope')
  })

  it('has artifacts, workflows, agents and system functions as four kinds, each from its own record', () => {
    const m = sysMap()
    const ids = (k: string) => m.nodes.filter((n) => n.kind === k).map((n) => n.id)
    expect(ids('artifact')).toEqual(['work:charter', 'work:W-3', 'work:W-4'])
    expect(ids('workflow')).toEqual(['wf:W-1', 'wf:W-3', 'wf:W-4'])
    expect(ids('agent')).toEqual(['person:requester', 'team:Product Manager', 'team:Design Lead'])
    expect(ids('function')).toEqual(['fn:identity', 'fn:adaptation'])
    expect(m.nodes.find((n) => n.id === 'fn:identity')?.role).toBe('System function')
    expect(m.nodes.find((n) => n.id === 'wf:W-3')?.label).toBe('Product scope')
    expect(m.nodes.some((n) => n.id.startsWith('step:'))).toBe(false)
  })

  it('draws Artifact -> Workflow -> Artifact, the agents that run them, and nothing without a record', () => {
    const e = sysMap().edges.map((x) => `${x.kind} ${x.from} > ${x.to}`)
    expect(e).toEqual([
      'runs team:Product Manager > wf:W-3',
      'runs team:Design Lead > wf:W-4',
      'output wf:W-3 > work:W-3',
      'output wf:W-4 > work:W-4',
      'input work:charter > wf:W-3', // a step from the charter that names no reader: every workflow of the step reads it
      'input work:W-3 > wf:W-4', // the read recorded into the Design Lead's step
      'reads wf:W-1 > wf:W-4', // W-1 made no artifact: the read goes straight from the workflow
      'talks person:requester > fn:identity',
      'talks fn:identity > fn:adaptation',
      'acts fn:identity > work:charter',
    ])
  })

  it('groups a node’s neighbours for the panel', () => {
    const m = sysMap()
    expect(connectionsOf(m, 'wf:W-4')).toEqual([
      { title: 'Reads', ids: ['work:W-3', 'wf:W-1'] },
      { title: 'Makes', ids: ['work:W-4'] },
      { title: 'Run by', ids: ['team:Design Lead'] },
    ])
    expect(connectionsOf(m, 'work:charter')).toEqual([
      { title: 'Read by', ids: ['wf:W-3'] },
      { title: 'Worked on by', ids: ['fn:identity'] },
    ])
  })

  it('Flow lays the work out left to right, the teams above their workflows, the functions above that; the same map draws the same', () => {
    const m = sysMap()
    const l = layoutMap(m, 'flow')
    const at = (id: string) => l.placed.find((p) => p.node.id === id)!
    expect(at('work:charter').x).toBeLessThan(at('wf:W-3').x)
    expect(at('wf:W-3').x).toBeLessThan(at('work:W-3').x)
    expect(at('work:W-3').x).toBeLessThan(at('wf:W-4').x)
    expect(at('wf:W-4').x).toBeLessThan(at('work:W-4').x)
    expect(at('team:Design Lead').y).toBeLessThan(at('wf:W-4').y)
    expect(at('fn:identity').y).toBeLessThan(at('team:Design Lead').y)
    expect(l.routed).toHaveLength(m.edges.length)
    expect(layoutMap(m, 'flow')).toEqual(l)
  })

  it('Network (the default) keeps the reading order, gathers the functions above the work as a core, overlaps nothing, and is deterministic', () => {
    const m = sysMap()
    const l = layoutMap(m)
    const at = (id: string) => l.placed.find((p) => p.node.id === id)!
    expect(at('work:charter').x).toBeLessThan(at('work:W-3').x)
    expect(at('work:W-3').x).toBeLessThan(at('work:W-4').x)
    const flowTop = Math.min(...l.placed.filter((p) => p.node.kind === 'artifact' || p.node.kind === 'workflow').map((p) => p.y))
    for (const id of ['fn:identity', 'fn:adaptation']) expect(at(id).y).toBeLessThan(flowTop)
    for (const [i, a] of l.placed.entries())
      for (const b of l.placed.slice(i + 1)) expect(Math.abs(a.x - b.x) >= (a.w + b.w) / 2 || Math.abs(a.y - b.y) >= (a.h + b.h) / 2, `${a.node.id} / ${b.node.id}`).toBe(true)
    for (const r of l.routed) expect(r.points.length).toBeGreaterThan(2)
    expect(layoutMap(m)).toEqual(l)
    expect(layoutMap(m)).not.toEqual(layoutMap(m, 'flow'))
  })

  it('Focus keeps a node and what is one line away from it', () => {
    const f = neighbourhood(sysMap(), 'wf:W-4')
    expect(f.nodes.map((n) => n.id).sort()).toEqual(['team:Design Lead', 'wf:W-1', 'wf:W-4', 'work:W-3', 'work:W-4'])
    expect(f.edges.every((e) => e.from === 'wf:W-4' || e.to === 'wf:W-4')).toBe(true)
    expect(neighbourhood(sysMap(), 'nope').nodes).toHaveLength(sysMap().nodes.length)
  })

  it('survives a recorded cycle and a hidden kind', () => {
    const cyc = parseRunMap({
      ...MAP,
      workflows: [
        { id: 'W-1', name: 'a', status: 'done', box: null, reads: ['W-2'], out: [] },
        { id: 'W-2', name: 'b', status: 'done', box: null, reads: ['W-1'], out: [] },
      ],
    })!
    const l = layoutMap(buildSystemMap(cyc))
    expect(l.placed.length).toBeGreaterThan(0)
    const flowOnly = filterMap(sysMap(), new Set(['artifact', 'workflow']))
    expect(flowOnly.nodes.some((n) => n.kind === 'agent' || n.kind === 'function')).toBe(false)
    expect(flowOnly.edges.every((e) => e.kind === 'input' || e.kind === 'output' || e.kind === 'reads')).toBe(true)
    expect(layoutMap({ nodes: [], edges: [], notRecorded: [] })).toMatchObject({ placed: [], width: 0 })
  })

  it('names a workflow readably and keeps a name that has words', () => {
    expect(readableName('model-import_export')).toBe('Model import export')
    expect(readableName('HLD Purpose section')).toBe('HLD Purpose section')
  })
})

describe('the Map tab', () => {
  it('reads GET /api/map for the team and the saved run, only reads, and draws every node and line', async () => {
    render(<MapTab dept="nova f" run="j2-1" live={false} />)
    await screen.findByTestId('scene')
    expect(net.urls).toEqual(['/api/map?dept=nova%20f&run=j2-1'])
    expect(net.methods.every((m) => m === 'GET')).toBe(true)
    expect(screen.getAllByTestId('line')).toHaveLength(10)
    expect(screen.getByText('3 artifacts, 3 workflows, 3 agents, 2 system functions and 10 recorded lines · Done')).toBeTruthy()
  })

  it('reads the live run without a run id', async () => {
    render(<MapTab dept="nova" run={undefined} live={false} />)
    await screen.findByTestId('scene')
    expect(net.urls).toEqual(['/api/map?dept=nova'])
  })

  it('opens a card’s details, goes to a neighbour from there, and closes on Esc', async () => {
    render(<MapTab dept="nova" run="r" live={false} />)
    fireEvent.click(await screen.findByText('card Design guide', { selector: '[data-kind="workflow"]' }))
    const panel = screen.getByRole('complementary', { name: 'Workflow: Design guide' })
    expect(within(panel).getByText('running now')).toBeTruthy()
    expect(within(panel).getByText('Reads (2)')).toBeTruthy()
    fireEvent.click(within(panel).getByRole('button', { name: 'Product plan' }))
    expect(screen.getByRole('complementary', { name: 'Artifact: Product plan' })).toBeTruthy()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('complementary')).toBeNull()
  })

  it('hides a kind, finds a node by name, and has a list view', async () => {
    render(<MapTab dept="nova" run="r" live={false} />)
    await screen.findByTestId('scene')
    fireEvent.click(screen.getByRole('button', { name: 'Agents 3' }))
    expect(screen.queryAllByRole('button', { name: /^card / }).map((b) => b.getAttribute('data-kind'))).not.toContain('agent')
    expect(screen.queryAllByRole('button', { name: /^card / }).map((b) => b.getAttribute('data-kind'))).toContain('function')
    fireEvent.change(screen.getByRole('searchbox', { name: 'Find a node by name' }), { target: { value: 'charter' } })
    fireEvent.submit(screen.getByRole('search'))
    expect(screen.getByRole('complementary', { name: 'Artifact: Charter' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'List' }))
    expect(screen.queryByTestId('scene')).toBeNull()
    expect(screen.getByRole('region', { name: 'Workflows' })).toBeTruthy()
    expect(screen.queryByRole('region', { name: 'Agents' })).toBeNull()
  })

  it('Focus shows only the selected node and its links, and Show the whole system brings everything back', async () => {
    render(<MapTab dept="nova" run="r" live={false} />)
    fireEvent.click(await screen.findByText('card Design guide', { selector: '[data-kind="workflow"]' }))
    expect(screen.getAllByRole('button', { name: /^card / })).toHaveLength(11)
    fireEvent.click(screen.getByRole('button', { name: 'Focus: only this and its links' }))
    expect(screen.getAllByRole('button', { name: /^card / }).map((b) => b.textContent).sort()).toEqual(
      ['card Design Lead', 'card Design guide', 'card Design guide', 'card Image research', 'card Product plan'].sort(),
    )
    // walk the graph: a neighbour from the panel becomes the new centre of the focus
    fireEvent.click(within(screen.getByRole('complementary')).getByRole('button', { name: 'Product plan' }))
    expect(screen.getAllByRole('button', { name: /^card / }).map((b) => b.textContent)).toContain('card Product scope')
    fireEvent.click(screen.getByRole('button', { name: 'Show the whole system' }))
    expect(screen.getAllByRole('button', { name: /^card / })).toHaveLength(11)
  })

  it('switches between the Network, Flow and List views', async () => {
    render(<MapTab dept="nova" run="r" live={false} />)
    await screen.findByTestId('scene')
    expect(screen.getByRole('button', { name: 'Network' }).getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(screen.getByRole('button', { name: 'Flow' }))
    expect(screen.getByRole('button', { name: 'Flow' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByTestId('scene')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'List' }))
    expect(screen.queryByTestId('scene')).toBeNull()
    expect(screen.getByRole('region', { name: 'System functions' })).toBeTruthy()
  })

  it('says so when there is nothing to map yet', async () => {
    net.reply = { ...MAP, nodes: MAP.nodes.filter((n) => n.kind === 'person' || n.kind === 'function'), edges: [], workflows: [] }
    render(<MapTab dept="nova" run="r" live={false} />)
    expect(await screen.findByText(/Nothing to map yet/)).toBeTruthy()
    expect(screen.queryByTestId('scene')).toBeNull()
  })

  it('says so when the map cannot be read, and tries again on request', async () => {
    net.fail = 'GET /api/map -> 500'
    render(<MapTab dept="nova" run="r" live={false} />)
    expect((await screen.findByRole('alert')).textContent).toMatch(/could not be read. GET \/api\/map -> 500/)
    net.fail = ''
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await screen.findByTestId('scene')
    expect(net.urls).toHaveLength(2)
  })

  it('a running run is read again every few seconds; a saved one is not', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const live = render(<MapTab dept="nova" run={undefined} live />)
    await waitFor(() => expect(net.urls).toHaveLength(1))
    await act(async () => {
      vi.advanceTimersByTime(MAP_POLL_MS * 2 + 10)
    })
    expect(net.urls.length).toBeGreaterThanOrEqual(3)
    live.unmount()
    net.urls = []
    render(<MapTab dept="nova" run="r" live={false} />)
    await waitFor(() => expect(net.urls).toHaveLength(1))
    await act(async () => {
      vi.advanceTimersByTime(MAP_POLL_MS * 2 + 10)
    })
    expect(net.urls).toHaveLength(1)
  })
})
