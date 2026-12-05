/** Raw AI chat in the SERVED app (LIVE on): the four live behaviours the screen owns and nothing
 *  else tested — the debounced server-side search (?q=), the "Show more" page of the call list
 *  (offset/limit), the Team and Run pickers, and the agent tail polled every 2 s while the run is
 *  live.
 *
 *  The routes (the engine's own; no model call is made here, every answer is a stub):
 *    GET /api/departments   sutra_app/orchestrator/api/departments.py   the Team picker
 *    GET /api/runlist       sutra_app/engine/api/state.py              the Run picker
 *    GET /api/calls         sutra_app/engine/api/rawchat.py:27-33      the call list (q/offset/limit)
 *    GET /api/call          sutra_app/engine/api/state.py              one call in full
 *    GET /api/agent-live    sutra_app/engine/api/rawchat.py:35-40      the live tail (polled)
 *
 *  Timers are faked: the 250 ms search pause and the 2 s poll are stepped, never waited for. */
import { act } from 'react'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { RawChatScreen } from '../screens/RawChatScreen'

vi.mock('../api/config', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/config')>()),
  LIVE: true,
}))

const answerWith = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body })

/** One row of GET /api/calls (rawchat.row_of, sutra_app/engine/rawchat.py:38-65). */
function callRow(id: number, over: Record<string, unknown> = {}) {
  return {
    id,
    t: '10:14',
    seconds: 2,
    fn: 'identity',
    step: 1,
    cycle: 0,
    model: 'claude-sonnet',
    usd: 0.02,
    tokens: { input: 1200, output: 90 },
    prompt_preview: `prompt ${id}`,
    reply_preview: `reply ${id}`,
    ...over,
  }
}

/** The whole record GET /api/call answers (j2.call_record). */
const FULL = {
  ...callRow(1),
  system: 'You are Asha.',
  prompt: 'Ask asha for the next step',
  raw: 'Asha says: done',
  reply: { ok: true },
}

interface Server {
  /** what GET /api/calls answers, per request, so a test can see what was asked */
  calls?: (p: URLSearchParams) => unknown
  live?: boolean
  /** what GET /api/agent-live answers */
  agents?: () => Record<string, unknown>
}

/** Every request the screen makes, as "<METHOD> <path+query>", with the stub's answers. */
function serve(s: Server = {}) {
  const seen: string[] = []
  const f = vi.fn(async (url: string, init?: RequestInit) => {
    seen.push(`${init?.method ?? 'GET'} ${url}`)
    const u = new URL(url, 'http://127.0.0.1')
    if (u.pathname === '/api/departments') {
      return answerWith([
        { id: 'growth', name: 'Growth' },
        { id: 'ops', name: 'Ops' },
      ])
    }
    if (u.pathname === '/api/runlist') {
      return answerWith({ live: 'j2-9', runs: [{ id: 'j2-9', title: 'Launch', status: 'running' }, { id: 'j2-8', title: 'Older', status: 'done' }] })
    }
    if (u.pathname === '/api/calls') {
      const body = s.calls ? s.calls(u.searchParams) : { total: 1, matched: 1, calls: [callRow(1)] }
      return answerWith({ run: 'j2-9', mode: 'live', live: s.live ?? false, ...(body as object) })
    }
    if (u.pathname === '/api/call') return answerWith(FULL)
    if (u.pathname === '/api/agent-live') {
      return answerWith({ at: 1, run: 'j2-9', live: true, agents: s.agents ? s.agents() : {} })
    }
    return answerWith({ error: { code: 'not_found', message: `no route for ${u.pathname}` } }, 404)
  })
  vi.stubGlobal('fetch', f)
  return seen
}

/** Let every effect's promise chain land (no real time passes). */
async function settle(): Promise<void> {
  for (let i = 0; i < 8; i += 1) {
    await act(async () => {
      await Promise.resolve()
    })
  }
}

/** Step the clock and let what it started land. */
async function tick(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
  await settle()
}

const callUrls = (seen: string[]): string[] => seen.filter((c) => c.startsWith('GET /api/calls')).map((c) => c.slice(4))
const params = (url: string): Record<string, string> => Object.fromEntries(new URL(url, 'http://127.0.0.1').searchParams)

async function open(s: Server = {}): Promise<string[]> {
  const seen = serve(s)
  render(<RawChatScreen />)
  await settle()
  return seen
}

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('the search box: a pause, then the server filters (?q=)', () => {
  it('asks GET /api/calls with q only after the 250 ms pause, and not before', async () => {
    const seen = await open()
    expect(callUrls(seen)).toHaveLength(1)
    expect(params(callUrls(seen)[0])).toEqual({ dept: 'growth', offset: '0', limit: '300' })

    fireEvent.change(screen.getByLabelText('Search prompts and replies'), { target: { value: '  asha  ' } })
    await tick(240)
    expect(callUrls(seen)).toHaveLength(1) // still inside the pause: nothing was asked

    await tick(20)
    expect(callUrls(seen)).toHaveLength(2)
    expect(params(callUrls(seen)[1])).toEqual({ dept: 'growth', q: 'asha', offset: '0', limit: '300' })
  })

  it('one request for a burst of keystrokes: only the last word is asked for', async () => {
    const seen = await open()
    const box = screen.getByLabelText('Search prompts and replies')
    for (const value of ['a', 'as', 'ash', 'asha']) {
      fireEvent.change(box, { target: { value } })
      await tick(100)
    }
    await tick(250)
    const asked = callUrls(seen).map((u) => params(u).q ?? '')
    expect(asked).toEqual(['', 'asha'])
  })

  it('marks the search words in the call it opens and counts the matches', async () => {
    const seen = await open({ calls: () => ({ total: 1, matched: 1, calls: [callRow(1)] }) })
    fireEvent.change(screen.getByLabelText('Search prompts and replies'), { target: { value: 'asha' } })
    await tick(250)

    fireEvent.click(within(screen.getByRole('navigation', { name: 'AI calls' })).getByText('#1').closest('button') as HTMLButtonElement)
    await settle()

    const chat = screen.getByRole('article', { name: 'The picked call' })
    // "You are Asha." + "Ask asha for the next step" + "Asha says: done" = 3 hits, each marked
    expect(within(chat).getByRole('status')).toHaveTextContent('3 matches')
    expect(within(chat).getAllByText(/^[Aa]sha$/).filter((el) => el.tagName === 'MARK')).toHaveLength(3)
    expect(seen.filter((c) => c.startsWith('GET /api/call?'))[0]).toBe('GET /api/call?dept=growth&id=1')
  })
})

describe('"Show more": the next page of the call list', () => {
  it('asks for offset = the rows already held, keeps the ones shown, and stops when all are in', async () => {
    const pages = [
      { total: 4, matched: 4, calls: [callRow(1), callRow(2)] },
      { total: 4, matched: 4, calls: [callRow(3), callRow(4)] },
    ]
    const seen = await open({ calls: (p) => (p.get('offset') === '0' ? pages[0] : pages[1]) })

    const list = within(screen.getByRole('navigation', { name: 'AI calls' }))
    expect(list.getAllByText(/^#\d$/).map((e) => e.textContent)).toEqual(['#1', '#2'])
    fireEvent.click(screen.getByRole('button', { name: 'Show more (2 left)' }))
    await settle()

    expect(params(callUrls(seen)[1])).toEqual({ dept: 'growth', offset: '2', limit: '300' })
    expect(list.getAllByText(/^#\d$/).map((e) => e.textContent)).toEqual(['#1', '#2', '#3', '#4'])
    expect(screen.queryByRole('button', { name: /Show more/ })).toBeNull()
  })

  it('no "Show more" when every matching call is already shown', async () => {
    await open({ calls: () => ({ total: 2, matched: 2, calls: [callRow(1), callRow(2)] }) })
    expect(screen.queryByRole('button', { name: /Show more/ })).toBeNull()
  })
})

describe('the Team and Run pickers', () => {
  it('picking a team re-reads that team’s runs and calls', async () => {
    const seen = await open()
    fireEvent.change(screen.getByLabelText('Team'), { target: { value: 'ops' } })
    await settle()
    expect(params(callUrls(seen)[1])).toEqual({ dept: 'ops', offset: '0', limit: '300' })
    expect(seen.filter((c) => c.startsWith('GET /api/runlist')).map((c) => params(c.slice(4)).dept)).toEqual(['growth', 'ops'])
  })

  it('picking a saved run reads that run; "Current run" drops the run from the query', async () => {
    const seen = await open()
    const run = screen.getByLabelText('Run') as HTMLSelectElement
    expect(within(run).getByRole('option', { name: 'Launch (running)' })).toBeInTheDocument()

    fireEvent.change(run, { target: { value: 'j2-8' } })
    await settle()
    expect(params(callUrls(seen)[1])).toEqual({ dept: 'growth', run: 'j2-8', offset: '0', limit: '300' })

    fireEvent.change(run, { target: { value: '' } })
    await settle()
    expect(params(callUrls(seen)[2])).toEqual({ dept: 'growth', offset: '0', limit: '300' })
  })
})

describe('the live agent tail, polled while the run is live', () => {
  it('reads GET /api/agent-live every 2 s and shows what the agent has written', async () => {
    let text = 'writing the brief'
    const seen = await open({ live: true, agents: () => ({ 'W-2': { call: 7, text, tool: 'write_file', tools: 1 } }) })
    const tails = (): string[] => seen.filter((c) => c.startsWith('GET /api/agent-live'))

    expect(tails()).toHaveLength(0) // nothing polled yet
    await tick(1900)
    expect(tails()).toHaveLength(0)

    await tick(100)
    expect(tails()).toEqual(['GET /api/agent-live?dept=growth'])
    const list = within(screen.getByRole('navigation', { name: 'AI calls' }))
    expect(list.getByText('writing now')).toBeInTheDocument()
    expect(list.getByText('writing the brief')).toBeInTheDocument()

    // the next turn of the poll brings the newer text
    text = 'writing the brief and the plan'
    await tick(2000)
    expect(tails()).toHaveLength(2)
    expect(within(screen.getByRole('navigation', { name: 'AI calls' })).getByText('writing the brief and the plan')).toBeInTheDocument()
  })

  it('a run that is not live is never polled', async () => {
    const seen = await open({ live: false, agents: () => ({ 'W-2': { text: 'should not be read' } }) })
    await tick(6000)
    expect(seen.filter((c) => c.startsWith('GET /api/agent-live'))).toHaveLength(0)
  })
})
