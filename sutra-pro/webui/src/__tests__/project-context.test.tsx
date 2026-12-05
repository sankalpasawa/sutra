import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { GeneralView } from '../screens/project/GeneralView'
import type { ProjectDetail } from '../api/types'
import type { ProjectSnapshot } from '../api/project'

// The served app's path (LIVE), with fetch stubbed: every call is answered here and recorded. No server is reached.
vi.mock('../api/config', async (importOriginal) => ({ ...(await importOriginal<typeof import('../api/config')>()), LIVE: true }))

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
    return Promise.resolve(answer(call) ?? json(500, { error: { code: 'internal', message: 'unexpected call in the test' } }))
  })
})
afterEach(() => vi.unstubAllGlobals())

const DETAIL: ProjectDetail = {
  id: 'prj_abc123',
  name: 'Pulse',
  breadcrumb: 'Pulse',
  type: 'agent',
  status: 'Building',
  statusTone: 'building',
  partsDone: 0,
  partsTotal: 0,
  spent: 0,
  budget: 0,
  agents: [],
  files: [],
  doc: { id: 'request', title: 'Your request', version: '', byline: 'What you asked for.', sections: [] },
  work: [],
  chat: { who: 'Identity', blurb: '', messages: [], log: [] },
}

/** The project's snapshot as this test's GeneralView sees it: no step yet, so the agent strip
 *  draws nothing and these cases stay about the files-and-memory bar. */
const SNAP: ProjectSnapshot = {
  project: { id: 'prj_abc123', title: 'Pulse', status: 'running', paused: false },
  nodes: [],
  edges: [],
  caps: { plan: [{ ref: 'a1', dept: 'pulse' }] },
  spend: {},
  approvals: [],
  cards: [],
  system_cards: [],
  questions: [],
  request: '',
  last_message_seq: 0,
}

const FILES = {
  files: [{ id: 'pf_000000000001', name: 'brief.md', kind: 'text', size: 2048, chars: 1860, enabled: true, added_at: '2026-11-02T10:00:00Z', reference_only: false }],
  totals: { files: 1, bytes: 2048, chars: 1860 },
  mode: 'whole',
  limits: { max_files: 50, max_bytes: 20971520, max_chars: 400000, instructions_chars: 4000, memory_entries: 30, entry_chars: 300, whole_chars: 50000, chat_block_chars: 1, run_block_chars: 1, attached_chars: 1 },
}
const INSTR = { text: 'Keep it plain.', rev: 'abc123', updated_at: null, max_chars: 4000 }
const MEM = { enabled: true, entries: [{ n: 1, text: 'British English.', source: 'owner', at: '2026-11-01T09:00:00Z', ref: '', on: true }], rev: 'memrev01', max_entries: 30, entry_chars: 300 }
const CTX = { off: false, mode: 'whole', sig: 's', chat_stable: 'Project: Pulse', chat_context: '', run_block: 'Run', parts: [], files_used: ['brief.md'], files_total: 1, memory_on: true, sizes: { chat_stable: 14, chat_context: 0, run_block: 3 } }

function answerAll(): Answer {
  return (c) => {
    if (c.url === '/api/projects/prj_abc123') return json(200, { caps: { plan: [{ ref: 'a1', dept: 'pulse' }] } })
    if (c.url === '/api/teams/pulse/files' && c.method === 'GET') return json(200, FILES)
    if (c.url === '/api/teams/pulse/instructions' && c.method === 'GET') return json(200, INSTR)
    if (c.url === '/api/teams/pulse/memory' && c.method === 'GET') return json(200, MEM)
    if (c.url.startsWith('/api/teams/pulse/context')) return json(200, CTX)
    if (c.url === '/api/teams/pulse/files/pf_000000000001' && c.method === 'PATCH') return json(200, { ...FILES.files[0], enabled: false })
    return undefined
  }
}

describe('GeneralView — project files & memory in the served app', () => {
  it('resolves the team from the run snapshot, then reads the four context routes', async () => {
    answer = answerAll()
    render(<GeneralView detail={DETAIL} snapshot={SNAP} />)

    expect(await screen.findByText('1 file · memory on')).toBeInTheDocument()
    // the dept is resolved from the run before any team route is read
    expect(calls[0].url).toBe('/api/projects/prj_abc123')
    const teamReads = calls.filter((c) => c.method === 'GET' && c.url.startsWith('/api/teams/pulse/')).map((c) => c.url.split('?')[0])
    expect(new Set(teamReads)).toEqual(
      new Set(['/api/teams/pulse/files', '/api/teams/pulse/instructions', '/api/teams/pulse/memory', '/api/teams/pulse/context']),
    )
    // nothing is addressed to the prj_ id as a team (that would 404)
    expect(calls.some((c) => c.url.startsWith('/api/teams/prj_'))).toBe(false)
  })

  it('opens the panel and a file toggle PATCHes the real route with the new value', async () => {
    answer = answerAll()
    render(<GeneralView detail={DETAIL} snapshot={SNAP} />)
    await screen.findByText('1 file · memory on')

    fireEvent.click(screen.getByRole('button', { name: /Project files & memory/ }))
    expect(await screen.findByRole('dialog', { name: 'Project files and memory' })).toBeInTheDocument()
    expect(screen.getByText('brief.md')).toBeInTheDocument()
    expect(screen.getByText('Keep it plain.')).toBeInTheDocument()
    expect(screen.getByText('British English.')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('switch', { name: 'Use brief.md in this project' }))
    await waitFor(() => {
      expect(calls.find((c) => c.method === 'PATCH' && c.url === '/api/teams/pulse/files/pf_000000000001')).toBeDefined()
    })
    const patch = calls.find((c) => c.method === 'PATCH' && c.url === '/api/teams/pulse/files/pf_000000000001')
    expect(patch?.body).toEqual({ enabled: false })
  })

  it('shows an honest error (never sample data) when the context cannot be read', async () => {
    answer = (c) =>
      c.url === '/api/projects/prj_abc123'
        ? json(200, { caps: { plan: [{ dept: 'pulse' }] } })
        : json(503, { error: { code: 'unavailable', message: 'The project store is busy.' } })
    render(<GeneralView detail={DETAIL} snapshot={SNAP} />)

    expect(await screen.findByText('The project’s files and memory couldn’t be read')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Project files & memory/ }))
    expect(await screen.findByText('The project store is busy.')).toBeInTheDocument()
    // no files/memory were invented
    expect(screen.queryByText('brief.md')).not.toBeInTheDocument()
  })
})
