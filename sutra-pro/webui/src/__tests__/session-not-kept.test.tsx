import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'

import { AgentSession } from '../components/session/AgentSession'
import { routeFetch } from '../test/liveHarness'
import type { Harness } from '../test/liveHarness'
import { GOLDEN, GOLDEN_SID, engineCall, page, tailUrl } from '../test/sessionKit'

// SV-BE10, D565: a call that kept no Claude session (a function agent's with the engine setting `keep_sessions` off, which is the default; a call Codex answered; a call in the
// owner's folder) has its tool results and thinking nowhere. The view says so; it never leaves a silent gap. What a function agent shows when its calls DID keep theirs is
// session-function-agent-kept.test.tsx.

const SID = 'cs_function'
const SESSION = '5a1c0f3e-0000-4000-8000-000000000012'
const AGENT_LINE = "This agent's tool results and thinking are not kept."
const CALL_LINE = "This call's tool results and thinking are not kept."

const withSession = (i: number) => engineCall(i, 'W-3', { raw: { tools: { cwd: 'out', calls: [], files_written: [], session: SESSION } } })
const withNone = (i: number, fn = 'identity') => engineCall(i, fn)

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

const serve = (events: ReturnType<typeof engineCall>[], over = {}): void => {
  h = routeFetch({ [tailUrl(SID)]: page({ session_id: SID, source: 'engine', events, ...over }) })
}
const notes = (c: HTMLElement): string[] => Array.from(c.querySelectorAll('.as-not-kept')).map((n) => n.textContent ?? '')

describe('an engine session whose calls kept no Claude session (every function agent)', () => {
  it('says once, above the conversation, that the agent\'s tool results and thinking are not kept', async () => {
    serve([withNone(1), withNone(2), withNone(3, 'audit')])
    const { container } = render(<AgentSession sessionId={SID} />)
    await screen.findByText('prompt of call 3')
    expect(notes(container)).toEqual([AGENT_LINE])
    // above the first turn
    const note = container.querySelector('.as-not-kept') as HTMLElement
    const firstTurn = container.querySelector('.as-turn') as HTMLElement
    expect(note.compareDocumentPosition(firstTurn) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    // no call offers a session it does not have
    expect(screen.queryByRole('button', { name: 'Open the full Claude session' })).toBeNull()
  })

  it('says it in the Raw view too', async () => {
    serve([withNone(1)])
    const { container } = render(<AgentSession sessionId={SID} />)
    await screen.findByText('prompt of call 1')
    fireEvent.click(screen.getByRole('button', { name: 'Raw' }))
    expect(notes(container)).toEqual([AGENT_LINE])
  })
})

describe('an engine session where some calls kept their session (builder calls, D549)', () => {
  it('only the calls that kept none say so, each once, and the session says nothing as a whole', async () => {
    serve([withSession(1), withNone(2, 'W-3'), withSession(3)])
    const { container } = render(<AgentSession sessionId={SID} />)
    await screen.findByText('prompt of call 3')
    const turns = Array.from(container.querySelectorAll<HTMLElement>('.as-turn'))
    expect(turns).toHaveLength(3)
    expect(turns.map((t) => t.querySelectorAll('.as-not-kept').length)).toEqual([0, 1, 0])
    expect(notes(container)).toEqual([CALL_LINE])
    expect(screen.getAllByRole('button', { name: 'Open the full Claude session' })).toHaveLength(2)
  })

  it('every call kept its session: no line at all', async () => {
    serve([withSession(1), withSession(2)])
    const { container } = render(<AgentSession sessionId={SID} />)
    await screen.findByText('prompt of call 2')
    expect(notes(container)).toEqual([])
  })
})

describe('a Claude session', () => {
  it('has its own exact record: never says anything is not kept', async () => {
    h = routeFetch({ [tailUrl(GOLDEN_SID)]: { ...GOLDEN } })
    const { container } = render(<AgentSession sessionId={GOLDEN_SID} />)
    await screen.findByText('I will read the page first.')
    expect(notes(container)).toEqual([])
    expect(container).not.toHaveTextContent('tool results and thinking are not kept')
  })

  it('an engine session with no call yet says nothing (there is nothing to be missing)', async () => {
    serve([])
    const { container } = render(<AgentSession sessionId={SID} />)
    await screen.findByText(/has not started|has not run|no turn|There is nothing|not started/i)
    expect(notes(container)).toEqual([])
  })
})
