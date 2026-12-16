/** D517 — the Start screen's "What should we make?" and the output type.
 *
 *  The two wire functions still carry the owner's pick when it is a real type:
 *    POST /api/projects               {client_id, text, output?}                         StartBody.output
 *    POST /api/chats/cs_org/messages  {text, files?, usd_budget?, output?}               ChatPost.output
 *  `auto`, no choice, and the default the picker reads from the engine all leave the key out. Multi-team plans
 *  were removed, so the Start screen no longer sends a brief with no project picked on either route: it asks
 *  for a project instead. With a project picked the pick is pinned on its team (POST /api/output) and
 *  POST /api/say carries no `output`.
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

describe('StartScreen — the output pick and where a brief goes', () => {
  // mutation: in StartScreen.submit send a brief with no project picked anywhere (POST /api/projects or the org chat) -> a POST is seen and this goes red
  it('with no project picked, a brief with a type chosen is not sent: the owner is asked for a project', async () => {
    stub()
    renderScreen()
    fireEvent.change(await picker(), { target: { value: 'website' } })
    say('a cafe site')
    start()
    expect(await screen.findByText('Pick a project for this request, or make a New project.')).toBeInTheDocument()
    expect(posts()).toEqual([])
  })

  // mutation: delete `setPicked(null)` from StartScreen.choosePick -> the pick made with no project comes back (still "sent with this request") after the project pick is dropped again and this goes red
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
    fireEvent.click(within(screen.getByRole('menu', { name: /where this goes/i })).getByRole('menuitem', { name: /^no project/i }))
    await waitFor(() => expect(screen.queryByText(/^sent with this request/i)).not.toBeInTheDocument())
    expect(posts().map((c) => c.url)).toEqual(['/api/output?dept=landing'])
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
})
