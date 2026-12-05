/** New project box, SERVED app (LIVE) with fetch stubbed: after a refusal the focus lands on the
 *  field the server named, as the old box re-rendered onto it (create_project.js:230 —
 *  `render(state.errorField === "folder" ? "cpfolder" : "cpname")`; the field comes from the app's
 *  error envelope, `details.field`, team_admin.py:57-59, :286).
 *
 *  Only POST /api/teams is reached, and it is refused every time, so nothing is created and no model
 *  quota is spent.
 */
import { render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { NewProjectScreen } from '../screens/NewProjectScreen'

vi.mock('../api/config', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/config')>()),
  LIVE: true,
}))

const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

/** The refusal the server sends, with the field it is about. */
let refusal: { status: number; code: string; message: string; field?: string }
let posts: Array<{ url: string; body: unknown }> = []

beforeEach(() => {
  posts = []
  refusal = { status: 409, code: 'name_taken', message: 'A project called Pulse already exists', field: 'name' }
  vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET'
    if (method === 'POST') {
      posts.push({ url, body: init.body ? JSON.parse(String(init.body)) : undefined })
      return Promise.resolve(
        json(refusal.status, {
          error: {
            code: refusal.code,
            message: refusal.message,
            details: refusal.field ? { field: refusal.field } : {},
          },
        }),
      )
    }
    return Promise.resolve(json(200, { output_types: [] }))
  })
})
afterEach(() => vi.unstubAllGlobals())

const nameBox = (): HTMLInputElement => screen.getByRole('textbox', { name: 'Project name' }) as HTMLInputElement
const folderPill = (): HTMLElement => screen.getByRole('button', { name: /Choose a (different folder|folder of your own)/ })

function show(): void {
  render(
    <MemoryRouter>
      <NewProjectScreen />
    </MemoryRouter>,
  )
}

describe('after a refusal the focus goes to the field it is about', () => {
  it('a refused name: the name field, with the caret at its end', async () => {
    show()
    fireEvent.change(nameBox(), { target: { value: 'Pulse' } })
    // the Create button has the focus, because it was the thing clicked
    const create = screen.getByRole('button', { name: 'Create project' })
    create.focus()
    fireEvent.click(create)

    expect(await screen.findByText('A project called Pulse already exists')).toBeInTheDocument()
    expect(nameBox()).toHaveFocus()
    expect(nameBox().selectionStart).toBe(5)
    expect(nameBox().selectionEnd).toBe(5)
    expect(posts.map((p) => p.url)).toEqual(['/api/teams'])
  })

  it('a refused folder: the folder control, so the bad path is the next thing fixed', async () => {
    refusal = { status: 422, code: 'validation', message: 'That folder is not on this computer', field: 'folder' }
    show()
    fireEvent.change(nameBox(), { target: { value: 'Pulse' } })
    fireEvent.click(screen.getByRole('button', { name: /choose a folder of your own/i }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Source folder path' }), { target: { value: '~/nope' } })
    fireEvent.click(screen.getByRole('button', { name: 'Use folder' }))
    fireEvent.click(screen.getByRole('button', { name: 'Read and edit' }))
    fireEvent.click(screen.getByRole('button', { name: 'Create project' }))

    expect(await screen.findByText('That folder is not on this computer')).toBeInTheDocument()
    expect(folderPill()).toHaveFocus()
    expect(nameBox()).not.toHaveFocus()
  })

  it('a refusal the server pinned to no field is the name’s: that field is always there', async () => {
    refusal = { status: 503, code: 'provider_unavailable', message: 'Sutra Pro is not ready yet' }
    show()
    fireEvent.change(nameBox(), { target: { value: 'Pulse' } })
    const create = screen.getByRole('button', { name: 'Create project' })
    create.focus()
    fireEvent.click(create)

    expect(await screen.findByText('Sutra Pro is not ready yet')).toBeInTheDocument()
    expect(nameBox()).toHaveFocus()
  })
})
