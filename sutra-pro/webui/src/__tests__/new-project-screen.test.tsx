import type { ReactElement } from 'react'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useParams } from 'react-router-dom'
import { NewProjectScreen } from '../screens/NewProjectScreen'
import { chooseOwnFolder, useSutraFolder } from '../test/newProjectDriver'
import { routeFetch, type Harness } from '../test/liveHarness'

// The served app's path, with `fetch` answered by exact `METHOD /path?query` keys (liveHarness): a read or write that is not in the
// table fails the test (afterEach), and nothing here reaches a server.

const CLIENT_ID = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'
const STARTED = 'prj_0123456789ab'
const MADE = { team: { id: 'pulse', name: 'Pulse', purpose: '', node_status: 'idle', functions: [] }, folder: '~/Documents/Sutra Pro/Pulse', access: 'edit' }

let net: Harness

function renderScreen(): ReturnType<typeof render> {
  return render(
    <MemoryRouter>
      <NewProjectScreen />
    </MemoryRouter>,
  )
}

/** The project page, as far as this test cares: which id the box sent it to. */
function ProjectHere(): ReactElement {
  return <p>project page {useParams().id}</p>
}

/** The team's own page, as far as this test cares: which id the box sent it to. */
function TeamHere(): ReactElement {
  return <p>team page {useParams().id}</p>
}

/** The box on /new with somewhere to go: the page behind it, Agent Org, a team's page and a project page. */
function renderInApp(entries: string[] = ['/', '/new'], index = entries.length - 1): ReturnType<typeof render> {
  return render(
    <MemoryRouter initialEntries={entries} initialIndex={index}>
      <Routes>
        <Route path="/" element={<p>the page behind the box</p>} />
        <Route path="/new" element={<NewProjectScreen />} />
        <Route path="/agent-org" element={<p>Agent Org</p>} />
        <Route path="/team/:id" element={<TeamHere />} />
        <Route path="/project/:id" element={<ProjectHere />} />
      </Routes>
    </MemoryRouter>,
  )
}

/** The button that opened the box, focused before it renders — what the focus goes back to. */
function openerButton(): HTMLButtonElement {
  const button = document.createElement('button')
  button.textContent = 'New project'
  document.body.appendChild(button)
  button.focus()
  return button
}

const nameBox = (): HTMLElement => screen.getByRole('textbox', { name: 'Project name' })
const briefBox = (): HTMLElement => screen.getByRole('textbox', { name: 'What should we make first?' })
const theBox = (): HTMLElement => screen.getByRole('dialog', { name: 'Create project' })
/** A drag or drop carrying files, shaped like a DataTransfer (attach_bar.js hasFiles/filesOf). */
const carrying = (...files: File[]): { dataTransfer: { types: string[]; files: File[] } } => ({
  dataTransfer: { types: ['Files'], files },
})

describe('NewProjectScreen (served)', () => {
  beforeEach(() => {
    vi.spyOn(crypto, 'randomUUID').mockReturnValue(CLIENT_ID)
    net = routeFetch({
      // the Budget chip's default, read once a first request is being written
      'GET /api/engine/settings': { output_types: [], effective: { usd_budget: 20 } },
      // what a run of the made project will do on its own, read once the first request has gone (the confirmation's promises)
      'GET /api/engine/settings?dept=pulse': { effective: { usd_budget: 20, send_mode: 'dry-run', decide_for_me: false } },
      'POST /api/teams': MADE,
      'POST /api/projects': { message_id: 4, turn: 'started', duplicate: false, client_id: CLIENT_ID },
      [`GET /api/projects?client_id=${CLIENT_ID}`]: [{ id: STARTED, title: 'Landing page', status: 'planning' }],
      // the owner's line of the request (message 4): whether its plan could be made is read from the org chat
      'GET /api/chats/cs_org/messages?after=3&limit=200': { messages: [], next_after: 3 },
    })
  })
  afterEach(() => {
    const stray = net.unmatched()
    net.restore()
    vi.restoreAllMocks()
    delete (window as unknown as { sutraDesktop?: unknown }).sutraDesktop
    document.querySelectorAll('body > button').forEach((b) => b.remove())
    expect(stray).toEqual([]) // every read and write the box made was one the table names
  })

  it('keeps Create disabled until the project has a name, and says where its work is saved', () => {
    renderScreen()
    const create = screen.getByRole('button', { name: 'Create project' })
    expect(create).toBeDisabled()
    expect(screen.getByText('Saved in Documents/Sutra Pro, in a folder named after the project')).toBeInTheDocument()

    fireEvent.change(nameBox(), { target: { value: '   ' } })
    expect(create).toBeDisabled()
    fireEvent.change(nameBox(), { target: { value: 'Pulse' } })
    expect(create).toBeEnabled()
    expect(screen.getByText('Saved in Documents/Sutra Pro/Pulse')).toBeInTheDocument()
  })

  it('asks what the team may do in a typed folder; Cancel drops the folder', () => {
    renderScreen()
    fireEvent.change(nameBox(), { target: { value: 'Pulse' } })
    chooseOwnFolder()
    const path = screen.getByRole('textbox', { name: 'Source folder path' })
    expect(screen.getByRole('button', { name: 'Create project' })).toBeDisabled() // the path is not confirmed yet
    fireEvent.change(path, { target: { value: '~/work/pulse' } })
    fireEvent.click(screen.getByRole('button', { name: 'Use folder' }))

    // (jsdom's name computation puts a space around the inline <code>; the visible words are checked exactly)
    const question = screen.getByRole('group', { name: /^Allow Sutra Pro's team to read and edit files in ~\/work\/pulse ?\?$/ })
    expect(question.querySelector('p')).toHaveTextContent(/^Allow Sutra Pro's team to read and edit files in ~\/work\/pulse\?$/)
    expect(screen.getByRole('button', { name: 'Read and edit' })).toHaveFocus()
    expect(screen.getByRole('button', { name: 'Create project' })).toBeDisabled() // waits for the answer

    // the trust question's own Cancel, not the box's (both say Cancel, as in the old box)
    fireEvent.click(within(question).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('group', { name: /Allow Sutra Pro's team/ })).not.toBeInTheDocument()
    expect(screen.getByText('Saved in Documents/Sutra Pro/Pulse')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Create project' })).toBeEnabled()
  })

  it('keeps the answer beside the folder, and the folder can be removed', () => {
    renderScreen()
    fireEvent.change(nameBox(), { target: { value: 'Pulse' } })
    chooseOwnFolder()
    fireEvent.change(screen.getByRole('textbox', { name: 'Source folder path' }), { target: { value: '~/work/pulse' } })
    fireEvent.click(screen.getByRole('button', { name: 'Use folder' }))
    fireEvent.click(screen.getByRole('button', { name: 'Read only' }))

    expect(screen.getByRole('button', { name: 'Folder ~/work/pulse, Read only. Choose a different folder' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Create project' })).toBeEnabled()

    useSutraFolder()
    expect(screen.getByText('Saved in Documents/Sutra Pro/Pulse')).toBeInTheDocument()
  })

  it("uses the desktop app's folder dialog when there is one", async () => {
    const chooseFolder = vi.fn().mockResolvedValue('~/work/from-dialog')
    ;(window as unknown as { sutraDesktop?: unknown }).sutraDesktop = { chooseFolder }
    renderScreen()
    fireEvent.change(nameBox(), { target: { value: 'Pulse' } })
    chooseOwnFolder()
    expect(chooseFolder).toHaveBeenCalledTimes(1)
    const question = await screen.findByRole('group', { name: /^Allow Sutra Pro's team to read and edit files in ~\/work\/from-dialog ?\?$/ })
    expect(question.querySelector('p')).toHaveTextContent(/^Allow Sutra Pro's team to read and edit files in ~\/work\/from-dialog\?$/)
    expect(screen.queryByRole('textbox', { name: 'Source folder path' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Read and edit' }))
    expect(screen.getByRole('button', { name: /Folder ~\/work\/from-dialog, Read and edit/ })).toBeInTheDocument()
  })

  it('shows no credits anywhere (D423): the first request goes with the default budget', () => {
    renderScreen()
    fireEvent.change(nameBox(), { target: { value: 'Pulse' } })
    fireEvent.change(briefBox(), { target: { value: 'A landing page' } })
    expect(screen.getByRole('button', { name: 'Create and start' })).toBeEnabled()
    expect(screen.queryByRole('button', { name: /^Budget/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('textbox', { name: /credits/i })).not.toBeInTheDocument()
    expect(document.body).not.toHaveTextContent(/credit/i)
  })

  it('marks a file that cannot go and says why', () => {
    const { container } = renderScreen()
    const input = container.querySelector('input[type="file"]') as HTMLInputElement
    fireEvent.change(input, { target: { files: [new File([], 'empty.txt'), new File(['# Brief'], 'brief.md')] } })
    expect(screen.getByText('Not added: empty.txt. That file is empty.')).toBeInTheDocument()
    expect(screen.getByText('empty.txt').closest('.file-chip')).toHaveClass('npf-chip-bad')
    expect(screen.getByText('brief.md').closest('.file-chip')).not.toHaveClass('npf-chip-bad')
    fireEvent.click(screen.getByRole('button', { name: 'Remove empty.txt' }))
    expect(screen.queryByText(/Not added/)).not.toBeInTheDocument()
  })

  it('shows the made project and sends exactly the team, then the first request', async () => {
    renderScreen()
    fireEvent.change(nameBox(), { target: { value: 'Pulse' } })
    fireEvent.change(briefBox(), { target: { value: 'A landing page' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create and start' }))

    expect(await screen.findByRole('heading', { name: 'Pulse', level: 1 })).toBeInTheDocument()
    expect(screen.getByText('Project made')).toBeInTheDocument()
    expect(await screen.findByText(/A plan for Pulse is being drafted\./)).toBeInTheDocument()
    expect(await screen.findByRole('button', { name: 'Open the project' })).toBeInTheDocument()
    const writes = net.calls().filter((c) => c.method !== 'GET')
    expect(writes).toEqual([
      { method: 'POST', url: '/api/teams', body: { name: 'Pulse' } },
      { method: 'POST', url: '/api/projects', body: { client_id: CLIENT_ID, text: 'A landing page', team_id: 'pulse' } },
    ])

    fireEvent.click(screen.getByRole('button', { name: 'New project' }))
    expect(nameBox()).toHaveValue('')
    expect(screen.getByRole('button', { name: 'Create project' })).toBeDisabled()
  })

  /* ---------------- files dropped on the box (create_project.js:266-273) ---------------- */

  it('takes files dropped on it, through the same check as the picker', () => {
    renderScreen()
    fireEvent.drop(theBox(), carrying(new File(['# Brief'], 'brief.md'), new File(['a,b'], 'sheet.xlsx')))

    expect(screen.getByText('brief.md').closest('.file-chip')).not.toHaveClass('npf-chip-bad')
    expect(screen.getByText('sheet.xlsx').closest('.file-chip')).toHaveClass('npf-chip-bad')
    expect(
      screen.getByText(
        'Not added: sheet.xlsx. Excel and PowerPoint files cannot be attached. Save it as CSV or PDF, or paste the text.',
      ),
    ).toBeInTheDocument()
  })

  it('says it will take a drag that carries files, and leaves one that does not alone', () => {
    renderScreen()
    const over = fireEvent.dragOver(theBox(), carrying(new File(['x'], 'brief.md')))
    expect(over).toBe(false) // preventDefault: without it the browser opens the file instead
    expect(screen.getByText('Drop the files here')).toBeInTheDocument()

    fireEvent.dragLeave(theBox(), { relatedTarget: document.body })
    expect(screen.queryByText('Drop the files here')).not.toBeInTheDocument()

    const words = fireEvent.dragOver(theBox(), { dataTransfer: { types: ['text/plain'], files: [] } })
    expect(words).toBe(true) // not ours: the page lets the text drop happen
    fireEvent.drop(theBox(), { dataTransfer: { types: ['text/plain'], files: [] } })
    expect(document.querySelectorAll('.file-chip')).toHaveLength(0)
  })

  /* ---------------- the box closes (create_project.js:152-158, 274-275) ---------------- */

  it('closes on Escape and gives the focus back to what opened it', () => {
    const opener = openerButton()
    renderInApp()
    expect(nameBox()).toHaveFocus()

    fireEvent.keyDown(nameBox(), { key: 'Escape' })
    expect(screen.getByText('the page behind the box')).toBeInTheDocument()
    expect(opener).toHaveFocus()
  })

  it('closes on Cancel and gives the focus back to what opened it', () => {
    const opener = openerButton()
    renderInApp()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.getByText('the page behind the box')).toBeInTheDocument()
    expect(opener).toHaveFocus()
  })

  it('leaves Escape to the part of the box that already answered it', () => {
    renderInApp()
    fireEvent.change(nameBox(), { target: { value: 'Pulse' } })
    chooseOwnFolder()
    const path = screen.getByRole('textbox', { name: 'Source folder path' })

    fireEvent.keyDown(path, { key: 'Escape' }) // closes the path field, not the box
    expect(screen.queryByRole('textbox', { name: 'Source folder path' })).not.toBeInTheDocument()
    expect(screen.queryByText('the page behind the box')).not.toBeInTheDocument()
    expect(nameBox()).toHaveValue('Pulse')
  })

  it('keeps Tab inside the box', () => {
    renderScreen()
    fireEvent.change(nameBox(), { target: { value: 'Pulse' } })
    const create = screen.getByRole('button', { name: 'Create project' })

    create.focus()
    fireEvent.keyDown(create, { key: 'Tab' })
    expect(nameBox()).toHaveFocus() // past the last one is the first one again

    fireEvent.keyDown(nameBox(), { key: 'Tab', shiftKey: true })
    expect(create).toHaveFocus() // and back from the first one is the last
  })

  /* ---------------- the keys that create (create_project.js:276) ---------------- */

  it('creates on Enter in the name field', async () => {
    renderScreen()
    fireEvent.change(nameBox(), { target: { value: 'Pulse' } })
    fireEvent.keyDown(nameBox(), { key: 'Enter' })
    expect(await screen.findByRole('heading', { name: 'Pulse', level: 1 })).toBeInTheDocument()
    expect(screen.getByText('Project made')).toBeInTheDocument()
    expect(net.calls().filter((c) => c.method === 'POST').map((c) => c.url)).toEqual(['/api/teams'])
  })

  it('does not create on Enter in the name field before there is a name', () => {
    renderScreen()
    fireEvent.keyDown(nameBox(), { key: 'Enter' })
    expect(screen.queryByText('Project made')).not.toBeInTheDocument()
  })

  it('creates and starts on Cmd+Enter and on Ctrl+Enter in the brief', async () => {
    for (const key of [{ metaKey: true }, { ctrlKey: true }]) {
      const view = renderScreen()
      fireEvent.change(nameBox(), { target: { value: 'Pulse' } })
      fireEvent.change(briefBox(), { target: { value: 'A landing page' } })
      fireEvent.keyDown(briefBox(), { key: 'Enter', ...key })
      expect(await screen.findByText(/A plan for Pulse is being drafted\./)).toBeInTheDocument()
      view.unmount()
    }
    expect(net.calls().filter((c) => c.method === 'POST').map((c) => c.url)).toEqual([
      '/api/teams',
      '/api/projects',
      '/api/teams',
      '/api/projects',
    ])
  })

  it('does not create on a plain Enter in the brief: that is a new line', () => {
    renderScreen()
    fireEvent.change(nameBox(), { target: { value: 'Pulse' } })
    fireEvent.change(briefBox(), { target: { value: 'A landing page' } })
    fireEvent.keyDown(briefBox(), { key: 'Enter' })
    expect(screen.queryByText('Project made')).not.toBeInTheDocument()
  })

  /* ---------------- the made project can always be opened ---------------- */

  it('opens the project that was made with no first request: its own team page, never a generic one', async () => {
    renderInApp()
    fireEvent.change(nameBox(), { target: { value: 'Pulse' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create project' }))

    expect(await screen.findByText('Project made')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Open the project' }))
    expect(screen.getByText('team page pulse')).toBeInTheDocument()
    expect(screen.queryByText('Agent Org')).not.toBeInTheDocument()
  })

  it('opens the project page once the first request made one', async () => {
    renderInApp()
    fireEvent.change(nameBox(), { target: { value: 'Pulse' } })
    fireEvent.change(briefBox(), { target: { value: 'A landing page' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create and start' }))
    // the started project is found by GET /api/projects?client_id=, so the button is the one for the plan
    await waitFor(() => expect(net.calls().map((c) => `${c.method} ${c.url}`)).toContain(`GET /api/projects?client_id=${CLIENT_ID}`))
    // the button waits for the project, then opens it
    const open = await screen.findByRole('button', { name: 'Open the project' })
    await waitFor(() => expect(open).toBeEnabled())
    fireEvent.click(open)
    // the plan route (lib/routes projectRoute), with the id the server's answer named, whole
    expect(await screen.findByText(`project page ${STARTED}`)).toBeInTheDocument()
  })
})
