import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'

import { AgentSession, endedState } from '../components/session/AgentSession'
import { routeFetch } from '../test/liveHarness'
import type { Harness } from '../test/liveHarness'
import { engineCall, page, tailUrl } from '../test/sessionKit'

let h: Harness | null = null
afterEach(() => {
  cleanup()
  h?.restore()
  h = null
})

// The badge of a session that is not live says what its step's node state says (schema.py nodes.state, words of j2_map.py WORDS),
// never "Done" for work that failed, did not pass its checks, or stopped short (a Pulse run: W-18 and W-19 `fault` read "Done").
describe('endedState: the badge of a finished session', () => {
  it('filed is Done, and a chat that is no agent (no state) stays Done as before', () => {
    expect(endedState('filed')).toBe('done')
    expect(endedState(undefined)).toBe('done')
  })
  it('done_unchecked is "Checks failed", fault is Failed', () => {
    expect(endedState('done_unchecked')).toBe('unchecked')
    expect(endedState('fault')).toBe('failed')
    expect(endedState('failed')).toBe('failed')
  })
  it('a step that was not finished when its session ended is "Not finished"', () => {
    for (const s of ['waiting', 'waiting_on_you', 'left_open', 'idle', 'not_made']) expect(endedState(s)).toBe('unfinished')
  })
  it("a Claude team agent's own states read as before: cancelled and expired Stopped, done and running (between live turns) Done", () => {
    expect(endedState('cancelled')).toBe('stopped')
    expect(endedState('expired')).toBe('stopped')
    expect(endedState('done')).toBe('done')
    expect(endedState('running')).toBe('done')
  })
})

describe('the panel header of a step', () => {
  const show = async (agentState: string) => {
    h = routeFetch({ [tailUrl('cs_w')]: page({ session_id: 'cs_w', source: 'engine', events: [engineCall(1, 'W-18')] }) })
    const { container } = render(<AgentSession sessionId="cs_w" agentState={agentState} />)
    await screen.findByText('reply of call 1')
    return container.querySelector('header [data-state]')
  }
  it('a failed step (fault) says Failed', async () => {
    const badge = await show('fault')
    expect(badge).toHaveAttribute('data-state', 'failed')
    expect(badge).toHaveTextContent('Failed')
  })
  it('a step whose checks did not pass says so', async () => {
    expect(await show('done_unchecked')).toHaveTextContent('Checks failed')
  })
})
