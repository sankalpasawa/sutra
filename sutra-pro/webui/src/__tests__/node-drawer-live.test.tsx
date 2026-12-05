import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { ApiError } from '../api/client'
import {
  fetchMessages,
  fetchNode,
  mapMessages,
  mapNode,
  mockMessages,
  mockNode,
  postMessage,
  statsText,
  usageText,
} from '../api/node'
import type { NodeDetailWire } from '../api/node'
import { NodeDrawer } from '../components/node/NodeDrawer'

// The served app's path (LIVE): the hook + chat tab read the real routes; fetch is stubbed here, so no server is reached.
vi.mock('../api/config', async (importOriginal) => ({ ...(await importOriginal<typeof import('../api/config')>()), LIVE: true }))

// ------------------------------------------------------------------ fixtures

/** A function node — shaped exactly like NodeDetail (models.py:731) with FnDetailMeta (models.py:184). */
const FN: NodeDetailWire = {
  node: {
    id: 'web.identity',
    kind: 'function',
    label: 'Identity',
    status: 'waiting',
    detail: 'Holding the brief.',
    chat_session_id: 'cs_0123456789ab',
    dept_id: 'web',
    fn: 'identity',
    meta: {
      goal: 'Keep every decision true to the client’s intent.',
      task: 'J2.a sets the charter',
      context: ['charter', 'chat'],
      constraints: ['Never widen the scope'],
      wait_on: 'adaptation',
      hands_to: ['adaptation', 'audit'],
      stats: { calls: 12, seconds: 41, tokens_in: 7000, tokens_out: 2120, atoms_open: 1, atoms_closed: 5, atoms_failed: 1, atoms_total: 7 },
    },
  },
  session: { id: 'cs_0123456789ab', node_id: 'web.identity', kind: 'function', title: 'Identity', writable: false, status: 'active' },
  atoms: [
    { id: 'r1:W-1.a1', schema: 'work-atom/0.3', node_id: 'web.identity', state: 'open', goal: 'Write the charter', attempt: 2, ts_open: '2026-12-03T09:00:00Z', body: { constraints: ['Stay in the brief'] }, usage: { calls: 3, usd: 0.12 } },
    { id: 'r1:W-0.a1', schema: 'work-atom/0.3', node_id: 'web.identity', state: 'closed', goal: 'Read the brief', attempt: 1, ts_open: '2026-12-03T08:40:00Z', ts_closed: '2026-12-03T08:52:00Z', body: {}, usage: {} },
  ],
  usage_total: { calls: 12, usd: 0.42, tokens_in: 7000, tokens_out: 2120 },
  task: { id: 'tsk_0123456789ab', dept_name: 'Web', title: 'Build the landing page', status: 'running', outcome: '' },
  archived_chats: [],
}

/** A department node with a writable chat session (so the composer is live). */
const DEPT: NodeDetailWire = {
  node: { id: 'web', kind: 'department', label: 'Web', status: 'running', chat_session_id: 'cs_aaaaaaaaaaaa', dept_id: 'web', meta: { run_id: 'r1' } },
  session: { id: 'cs_aaaaaaaaaaaa', node_id: 'web', kind: 'department', title: 'Web', writable: true, status: 'active' },
  atoms: [],
  usage_total: { calls: 5, usd: 1.5 },
  task: null,
  archived_chats: [],
}

// ------------------------------------------------------------------ pure mappers

describe('mapNode', () => {
  it('reads a function node faithfully: persona title, the seven meta keys, usage and stats', () => {
    const v = mapNode(FN)
    expect(v.title).toBe('Identity · Client Lead')
    expect(v.isFunction).toBe(true)
    expect(v.fn).toBe('identity')
    expect(v.goal).toBe('Keep every decision true to the client’s intent.')
    expect(v.task).toBe('J2.a sets the charter')
    expect(v.context).toEqual(['charter', 'chat'])
    expect(v.constraints).toEqual(['Never widen the scope'])
    expect(v.handsTo).toEqual(['Adaptation · Strategist', 'Audit · Quality Reviewer'])
    // waiting function names who it waits on
    expect(v.statusWord).toBe('waiting on Strategist')
    expect(v.usage).toBe('12 calls · $0.42 · 7,000 in / 2,120 out tokens')
    expect(v.stats).toBe('12 calls, 41 s, 1 atom open, 5 closed, 1 failed')
    expect(v.sessionId).toBe('cs_0123456789ab')
    expect(v.writable).toBe(false)
    expect(v.liveTask).toEqual({ title: 'Build the landing page', status: 'running', outcome: '' })
  })

  it('orders atoms open-first then newest, and maps each one', () => {
    const v = mapNode(FN)
    expect(v.atoms.map((a) => a.state)).toEqual(['open', 'closed'])
    expect(v.atoms[0]).toMatchObject({ shortId: 'W-1.a1', stateWord: 'OPEN', attempt: 2, constraints: ['Stay in the brief'], usage: '3 calls · $0.12' })
    expect(v.atomsTotal).toBe(7)
  })

  it('invents nothing for a bare department node: no goal/context/hands-to, not a function', () => {
    const v = mapNode(DEPT)
    expect(v.isFunction).toBe(false)
    expect(v.fn).toBeNull()
    expect(v.title).toBe('Web')
    expect(v.goal).toBe('')
    expect(v.handsTo).toEqual([])
    expect(v.atoms).toEqual([])
    expect(v.writable).toBe(true)
    expect(v.statusWord).toBe('running now')
  })
})

describe('usageText / statsText', () => {
  it('leaves out missing parts and never fabricates a figure', () => {
    expect(usageText({ calls: 1 })).toBe('1 call')
    expect(usageText({ usd: 0 })).toBe('$0.00')
    expect(usageText({ usd: 0.004 })).toBe('under $0.01')
    expect(usageText({})).toBe('')
    expect(usageText(null)).toBe('')
    expect(statsText({ calls: 0, atoms_open: 0, atoms_closed: 0 })).toBe('0 calls, 0 s, 0 atoms open, 0 closed')
  })
})

describe('mapMessages', () => {
  it('maps the wire rows and flags an error turn, inventing none', () => {
    const v = mapMessages({
      messages: [
        { id: 1, session_id: 'cs_0123456789ab', role: 'user', who: 'You', kind: 'text', text: 'Hi', state: 'ok', at: '2026-12-03T08:41:00Z' },
        { id: 2, session_id: 'cs_0123456789ab', role: 'agent', who: 'Identity', kind: 'error', text: 'failed', state: 'error', at: '2026-12-03T08:42:00Z' },
      ],
      next_after: 2,
    })
    expect(v).toHaveLength(2)
    expect(v[0]).toMatchObject({ id: '1', role: 'user', who: 'You', text: 'Hi', errored: false })
    expect(v[1].errored).toBe(true)
    expect(mapMessages(null)).toEqual([])
  })
})

describe('the mock (vite dev / tests only)', () => {
  it('is synchronous and maps to a ready function node', () => {
    const v = mapNode(mockNode('web.identity'))
    expect(v.isFunction).toBe(true)
    expect(v.goal.length).toBeGreaterThan(0)
    expect(mapMessages(mockMessages()).length).toBe(2)
  })
})

// ------------------------------------------------------------------ routes (fetch stubbed: nothing reaches a server)

describe('the routes', () => {
  afterEach(() => vi.unstubAllGlobals())

  function stubFetch(status: number, body: unknown) {
    const f = vi.fn().mockResolvedValue({ ok: status < 400, status, json: async () => body })
    vi.stubGlobal('fetch', f)
    return f
  }
  const sent = (f: ReturnType<typeof vi.fn>, i = 0) => {
    const [url, init] = f.mock.calls[i] as [string, RequestInit]
    return { url, method: init.method ?? 'GET', token: new Headers(init.headers).get('X-Sutra-Token'), body: init.body ? JSON.parse(String(init.body)) : undefined }
  }

  it('GET /api/graph/nodes/{id} and maps it; a bad id is a local 404, never sent', async () => {
    const f = stubFetch(200, FN)
    const v = await fetchNode('web.identity')
    expect(sent(f)).toMatchObject({ url: '/api/graph/nodes/web.identity', method: 'GET', token: expect.any(String) })
    expect(v.goal).toBe('Keep every decision true to the client’s intent.')
    await expect(fetchNode('../etc/passwd')).rejects.toMatchObject({ status: 404 })
    expect(f).toHaveBeenCalledTimes(1)
  })

  it('GET /api/chats/{sid}/messages, oldest first, with ?after when paging', async () => {
    const f = stubFetch(200, { messages: [{ id: 7, session_id: 'cs_0123456789ab', role: 'agent', who: 'Identity', kind: 'text', text: 'Hello', state: 'ok', at: '2026-12-03T08:42:00Z' }], next_after: 7 })
    const r = await fetchMessages('cs_0123456789ab')
    expect(sent(f).url).toBe('/api/chats/cs_0123456789ab/messages')
    expect(r.messages[0]).toMatchObject({ id: '7', text: 'Hello' })
    expect(r.nextAfter).toBe(7)
    await fetchMessages('cs_0123456789ab', 7)
    expect(sent(f, 1).url).toBe('/api/chats/cs_0123456789ab/messages?after=7')
  })

  it('POST /api/chats/{sid}/messages sends exactly {text} with the launch token', async () => {
    const f = stubFetch(202, { message_id: 9, turn: 'queued' })
    await postMessage('cs_aaaaaaaaaaaa', 'Make the hero bolder')
    expect(sent(f)).toMatchObject({
      url: '/api/chats/cs_aaaaaaaaaaaa/messages',
      method: 'POST',
      token: expect.any(String),
      body: { text: 'Make the hero bolder' },
    })
  })

  it("rejects with the server's own words from the error envelope", async () => {
    stubFetch(403, { error: { code: 'read_only', message: 'This chat is read-only', details: {} } })
    await expect(postMessage('cs_0123456789ab', 'hi')).rejects.toMatchObject({ status: 403, message: 'This chat is read-only' })
    expect(ApiError).toBeDefined()
  })
})

// ------------------------------------------------------------------ the drawer (LIVE render, fetch stubbed)

interface Call {
  method: string
  url: string
  body: unknown
}
const json = (status: number, body: unknown): Response => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

/** The drawer inside a router (its agent link is a router <Link>), with the current location shown so a test can read it. */
function Where(): JSX.Element {
  const l = useLocation()
  return <output data-testid="where">{l.pathname + l.search}</output>
}
function renderDrawer(nodeId: string, onClose: () => void = () => {}): void {
  render(
    <MemoryRouter initialEntries={['/agent-org']}>
      <NodeDrawer nodeId={nodeId} onClose={onClose} />
      <Where />
    </MemoryRouter>,
  )
}

describe('NodeDrawer in the served app', () => {
  let calls: Call[] = []
  let answer: (c: Call) => Response | undefined = () => undefined

  beforeEach(() => {
    calls = []
    answer = () => undefined
    vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
      const call = { method: init.method ?? 'GET', url, body: init.body ? JSON.parse(String(init.body)) : undefined }
      calls.push(call)
      return Promise.resolve(answer(call) ?? json(500, { error: { code: 'internal', message: 'unexpected call' } }))
    })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('loads the node and shows the Details tab — goal, task, atoms, hands-to; no sample', async () => {
    answer = (c) => (c.url === '/api/graph/nodes/web.identity' ? json(200, FN) : undefined)
    renderDrawer('web.identity')

    expect(await screen.findByRole('heading', { name: 'Identity · Client Lead' })).toBeInTheDocument()
    expect(screen.getByText('Keep every decision true to the client’s intent.')).toBeInTheDocument()
    expect(screen.getByText('J2.a sets the charter')).toBeInTheDocument()
    expect(screen.getByText('Write the charter')).toBeInTheDocument()
    expect(screen.getByText('Adaptation · Strategist')).toBeInTheDocument()
    expect(screen.getByText('12 calls · $0.42 · 7,000 in / 2,120 out tokens')).toBeInTheDocument()
  })

  it('reads the function chat but shows it read-only (no composer), per the backend', async () => {
    answer = (c) => {
      if (c.url === '/api/graph/nodes/web.identity') return json(200, FN)
      if (c.url === '/api/chats/cs_0123456789ab/messages') return json(200, { messages: [{ id: 1, session_id: 'cs_0123456789ab', role: 'agent', who: 'Identity', kind: 'text', text: 'The one goal is the waitlist.', state: 'ok', at: '2026-12-03T08:42:00Z' }], next_after: 1 })
      return undefined
    }
    renderDrawer('web.identity')
    await screen.findByRole('heading', { name: 'Identity · Client Lead' })
    fireEvent.click(screen.getByRole('tab', { name: 'Chat' }))

    expect(await screen.findByText('The one goal is the waitlist.')).toBeInTheDocument()
    expect(screen.getByText(/read-only/i)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Send' })).not.toBeInTheDocument()
  })

  it('wires the composer on a writable chat: typing + submit POSTs exactly {text}, nothing before', async () => {
    answer = (c) => {
      if (c.url === '/api/graph/nodes/web') return json(200, DEPT)
      if (c.url === '/api/chats/cs_aaaaaaaaaaaa/messages' && c.method === 'GET') return json(200, { messages: [], next_after: 0 })
      if (c.url === '/api/chats/cs_aaaaaaaaaaaa/messages' && c.method === 'POST') return json(202, { message_id: 9, turn: 'queued' })
      return undefined
    }
    renderDrawer('web')
    await screen.findByRole('heading', { name: 'Web' })
    fireEvent.click(screen.getByRole('tab', { name: 'Chat' }))
    expect(await screen.findByText('No messages yet.')).toBeInTheDocument()

    // nothing has POSTed yet
    expect(calls.some((c) => c.method === 'POST')).toBe(false)

    fireEvent.change(screen.getByRole('textbox', { name: 'Message Web' }), { target: { value: 'Make the hero bolder' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))

    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url === '/api/chats/cs_aaaaaaaaaaaa/messages')).toBe(true))
    const post = calls.find((c) => c.method === 'POST')!
    expect(post.body).toEqual({ text: 'Make the hero bolder' })
    expect(screen.getByText('Make the hero bolder')).toBeInTheDocument() // optimistic echo
  })

  it('Esc and the close button both call onClose', async () => {
    answer = (c) => (c.url === '/api/graph/nodes/web.identity' ? json(200, FN) : undefined)
    const onClose = vi.fn()
    renderDrawer('web.identity', onClose)
    await screen.findByRole('heading', { name: 'Identity · Client Lead' })

    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(onClose).toHaveBeenCalledTimes(2)
  })

  it('a 404 is an honest "no longer exists", never a sample node', async () => {
    answer = (c) => (c.url === '/api/graph/nodes/gone' ? json(404, { error: { code: 'not_found', message: 'that node' } }) : undefined)
    renderDrawer('gone')
    expect(await screen.findByText('This node no longer exists.')).toBeInTheDocument()
  })

  it("a function node's agent link goes to its agent panel on the team page, never an old server page", async () => {
    const adaptation: NodeDetailWire = {
      ...FN,
      node: { ...FN.node, id: 'web-design.adaptation', label: 'Adaptation', fn: 'adaptation', dept_id: 'web-design' },
    }
    answer = (c) => (c.url === '/api/graph/nodes/web-design.adaptation' ? json(200, adaptation) : undefined)
    renderDrawer('web-design.adaptation')
    await screen.findByRole('heading', { name: 'Adaptation · Strategist' })
    const link = screen.getByRole('link', { name: 'Go to the Adaptation agent' })
    expect(link.getAttribute('href')).toBe('/team/web-design?agent=adaptation')
    expect(document.querySelectorAll('a[href^="/d/"]')).toHaveLength(0)
    fireEvent.click(link)
    expect(screen.getByTestId('where').textContent).toBe('/team/web-design?agent=adaptation')
  })

  it('a team node has no agent link', async () => {
    answer = (c) => (c.url === '/api/graph/nodes/web' ? json(200, DEPT) : undefined)
    renderDrawer('web')
    await screen.findByRole('heading', { name: 'Web' })
    expect(screen.queryByRole('link', { name: /^Go to the/ })).toBeNull()
  })
})
