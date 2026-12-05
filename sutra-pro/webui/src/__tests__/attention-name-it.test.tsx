/** D427 — "Name it…" on an approval that would START a project (the old front_door.js:172-178 +
 *  home.js nameAdd:303-311 + create_project.js).
 *
 *  The org chat never makes a project by itself: the owner names it first. The backend hands the
 *  card the projects a yes would start (`adds`, models.py:287-290 and 719, filled in
 *  chats.py:426-433), and the name rides with the REAL decision:
 *
 *    POST /api/chart/changes/{change_id}/decision {approve:true, names:{<ref>: name}}
 *    sutra_app/orchestrator/api/agent.py:100-107; DecisionIn agent.py:35-44 (closed: extra keys are
 *    a 422); the names are checked before the change waits its turn (_checked_names agent.py:46-60,
 *    a taken name is 409 `name_taken`).
 *
 *  Every write here is driven with a stubbed fetch (RULE 3/7): nothing reaches a live server.
 */
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { mapNeedsYou, nameAndApprove, namedAdd } from '../api/attention'
import { AttentionScreen } from '../screens/AttentionScreen'

vi.mock('../api/config', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/config')>()),
  LIVE: true,
}))

const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

/* ------------------------------ the pure parts ----------------------------- */

describe('mapNeedsYou adds / namedAdd', () => {
  const row = {
    message_id: 60,
    session_id: 'cs_org',
    kind: 'approval',
    text: 'Add a new team, Pulse, to your org?',
    options: ['Approve', 'Not now'],
    change_id: 'chg-1042',
    adds: [{ ref: 'n-pulse', name: 'Pulse' }],
    asked_at: '2026-12-03T09:00:00Z',
  }

  it('keeps the projects a yes would start, and names the change the decision goes to', () => {
    const item = mapNeedsYou(row)
    expect(item.adds).toEqual([{ ref: 'n-pulse', name: 'Pulse' }])
    expect(namedAdd(item)).toEqual({ changeId: 'chg-1042', ref: 'n-pulse', name: 'Pulse' })
  })

  it('drops an add with no ref or no name, and leaves the key out when there are none', () => {
    expect(mapNeedsYou({ ...row, adds: [{ ref: 'n-x' }, { name: 'Only a name' }] }).adds).toBeUndefined()
    expect(mapNeedsYou({ ...row, adds: [] }).adds).toBeUndefined()
    expect(namedAdd(mapNeedsYou({ ...row, adds: [] }))).toBeNull()
  })

  it('names nothing for a card that starts no project, or has no change to decide', () => {
    expect(namedAdd(mapNeedsYou({ ...row, adds: undefined }))).toBeNull()
    expect(namedAdd(mapNeedsYou({ ...row, change_id: null }))).toBeNull()
    expect(namedAdd(mapNeedsYou({ ...row, kind: 'question', dept_id: 'landing' }))).toBeNull()
  })
})

describe('nameAndApprove', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('POSTs the change decision with the owner’s name against its ref', async () => {
    const f = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({}) })
    vi.stubGlobal('fetch', f)
    await nameAndApprove('chg-1042', 'n-pulse', '  Pulse weekly  ')
    expect(f).toHaveBeenCalledWith(
      '/api/chart/changes/chg-1042/decision',
      expect.objectContaining({
        method: 'POST',
        body: '{"approve":true,"names":{"n-pulse":"Pulse weekly"}}',
      }),
    )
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

describe('"Name it…" on an approval that starts a project (served app)', () => {
  let calls: Array<{ method: string; url: string; body: unknown }> = []

  function stub(needs: unknown[], decision: () => Response = () => json(200, { change_id: 'chg-1042', applied: true })): void {
    calls = []
    vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
      calls.push({ method: init.method ?? 'GET', url, body: init.body ? JSON.parse(String(init.body)) : undefined })
      if (url === '/api/needs-you') return Promise.resolve(json(200, needs))
      if (url === '/api/heads-up') return Promise.resolve(json(200, []))
      if (url === '/api/ops/attention') return Promise.resolve(json(200, { quiet_hours: null, nudges_per_hour: 0 }))
      if (url.startsWith('/api/chart/changes/')) return Promise.resolve(decision())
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
  const posts = () => calls.filter((c) => c.method === 'POST')

  it('offers "Name it…" in place of the plain yes, and nothing is posted before the name', async () => {
    stub([NAMED_APPROVAL])
    renderScreen()
    expect(await screen.findByRole('button', { name: 'Name it…' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument()
    // "Not now" is untouched: a no is still a choice reply in the chat
    expect(screen.getByRole('button', { name: 'Not now' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Name it…' }))
    expect(screen.getByRole('textbox', { name: 'Project name' })).toHaveValue('Pulse')
    expect(posts()).toHaveLength(0)
  })

  it('rides the owner’s name with the real decision call', async () => {
    stub([NAMED_APPROVAL])
    renderScreen()
    fireEvent.click(await screen.findByRole('button', { name: 'Name it…' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Project name' }), { target: { value: 'Pulse weekly' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create project' }))

    await waitFor(() => expect(posts()).toHaveLength(1))
    expect(posts()[0]).toEqual({
      method: 'POST',
      url: '/api/chart/changes/chg-1042/decision',
      body: { approve: true, names: { 'n-pulse': 'Pulse weekly' } },
    })
    expect(await screen.findByText('Answer sent. The team is picking it up.')).toBeInTheDocument()
  })

  it('will not create a project with no name', async () => {
    stub([NAMED_APPROVAL])
    renderScreen()
    fireEvent.click(await screen.findByRole('button', { name: 'Name it…' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Project name' }), { target: { value: '   ' } })
    expect(screen.getByRole('button', { name: 'Create project' })).toBeDisabled()
    expect(posts()).toHaveLength(0)
  })

  it('says so when the server refuses the name (409 name_taken), and nothing is lost', async () => {
    stub([NAMED_APPROVAL], () =>
      json(409, { error: { code: 'name_taken', message: 'A project is already called that', details: { field: 'name' } } }),
    )
    renderScreen()
    fireEvent.click(await screen.findByRole('button', { name: 'Name it…' }))
    fireEvent.click(screen.getByRole('button', { name: 'Create project' }))
    expect(await screen.findByText('A project is already called that')).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Project name' })).toHaveValue('Pulse')
  })

  it('keeps the plain Approve button on an approval that starts nothing', async () => {
    stub([{ ...NAMED_APPROVAL, adds: [] }])
    renderScreen()
    fireEvent.click(await screen.findByRole('button', { name: 'Approve' }))
    await waitFor(() => expect(posts()).toHaveLength(1))
    expect(posts()[0].url).toBe('/api/chats/cs_org/messages')
    expect(posts()[0].body).toEqual({ text: 'Approve', choice: { message_id: 60, option: 'Approve' } })
  })
})
