import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { ProjectScreen } from '../screens/ProjectScreen'
import type { ProjectSnapshot } from '../api/project'

// The served app (LIVE), fetch stubbed: every call answered here and recorded. No server, no quota.
vi.mock('../api/config', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/config')>()),
  LIVE: true,
}))

interface Call {
  method: string
  url: string
  body: unknown
}
type Answer = (call: Call) => Response | undefined

const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

let calls: Call[] = []
let answer: Answer = () => undefined

beforeEach(() => {
  calls = []
  vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
    const call = { method: init.method ?? 'GET', url, body: init.body ? JSON.parse(String(init.body)) : undefined }
    calls.push(call)
    return Promise.resolve(answer(call) ?? json(500, { error: { code: 'internal', message: 'unexpected call' } }))
  })
})
afterEach(() => vi.unstubAllGlobals())

const PID = 'prj_abc123def456'
const SNAP: ProjectSnapshot = {
  project: {
    id: PID,
    title: 'Inbox digest agent',
    status: 'running',
    paused: false,
    failure_policy: 'stop_branch',
    decide_for_me: false,
    budget_credits: 4000,
    budget_usd: 20,
    caps: { plan: [{ dept: 'pulse' }] },
    stop_reason: '',
  },
  nodes: [
    { id: 'nd_000000000001', project_id: PID, role: 'planner', state: 'done' },
    { id: 'nd_000000000002', project_id: PID, role: 'worker', title: 'Read Gmail', state: 'done', calls: 6, usd: 0.82, minutes: 3.4, depends_on: [] },
    { id: 'nd_000000000003', project_id: PID, role: 'worker', title: 'Build the digest', state: 'running', calls: 9, usd: 1.41, minutes: 5.1, depends_on: ['nd_000000000002'] },
  ],
  edges: [{ from: 'nd_000000000002', to: 'nd_000000000003', kind: 'depends_on' }],
  caps: { plan: [{ dept: 'pulse' }] },
  spend: { calls: 15, usd: 2.23, unpriced: 0 },
  approvals: [],
  cards: [
    { type: 'node_approval', project_id: PID, approval_id: 'ap_0000000000a1', kind: 'tier', tier: 3, node_id: 'nd_000000000003', question: 'Send it on Slack asks to use the Slack app. Allow it?', options: ['allow_once', 'allow_project', 'deny'], expires_at: '2026-11-03T09:00:00Z' },
  ],
  system_cards: [],
  questions: [],
  request: 'Read my Gmail and send a short Slack digest.',
  last_message_seq: 0,
}

function answerReads(snap: ProjectSnapshot = SNAP): Answer {
  return (c) => {
    if (c.method === 'GET' && c.url === `/api/projects/${PID}`) return json(200, snap)
    if (c.method === 'GET' && c.url.startsWith(`/api/projects/${PID}/audit`)) return json(200, [])
    if (c.method === 'GET' && c.url.startsWith(`/api/projects/${PID}/messages`)) return json(200, [])
    if (c.method === 'GET' && c.url === '/api/needs-you') return json(200, [])
    if (c.method === 'GET' && c.url.startsWith('/api/chats?node_id=')) return json(200, [])
    return undefined
  }
}

function renderScreen(): void {
  render(
    <MemoryRouter initialEntries={[`/p/${PID}`]}>
      <Routes>
        <Route path="/p/:id" element={<ProjectScreen />} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('ProjectScreen — the served multi-agent project page', () => {
  it('reads the snapshot, audit and messages, and shows the real steps, spend and waiting card', async () => {
    answer = answerReads()
    renderScreen()

    // the step shows in both the graph and the step list
    expect((await screen.findAllByText('Build the digest')).length).toBeGreaterThan(0)
    // the three live reads were all made
    expect(calls.some((c) => c.url === `/api/projects/${PID}`)).toBe(true)
    expect(calls.some((c) => c.url.startsWith(`/api/projects/${PID}/audit`))).toBe(true)
    expect(calls.some((c) => c.url.startsWith(`/api/projects/${PID}/messages`))).toBe(true)
    // the waiting-for-you card, in the owner's words
    expect(screen.getByText('Send it on Slack asks to use the Slack app. Allow it?')).toBeInTheDocument()
    // spend, in credits + about $
    expect(screen.getByText(/about \$2\.23/)).toBeInTheDocument()
    // a per-step "Used" line
    expect(screen.getByText(/6 calls, 3\.4 minutes, about \$0\.82/)).toBeInTheDocument()
  })

  it('answers an approval through its real route, then refetches', async () => {
    answer = answerReads()
    renderScreen()
    await screen.findAllByText('Build the digest')

    fireEvent.click(screen.getByRole('button', { name: 'Allow for this project' }))
    await waitFor(() => {
      expect(
        calls.find((c) => c.method === 'POST' && c.url === `/api/projects/${PID}/approvals/ap_0000000000a1`),
      ).toBeDefined()
    })
    const post = calls.find((c) => c.method === 'POST' && c.url === `/api/projects/${PID}/approvals/ap_0000000000a1`)
    expect(post?.body).toEqual({ decision: 'allow_project' })
  })

  it('Stop everything posts the stop route', async () => {
    answer = answerReads()
    renderScreen()
    await screen.findAllByText('Build the digest')

    fireEvent.click(screen.getByRole('button', { name: 'Stop everything' }))
    await waitFor(() => {
      expect(calls.find((c) => c.method === 'POST' && c.url === `/api/projects/${PID}/stop`)).toBeDefined()
    })
  })

  it('says the project is gone on a 404 — never a sample project', async () => {
    answer = (c) =>
      c.url === `/api/projects/${PID}` ? json(404, { error: { code: 'not_found', message: 'that project' } }) : json(200, [])
    renderScreen()
    expect(await screen.findByText('No such project')).toBeInTheDocument()
    expect(screen.queryByText('Build the digest')).not.toBeInTheDocument()
  })
})
