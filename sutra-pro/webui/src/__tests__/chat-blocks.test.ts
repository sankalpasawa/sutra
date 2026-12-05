import { summarizeTools, foldLine, foldLineFromView, activitySummary } from '../components/chat/blocks'
import { fromStoredBlocks } from '../components/chat/messageModel'
import type { ChatBlock } from '../api/chat'

const tb = (over: Partial<ChatBlock>): ChatBlock => ({ type: 'tool_use', kind: 'read', name: 'read', text: '', ...over })

describe('tool fold', () => {
  const blocks: ChatBlock[] = [
    tb({ type: 'tool_use', kind: 'read', name: 'read_file' }),
    tb({ type: 'tool_result', is_error: false }),
    tb({ type: 'tool_use', kind: 'read', name: 'read_file' }),
    tb({ type: 'tool_result', is_error: false }),
    tb({ type: 'tool_use', kind: 'run', name: 'bash' }),
    tb({ type: 'tool_result', is_error: true }),
    tb({ type: 'text', kind: 'other', text: 'done' }),
  ]

  it('summarizes calls by kind and counts failures', () => {
    const s = summarizeTools(blocks)
    expect(s.calls).toBe(3)
    expect(s.kinds.read).toBe(2)
    expect(s.kinds.run).toBe(1)
    expect(s.failed).toBe(1)
  })

  it('renders the fold line, or "" when there are no tool calls', () => {
    expect(foldLine(blocks)).toBe('3 tool calls: 2 read, 1 run, 1 failed')
    expect(foldLine([tb({ type: 'text', text: 'hi' })])).toBe('')
    expect(foldLine([tb({ type: 'tool_use', kind: 'edit', name: 'edit' }), tb({ type: 'tool_result' })])).toBe('1 tool call: 1 edit')
  })
})

describe('fromStoredBlocks — pairing tool_use with its result', () => {
  it('merges a tool_use and the following tool_result into one block with its status', () => {
    const view = fromStoredBlocks([tb({ type: 'tool_use', kind: 'run', name: 'bash', text: 'ls' }), tb({ type: 'tool_result', kind: 'run', text: 'out', is_error: true })])
    expect(view).toHaveLength(1)
    expect(view[0]).toMatchObject({ type: 'tool_use', name: 'bash', title: 'ls', status: 'error', isError: true, output: 'out' })
  })

  it('marks a tool with no result as interrupted on a failed turn', () => {
    const view = fromStoredBlocks([tb({ type: 'tool_use', kind: 'edit', name: 'edit' })], { failed: true })
    expect(view[0].status).toBe('interrupted')
    const ok = fromStoredBlocks([tb({ type: 'tool_use', kind: 'edit', name: 'edit' })], { failed: false })
    expect(ok[0].status).toBe('ok')
  })

  it('merges consecutive text blocks and keeps foldLineFromView/activitySummary consistent', () => {
    const view = fromStoredBlocks([tb({ type: 'text', text: 'a' }), tb({ type: 'text', text: 'b' }), tb({ type: 'tool_use', kind: 'web', name: 'fetch' }), tb({ type: 'tool_result', is_error: false })])
    expect(view.filter((b) => b.type === 'text')).toHaveLength(1)
    expect(view[0].text).toBe('ab')
    expect(foldLineFromView(view)).toBe('1 tool call: 1 web')
    expect(activitySummary(view)).toBe('1 tool call')
  })
})
