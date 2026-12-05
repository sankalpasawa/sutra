/** D517 — the Start screen's "What should we make?" rides the owner's FIRST brief.
 *
 *  The screen has two send paths for a brief with no project picked (StartScreen.submit):
 *    POST /api/projects               {client_id, text, output?}                         StartBody.output
 *    POST /api/chats/cs_org/messages  {text, files?, usd_budget?, output?}               ChatPost.output
 *  (files or a Budget amount switch it to the second). The pick goes only when the OWNER chose a real type:
 *  `auto`, no choice, and the default the picker reads from the engine all leave the key out, so an ordinary
 *  brief's body is what it was before. With a project picked the pick is pinned on its team (POST /api/output)
 *  and POST /api/say carries no `output`.
 *
 *  Every send is driven with a stubbed fetch (RULE 5): nothing reaches a server, no run starts.
 *  Every test names the mutation that turns it red.
 */
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { StartScreen } from '../screens/StartScreen'
import { outputBody } from '../api/output'
import { createProject } from '../api/live'
import { sendOrgMessage } from '../api/orgChat'

vi.mock('../api/config', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/config')>()),
  LIVE: true,
}))

const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

const TYPES = [
  { name: 'website', label: 'Website', form: 'site', pin: true },
  { name: 'documents', label: 'Documents', form: 'doc', pin: true },
]

interface Call {
  method: string
  url: string
  body: unknown
}

let calls: Call[] = []
const posts = (): Call[] => calls.filter((c) => c.method === 'POST')
const CLIENT_ID = expect.stringMatching(/^[A-Za-z0-9_-]{8,64}$/)

/** `effective` is what the engine reads as the org-level default output. */
function stub(opts: { projects?: unknown[]; effective?: string } = {}): void {
  calls = []
  vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET'
    calls.push({ method, url, body: init.body ? JSON.parse(String(init.body)) : undefined })
    if (url === '/api/departments' && method === 'GET') return Promise.resolve(json(200, opts.projects ?? []))
    if (url.startsWith('/api/engine/settings')) {
      // the org-level read has no `next_run`; a team's read does (settings.py:180)
      const scoped = url.includes('?dept=')
      return Promise.resolve(
        json(200, { output_types: TYPES, effective: { output: opts.effective ?? 'auto', usd_budget: 20 }, ...(scoped ? { next_run: { output: 'auto' } } : {}) }),
      )
    }
    if (url === '/api/teams/last' && method === 'GET') return Promise.resolve(json(200, { dept: '' }))
    if (url.startsWith('/api/output')) return Promise.resolve(json(200, { ok: true, output: (JSON.parse(String(init.body)) as { type: string }).type }))
    if (url === '/api/chats/cs_org/attachments') return Promise.resolve(json(200, { id: 'f1', name: 'brief.txt', kind: 'text', size: 5 }))
    return Promise.resolve(json(200, {}))
  })
}

function renderScreen(): void {
  render(
    <MemoryRouter>
      <StartScreen />
    </MemoryRouter>,
  )
}

const picker = async (): Promise<HTMLSelectElement> => {
  const sel = (await screen.findByRole('combobox', { name: /what should we make/i })) as HTMLSelectElement
  await waitFor(() => expect(within(sel).getByRole('option', { name: 'Website' })).toBeInTheDocument())
  return sel
}
const say = (text: string): void => {
  fireEvent.change(screen.getByRole('textbox', { name: /describe what to make/i }), { target: { value: text } })
}
const start = (): void => {
  fireEvent.click(screen.getByRole('button', { name: 'Start' }))
}

afterEach(() => vi.unstubAllGlobals())

describe('outputBody (the one place that decides what goes on the wire)', () => {
  // mutation: in outputBody (api/output.ts) drop `|| v === AUTO_VALUE` -> {output: 'auto'} for 'auto' and the `auto` case goes red
  it('sends a real type and nothing else', () => {
    expect(outputBody('website')).toEqual({ output: 'website' })
    expect(outputBody(' website ')).toEqual({ output: 'website' })
    expect(outputBody('auto')).toEqual({})
    expect(Object.keys(outputBody('auto'))).toEqual([])
    expect(outputBody(null)).toEqual({})
    expect(outputBody(undefined)).toEqual({})
    expect(outputBody('')).toEqual({})
    expect(outputBody('  ')).toEqual({})
  })
})

describe('the two wire functions', () => {
  // mutation: drop `...outputBody(output)` from createProject (api/live.ts) -> the first expectation loses `output` and goes red
  it('createProject: POST /api/projects with the type, or with no key at all', async () => {
    stub()
    await createProject('a page', 'website')
    await createProject('a page', 'auto')
    await createProject('a page')
    expect(posts()).toEqual([
      { method: 'POST', url: '/api/projects', body: { client_id: CLIENT_ID, text: 'a page', output: 'website' } },
      { method: 'POST', url: '/api/projects', body: { client_id: CLIENT_ID, text: 'a page' } },
      { method: 'POST', url: '/api/projects', body: { client_id: CLIENT_ID, text: 'a page' } },
    ])
    expect(Object.keys(posts()[1].body as object)).toEqual(['client_id', 'text'])
    expect(Object.keys(posts()[2].body as object)).toEqual(['client_id', 'text'])
  })

  // mutation: drop `Object.assign(body, outputBody(output))` from sendOrgMessage (api/orgChat.ts) -> the first expectation loses `output` and goes red
  it('sendOrgMessage: POST /api/chats/cs_org/messages carries it beside the files and the dollars', async () => {
    stub()
    await sendOrgMessage('a page', [{ id: 'f1', name: 'brief.txt' }], 25, 'website')
    await sendOrgMessage('a page', [], null, 'auto')
    await sendOrgMessage('a page')
    expect(posts()).toEqual([
      { method: 'POST', url: '/api/chats/cs_org/messages', body: { text: 'a page', files: [{ id: 'f1', name: 'brief.txt' }], usd_budget: 25, output: 'website' } },
      { method: 'POST', url: '/api/chats/cs_org/messages', body: { text: 'a page' } },
      { method: 'POST', url: '/api/chats/cs_org/messages', body: { text: 'a page' } },
    ])
  })
})

describe('StartScreen — the pick rides the brief on both send paths', () => {
  // mutation: in StartScreen.submit call `createProject(brief)` instead of `createProject(brief, picked)` -> the body has no `output` and this goes red
  it('plain brief: POST /api/projects carries the type, and the picker says so', async () => {
    stub()
    renderScreen()
    const sel = await picker()
    fireEvent.change(sel, { target: { value: 'website' } })
    expect(await screen.findByText(/sent with this request: every step makes a website/i)).toBeInTheDocument()
    say('a cafe site')
    start()
    await waitFor(() => expect(posts()).toHaveLength(1))
    expect(posts()[0]).toEqual({ method: 'POST', url: '/api/projects', body: { client_id: CLIENT_ID, text: 'a cafe site', output: 'website' } })
  })

  // mutation: in StartScreen.submit call `sendOrgMessage(brief, refs, usd)` without `picked` -> the body has no `output` and this goes red
  it('a Budget amount switches the send to the org chat route, which carries the same field', async () => {
    stub()
    renderScreen()
    fireEvent.change(await picker(), { target: { value: 'documents' } })
    fireEvent.click(await screen.findByRole('button', { name: /budget, default, API price/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Custom' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Another amount, in dollars' }), { target: { value: '25' } })
    say('quarterly notes')
    start()
    await waitFor(() => expect(posts()).toHaveLength(1))
    expect(posts()[0]).toEqual({ method: 'POST', url: '/api/chats/cs_org/messages', body: { text: 'quarterly notes', usd_budget: 25, output: 'documents' } })
  })

  // mutation: as above for sendOrgMessage(brief, refs, usd, picked) -> the files body has no `output` and this goes red
  it('files switch it too: the body carries the files and the type together', async () => {
    stub()
    renderScreen()
    fireEvent.change(await picker(), { target: { value: 'website' } })
    const input = screen.getByLabelText('Choose files to attach') as HTMLInputElement
    const file = new File(['hello'], 'brief.txt', { type: 'text/plain' })
    // jsdom's File has no arrayBuffer(); the app reads the bytes with it for the upload body
    Object.defineProperty(file, 'arrayBuffer', { value: async () => new TextEncoder().encode('hello').buffer })
    fireEvent.change(input, { target: { files: [file] } })
    await waitFor(() => expect(screen.getByRole('button', { name: 'Remove brief.txt' })).toBeInTheDocument())
    say('use my brief')
    const go = screen.getByRole('button', { name: 'Start' })
    await waitFor(() => expect(go).not.toBeDisabled())
    fireEvent.click(go)
    await waitFor(() => expect(posts().some((c) => c.url === '/api/chats/cs_org/messages')).toBe(true))
    expect(posts().filter((c) => c.url === '/api/chats/cs_org/messages')).toEqual([
      { method: 'POST', url: '/api/chats/cs_org/messages', body: { text: 'use my brief', files: [{ id: 'f1', name: 'brief.txt' }], output: 'website' } },
    ])
  })

  // mutation: in outputBody (api/output.ts) drop `|| v === AUTO_VALUE` -> POST /api/projects carries `output: 'auto'` and this goes red
  it('picking "Let the team decide" again sends no field (auto is never sent)', async () => {
    stub()
    renderScreen()
    const sel = await picker()
    fireEvent.change(sel, { target: { value: 'website' } })
    fireEvent.change(sel, { target: { value: 'auto' } })
    expect(await screen.findByText(/not sent with this request/i)).toBeInTheDocument()
    say('a cafe site')
    start()
    await waitFor(() => expect(posts()).toHaveLength(1))
    expect(posts()[0].body).toEqual({ client_id: CLIENT_ID, text: 'a cafe site' })
    expect(Object.keys(posts()[0].body as object)).toEqual(['client_id', 'text'])
  })

  // mutation: make StartScreen's `picked` start as AUTO_VALUE-or-`output` (send the shown value, not the owner's pick) -> the default 'website' is sent and this goes red
  it('the default the picker READS from the engine is not a pick: nothing is sent', async () => {
    stub({ effective: 'website' })
    renderScreen()
    const sel = await picker()
    await waitFor(() => expect(sel.value).toBe('website')) // what the engine says is shown
    expect(await screen.findByText(/not sent with this request/i)).toBeInTheDocument()
    say('a cafe site')
    start()
    await waitFor(() => expect(posts()).toHaveLength(1))
    expect(posts()[0]).toEqual({ method: 'POST', url: '/api/projects', body: { client_id: CLIENT_ID, text: 'a cafe site' } })
  })

  // mutation: delete `setPicked(null)` from StartScreen.choosePick -> the pick made for the org brief is sent after the project pick is dropped again and this goes red
  it('a pick made for the org brief is dropped when a project is picked and does not come back with it', async () => {
    stub({ projects: [{ id: 'landing', name: 'Landing page', node_status: 'idle' }] })
    renderScreen()
    fireEvent.change(await picker(), { target: { value: 'website' } })
    fireEvent.click(await screen.findByRole('button', { name: /pick a project/i }))
    fireEvent.click(within(screen.getByRole('menu', { name: /where this goes/i })).getByRole('menuitemradio', { name: 'Landing page' }))
    // the held choice is stored on the team picked (existing behaviour), not sent with a brief
    await waitFor(() => expect(posts().map((c) => c.url)).toEqual(['/api/output?dept=landing']))
    // back to "no project"
    fireEvent.click(await screen.findByRole('button', { name: /landing page/i }))
    fireEvent.click(within(screen.getByRole('menu', { name: /where this goes/i })).getByRole('menuitem', { name: /new project/i }))
    await waitFor(() => expect(screen.queryByText(/^sent with this request/i)).not.toBeInTheDocument())
    say('another one')
    start()
    await waitFor(() => expect(posts()).toHaveLength(2))
    expect(posts()[1]).toEqual({ method: 'POST', url: '/api/projects', body: { client_id: CLIENT_ID, text: 'another one' } })
  })

  // mutation: in StartScreen.submit send a picked project's brief with `sendOrgMessage(brief, refs, usd, picked)` -> the second POST is /api/chats/cs_org/messages with `output` and this goes red
  it('a picked project is unchanged: the type is pinned on its team and /api/say carries no output', async () => {
    stub({ projects: [{ id: 'landing', name: 'Landing page', node_status: 'idle' }] })
    renderScreen()
    fireEvent.click(await screen.findByRole('button', { name: /pick a project/i }))
    fireEvent.click(within(screen.getByRole('menu', { name: /where this goes/i })).getByRole('menuitemradio', { name: 'Landing page' }))
    fireEvent.change(await picker(), { target: { value: 'website' } })
    await waitFor(() => expect(posts().map((c) => c.url)).toEqual(['/api/output?dept=landing']))
    expect(posts()[0].body).toEqual({ type: 'website' })
    say('ship it')
    const go = screen.getByRole('button', { name: 'Start' })
    await waitFor(() => expect(go).not.toBeDisabled())
    fireEvent.click(go)
    await waitFor(() => expect(posts()).toHaveLength(2))
    expect(posts()[1]).toEqual({ method: 'POST', url: '/api/say?dept=landing', body: { text: 'ship it' } })
  })

  // mutation: delete `setPicked(null)` after the send in StartScreen.submit -> the next brief carries the old type and this goes red
  it('the pick is for ONE request: after a send the picker is back on the default and the next brief carries nothing', async () => {
    stub()
    renderScreen()
    fireEvent.change(await picker(), { target: { value: 'website' } })
    say('first')
    start()
    await waitFor(() => expect(posts()).toHaveLength(1))
    await waitFor(() => expect(screen.getByRole('textbox', { name: /describe what to make/i })).toHaveValue(''))
    await waitFor(async () => expect((await picker()).value).toBe('auto'))
    expect(await screen.findByText(/not sent with this request/i)).toBeInTheDocument()
    say('second')
    start()
    await waitFor(() => expect(posts()).toHaveLength(2))
    expect(posts()[0].body).toEqual({ client_id: CLIENT_ID, text: 'first', output: 'website' })
    expect(posts()[1].body).toEqual({ client_id: CLIENT_ID, text: 'second' })
  })
})
