import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'

import { AgentSession } from '../components/session/AgentSession'
import { buildConversation } from '../components/session/sessionModel'
import type { SessionEvent } from '../components/session/sessionModel'
import { routeFetch } from '../test/liveHarness'
import type { Harness } from '../test/liveHarness'
import { engineCall, page, tailUrl } from '../test/sessionKit'

// A function agent's call as the engine logs it: a STATE prompt that ends its chat with the message that woke the agent, a JSON reply,
// the parsed `reply` and the `inputs` summary.
const SID = 'cs_r'
const PROMPT =
  'STATE:\n{"charter": {"title": "Pulse"}}\n\nCHAT:\n[40] W-2 Builder: @Coordination I wrote specs/safety.md.\n\nYOUR TURN:\nReply with JSON only.'
const RAW = '{"say": "@Priority Ready now: W-1 and W-2.", "ready_now": ["W-1", "W-2"], "order": ["W-1", "W-2", "W-3"]}'
const readable = engineCall(1, 'coordination', {
  raw: {
    system: 'You are the Coordination function.',
    prompt: PROMPT,
    raw: RAW,
    reply: { say: '@Priority Ready now: W-1 and W-2.', ready_now: ['W-1', 'W-2'], order: ['W-1', 'W-2', 'W-3'] },
    inputs: [
      ['charter', 'Pulse: 30 done-when items'],
      ['workflows', '3 registered: W-1 done, W-2 done, W-3 held'],
    ],
  },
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

describe('a function agent call that reads as messages', () => {
  it('the model keeps the reading on the turn and drops the raw reply bubble', () => {
    const [turn] = buildConversation([readable] as unknown as SessionEvent[], 'engine', 'ended')
    expect(turn.readable?.call.messages).toEqual([{ to: 'Priority', text: 'Ready now: W-1 and W-2.' }])
    expect(turn.readable?.rawReply).toBe(RAW)
    expect(turn.entries.flatMap((e) => (e.kind === 'assistant' ? e.blocks : [])).filter((b) => b.kind === 'text')).toEqual([])
  })

  it('a reply with no message in it stays the raw text, as before', () => {
    const plain = engineCall(2, 'W-3', { raw: { reply: { ok: true } } })
    const [turn] = buildConversation([plain] as unknown as SessionEvent[], 'engine', 'ended')
    expect(turn.readable).toBeUndefined()
    expect(JSON.stringify(turn.entries)).toContain('reply of call 2')
  })

  it('the panel reads as a chat: what woke it, who wrote to whom, the details, what it looked at, the original one click away', async () => {
    h = routeFetch({ [tailUrl(SID)]: page({ session_id: SID, source: 'engine', events: [readable] as never }) })
    const { container } = render(<AgentSession sessionId={SID} />)
    await screen.findByText('Ready now: W-1 and W-2.')
    const turn = container.querySelector('[data-turn]') as HTMLElement
    // the message that woke it, on the other side, with who wrote it and to whom
    const woke = turn.querySelector('.as-rc-in') as HTMLElement
    expect(woke.querySelector('.as-rc-who')).toHaveTextContent('W-2 → Scheduler (Coordination)')
    expect(woke).toHaveTextContent('I wrote specs/safety.md.')
    // what it wrote: from the agent's plain name to the next one's
    expect(turn.querySelector('.as-rc-out .as-rc-who')).toHaveTextContent('Scheduler (Coordination) → Budget lead (Priority)')
    expect(turn.querySelector('.as-rc-details')).toHaveTextContent('Ready nowW-1, W-2')
    expect(turn.querySelector('.as-rc-details')).toHaveTextContent('Run orderW-1, W-2, W-3')
    expect(turn.querySelector('.as-rc-given')).toHaveTextContent('Looking atCharter: Pulse: 30 done-when items · Workflows: 3 registered (2 done, 1 held)')
    // the STATE dump, the JSON and the system prompt are not on screen until asked for
    expect(turn).not.toHaveTextContent('STATE:')
    expect(turn).not.toHaveTextContent('You are the Coordination function.')
    expect(turn.querySelector('.as-bubble')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Show the original prompt and reply' }))
    expect(turn).toHaveTextContent('You are the Coordination function.')
    expect(turn).toHaveTextContent('STATE:')
    expect(turn).toHaveTextContent('"ready_now"')
  })
})
