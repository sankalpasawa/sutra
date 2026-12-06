import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { ProjectScreen } from '../screens/ProjectScreen'
import type { AuditRow, NodeMessage, ProjectSnapshot } from '../api/project'
import { FIVE, QUIET_STATE } from '../test/stripKit'

/* The served project page (LIVE), fetch and the SSE stream both stubbed: every call is answered
 * here and recorded, nothing reaches a server and nothing starts or advances a run.
 *
 * Covers the two things the page was missing a test for:
 *   - the header's Pause / Continue → POST /api/projects/{id}/pause {resume}
 *     (sutra_app/orchestrator/api/projects.py:211)
 *   - the agent strip above the file tree, built from GET /api/projects/{id}
 *     (api/projects.py:171; the per-node usage is projects.py `_with_usage`, :924) */

interface Call {
  method: string
  url: string
  body: unknown
}
type Answer = (call: Call) => Response | undefined

const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

class FakeEventSource {
  static open: FakeEventSource[] = []
  listeners = new Map<string, Array<(e: Event) => void>>()
  closed = false
  constructor(public url: string) {
    FakeEventSource.open.push(this)
  }
  addEventListener(type: string, handler: (e: Event) => void): void {
    const list = this.listeners.get(type) ?? []
    list.push(handler)
    this.listeners.set(type, list)
  }
  removeEventListener(type: string, handler: (e: Event) => void): void {
    this.listeners.set(type, (this.listeners.get(type) ?? []).filter((h) => h !== handler))
  }
  close(): void {
    this.closed = true
  }
}

let calls: Call[] = []
let answer: Answer = () => undefined

beforeEach(() => {
  calls = []
  FakeEventSource.open = []
  vi.stubGlobal('EventSource', FakeEventSource)
  vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
    const call = { method: init.method ?? 'GET', url, body: init.body ? JSON.parse(String(init.body)) : undefined }
    calls.push(call)
    return Promise.resolve(answer(call) ?? json(500, { error: { code: 'internal', message: 'unexpected call in the test' } }))
  })
})
afterEach(() => vi.unstubAllGlobals())

const PID = 'prj_abc123def456'
const DEPT = 'pulse'

const SNAP: ProjectSnapshot = {
  project: {
    id: PID,
    title: 'Inbox digest agent',
    status: 'running',
    paused: false,
    failure_policy: 'stop_branch',
    decide_for_me: false,
    budget_usd: 20,
    caps: { plan: [{ ref: 'a1', dept: DEPT }] },
    stop_reason: '',
  },
  nodes: [
    { id: 'nd_000000000001', project_id: PID, role: 'planner', state: 'done' },
    {
      id: 'nd_000000000002',
      project_id: PID,
      role: 'worker',
      title: 'Read Gmail',
      state: 'done',
      calls: 6,
      usd: 0.82,
      minutes: 3.4,
      scope: ['digest/'],
    },
    {
      id: 'nd_000000000003',
      project_id: PID,
      role: 'worker',
      title: 'Build the digest',
      state: 'running',
      calls: 9,
      usd: 1.41,
      minutes: 5.1,
      depends_on: ['nd_000000000002'],
    },
  ],
  edges: [],
  caps: { plan: [{ ref: 'a1', dept: DEPT }] },
  spend: { calls: 15, usd: 2.23 },
  approvals: [],
  cards: [],
  system_cards: [],
  questions: [],
  request: 'Read my Gmail and send a short Slack digest.',
  last_message_seq: 0,
}

const AUDIT: AuditRow[] = [{ seq: 1, at: '2026-11-02T09:00:00Z', project_id: PID, action: 'project.created', reason: '' }]
const MESSAGES: NodeMessage[] = []

const FILES = {
  files: [
    { id: 'pf_000000000001', name: 'brief.md', kind: 'text', size: 2048, chars: 1860, enabled: true, added_at: '2026-11-02T10:00:00Z', reference_only: false },
  ],
  totals: { files: 1, bytes: 2048, chars: 1860 },
  mode: 'whole',
  limits: { max_files: 50, max_bytes: 20971520, max_chars: 400000, instructions_chars: 4000, memory_entries: 30, entry_chars: 300, whole_chars: 50000, chat_block_chars: 1, run_block_chars: 1, attached_chars: 1 },
}
const INSTR = { text: 'Keep it plain.', rev: 'rev1', updated_at: null, max_chars: 4000 }
const MEM = { enabled: true, entries: [], rev: 'rev2', max_entries: 30, entry_chars: 300 }
const CTX = {
  off: false,
  mode: 'whole',
  sig: 's',
  chat_stable: 'Project context',
  chat_context: '',
  run_block: '',
  parts: [],
  files_used: ['brief.md'],
  files_total: 1,
  memory_on: true,
  sizes: { chat_stable: 15, chat_context: 0, run_block: 0 },
}

/** The reads the page makes. `snaps` lets a case answer the snapshot differently each time, so a
 *  control's refetch is seen as the page sees it. */
function reads(snaps: ProjectSnapshot[], writes: Answer = () => undefined): Answer {
  let i = 0
  return (c) => {
    const written = writes(c)
    if (written) return written
    if (c.method === 'GET' && c.url === `/api/projects/${PID}`) {
      const snap = snaps[Math.min(i, snaps.length - 1)]
      i += 1
      return json(200, snap)
    }
    if (c.method === 'GET' && c.url.startsWith(`/api/projects/${PID}/audit`)) return json(200, AUDIT)
    if (c.method === 'GET' && c.url.startsWith(`/api/projects/${PID}/messages`)) return json(200, MESSAGES)
    if (c.method === 'GET' && c.url === `/api/teams/${DEPT}/files`) return json(200, FILES)
    if (c.method === 'GET' && c.url === `/api/teams/${DEPT}/instructions`) return json(200, INSTR)
    if (c.method === 'GET' && c.url === `/api/teams/${DEPT}/memory`) return json(200, MEM)
    if (c.method === 'GET' && c.url.startsWith(`/api/teams/${DEPT}/context`)) return json(200, CTX)
    if (c.method === 'GET' && c.url === `/api/teams/${DEPT}/agents`) return json(200, FIVE)
    if (c.method === 'GET' && c.url === `/api/state?dept=${DEPT}&since=0`) return json(200, QUIET_STATE)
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

const posts = (path: string): Call[] => calls.filter((c) => c.method === 'POST' && c.url === path)
const snapshotReads = (): number => calls.filter((c) => c.method === 'GET' && c.url === `/api/projects/${PID}`).length

const PAUSED: ProjectSnapshot = { ...SNAP, project: { ...SNAP.project, paused: true } }
const pauseUrl = `/api/projects/${PID}/pause`

/** The header's own control row. The chat column carries a Pause of its own (project-chat-card.test.tsx), so the header's is asked for by place. */
const header = async () =>
  within(
    await waitFor(() => {
      const row = document.querySelector<HTMLElement>('.ph-controls')
      if (!row) throw new Error('the header has no control row yet')
      return row
    }),
  )

describe('the header’s Pause / Continue', () => {
  it('Pause posts {resume: false} to the project’s pause route, then reads the project again', async () => {
    answer = reads([SNAP, PAUSED], (c) =>
      c.method === 'POST' && c.url === pauseUrl ? json(200, PAUSED.project) : undefined,
    )
    renderScreen()

    const button = await (await header()).findByRole('button', { name: 'Pause' })
    const before = snapshotReads()
    fireEvent.click(button)

    await waitFor(() => expect(posts(pauseUrl)).toHaveLength(1))
    expect(posts(pauseUrl)[0]).toEqual({ method: 'POST', url: pauseUrl, body: { resume: false } })
    // the write is followed by a re-read, and the page now says the project is paused
    await waitFor(() => expect(snapshotReads()).toBeGreaterThan(before))
    expect(await (await header()).findByRole('button', { name: 'Continue' })).toBeInTheDocument()
    expect(await screen.findByText(/\(paused\)/)).toBeInTheDocument()
  })

  it('a paused project offers Continue, which posts {resume: true}', async () => {
    answer = reads([PAUSED, SNAP], (c) =>
      c.method === 'POST' && c.url === pauseUrl ? json(200, SNAP.project) : undefined,
    )
    renderScreen()

    fireEvent.click(await (await header()).findByRole('button', { name: 'Continue' }))

    await waitFor(() => expect(posts(pauseUrl)).toHaveLength(1))
    expect(posts(pauseUrl)[0]).toEqual({ method: 'POST', url: pauseUrl, body: { resume: true } })
    expect(await (await header()).findByRole('button', { name: 'Pause' })).toBeInTheDocument()
  })

  it('says the server’s own words when the pause is refused, and the button comes back', async () => {
    answer = reads([SNAP], (c) =>
      c.method === 'POST' && c.url === pauseUrl
        ? json(409, { error: { code: 'conflict', message: 'that project is already over', details: {} } })
        : undefined,
    )
    renderScreen()
    fireEvent.click(await (await header()).findByRole('button', { name: 'Pause' }))

    expect(await screen.findByText('that project is already over')).toBeInTheDocument()
    expect((await header()).getByRole('button', { name: 'Pause' })).toBeEnabled()
  })

  it('a project that is over offers no Pause at all', async () => {
    answer = reads([{ ...SNAP, project: { ...SNAP.project, status: 'done', paused: false } }])
    renderScreen()
    await screen.findByRole('button', { name: 'Save as a recipe' })
    expect(screen.queryByRole('button', { name: 'Pause' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Continue' })).toBeNull()
    expect(posts(pauseUrl)).toHaveLength(0)
  })
})

describe('the agent strip on the Files tab', () => {
  it('shows the project’s real agents, their real state and their real usage', async () => {
    answer = reads([SNAP])
    renderScreen()
    await screen.findAllByText('Build the digest')
    const agentReads = (): number => calls.filter((c) => c.url.includes('/agents')).length
    await waitFor(() => expect(agentReads()).toBe(1)) // The work tab's own strip of the five
    fireEvent.click(screen.getByRole('tab', { name: 'Files' }))

    // closed on arrival, like every dropdown: the cards are not in the page until it is opened
    expect(screen.queryByRole('group', { name: 'The agents on this project' })).toBeNull()
    fireEvent.click(await screen.findByRole('button', { name: /The agents of each step/ }))
    const strip = await screen.findByRole('group', { name: 'The agents on this project' })
    // one card per agent of GET /api/projects/{id} — the planner is not one
    expect(strip.querySelectorAll('.agent-card')).toHaveLength(2)
    expect(strip.querySelector('[data-node="nd_000000000001"]')).toBeNull()

    const read = strip.querySelector('[data-node="nd_000000000002"]') as HTMLElement
    expect(within(read).getByText('Read Gmail')).toBeInTheDocument()
    expect(within(read).getByText('Done')).toBeInTheDocument()
    expect(within(read).getByText('May change: digest/')).toBeInTheDocument()
    expect(within(read).getByText('Used: 6 calls, 3.4 minutes, about $0.82')).toBeInTheDocument()

    const build = strip.querySelector('[data-node="nd_000000000003"]') as HTMLElement
    expect(within(build).getByText('Build the digest')).toBeInTheDocument()
    expect(within(build).getByText('Working')).toBeInTheDocument()
    expect(within(build).getByText('Used: 9 calls, 5.1 minutes, about $1.41')).toBeInTheDocument()

    // the cards are fed by the snapshot alone: opening them asked for no agent list
    expect(agentReads()).toBe(1)
  })

  it('shows no card while the plan has no step yet', async () => {
    answer = reads([{ ...SNAP, nodes: [SNAP.nodes[0]] }])
    renderScreen()
    await screen.findByRole('tab', { name: 'Files' })
    fireEvent.click(screen.getByRole('tab', { name: 'Files' }))

    expect(await screen.findByRole('button', { name: 'Open brief.md' })).toBeInTheDocument()
    expect(screen.queryByRole('group', { name: 'The agents on this project' })).toBeNull()
  })
})
