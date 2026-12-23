/** Settings -> "System overview · Agent diagnostics": the link under About, the overview read from GET /api/diagnostics/overview, and one
 *  run's Agent diagnostics from GET /api/diagnostics/runs/{id}. The page only reads: every request it makes is a GET to /api/diagnostics.
 *  fetch is stubbed; nothing reaches a server. */
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { DiagnosticsScreen } from '../screens/settings/diagnostics/DiagnosticsScreen'
import { SettingsScreen } from '../screens/SettingsScreen'

/* eslint-disable @typescript-eslint/no-explicit-any */
const finding = (over: Record<string, unknown> = {}) => ({
  fingerprint: 'a1b2c3d4e5f60718',
  rule: 'review_failed_checks',
  component: 'audit',
  kind: 'confirmed',
  severity: 'high',
  status: 'Needs attention',
  title: 'The final review found work that did not pass',
  expected: 'Every done-when item passes.',
  actual: 'F-2: The form sends — no handler',
  impact: 'The result does not yet meet the brief on these points.',
  stage: 'Final review',
  workflow: 'Not identified',
  calls: [],
  files: [],
  evidence: ['audit cycle 1'],
  github: true,
  ...over,
})

const OVERVIEW = {
  schema: 'sutra.system-diagnostics/1',
  metrics: { projects: 1, runs: 1, completed: 0, need_attention: 1, running: 0 },
  issue_groups: 1,
  top_issues: [
    {
      key: 'review_failed_checks',
      title: 'The final review found work that did not pass',
      summary: 'The result does not yet meet the brief.',
      severity: 'high',
      runs: [{ task_id: 'tsk_1', team: 'Coffee site', run_id: 'j2-run-1' }],
    },
  ],
  projects: [
    {
      team_id: 'coffee',
      team: 'Coffee site',
      runs: [
        {
          task_id: 'tsk_1',
          run_id: 'j2-run-1',
          team_id: 'coffee',
          team: 'Coffee site',
          title: 'Landing page',
          status: 'stopped',
          outcome: 'Stopped on request',
          created_at: 1765190000,
          started_at: 1765190000,
          ended_at: 1765190600,
          headline: 'The run stopped before the work was finished',
          lede: 'Stopped on request.',
          wall_seconds: 600,
          usd: 1.75,
          attention: 1,
          serious: 1,
          points: ['Stopped before it finished.', '2 of 3 pieces of work done (1 failed).', 'Took 10 min and cost about $1.75.'],
          issues: [
            {
              fingerprint: 'a1b2c3d4e5f60718',
              rule: 'review_failed_checks',
              title: 'The final review found work that did not pass',
              actual: 'F-2',
              status: 'Needs attention',
              kind: 'confirmed',
              severity: 'high',
            },
          ],
        },
      ],
    },
  ],
}

const RUN = {
  schema: 'sutra.system-diagnostics/1',
  run: {
    task_id: 'tsk_1',
    run_id: 'j2-run-1',
    team_id: 'coffee',
    team: 'Coffee site',
    title: 'Landing page',
    status: 'stopped',
    outcome: 'Stopped on request',
    created_at: 1,
    started_at: 1,
    ended_at: 2,
    started: '2026-12-01T10:00:00Z',
    ended: '2026-12-01T10:10:00Z',
    headline: 'The run stopped before the work was finished',
    lede: 'Stopped on request.',
    folder: true,
    model: null,
    provider: null,
    request: 'Build a coffee landing page',
    settings: { artifact_library: false },
  },
  budget: { credits_used: 120, credits_granted: 400, usd_used: null, usd_limit: 20, raises: 1 },
  links: { 'priority->W': 3 },
  plan: {
    suggested: [
      { name: 'build', stage: 'build', goal: 'Make the page', outcome: 'completed', workflow_id: 'W-1', status: 'done' },
      { name: 'research', stage: 'research', goal: 'Look at rivals', outcome: 'left_out', workflow_id: null, status: null },
    ],
    rejections: 1,
    rounds: 2,
    plan_confidence: 0.8,
    review_counts: { refused: 1 },
    review_notes: [],
  },
  workflow_times: {
    'W-1': {
      registered: '2026-12-01T10:00:00Z',
      start: '2026-12-01T10:01:00Z',
      end: '2026-12-01T10:05:00Z',
      last_status: 'done',
      waiting_events: 0,
      model_seconds: 8,
      duration_s: 240,
      wait_before_start_s: 60,
    },
  },
  totals: {
    calls_ok: 1,
    calls_incomplete: 1,
    tokens_in: null,
    tokens_out: null,
    usd: null,
    inference_seconds: 8,
    wall_seconds: 600,
    checks_seconds: null,
    requester_wait_seconds: null,
  },
  path: [{ id: 'identity', label: 'Request understood', tone: 'ok', state: 'Recorded', note: 'The request was turned into a project goal.' }],
  stages: [
    {
      id: 'identity',
      label: 'Identity',
      verify: 'recorded',
      calls: 1,
      incomplete: 0,
      tokens_in: 1000,
      tokens_out: 200,
      usd: 0.5,
      seconds: 8,
      start: '2026-12-01T10:00:10Z',
      end: '2026-12-01T10:00:10Z',
      turns: 1,
      functions: ['identity'],
      steps: ['J2.a'],
    },
  ],
  model_calls: [
    {
      n: 1,
      at: '2026-12-01T10:00:10Z',
      fn: 'identity',
      step: 'J2.a',
      atom: 'a-1',
      provider: 'claude',
      model: 'claude-sonnet-5-5',
      purpose: 'agent_turn',
      ok: true,
      tokens_in: 1000,
      tokens_out: 200,
      usd: 0.5,
      seconds: 8,
      detail: null,
    },
  ],
  models: [
    {
      model: 'claude-sonnet-5-5',
      family: 'sonnet',
      provider: 'claude',
      calls: 1,
      incomplete: 0,
      tokens_in: 1000,
      tokens_out: 200,
      usd: 0.5,
      share_of_cost_pct: 100,
    },
  ],
  workflows: [
    {
      id: 'W-1',
      name: 'build',
      status: 'done',
      stage: null,
      agent: null,
      purpose: null,
      cycle: 1,
      planned_model: 'haiku',
      models_used: ['sonnet'],
      off_plan_models: ['sonnet'],
      calls: 1,
      incomplete: 0,
      tokens_in: 1,
      tokens_out: 1,
      usd: 0.1,
      calls_used: 1,
      retries: 0,
      outputs: [],
      dependencies: [],
      completion_check: null,
    },
  ],
  checks: [{ id: 'F-2', group: 'Done-when', check: 'The form sends', verdict: 'FAIL', pass: false, note: 'no handler', severity: null, confidence: null }],
  audit: { cycle: 1, version: 1, all_pass: false },
  done_when: [],
  verification: null,
  artifacts: [],
  missing_artifacts: [],
  findings: [
    finding(),
    finding({
      fingerprint: 'ffff000011112222',
      rule: 'model_call_incomplete',
      kind: 'recovered',
      status: 'Resolved',
      title: 'Some AI requests did not finish',
      github: false,
    }),
  ],
  finding_counts: { confirmed: 1, recovered: 1, unknown: 0, info: 0 },
  coverage: { dimensions: ['Turn events'], rows: [{ comp: 'Identity', cells: ['ok'], note: '' }] },
  gaps: [{ cat: 'notrecorded', area: 'Timing', text: 'timing.json is not in the run folder.', source: 'timing.json' }],
  timeline: [],
  timeline_total: 0,
  timing: { by_step: [], by_agent: [] },
  kpis: { wall_seconds: 600, tokens_in: null, tokens_out: null, tokens_total: null, cost_usd: null, cost_cap_usd: 20, cost_pct_of_cap: null },
}

interface Call {
  method: string
  url: string
}
let calls: Call[] = []

function stubFetch(over: Record<string, [number, unknown]> = {}): void {
  calls = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      const method = init?.method ?? 'GET'
      calls.push({ method, url })
      const path = url.split('?')[0]
      const [status, body] =
        over[path] ??
        (path === '/api/diagnostics/overview'
          ? [200, OVERVIEW]
          : path === '/api/diagnostics/runs/tsk_1'
            ? [200, RUN]
            : [404, { error: { code: 'not_found', message: 'nope' } }])
      return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
    }),
  )
}

const renderAt = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/settings/diagnostics" element={<DiagnosticsScreen />} />
        <Route path="/settings" element={<div>settings page</div>} />
        <Route path="/team/:id" element={<div>team page</div>} />
      </Routes>
    </MemoryRouter>,
  )

const flush = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 0))
  })

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('Settings: System overview · Agent diagnostics', () => {
  it('Settings has the link after About, and it goes to the diagnostics route', async () => {
    stubFetch()
    render(
      <MemoryRouter initialEntries={['/settings']}>
        <SettingsScreen />
      </MemoryRouter>,
    )
    const nav = screen.getByRole('navigation', { name: 'Settings groups' })
    const items = Array.from(nav.querySelectorAll('button, a'))
    const link = within(nav).getByRole('link', { name: /System overview · Agent diagnostics/ })
    expect(items[items.length - 1]).toBe(link)
    expect(items[items.length - 2].textContent).toBe('About')
    expect(link.getAttribute('href')).toBe('/settings/diagnostics')
    await flush()
  })

  it('the overview shows the metrics, the top issues and each project’s runs from the API', async () => {
    stubFetch()
    renderAt('/settings/diagnostics')
    await flush()
    expect(screen.getByRole('heading', { level: 1, name: 'System overview' })).toBeTruthy()
    expect(screen.getByText('Runs reviewed').parentElement?.textContent).toContain('1')
    expect(screen.getByText('Top 3 issues across projects')).toBeTruthy()
    expect(screen.getAllByText('The final review found work that did not pass').length).toBeGreaterThan(0)
    expect(screen.getByText('Coffee site', { selector: 'b' })).toBeTruthy()
    expect(screen.getByText('Stopped before delivery')).toBeTruthy()
    // the run card is short plain points, never the engine's own wording
    expect(screen.getByText('2 of 3 pieces of work done (1 failed).')).toBeTruthy()
    expect(screen.queryByText(/Stopped on request\./)).toBeNull()
    expect(screen.getByText('What needs a look')).toBeTruthy()
    expect(calls.every((c) => c.method === 'GET' && c.url.startsWith('/api/diagnostics/'))).toBe(true)
  })

  it('opens one run’s Agent diagnostics: findings, drafts only for confirmed ones, off-plan models, checks and gaps', async () => {
    stubFetch()
    renderAt('/settings/diagnostics')
    await flush()
    fireEvent.click(screen.getByRole('button', { name: 'Agent diagnostics →' }))
    await flush()
    expect(screen.getByRole('heading', { level: 1, name: 'Agent diagnostics' })).toBeTruthy()
    expect(calls.some((c) => c.url === '/api/diagnostics/runs/tsk_1')).toBe(true)
    expect(screen.getByText('Trace what happened, verify what should have happened')).toBeTruthy()
    expect(screen.getAllByRole('button', { name: 'Download GitHub issue draft' })).toHaveLength(1)
    expect(screen.getByText(/⚠/).textContent).toContain('Sonnet')
    expect(screen.getByText('Mismatch')).toBeTruthy()
    expect(screen.getByText('Timing', { selector: 'b' })).toBeTruthy()
    expect(screen.getByText('Root cause:').parentElement?.textContent).toContain('The final review found work that did not pass')
    // a value the run did not record is a dash, never 0
    expect(screen.getByText('Tokens').parentElement?.querySelector('.dg-big')?.textContent).toBe('—')
    expect(calls.every((c) => c.method === 'GET')).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: '← Back to system overview' }))
    await flush()
    expect(screen.getByRole('heading', { level: 1, name: 'System overview' })).toBeTruthy()
  })

  it('a failed read says so and offers to read again: never sample data', async () => {
    stubFetch({ '/api/diagnostics/overview': [500, { error: { code: 'internal', message: 'disk unhappy' } }] })
    renderAt('/settings/diagnostics')
    await flush()
    expect(screen.getByRole('alert').textContent).toContain('could not be read right now')
    expect(screen.queryByText('Top 3 issues across projects')).toBeNull()
  })

  it('with no runs recorded the overview says so', async () => {
    stubFetch({
      '/api/diagnostics/overview': [
        200,
        { ...OVERVIEW, metrics: { projects: 0, runs: 0, completed: 0, need_attention: 0, running: 0 }, top_issues: [], projects: [] },
      ],
    })
    renderAt('/settings/diagnostics?view=agent')
    await flush()
    expect(screen.getByText(/No run has been recorded on this computer yet/)).toBeTruthy()
  })

  it('"Open run summary →" opens the run report with all 13 tabs, each tab renders, and it only reads', async () => {
    stubFetch()
    renderAt('/settings/diagnostics')
    await flush()
    fireEvent.click(screen.getByRole('button', { name: 'Open run summary →' }))
    await flush()
    await flush()
    expect(screen.getByRole('heading', { level: 1, name: 'Overview' })).toBeInTheDocument()
    expect(screen.getByText('A plain-English account of what happened in this run.')).toBeInTheDocument()
    expect(screen.getByText('Stopped before delivery')).toBeInTheDocument()
    expect(screen.getByText('Build a coffee landing page')).toBeInTheDocument()
    const nav = screen.getByRole('navigation', { name: 'Run summary sections' })
    const labels = within(nav)
      .getAllByRole('button')
      .map((b) => b.textContent)
    expect(labels).toEqual([
      'Overview',
      'Workflow Intelligence',
      'Work plan',
      'Checks',
      'Activity',
      'Files',
      'Issues',
      'Time & cost',
      'Time profile',
      'Tokens & calls',
      'Agents & parallelism',
      'Compare runs',
      'Optimisation',
    ])
    for (const label of labels) {
      fireEvent.click(within(nav).getByRole('button', { name: label as string }))
      await flush()
      expect(screen.getByRole('heading', { level: 1, name: label as string })).toBeInTheDocument()
    }
    fireEvent.click(within(nav).getByRole('button', { name: 'Work plan' }))
    await flush()
    expect(screen.getAllByText('Left out').length).toBe(2)
    fireEvent.click(within(nav).getByRole('button', { name: 'Issues' }))
    await flush()
    expect(screen.getAllByText('The final review found work that did not pass').length).toBeGreaterThan(0)
    expect(calls.every((c) => c.method === 'GET' && c.url.startsWith('/api/diagnostics'))).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: '← All projects and runs' }))
    await flush()
    expect(screen.getByRole('heading', { level: 1, name: 'System overview' })).toBeInTheDocument()
  })
})
