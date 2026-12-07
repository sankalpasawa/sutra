import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'

import { AgentSession } from '../components/session/AgentSession'
import { routeFetch } from '../test/liveHarness'
import type { Harness } from '../test/liveHarness'
import { assistantText, event, page, tailUrl, toolResult, toolUse, userPrompt } from '../test/sessionKit'

/** D549: an engine agent's builder call keeps its Claude session; its row in calls.jsonl carries `tools.session` (a string, the Claude session id) and the
 *  agent's view offers the whole session. A call without one (a planner, a judge, an older run) offers nothing. */
const SID = 'cs_engine_w3'
const SESSION = '5a1c0f3e-0000-4000-8000-000000000012'

function row(i: number, id: number, tools: Record<string, unknown> | null, prompt: string) {
  return event(
    i,
    {
      id,
      fn: 'W-3',
      t: '10:00:01',
      seconds: 2,
      model: 'model-x',
      provider: 'prov-x',
      usd: 0.01,
      tokens: null,
      system: 'sys',
      prompt,
      raw: `reply of ${id}`,
      ...(tools === null ? {} : { tools }),
    },
    { kind: 'call' },
  )
}

const ROWS = [
  row(0, 11, { cwd: 'out', calls: [], files_written: [], session: null }, 'prompt of call 11'),
  row(1, 12, { cwd: 'out', calls: [], files_written: [], session: SESSION }, 'prompt of call 12'),
  row(2, 13, null, 'prompt of call 13'),
]
const OPEN = 'Open the full Claude session'
const CALL_12 = `GET /api/chats/${SID}/transcript?call=12&limit=100`

const INNER = page({
  session_id: SID,
  source: 'claude',
  provider_session_id: SESSION,
  events: [
    userPrompt(0, 'Build the footer'),
    toolUse(1, 'tu1', 'Bash', { command: 'ls out' }),
    toolResult(2, 'tu1', 'index.html\nfooter.css', {}),
    assistantText(3, 'The footer is written.'),
  ],
})

let h: Harness | null = null
let errors: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  errors = vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  cleanup()
  h?.restore()
  h = null
  const said = errors.mock.calls.map((c) => c.map(String).join(' '))
  errors.mockRestore()
  expect(said).toEqual([])
})

const serve = (inner: unknown = INNER) => {
  h = routeFetch({
    [tailUrl(SID)]: page({ session_id: SID, source: 'engine', agent: { name: 'W-3', kind: 'step', run_id: 'r1', task_id: 't1' }, events: ROWS }),
    [CALL_12]: inner as never,
  })
  return h
}

const turnOf = (text: string): HTMLElement => {
  const el = screen.getByText(text).closest('[data-turn]')
  if (!el) throw new Error(`no turn holds ${text}`)
  return el as HTMLElement
}

describe('an engine call that kept its Claude session (D549)', () => {
  it('offers the session on that call only: not on a null session, not on a row without tools', async () => {
    serve()
    render(<AgentSession sessionId={SID} />)
    await screen.findByText('prompt of call 12')
    expect(screen.getAllByRole('button', { name: OPEN })).toHaveLength(1)
    expect(within(turnOf('prompt of call 12')).getByRole('button', { name: OPEN })).toBeInTheDocument()
    expect(within(turnOf('prompt of call 11')).queryByRole('button', { name: OPEN })).toBeNull()
    expect(within(turnOf('prompt of call 13')).queryByRole('button', { name: OPEN })).toBeNull()
  })

  it('opening it asks for that call and draws the persisted records: the prompt, the tool and its result, the reply', async () => {
    serve()
    render(<AgentSession sessionId={SID} />)
    await screen.findByText('prompt of call 12')
    expect(h?.calls().map((c) => `${c.method} ${c.url}`)).toEqual([tailUrl(SID)])
    fireEvent.click(screen.getByRole('button', { name: OPEN }))
    const body = await screen.findByRole('group', { name: 'The full Claude session of this call' })
    expect(await within(body).findByText('The footer is written.')).toBeInTheDocument()
    expect(within(body).getByText('Build the footer')).toBeInTheDocument()
    fireEvent.click(within(body).getByRole('button', { name: /Bash/ }))
    expect(body).toHaveTextContent('index.html')           // the tool RESULT, which an engine row never holds
    expect(h?.calls().map((c) => `${c.method} ${c.url}`)).toEqual([tailUrl(SID), CALL_12])
    expect(within(body).queryByRole('button', { name: OPEN })).toBeNull()      // the inner session offers no further drill
  })

  it('shows a breadcrumb "Call 12 · back" that returns to the card', async () => {
    serve()
    render(<AgentSession sessionId={SID} />)
    await screen.findByText('prompt of call 12')
    fireEvent.click(screen.getByRole('button', { name: OPEN }))
    const back = await screen.findByRole('button', { name: 'Call 12 · back' })
    await screen.findByText('The footer is written.')
    fireEvent.click(back)
    expect(screen.queryByRole('group', { name: 'The full Claude session of this call' })).toBeNull()
    expect(screen.getByRole('button', { name: OPEN })).toBeInTheDocument()
    expect(screen.queryByText('The footer is written.')).toBeNull()
  })

  it('a tool of that call\'s session that no result answered is Interrupted when the session is over, and Running while it is live', async () => {
    const unanswered = (live: boolean) =>
      page({ session_id: SID, source: 'claude', live, provider_session_id: SESSION, events: [userPrompt(0, 'Build the footer'), toolUse(1, 'tu9', 'Bash', { command: 'sleep 99' })] })
    for (const [live, status] of [[false, 'interrupted'], [true, 'running']] as const) {
      serve(unanswered(live))
      const { unmount } = render(<AgentSession sessionId={SID} />)
      await screen.findByText('prompt of call 12')
      fireEvent.click(screen.getByRole('button', { name: OPEN }))
      const body = await screen.findByRole('group', { name: 'The full Claude session of this call' })
      const card = body.querySelector('.as-tool') as HTMLElement
      expect(card, `live=${live}`).toHaveAttribute('data-status', status)
      expect(card.querySelectorAll('.as-spin')).toHaveLength(live ? 1 : 0)
      unmount()
      h?.restore()
    }
    h = null
  })

  it('says why when the session file is gone, never a blank panel', async () => {
    serve(page({ session_id: SID, source: 'none', reason: 'file_missing' }))
    render(<AgentSession sessionId={SID} />)
    await screen.findByText('prompt of call 12')
    fireEvent.click(screen.getByRole('button', { name: OPEN }))
    const body = await screen.findByRole('group', { name: 'The full Claude session of this call' })
    expect(body).toHaveTextContent('The session file could not be found on this computer.')
    expect(screen.getByRole('button', { name: 'Call 12 · back' })).toBeInTheDocument()
  })
})
