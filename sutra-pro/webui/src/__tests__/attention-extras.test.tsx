import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { AttentionScreen } from '../screens/AttentionScreen'

vi.mock('../api/config', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/config')>()),
  LIVE: true,
}))

const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

const PROBLEM = {
  kind: 'problem',
  tone: 'err',
  task_id: 'tsk_0a1b2c3d4e5f',
  dept_id: 'sorting',
  dept_name: 'Sorting',
  title: 'Sort',
  status: 'crashed',
  text: 'Sorting ran into a problem',
  since_s: 60,
  retry: true,
  project_id: 'prj_9f8e7d6c5b4a',
}
const finished = (n: number) => ({
  kind: 'finished',
  tone: 'ok',
  task_id: `tsk_${String(n).padStart(12, '0')}`,
  dept_id: `team${n}`,
  dept_name: `Team ${n}`,
  title: `Work ${n}`,
  status: 'done',
  text: `Team ${n} finished`,
  since_s: 100 + n,
  retry: false,
})
const HEADS = [PROBLEM, finished(1), finished(2), finished(3), finished(4), finished(5)]

function stub(onPost?: (url: string, body: unknown) => void) {
  vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET'
    const body = init.body ? JSON.parse(String(init.body)) : undefined
    if (method === 'POST' && onPost) onPost(url, body)
    if (url === '/api/needs-you') return Promise.resolve(json(200, []))
    if (url === '/api/heads-up') return Promise.resolve(json(200, HEADS))
    if (url === '/api/ops/attention') return Promise.resolve(json(200, { quiet_hours: null, nudges_per_hour: 0 }))
    if (method === 'POST') return Promise.resolve(json(201, { id: 'tsk_0a1b2c3d4e5f', dept_id: 'team1', status: 'queued' }))
    return Promise.resolve(json(500, { error: { code: 'internal', message: 'unexpected' } }))
  })
}

describe('AttentionScreen extras (served app)', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('collapses the finished list to three with a "+N more" that expands', async () => {
    stub()
    render(
      <MemoryRouter>
        <AttentionScreen />
      </MemoryRouter>,
    )
    expect(await screen.findByText('Work 1')).toBeInTheDocument()
    expect(screen.getByText('Work 3')).toBeInTheDocument()
    expect(screen.queryByText('Work 4')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '+2 more' }))
    expect(screen.getByText('Work 4')).toBeInTheDocument()
    expect(screen.getByText('Work 5')).toBeInTheDocument()
  })

  it('offers "Open its chat" on a heads-up problem', async () => {
    stub()
    render(
      <MemoryRouter>
        <AttentionScreen />
      </MemoryRouter>,
    )
    expect(await screen.findByRole('button', { name: 'Open its chat' })).toBeInTheDocument()
  })

  it('"Start from this" on a finished run posts a follow-up task (POST /api/tasks {follows})', async () => {
    const posts: Array<{ url: string; body: unknown }> = []
    stub((url, body) => posts.push({ url, body }))
    render(
      <MemoryRouter>
        <AttentionScreen />
      </MemoryRouter>,
    )
    const startFrom = await screen.findAllByRole('button', { name: 'Start from this' })
    fireEvent.click(startFrom[0]) // Work 1, team1
    const box = screen.getByRole('textbox', { name: /what should change/i })
    fireEvent.change(box, { target: { value: 'make it bolder' } })
    fireEvent.click(screen.getByRole('button', { name: 'Start' }))
    await waitFor(() => {
      const post = posts.find((p) => p.url === '/api/tasks')
      expect(post?.body).toEqual({ dept_id: 'team1', text: 'make it bolder', follows: 'tsk_000000000001' })
    })
  })
})

describe('AttentionScreen desktop-notices offer', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    // @ts-expect-error cleanup the fake Notification
    delete globalThis.Notification
  })

  it('offers to turn on notices when the browser has not asked and something waits', async () => {
    // a fake Notification whose permission is still "default"
    class FakeNotification {
      static permission = 'default'
      static requestPermission = vi.fn().mockResolvedValue('granted')
    }
    vi.stubGlobal('Notification', FakeNotification as unknown as typeof Notification)
    vi.stubGlobal('fetch', (url: string) => {
      if (url === '/api/needs-you')
        return Promise.resolve(
          json(200, [
            { message_id: 42, session_id: 'cs_dept_inbox', kind: 'question', dept_id: 'inbox', dept_name: 'Inbox', text: 'Keep going?', options: ['Yes'], asked_at: '', waiting_s: 10, stale: false },
          ]),
        )
      if (url === '/api/heads-up') return Promise.resolve(json(200, []))
      if (url === '/api/ops/attention') return Promise.resolve(json(200, { quiet_hours: null, nudges_per_hour: 3 }))
      return Promise.resolve(json(200, {}))
    })
    render(
      <MemoryRouter>
        <AttentionScreen />
      </MemoryRouter>,
    )
    expect(await screen.findByRole('button', { name: /turn on notices/i })).toBeInTheDocument()
  })
})
