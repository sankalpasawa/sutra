/** New project: what the confirmation says after Create (N07-CONFIRM, deck 07/08/09).
 *
 *  It echoes the request as written, says a plan is being drafted, and then only what THIS project's settings say
 *  (GET /api/engine/settings?dept=<id>, read once the first request has gone). D452: a planned real run goes without approval,
 *  so no variant says "nothing runs until you say yes". Served path, `fetch` answered by exact `METHOD /path?query` keys.
 */
import { render, screen, fireEvent, within, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { NewProjectScreen } from '../screens/NewProjectScreen'
import { routeFetch, errorEnvelope, type Harness, type RouteTable } from '../test/liveHarness'

const CLIENT_ID = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'
const MADE = { team: { id: 'pulse', name: 'Pulse', purpose: '', node_status: 'idle', functions: [] }, folder: '~/Documents/Sutra Pro/Pulse', access: 'edit' }
const SETTINGS = 'GET /api/engine/settings?dept=pulse'

let net: Harness

function table(settings: unknown, extra: RouteTable = {}): RouteTable {
  return {
    'GET /api/engine/settings': { output_types: [], effective: { usd_budget: 20 } }, // the Budget chip's default
    'POST /api/teams': MADE,
    'POST /api/projects': { message_id: 4, turn: 'started', duplicate: false, client_id: CLIENT_ID },
    [`GET /api/projects?client_id=${CLIENT_ID}`]: [],
    // the owner's line of the request (message 4) and what follows it: the page asks whether the plan could be made
    'GET /api/chats/cs_org/messages?after=3&limit=200': { messages: [], next_after: 3 },
    [SETTINGS]: settings as RouteTable[string],
    ...extra,
  }
}

function open(): void {
  render(
    <MemoryRouter>
      <NewProjectScreen />
    </MemoryRouter>,
  )
}

const nameBox = (): HTMLElement => screen.getByRole('textbox', { name: 'Project name' })
const briefBox = (): HTMLElement => screen.getByRole('textbox', { name: 'What should we make first?' })

async function createWith(brief: string): Promise<void> {
  open()
  fireEvent.change(nameBox(), { target: { value: 'Pulse' } })
  if (brief) fireEvent.change(briefBox(), { target: { value: brief } })
  fireEvent.click(screen.getByRole('button', { name: brief ? 'Create and start' : 'Create project' }))
  expect(await screen.findByText('Project made')).toBeInTheDocument()
}

const promises = (): string[] =>
  within(screen.getByRole('list', { name: 'What Sutra does on its own for Pulse' }))
    .getAllByRole('listitem')
    .map((li) => li.textContent ?? '')

beforeEach(() => {
  vi.spyOn(crypto, 'randomUUID').mockReturnValue(CLIENT_ID)
})
afterEach(() => {
  const stray = net.unmatched()
  net.restore()
  vi.restoreAllMocks()
  expect(stray).toEqual([])
  // whatever the settings were, no confirmation ever promises an approval the code does not enforce (D452)
  expect(document.body.textContent ?? '').not.toMatch(/nothing runs until|until you say yes|before anything runs/i)
})

describe('the confirmation after a first request', () => {
  it('echoes the request as written, says a plan is being drafted, and states the project’s own settings (dry-run, the team asks)', async () => {
    net = routeFetch(table({ effective: { usd_budget: 20, send_mode: 'dry-run', decide_for_me: false } }))
    await createWith('  A landing page for the cafe  ')

    const echo = screen.getByText('Your request').closest('figure') as HTMLElement
    expect(echo.querySelector('blockquote')).toHaveTextContent(/^A landing page for the cafe$/)
    expect(await screen.findByText('Got it. A plan for Pulse is being drafted. The project shows in the sidebar when its plan is made.')).toBeInTheDocument()
    await waitFor(() => expect(promises()).toHaveLength(3))
    expect(promises()).toEqual([
      'A run stays inside $20 (API price) and asks you before it goes over.',
      'When the team needs a decision or hits a limit, it asks you in Attention and waits.',
      'Emails Sutra writes are drafts: nothing is sent. A program a team builds asks you before it sends anything.',
    ])
    expect(net.calls().filter((c) => c.url.startsWith('/api/engine/settings?'))).toEqual([{ method: 'GET', url: '/api/engine/settings?dept=pulse' }])
  })

  it('live email and Decide for me on: says so, in the settings’ own words', async () => {
    net = routeFetch(table({ effective: { usd_budget: 35, send_mode: 'live', decide_for_me: true } }))
    await createWith('A landing page')
    await waitFor(() => expect(promises()).toHaveLength(3))
    expect(promises()).toEqual([
      'A run stays inside $35 (API price) and asks you before it goes over.',
      'Decide for me is on for this team: it answers its own questions with the suggested option.',
      'Emails a team writes are sent for real, because the locked setting send_mode is live.',
    ])
  })

  it('mock email: not a draft claim', async () => {
    net = routeFetch(table({ effective: { usd_budget: 20, send_mode: 'mock', decide_for_me: false } }))
    await createWith('A landing page')
    await waitFor(() => expect(promises()).toHaveLength(3))
    expect(promises()[2]).toBe('Emails a team writes are not sent: send_mode is mock, which only records them.')
  })

  it('the dollars the owner set on the Budget chip are the ones promised for this request', async () => {
    net = routeFetch(table({ effective: { usd_budget: 20, send_mode: 'dry-run', decide_for_me: false } }))
    open()
    fireEvent.change(nameBox(), { target: { value: 'Pulse' } })
    fireEvent.change(briefBox(), { target: { value: 'A landing page' } })
    fireEvent.click(await screen.findByRole('button', { name: '$20 budget, default, API price' }))
    fireEvent.click(screen.getByRole('button', { name: 'Custom' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Another amount, in dollars' }), { target: { value: '12.50' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create and start' }))

    expect(await screen.findByText('Project made')).toBeInTheDocument()
    await waitFor(() => expect(promises()).toHaveLength(3))
    expect(promises()[0]).toBe('This request may use up to $12.50 (API price) and asks you before it goes over.')
  })

  it('a settings read that fails draws no promise at all, and the rest of the confirmation stands', async () => {
    net = routeFetch(table(() => errorEnvelope(500, 'internal', 'boom')))
    await createWith('A landing page')
    expect(await screen.findByText(/A plan for Pulse is being drafted\./)).toBeInTheDocument()
    await waitFor(() => expect(net.calls().some((c) => c.url === '/api/engine/settings?dept=pulse')).toBe(true))
    expect(screen.queryByRole('list', { name: /What Sutra does on its own/ })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Open the project' })).toBeInTheDocument()
  })

  it('a settings body with none of the three settings draws no promise either', async () => {
    net = routeFetch(table({ effective: {} }))
    await createWith('A landing page')
    await waitFor(() => expect(net.calls().some((c) => c.url === '/api/engine/settings?dept=pulse')).toBe(true))
    expect(screen.queryByRole('list', { name: /What Sutra does on its own/ })).not.toBeInTheDocument()
  })

  it('a project made with no request has no plan coming, no echo, and reads no settings', async () => {
    net = routeFetch(table({ effective: { usd_budget: 20, send_mode: 'dry-run', decide_for_me: false } }))
    await createWith('')
    expect(screen.queryByText('Your request')).not.toBeInTheDocument()
    expect(document.body).not.toHaveTextContent(/being drafted/)
    expect(screen.queryByRole('list', { name: /What Sutra does on its own/ })).not.toBeInTheDocument()
    expect(net.calls().map((c) => `${c.method} ${c.url}`)).toEqual(['POST /api/teams'])
  })

  it('a request held back because a file could not be added is not said to be a plan in the making', async () => {
    net = routeFetch(
      table(
        {},
        {
          'POST /api/teams/pulse/files': () => errorEnvelope(422, 'validation', 'notes.docx could not be read as a Word file'),
        },
      ),
    )
    const { container } = render(
      <MemoryRouter>
        <NewProjectScreen />
      </MemoryRouter>,
    )
    fireEvent.change(nameBox(), { target: { value: 'Pulse' } })
    fireEvent.change(briefBox(), { target: { value: 'A landing page' } })
    fireEvent.change(container.querySelector('input[type="file"]') as HTMLInputElement, { target: { files: [new File(['a,b'], 'notes.docx')] } })
    fireEvent.click(screen.getByRole('button', { name: 'Create and start' }))

    expect(await screen.findByText('Your first request has not been sent, because some files could not be added.')).toBeInTheDocument()
    // still echoed, so the owner sees what is waiting to go; nothing says a plan is being drafted, and no setting is read yet
    expect(screen.getByText('Your request').closest('figure')?.querySelector('blockquote')).toHaveTextContent('A landing page')
    expect(document.body).not.toHaveTextContent(/being drafted/)
    expect(net.calls().some((c) => c.url.startsWith('/api/engine/settings?'))).toBe(false)
  })

  it('a long request is clamped in the echo, with the whole text one press away', async () => {
    net = routeFetch(table({ effective: {} }))
    const long = Array.from({ length: 40 }, (_, i) => `Line ${i + 1} of what the cafe needs on its page.`).join('\n')
    await createWith(long)
    const quote = screen.getByText('Your request').closest('figure')?.querySelector('blockquote') as HTMLElement
    expect(quote.querySelector('[data-clamped]')).toHaveAttribute('data-clamped', 'true')
    fireEvent.click(within(quote).getByRole('button', { name: 'Show more' }))
    expect(quote.querySelector('[data-clamped]')).toHaveAttribute('data-clamped', 'false')
    expect(quote).toHaveTextContent('Line 40 of what the cafe needs on its page.')
  })
})
