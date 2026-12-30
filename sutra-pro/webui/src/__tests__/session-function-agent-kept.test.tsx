import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'

import type { TeamAgent } from '../api/chat'
import { AgentSessionPanel } from '../components/session/AgentSessionPanel'
import { routeFetch } from '../test/liveHarness'
import type { Harness } from '../test/liveHarness'
import { assistantText, engineCall, page, tailUrl, toolResult, toolUse, userPrompt } from '../test/sessionKit'

/* D565: a function agent's calls (identity, adaptation, priority, coordination, audit) keep their Claude session when the engine setting `keep_sessions` is on. A kept call's
 * row in calls.jsonl names it (`tools: {cwd, session}`, no `calls`); the Session panel then shows the call exactly as a builder's, with "Open the full Claude session". A call
 * that kept none (the switch off, Codex, a call in the owner's folder) says "not kept", and only that call. Rows are the server's; the panel decides from `tools.session` alone.
 * The harness matches every method + URL exactly. Nothing reaches a server. */

const SID = 'cs_identity'
const SESSION = '5a1c0f3e-0000-4000-8000-000000000021'
const OPEN = 'Open the full Claude session'
const AGENT_LINE = "This agent's tool results and thinking are not kept."
const CALL_LINE = "This call's tool results and thinking are not kept."

const AGENT: TeamAgent = {
  agent: 'identity',
  label: 'Identity',
  kind: 'function',
  title: 'Identity',
  session_id: SID,
  node_id: 'n-identity',
  run_id: 'run-1',
  task_id: 't-1',
  state: 'running',
  live: false,
  status: 'active',
  own: null,
  effective: { provider: 'claude', model: 'sonnet', effort: 'high' },
  usage: { calls: 3, usd: 0.03, tokens_in: 300, tokens_out: 90, by_purpose: {} },
  last_at: '2026-12-01T10:00:12.000Z',
}
const WHO = { name: 'identity', kind: 'function', run_id: 'run-1', task_id: 't-1' }

const kept = (i: number, fn = 'identity') => engineCall(i, fn, { raw: { tools: { cwd: 'agent-sessions/identity', session: SESSION } } })
const none = (i: number, fn = 'identity') => engineCall(i, fn)
const callUrl = (id: number) => `GET /api/chats/${SID}/transcript?call=${id}&limit=100`

const INNER = page({
  session_id: SID,
  source: 'claude',
  provider_session_id: SESSION,
  agent: WHO,
  events: [
    userPrompt(0, 'Read the brief'),
    toolUse(1, 'tu1', 'Read', { file_path: 'brief.md' }),
    toolResult(2, 'tu1', 'A cafe page with a menu', {}),
    assistantText(3, 'The brief asks for a cafe page.'),
  ],
})

let h: Harness | null = null
let errors: ReturnType<typeof vi.spyOn>
beforeEach(() => {
  errors = vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  cleanup()
  const missed = h?.unmatched() ?? []
  h?.restore()
  h = null
  expect(missed).toEqual([])
  const said = errors.mock.calls.map((c) => c.map(String).join(' '))
  errors.mockRestore()
  expect(said).toEqual([])
})

const serve = (events: ReturnType<typeof engineCall>[], extra: Record<string, unknown> = {}): void => {
  h = routeFetch({ [tailUrl(SID)]: page({ session_id: SID, source: 'engine', agent: WHO, events }), ...extra } as never)
}
const notes = (c: HTMLElement): string[] => Array.from(c.querySelectorAll('.as-not-kept')).map((n) => n.textContent ?? '')
const turnOf = (text: string): HTMLElement => {
  const el = screen.getByText(text).closest('[data-turn]')
  if (!el) throw new Error(`no turn holds ${text}`)
  return el as HTMLElement
}

describe("the Session panel of a function agent: the switch off, so nothing was kept", () => {
  // mutation: `noneKept` in ConversationView.tsx `turns.every(...)` -> `turns.some(...)`... or ENGINE_NOT_KEPT's line removed (the panel is silent about the missing record)
  it('says once, above the calls, that its tool results and thinking are not kept, and offers no session', async () => {
    serve([none(1), none(2), none(3)])
    render(<AgentSessionPanel agent={AGENT} onClose={() => {}} />)
    await screen.findByText('prompt of call 3')
    const panel = screen.getByRole('dialog', { name: 'Chief of Staff, session' })
    expect(notes(panel)).toEqual([AGENT_LINE])
    expect(screen.queryByRole('button', { name: OPEN })).toBeNull()
    expect(h?.calls().map((c) => `${c.method} ${c.url}`)).toEqual([tailUrl(SID)])
  })

  it('a row that names a null or an empty session is a call that kept none', async () => {
    serve([
      engineCall(1, 'identity', { raw: { tools: { cwd: 'agent-sessions/identity', session: null } } }),
      engineCall(2, 'identity', { raw: { tools: { cwd: 'agent-sessions/identity', session: '' } } }),
    ])
    render(<AgentSessionPanel agent={AGENT} onClose={() => {}} />)
    await screen.findByText('prompt of call 2')
    expect(notes(screen.getByRole('dialog'))).toEqual([AGENT_LINE])
    expect(screen.queryByRole('button', { name: OPEN })).toBeNull()
  })
})

describe('the Session panel of a function agent: the switch on, so its calls kept their session', () => {
  // mutation: `kept` in buildEngineCall (sessionModel.ts) -> `toolsObj.session !== undefined && false` (no call offers its session), or `drillCall = kept ? id : null` -> `null`
  it('says nothing is missing, and offers the full Claude session on every call', async () => {
    serve([kept(21), kept(22), kept(23)])
    render(<AgentSessionPanel agent={AGENT} onClose={() => {}} />)
    await screen.findByText('prompt of call 23')
    expect(notes(screen.getByRole('dialog'))).toEqual([])
    expect(screen.getByRole('dialog')).not.toHaveTextContent('are not kept')
    expect(screen.getAllByRole('button', { name: OPEN })).toHaveLength(3)
    for (const id of [21, 22, 23]) expect(within(turnOf(`prompt of call ${id}`)).getByRole('button', { name: OPEN })).toBeInTheDocument()
  })

  // mutation: DrillCard's `fetchTranscript(sid, { call, limit })` -> without `call` (the agent's rows again, not the session); or `call` is the row's position and not its id
  it('opening one asks for exactly that call of this agent and draws what the CLI kept: the prompt, the tool and its result, the reply', async () => {
    serve([kept(21), kept(22)], { [callUrl(22)]: INNER })
    render(<AgentSessionPanel agent={AGENT} onClose={() => {}} />)
    await screen.findByText('prompt of call 22')
    fireEvent.click(within(turnOf('prompt of call 22')).getByRole('button', { name: OPEN }))
    const body = await screen.findByRole('group', { name: 'The full Claude session of this call' })
    expect(await within(body).findByText('The brief asks for a cafe page.')).toBeInTheDocument()
    expect(within(body).getByText('Read the brief')).toBeInTheDocument()
    fireEvent.click(within(body).getByRole('button', { name: /Read/ }))
    expect(body).toHaveTextContent('A cafe page with a menu')      // the tool RESULT, which an engine row never holds
    expect(h?.calls().map((c) => `${c.method} ${c.url}`)).toEqual([tailUrl(SID), callUrl(22)])
    expect(within(turnOf('prompt of call 21')).getByRole('button', { name: OPEN })).toBeInTheDocument()      // the other call is untouched
  })

  // mutation: ConversationView's `othersKept` -> `false` (the call that kept none is silent), or -> `true` (a call that kept one says it is not kept)
  it('a call that kept none beside calls that did (a call in the owner’s folder) says so itself, and only that call', async () => {
    serve([kept(21), none(22), kept(23)])
    render(<AgentSessionPanel agent={AGENT} onClose={() => {}} />)
    await screen.findByText('prompt of call 23')
    const dialog = screen.getByRole('dialog')
    expect(notes(dialog)).toEqual([CALL_LINE])
    expect(within(turnOf('prompt of call 22')).getByText(CALL_LINE)).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: OPEN })).toHaveLength(2)
    expect(within(turnOf('prompt of call 22')).queryByRole('button', { name: OPEN })).toBeNull()
  })

  it('a kept call of a function agent is drawn as a builder’s is: same turn, same words, same session offer', async () => {
    const asText = async (fn: string): Promise<string> => {
      serve([kept(21, fn)])
      const { unmount } = render(<AgentSessionPanel agent={AGENT} onClose={() => {}} />)
      await screen.findByText('prompt of call 21')
      const text = turnOf('prompt of call 21').textContent ?? ''
      unmount()
      h?.restore()
      h = null
      return text
    }
    const builder = await asText('W-3')
    const functionAgent = await asText('identity')
    expect(functionAgent).toBe(builder)
    expect(functionAgent).toContain(OPEN)
    expect(functionAgent).not.toContain('Output is not kept for engine calls')
  })

  it('says why when the kept file is gone, never a blank panel', async () => {
    serve([kept(21)], { [callUrl(21)]: page({ session_id: SID, source: 'none', reason: 'file_missing' }) })
    render(<AgentSessionPanel agent={AGENT} onClose={() => {}} />)
    await screen.findByText('prompt of call 21')
    fireEvent.click(screen.getByRole('button', { name: OPEN }))
    const body = await screen.findByRole('group', { name: 'The full Claude session of this call' })
    expect(body).toHaveTextContent('The session file could not be found on this computer.')
  })
})
