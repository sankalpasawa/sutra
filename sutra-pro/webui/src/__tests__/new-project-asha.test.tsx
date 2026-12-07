/** New project as a conversation with Asha (N08-ASHA, deck 08).
 *
 *  A script, not a model: nothing is called until Create, and Create sends exactly what the form sends
 *  (POST /api/teams, one POST /api/teams/{id}/files per file, POST /api/projects for a written request).
 *  Served path, `fetch` answered by exact `METHOD /path?query` keys (liveHarness).
 */
import { render, screen, fireEvent, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { NewProjectScreen } from '../screens/NewProjectScreen'
import { setNewProjectStyle } from '../screens/new/newProjectStyle'
import type { NewProjectStyle } from '../screens/new/newProjectStyle'
import { routeFetch, jsonResponse, type Call, type Harness, type RouteTable } from '../test/liveHarness'
import { installMemoryStorage } from '../test/memoryStorage'

const CLIENT_ID = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'
const MADE = { team: { id: 'pulse', name: 'Pulse', purpose: '', node_status: 'idle', functions: [] }, folder: '~/Documents/Sutra Pro/Pulse', access: 'edit' }
const FILE_OK = { id: 'pf_0123456789ab', name: 'brief.md', kind: 'text', size: 7, chars: 7, enabled: true }

let net: Harness
let mem: ReturnType<typeof installMemoryStorage>

function table(extra: RouteTable = {}): RouteTable {
  return {
    'GET /api/engine/settings': { output_types: [], effective: { usd_budget: 20 } },
    'GET /api/engine/settings?dept=pulse': { effective: { usd_budget: 20, send_mode: 'dry-run', decide_for_me: false } },
    'POST /api/teams': MADE,
    'POST /api/teams/pulse/files': FILE_OK,
    'POST /api/projects': { message_id: 4, turn: 'started', duplicate: false, client_id: CLIENT_ID },
    [`GET /api/projects?client_id=${CLIENT_ID}`]: [],
    'GET /api/chats/cs_org/messages?after=3&limit=200': { messages: [], next_after: 3 }, // the owner's line of the request (message 4)
    ...extra,
  }
}

function open(style: NewProjectStyle): ReturnType<typeof render> {
  setNewProjectStyle(style)
  return render(
    <MemoryRouter>
      <NewProjectScreen />
    </MemoryRouter>,
  )
}

beforeEach(() => {
  mem = installMemoryStorage()
  vi.spyOn(crypto, 'randomUUID').mockReturnValue(CLIENT_ID)
  net = routeFetch(table())
})
afterEach(() => {
  const stray = net.unmatched()
  net.restore()
  vi.restoreAllMocks()
  setNewProjectStyle('form')
  mem.restore()
  delete (window as unknown as { sutraDesktop?: unknown }).sutraDesktop
  expect(stray).toEqual([])
})

const writes = (): Call[] => net.calls().filter((c) => c.method !== 'GET')
const say = (label: string, value: string): void => {
  fireEvent.change(screen.getByRole('textbox', { name: label }), { target: { value } })
}
const press = (name: string | RegExp): void => {
  fireEvent.click(screen.getByRole('button', { name }))
}
/** What Asha has said so far, in order (each bubble opens with a screen-reader-only "Asha: "). */
const asha = (): string[] => screen.getAllByText(/^Asha:/).map((el) => (el.parentElement?.textContent ?? '').replace(/^Asha: /, ''))
const card = (): HTMLElement => document.querySelector('.npd-card') as HTMLElement

describe('Asha asks, one question at a time', () => {
  it('opens with her first question and nothing else, and has called nothing', () => {
    open('conversation')
    expect(screen.getByRole('heading', { name: 'What are we making?' })).toBeInTheDocument()
    expect(asha()).toEqual(['Let’s set it up. What should we call the project?'])
    expect(screen.getByRole('textbox', { name: 'Project name' })).toHaveFocus()
    // none of the later questions' controls is there yet
    expect(screen.queryByRole('group', { name: 'Where the work lives' })).not.toBeInTheDocument()
    expect(screen.queryByRole('textbox', { name: 'What should we make first?' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Create/ })).not.toBeInTheDocument()
    expect(net.calls()).toEqual([])
  })

  it('Next stays off until there is a name; the answer becomes the owner’s bubble and the next question opens', () => {
    open('conversation')
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled()
    say('Project name', '   ')
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled()
    say('Project name', '  Pulse   pilot ')
    press('Next')

    expect(asha()).toEqual(['Let’s set it up. What should we call the project?', 'Where should the work live?'])
    expect(screen.getByText('Pulse pilot', { selector: '.npd-bubble-me' })).toBeInTheDocument()
    const where = screen.getByRole('group', { name: 'Where the work lives' })
    expect(within(where).getAllByRole('button')).toHaveLength(2)
    expect(within(where).getByRole('button', { name: /A new folder in Sutra's folder/ })).toHaveTextContent('Made at ~/Documents/Sutra Pro/Pulse pilot')
    expect(net.calls()).toEqual([])
  })

  it('Enter in the name box answers it', () => {
    open('conversation')
    say('Project name', 'Pulse')
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Project name' }), { key: 'Enter' })
    expect(screen.getByRole('group', { name: 'Where the work lives' })).toBeInTheDocument()
  })

  it('Back goes to the question before with the answer kept; Change on an earlier answer edits it', () => {
    open('conversation')
    say('Project name', 'Pulse')
    press('Next')
    press(/A new folder in Sutra's folder/)
    expect(screen.getByRole('textbox', { name: 'What should we make first?' })).toBeInTheDocument()

    press('Back')
    expect(screen.getByRole('group', { name: 'Where the work lives' })).toBeInTheDocument()
    press('Back')
    expect(screen.getByRole('textbox', { name: 'Project name' })).toHaveValue('Pulse')
    expect(screen.queryByRole('button', { name: 'Back' })).not.toBeInTheDocument() // nothing before the first question
    say('Project name', 'Pulse two')
    press('Next')
    press(/A new folder in Sutra's folder/)
    say('What should we make first?', 'A landing page')
    press('Next')

    // from the last card, an answer already given can be changed where it stands
    const changes = screen.getAllByRole('button', { name: /^Change/ })
    expect(changes).toHaveLength(3)
    fireEvent.click(changes[0])
    expect(screen.getByRole('textbox', { name: 'Project name' })).toHaveValue('Pulse two')
    expect(writes()).toEqual([]) // the budget chip's default read is a GET; nothing is written before Create
  })

  it('the last card says what will be made, and nothing is made before Create', () => {
    open('conversation')
    say('Project name', 'Pulse')
    press('Next')
    press(/A new folder in Sutra's folder/)
    say('What should we make first?', 'A landing page')
    press('Next')

    expect(asha().at(-1)).toBe('That is everything I need. Shall I make it?')
    expect(card()).toHaveTextContent('NamePulse')
    expect(card()).toHaveTextContent('Keep the work in~/Documents/Sutra Pro/Pulse')
    expect(card()).toHaveTextContent('First requestA landing page')
    expect(screen.getByRole('button', { name: 'Create and start' })).toBeEnabled()
    expect(net.calls().filter((c) => c.method === 'POST')).toEqual([])
  })

  it('skipping the request makes the card say None yet and offers Create project', () => {
    open('conversation')
    say('Project name', 'Pulse')
    press('Next')
    press(/A new folder in Sutra's folder/)
    press('Skip this')
    expect(card()).toHaveTextContent('First requestNone yet')
    expect(screen.getByRole('button', { name: 'Create project' })).toBeEnabled()
    expect(screen.queryByRole('button', { name: 'Create and start' })).not.toBeInTheDocument()
  })

  it('Cancel leaves the page, as the form’s Cancel does, and nothing is made', () => {
    setNewProjectStyle('conversation')
    render(
      <MemoryRouter initialEntries={['/', '/new']} initialIndex={1}>
        <Routes>
          <Route path="/" element={<p>the page behind the box</p>} />
          <Route path="/new" element={<NewProjectScreen />} />
        </Routes>
      </MemoryRouter>,
    )
    say('Project name', 'Pulse')
    press('Next')
    press('Cancel')
    expect(screen.getByText('the page behind the box')).toBeInTheDocument()
    expect(net.calls()).toEqual([])
  })
})

describe('where the work lives, asked the way the form asks', () => {
  it('in a browser, a folder I already have is a typed path, and the trust question follows', () => {
    open('conversation')
    say('Project name', 'Pulse')
    press('Next')
    press(/A folder I already have/)
    say('Source folder path', '~/work/pulse')
    press('Use folder')

    expect(asha().at(-1)).toBe('Can the team change files in ~/work/pulse?')
    press('Read only')
    expect(screen.getByText('~/work/pulse (Read only)', { selector: '.npd-bubble-me' })).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'What should we make first?' })).toBeInTheDocument()
  })

  it('Cancel on the trust question drops the folder and asks where again', () => {
    open('conversation')
    say('Project name', 'Pulse')
    press('Next')
    press(/A folder I already have/)
    say('Source folder path', '~/work/pulse')
    press('Use folder')
    const trust = screen.getByRole('group', { name: 'What the team may do in the folder' })
    fireEvent.click(within(trust).getByRole('button', { name: 'Cancel' }))
    expect(screen.getByRole('group', { name: 'Where the work lives' })).toBeInTheDocument()
    expect(screen.queryByText(/Can the team change files/)).not.toBeInTheDocument()
  })

  it('in the desktop app, takes the folder from its dialog', async () => {
    const chooseFolder = vi.fn().mockResolvedValue('~/work/from-dialog')
    ;(window as unknown as { sutraDesktop?: unknown }).sutraDesktop = { chooseFolder }
    open('conversation')
    say('Project name', 'Pulse')
    press('Next')
    expect(screen.getByRole('button', { name: /A folder I already have/ })).toHaveTextContent('For work on files that are already on this computer')
    press(/A folder I already have/)
    expect(chooseFolder).toHaveBeenCalledTimes(1)
    expect(await screen.findByText('Can the team change files in ~/work/from-dialog?')).toBeInTheDocument()
    expect(screen.queryByRole('textbox', { name: 'Source folder path' })).not.toBeInTheDocument()
  })
})

/** The writes a run of the form, or of the conversation, ends with. */
async function formRun(): Promise<Call[]> {
  const view = open('form')
  fireEvent.change(screen.getByRole('textbox', { name: 'Project name' }), { target: { value: '  Pulse  ' } })
  fireEvent.click(screen.getByRole('button', { name: /Change where it is saved/ }))
  fireEvent.click(screen.getByRole('menuitemradio', { name: /A folder I already have/ }))
  fireEvent.change(screen.getByRole('textbox', { name: 'Source folder path' }), { target: { value: '~/work/pulse' } })
  fireEvent.click(screen.getByRole('button', { name: 'Use folder' }))
  fireEvent.click(screen.getByRole('button', { name: 'Read only' }))
  fireEvent.change(screen.getByRole('textbox', { name: 'What should we make first?' }), { target: { value: 'A landing page' } })
  fireEvent.change(view.container.querySelector('input[type="file"]') as HTMLInputElement, { target: { files: [new File(['# Brief'], 'brief.md')] } })
  fireEvent.click(await screen.findByRole('button', { name: '$20 budget, default, API price' }))
  fireEvent.click(screen.getByRole('button', { name: 'Custom' }))
  fireEvent.change(screen.getByRole('textbox', { name: 'Another amount, in dollars' }), { target: { value: '12.50' } })
  fireEvent.click(screen.getByRole('button', { name: 'Create and start' }))
  expect(await screen.findByText('Project made')).toBeInTheDocument()
  const out = writes()
  view.unmount()
  return out
}

async function conversationRun(): Promise<Call[]> {
  const view = open('conversation')
  say('Project name', '  Pulse  ')
  press('Next')
  press(/A folder I already have/)
  say('Source folder path', '~/work/pulse')
  press('Use folder')
  press('Read only')
  say('What should we make first?', 'A landing page')
  fireEvent.change(view.container.querySelector('input[type="file"]') as HTMLInputElement, { target: { files: [new File(['# Brief'], 'brief.md')] } })
  fireEvent.click(await screen.findByRole('button', { name: '$20 budget, default, API price' }))
  fireEvent.click(screen.getByRole('button', { name: 'Custom' }))
  fireEvent.change(screen.getByRole('textbox', { name: 'Another amount, in dollars' }), { target: { value: '12.50' } })
  press('Next')
  press('Create and start')
  expect(await screen.findByText('Project made')).toBeInTheDocument()
  const out = writes()
  view.unmount()
  return out
}

describe('the same calls as the form', () => {
  it('a name and a request: POST /api/teams {name}, then POST /api/projects {client_id, text, team_id}, then the made project', async () => {
    open('conversation')
    say('Project name', 'Pulse')
    press('Next')
    press(/A new folder in Sutra's folder/)
    say('What should we make first?', 'A landing page')
    press('Next')
    press('Create and start')

    expect(await screen.findByText('Project made')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Pulse', level: 1 })).toBeInTheDocument()
    expect(screen.getByText('Your request').closest('figure')?.querySelector('blockquote')).toHaveTextContent('A landing page')
    expect(writes()).toEqual([
      { method: 'POST', url: '/api/teams', body: { name: 'Pulse' } },
      { method: 'POST', url: '/api/projects', body: { client_id: CLIENT_ID, text: 'A landing page', team_id: 'pulse' } },
    ])
  })

  it('a folder of its own, its answer, a file and the owner’s dollars: exactly the bodies the form sends', async () => {
    const asked = await conversationRun()
    expect(asked).toEqual([
      { method: 'POST', url: '/api/teams', body: { name: 'Pulse', folder: '~/work/pulse', access: 'read' } },
      { method: 'POST', url: '/api/teams/pulse/files', body: { name: 'brief.md', content_b64: btoa('# Brief') } },
      { method: 'POST', url: '/api/projects', body: { client_id: CLIENT_ID, text: 'A landing page', team_id: 'pulse', usd_budget: 12.5 } },
    ])
    net.restore()
    net = routeFetch(table())
    expect(await formRun()).toEqual(asked)
  })

  it('no request: only POST /api/teams, and no plan is said to be coming', async () => {
    open('conversation')
    say('Project name', 'Pulse')
    press('Next')
    press(/A new folder in Sutra's folder/)
    press('Skip this')
    press('Create project')

    expect(await screen.findByText('Project made')).toBeInTheDocument()
    expect(writes()).toEqual([{ method: 'POST', url: '/api/teams', body: { name: 'Pulse' } }])
    expect(net.calls().filter((c) => c.method === 'GET' && c.url.startsWith('/api/engine/settings?'))).toEqual([])
    expect(document.body).not.toHaveTextContent(/being drafted/)
  })

  it('a refusal of the name goes back to the name question with the server’s sentence under it, and sends nothing more', async () => {
    net.restore()
    net = routeFetch(
      table({
        'POST /api/teams': () => jsonResponse({ error: { code: 'name_taken', message: 'A project called Pulse already exists', details: { field: 'name' } } }, 409),
      }),
    )
    open('conversation')
    say('Project name', 'Pulse')
    press('Next')
    press(/A new folder in Sutra's folder/)
    press('Skip this')
    press('Create project')

    expect(await screen.findByText('A project called Pulse already exists')).toBeInTheDocument()
    const name = screen.getByRole('textbox', { name: 'Project name' })
    expect(name).toHaveAttribute('aria-invalid', 'true')
    expect(writes()).toEqual([{ method: 'POST', url: '/api/teams', body: { name: 'Pulse' } }])
    fireEvent.change(name, { target: { value: 'Pulse two' } })
    expect(screen.queryByText('A project called Pulse already exists')).not.toBeInTheDocument()
  })

  it('a refusal of the folder goes back to the where question', async () => {
    net.restore()
    net = routeFetch(
      table({
        'POST /api/teams': () => jsonResponse({ error: { code: 'validation', message: 'That folder is not on this computer', details: { field: 'folder' } } }, 422),
      }),
    )
    open('conversation')
    say('Project name', 'Pulse')
    press('Next')
    press(/A folder I already have/)
    say('Source folder path', '~/nope')
    press('Use folder')
    press('Read and edit')
    press('Skip this')
    press('Create project')
    // the sentence is shown under the where question again, with the choices to fix it
    expect(await screen.findByText('That folder is not on this computer')).toBeInTheDocument()
    expect(screen.getByRole('group', { name: 'Where the work lives' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Create project' })).not.toBeInTheDocument()
    expect(writes()).toHaveLength(1)
  })
})
