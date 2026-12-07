import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { NewProjectScreen } from '../screens/NewProjectScreen'
import { chooseOwnFolder } from '../test/newProjectDriver'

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
afterEach(() => {
  vi.unstubAllGlobals()
})

function fill(name: string, brief = ''): void {
  render(
    <MemoryRouter>
      <NewProjectScreen />
    </MemoryRouter>,
  )
  fireEvent.change(screen.getByRole('textbox', { name: 'Project name' }), { target: { value: name } })
  if (brief) fireEvent.change(screen.getByRole('textbox', { name: 'What should we make first?' }), { target: { value: brief } })
}

const MADE = { team: { id: 'pulse', name: 'Pulse', purpose: '', node_status: 'idle', functions: [] }, folder: '~/Documents/Sutra Pro/Pulse', access: 'edit' }

/** D516: the Budget chip reads its default from the engine settings once a brief is written (a read, no quota). */
const BUDGET_READ = '/api/engine/settings'
const chipDefault = (c: Call): Response | undefined =>
  c.method === 'GET' && c.url.startsWith(BUDGET_READ) ? json(200, { output_types: [], effective: { usd_budget: 20 } }) : undefined
/** The calls that are the page's own work: the chip's default read is not one of them. */
const writes = (): Call[] => calls.filter((c) => !c.url.startsWith(BUDGET_READ))

describe('NewProjectScreen in the served app', () => {
  it('shows a refusal under the field it names and sends nothing more', async () => {
    answer = (c) =>
      c.url === '/api/teams'
        ? json(409, { error: { code: 'name_taken', message: 'A project called Pulse already exists', details: { field: 'name' } } })
        : chipDefault(c)
    fill('Pulse', 'A landing page')
    fireEvent.click(screen.getByRole('button', { name: 'Create and start' }))

    expect(await screen.findByText('A project called Pulse already exists')).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Project name' })).toHaveAttribute('aria-invalid', 'true')
    expect(writes().map((c) => `${c.method} ${c.url}`)).toEqual(['POST /api/teams'])

    fireEvent.change(screen.getByRole('textbox', { name: 'Project name' }), { target: { value: 'Pulse two' } })
    expect(screen.queryByText('A project called Pulse already exists')).not.toBeInTheDocument()
  })

  it('makes the project, adds its files, sends the first request with the default budget, then finds the project', async () => {
    answer = (c) => {
      if (c.url === '/api/teams') return json(201, MADE)
      if (c.url === '/api/teams/pulse/files') return json(201, { id: 'pf_0123456789ab', name: 'brief.md', kind: 'text', size: 7, chars: 7, enabled: true })
      if (c.method === 'POST' && c.url === '/api/projects') return json(202, { message_id: 4, turn: 'started', duplicate: false, client_id: (c.body as { client_id: string }).client_id })
      if (c.method === 'GET' && c.url.startsWith('/api/projects?client_id=')) return json(200, [{ id: 'prj_9', title: 'Landing page', status: 'planning' }])
      if (c.method === 'GET' && c.url === '/api/chats/cs_org/messages?after=3&limit=200') return json(200, { messages: [], next_after: 3 })
      return chipDefault(c)
    }
    const { container } = render(
      <MemoryRouter>
        <NewProjectScreen />
      </MemoryRouter>,
    )
    fireEvent.change(screen.getByRole('textbox', { name: 'Project name' }), { target: { value: '  Pulse  ' } })
    fireEvent.change(screen.getByRole('textbox', { name: 'What should we make first?' }), { target: { value: 'A landing page' } })
    fireEvent.change(container.querySelector('input[type="file"]') as HTMLInputElement, { target: { files: [new File(['# Brief'], 'brief.md')] } })
    fireEvent.click(screen.getByRole('button', { name: 'Create and start' }))

    expect(await screen.findByRole('button', { name: 'Open the project' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Pulse', level: 1 })).toBeInTheDocument()
    expect(screen.getByText('~/Documents/Sutra Pro/Pulse')).toBeInTheDocument()
    expect(screen.getByText('1 added')).toBeInTheDocument()
    expect(await screen.findByText('Got it. A plan for Pulse is being drafted. The project is in the sidebar.')).toBeInTheDocument()

    const sent = writes()
    expect(sent.map((c) => `${c.method} ${c.url.split('?')[0]}`)).toEqual([
      'POST /api/teams',
      'POST /api/teams/pulse/files',
      'POST /api/projects',
      'GET /api/projects',
      'GET /api/chats/cs_org/messages', // the owner's line of the request, read to learn whether its plan could be made
    ])
    expect(sent[0].body).toEqual({ name: 'Pulse' })
    expect(sent[1].body).toEqual({ name: 'brief.md', content_b64: btoa('# Brief') })
    const start = sent[2].body as { client_id: string; text: string; team_id: string }
    // no budget of either kind: credits are never asked for (D423) and the chip was left on the default (D516); the request names the team POST /api/teams made
    expect(start).toEqual({ client_id: start.client_id, text: 'A landing page', team_id: 'pulse' })
    expect(start).not.toHaveProperty('usd_budget')
    expect(start.client_id).toMatch(/^[A-Za-z0-9_-]{8,64}$/)
    expect(sent[3].url).toBe(`/api/projects?client_id=${start.client_id}`)
  })

  /* ---------------- the dollar budget on the first request (D516, D423) ---------------- */

  it('draws the Budget chip only once there is a first request to spend on', async () => {
    answer = chipDefault
    fill('Pulse')
    expect(screen.queryByRole('button', { name: /budget/i })).not.toBeInTheDocument()
    fireEvent.change(screen.getByRole('textbox', { name: 'What should we make first?' }), { target: { value: 'A landing page' } })
    expect(await screen.findByRole('button', { name: '$20 budget, default, API price' })).toBeInTheDocument()
  })

  it('puts the owner’s dollars on POST /api/projects as usd_budget, and nothing else changes', async () => {
    answer = (c) => {
      if (c.url === '/api/teams') return json(201, MADE)
      if (c.method === 'POST' && c.url === '/api/projects') return json(202, { message_id: 7, turn: 'started', duplicate: false })
      if (c.method === 'GET') return json(200, [])
      return chipDefault(c)
    }
    fill('Pulse', 'A landing page')
    fireEvent.click(await screen.findByRole('button', { name: '$20 budget, default, API price' }))
    fireEvent.click(screen.getByRole('button', { name: 'Custom' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Another amount, in dollars' }), { target: { value: '12.50' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create and start' }))

    expect(await screen.findByText(/A plan for Pulse is being drafted\./)).toBeInTheDocument()
    const start = writes().find((c) => c.method === 'POST' && c.url === '/api/projects')
    const body = start?.body as { client_id: string; text: string; team_id: string; usd_budget?: number }
    expect(body).toEqual({ client_id: body.client_id, text: 'A landing page', team_id: 'pulse', usd_budget: 12.5 })
  })

  it('sends no dollars when the owner picks the default back', async () => {
    answer = (c) => {
      if (c.url === '/api/teams') return json(201, MADE)
      if (c.method === 'POST' && c.url === '/api/projects') return json(202, { message_id: 8, turn: 'started', duplicate: false })
      if (c.method === 'GET') return json(200, [])
      return chipDefault(c)
    }
    fill('Pulse', 'A landing page')
    fireEvent.click(await screen.findByRole('button', { name: '$20 budget, default, API price' }))
    fireEvent.click(screen.getByRole('button', { name: 'Custom' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Another amount, in dollars' }), { target: { value: '40' } })
    // the middle preset IS the default, so choosing it drops the amount again
    fireEvent.click(screen.getByRole('button', { name: /^\$20/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Create and start' }))

    expect(await screen.findByText(/A plan for Pulse is being drafted\./)).toBeInTheDocument()
    expect(writes().find((c) => c.method === 'POST' && c.url === '/api/projects')?.body).not.toHaveProperty('usd_budget')
  })

  it('makes a project with no first request without starting anything', async () => {
    answer = (c) => (c.url === '/api/teams' ? json(201, { ...MADE, folder: '~/work/pulse', access: 'read' }) : undefined)
    fill('Pulse')
    chooseOwnFolder()
    fireEvent.change(screen.getByRole('textbox', { name: 'Source folder path' }), { target: { value: '~/work/pulse' } })
    fireEvent.click(screen.getByRole('button', { name: 'Use folder' }))
    fireEvent.click(screen.getByRole('button', { name: 'Read only' }))
    fireEvent.click(screen.getByRole('button', { name: 'Create project' }))

    expect(await screen.findByText('Project made')).toBeInTheDocument()
    expect(screen.getByText('Read only')).toBeInTheDocument()
    expect(calls).toEqual([{ method: 'POST', url: '/api/teams', body: { name: 'Pulse', folder: '~/work/pulse', access: 'read' } }])
    expect(screen.queryByText(/first request/)).not.toBeInTheDocument()
  })

  it('holds the first request when a file could not be added, until the owner sends it', async () => {
    answer = (c) => {
      if (c.url === '/api/teams') return json(201, MADE)
      // a kind the box lets through (.docx), refused by the store for its bytes (attachments.py:141-142)
      if (c.url === '/api/teams/pulse/files')
        return json(422, { error: { code: 'validation', message: 'notes.docx could not be read as a Word file', details: {} } })
      if (c.method === 'POST' && c.url === '/api/projects') return json(202, { message_id: 5, turn: 'queued', duplicate: false })
      if (c.method === 'GET') return json(200, [])
      return undefined
    }
    const { container } = render(
      <MemoryRouter>
        <NewProjectScreen />
      </MemoryRouter>,
    )
    fireEvent.change(screen.getByRole('textbox', { name: 'Project name' }), { target: { value: 'Pulse' } })
    fireEvent.change(screen.getByRole('textbox', { name: 'What should we make first?' }), { target: { value: 'A landing page' } })
    fireEvent.change(container.querySelector('input[type="file"]') as HTMLInputElement, { target: { files: [new File(['a,b'], 'notes.docx')] } })
    fireEvent.click(screen.getByRole('button', { name: 'Create and start' }))

    expect(await screen.findByRole('button', { name: 'Send it anyway' })).toBeInTheDocument()
    expect(screen.getByText('notes.docx could not be read as a Word file')).toBeInTheDocument()
    expect(calls.some((c) => c.url === '/api/projects')).toBe(false)

    fireEvent.click(screen.getByRole('button', { name: 'Send it anyway' }))
    expect(await screen.findByText(/It is queued behind another request\./)).toBeInTheDocument()
    expect(calls.filter((c) => c.method === 'POST' && c.url === '/api/projects')).toHaveLength(1)
  })

  it('says why the first request was not sent, and tries again with the same client_id', async () => {
    let starts = 0
    answer = (c) => {
      if (c.url === '/api/teams') return json(201, MADE)
      if (c.method === 'POST' && c.url === '/api/projects') {
        starts += 1
        return starts === 1
          ? json(503, { error: { code: 'provider_unavailable', message: 'No provider is ready. Sign in to one in Settings.', details: {} } })
          : json(200, { duplicate: true, message_id: 6 })
      }
      if (c.method === 'GET') return json(200, [])
      return undefined
    }
    fill('Pulse', 'A landing page')
    fireEvent.click(screen.getByRole('button', { name: 'Create and start' }))

    expect(await screen.findByText('Your first request could not be sent: No provider is ready. Sign in to one in Settings.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText(/A plan for Pulse is being drafted\./)).toBeInTheDocument()

    const sent = calls.filter((c) => c.method === 'POST' && c.url === '/api/projects').map((c) => (c.body as { client_id: string }).client_id)
    expect(sent).toHaveLength(2)
    expect(sent[0]).toBe(sent[1])
  })

  /* ---------------- a kind the store will not take never reaches it ---------------- */

  it('refuses a file by its kind before anything is created, and makes the project without it', async () => {
    answer = (c) => {
      if (c.url === '/api/teams') return json(201, MADE)
      if (c.url === '/api/teams/pulse/files') return json(201, { id: 'pf_0123456789ab', name: 'brief.md', kind: 'text', size: 7, chars: 7, enabled: true })
      return chipDefault(c)
    }
    const { container } = render(
      <MemoryRouter>
        <NewProjectScreen />
      </MemoryRouter>,
    )
    fireEvent.change(screen.getByRole('textbox', { name: 'Project name' }), { target: { value: 'Pulse' } })
    fireEvent.change(container.querySelector('input[type="file"]') as HTMLInputElement, {
      target: { files: [new File(['a,b'], 'sheet.xlsx'), new File(['# Brief'], 'brief.md')] },
    })

    // said before Create, with nothing asked of the server yet
    expect(
      screen.getByText(
        'Not added: sheet.xlsx. Excel and PowerPoint files cannot be attached. Save it as CSV or PDF, or paste the text.',
      ),
    ).toBeInTheDocument()
    expect(writes()).toEqual([])

    fireEvent.click(screen.getByRole('button', { name: 'Create project' }))
    expect(await screen.findByText('Project made')).toBeInTheDocument()

    const sent = writes()
    expect(sent.map((c) => `${c.method} ${c.url}`)).toEqual(['POST /api/teams', 'POST /api/teams/pulse/files'])
    expect(sent[1].body).toEqual({ name: 'brief.md', content_b64: btoa('# Brief') })
    expect(screen.getByText('1 added')).toBeInTheDocument()
  })

  /* ---------------- what the box says while it works (STEP_WORDS) ---------------- */

  it('names the step it is on while it works: the project, the files, the request', async () => {
    const waiting: Array<(r: Response) => void> = []
    vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
      const call = { method: init.method ?? 'GET', url, body: init.body ? JSON.parse(String(init.body)) : undefined }
      calls.push(call)
      if (call.method !== 'POST') return Promise.resolve(chipDefault(call) ?? json(200, []))
      return new Promise<Response>((done) => waiting.push(done)) // each write waits for this test
    })
    const { container } = render(
      <MemoryRouter>
        <NewProjectScreen />
      </MemoryRouter>,
    )
    fireEvent.change(screen.getByRole('textbox', { name: 'Project name' }), { target: { value: 'Pulse' } })
    fireEvent.change(screen.getByRole('textbox', { name: 'What should we make first?' }), { target: { value: 'A landing page' } })
    fireEvent.change(container.querySelector('input[type="file"]') as HTMLInputElement, { target: { files: [new File(['# Brief'], 'brief.md')] } })
    fireEvent.click(screen.getByRole('button', { name: 'Create and start' }))

    // the box reads the file and checks its kind before it posts, so each write lands a tick
    // after its words appear: wait for the call itself, then answer it.
    const answer = async (i: number, res: Response): Promise<void> => {
      await waitFor(() => expect(waiting.length).toBeGreaterThan(i))
      waiting[i](res)
    }
    expect(await screen.findByRole('button', { name: 'Making the project…' })).toBeInTheDocument()
    await answer(0, json(201, MADE))
    expect(await screen.findByRole('button', { name: 'Adding files…' })).toBeInTheDocument()
    await answer(1, json(201, { id: 'pf_0123456789ab', name: 'brief.md', kind: 'text', size: 7, chars: 7, enabled: true }))
    expect(await screen.findByRole('button', { name: 'Sending your request…' })).toBeInTheDocument()
    await answer(2, json(202, { message_id: 9, turn: 'started', duplicate: false }))
    expect(await screen.findByText(/A plan for Pulse is being drafted\./)).toBeInTheDocument()
  })

  /* ---------------- the made project can always be opened ---------------- */

  it('opens the project after a file could not be added, before the first request is sent', async () => {
    answer = (c) => {
      if (c.url === '/api/teams') return json(201, MADE)
      if (c.url === '/api/teams/pulse/files') return json(422, { error: { code: 'validation', message: 'notes.docx could not be read as a Word file', details: {} } })
      return chipDefault(c)
    }
    const { container } = render(
      <MemoryRouter initialEntries={['/new']}>
        <Routes>
          <Route path="/new" element={<NewProjectScreen />} />
          <Route path="/team/:id" element={<p>The team page</p>} />
          <Route path="/agent-org" element={<p>Agent Org</p>} />
        </Routes>
      </MemoryRouter>,
    )
    fireEvent.change(screen.getByRole('textbox', { name: 'Project name' }), { target: { value: 'Pulse' } })
    fireEvent.change(screen.getByRole('textbox', { name: 'What should we make first?' }), { target: { value: 'A landing page' } })
    fireEvent.change(container.querySelector('input[type="file"]') as HTMLInputElement, { target: { files: [new File(['a,b'], 'notes.docx')] } })
    fireEvent.click(screen.getByRole('button', { name: 'Create and start' }))

    expect(await screen.findByRole('button', { name: 'Send it anyway' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Open the project' }))
    expect(screen.getByText('The team page')).toBeInTheDocument() // the team's own page, not a generic one
    expect(screen.queryByText('Agent Org')).not.toBeInTheDocument()
    expect(calls.some((c) => c.url === '/api/projects')).toBe(false) // nothing was started on the way out
  })
})
