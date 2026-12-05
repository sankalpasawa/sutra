/** New project box: the access answer can be changed in one click (D1), and the box has a visible heading that
 *  names the dialog (D3).
 *
 *    the old box's answer was an aria-pressed pair          create_project.js:74-77
 *    POST /api/teams {name, folder?, access?}               api/teams.py:25-29 (TeamIn), api/newProject.ts createTeam
 *
 *  The served path (LIVE) with fetch stubbed: every call is answered here and recorded. No server is reached.
 */
import { render, screen, fireEvent, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { NewProjectScreen } from '../screens/NewProjectScreen'

vi.mock('../api/config', async (importOriginal) => ({ ...(await importOriginal<typeof import('../api/config')>()), LIVE: true }))

interface Call {
  method: string
  url: string
  body: unknown
}

const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

let calls: Call[] = []

beforeEach(() => {
  calls = []
  vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
    const call = { method: init.method ?? 'GET', url, body: init.body ? JSON.parse(String(init.body)) : undefined }
    calls.push(call)
    if (call.method === 'POST' && url === '/api/teams') {
      const b = call.body as { name: string; folder?: string; access?: string }
      return Promise.resolve(json(201, { team: { id: 'pulse', name: b.name }, folder: b.folder ?? '~/Documents/Sutra Pro/Pulse', access: b.access ?? 'edit' }))
    }
    return Promise.resolve(json(500, { error: { code: 'internal', message: 'unexpected call in the test' } }))
  })
})
afterEach(() => {
  vi.unstubAllGlobals()
})

function renderBox(): void {
  render(
    <MemoryRouter>
      <NewProjectScreen />
    </MemoryRouter>,
  )
}

/** A named project with a typed folder, answered with `answer` ('Read and edit' or 'Read only'). */
function withFolder(answer: 'Read and edit' | 'Read only'): void {
  renderBox()
  fireEvent.change(screen.getByRole('textbox', { name: 'Project name' }), { target: { value: 'Pulse' } })
  fireEvent.click(screen.getByRole('button', { name: /choose a folder of your own/i }))
  fireEvent.change(screen.getByRole('textbox', { name: 'Source folder path' }), { target: { value: '~/work/pulse' } })
  fireEvent.click(screen.getByRole('button', { name: 'Use folder' }))
  fireEvent.click(screen.getByRole('button', { name: answer }))
}

const trust = (): HTMLElement => screen.getByRole('group', { name: /^Allow Sutra Pro's team to read and edit files in ~\/work\/pulse ?\?$/ })

describe('changing the access answer without removing the folder (D1)', () => {
  // mutation: drop the "Change access" button's `{folder && access && …}` block -> there is no button to find
  it('offers a Change access button beside a folder that has an answer, and none before the answer or without a folder', () => {
    renderBox()
    expect(screen.queryByRole('button', { name: /^Change access/ })).not.toBeInTheDocument() // no folder
    fireEvent.change(screen.getByRole('textbox', { name: 'Project name' }), { target: { value: 'Pulse' } })
    fireEvent.click(screen.getByRole('button', { name: /choose a folder of your own/i }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Source folder path' }), { target: { value: '~/work/pulse' } })
    fireEvent.click(screen.getByRole('button', { name: 'Use folder' }))
    expect(screen.queryByRole('button', { name: /^Change access/ })).not.toBeInTheDocument() // the question is open, no answer yet
    fireEvent.click(screen.getByRole('button', { name: 'Read and edit' }))
    expect(screen.getByRole('button', { name: 'Change access, now Read and edit' })).toBeInTheDocument()
  })

  // mutation: `aria-pressed={access === 'edit'}` -> `aria-pressed={access === 'read'}` (the two states swap)
  it('re-opens the question with the current answer pressed, and one click on the other answer flips it', () => {
    withFolder('Read and edit')
    fireEvent.click(screen.getByRole('button', { name: 'Change access, now Read and edit' }))

    const question = trust()
    expect(within(question).getByRole('button', { name: 'Read and edit' })).toHaveAttribute('aria-pressed', 'true')
    expect(within(question).getByRole('button', { name: 'Read only' })).toHaveAttribute('aria-pressed', 'false')

    fireEvent.click(within(question).getByRole('button', { name: 'Read only' }))
    expect(screen.queryByRole('group', { name: /Allow Sutra Pro's team/ })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Folder ~/work/pulse, Read only. Choose a different folder' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Change access, now Read only' })).toBeInTheDocument()

    // and back again the same way
    fireEvent.click(screen.getByRole('button', { name: 'Change access, now Read only' }))
    expect(within(trust()).getByRole('button', { name: 'Read only' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(within(trust()).getByRole('button', { name: 'Read and edit' }))
    expect(screen.getByRole('button', { name: 'Folder ~/work/pulse, Read and edit. Choose a different folder' })).toBeInTheDocument()
  })

  // mutation: make the re-opened question's Cancel call dropFolder (as the first question's does) -> the folder is gone
  it('Cancel on a re-opened question keeps the folder and its answer; on a first question it still drops the folder', () => {
    withFolder('Read only')
    fireEvent.click(screen.getByRole('button', { name: 'Change access, now Read only' }))
    fireEvent.click(within(trust()).getByRole('button', { name: 'Cancel' }))
    expect(screen.getByRole('button', { name: 'Folder ~/work/pulse, Read only. Choose a different folder' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Remove the folder' }))
    fireEvent.click(screen.getByRole('button', { name: /choose a folder of your own/i }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Source folder path' }), { target: { value: '~/work/pulse' } })
    fireEvent.click(screen.getByRole('button', { name: 'Use folder' }))
    fireEvent.click(within(trust()).getByRole('button', { name: 'Cancel' }))
    expect(screen.getByText('Saved in Documents/Sutra Pro/Pulse')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Folder ~\/work\/pulse/ })).not.toBeInTheDocument()
  })

  // mutation: `setAccess(next)` -> `setAccess(access ?? next)` (a changed answer is ignored) -> body access: 'edit'
  it('POST /api/teams carries the changed answer, exactly', async () => {
    withFolder('Read and edit')
    fireEvent.click(screen.getByRole('button', { name: 'Change access, now Read and edit' }))
    fireEvent.click(within(trust()).getByRole('button', { name: 'Read only' }))
    fireEvent.click(screen.getByRole('button', { name: 'Create project' }))

    expect(await screen.findByText('Project made')).toBeInTheDocument()
    expect(calls).toEqual([{ method: 'POST', url: '/api/teams', body: { name: 'Pulse', folder: '~/work/pulse', access: 'read' } }])
  })
})

describe('the box has a visible heading that names it (D3)', () => {
  // mutation: put `aria-label="Create project"` back on the dialog and drop the h1 -> no heading is found
  it('shows an h1 "Create project" and the dialog is named by it', () => {
    renderBox()
    const heading = screen.getByRole('heading', { level: 1, name: 'Create project' })
    expect(heading).toBeVisible()
    expect(heading).toHaveTextContent(/^Create project$/)
    const dialog = screen.getByRole('dialog', { name: 'Create project' })
    expect(dialog).toHaveAttribute('aria-labelledby', heading.id)
    expect(dialog).not.toHaveAttribute('aria-label')
  })

  // mutation: the made project's h1 `{result.name}` -> `Create project` -> no heading named Pulse
  it('the made project’s heading is the project name, and "Create project" is gone', async () => {
    renderBox()
    fireEvent.change(screen.getByRole('textbox', { name: 'Project name' }), { target: { value: 'Pulse' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create project' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Pulse' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Create project' })).not.toBeInTheDocument()
  })
})
