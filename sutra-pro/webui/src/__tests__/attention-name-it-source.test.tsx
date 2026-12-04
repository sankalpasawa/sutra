/** D427 + D451 — the three things the old Create project box did on the SAME flow that the React
 *  "Name it…" box had lost, and the two parity details of the card around it.
 *
 *  The old box (sutra_app/ui/static/js/create_project.js) asked for a name, a source folder with
 *  what the team may do in it, and the project's files, all in one box, and when the org chat opened
 *  it from an approval card it answered that card with every one of them:
 *
 *    POST /api/chart/changes/{change_id}/decision {approve:true, names:{ref: name}, folder?, access?}
 *         create_project.js:215 · sutra_app/orchestrator/api/agent.py:100-107
 *         DecisionIn.folder/.access agent.py:41-43 · _checked_names agent.py:46-60
 *    POST /api/teams/{project}/files {name, content_b64}      (each file, once the project exists)
 *         create_project.js:182-194 · sutra_app/orchestrator/api/project_context.py:137-144
 *    then the new project's PAGE opens                        create_project.js:177-181, :216
 *         the id is ChangeResult.ids_by_ref[ref] (models.py:125)
 *
 *  Plus: the dollar raise belongs to a team's own question, never to an approval
 *  (front_door.js:148-178 has no raise; :194-196 draws it on the question card), and an approval
 *  whose `options` came back empty still gets the default yes/no (front_door.js:168-170, :175-178).
 *
 *  Every write here is driven with a stubbed fetch (RULE 3/7): nothing reaches a live server, and no
 *  endpoint that starts a project, run or turn is ever called for real.
 */
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { cardOptions, decisionBody, nameAndApprove, projectIdOf } from '../api/attention'
import { AttentionScreen } from '../screens/AttentionScreen'

vi.mock('../api/config', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/config')>()),
  LIVE: true,
}))

const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

/* ------------------------------ the pure parts ----------------------------- */

describe('decisionBody / projectIdOf / cardOptions', () => {
  it('rides the folder and what the team may do there, only when a folder was chosen', () => {
    expect(decisionBody('n-pulse', ' Pulse ', { folder: '/Users/x/pulse', access: 'read' })).toEqual({
      approve: true,
      names: { 'n-pulse': 'Pulse' },
      folder: '/Users/x/pulse',
      access: 'read',
    })
    // a folder with no answer yet falls to the server's own default, as the old box sent it
    expect(decisionBody('n-pulse', 'Pulse', { folder: '/Users/x/pulse', access: null })).toEqual({
      approve: true,
      names: { 'n-pulse': 'Pulse' },
      folder: '/Users/x/pulse',
      access: 'edit',
    })
    // no folder: neither key is sent, so the server makes Documents/Sutra Pro/<name>
    expect(decisionBody('n-pulse', 'Pulse')).toEqual({ approve: true, names: { 'n-pulse': 'Pulse' } })
    expect(decisionBody('n-pulse', 'Pulse', { folder: '   ' })).toEqual({ approve: true, names: { 'n-pulse': 'Pulse' } })
  })

  it('reads the made project out of ChangeResult.ids_by_ref', () => {
    expect(projectIdOf({ ids_by_ref: { 'n-pulse': 'dept_pulse' } }, 'n-pulse')).toBe('dept_pulse')
    expect(projectIdOf({ ids_by_ref: { other: 'dept_x' } }, 'n-pulse')).toBe('')
    expect(projectIdOf({}, 'n-pulse')).toBe('')
    expect(projectIdOf(null, 'n-pulse')).toBe('')
  })

  it('gives a card with no options of its own the default yes/no, and a question none', () => {
    expect(cardOptions({ kind: 'approval', options: [] })).toEqual([
      { send: 'Yes', label: 'Approve' },
      { send: 'No', label: 'Not now' },
    ])
    expect(cardOptions({ kind: 'node_approval', options: [] })).toHaveLength(2)
    expect(cardOptions({ kind: 'question', options: [] })).toEqual([])
    // the wire's own options win, read without the engine's "[adds $Z]" bookkeeping
    expect(cardOptions({ kind: 'question', options: ['Keep going [adds $10]'] })).toEqual([
      { send: 'Keep going [adds $10]', label: 'Keep going' },
    ])
  })
})

describe('nameAndApprove', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('sends the folder and the access with the decision, and the files to the project it made', async () => {
    const calls: Array<{ url: string; method: string; body: unknown }> = []
    vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
      calls.push({ url, method: init.method ?? 'GET', body: init.body ? JSON.parse(String(init.body)) : undefined })
      if (url.startsWith('/api/chart/changes/')) return Promise.resolve(json(200, { ids_by_ref: { 'n-pulse': 'dept_pulse' } }))
      return Promise.resolve(json(201, {}))
    })

    const out = await nameAndApprove('chg-1042', 'n-pulse', 'Pulse', {
      folder: '/Users/x/pulse',
      access: 'read',
      files: [new File(['hi'], 'notes.txt', { type: 'text/plain' })],
    })

    expect(calls[0]).toEqual({
      url: '/api/chart/changes/chg-1042/decision',
      method: 'POST',
      body: { approve: true, names: { 'n-pulse': 'Pulse' }, folder: '/Users/x/pulse', access: 'read' },
    })
    expect(calls[1]).toEqual({
      url: '/api/teams/dept_pulse/files',
      method: 'POST',
      body: { name: 'notes.txt', content_b64: 'aGk=' },
    })
    expect(out).toEqual({ projectId: 'dept_pulse', added: 1, failed: [] })
  })

  it('keeps the project when a file is refused, and says which (the project is not undone)', async () => {
    vi.stubGlobal('fetch', (url: string) => {
      if (url.startsWith('/api/chart/changes/')) return Promise.resolve(json(200, { ids_by_ref: { 'n-pulse': 'dept_pulse' } }))
      return Promise.resolve(json(413, { error: { code: 'too_big', message: 'notes.txt: Files can be up to 20 MB' } }))
    })
    const out = await nameAndApprove('chg-1042', 'n-pulse', 'Pulse', {
      files: [new File(['hi'], 'notes.txt', { type: 'text/plain' })],
    })
    expect(out.projectId).toBe('dept_pulse')
    expect(out.added).toBe(0)
    expect(out.failed).toEqual(['notes.txt: Files can be up to 20 MB'])
  })
})

/* --------------------------- the card in the app --------------------------- */

const NAMED_APPROVAL = {
  message_id: 60,
  session_id: 'cs_org',
  kind: 'approval',
  text: 'Add a new team, Pulse, to your org?',
  options: ['Approve', 'Not now'],
  change_id: 'chg-1042',
  adds: [{ ref: 'n-pulse', name: 'Pulse' }],
  asked_at: '2026-12-03T09:00:00Z',
  waiting_s: 300,
  stale: false,
}

describe('"Name it…" asks for the folder and the files, then opens the project', () => {
  let calls: Array<{ method: string; url: string; body: unknown }> = []
  let needsFeed: unknown[][] = []

  /** `feeds` is what each GET /api/needs-you answers, in order; the last one repeats. */
  function stub(feeds: unknown[][], decision: () => Response): void {
    calls = []
    needsFeed = feeds
    vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
      calls.push({ method: init.method ?? 'GET', url, body: init.body ? JSON.parse(String(init.body)) : undefined })
      if (url === '/api/needs-you') {
        const rows = needsFeed.length > 1 ? (needsFeed.shift() as unknown[]) : needsFeed[0]
        return Promise.resolve(json(200, rows))
      }
      if (url === '/api/heads-up') return Promise.resolve(json(200, []))
      if (url === '/api/ops/attention') return Promise.resolve(json(200, { quiet_hours: null, nudges_per_hour: 0 }))
      if (url.startsWith('/api/chart/changes/')) return Promise.resolve(decision())
      if (url.endsWith('/files')) return Promise.resolve(json(201, {}))
      return Promise.resolve(json(500, { error: { code: 'internal', message: 'unexpected call' } }))
    })
  }
  afterEach(() => vi.unstubAllGlobals())

  const posts = (): Array<{ method: string; url: string; body: unknown }> => calls.filter((c) => c.method === 'POST')
  const needsReads = (): number => calls.filter((c) => c.url === '/api/needs-you').length

  /** The screen alone: a navigation leaves it mounted, so the feeds can be read after one. */
  const renderScreen = (): ReturnType<typeof render> =>
    render(
      <MemoryRouter>
        <AttentionScreen />
      </MemoryRouter>,
    )

  /** The screen on a route, so where a navigation LANDS can be read. */
  const renderRouted = (): ReturnType<typeof render> =>
    render(
      <MemoryRouter initialEntries={['/attention']}>
        <Routes>
          <Route path="/attention" element={<AttentionScreen />} />
          <Route path="/project/:id" element={<h2>Pulse project page</h2>} />
        </Routes>
      </MemoryRouter>,
    )

  /** Open "Name it…", type a source folder and answer the trust question. */
  async function openAndPickFolder(path: string, answer: 'Read and edit' | 'Read only'): Promise<void> {
    fireEvent.click(await screen.findByRole('button', { name: 'Name it…' }))
    fireEvent.click(screen.getByRole('button', { name: /Choose a folder of your own/ }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Source folder path' }), { target: { value: path } })
    fireEvent.click(screen.getByRole('button', { name: 'Use folder' }))
    fireEvent.click(await screen.findByRole('button', { name: answer }))
  }

  it('(a) sends the chosen folder and its access with the decision', async () => {
    stub([[NAMED_APPROVAL]], () => json(200, { ids_by_ref: {} }))
    renderScreen()
    await openAndPickFolder('/Users/x/pulse', 'Read only')
    // nothing goes out while the folder is being chosen
    expect(posts()).toHaveLength(0)

    fireEvent.click(screen.getByRole('button', { name: 'Create project' }))
    await waitFor(() => expect(posts()).toHaveLength(1))
    expect(posts()[0]).toEqual({
      method: 'POST',
      url: '/api/chart/changes/chg-1042/decision',
      body: { approve: true, names: { 'n-pulse': 'Pulse' }, folder: '/Users/x/pulse', access: 'read' },
    })
  })

  it('(a) holds Create back while a picked folder has no answer yet', async () => {
    stub([[NAMED_APPROVAL]], () => json(200, { ids_by_ref: {} }))
    renderScreen()
    fireEvent.click(await screen.findByRole('button', { name: 'Name it…' }))
    fireEvent.click(screen.getByRole('button', { name: /Choose a folder of your own/ }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Source folder path' }), { target: { value: '/Users/x/pulse' } })
    fireEvent.click(screen.getByRole('button', { name: 'Use folder' }))
    // the trust question is open: Create is not offered yet
    expect(await screen.findByText(/Allow Sutra Pro's team to read and edit files in/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Create project' })).toBeDisabled()
    expect(posts()).toHaveLength(0)
  })

  it('(b) adds the picked files to the project the decision created', async () => {
    stub([[NAMED_APPROVAL]], () => json(200, { ids_by_ref: { 'n-pulse': 'dept_pulse' } }))
    const { container } = renderScreen()
    fireEvent.click(await screen.findByRole('button', { name: 'Name it…' }))
    const picker = container.querySelector('input[type="file"]') as HTMLInputElement
    fireEvent.change(picker, { target: { files: [new File(['hi'], 'brief.md', { type: 'text/markdown' })] } })
    expect(await screen.findByText('brief.md')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Create project' }))
    await waitFor(() => expect(posts()).toHaveLength(2))
    expect(posts()[0].url).toBe('/api/chart/changes/chg-1042/decision')
    expect(posts()[1]).toEqual({
      method: 'POST',
      url: '/api/teams/dept_pulse/files',
      body: { name: 'brief.md', content_b64: 'aGk=' },
    })
  })

  it('(c) opens the new project’s page once it is named', async () => {
    stub([[NAMED_APPROVAL], []], () => json(200, { ids_by_ref: { 'n-pulse': 'dept_pulse' } }))
    renderRouted()
    fireEvent.click(await screen.findByRole('button', { name: 'Name it…' }))
    fireEvent.click(screen.getByRole('button', { name: 'Create project' }))
    expect(await screen.findByRole('heading', { name: 'Pulse project page' })).toBeInTheDocument()
  })

  it('(c) clears the needs-you card: both feeds are read again after the yes', async () => {
    stub([[NAMED_APPROVAL], []], () => json(200, { ids_by_ref: { 'n-pulse': 'dept_pulse' } }))
    renderScreen()
    fireEvent.click(await screen.findByRole('button', { name: 'Name it…' }))
    const before = needsReads()
    fireEvent.click(screen.getByRole('button', { name: 'Create project' }))
    expect(await screen.findByText('Nothing needs you right now')).toBeInTheDocument()
    expect(needsReads()).toBeGreaterThan(before)
    expect(screen.queryByText('Add a new team, Pulse, to your org?')).not.toBeInTheDocument()
  })

  it('(b) keeps the project and offers to open it when a file could not be added', async () => {
    calls = []
    vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
      calls.push({ method: init.method ?? 'GET', url, body: init.body ? JSON.parse(String(init.body)) : undefined })
      if (url === '/api/needs-you') return Promise.resolve(json(200, [NAMED_APPROVAL]))
      if (url === '/api/heads-up') return Promise.resolve(json(200, []))
      if (url === '/api/ops/attention') return Promise.resolve(json(200, { quiet_hours: null, nudges_per_hour: 0 }))
      if (url.startsWith('/api/chart/changes/')) return Promise.resolve(json(200, { ids_by_ref: { 'n-pulse': 'dept_pulse' } }))
      return Promise.resolve(json(413, { error: { code: 'too_big', message: 'brief.md: Files can be up to 20 MB' } }))
    })
    const { container } = renderRouted()
    fireEvent.click(await screen.findByRole('button', { name: 'Name it…' }))
    const picker = container.querySelector('input[type="file"]') as HTMLInputElement
    fireEvent.change(picker, { target: { files: [new File(['hi'], 'brief.md', { type: 'text/markdown' })] } })
    fireEvent.click(screen.getByRole('button', { name: 'Create project' }))

    expect(
      await screen.findByText('The project was made. These files could not be added: brief.md: Files can be up to 20 MB'),
    ).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Open the project' }))
    expect(await screen.findByRole('heading', { name: 'Pulse project page' })).toBeInTheDocument()
  })
})

/* ------------------------- the two parity details -------------------------- */

const RAISE_TAIL =
  'This run has used $18 of $20 (API price). Add $10?\n   Option 1: Keep going [adds $10]\n   Option 2: Stop here'

describe('the card around it: the raise, and a card with no options', () => {
  let calls: Array<{ method: string; url: string; body: unknown }> = []

  function stub(needs: unknown[]): void {
    calls = []
    vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
      calls.push({ method: init.method ?? 'GET', url, body: init.body ? JSON.parse(String(init.body)) : undefined })
      if (url === '/api/needs-you') return Promise.resolve(json(200, needs))
      if (url === '/api/heads-up') return Promise.resolve(json(200, []))
      if (url === '/api/ops/attention') return Promise.resolve(json(200, { quiet_hours: null, nudges_per_hour: 0 }))
      if ((init.method ?? 'GET') === 'POST') return Promise.resolve(json(200, {}))
      return Promise.resolve(json(500, { error: { code: 'internal', message: 'unexpected call' } }))
    })
  }
  afterEach(() => vi.unstubAllGlobals())

  const renderScreen = (): void => {
    render(
      <MemoryRouter>
        <AttentionScreen />
      </MemoryRouter>,
    )
  }
  const posts = (): Array<{ method: string; url: string; body: unknown }> => calls.filter((c) => c.method === 'POST')
  const dollarBox = (): HTMLElement | null => screen.queryByRole('textbox', { name: 'Dollars to add (API price)' })

  it('draws NO dollar box on an approval, whatever its words carry', async () => {
    stub([
      { ...NAMED_APPROVAL, adds: [], text: RAISE_TAIL, options: ['Approve', 'Not now'] },
      {
        message_id: 61,
        session_id: 'cs_org',
        kind: 'node_approval',
        text: RAISE_TAIL,
        options: ['Allow once', 'No'],
        asked_at: '2026-12-03T09:05:00Z',
      },
    ])
    renderScreen()
    await screen.findByRole('button', { name: 'Approve' })
    expect(dollarBox()).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Add and keep going' })).not.toBeInTheDocument()
  })

  it('still draws it on a team’s own question, which is the only card the engine prices', async () => {
    stub([
      {
        message_id: 48,
        session_id: 'cs_dept_sorting',
        kind: 'question',
        dept_id: 'sorting',
        dept_name: 'Sorting',
        text: RAISE_TAIL,
        options: ['Keep going [adds $10]', 'Stop here'],
        asked_at: '2026-12-04T08:55:00Z',
      },
    ])
    renderScreen()
    expect(await screen.findByRole('textbox', { name: 'Dollars to add (API price)' })).toHaveValue('$10')
  })

  it('offers the default yes/no on an approval whose options came back empty', async () => {
    stub([{ ...NAMED_APPROVAL, adds: [], options: [] }])
    renderScreen()
    const yes = await screen.findByRole('button', { name: 'Approve' })
    expect(screen.getByRole('button', { name: 'Not now' })).toBeInTheDocument()
    // and it is a real answer: the choice reply the card's own path posts
    fireEvent.click(yes)
    await waitFor(() => expect(posts()).toHaveLength(1))
    expect(posts()[0]).toEqual({
      method: 'POST',
      url: '/api/chats/cs_org/messages',
      body: { text: 'Yes', choice: { message_id: 60, option: 'Yes' } },
    })
  })

  it('offers "Name it…" beside the default no when such an approval starts a project', async () => {
    stub([{ ...NAMED_APPROVAL, options: [] }])
    renderScreen()
    expect(await screen.findByRole('button', { name: 'Name it…' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Not now' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument()
  })

  it('leaves a question with no options on its reply box, not on a default yes/no', async () => {
    stub([
      {
        message_id: 51,
        session_id: 'cs_dept_landing',
        kind: 'question',
        dept_id: 'landing',
        dept_name: 'Landing page',
        text: 'What headline should the hero use?',
        options: [],
        asked_at: '',
      },
    ])
    renderScreen()
    expect(await screen.findByRole('textbox', { name: 'Your answer to Landing page' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument()
  })
})
