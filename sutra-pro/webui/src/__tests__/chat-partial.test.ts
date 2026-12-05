/** `chat.partial`: what an agent's chat sends while it works (runs.py live_partials: `{who, delta: text so far, reset, tool}`) and
 *  how the live-turn reducer treats it. */
import { fromPartial } from '../components/chat/liveIntake'
import { applyLiveAction } from '../hooks/useLiveChat'

const SID = 'cs_agent'

describe('fromPartial keeps who and tool', () => {
  it('carries the agent and the tool it is on', () => {
    expect(fromPartial({ session_id: SID, message_id: 0, who: 'Audit', delta: 'Checking', reset: true, tool: 'Read file' }, { sid: SID })).toEqual([
      { type: 'partial', sid: SID, messageId: 0, delta: 'Checking', cumulative: false, reset: true, done: false, who: 'Audit', tool: 'Read file' },
    ])
  })

  it('leaves the keys out when the frame has none (a non-string is not kept)', () => {
    const [a] = fromPartial({ session_id: SID, delta: 'x', who: 5, tool: {} }, { sid: SID })
    expect(a).not.toHaveProperty('who')
    expect(a).not.toHaveProperty('tool')
  })
})

describe('the live-turn reducer on a partial', () => {
  const act = (state: ReturnType<typeof applyLiveAction>, over: Record<string, unknown>): ReturnType<typeof applyLiveAction> =>
    applyLiveAction(state, { type: 'partial', sid: SID, messageId: 0, delta: '', cumulative: false, reset: true, done: false, ...over })

  it('a running agent: its text is one block, its tool is a row, its name heads the bubble', () => {
    const turn = act(null, { delta: 'Reading the brief', who: 'Audit', tool: 'Read file' })!
    expect(turn.state).toBe('running')
    expect(turn.who).toBe('Audit')
    expect(turn.blocks.map((b) => [b.type, b.text || b.title])).toEqual([
      ['text', 'Reading the brief'],
      ['tool_use', 'Read file'],
    ])
  })

  it('a tool with no text yet is just the tool row', () => {
    const turn = act(null, { tool: 'Read file' })!
    expect(turn.blocks.map((b) => b.type)).toEqual(['tool_use'])
  })

  it('done with nothing left to say clears the turn', () => {
    const running = act(null, { delta: 'hello' })
    expect(running).not.toBeNull()
    expect(act(running, { done: true, delta: '' })).toBeNull()
  })

  it('done with a last text keeps it, as done', () => {
    const turn = act(act(null, { delta: 'hello' }), { delta: 'hello world', done: true })!
    expect(turn.state).toBe('done')
    expect(turn.blocks[0].text).toBe('hello world')
  })
})
