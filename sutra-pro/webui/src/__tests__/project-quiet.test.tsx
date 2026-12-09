import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ProjectNode, ProjectSnapshot } from '../api/project'
import { withQuiet } from '../api/orgTeams'
import type { TeamRow } from '../api/orgTeams'
import { AgentStrip, agentCards } from '../screens/project/AgentStrip'
import { projectLiveLine } from '../screens/project/liveLine'
import { liveTeams, projectQuiet, quietLine, quietStatusWord, stepQuiet } from '../screens/project/quiet'
import { QuietContext } from '../screens/project/useProjectQuiet'
import { projectPageRoutes, projectSnapshot, PID } from '../test/fixtures/project/wire'
import { routeFetch } from '../test/liveHarness'
import type { Harness } from '../test/liveHarness'
import { QUIET_STATE } from '../test/stripKit'

/* D611, SUT-64 b: a project whose steps are under way on paper but whose teams have nothing active says "Waiting", the team page's own word and sentence, on the
 * project header, the Result tab, the step cards and the team list (the org chart's cards), never "Working". The verdict is the engine's (`quiet.seconds` of
 * GET /api/state?dept=); nothing here decides it. */

vi.mock('../three/StepFlowScene', () => ({ default: () => <div data-testid="step-flow-scene" /> }))

const node = (over: Partial<ProjectNode>): ProjectNode => ({ id: 'nd_x', project_id: PID, role: 'worker', state: 'planned', ...over })
const STEP = (id: string, ref: string, state: ProjectNode['state']): ProjectNode => node({ id, plan_ref: ref, title: `Step ${ref}`, state })
const caps = { plan: [{ ref: 'a1', dept: 'pulse' }, { ref: 'a2', dept: 'web' }, { ref: 'a3', dept: 'pulse' }] }
function snap(nodes: ProjectNode[], project: Partial<ProjectSnapshot['project']> = {}, over: Partial<ProjectSnapshot> = {}): ProjectSnapshot {
  return { ...projectSnapshot(project), nodes, caps, ...over }
}
const TWO_H = 2 * 3600 + 3 * 60

describe('projectQuiet: the project is quiet only when every team with a step under way is', () => {
  const live = snap([STEP('n1', 'a1', 'running'), STEP('n2', 'a2', 'running'), STEP('n3', 'a3', 'done')])

  it('is the least quiet time when every team of a step under way is quiet', () => {
    expect(liveTeams(live)).toEqual(['pulse', 'web'])
    expect(projectQuiet(live, { pulse: 600, web: TWO_H })).toBe(600)
  })

  it('is null while any team of a step under way is not known to be quiet', () => {
    expect(projectQuiet(live, { pulse: 600, web: null })).toBeNull()
    expect(projectQuiet(live, { pulse: 600 })).toBeNull()
    expect(projectQuiet(live, {})).toBeNull()
  })

  it('a team whose steps are not under way does not count either way; a step that is done is not waiting', () => {
    const one = snap([STEP('n1', 'a1', 'running'), STEP('n2', 'a2', 'done')])
    expect(projectQuiet(one, { pulse: 90, web: null })).toBe(90)
    expect(stepQuiet(one, one.nodes![1], { web: 90 })).toBeNull()
  })

  it('is null for a project that is over, paused, asking, or has no step under way', () => {
    const verdict = { pulse: 90, web: 90 }
    expect(projectQuiet(snap(live.nodes!, { status: 'done' }), verdict)).toBeNull()
    expect(projectQuiet(snap(live.nodes!, { paused: true }), verdict)).toBeNull()
    expect(projectQuiet(snap(live.nodes!, {}, { questions: [{ node_id: 'n1', message_id: 4, text: 'Which?', options: [] }] }), verdict)).toBeNull()
    expect(projectQuiet(snap([STEP('n1', 'a1', 'queued')]), verdict)).toBeNull()
    expect(projectQuiet(snap([node({ id: 'p', role: 'planner', state: 'running', plan_ref: 'a1' })]), verdict)).toBeNull()
  })

  it('says Waiting for the status word and the team page\'s sentence for the line, and only then', () => {
    expect(quietStatusWord('Working', live, { pulse: TWO_H, web: TWO_H })).toBe('Waiting')
    expect(quietLine(live, { pulse: TWO_H, web: TWO_H })).toBe('Waiting. No agent has been active for 2 h 3 min')
    expect(quietStatusWord('Working', live, { pulse: TWO_H, web: null })).toBe('Working')
    expect(quietLine(live, {})).toBe('')
  })

  it('the header line is the sentence, not "is working on"; without a verdict it is unchanged', () => {
    expect(projectLiveLine(live, () => 'Pulse', { pulse: TWO_H, web: TWO_H })).toEqual({ kind: 'idle', text: 'Waiting. No agent has been active for 2 h 3 min' })
    expect(projectLiveLine(live, () => 'Pulse', { pulse: TWO_H }).kind).toBe('working')
    expect(projectLiveLine(live, () => 'Pulse').kind).toBe('working')
  })
})

describe('the step cards', () => {
  const two = snap([STEP('n1', 'a1', 'running'), STEP('n2', 'a2', 'running')])

  it('a step under way whose team is quiet says Waiting; a step whose team is not quiet still says Working', () => {
    const cards = agentCards(two, { pulse: TWO_H, web: null })
    expect(cards.map((c) => [c.state, c.tone, c.still])).toEqual([['Waiting', 'waiting', true], ['Working', 'working', false]])
    expect(agentCards(two).map((c) => c.state)).toEqual(['Working', 'Working'])
  })

  it('a card that waits is not drawn as one at work', () => {
    render(
      <QuietContext.Provider value={{ pulse: TWO_H, web: null }}>
        <AgentStrip snapshot={two} />
      </QuietContext.Provider>,
    )
    const cards = Array.from(document.querySelectorAll('.agent-card'))
    expect(cards.map((c) => c.classList.contains('working'))).toEqual([false, true])
    cleanup()
  })
})

describe('the team list (the org chart cards)', () => {
  const row = (id: string, tone: TeamRow['tone'], word: string): TeamRow => ({ id, name: id, tone, word, sessionId: null, purpose: '', functions: [] })

  it('a team being made whose run is quiet says Waiting, and the others keep their word', async () => {
    const asked: string[] = []
    const rows = [row('pulse', 'making', 'Being made'), row('web', 'making', 'Being made'), row('ops', 'idle', 'Not started yet'), row('hr', 'needs', 'Needs your answer')]
    const out = await withQuiet(rows, async (dept) => (asked.push(dept), dept === 'pulse' ? TWO_H : null))
    expect(out.map((r) => r.word)).toEqual(['Waiting', 'Being made', 'Not started yet', 'Needs your answer'])
    expect(out[0].quietS).toBe(TWO_H)
    expect(asked).toEqual(['pulse', 'web'])                                  // only the teams being made are asked
  })

  it('a team that cannot be read keeps the word it has', async () => {
    const out = await withQuiet([row('pulse', 'making', 'Being made')], () => Promise.reject(new Error('no run')))
    expect(out[0].word).toBe('Being made')
  })
})

describe('the project page', () => {
  let net: Harness | undefined
  afterEach(() => {
    cleanup()
    const missed = net?.unmatched() ?? []
    net?.restore()
    net = undefined
    expect(missed).toEqual([])
  })

  async function mount(state: object, tab = ''): Promise<void> {
    const snapshot = snap([STEP('n1', 'a1', 'running')], {}, { caps: { plan: [{ ref: 'a1', dept: 'pulse' }] } })
    net = routeFetch({ ...projectPageRoutes(snapshot), 'GET /api/state?dept=pulse&since=1000000000': state })
    const { ProjectScreen } = await import('../screens/ProjectScreen')
    render(
      <MemoryRouter initialEntries={[`/project/${PID}${tab}`]}>
        <Routes>
          <Route path="/project/:id" element={<ProjectScreen />} />
        </Routes>
      </MemoryRouter>,
    )
    await screen.findByRole('heading', { level: 1, name: 'Launch notes site' })
  }
  const headerPill = (): HTMLElement => document.querySelector('.ph-mid .pill, .ph-mid [class*="pill"]') as HTMLElement

  it('a live project whose team is quiet says Waiting in the header, with the team page\'s sentence', async () => {
    await mount({ ...QUIET_STATE, status: 'running', quiet: { seconds: TWO_H } })
    await waitFor(() => expect(headerPill()).toHaveTextContent(/^Waiting$/))
    expect(document.querySelector('.proj-head')).toHaveTextContent('Waiting. No agent has been active for 2 h 3 min')
    expect(document.querySelector('.proj-head')).not.toHaveTextContent('is working on')
  })

  it('the same project with an active team says Working', async () => {
    await mount({ ...QUIET_STATE, status: 'running' })
    await waitFor(() => expect(headerPill()).toHaveTextContent(/^Working$/))
    expect(document.querySelector('.proj-head')).toHaveTextContent('is working on')
  })

  it('the Result tab says Waiting too', async () => {
    await mount({ ...QUIET_STATE, status: 'running', quiet: { seconds: TWO_H } }, '?tab=result')
    const head = await screen.findByRole('heading', { name: 'Result' })
    await waitFor(() => expect(head.parentElement).toHaveTextContent('Waiting'))
    expect(head.parentElement).not.toHaveTextContent('Working')
  })
})

describe('the Agent Org team cards', () => {
  let net: Harness | undefined
  afterEach(() => {
    cleanup()
    const missed = net?.unmatched() ?? []
    net?.restore()
    net = undefined
    expect(missed).toEqual([])
  })
  const DEPARTMENTS = [
    { id: 'pulse', name: 'Pulse', purpose: '', node_status: 'running', last_status: null, live_task_id: 'tsk_000000000001', session_id: null, functions: [] },
    { id: 'ops', name: 'Ops', purpose: '', node_status: 'idle', last_status: null, live_task_id: null, session_id: null, functions: [] },
  ]

  async function cards(state: object): Promise<void> {
    net = routeFetch({ 'GET /api/departments': DEPARTMENTS, 'GET /api/needs-you': [], 'GET /api/state?dept=pulse&since=1000000000': state })
    const { TeamCards } = await import('../components/org/TeamCards')
    render(
      <MemoryRouter>
        <TeamCards />
      </MemoryRouter>,
    )
    await screen.findByText('Pulse')
  }

  it('a team being made whose run is quiet says Waiting; a team at rest keeps its word and is not asked about', async () => {
    await cards({ ...QUIET_STATE, status: 'running', quiet: { seconds: TWO_H } })
    await waitFor(() => expect(document.querySelector('[data-dept="pulse"] .orgstate')).toHaveTextContent('Waiting'))
    expect(document.querySelector('[data-dept="ops"] .orgstate')).toHaveTextContent('Not started yet')
    expect(net!.calls().map((c) => c.url).filter((u) => u.startsWith('/api/state'))).toEqual(['/api/state?dept=pulse&since=1000000000'])
  })

  it('a team being made whose run is active says what it always said', async () => {
    await cards({ ...QUIET_STATE, status: 'running' })
    await waitFor(() => expect(net!.calls().some((c) => c.url.startsWith('/api/state'))).toBe(true))
    expect(document.querySelector('[data-dept="pulse"] .orgstate')).toHaveTextContent('Being made')
  })
})
