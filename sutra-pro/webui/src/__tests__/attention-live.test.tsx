import { render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import {
  answerQuestion,
  decideCard,
  decideSession,
  mapHeadsUp,
  mapNeedsYou,
  optionText,
  questionBody,
  retryTask,
  waitedWords,
} from '../api/attention'
import { AttentionScreen } from '../screens/AttentionScreen'

// The served app (LIVE), with fetch stubbed: every call is answered here and recorded.
vi.mock('../api/config', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/config')>()),
  LIVE: true,
}))

/* ------------------------------- pure mappers ------------------------------ */

describe('mapNeedsYou', () => {
  it('maps a question faithfully (NeedsYouOut -> NeedsYouItem), options and all', () => {
    const item = mapNeedsYou({
      message_id: 42,
      session_id: 'cs_dept_inbox',
      kind: 'question',
      dept_id: 'inbox',
      dept_name: 'Inbox digest',
      text: 'Keep working, or take it as it is?\nOption 1: Keep working\nOption 2: Take it as it is',
      options: ['Keep working', 'Take it as it is'],
      asked_at: '2026-12-04T09:00:00Z',
      waiting_s: 240,
      stale: false,
    })
    expect(item).toEqual({
      messageId: 42,
      sessionId: 'cs_dept_inbox',
      kind: 'question',
      deptId: 'inbox',
      deptName: 'Inbox digest',
      text: 'Keep working, or take it as it is?\nOption 1: Keep working\nOption 2: Take it as it is',
      options: ['Keep working', 'Take it as it is'],
      askedAt: '2026-12-04T09:00:00Z',
      waitingS: 240,
      stale: false,
      changeId: null,
    })
  })

  it('keeps an approval change_id, and falls back deptName -> dept_id, unknown kind -> question', () => {
    expect(mapNeedsYou({ message_id: 60, session_id: 'cs_org', kind: 'approval', text: 'OK?', options: ['Yes', 'No'], change_id: 'chg-1', asked_at: '' }).changeId).toBe('chg-1')
    expect(mapNeedsYou({ message_id: 1, session_id: 's', kind: 'question', dept_id: 'd', asked_at: '' }).deptName).toBe('d')
    expect(mapNeedsYou({ message_id: 1, session_id: 's', kind: 'weird', asked_at: '' }).kind).toBe('question')
  })
})

describe('mapHeadsUp', () => {
  it('maps a problem faithfully (HeadsUpOut -> HeadsUpRow) and keeps project_id when present', () => {
    const row = mapHeadsUp({
      kind: 'finished',
      tone: 'ok',
      task_id: 'tsk_2a3b4c5d6e7f',
      dept_id: 'digest',
      dept_name: 'Inbox digest',
      title: 'Build the digest',
      status: 'done',
      text: 'Inbox digest finished "Build the digest"',
      at: '2026-12-04T06:10:00Z',
      since_s: 12600,
      retry: false,
      project_id: 'prj_9f8e7d6c5b4a',
    })
    expect(row.projectId).toBe('prj_9f8e7d6c5b4a')
    expect(row.kind).toBe('finished')
    expect(row.deptName).toBe('Inbox digest')
  })

  it('leaves project_id null when the wire omits it (ordinary task)', () => {
    expect(mapHeadsUp({ kind: 'problem', tone: 'err', task_id: 't', dept_id: 'd' }).projectId).toBeNull()
  })
})

describe('questionBody / waitedWords / optionText', () => {
  it('strips the trailing numbered-option run so the question reads clean', () => {
    expect(questionBody('Keep working, or take it as it is?\nOption 1: Keep working\nOption 2: Take it as it is')).toBe(
      'Keep working, or take it as it is?',
    )
    expect(questionBody('What headline?')).toBe('What headline?')
  })
  it('turns waited seconds into a short label', () => {
    expect(waitedWords(30)).toBe('just now')
    expect(waitedWords(240)).toBe('4m')
    expect(waitedWords(7200)).toBe('2h')
    expect(waitedWords(90000)).toBe('1d')
    expect(waitedWords(null)).toBe('')
  })
  it('numbers option buttons from 1 (home.js answerFront)', () => {
    expect(optionText(0)).toBe('Option 1')
    expect(optionText(1)).toBe('Option 2')
  })
})

/* --------------------- answer writes (stubbed fetch) ----------------------- */

describe('answer writes post the exact method + path + body', () => {
  afterEach(() => vi.unstubAllGlobals())
  function stubFetch() {
    const f = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({}) })
    vi.stubGlobal('fetch', f)
    return f
  }

  it('answerQuestion -> POST /api/chats/{sid}/messages {text}', async () => {
    const f = stubFetch()
    await answerQuestion('cs_dept_inbox', 'Option 2')
    expect(f).toHaveBeenCalledWith(
      '/api/chats/cs_dept_inbox/messages',
      expect.objectContaining({ method: 'POST', body: '{"text":"Option 2"}' }),
    )
  })

  it('decideCard -> POST /api/chats/{sid}/messages {text, choice:{message_id, option}}', async () => {
    const f = stubFetch()
    await decideCard('cs_org', 60, 'Approve')
    expect(f).toHaveBeenCalledWith(
      '/api/chats/cs_org/messages',
      expect.objectContaining({ method: 'POST', body: '{"text":"Approve","choice":{"message_id":60,"option":"Approve"}}' }),
    )
  })

  it('decideSession routes a node_approval to cs_org, and a chart approval to its own session', () => {
    // a node_approval card's own session is a node session (would drop the choice); the org
    // session answers it, the way the old front door did. A chart approval already carries cs_org.
    expect(decideSession({ kind: 'node_approval', sessionId: 'cs_dept_inbox' })).toBe('cs_org')
    expect(decideSession({ kind: 'approval', sessionId: 'cs_org' })).toBe('cs_org')
    expect(decideSession({ kind: 'question', sessionId: 'cs_dept_inbox' })).toBe('cs_dept_inbox')
  })

  it('retryTask -> POST /api/tasks/{id}/retry (no body)', async () => {
    const f = stubFetch()
    await retryTask('tsk_0a1b2c3d4e5f')
    expect(f).toHaveBeenCalledWith(
      '/api/tasks/tsk_0a1b2c3d4e5f/retry',
      expect.objectContaining({ method: 'POST', body: undefined }),
    )
  })
})

/* ----------------------- the screen in the served app ---------------------- */

interface Call {
  method: string
  url: string
  body: unknown
}
const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

const NEEDS = [
  {
    message_id: 42,
    session_id: 'cs_dept_inbox',
    kind: 'question',
    dept_id: 'inbox',
    dept_name: 'Inbox digest',
    text: 'Keep working, or take it as it is?\nOption 1: Keep working\nOption 2: Take it as it is',
    options: ['Keep working', 'Take it as it is'],
    asked_at: '2026-12-04T09:00:00Z',
    waiting_s: 240,
    stale: false,
  },
  {
    message_id: 51,
    session_id: 'cs_dept_landing',
    kind: 'question',
    dept_id: 'landing',
    dept_name: 'Landing page',
    text: 'What headline should the hero use?',
    options: [],
    asked_at: '2026-12-04T08:40:00Z',
    waiting_s: 1500,
    stale: false,
  },
  {
    message_id: 60,
    session_id: 'cs_org',
    kind: 'approval',
    text: 'Add a new team, Pulse, to your org?',
    options: ['Approve', 'Not now'],
    change_id: 'chg-1042',
    asked_at: '2026-12-03T09:00:00Z',
    waiting_s: 90000,
    stale: true,
  },
]
const HEADS = [
  {
    kind: 'problem',
    tone: 'err',
    task_id: 'tsk_0a1b2c3d4e5f',
    dept_id: 'sorting',
    dept_name: 'Sorting',
    title: 'Sort the inbox',
    status: 'crashed',
    text: 'Sorting ran into a problem on "Sort the inbox"',
    outcome: 'the test failed twice',
    at: '2026-12-04T07:30:00Z',
    since_s: 7200,
    retry: true,
  },
  {
    kind: 'finished',
    tone: 'ok',
    task_id: 'tsk_2a3b4c5d6e7f',
    dept_id: 'digest',
    dept_name: 'Inbox digest',
    title: 'Build the digest',
    status: 'done',
    text: 'Inbox digest finished "Build the digest"',
    at: '2026-12-04T06:10:00Z',
    since_s: 12600,
    retry: false,
    project_id: 'prj_9f8e7d6c5b4a',
  },
]

describe('AttentionScreen in the served app', () => {
  let calls: Call[] = []
  beforeEach(() => {
    calls = []
    try {
      localStorage.clear()
    } catch {
      /* no store in this runner */
    }
    vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
      const call = { method: init.method ?? 'GET', url, body: init.body ? JSON.parse(String(init.body)) : undefined }
      calls.push(call)
      if (url === '/api/needs-you') return Promise.resolve(json(200, NEEDS))
      if (url === '/api/heads-up') return Promise.resolve(json(200, HEADS))
      if (call.method === 'POST') return Promise.resolve(json(200, {}))
      return Promise.resolve(json(500, { error: { code: 'internal', message: 'unexpected call' } }))
    })
  })
  afterEach(() => vi.unstubAllGlobals())

  const renderScreen = () =>
    render(
      <MemoryRouter>
        <AttentionScreen />
      </MemoryRouter>,
    )

  it('renders needs-you cards from the endpoint, options as buttons, question text without the Option lines', async () => {
    renderScreen()
    expect(await screen.findByText('Keep working, or take it as it is?')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Keep working' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Take it as it is' })).toBeInTheDocument()
    expect(screen.queryByText(/Option 1:/)).not.toBeInTheDocument()
    // the finished lane renders from /api/heads-up, closed until opened
    expect(screen.queryByText('Build the digest')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Finished lately (1)' }))
    expect(screen.getByText('Build the digest')).toBeInTheDocument()
  })

  it("answers a team question in place: the 2nd option posts 'Option 2' to the team's chat", async () => {
    renderScreen()
    fireEvent.click(await screen.findByRole('button', { name: 'Take it as it is' }))
    const post = calls.find((c) => c.method === 'POST')
    expect(post?.url).toBe('/api/chats/cs_dept_inbox/messages')
    expect(post?.body).toEqual({ text: 'Option 2' })
    expect(await screen.findByText('Answer sent. The team is picking it up.')).toBeInTheDocument()
  })

  it('answers a free-text question with the typed reply', async () => {
    renderScreen()
    await screen.findByText('What headline should the hero use?')
    fireEvent.change(screen.getByRole('textbox', { name: 'Your answer to Landing page' }), {
      target: { value: 'A bold, plain headline' },
    })
    fireEvent.click(screen.getByRole('button', { name: /Send/ }))
    const post = calls.find((c) => c.method === 'POST')
    expect(post?.url).toBe('/api/chats/cs_dept_landing/messages')
    expect(post?.body).toEqual({ text: 'A bold, plain headline' })
    expect(await screen.findByText('Answer sent. The team is picking it up.')).toBeInTheDocument()
  })

  it('decides an approval in place as a choice reply in its chat', async () => {
    renderScreen()
    fireEvent.click(await screen.findByRole('button', { name: 'Approve' }))
    const post = calls.find((c) => c.method === 'POST')
    expect(post?.url).toBe('/api/chats/cs_org/messages')
    expect(post?.body).toEqual({ text: 'Approve', choice: { message_id: 60, option: 'Approve' } })
    expect(await screen.findByText('Answer sent. The team is picking it up.')).toBeInTheDocument()
  })

  it('retries a heads-up problem via its task retry route', async () => {
    renderScreen()
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }))
    expect(calls.find((c) => c.method === 'POST')?.url).toBe('/api/tasks/tsk_0a1b2c3d4e5f/retry')
    expect(await screen.findByText('Started again. It is back with the team.')).toBeInTheDocument()
  })

  it('hides a heads-up problem on "Got it"', async () => {
    renderScreen()
    expect(await screen.findByText('Sorting ran into a problem on "Sort the inbox"')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Got it' }))
    expect(screen.queryByText('Sorting ran into a problem on "Sort the inbox"')).not.toBeInTheDocument()
  })
})
