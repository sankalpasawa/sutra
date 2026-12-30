import { cleanup, render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { fetchNode, mapNode, statsText, usageText } from '../api/node'
import type { NodeDetailWire } from '../api/node'
import { NodeDrawer } from '../components/node/NodeDrawer'
import { errorEnvelope, jsonResponse, routeFetch } from '../test/liveHarness'
import type { Harness, RouteTable } from '../test/liveHarness'
import { cardMsg, cards, sessionWire } from '../test/fixtures/chatWire'
import { page, tailUrl } from '../test/sessionKit'

// ------------------------------------------------------------------ fixtures

/** A function node — shaped exactly like NodeDetail (models.py:731) with FnDetailMeta (models.py:184). */
const FN: NodeDetailWire = {
  node: {
    id: 'web.identity',
    kind: 'function',
    label: 'Identity',
    status: 'waiting',
    detail: 'Holding the brief.',
    chat_session_id: 'cs_fn_1',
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
  session: { id: 'cs_fn_1', node_id: 'web.identity', kind: 'function', title: 'Identity', writable: false, status: 'active' },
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
  node: { id: 'web', kind: 'department', label: 'Web', status: 'running', chat_session_id: 'cs_dept_1', dept_id: 'web', meta: { run_id: 'r1' } },
  session: { id: 'cs_dept_1', node_id: 'web', kind: 'department', title: 'Web', writable: true, status: 'active' },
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
    expect(v.sessionId).toBe('cs_fn_1')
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
    return { url, method: init.method ?? 'GET', token: new Headers(init.headers).get('X-Sutra-Token') }
  }

  it('GET /api/graph/nodes/{id} and maps it; a bad id is a local 404, never sent', async () => {
    const f = stubFetch(200, FN)
    const v = await fetchNode('web.identity')
    expect(sent(f)).toMatchObject({ url: '/api/graph/nodes/web.identity', method: 'GET', token: expect.any(String) })
    expect(v.goal).toBe('Keep every decision true to the client’s intent.')
    await expect(fetchNode('../etc/passwd')).rejects.toMatchObject({ status: 404 })
    expect(f).toHaveBeenCalledTimes(1)
  })
})


// ------------------------------------------------------------------ the drawer (LIVE render, fetch by exact URL)

/** The drawer inside a router (its agent link is a router <Link>), with the current location shown so a test can read it. */
function Where(): JSX.Element {
  const l = useLocation()
  return <output data-testid="where">{l.pathname + l.search}</output>
}
function renderDrawer(nodeId: string, onClose: () => void = () => {}): HTMLElement {
  return render(
    <MemoryRouter initialEntries={['/agent-org']}>
      <NodeDrawer nodeId={nodeId} onClose={onClose} />
      <Where />
    </MemoryRouter>,
  ).container
}

const FN_SID = 'cs_fn_1'
const DEPT_SID = 'cs_dept_1'
const nodeUrl = (id: string): string => `GET /api/graph/nodes/${id}`
const sessionUrl = (sid: string): string => `GET /api/chats/${sid}`
const messagesUrl = (sid: string): string => `GET /api/chats/${sid}/messages?after=0&limit=200`

/** The session row a node's chat has (kind/writable decide the composer) as GET /api/chats/{sid} answers it. */
const fnSession = sessionWire({ id: FN_SID, node_id: 'web.identity', kind: 'function', title: 'Identity', writable: false })
const deptSession = (writable: boolean) => sessionWire({ id: DEPT_SID, node_id: 'web', kind: 'department', title: 'Web', writable })

/** A node with no chat session at all: the wire says `chat_session_id` is empty. */
const NO_SESSION: NodeDetailWire = {
  ...DEPT,
  node: { ...DEPT.node, chat_session_id: null },
  session: null,
}

let h: Harness
const mount = (table: RouteTable): void => {
  h = routeFetch(table)
}
afterEach(() => {
  cleanup()
  h?.restore()
  // the stub rejects any URL not in its table, and app code may swallow that: assert none was asked for.
  expect(h?.unmatched() ?? []).toEqual([])
})
/** A team node also lists its standing rules (StandingRules, GET /api/departments/{id}/rules). */
const RULES = { 'GET /api/departments/web/rules': { rules: [], max_rules: 10, max_chars: 200, full: false, pack: null, rev: 'r0' } }
/** A node the engine reports running asks its team's quiet verdict (D621, the one read the graph and the cards share): GET /api/state?dept=. A run with something active has none. */
const STATE = { 'GET /api/state?dept=web&since=1000000000': { status: 'running' } }
/** A chat that is part of a team also asks who else of the team can be talked to (GET /api/teams/{id}/agents). */
const AGENTS = { 'GET /api/teams/web/agents': [] }
const urls = (): string[] => h.calls().map((c) => `${c.method} ${c.url}`)

describe('NodeDrawer in the served app', () => {
  it('loads the node and shows the Details tab — goal, task, atoms, hands-to; no sample', async () => {
    mount({ [nodeUrl('web.identity')]: FN })
    renderDrawer('web.identity')

    expect(await screen.findByRole('heading', { name: 'Identity · Client Lead' })).toBeInTheDocument()
    expect(screen.getByText('Keep every decision true to the client’s intent.')).toBeInTheDocument()
    expect(screen.getByText('J2.a sets the charter')).toBeInTheDocument()
    expect(screen.getByText('Write the charter')).toBeInTheDocument()
    expect(screen.getByText('Adaptation · Strategist')).toBeInTheDocument()
    expect(screen.getByText('12 calls · $0.42 · 7,000 in / 2,120 out tokens')).toBeInTheDocument()
    // the details tab reads the node and nothing else (no chat, no transcript)
    expect(urls()).toEqual([nodeUrl('web.identity')])
  })

  it('has the tabs Details | Chat | Session', async () => {
    mount({ [nodeUrl('web.identity')]: FN })
    renderDrawer('web.identity')
    await screen.findByRole('heading', { name: 'Identity · Client Lead' })
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Details', 'Chat', 'Session'])
    expect(screen.getByRole('tab', { name: 'Details' })).toHaveAttribute('aria-selected', 'true')
  })

  it('the Chat tab is the shared LiveChat: it reads exactly the session and the messages of the node chat', async () => {
    mount({
      [nodeUrl('web.identity')]: FN,
      ...AGENTS,
      [sessionUrl(FN_SID)]: fnSession,
      [messagesUrl(FN_SID)]: { messages: [], next_after: 0 },
    })
    const root = renderDrawer('web.identity')
    await screen.findByRole('heading', { name: 'Identity · Client Lead' })
    fireEvent.click(screen.getByRole('tab', { name: 'Chat' }))

    expect(await screen.findByText('Nothing was said here yet.')).toBeInTheDocument()
    expect(root.querySelector('aside.chat')).not.toBeNull()
    // the session row and the messages load side by side: the set is exact, their order is not
    expect(urls()[0]).toBe(nodeUrl('web.identity'))
    expect(urls().slice(1).sort()).toEqual([messagesUrl(FN_SID), sessionUrl(FN_SID), 'GET /api/teams/web/agents'].sort())
  })

  it('the Session tab reads the node session transcript (the newest 100 events) and draws the shared AgentSession', async () => {
    mount({
      [nodeUrl('web.identity')]: FN,
      [tailUrl(FN_SID)]: page({ session_id: FN_SID, events: [], size: 0 }),
    })
    const root = renderDrawer('web.identity')
    await screen.findByRole('heading', { name: 'Identity · Client Lead' })
    fireEvent.click(screen.getByRole('tab', { name: 'Session' }))

    await waitFor(() => expect(urls()).toContain(tailUrl(FN_SID)))
    expect(root.querySelector('.agent-session')).not.toBeNull()
    expect(urls()).toEqual([nodeUrl('web.identity'), tailUrl(FN_SID)])
  })

  it('an atom card in the chat shows its label and goal; no message body is empty (no hollow pill)', async () => {
    mount({
      [nodeUrl('web.identity')]: FN,
      ...AGENTS,
      [sessionUrl(FN_SID)]: fnSession,
      [messagesUrl(FN_SID)]: { messages: [cardMsg(1, cards.atom, { session_id: FN_SID, who: 'Identity' })], next_after: 1 },
    })
    const root = renderDrawer('web.identity')
    await screen.findByRole('heading', { name: 'Identity · Client Lead' })
    fireEvent.click(screen.getByRole('tab', { name: 'Chat' }))

    expect(await screen.findByText('Check links')).toBeInTheDocument()
    expect(screen.getByText('Every link opens')).toBeInTheDocument()
    const bodies = Array.from(root.querySelectorAll('[data-mid]'))
    expect(bodies.length).toBeGreaterThan(0)
    for (const b of bodies) expect((b.textContent ?? '').trim()).not.toBe('')
  })

  it('a read-only chat keeps the read-only footer and draws no message box', async () => {
    mount({
      [nodeUrl('web')]: DEPT,
      ...RULES,
      ...STATE,
      ...AGENTS,
      [sessionUrl(DEPT_SID)]: deptSession(false),
      [messagesUrl(DEPT_SID)]: { messages: [], next_after: 0 },
    })
    renderDrawer('web')
    await screen.findByRole('heading', { name: 'Web' })
    fireEvent.click(screen.getByRole('tab', { name: 'Chat' }))

    expect(await screen.findByText('This chat can be read, not written in.')).toBeInTheDocument()
    expect(screen.queryByRole('textbox')).toBeNull()
  })

  it('a writable chat shows its message box and sends nothing until the owner does', async () => {
    mount({
      [nodeUrl('web')]: DEPT,
      ...RULES,
      ...STATE,
      ...AGENTS,
      [sessionUrl(DEPT_SID)]: deptSession(true),
      [messagesUrl(DEPT_SID)]: { messages: [], next_after: 0 },
    })
    renderDrawer('web')
    await screen.findByRole('heading', { name: 'Web' })
    fireEvent.click(screen.getByRole('tab', { name: 'Chat' }))

    expect(await screen.findByRole('textbox', { name: 'Message Web' })).toBeInTheDocument()
    // a node's chat answers here to begin with (the company's chat would send the words to the team); the choice stands in the menu under its name
    fireEvent.click(screen.getByRole('button', { name: /^Web/ }))
    const where = within(await screen.findByRole('menu', { name: 'This chat' })).getByRole('radiogroup', { name: 'Where your words go' })
    expect(within(where).getByRole('radio', { name: 'Answered here' })).toBeChecked()
    expect(within(where).getByRole('radio', { name: 'To the team' })).not.toBeChecked()
    expect(h.calls().every((c) => c.method === 'GET')).toBe(true)
  })

  it('a function node chat takes notes (steer), not messages', async () => {
    mount({
      [nodeUrl('web.identity')]: FN,
      ...AGENTS,
      [sessionUrl(FN_SID)]: fnSession,
      [messagesUrl(FN_SID)]: { messages: [], next_after: 0 },
    })
    renderDrawer('web.identity')
    await screen.findByRole('heading', { name: 'Identity · Client Lead' })
    fireEvent.click(screen.getByRole('tab', { name: 'Chat' }))

    expect(await screen.findByRole('textbox')).toHaveAttribute('placeholder', 'A note for the Identity, read at the next step…')
    fireEvent.click(screen.getByRole('button', { name: /^Identity/ }))
    expect(within(await screen.findByRole('menu', { name: 'This chat' })).queryByRole('radiogroup')).toBeNull()
  })

  it('a node with no session says so on both tabs and makes no chat or transcript request', async () => {
    mount({ [nodeUrl('web')]: NO_SESSION, ...RULES, ...STATE })
    renderDrawer('web')
    await screen.findByRole('heading', { name: 'Web' })

    fireEvent.click(screen.getByRole('tab', { name: 'Chat' }))
    expect(screen.getByText('This node has no chat yet.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('tab', { name: 'Session' }))
    expect(screen.getByText('This node has no chat yet.')).toBeInTheDocument()
    // let any stray effect fire before counting
    await new Promise((r) => setTimeout(r, 20))
    expect(urls().filter((u) => u.includes('/api/chats'))).toEqual([])
    expect(urls()).toEqual([nodeUrl('web'), 'GET /api/departments/web/rules', 'GET /api/state?dept=web&since=1000000000'])
  })

  it('Esc and the close button both call onClose', async () => {
    mount({ [nodeUrl('web.identity')]: FN })
    const onClose = vi.fn()
    renderDrawer('web.identity', onClose)
    await screen.findByRole('heading', { name: 'Identity · Client Lead' })

    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(onClose).toHaveBeenCalledTimes(2)
  })

  it('a failed read is an honest error with Try again, never a sample node; Try again reads the same URL once more', async () => {
    let answer: () => Response = () => errorEnvelope(500, 'internal', 'The graph could not be read.')
    mount({ [nodeUrl('web.identity')]: () => answer() })
    renderDrawer('web.identity')

    expect(await screen.findByRole('alert')).toHaveTextContent('The graph could not be read.')
    // nothing of the old sample node ("Identity", "the charter") is drawn
    expect(screen.queryByRole('heading', { name: /Identity/ })).toBeNull()
    expect(screen.queryByText(/charter/)).toBeNull()

    answer = () => jsonResponse(FN)
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('heading', { name: 'Identity · Client Lead' })).toBeInTheDocument()
    expect(urls()).toEqual([nodeUrl('web.identity'), nodeUrl('web.identity')])
  })

  it('a 404 is an honest "no longer exists", never a sample node', async () => {
    mount({ [nodeUrl('gone')]: () => new Response(JSON.stringify({ error: { code: 'not_found', message: 'that node' } }), { status: 404, headers: { 'Content-Type': 'application/json' } }) })
    renderDrawer('gone')
    expect(await screen.findByText('This node no longer exists.')).toBeInTheDocument()
  })

  it("a function node's agent link goes to its agent panel on the team page, never an old server page", async () => {
    const adaptation: NodeDetailWire = {
      ...FN,
      node: { ...FN.node, id: 'web-design.adaptation', label: 'Adaptation', fn: 'adaptation', dept_id: 'web-design' },
    }
    mount({ [nodeUrl('web-design.adaptation')]: adaptation })
    renderDrawer('web-design.adaptation')
    await screen.findByRole('heading', { name: 'Adaptation · Strategist' })
    const link = screen.getByRole('link', { name: 'Go to the Adaptation agent' })
    expect(link.getAttribute('href')).toBe('/team/web-design?agent=adaptation')
    expect(document.querySelectorAll('a[href^="/d/"]')).toHaveLength(0)
    fireEvent.click(link)
    expect(screen.getByTestId('where').textContent).toBe('/team/web-design?agent=adaptation')
  })

  it('a team node has no agent link', async () => {
    mount({ [nodeUrl('web')]: DEPT, ...RULES, ...STATE })
    renderDrawer('web')
    await screen.findByRole('heading', { name: 'Web' })
    expect(screen.queryByRole('link', { name: /^Go to the/ })).toBeNull()
  })
})

// every .ts/.tsx/.css under src as text (this file is skipped: it names the words it forbids).
const sourceText = import.meta.glob('../**/*.{ts,tsx,css}', { query: '?raw', import: 'default', eager: true }) as Record<string, string>

describe('the second chat stack is gone', () => {
  it('no ChatTab, mockMessages, fetchMessages or nd-msg/nd-composer styles remain in src', () => {
    const banned = [/\bChatTab\b/, /\bmockMessages\b/, /\bfetchMessages\b/, /\bmapMessages\b/, /\bpostMessage\b/, /\.nd-(chat|msg|composer|send|readonly)(?![a-z])/]
    const hits: string[] = []
    const files = Object.entries(sourceText).filter(([f]) => !f.endsWith('node-drawer-live.test.tsx'))
    expect(files.length).toBeGreaterThan(100) // the glob really read src
    for (const [f, text] of files) for (const re of banned) if (re.test(text)) hits.push(`${f} ${re}`)
    expect(hits).toEqual([])
  })
})
